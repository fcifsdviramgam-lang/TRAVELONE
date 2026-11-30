import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { assertModuleEnabled } from "@/lib/module-guard";
import { parseJsonBody } from "@/lib/http";
import { generateRecordCode } from "@/lib/format";
import { verifyJourneyQuote } from "@/lib/booking/quote-signature";
import { productionBookingDisabledResponse } from "@/lib/booking/execution-policy";
import { runBookingSaga } from "@/lib/booking/saga";
import { calculatePromoDiscount, executePaymentCapture } from "@/lib/payments/gateway";
import { computeProposalPricing } from "@/lib/ai/auto-booker";
import { createNotification } from "@/lib/notifications";
import { logAudit } from "@/lib/audit";
import type { CompleteJourneyOption, JourneySegment } from "@/lib/providers/types";

const confirmSchema = z.object({
  proposalId: z.string().uuid(),
  paymentMethod: z.enum(["upi", "card", "netbanking", "wallet"]).default("upi"),
  promoCode: z.string().max(40).optional().nullable(),
  idempotencyKey: z.string().min(8).max(80).optional(),
  syncToTripLegs: z.boolean().default(true),
  passengers: z
    .array(
      z.object({
        fullName: z.string().min(2).max(120),
        ageCategory: z.enum(["adult", "child", "senior", "infant"]).default("adult"),
        accessibilityNeeds: z.string().max(120).optional(),
      })
    )
    .min(1)
    .max(20),
});

