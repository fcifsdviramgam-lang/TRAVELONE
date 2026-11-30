import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";
import { generateRecordCode } from "@/lib/format";
import { runBookingSaga } from "@/lib/booking/saga";
import { productionBookingDisabledResponse } from "@/lib/booking/execution-policy";
import { strictSegmentSchema } from "@/lib/booking/validation";
import { verifyJourneyQuote } from "@/lib/booking/quote-signature";
import { calculatePromoDiscount, executePaymentCapture } from "@/lib/payments/gateway";
import { logAudit } from "@/lib/audit";
import { createNotification } from "@/lib/notifications";
import type { JourneySegment, TransportMode } from "@/lib/providers/types";

const bookingSchema = z.object({
  originAddress: z.string().min(2).max(200),
  destinationAddress: z.string().min(2).max(200),
  journeyCategory: z.string().max(60).default("Best Overall"),
  connectionType: z.enum(["self_transfer", "protected"]).default("self_transfer"),
  totalDurationMin: z.coerce.number().int().min(1).max(20000),
  totalCarbonKg: z.coerce.number().min(0).max(50000).default(0),
  paymentMethod: z.enum(["upi", "card", "netbanking", "wallet"]).default("upi"),
  promoCode: z.string().max(40).optional(),
  idempotencyKey: z.string().min(8).max(80).optional(),
  quoteToken: z.string().min(10).max(200).optional(),
  simulateFailSegmentOrder: z.number().int().min(1).max(20).optional(),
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
  segments: z.array(strictSegmentSchema).min(1).max(12),
});

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const mineOnly = new URL(req.url).searchParams.get("mine") === "true";
  const bookings = await prisma.booking.findMany({
    where: mineOnly || !isElevatedRole(user.role) ? { userId: user.id } : {},
    include: {
      segments: { orderBy: { segmentOrder: "asc" } },
      payments: { orderBy: { createdAt: "desc" } },
      shareLinks: { where: { revokedAt: null }, orderBy: { createdAt: "desc" } },
      user: { select: { fullName: true, email: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 50,
  });

  return NextResponse.json({
    bookings: bookings.map((b) => ({
      ...b,
      subtotalInr: Number(b.subtotalInr),
      taxesAndFeesInr: Number(b.taxesAndFeesInr),
      discountInr: Number(b.discountInr),
      totalPayableInr: Number(b.totalPayableInr),
      segments: b.segments.map((s) => ({ ...s, fareInr: Number(s.fareInr) })),
      payments: b.payments.map((p) => ({
        ...p,
        amountInr: Number(p.amountInr),
        gstAmountInr: Number(p.gstAmountInr),
        commissionInr: Number(p.commissionInr),
        refundAmountInr: Number(p.refundAmountInr),
      })),
    })),
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  // The legacy booking route uses a sandbox capture and local saga references.
  // Keep that path out of production until provider-backed booking is enabled.
  const bookingDisabled = productionBookingDisabledResponse();
  if (bookingDisabled) return bookingDisabled;

  let claimedPromoId: string | null = null;
  const reservedPartnerRoutes: { routeId: string; seats: number }[] = [];

  try {
    const body = await req.json();
    const parsed = bookingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid booking request" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const paxCount = d.passengers.length;
    const idemKey =
      d.idempotencyKey?.trim() || `${user.id}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    // 1. Idempotency guard (scoped to requesting user)
    const existing = await prisma.booking.findUnique({
      where: { idempotencyKey: idemKey },
      include: { segments: { orderBy: { segmentOrder: "asc" } } },
    });
    if (existing) {
      if (existing.userId !== user.id && !isElevatedRole(user.role)) {
        return NextResponse.json({ error: "Duplicate idempotency key conflict." }, { status: 409 });
      }
      return NextResponse.json({
        booking: {
          ...existing,
          subtotalInr: Number(existing.subtotalInr),
          taxesAndFeesInr: Number(existing.taxesAndFeesInr),
          discountInr: Number(existing.discountInr),
          totalPayableInr: Number(existing.totalPayableInr),
          segments: existing.segments.map((s) => ({ ...s, fareInr: Number(s.fareInr) })),
        },
        duplicatePrevented: true,
      });
    }

    // 1b. Verify HMAC-signed search quote for non-partner segments so fares cannot be tampered
    const hasDemoSegments = d.segments.some((s) => !s.partnerRouteId);
    if (hasDemoSegments) {
      const qCheck = verifyJourneyQuote(d.segments, d.quoteToken);
      if (!qCheck.valid) {
        return NextResponse.json(
          { error: qCheck.reason || "Invalid fare quote. Please search again." },
          { status: 400 }
        );
      }
    }

    // 2. Server-side Partner fare & seat verification + atomic seat reservation
    const verifiedSegments: JourneySegment[] = [];
    for (const s of d.segments) {
      let authoritativeFare = Math.round(s.fareInr);
      let authoritativeProvider = s.providerName;

      if (s.partnerRouteId) {
        const route = await prisma.partnerRoute.findUnique({
          where: { id: s.partnerRouteId },
          include: { partner: { select: { businessName: true, approvalStatus: true } } },
        });
        if (!route || !route.isActive || route.partner.approvalStatus !== "approved") {
          throw new Error("PARTNER_UNAVAILABLE: Selected partner route is no longer active.");
        }
        // Atomic seat hold prevents overselling under concurrency
        const seatHold = await prisma.partnerRoute.updateMany({
          where: { id: route.id, isActive: true, seatsAvailable: { gte: paxCount } },
          data: { seatsAvailable: { decrement: paxCount } },
        });
        if (seatHold.count === 0) {
          throw new Error(
            `SEATS_SOLD_OUT: Not enough seats remaining on ${route.partner.businessName} (${route.originCity} → ${route.destCity}).`
          );
        }
        reservedPartnerRoutes.push({ routeId: route.id, seats: paxCount });
        authoritativeFare = Math.round(Number(route.fareInr) * paxCount);
        authoritativeProvider = `${route.partner.businessName} (Verified Partner)`;
      }

      verifiedSegments.push({
        id: s.id || `seg-${s.segmentOrder}`,
        segmentOrder: s.segmentOrder,
        role: s.role,
        mode: s.mode as TransportMode,
        providerName: authoritativeProvider,
        isAc: true,
        refundable: true,
        dataSource: s.partnerRouteId ? "partner_db" : s.dataSource,
        priceStatus: s.partnerRouteId ? "confirmed_partner" : "estimated_demo",
        externalBookingUrl: s.externalBookingUrl || undefined,
        partnerRouteId: s.partnerRouteId || undefined,
        fromName: s.fromName,
        toName: s.toName,
        fromLat: s.fromLat ?? 0,
        fromLng: s.fromLng ?? 0,
        toLat: s.toLat ?? 0,
        toLng: s.toLng ?? 0,
        distanceKm: 0,
        durationMin: Math.max(
          5,
          Math.round((Date.parse(s.scheduledArriveAt) - Date.parse(s.scheduledDepartAt)) / 60000)
        ),
        transferBufferMin: 0,
        scheduledDepartAt: s.scheduledDepartAt,
        scheduledArriveAt: s.scheduledArriveAt,
        fareInr: authoritativeFare,
        co2Kg: 0,
        availability: "available",
        cancellationPolicy: s.cancellationPolicy || "Standard provider cancellation policy.",
        platformOrGate: s.platformOrGate || undefined,
      });
    }

    const subtotalInr = verifiedSegments.reduce((sum, s) => sum + Math.max(0, s.fareInr), 0);

    // 3. Load revenue / convenience fee config
    const revRow = await prisma.appSetting.findUnique({ where: { key: "revenue_config" } });
    const revCfg =
      (revRow?.value as {
        convenienceFeeInr?: number;
        gstPct?: number;
        defaultCommissionPct?: number;
      } | null) || {};
    const convenienceFee = Number(revCfg.convenienceFeeInr ?? 49);
    const gstPct = Number(revCfg.gstPct ?? 5);
    const commissionPct = Number(revCfg.defaultCommissionPct ?? 5);

    // 4. Atomic Promo Code Claim (prevents TOCTOU over-redemption)
    let discountInr = 0;
    let appliedPromo: string | null = null;
    if (d.promoCode?.trim()) {
      const code = d.promoCode.trim().toUpperCase();
      const promo = await prisma.promoCode.findUnique({ where: { code } });
      if (promo && promo.isActive && (!promo.expiresAt || promo.expiresAt > new Date())) {
        const computedDiscount = calculatePromoDiscount({
          subtotalInr,
          discountType: promo.discountType,
          discountValue: Number(promo.discountValue),
          maxDiscountInr: Number(promo.maxDiscountInr),
          minOrderInr: Number(promo.minOrderInr),
        });
        if (computedDiscount > 0) {
          const claimed = await prisma.promoCode.updateMany({
            where: {
              id: promo.id,
              isActive: true,
              usedCount: { lt: promo.usageLimit },
            },
            data: { usedCount: { increment: 1 } },
          });
          if (claimed.count === 1) {
            claimedPromoId = promo.id;
            discountInr = computedDiscount;
            appliedPromo = code;
          }
        }
      }
    }

    const gstAmountInr = Math.round(((subtotalInr + convenienceFee) * gstPct) / 100);
    const taxesAndFeesInr = convenienceFee + gstAmountInr;
    const totalPayableInr = Math.max(0, Math.round(subtotalInr + taxesAndFeesInr - discountInr));
    const commissionInr = Math.round((subtotalInr * commissionPct) / 100);

    // 5. Capture Payment via Gateway Adapter
    const payRes = await executePaymentCapture({
      amountInr: totalPayableInr,
      method: d.paymentMethod,
      idempotencyKey: idemKey,
    });
    if (payRes.status === "created") {
      return NextResponse.json(
        {
          requiresClientCheckout: true,
          gateway: payRes.gateway,
          gatewayOrderId: payRes.gatewayOrderId,
          clientSecretOrKey: payRes.clientSecretOrKey,
          amountInr: totalPayableInr,
          message: "Live payment order created; complete payment verification before booking executes.",
        },
        { status: 202 }
      );
    }
    if (payRes.status !== "captured") {
      throw new Error("PAYMENT_FAILED: Payment authorization failed.");
    }

    // 6. Execute Multi-Provider Saga Orchestration (fault simulation strictly disabled in production!)
    const allowFaultSim = process.env.NODE_ENV !== "production";
    const saga = runBookingSaga(verifiedSegments, {
      simulateFailSegmentOrder: allowFaultSim ? d.simulateFailSegmentOrder : undefined,
    });

    const bookingCode = generateRecordCode("T1BK");
    const isPartialFailure = saga.overallStatus === "partial_failure";

    // On Saga partial failure, release held partner seats & promo usage immediately
    if (isPartialFailure) {
      if (claimedPromoId) {
        await prisma.promoCode
          .updateMany({
            where: { id: claimedPromoId, usedCount: { gt: 0 } },
            data: { usedCount: { decrement: 1 } },
          })
          .catch(() => {});
        claimedPromoId = null;
      }
      for (const held of reservedPartnerRoutes) {
        await prisma.partnerRoute
          .update({
            where: { id: held.routeId },
            data: { seatsAvailable: { increment: held.seats } },
          })
          .catch(() => {});
      }
      reservedPartnerRoutes.length = 0;
    }

    const booking = await prisma.booking.create({
      data: {
        bookingCode,
        userId: user.id,
        originAddress: d.originAddress,
        destinationAddress: d.destinationAddress,
        journeyCategory: d.journeyCategory,
        connectionType: d.connectionType,
        passengerCount: paxCount,
        passengersJson: d.passengers as unknown as Prisma.InputJsonValue,
        subtotalInr,
        taxesAndFeesInr,
        discountInr: isPartialFailure ? 0 : discountInr,
        totalPayableInr,
        promoCodeUsed: isPartialFailure ? null : appliedPromo,
        totalDurationMin: d.totalDurationMin,
        totalCarbonKg: d.totalCarbonKg,
        status: isPartialFailure ? "partial_failure" : "confirmed",
        lifecycleState: isPartialFailure ? "REFUNDED" : "BOOKING_CONFIRMED",
        disruptionAlert: isPartialFailure ? saga.summary : null,
        events: {
          create: {
            lifecycleState: isPartialFailure ? "REFUNDED" : "BOOKING_CONFIRMED",
            stageMessage: saga.summary,
          },
        },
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
            amountInr: totalPayableInr,
            gstAmountInr,
            commissionInr: isPartialFailure ? 0 : commissionInr,
            status: isPartialFailure ? "refunded" : "captured",
            refundAmountInr: isPartialFailure ? totalPayableInr : 0,
          },
        },
      },
      include: {
        segments: { orderBy: { segmentOrder: "asc" } },
        payments: true,
      },
    });

    await createNotification({
      userId: user.id,
      type: "trip",
      title: isPartialFailure
        ? `Booking ${bookingCode} Rolled Back (Auto-Refund)`
        : `Booking ${bookingCode} Confirmed`,
      message: isPartialFailure
        ? `${saga.summary} Full refund of ₹${totalPayableInr} initiated.`
        : `${d.originAddress} → ${d.destinationAddress} (${verifiedSegments.length} segments). Track live in Active Journey.`,
      linkUrl: `/live/${booking.id}`,
    });

    await logAudit({
      actorId: user.id,
      action: isPartialFailure ? "BOOKING_ROLLBACK" : "BOOKING_CONFIRMED",
      entityType: "Booking",
      entityId: booking.id,
      summary: `${bookingCode}: ${d.originAddress} → ${d.destinationAddress} (₹${totalPayableInr}, status=${booking.status})`,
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
        },
        saga,
      },
      { status: 201 }
    );
  } catch (err) {
    // Compensate any reserved promo or partner seats on unexpected failure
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
    console.error("Unified booking error:", err);
    return NextResponse.json({ error: "Booking orchestration failed" }, { status: 500 });
  }
}
