import crypto from "crypto";

export type PaymentGatewayName = "sandbox" | "razorpay" | "cashfree" | "stripe";

export interface PaymentIntentResult {
  gateway: PaymentGatewayName;
  gatewayOrderId: string;
  gatewayPayId: string;
  clientSecretOrKey?: string;
  /**
   * "captured": instant sandbox demo capture (ready to execute booking)
   * "created": live Razorpay Order / Stripe PaymentIntent awaiting client checkout & server verification
   * "failed": gateway rejected order creation
   */
  status: "captured" | "created" | "failed";
  errorMessage?: string;
}

export interface GatewayRefundResult {
  gateway: PaymentGatewayName;
  gatewayRefundId: string;
  status: "refunded" | "pending" | "failed";
}

export function getActivePaymentGateway(): PaymentGatewayName {
  const configured = (process.env.PAYMENT_PROVIDER || "sandbox").toLowerCase();
  if (configured === "razorpay" && process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) {
    return "razorpay";
  }
  if (configured === "stripe" && process.env.STRIPE_SECRET_KEY) {
    return "stripe";
  }
  if (configured === "cashfree" && process.env.CASHFREE_APP_ID && process.env.CASHFREE_SECRET_KEY) {
    return "cashfree";
  }
  return "sandbox";
}

export function isLivePaymentGateway(gateway = getActivePaymentGateway()): boolean {
  return gateway !== "sandbox";
}

export function verifyWebhookSignature(
  payload: string,
  signature: string,
  secret: string
): boolean {
  if (!secret || !signature) return false;
  const expected = crypto.createHmac("sha256", secret).update(payload, "utf8").digest("hex");
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(signature, "hex"));
  } catch {
    return false;
  }
}

/**
 * Verifies Stripe `stripe-signature` header (`t=<unix>,v1=<hex_sig>`) with 5-minute replay tolerance.
 */
export function verifyStripeWebhookSignature(
  rawBody: string,
  headerValue: string,
  secret: string,
  toleranceSec = 300,
  nowSec = Math.floor(Date.now() / 1000)
): boolean {
  if (!secret || !headerValue) return false;
  const parts = headerValue.split(",").map((p) => p.trim());
  let timestamp: number | null = null;
  const v1Sigs: string[] = [];

  for (const part of parts) {
    const [k, v] = part.split("=");
    if (k === "t" && v) timestamp = Number(v);
    if (k === "v1" && v) v1Sigs.push(v);
  }
  if (!timestamp || !Number.isFinite(timestamp) || v1Sigs.length === 0) return false;
  if (Math.abs(nowSec - timestamp) > toleranceSec) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(`${timestamp}.${rawBody}`, "utf8")
    .digest("hex");

  return v1Sigs.some((sig) => {
    try {
      return crypto.timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(sig, "hex"));
    } catch {
      return false;
    }
  });
}

export function verifyRazorpayCheckoutSignature(params: {
  orderId: string;
  paymentId: string;
  signature: string;
  secret: string;
}): boolean {
  const expected = crypto
    .createHmac("sha256", params.secret)
    .update(`${params.orderId}|${params.paymentId}`, "utf8")
    .digest("hex");
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(params.signature, "hex"));
  } catch {
    return false;
  }
}

export async function verifyStripePaymentIntentSucceeded(
  paymentIntentId: string
): Promise<{ succeeded: boolean; amountInr?: number; currency?: string; error?: string }> {
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) return { succeeded: false, error: "Stripe secret key not configured." };
  try {
    const res = await fetch(
      `https://api.stripe.com/v1/payment_intents/${encodeURIComponent(paymentIntentId)}`,
      { headers: { Authorization: `Bearer ${key}` } }
    );
    if (!res.ok) return { succeeded: false, error: `Stripe lookup failed (HTTP ${res.status}).` };
    const pi = await res.json();
    return {
      succeeded: pi.status === "succeeded",
      amountInr: typeof pi.amount_received === "number" ? pi.amount_received / 100 : undefined,
      currency: typeof pi.currency === "string" ? pi.currency.toUpperCase() : undefined,
      error: pi.status === "succeeded" ? undefined : `Stripe status is "${pi.status}".`,
    };
  } catch {
    return { succeeded: false, error: "Could not verify PaymentIntent with Stripe." };
  }
}

