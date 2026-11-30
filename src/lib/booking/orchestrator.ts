import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { generateRecordCode } from "@/lib/format";
import { SandboxTransportAdapter } from "@/lib/providers/adapter";
import {
  canCallProvider,
  recordProviderFailure,
  recordProviderSuccess,
} from "@/lib/providers/circuit-breaker";
import { verifyJourneyQuote } from "@/lib/booking/quote-signature";
import {
  getSegmentBookingProgressMessage,
  LIFECYCLE_STAGE_MESSAGES,
  type BookingLifecycleState,
} from "@/lib/booking/lifecycle";
import { executeGatewayRefund } from "@/lib/payments/gateway";
import { planMultimodalJourneysDetailed } from "@/lib/routing/engine";
import { createNotification } from "@/lib/notifications";
import { sendConsentedBookingConfirmation } from "@/lib/notifications/dispatch";
import { logAudit } from "@/lib/audit";
import type { CompleteJourneyOption, JourneySegment } from "@/lib/providers/types";

export interface ExecuteBookingInput {
  userId: string;
  tripRequestId: string;
  paymentOrderId: string;
  idempotencyKey?: string;
  sim?: {
    failOrder?: number;
    timeoutOrder?: number;
    recoveredOnStatusCheck?: boolean;
  };
}

function providerCircuitKey(mode: string, dataSource: string): string {
  if (dataSource === "partner_db") return "TravelOne-PartnerDB";
  if (mode === "flight") return "TravelOne-Sandbox-Flight";
  if (mode === "train" || mode === "suburban_train") return "TravelOne-Sandbox-Rail";
  if (mode.includes("bus")) return "TravelOne-Sandbox-Bus";
  return "TravelOne-Sandbox-Mobility";
}

/**
 * 10-Step Deterministic Booking Orchestrator Service (Saga Pattern):
 * - Atomic ReservationHold consumption lock (prevents concurrent double-booking of same hold)
 * - Circuit-breaker protection & latency telemetry per provider
 * - DB + Provider status verification on timeout before retrying
 * - Auto-creates linked Trip + TripLegs so /trips, /dashboard & /live stay unified
 * - On partial failure: compensates confirmed segments, initiates gateway refund,
 *   and computes replacement alternatives for traveler/admin recovery
 */
