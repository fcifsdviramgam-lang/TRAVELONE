import crypto from "crypto";

export type PaymentGatewayName = "sandbox" | "razorpay" | "cashfree" | "stripe";

export interface PaymentIntentResult {
  gateway: PaymentGatewayName;
  gatewayOrderId: string;
  gatewayPayId: string;
  status: "captured" | "failed";
}

export function getActivePaymentGateway(): PaymentGatewayName {
  const configured = (process.env.PAYMENT_PROVIDER || "sandbox").toLowerCase();
  if (configured === "razorpay" && process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET) {
    return "razorpay";
  }
  if (configured === "stripe" && process.env.STRIPE_SECRET_KEY) {
    return "stripe";
  }
  if (configured === "cashfree") {
    return "cashfree";
  }
  return "sandbox";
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
 * Executes payment authorization/capture.
 * Never accepts or stores raw card numbers or CVV.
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
    };
  }

  // Sandbox / Demo capture (swap with live Razorpay/Stripe order verification in prod)
  return {
    gateway,
    gatewayOrderId: `ord_${gateway}_${params.idempotencyKey.slice(0, 12)}`,
    gatewayPayId: `pay_${gateway}_${crypto.randomBytes(6).toString("hex")}`,
    status: "captured",
  };
}
