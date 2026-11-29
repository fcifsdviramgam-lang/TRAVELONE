import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import {
  verifyRazorpayCheckoutSignature,
  verifyStripePaymentIntentSucceeded,
} from "@/lib/payments/gateway";
import { logAudit } from "@/lib/audit";

const verifyPaymentSchema = z.object({
  paymentOrderId: z.string().uuid(),
  gatewayPaymentId: z.string().min(4).max(120),
  gatewaySignature: z.string().max(200).optional(), // Required for Razorpay
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = await parseJsonBody(req, verifyPaymentSchema);
  if (parsed.error) return parsed.error;
  const d = parsed.data;

  const order = await prisma.paymentOrder.findUnique({ where: { id: d.paymentOrderId } });
  if (!order || order.userId !== user.id) {
    return NextResponse.json({ error: "Payment order not found." }, { status: 404 });
  }
  if (order.status === "verified") {
    return NextResponse.json({ verified: true, lifecycleState: "PAYMENT_VERIFIED", alreadyVerified: true });
  }
  if (order.status === "failed" || order.status === "refunded") {
    return NextResponse.json({ error: `Cannot verify order in "${order.status}" state.` }, { status: 409 });
  }

  if (order.gateway === "razorpay") {
    const secret = process.env.RAZORPAY_KEY_SECRET?.trim();
    if (!secret || !d.gatewaySignature) {
      return NextResponse.json({ error: "Razorpay signature verification failed." }, { status: 400 });
    }
    const ok = verifyRazorpayCheckoutSignature({
      orderId: order.gatewayOrderId,
      paymentId: d.gatewayPaymentId,
      signature: d.gatewaySignature,
      secret,
    });
    if (!ok) {
      return NextResponse.json({ error: "Invalid Razorpay payment signature." }, { status: 401 });
    }
  } else if (order.gateway === "stripe") {
    const res = await verifyStripePaymentIntentSucceeded(d.gatewayPaymentId);
    if (!res.succeeded) {
      return NextResponse.json(
        { error: res.error || "Stripe PaymentIntent is not captured yet." },
        { status: 402 }
      );
    }
  } else if (order.gateway !== "sandbox") {
    return NextResponse.json({ error: "Unsupported payment gateway verification." }, { status: 400 });
  }

  await prisma.$transaction([
    prisma.paymentOrder.update({
      where: { id: order.id },
      data: {
        status: "verified",
        gatewayPaymentId: d.gatewayPaymentId,
        verifiedVia: `${order.gateway}_signature_verify`,
        verifiedAt: new Date(),
      },
    }),
    prisma.tripRequest.update({
      where: { id: order.tripRequestId },
      data: { lifecycleState: "PAYMENT_VERIFIED" },
    }),
  ]);

  await logAudit({
    actorId: user.id,
    action: "PAYMENT_VERIFIED",
    entityType: "PaymentOrder",
    entityId: order.id,
    summary: `Verified ${order.gateway} payment ${d.gatewayPaymentId} for order ${order.orderCode}`,
  });

  return NextResponse.json({ verified: true, lifecycleState: "PAYMENT_VERIFIED" });
}
