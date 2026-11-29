import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  verifyWebhookSignature,
  verifyStripeWebhookSignature,
} from "@/lib/payments/gateway";

export async function POST(req: Request) {
  const rawBody = await req.text();
  const stripeSig = req.headers.get("stripe-signature");
  const razorpaySig =
    req.headers.get("x-razorpay-signature") ||
    req.headers.get("x-travelone-signature") ||
    "";

  let gateway: "razorpay" | "stripe" = "razorpay";

  if (stripeSig) {
    const stripeSecret = process.env.STRIPE_WEBHOOK_SECRET?.trim();
    if (!stripeSecret) {
      return NextResponse.json(
        { error: "Stripe webhook secret is not configured on this server." },
        { status: 503 }
      );
    }
    if (!verifyStripeWebhookSignature(rawBody, stripeSig, stripeSecret)) {
      return NextResponse.json({ error: "Invalid Stripe webhook signature" }, { status: 401 });
    }
    gateway = "stripe";
  } else {
    const rzpSecret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
    if (!rzpSecret) {
      return NextResponse.json(
        { error: "Payment webhook secret is not configured on this server." },
        { status: 503 }
      );
    }
    if (!verifyWebhookSignature(rawBody, razorpaySig, rzpSecret)) {
      return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
    }
    gateway = "razorpay";
  }

  try {
    const event = JSON.parse(rawBody);
    const webhookEventId =
      req.headers.get("x-razorpay-event-id") ||
      (event?.id ? String(event.id) : null) ||
      (event?.eventId ? String(event.eventId) : null);

    const eventType = String(event?.event || event?.type || "unknown");
    const orderId =
      gateway === "stripe"
        ? event?.data?.object?.id || event?.orderId
        : event?.payload?.payment?.entity?.order_id || event?.orderId;

    // Persistent pre-booking deduplication via WebhookEvent table
    if (webhookEventId) {
      const existing = await prisma.webhookEvent.findUnique({
        where: { eventId: webhookEventId },
        select: { id: true },
      });
      if (existing) {
        return NextResponse.json({ received: true, duplicateIgnored: true });
      }
      await prisma.webhookEvent.create({
        data: {
          eventId: webhookEventId,
          gateway,
          eventType,
          orderId: orderId ? String(orderId) : null,
        },
      });
    }

    const status =
      eventType === "payment.captured" || eventType === "payment_intent.succeeded"
        ? "captured"
        : eventType === "refund.processed" || eventType === "charge.refunded"
        ? "refunded"
        : eventType === "payment.failed" || eventType === "payment_intent.payment_failed"
        ? "failed"
        : event?.status;

    if (orderId && ["captured", "failed", "refunded"].includes(String(status))) {
      const matchedOrders = await prisma.paymentOrder.findMany({
        where: { gatewayOrderId: String(orderId) },
        select: { id: true, tripRequestId: true },
      });

      await prisma.$transaction([
        prisma.paymentTransaction.updateMany({
          where: { gatewayOrderId: String(orderId) },
          data: {
            status: String(status),
            ...(webhookEventId ? { webhookEventId } : {}),
          },
        }),
        prisma.paymentOrder.updateMany({
          where: { gatewayOrderId: String(orderId) },
          data: {
            status: status === "captured" ? "verified" : String(status),
            verifiedVia: `${gateway}_webhook_hmac`,
            verifiedAt: status === "captured" ? new Date() : undefined,
          },
        }),
        ...(status === "captured" && matchedOrders.length > 0
          ? [
              prisma.tripRequest.updateMany({
                where: {
                  id: { in: matchedOrders.map((o) => o.tripRequestId) },
                  lifecycleState: { in: ["AWAITING_PAYMENT", "PAYMENT_AUTHORIZED"] },
                },
                data: { lifecycleState: "PAYMENT_VERIFIED" },
              }),
            ]
          : []),
      ]);
    }
    return NextResponse.json({ received: true, duplicateIgnored: false });
  } catch {
    return NextResponse.json({ error: "Malformed webhook payload" }, { status: 400 });
  }
}