export async function executeAuthorizedBookingSaga(input: ExecuteBookingInput) {
  // This build has no live segment-booking adapter. Never let a verified live
  // payment become a confirmed synthetic ticket in production.
  if (process.env.NODE_ENV === "production") {
    throw new Error("PROVIDER_BOOKING_UNAVAILABLE: Automatic provider booking is not enabled in production.");
  }

  const tripRequest = await prisma.tripRequest.findUnique({
    where: { id: input.tripRequestId },
    include: {
      reservationHolds: { orderBy: { createdAt: "desc" }, take: 1 },
      approvals: { orderBy: { approvedAt: "desc" }, take: 1 },
    },
  });
  if (!tripRequest || tripRequest.userId !== input.userId) {
    throw new Error("UNAUTHORIZED: Trip request not found or does not belong to caller.");
  }

  const paymentOrder = await prisma.paymentOrder.findUnique({
    where: { id: input.paymentOrderId },
  });
  if (
    !paymentOrder ||
    paymentOrder.userId !== input.userId ||
    paymentOrder.tripRequestId !== tripRequest.id
  ) {
    throw new Error("UNAUTHORIZED: Payment order does not match this trip request.");
  }
  if (paymentOrder.status !== "verified") {
    throw new Error(
      `PAYMENT_UNVERIFIED: Payment order status is "${paymentOrder.status}". Verified payment is required before booking.`
    );
  }

  const idemKey = input.idempotencyKey?.trim() || `exec-${paymentOrder.id}`;

  // Idempotency guard: return existing booking cleanly on replay
  const existingBooking = await prisma.booking.findUnique({
    where: { idempotencyKey: idemKey },
    include: {
      segments: { orderBy: { segmentOrder: "asc" } },
      events: { orderBy: { createdAt: "asc" } },
      attempts: { orderBy: { createdAt: "asc" } },
      payments: true,
      refunds: true,
    },
  });
  if (existingBooking) {
    return { booking: existingBooking, duplicatePrevented: true };
  }

  const hold = tripRequest.reservationHolds[0];
  const approval = tripRequest.approvals[0];
  if (!hold || !approval) {
    throw new Error("APPROVAL_MISSING: Verified hold and explicit user approval are required.");
  }
  if (hold.expiresAt < new Date()) {
    await prisma.reservationHold.update({ where: { id: hold.id }, data: { status: "expired" } });
    throw new Error("HOLD_EXPIRED: Reservation hold expired before execution. Please re-verify availability.");
  }

  // Atomic consumption lock on the approved hold prevents parallel double-execution
  const holdLock = await prisma.reservationHold.updateMany({
    where: { id: hold.id, status: "approved" },
    data: { status: "consuming" },
  });
  if (holdLock.count === 0) {
    // If already consumed and a booking exists on tripRequest, return it idempotently
    if (tripRequest.masterBookingId) {
      const prior = await prisma.booking.findUnique({
        where: { id: tripRequest.masterBookingId },
        include: {
          segments: { orderBy: { segmentOrder: "asc" } },
          events: { orderBy: { createdAt: "asc" } },
          attempts: { orderBy: { createdAt: "asc" } },
          payments: true,
          refunds: true,
        },
      });
      if (prior) return { booking: prior, duplicatePrevented: true };
    }
    throw new Error("HOLD_CONFLICT: Reservation hold is already being processed or consumed.");
  }

  const selectedOption = tripRequest.selectedOptionJson as unknown as CompleteJourneyOption | null;
  if (!selectedOption || !selectedOption.segments?.length) {
    await prisma.reservationHold.update({ where: { id: hold.id }, data: { status: "approved" } });
    throw new Error("INVALID_OPTION: No selected itinerary found on trip request.");
  }

  const hasDemo = selectedOption.segments.some((s) => !s.partnerRouteId);
  if (hasDemo) {
    const qCheck = verifyJourneyQuote(selectedOption.segments, hold.quoteToken);
    if (!qCheck.valid) {
      await prisma.reservationHold.update({ where: { id: hold.id }, data: { status: "approved" } });
      throw new Error(`QUOTE_INVALID: ${qCheck.reason || "Quote signature check failed."}`);
    }
  }

  const passengers = (approval.passengersJson as { fullName: string; ageCategory?: string }[]) || [];
  const paxCount = Math.max(1, passengers.length);

  let createdBookingId: string | null = null;
  try {
  const bookingCode = generateRecordCode("T1OR");
  const booking = await prisma.booking.create({
    data: {
      bookingCode,
      userId: input.userId,
      tripRequestId: tripRequest.id,
      originAddress: tripRequest.pickupAddress,
      destinationAddress: tripRequest.destinationAddress,
      journeyCategory: selectedOption.category,
      connectionType: selectedOption.connectionType,
      passengerCount: paxCount,
      passengersJson: (approval.passengersJson ?? []) as Prisma.InputJsonValue,
      subtotalInr: hold.subtotalInr,
      taxesAndFeesInr: hold.taxesAndFeesInr,
      discountInr: paymentOrder.discountInr,
      totalPayableInr: paymentOrder.amountInr,
      promoCodeUsed: paymentOrder.promoCode,
      totalDurationMin: selectedOption.totalDurationMin,
      totalCarbonKg: selectedOption.totalCarbonKg,
      status: "confirmed",
      lifecycleState: "BOOKING_IN_PROGRESS",
      idempotencyKey: idemKey,
      segments: {
        create: selectedOption.segments.map((s) => ({
          segmentOrder: s.segmentOrder,
          mode: s.mode,
          providerName: s.providerName,
          dataSource: s.dataSource,
          externalBookingUrl: s.externalBookingUrl || null,
          fromName: s.fromName,
          toName: s.toName,
          fromLat: s.fromLat,
          fromLng: s.fromLng,
          toLat: s.toLat,
          toLng: s.toLng,
          scheduledDepartAt: new Date(s.scheduledDepartAt),
          scheduledArriveAt: new Date(s.scheduledArriveAt),
          platformOrGate: s.platformOrGate || null,
          fareInr: s.fareInr,
          cancellationPolicy: s.cancellationPolicy,
          status: "pending",
          partnerRouteId: s.partnerRouteId || null,
        })),
      },
      payments: {
        create: {
          transactionCode: generateRecordCode("PAY"),
          userId: input.userId,
          paymentOrderId: paymentOrder.id,
          gateway: paymentOrder.gateway,
          method: paymentOrder.method,
          gatewayOrderId: paymentOrder.gatewayOrderId,
          gatewayPayId: paymentOrder.gatewayPaymentId,
          amountInr: paymentOrder.amountInr,
          gstAmountInr: paymentOrder.gstAmountInr,
          commissionInr: Math.round(Number(hold.subtotalInr) * 0.05),
          status: "captured",
        },
      },
    },
    include: { segments: { orderBy: { segmentOrder: "asc" } } },
  });
  createdBookingId = booking.id;

  const recordEvent = async (
    state: BookingLifecycleState,
    message: string,
    details: Record<string, unknown> = {}
  ) => {
    await prisma.bookingEvent.create({
      data: {
        bookingId: booking.id,
        lifecycleState: state,
        stageMessage: message,
        detailsJson: details as unknown as Prisma.InputJsonValue,
      },
    });
  };

  await recordEvent("PAYMENT_VERIFIED", LIFECYCLE_STAGE_MESSAGES.PAYMENT_VERIFIED, {
    orderCode: paymentOrder.orderCode,
    gateway: paymentOrder.gateway,
  });
  await recordEvent("BOOKING_IN_PROGRESS", LIFECYCLE_STAGE_MESSAGES.BOOKING_IN_PROGRESS);

  // Safest booking sequence: scarce main transport FIRST -> transfer -> first_mile -> last_mile
  const prioritized = [...selectedOption.segments].sort((a, b) => {
    const rank = (r: JourneySegment["role"]) =>
      r === "main" ? 1 : r === "transfer" ? 2 : r === "first_mile" ? 3 : 4;
    return rank(a.role) - rank(b.role);
  });

  const allowSim = (process.env.NODE_ENV as string) !== "production";
  const simOpts = allowSim ? input.sim : undefined;

  const confirmedSegmentOrders: {
    seg: JourneySegment;
    dbId: string;
    ref: string | null;
  }[] = [];
  let failedOrder: number | null = null;
  let failedSegObj: JourneySegment | null = null;
  let failureReason = "";

  for (const seg of prioritized) {
    const dbSeg = booking.segments.find((s) => s.segmentOrder === seg.segmentOrder)!;
    const segIdemKey = `${idemKey}-seg-${seg.segmentOrder}`;
    const circuitKey = providerCircuitKey(seg.mode, seg.dataSource);

    await recordEvent("BOOKING_IN_PROGRESS", getSegmentBookingProgressMessage(seg.mode), {
      segmentOrder: seg.segmentOrder,
      provider: seg.providerName,
    });

    // Circuit Breaker check before calling provider
    if (!canCallProvider(circuitKey)) {
      failedOrder = seg.segmentOrder;
      failedSegObj = seg;
      failureReason = `Provider circuit breaker OPEN for ${circuitKey} due to repeated upstream failures.`;
      await prisma.bookingSegment.update({ where: { id: dbSeg.id }, data: { status: "failed" } });
      await prisma.bookingAttempt.create({
        data: {
          bookingId: booking.id,
          segmentOrder: seg.segmentOrder,
          attemptNumber: 1,
          providerName: seg.providerName,
          idempotencyKey: segIdemKey,
          outcome: "failed",
          errorMessage: failureReason,
        },
      });
      break;
    }

    const t0 = Date.now();
    if (seg.partnerRouteId) {
      const seatHold = await prisma.partnerRoute.updateMany({
        where: { id: seg.partnerRouteId, isActive: true, seatsAvailable: { gte: paxCount } },
        data: { seatsAvailable: { decrement: paxCount } },
      });
      if (seatHold.count === 0) {
        failedOrder = seg.segmentOrder;
        failedSegObj = seg;
        failureReason = `Partner seats sold out on ${seg.providerName}.`;
        recordProviderFailure(circuitKey, failureReason, Date.now() - t0);
        await prisma.bookingAttempt.create({
          data: {
            bookingId: booking.id,
            segmentOrder: seg.segmentOrder,
            attemptNumber: 1,
            providerName: seg.providerName,
            idempotencyKey: segIdemKey,
            outcome: "failed",
            errorMessage: failureReason,
            durationMs: Date.now() - t0,
          },
        });
        await prisma.bookingSegment.update({ where: { id: dbSeg.id }, data: { status: "failed" } });
        break;
      }
    }

    let resp = await SandboxTransportAdapter.bookSegment(seg, segIdemKey, simOpts);
    let recoveredViaStatusCheck = false;

    // Timeout recovery: check DB attempt log AND provider status BEFORE retrying
    if (resp.status === "timeout") {
      await recordEvent(
        "BOOKING_IN_PROGRESS",
        `Segment #${seg.segmentOrder} timed out — checking existing booking status before retrying…`
      );
      const dbPrior = await prisma.bookingAttempt.findFirst({
        where: { idempotencyKey: segIdemKey, outcome: "confirmed" },
      });
      const statusCheck = dbPrior?.providerRef
        ? { exists: true, status: "confirmed" as const, providerBookingRef: dbPrior.providerRef }
        : await SandboxTransportAdapter.checkBookingStatus(seg, segIdemKey, simOpts);

      if (statusCheck.exists && statusCheck.status === "confirmed") {
        resp = {
          status: "confirmed",
          providerBookingRef: statusCheck.providerBookingRef,
          ticketQrPayload: `TRAVELONE-SANDBOX|${statusCheck.providerBookingRef}|${seg.fromName}|${seg.toName}`,
          message: "Recovered confirmed booking via status check after provider timeout.",
          nonRefundableInr: 0,
        };
        recoveredViaStatusCheck = true;
        recordProviderSuccess(circuitKey, Date.now() - t0);
        await prisma.bookingAttempt.create({
          data: {
            bookingId: booking.id,
            segmentOrder: seg.segmentOrder,
            attemptNumber: 2,
            providerName: seg.providerName,
            idempotencyKey: segIdemKey,
            outcome: "timeout_recovered",
            providerRef: resp.providerBookingRef,
            durationMs: Date.now() - t0,
          },
        });
      } else {
        resp = await SandboxTransportAdapter.bookSegment(seg, segIdemKey);
      }
    }

    if (resp.status === "failed") {
      failedOrder = seg.segmentOrder;
      failedSegObj = seg;
      failureReason = resp.message;
      recordProviderFailure(circuitKey, failureReason, Date.now() - t0);
      await prisma.bookingAttempt.create({
        data: {
          bookingId: booking.id,
          segmentOrder: seg.segmentOrder,
          attemptNumber: 1,
          providerName: seg.providerName,
          idempotencyKey: segIdemKey,
          outcome: "failed",
          errorMessage: resp.message,
          durationMs: Date.now() - t0,
        },
      });
      await prisma.bookingSegment.update({ where: { id: dbSeg.id }, data: { status: "failed" } });
      break;
    }

    if (!recoveredViaStatusCheck) {
      recordProviderSuccess(circuitKey, Date.now() - t0);
      await prisma.bookingAttempt.create({
        data: {
          bookingId: booking.id,
          segmentOrder: seg.segmentOrder,
          attemptNumber: 1,
          providerName: seg.providerName,
          idempotencyKey: segIdemKey,
          outcome: "confirmed",
          providerRef: resp.providerBookingRef,
          durationMs: Date.now() - t0,
        },
      });
    }
    await prisma.bookingSegment.update({
      where: { id: dbSeg.id },
      data: {
        status: resp.status === "external_required" ? "external_required" : "confirmed",
        providerBookingRef: resp.providerBookingRef,
      },
    });
    confirmedSegmentOrders.push({ seg, dbId: dbSeg.id, ref: resp.providerBookingRef });
  }

  let finalLifecycle: BookingLifecycleState = "BOOKING_CONFIRMED";
  let finalStatus = "confirmed";
  let disruptionAlert: string | null = null;
  let linkedTripId: string | null = null;

  if (failedOrder !== null) {
    let totalNonRefundable = 0;
    for (const conf of confirmedSegmentOrders) {
      const cancelRes = await SandboxTransportAdapter.cancelSegment({
        mode: conf.seg.mode,
        fareInr: conf.seg.fareInr,
        providerBookingRef: conf.ref,
      });
      totalNonRefundable += cancelRes.nonRefundableInr;
      await prisma.bookingSegment.update({
        where: { id: conf.dbId },
        data: { status: "cancelled" },
      });
      if (conf.seg.partnerRouteId) {
        await prisma.partnerRoute.update({
          where: { id: conf.seg.partnerRouteId },
          data: { seatsAvailable: { increment: paxCount } },
        });
      }
      await prisma.bookingAttempt.create({
        data: {
          bookingId: booking.id,
          segmentOrder: conf.seg.segmentOrder,
          attemptNumber: 99,
          providerName: conf.seg.providerName,
          idempotencyKey: `${idemKey}-rollback-${conf.seg.segmentOrder}`,
          outcome: "compensated",
          providerRef: conf.ref,
          errorMessage: `Saga rollback after Segment #${failedOrder} failed`,
        },
      });
    }

    await prisma.bookingSegment.updateMany({
      where: { bookingId: booking.id, status: "pending" },
      data: { status: "cancelled" },
    });

    // Compute replacement alternatives automatically for recovery UI
    const recoveryOptions = failedSegObj
      ? planMultimodalJourneysDetailed({
          origin: tripRequest.pickupAddress,
          destination: tripRequest.destinationAddress,
          tripType: "one_way",
          travelDate: tripRequest.departureDate,
          departureTime: tripRequest.departureTime,
          adults: tripRequest.adults,
          children: tripRequest.children,
          seniors: tripRequest.seniors,
          luggage: (tripRequest.luggage as "light" | "medium" | "heavy") || "medium",
          avoidModes: [failedSegObj.mode],
        })
          .journeys.slice(0, 2)
          .map((alt) => ({
            category: alt.category,
            modesUsed: alt.modesUsed,
            totalFareInr: alt.totalFareInr,
            totalDurationMin: alt.totalDurationMin,
          }))
      : [];

    const paidAmt = Number(paymentOrder.amountInr);
    const refundAmt = Math.max(0, paidAmt - totalNonRefundable);
    const isPartialRefund = totalNonRefundable > 0 && refundAmt < paidAmt;

    // Release promo code usage if one was claimed
    if (paymentOrder.promoCode) {
      await prisma.promoCode
        .updateMany({
          where: { code: paymentOrder.promoCode, usedCount: { gt: 0 } },
          data: { usedCount: { decrement: 1 } },
        })
        .catch(() => {});
    }

    // Execute refund via gateway adapter
    const gwRefund = await executeGatewayRefund({
      gateway: paymentOrder.gateway,
      gatewayPaymentId: paymentOrder.gatewayPaymentId,
      amountInr: refundAmt,
      idempotencyKey: `rfnd-${booking.id}`,
    });

    finalLifecycle = isPartialRefund ? "PARTIALLY_REFUNDED" : "REFUNDED";
    finalStatus = "partial_failure";
    disruptionAlert = `Segment #${failedOrder} failed (${failureReason}). Saga rolled back ${confirmedSegmentOrders.length} prior segment(s). Refund of ₹${refundAmt} initiated${
      totalNonRefundable > 0 ? ` (₹${totalNonRefundable} non-refundable provider fee disclosed)` : ""
    }.`;

    await prisma.refundRecord.create({
      data: {
        refundCode: generateRecordCode("RFD"),
        bookingId: booking.id,
        userId: input.userId,
        gateway: gwRefund.gateway,
        gatewayRefundId: gwRefund.gatewayRefundId,
        amountInr: refundAmt,
        nonRefundableFeeInr: totalNonRefundable,
        refundType: isPartialRefund ? "partial" : "full",
        reason: disruptionAlert,
        status: isPartialRefund ? "partially_refunded" : "refunded",
      },
    });
    await prisma.paymentTransaction.updateMany({
      where: { bookingId: booking.id },
      data: { status: "refunded", refundAmountInr: refundAmt },
    });
    await recordEvent(finalLifecycle, disruptionAlert, {
      failedOrder,
      refundAmt,
      totalNonRefundable,
      recoveryOptions,
    });
  } else {
    // Auto-create linked Trip + TripLegs so /trips, /dashboard, /live & FluidCloud stay unified!
    const lastArrive = selectedOption.segments[selectedOption.segments.length - 1]?.scheduledArriveAt;
    const syncedTrip = await prisma.trip.create({
      data: {
        recordCode: generateRecordCode("TRV"),
        title: `${tripRequest.pickupAddress.split(",")[0]} → ${tripRequest.destinationAddress.split(",")[0]} (${bookingCode})`,
        origin: tripRequest.pickupAddress,
        destination: tripRequest.destinationAddress,
        startDate: new Date(tripRequest.departureDate),
        endDate: lastArrive ? new Date(lastArrive) : new Date(tripRequest.departureDate),
        mode: "mixed",
        budgetInr: paymentOrder.amountInr,
        actualSpendInr: paymentOrder.amountInr,
        status: "active",
        notes: `Booked automatically by TravelOne Orchestrator (${bookingCode}).`,
        ownerId: input.userId,
        legs: {
          create: [...confirmedSegmentOrders].sort((a, b) => a.seg.segmentOrder - b.seg.segmentOrder).map((c, idx) => ({
            legOrder: idx + 1,
            mode: c.seg.mode,
            providerName: c.seg.providerName,
            bookingRef: c.ref,
            fromLocation: c.seg.fromName,
            toLocation: c.seg.toName,
            departureAt: new Date(c.seg.scheduledDepartAt),
            arrivalAt: new Date(c.seg.scheduledArriveAt),
            fareInr: c.seg.fareInr,
            bookingStatus: "confirmed",
          })),
        },
      },
    });
    linkedTripId = syncedTrip.id;

    await recordEvent("BOOKING_CONFIRMED", LIFECYCLE_STAGE_MESSAGES.BOOKING_CONFIRMED, {
      segmentsConfirmed: confirmedSegmentOrders.length,
      syncedTripId: syncedTrip.id,
    });
  }

  await prisma.$transaction([
    prisma.booking.update({
      where: { id: booking.id },
      data: {
        status: finalStatus,
        lifecycleState: finalLifecycle,
        disruptionAlert,
        ...(linkedTripId ? { tripId: linkedTripId } : {}),
      },
    }),
    prisma.reservationHold.update({
      where: { id: hold.id },
      data: { status: failedOrder ? "released" : "consumed" },
    }),
    prisma.tripRequest.update({
      where: { id: tripRequest.id },
      data: {
        lifecycleState: finalLifecycle,
        masterBookingId: booking.id,
      },
    }),
  ]);

  if (failedOrder === null) {
    await sendConsentedBookingConfirmation({
      userId: input.userId,
      bookingId: booking.id,
      bookingCode,
      origin: tripRequest.pickupAddress,
      destination: tripRequest.destinationAddress,
      totalPayableInr: Number(paymentOrder.amountInr),
      segmentCount: selectedOption.segments.length,
    });
  } else {
    await createNotification({
      userId: input.userId,
      type: "trip",
      title: `Booking Recovery Executed (${bookingCode})`,
      message: disruptionAlert!,
      linkUrl: `/live/${booking.id}`,
    });
  }

  await logAudit({
    actorId: input.userId,
    action: failedOrder === null ? "ORCHESTRATOR_CONFIRMED" : "ORCHESTRATOR_ROLLBACK",
    entityType: "Booking",
    entityId: booking.id,
    summary: `${bookingCode} -> ${finalLifecycle} (${selectedOption.segments.length} segments)`,
  });

  const finalBooking = await prisma.booking.findUnique({
    where: { id: booking.id },
    include: {
      segments: { orderBy: { segmentOrder: "asc" } },
      events: { orderBy: { createdAt: "asc" } },
      attempts: { orderBy: { createdAt: "asc" } },
      payments: true,
      refunds: true,
    },
  });

  return { booking: finalBooking!, duplicatePrevented: false };
  } catch (err) {
    // Release consuming hold lock & flag RECOVERY_REQUIRED on unexpected failure
    await prisma.reservationHold
      .updateMany({ where: { id: hold.id, status: "consuming" }, data: { status: "released" } })
      .catch(() => {});
    if (createdBookingId) {
      await prisma.booking
        .update({
          where: { id: createdBookingId },
          data: {
            lifecycleState: "RECOVERY_REQUIRED",
            disruptionAlert: "Unexpected orchestration interruption — escalated for recovery.",
          },
        })
        .catch(() => {});
    }
    throw err;
  }
}