export async function POST(req: Request) {
  const modErr = await assertModuleEnabled("ai");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "ai:use")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const bookingDisabled = productionBookingDisabledResponse();
  if (bookingDisabled) return bookingDisabled;

  const parsed = await parseJsonBody(req, confirmSchema);
  if (parsed.error) return parsed.error;
  const d = parsed.data;

  let claimedPromoId: string | null = null;
  const reservedPartnerRoutes: { routeId: string; seats: number }[] = [];

  try {
    const proposal = await prisma.aiBookingProposal.findUnique({
      where: { id: d.proposalId },
    });
    if (!proposal || proposal.userId !== user.id) {
      return NextResponse.json({ error: "AI booking proposal not found." }, { status: 404 });
    }
    if (proposal.status === "booked" && proposal.bookingId) {
      const existingBooking = await prisma.booking.findUnique({
        where: { id: proposal.bookingId },
        include: { segments: { orderBy: { segmentOrder: "asc" } }, payments: true },
      });
      return NextResponse.json({
        booking: existingBooking,
        duplicatePrevented: true,
      });
    }
    if (proposal.status !== "pending_confirmation") {
      return NextResponse.json(
        { error: `Cannot book proposal with status "${proposal.status}".` },
        { status: 409 }
      );
    }
    // Atomic lock prevents parallel double-booking of the same AI proposal
    const propLock = await prisma.aiBookingProposal.updateMany({
      where: { id: proposal.id, status: "pending_confirmation" },
      data: { status: "booking_in_progress" },
    });
    if (propLock.count === 0) {
      return NextResponse.json(
        { error: "This AI booking proposal is already being processed." },
        { status: 409 }
      );
    }
    if (proposal.expiresAt < new Date()) {
      await prisma.aiBookingProposal.update({
        where: { id: proposal.id },
        data: { status: "expired" },
      });
      return NextResponse.json(
        { error: "15-minute fare hold expired. Please re-run AI Search to re-verify availability." },
        { status: 410 }
      );
    }

    const selectedOption = proposal.selectedOptionJson as unknown as CompleteJourneyOption;
    const segments: JourneySegment[] = selectedOption.segments || [];
    const paxCount = d.passengers.length;
    const idemKey = d.idempotencyKey?.trim() || `ai-prop-${proposal.id}`;

    // 1. Verify HMAC quote signature for non-partner segments
    const hasDemoSegments = segments.some((s) => !s.partnerRouteId);
    if (hasDemoSegments) {
      const qCheck = verifyJourneyQuote(segments, proposal.quoteToken);
      if (!qCheck.valid) {
        return NextResponse.json(
          { error: qCheck.reason || "Fare quote verification failed. Please re-run AI Search." },
          { status: 400 }
        );
      }
    }

    // 2. Re-verify Partner routes & atomically hold seats
    const verifiedSegments: JourneySegment[] = [];
    for (const s of segments) {
      let fare = Math.round(s.fareInr);
      let providerName = s.providerName;

      if (s.partnerRouteId) {
        const route = await prisma.partnerRoute.findUnique({
          where: { id: s.partnerRouteId },
          include: { partner: { select: { businessName: true, approvalStatus: true } } },
        });
        if (!route || !route.isActive || route.partner.approvalStatus !== "approved") {
          throw new Error("PARTNER_UNAVAILABLE: Partner route is no longer available.");
        }
        const hold = await prisma.partnerRoute.updateMany({
          where: { id: route.id, isActive: true, seatsAvailable: { gte: paxCount } },
          data: { seatsAvailable: { decrement: paxCount } },
        });
        if (hold.count === 0) {
          throw new Error(
            `SEATS_SOLD_OUT: Insufficient seats on ${route.partner.businessName}.`
          );
        }
        reservedPartnerRoutes.push({ routeId: route.id, seats: paxCount });
        fare = Math.round(Number(route.fareInr) * paxCount);
        providerName = `${route.partner.businessName} (Verified Partner)`;
      }
      verifiedSegments.push({ ...s, fareInr: fare, providerName });
    }

    const subtotalInr = verifiedSegments.reduce((sum, s) => sum + Math.max(0, s.fareInr), 0);

    // 3. Revenue settings & Atomic Promo redemption
    const revRow = await prisma.appSetting
      .findUnique({ where: { key: "revenue_config" } })
      .catch(() => null);
    const revCfg =
      (revRow?.value as {
        convenienceFeeInr?: number;
        gstPct?: number;
        defaultCommissionPct?: number;
      } | null) || {};
    const convenienceFeeInr = Number(revCfg.convenienceFeeInr ?? 49);
    const gstPct = Number(revCfg.gstPct ?? 5);
    const commissionPct = Number(revCfg.defaultCommissionPct ?? 5);

    let discountInr = 0;
    let appliedPromo: string | null = null;
    const rawPromo = d.promoCode !== undefined ? d.promoCode : proposal.promoCode;
    if (rawPromo && rawPromo.trim()) {
      const code = rawPromo.trim().toUpperCase();
      const promo = await prisma.promoCode.findUnique({ where: { code } });
      if (promo && promo.isActive && (!promo.expiresAt || promo.expiresAt > new Date())) {
        const computed = calculatePromoDiscount({
          subtotalInr,
          discountType: promo.discountType,
          discountValue: Number(promo.discountValue),
          maxDiscountInr: Number(promo.maxDiscountInr),
          minOrderInr: Number(promo.minOrderInr),
        });
        if (computed > 0) {
          const claimed = await prisma.promoCode.updateMany({
            where: { id: promo.id, isActive: true, usedCount: { lt: promo.usageLimit } },
            data: { usedCount: { increment: 1 } },
          });
          if (claimed.count === 1) {
            claimedPromoId = promo.id;
            discountInr = computed;
            appliedPromo = code;
          }
        }
      }
    }

    const pricing = computeProposalPricing({
      subtotalInr,
      convenienceFeeInr,
      gstPct,
      discountInr,
    });
    const commissionInr = Math.round((subtotalInr * commissionPct) / 100);

    // 4. Execute user-approved payment capture
    const payRes = await executePaymentCapture({
      amountInr: pricing.totalPayableInr,
      method: d.paymentMethod,
      idempotencyKey: idemKey,
    });
    if (payRes.status === "created") {
      await prisma.aiBookingProposal.update({
        where: { id: proposal.id },
        data: { status: "pending_confirmation" },
      });
      return NextResponse.json(
        {
          requiresClientCheckout: true,
          gateway: payRes.gateway,
          gatewayOrderId: payRes.gatewayOrderId,
          clientSecretOrKey: payRes.clientSecretOrKey,
          amountInr: pricing.totalPayableInr,
          message: "Complete live gateway payment on /autonomous to execute booking.",
        },
        { status: 202 }
      );
    }
    if (payRes.status !== "captured") {
      throw new Error("PAYMENT_FAILED: Payment capture failed.");
    }

    // 5. Execute AI Booking Saga across all trip segments
    const saga = runBookingSaga(verifiedSegments);
    const isPartialFailure = saga.overallStatus === "partial_failure";
    const bookingCode = generateRecordCode("T1AI");

    // 6. Ensure a linked Trip exists so AI-booked trips appear in BOTH /trips AND /live
    let targetTripId = proposal.tripId;
    if (!targetTripId && !isPartialFailure) {
      const lastArrive = verifiedSegments[verifiedSegments.length - 1]?.scheduledArriveAt;
      const newTrip = await prisma.trip.create({
        data: {
          recordCode: generateRecordCode("TRV"),
          title: `${proposal.origin} to ${proposal.destination} (AI Booked)`,
          origin: proposal.origin,
          destination: proposal.destination,
          startDate: new Date(proposal.travelDate),
          endDate: lastArrive ? new Date(lastArrive) : new Date(proposal.travelDate),
          mode: "mixed",
          budgetInr: pricing.totalPayableInr,
          actualSpendInr: pricing.totalPayableInr,
          status: "active",
          notes: `Booked automatically by TravelOne AI Agent (${bookingCode}).`,
          ownerId: user.id,
        },
      });
      targetTripId = newTrip.id;
    }

    // 7. Persist Unified Booking, Segments, Payment, TripLegs & Proposal update
    const booking = await prisma.booking.create({
      data: {
        bookingCode,
        userId: user.id,
        tripId: targetTripId,
        originAddress: proposal.origin,
        destinationAddress: proposal.destination,
        journeyCategory: `AI Auto-Booked • ${selectedOption.category}`,
        connectionType: selectedOption.connectionType,
        passengerCount: paxCount,
        passengersJson: d.passengers as unknown as Prisma.InputJsonValue,
        subtotalInr: pricing.subtotalInr,
        taxesAndFeesInr: pricing.convenienceFeeInr + pricing.gstAmountInr,
        discountInr: isPartialFailure ? 0 : pricing.discountInr,
        totalPayableInr: pricing.totalPayableInr,
        promoCodeUsed: isPartialFailure ? null : appliedPromo,
        totalDurationMin: selectedOption.totalDurationMin,
        totalCarbonKg: selectedOption.totalCarbonKg,
        status: isPartialFailure ? "partial_failure" : "confirmed",
        disruptionAlert: isPartialFailure ? saga.summary : null,
        idempotencyKey: idemKey,
        segments: {
          create: verifiedSegments.map((s) => {
            const out = saga.outcomes.find((o) => o.segmentOrder === s.segmentOrder);
            return {
              segmentOrder: s.segmentOrder,
              mode: s.mode,
              providerName: s.providerName,
              dataSource: s.dataSource,
              providerBookingRef: out?.providerBookingRef || null,
              externalBookingUrl: out?.externalBookingUrl || s.externalBookingUrl || null,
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
              status: out?.status || "confirmed",
              partnerRouteId: s.partnerRouteId || null,
            };
          }),
        },
        payments: {
          create: {
            transactionCode: generateRecordCode("PAY"),
            userId: user.id,
            gateway: payRes.gateway,
            method: d.paymentMethod,
            gatewayOrderId: payRes.gatewayOrderId,
            gatewayPayId: payRes.gatewayPayId,
            amountInr: pricing.totalPayableInr,
            gstAmountInr: pricing.gstAmountInr,
            commissionInr: isPartialFailure ? 0 : commissionInr,
            status: isPartialFailure ? "refunded" : "captured",
            refundAmountInr: isPartialFailure ? pricing.totalPayableInr : 0,
          },
        },
      },
      include: {
        segments: { orderBy: { segmentOrder: "asc" } },
        payments: true,
      },
    });

    // 8. Automatically sync all confirmed segments into TripLegs & update Trip status/spend
    let syncedLegsCount = 0;
    if (!isPartialFailure && targetTripId && d.syncToTripLegs) {
      const existingLegCount = await prisma.tripLeg.count({ where: { tripId: targetTripId } });
      await prisma.tripLeg.createMany({
        data: booking.segments.map((seg, idx) => ({
          tripId: targetTripId!,
          legOrder: existingLegCount + idx + 1,
          mode: seg.mode,
          providerName: seg.providerName,
          bookingRef: seg.providerBookingRef,
          fromLocation: seg.fromName,
          toLocation: seg.toName,
          departureAt: seg.scheduledDepartAt,
          arrivalAt: seg.scheduledArriveAt,
          fareInr: seg.fareInr,
          bookingStatus: seg.status === "confirmed" ? "confirmed" : "planned",
          notes: `Booked by TravelOne AI (${bookingCode})`,
        })),
      });
      syncedLegsCount = booking.segments.length;

      // Update existing Trip actualSpend & status (only increment if trip already existed)
      if (proposal.tripId) {
        await prisma.trip.update({
          where: { id: proposal.tripId },
          data: {
            status: "active",
            actualSpendInr: { increment: pricing.totalPayableInr },
            version: { increment: 1 },
          },
        });
      }
    }

    await prisma.aiBookingProposal.update({
      where: { id: proposal.id },
      data: {
        status: isPartialFailure ? "partial_failure" : "booked",
        bookingId: booking.id,
        tripId: targetTripId,
      },
    });

    await createNotification({
      userId: user.id,
      type: "trip",
      title: `AI Booked Your Full Trip (${bookingCode})`,
      message: `${proposal.origin} → ${proposal.destination}: ${booking.segments.length} segments confirmed & synced to your Trip Itinerary (₹${pricing.totalPayableInr}).`,
      linkUrl: `/live/${booking.id}`,
    });

    await logAudit({
      actorId: user.id,
      action: "AI_AUTO_BOOKED",
      entityType: "Booking",
      entityId: booking.id,
      summary: `AI booked ${bookingCode} from proposal ${proposal.proposalCode} (${booking.segments.length} segments, ₹${pricing.totalPayableInr})`,
    });

    return NextResponse.json(
      {
        booking: {
          ...booking,
          subtotalInr: Number(booking.subtotalInr),
          taxesAndFeesInr: Number(booking.taxesAndFeesInr),
          discountInr: Number(booking.discountInr),
          totalPayableInr: Number(booking.totalPayableInr),
          segments: booking.segments.map((s) => ({ ...s, fareInr: Number(s.fareInr) })),
          payments: booking.payments.map((p) => ({
            ...p,
            amountInr: Number(p.amountInr),
            gstAmountInr: Number(p.gstAmountInr),
          })),
        },
        tripId: targetTripId,
        syncedLegsCount,
        saga,
      },
      { status: 201 }
    );
  } catch (err) {
    await prisma.aiBookingProposal
      .updateMany({
        where: { id: d.proposalId, status: "booking_in_progress" },
        data: { status: "pending_confirmation" },
      })
      .catch(() => {});
    if (claimedPromoId) {
      await prisma.promoCode
        .updateMany({
          where: { id: claimedPromoId, usedCount: { gt: 0 } },
          data: { usedCount: { decrement: 1 } },
        })
        .catch(() => {});
    }
    for (const held of reservedPartnerRoutes) {
      await prisma.partnerRoute
        .update({
          where: { id: held.routeId },
          data: { seatsAvailable: { increment: held.seats } },
        })
        .catch(() => {});
    }

    const msg = err instanceof Error ? err.message : "";
    if (msg.startsWith("SEATS_SOLD_OUT:") || msg.startsWith("PARTNER_UNAVAILABLE:")) {
      return NextResponse.json({ error: msg.replace(/^[A-Z_]+:\s*/, "") }, { status: 409 });
    }
    if (msg.startsWith("PAYMENT_FAILED:")) {
      return NextResponse.json({ error: msg.replace(/^PAYMENT_FAILED:\s*/, "") }, { status: 402 });
    }
    console.error("AI confirm-book error:", err);
    return NextResponse.json({ error: "AI booking execution failed." }, { status: 500 });
  }
}
