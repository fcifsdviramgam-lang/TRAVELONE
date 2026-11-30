import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { generateRecordCode } from "@/lib/format";
import {
  calculatePromoDiscount,
  executePaymentCapture,
  getActivePaymentGateway,
} from "@/lib/payments/gateway";
import { logAudit } from "@/lib/audit";

const createPaymentSchema = z.object({
  tripRequestId: z.string().uuid(),
  approvalId: z.string().uuid(),
  method: z.enum(["upi", "card", "netbanking", "wallet"]).default("upi"),
  promoCode: z.string().max(40).optional().nullable(),
  idempotencyKey: z.string().min(8).max(80).optional(),
  simulatePaymentFailure: z.boolean().optional(),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = await parseJsonBody(req, createPaymentSchema);
  if (parsed.error) return parsed.error;
  const d = parsed.data;

  const paymentGateway = getActivePaymentGateway();
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: paymentGateway === "sandbox"
        ? "Checkout is unavailable: this production service has no live payment gateway or transport booking adapter. No payment was taken."
        : "Checkout is unavailable until live transport booking adapters are connected. No payment was taken." },
      { status: 503 }
    );
  }

  const approval = await prisma.userApproval.findUnique({ where: { id: d.approvalId } });
  if (!approval || approval.userId !== user.id || approval.tripRequestId !== d.tripRequestId) {
    return NextResponse.json({ error: "Valid user approval is required before payment." }, { status: 403 });
  }

  const hold = await prisma.reservationHold.findUnique({ where: { id: approval.holdId } });
  if (!hold || hold.status !== "approved" || hold.expiresAt < new Date()) {
    return NextResponse.json(
      { error: "Reservation hold is no longer active or has expired. Please re-verify availability." },
      { status: 410 }
    );
  }

  const idemKey = d.idempotencyKey?.trim() || `payord-${approval.id}`;
  const existingOrder = await prisma.paymentOrder.findUnique({
    where: { idempotencyKey: idemKey },
  });
  if (existingOrder) {
    if (existingOrder.userId !== user.id || existingOrder.approvalId !== approval.id || existingOrder.tripRequestId !== d.tripRequestId) {
      return NextResponse.json({ error: "Payment request conflicts with an existing request." }, { status: 409 });
    }
    return NextResponse.json({
      paymentOrder: {
        ...existingOrder,
        amountInr: Number(existingOrder.amountInr),
        convenienceFeeInr: Number(existingOrder.convenienceFeeInr),
        gstAmountInr: Number(existingOrder.gstAmountInr),
        discountInr: Number(existingOrder.discountInr),
      },
      requiresClientCheckout: existingOrder.status === "created",
      duplicatePrevented: true,
    });
  }

  const revRow = await prisma.appSetting
    .findUnique({ where: { key: "revenue_config" } })
    .catch(() => null);
  const revCfg = (revRow?.value as { convenienceFeeInr?: number } | null) || {};
  const convenienceFeeInr = Number(revCfg.convenienceFeeInr ?? 49);

  const subtotalInr = Number(hold.subtotalInr);
  const taxesAndFeesInr = Number(hold.taxesAndFeesInr);
  const gstAmountInr = Math.max(0, taxesAndFeesInr - convenienceFeeInr);

  // Use approved promo code if bound on UserApproval, or fallback to explicit request promoCode
  const targetPromoCode = approval.promoCode || d.promoCode?.trim() || null;
  let discountInr = 0;
  let appliedPromo: string | null = null;
  let claimedPromoId: string | null = null;

  if (targetPromoCode) {
    const code = targetPromoCode.trim().toUpperCase();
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

  const finalAmountInr = Math.max(0, Math.round(Number(hold.totalPayableInr) - discountInr));
  const allowSim = (process.env.NODE_ENV as string) !== "production";

  const capture = await executePaymentCapture({
    amountInr: finalAmountInr,
    method: d.method,
    idempotencyKey: idemKey,
    simulatePaymentFailure: allowSim ? d.simulatePaymentFailure : false,
  });

  if (capture.status === "failed" && claimedPromoId) {
    await prisma.promoCode
      .updateMany({
        where: { id: claimedPromoId, usedCount: { gt: 0 } },
        data: { usedCount: { decrement: 1 } },
      })
      .catch(() => {});
  }

  // Critical #1 Fix: Live Razorpay/Stripe order creation stays "created" (AWAITING_PAYMENT) until verified!
  const orderStatus =
    capture.status === "captured"
      ? "verified"
      : capture.status === "created"
      ? "created"
      : "failed";
  const nextLifecycle =
    capture.status === "captured" ? "PAYMENT_VERIFIED" : "AWAITING_PAYMENT";

  const paymentOrder = await prisma.paymentOrder.create({
    data: {
      orderCode: generateRecordCode("ORD"),
      tripRequestId: d.tripRequestId,
      userId: user.id,
      approvalId: approval.id,
      gateway: paymentGateway,
      gatewayOrderId: capture.gatewayOrderId || `ord_err_${Date.now()}`,
      gatewayPaymentId: capture.gatewayPayId || null,
      method: d.method,
      amountInr: finalAmountInr,
      convenienceFeeInr,
      gstAmountInr,
      discountInr: capture.status === "failed" ? 0 : discountInr,
      promoCode: capture.status === "failed" ? null : appliedPromo,
      status: orderStatus,
      idempotencyKey: idemKey,
      verifiedVia: capture.status === "captured" ? `${capture.gateway}_server_verify` : null,
      verifiedAt: capture.status === "captured" ? new Date() : null,
    },
  });

  await prisma.tripRequest.update({
    where: { id: d.tripRequestId },
    data: { lifecycleState: nextLifecycle },
  });

  await logAudit({
    actorId: user.id,
    action: capture.status === "failed" ? "PAYMENT_FAILED" : "PAYMENT_ORDER",
    entityType: "PaymentOrder",
    entityId: paymentOrder.id,
    summary: `Order ${paymentOrder.orderCode} (${d.method.toUpperCase()}) ₹${finalAmountInr} -> ${orderStatus}`,
  });

  if (capture.status === "failed") {
    return NextResponse.json(
      {
        error:
          capture.errorMessage ||
          "Payment authorization failed at gateway. No tickets were booked.",
        paymentOrder: { ...paymentOrder, amountInr: finalAmountInr },
      },
      { status: 402 }
    );
  }

  return NextResponse.json(
    {
      paymentOrder: {
        ...paymentOrder,
        amountInr: Number(paymentOrder.amountInr),
        convenienceFeeInr: Number(paymentOrder.convenienceFeeInr),
        gstAmountInr: Number(paymentOrder.gstAmountInr),
        discountInr: Number(paymentOrder.discountInr),
        clientSecretOrKey: capture.clientSecretOrKey,
      },
      requiresClientCheckout: orderStatus === "created",
      lifecycleState: nextLifecycle,
    },
    { status: 201 }
  );
}
