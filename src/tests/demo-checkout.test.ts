import { afterEach, describe, expect, it, vi } from "vitest";
import { captureDemoPayment } from "@/lib/payments/gateway";

describe("TravelOne demo payment", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it.each(["stripe", "razorpay", "cashfree"])(
    "keeps demo checkout local even if %s is configured", (gateway) => {
      vi.stubEnv("PAYMENT_PROVIDER", gateway);
      vi.stubEnv("STRIPE_SECRET_KEY", "not-a-real-key");
      vi.stubEnv("RAZORPAY_KEY_SECRET", "not-a-real-key");
      vi.stubEnv("RAZORPAY_KEY_ID", "not-a-real-id");
      vi.stubEnv("CASHFREE_APP_ID", "not-a-real-id");
      vi.stubEnv("CASHFREE_SECRET_KEY", "not-a-real-key");
      const network = vi.fn();
      vi.stubGlobal("fetch", network);
      const result = captureDemoPayment({ idempotencyKey: "demo-record" });
      expect(result).toMatchObject({ gateway: "sandbox", status: "captured" });
      expect(result.gatewayPayId).toMatch(/^pay_sandbox_/);
      expect(network).not.toHaveBeenCalled();
    }
  );
  it("reports a simulated failure without a payment reference", () => {
    const result = captureDemoPayment({ idempotencyKey: "demo-failure", simulatePaymentFailure: true });
    expect(result).toMatchObject({ gateway: "sandbox", status: "failed", gatewayPayId: "" });
  });
});

const db = vi.hoisted(() => ({
  userApproval: { findUnique: vi.fn() }, reservationHold: { findUnique: vi.fn() },
  paymentOrder: { findUnique: vi.fn(), create: vi.fn() },
  appSetting: { findUnique: vi.fn() }, promoCode: { findUnique: vi.fn(), updateMany: vi.fn() },
  tripRequest: { update: vi.fn() },
  booking: { findUnique: vi.fn() },
}));
vi.mock("@/lib/prisma", () => ({ prisma: db }));
vi.mock("@/lib/auth", () => ({
  getCurrentUser: async () => ({ id: "traveler" }),
  isElevatedRole: () => false,
}));
vi.mock("@/lib/audit", () => ({ logAudit: vi.fn() }));

it("the approved demo checkout uses no external gateway and does not redeem a promo", async () => {
  vi.stubEnv("PAYMENT_PROVIDER", "stripe");
  vi.stubEnv("STRIPE_SECRET_KEY", "not-a-real-key");
  const network = vi.fn();
  vi.stubGlobal("fetch", network);
  const tripRequestId = "667bc1c8-da16-4ac6-95f3-9a4248ef3761";
  const approvalId = "5176d679-250c-4c45-8298-d19ddf175591";
  db.userApproval.findUnique.mockResolvedValue({ id: approvalId, tripRequestId, userId: "traveler", holdId: "hold" });
  db.reservationHold.findUnique.mockResolvedValue({ status: "approved", expiresAt: new Date(Date.now() + 60_000), subtotalInr: 1000, taxesAndFeesInr: 49, totalPayableInr: 1049 });
  db.paymentOrder.findUnique.mockResolvedValue(null);
  db.appSetting.findUnique.mockResolvedValue(null);
  db.promoCode.findUnique.mockResolvedValue({ isActive: true, discountType: "fixed", discountValue: 50, maxDiscountInr: 50, minOrderInr: 0, usedCount: 0, usageLimit: 1 });
  db.paymentOrder.create.mockImplementation(async ({ data }) => ({ id: "order", ...data }));
  const { POST } = await import("@/app/api/payments/create/route");
  try {
    const result = await POST(new Request("http://localhost/api/payments/create", {
      method: "POST",
      body: JSON.stringify({ tripRequestId, approvalId, promoCode: "TEST" }),
      headers: { "content-type": "application/json" },
    }));
    expect(result.status).toBe(201);
    expect(await result.json()).toMatchObject({ requiresClientCheckout: false, paymentOrder: { gateway: "sandbox", discountInr: 50 } });
    expect(db.promoCode.updateMany).not.toHaveBeenCalled();
    expect(network).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});

it("ticket details do not invent boarding QR codes and mark old and new demo references", async () => {
  db.booking.findUnique.mockResolvedValue({
    id: "booking", userId: "traveler", bookingCode: "TEST01", payments: [],
    segments: [
      { id: "old", dataSource: "demo_adapter", providerBookingRef: "FLI123", fromName: "A", toName: "B" },
      { id: "new", dataSource: "partner_db", providerBookingRef: "SBX-CAB-ABC", fromName: "B", toName: "C" },
      { id: "link", dataSource: "external_deeplink", providerBookingRef: null, fromName: "C", toName: "D" },
    ],
  });
  const { GET } = await import("@/app/api/bookings/[id]/tickets/route");
  const result = await GET(new Request("http://localhost/api/bookings/booking/tickets"), {
    params: Promise.resolve({ id: "booking" }),
  });
  expect(result.status).toBe(200);
  expect((await result.json()).masterItinerary.tickets).toMatchObject([
    { isDemo: true, qrDataUrl: null }, { isDemo: true, qrDataUrl: null }, { isDemo: false, qrDataUrl: null },
  ]);
});