export async function verifyRazorpayPaymentCaptured(params: {
  orderId: string;
  paymentId: string;
  expectedAmountPaise: number;
}): Promise<{ captured: boolean; error?: string }> {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
  if (!keyId || !keySecret) {
    return { captured: false, error: "Razorpay verification is not configured." };
  }

  try {
    const auth = Buffer.from(`${keyId}:${keySecret}`).toString("base64");
    const res = await fetch(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(params.paymentId)}`,
      { headers: { Authorization: `Basic ${auth}` }, cache: "no-store" }
    );
    if (!res.ok) return { captured: false, error: "Razorpay could not verify this payment." };

    const payment = await res.json();
    const captured =
      payment.status === "captured" &&
      payment.order_id === params.orderId &&
      payment.amount === params.expectedAmountPaise &&
      String(payment.currency).toUpperCase() === "INR";
    return {
      captured,
      error: captured
        ? undefined
        : "Razorpay payment is not captured for this order and amount.",
    };
  } catch {
    return { captured: false, error: "Could not verify payment with Razorpay." };
  }
}

export function calculatePromoDiscount(params: {
  subtotalInr: number;
  discountType: string;
  discountValue: number;
  maxDiscountInr: number;
  minOrderInr: number;
}): number {
  if (params.subtotalInr < params.minOrderInr) return 0;
  const raw =
    params.discountType === "percent"
      ? (params.subtotalInr * params.discountValue) / 100
      : params.discountValue;
  return Math.round(Math.min(raw, params.maxDiscountInr, params.subtotalInr) * 100) / 100;
}

/**
 * Creates a server-side payment order (live Razorpay/Stripe returns "created" so the client
 * completes checkout and verifies via /api/payments/verify or webhook; Sandbox returns "captured").
 */
export async function executePaymentCapture(params: {
  amountInr: number;
  method: "upi" | "card" | "netbanking" | "wallet";
  idempotencyKey: string;
  simulatePaymentFailure?: boolean;
}): Promise<PaymentIntentResult> {
  const gateway = getActivePaymentGateway();
  if (params.simulatePaymentFailure) {
    return {
      gateway,
      gatewayOrderId: `ord_fail_${Date.now()}`,
      gatewayPayId: "",
      status: "failed",
      errorMessage: "Simulated gateway authorization failure.",
    };
  }

  // 1. Live Razorpay Orders API -> status "created" (never falsely marked paid!)
  if (gateway === "razorpay") {
    try {
      const auth = Buffer.from(
        `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
      ).toString("base64");
      const res = await fetch("https://api.razorpay.com/v1/orders", {
        method: "POST",
        headers: {
          Authorization: `Basic ${auth}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          amount: Math.round(params.amountInr * 100),
          currency: "INR",
          receipt: params.idempotencyKey.slice(0, 40),
          payment_capture: 1,
        }),
      });
      if (!res.ok) {
        return {
          gateway,
          gatewayOrderId: "",
          gatewayPayId: "",
          status: "failed",
          errorMessage: `Razorpay order creation failed (HTTP ${res.status}).`,
        };
      }
      const order = await res.json();
      return {
        gateway,
        gatewayOrderId: String(order.id),
        gatewayPayId: "",
        clientSecretOrKey: process.env.RAZORPAY_KEY_ID,
        status: "created",
      };
    } catch {
      return {
        gateway,
        gatewayOrderId: "",
        gatewayPayId: "",
        status: "failed",
        errorMessage: "Could not reach Razorpay API.",
      };
    }
  }

  // 2. Live Stripe PaymentIntents API -> status "created" (awaiting Stripe Elements confirmation)
  if (gateway === "stripe") {
    try {
      const form = new URLSearchParams({
        amount: String(Math.round(params.amountInr * 100)),
        currency: "inr",
        "automatic_payment_methods[enabled]": "true",
      });
      const res = await fetch("https://api.stripe.com/v1/payment_intents", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
          "Idempotency-Key": params.idempotencyKey,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
      });
      if (!res.ok) {
        return {
          gateway,
          gatewayOrderId: "",
          gatewayPayId: "",
          status: "failed",
          errorMessage: `Stripe PaymentIntent creation failed (HTTP ${res.status}).`,
        };
      }
      const pi = await res.json();
      return {
        gateway,
        gatewayOrderId: String(pi.id),
        gatewayPayId: String(pi.id),
        clientSecretOrKey: String(pi.client_secret || ""),
        status: "created",
      };
    } catch {
      return {
        gateway,
        gatewayOrderId: "",
        gatewayPayId: "",
        status: "failed",
        errorMessage: "Could not reach Stripe API.",
      };
    }
  }

  // 3. Clearly labeled Sandbox Demo Capture
  return {
    gateway: "sandbox",
    gatewayOrderId: `ord_sandbox_${params.idempotencyKey.slice(0, 16)}`,
    gatewayPayId: `pay_sandbox_${crypto.randomBytes(6).toString("hex")}`,
    status: "captured",
  };
}

export async function executeGatewayRefund(params: {
  gateway: string;
  gatewayPaymentId?: string | null;
  amountInr: number;
  idempotencyKey: string;
}): Promise<GatewayRefundResult> {
  if (
    params.gateway === "razorpay" &&
    params.gatewayPaymentId &&
    process.env.RAZORPAY_KEY_ID &&
    process.env.RAZORPAY_KEY_SECRET
  ) {
    try {
      const auth = Buffer.from(
        `${process.env.RAZORPAY_KEY_ID}:${process.env.RAZORPAY_KEY_SECRET}`
      ).toString("base64");
      const res = await fetch(
        `https://api.razorpay.com/v1/payments/${encodeURIComponent(params.gatewayPaymentId)}/refund`,
        {
          method: "POST",
          headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
          body: JSON.stringify({ amount: Math.round(params.amountInr * 100) }),
        }
      );
      if (res.ok) {
        const data = await res.json();
        return { gateway: "razorpay", gatewayRefundId: String(data.id), status: "refunded" };
      }
      return { gateway: "razorpay", gatewayRefundId: "", status: "failed" };
    } catch {
      return { gateway: "razorpay", gatewayRefundId: "", status: "failed" };
    }
  }

  if (params.gateway === "stripe" && params.gatewayPaymentId && process.env.STRIPE_SECRET_KEY) {
    try {
      const form = new URLSearchParams({
        payment_intent: params.gatewayPaymentId,
        amount: String(Math.round(params.amountInr * 100)),
      });
      const res = await fetch("https://api.stripe.com/v1/refunds", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
          "Idempotency-Key": params.idempotencyKey,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: form.toString(),
      });
      if (res.ok) {
        const data = await res.json();
        return { gateway: "stripe", gatewayRefundId: String(data.id), status: "refunded" };
      }
      return { gateway: "stripe", gatewayRefundId: "", status: "failed" };
    } catch {
      return { gateway: "stripe", gatewayRefundId: "", status: "failed" };
    }
  }

  return {
    gateway: (params.gateway as PaymentGatewayName) || "sandbox",
    gatewayRefundId: `rfnd_${params.gateway || "sandbox"}_${crypto.randomBytes(5).toString("hex")}`,
    status: "refunded",
  };
}
