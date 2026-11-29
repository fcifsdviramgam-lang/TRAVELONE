import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyWebhookSignature } from "@/lib/payments/gateway";

export async function POST(req: Request) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET?.trim();
  if (!secret) {
    return NextResponse.json(
      { error: "Payment webhook secret is not configured on this server." },
      { status: 503 }
    );
  }

  const rawBody = await req.text();
  const signature =
    req.headers.get("x-razorpay-signature") ||
    req.headers.get("x-travelone-signature") ||
    "";

  if (!verifyWebhookSignature(rawBody, signature, secret)) {
    return NextResponse.json({ error: "Invalid webhook signature" }, { status: 401 });
  }

  try {
    const event = JSON.parse(rawBody);
    const orderId = event?.payload?.payment?.entity?.order_id || event?.orderId;
    const status =
      event?.event === "payment.captured"
        ? "captured"
        : event?.event === "refund.processed"
        ? "refunded"
        : event?.status;
    if (orderId && ["captured", "failed", "refunded"].includes(String(status))) {
      await prisma.paymentTransaction.updateMany({
        where: { gatewayOrderId: String(orderId) },
        data: { status: String(status) },
      });
    }
    return NextResponse.json({ received: true });
  } catch {
    return NextResponse.json({ error: "Malformed webhook payload" }, { status: 400 });
  }
}
