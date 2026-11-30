import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { readTextBody } from "@/lib/http";
import { sha256Hex } from "@/lib/crypto";
import {
  verifyWebhookSignature,
  verifyStripeWebhookSignature,
} from "@/lib/payments/gateway";

export async function POST(req: Request) {
  const body = await readTextBody(req);
  if (body.error) return body.error;
  const rawBody = body.data;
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

  let raw: unknown;
  try {
    raw = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ error: "Malformed webhook payload" }, { status: 400 });
  }

  const entity = z.object({
    id: z.string().max(160).optional(), order_id: z.string().max(160).optional(),
    payment_intent: z.string().max(160).nullable().optional(), currency: z.string().max(3).optional(),
    amount: z.number().int().nonnegative().optional(), amount_received: z.number().int().nonnegative().optional(),
    amount_refunded: z.number().int().nonnegative().optional(), refunded: z.boolean().optional(),
  });
  const parsed = z.object({
    id: z.string().max(160).optional(), type: z.string().max(120).optional(), event: z.string().max(120).optional(),
    data: z.object({ object: entity.optional() }).optional(),
    payload: z.object({ payment: z.object({ entity: entity.optional() }).optional() }).optional(),
  }).safeParse(raw);
  if (!parsed.success) return NextResponse.json({ error: "Invalid webhook payload" }, { status: 400 });

  const event = parsed.data;
  const stripe = gateway === "stripe";
  const eventType = (stripe ? event.type : event.event) || "unknown";
  const payment = stripe ? event.data?.object : event.payload?.payment?.entity;
  const captured = eventType === (stripe ? "payment_intent.succeeded" : "payment.captured");
  const failed = eventType === (stripe ? "payment_intent.payment_failed" : "payment.failed");
  const refund = stripe ? eventType === "charge.refunded" && payment?.refunded === true
    : eventType === "refund.processed" && payment?.amount_refunded === payment?.amount && payment?.amount !== undefined;
  const orderId = (stripe ? (refund ? payment?.payment_intent : payment?.id) : payment?.order_id) || null;
  const eventId = stripe && event.id ? event.id : sha256Hex(rawBody);

  try {
    const duplicateIgnored = await prisma.$transaction(async tx => {
      const receipt = await tx.webhookEvent.createMany({
        data: [{ eventId, gateway, eventType, orderId }], skipDuplicates: true,
      });
      if (!receipt.count) return true;
      if (!orderId || !(captured || failed || refund)) return false;
      const order = await tx.paymentOrder.findUnique({ where: { gatewayOrderId: orderId } });
      if (!order || order.gateway !== gateway) return false;

      const expectedPaise = Math.round(Number(order.amountInr) * 100);
      const actualPaise = refund ? payment?.amount_refunded : stripe && captured ? payment?.amount_received : payment?.amount;
      if (payment?.currency?.toUpperCase() !== "INR" || actualPaise !== expectedPaise) return false;

      const eligible = captured ? ["created", "authorized", "failed"] : failed ? ["created", "authorized"] : ["verified"];
      const updated = await tx.paymentOrder.updateMany({
        where: { id: order.id, status: { in: eligible } },
        data: {
          status: captured ? "verified" : failed ? "failed" : "refunded",
          ...(captured ? { gatewayPaymentId: payment?.id, verifiedAt: new Date(), verifiedVia: `${gateway}_webhook_hmac` } : {}),
        },
      });
      if (!updated.count) return false;
      await tx.paymentTransaction.updateMany({
        where: {
          paymentOrderId: order.id, gateway, amountInr: order.amountInr,
          status: { in: captured ? ["created", "failed"] : failed ? ["created"] : ["captured"] },
        },
        data: { status: captured ? "captured" : failed ? "failed" : "refunded" },
      });
      if (captured) {
        await tx.tripRequest.updateMany({
          where: { id: order.tripRequestId, lifecycleState: { in: ["AWAITING_PAYMENT", "PAYMENT_AUTHORIZED"] } },
          data: { lifecycleState: "PAYMENT_VERIFIED" },
        });
      }
      return false;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    return NextResponse.json({ received: true, duplicateIgnored });
  } catch {
    return NextResponse.json({ error: "Webhook processing temporarily unavailable." }, { status: 503 });
  }
}
