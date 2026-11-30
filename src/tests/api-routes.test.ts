import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import crypto from "crypto";
import { verifyStripeWebhookSignature } from "@/lib/payments/gateway";

// Mock Prisma & Auth so we can invoke actual Next.js API Route Handlers deterministically
const mockPrisma = {
  tripRequest: {
    findUnique: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  booking: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
  },
  aiBookingProposal: {
    findUnique: vi.fn(),
    updateMany: vi.fn(),
  },
  cancellationRecord: {
    updateMany: vi.fn(),
    update: vi.fn(),
  },
  refundRecord: {
    create: vi.fn(),
  },
  paymentTransaction: {
    updateMany: vi.fn(),
  },
  paymentOrder: {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  },
  webhookEvent: {
    findUnique: vi.fn(),
    create: vi.fn(),
    createMany: vi.fn(),
  },
  bookingEvent: {
    create: vi.fn(),
  },
  user: {
    findFirst: vi.fn(),
    update: vi.fn(),
  },
  userSession: {
    updateMany: vi.fn(),
  },
  auditLog: {
    create: vi.fn(),
  },
  $transaction: vi.fn(),
};

vi.mock("@/lib/prisma", () => ({ prisma: mockPrisma }));
vi.mock("@/lib/auth", () => ({
  getCurrentUser: vi.fn(),
  isElevatedRole: (role: string) => ["super_admin", "administrator", "manager"].includes(role),
  hasPermission: () => true,
  getAuthSecretRaw: () => "test-auth-secret-at-least-32-characters-long",
}));
vi.mock("@/lib/module-guard", () => ({ assertModuleEnabled: vi.fn().mockResolvedValue(null) }));

afterEach(() => vi.unstubAllGlobals());

describe("TravelOne v16 HTTP Route Handler Security & Logic Tests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.$transaction.mockImplementation(async (arg: unknown) => {
      if (typeof arg === "function") return (arg as (tx: typeof mockPrisma) => unknown)(mockPrisma);
      return Promise.all(arg as Promise<unknown>[]);
    });
  });

  it("fails production checkout closed before creating a payment order", async () => {
    const env = process.env as Record<string, string | undefined>;
    const originalNodeEnv = env.NODE_ENV;
    env.NODE_ENV = "production";
    try {
      const { getCurrentUser } = await import("@/lib/auth");
      vi.mocked(getCurrentUser).mockResolvedValue({
        id: "user-1", email: "u@test.com", fullName: "Test User", role: "employee",
        department: "Ops", preferredLang: "en", twoFactorEnabled: false,
      });
      const { POST } = await import("@/app/api/payments/create/route");
      const response = await POST(new Request("http://localhost/api/payments/create", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tripRequestId: "00000000-0000-4000-8000-000000000001", approvalId: "00000000-0000-4000-8000-000000000002" }),
      }));
      expect(response.status).toBe(503);
      expect((await response.json()).error).toMatch(/No payment was taken/);
      expect(mockPrisma.paymentOrder.findUnique).not.toHaveBeenCalled();
    } finally {
      if (originalNodeEnv === undefined) delete env.NODE_ENV;
      else env.NODE_ENV = originalNodeEnv;
    }
  });

  it("blocks the legacy sandbox booking route in production before any simulated capture", async () => {
    const env = process.env as Record<string, string | undefined>;
    const originalNodeEnv = env.NODE_ENV;
    env.NODE_ENV = "production";
    try {
      const { getCurrentUser } = await import("@/lib/auth");
      vi.mocked(getCurrentUser).mockResolvedValue({
        id: "user-1", email: "u@test.com", fullName: "Test User", role: "employee",
        department: "Ops", preferredLang: "en", twoFactorEnabled: false,
      });
      const { POST } = await import("@/app/api/bookings/route");
      const response = await POST(new Request("http://localhost/api/bookings", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
      }));
      expect(response.status).toBe(503);
      expect((await response.json()).error).toMatch(/live payment and transport providers/i);
      expect(mockPrisma.booking.findUnique).not.toHaveBeenCalled();
    } finally {
      if (originalNodeEnv === undefined) delete env.NODE_ENV;
      else env.NODE_ENV = originalNodeEnv;
    }
  });

  it("blocks AI proposal confirmation in production before proposal or payment mutation", async () => {
    const env = process.env as Record<string, string | undefined>;
    const originalNodeEnv = env.NODE_ENV;
    env.NODE_ENV = "production";
    try {
      const { getCurrentUser } = await import("@/lib/auth");
      vi.mocked(getCurrentUser).mockResolvedValue({
        id: "user-1", email: "u@test.com", fullName: "Test User", role: "employee",
        department: "Ops", preferredLang: "en", twoFactorEnabled: false,
      });
      const { POST } = await import("@/app/api/ai/trip-agent/confirm-book/route");
      const response = await POST(new Request("http://localhost/api/ai/trip-agent/confirm-book", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
      }));
      expect(response.status).toBe(503);
      expect(mockPrisma.aiBookingProposal.findUnique).not.toHaveBeenCalled();
    } finally {
      if (originalNodeEnv === undefined) delete env.NODE_ENV;
      else env.NODE_ENV = originalNodeEnv;
    }
  });

  it("blocks the older booking confirmation endpoint in production before itinerary creation", async () => {
    const env = process.env as Record<string, string | undefined>;
    const originalNodeEnv = env.NODE_ENV;
    env.NODE_ENV = "production";
    try {
      const { getCurrentUser } = await import("@/lib/auth");
      vi.mocked(getCurrentUser).mockResolvedValue({
        id: "user-1", email: "u@test.com", fullName: "Test User", role: "employee",
        department: "Ops", preferredLang: "en", twoFactorEnabled: false,
      });
      const { POST } = await import("@/app/api/bookings/confirm/route");
      const response = await POST(new Request("http://localhost/api/bookings/confirm", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
      }));
      expect(response.status).toBe(503);
      expect(mockPrisma.booking.findFirst).not.toHaveBeenCalled();
    } finally {
      if (originalNodeEnv === undefined) delete env.NODE_ENV;
      else env.NODE_ENV = originalNodeEnv;
    }
  });

  it("blocks main-leg fare tampering in PATCH /api/trips/[id]/options (High #3)", async () => {
    const { getCurrentUser } = await import("@/lib/auth");
    vi.mocked(getCurrentUser).mockResolvedValue({
      id: "user-1",
      email: "u@test.com",
      fullName: "Test User",
      role: "employee",
      department: "Ops",
      preferredLang: "en",
      twoFactorEnabled: false,
    });

    mockPrisma.tripRequest.findUnique.mockResolvedValue({
      id: "tr-1",
      userId: "user-1",
      adults: 1,
      children: 0,
      seniors: 0,
      optionsJson: [
        {
          id: "opt-1",
          segments: [
            {
              segmentOrder: 1,
              role: "first_mile",
              mode: "auto",
              distanceKm: 4,
              durationMin: 15,
              fareInr: 90,
              scheduledDepartAt: "2026-12-10T01:30:00.000Z",
              scheduledArriveAt: "2026-12-10T01:45:00.000Z",
              transferBufferMin: 30,
            },
            {
              segmentOrder: 2,
              role: "main",
              mode: "flight",
              distanceKm: 500,
              durationMin: 75,
              fareInr: 4500,
              scheduledDepartAt: "2026-12-10T02:15:00.000Z",
              scheduledArriveAt: "2026-12-10T03:30:00.000Z",
              transferBufferMin: 20,
            },
          ],
        },
      ],
    });

    const { PATCH } = await import("@/app/api/trips/[id]/options/route");
    const req = new Request("http://localhost/api/trips/tr-1/options", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ optionId: "opt-1", customizeSegmentOrder: 2, newMode: "walk" }),
    });

    const res = await PATCH(req, { params: Promise.resolve({ id: "tr-1" }) });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("first-mile and last-mile");
  });

  it("blocks duplicate refund when CancellationRecord was already claimed (Critical #2)", async () => {
    const { getCurrentUser } = await import("@/lib/auth");
    vi.mocked(getCurrentUser).mockResolvedValue({
      id: "user-1",
      email: "u@test.com",
      fullName: "Test User",
      role: "employee",
      department: "Ops",
      preferredLang: "en",
      twoFactorEnabled: false,
    });

    mockPrisma.booking.findUnique.mockResolvedValue({
      id: "bk-1",
      userId: "user-1",
      totalPayableInr: 4000,
      cancellations: [], // No unsettled cancellations left
      refunds: [{ amountInr: 1000 }],
      payments: [{ gateway: "sandbox", gatewayPayId: "pay_1" }],
    });

    const { POST } = await import("@/app/api/bookings/[id]/refund/route");
    const req = new Request("http://localhost/api/bookings/bk-1/refund", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "Repeat refund attempt" }),
    });

    const res = await POST(req, { params: Promise.resolve({ id: "bk-1" }) });
    expect(res.status).toBe(409);
  });

  it("verifies Stripe webhook signatures and deduplicates replayed WebhookEvents (High #6)", async () => {
    const secret = "whsec_stripe_unit_test_secret";
    process.env.STRIPE_WEBHOOK_SECRET = secret;
    const rawBody = JSON.stringify({
      id: "evt_stripe_001",
      type: "payment_intent.succeeded",
      data: { object: { id: "pi_12345", currency: "inr", amount_received: 400000 } },
    });
    const ts = Math.floor(Date.now() / 1000);
    const sig = crypto
      .createHmac("sha256", secret)
      .update(`${ts}.${rawBody}`, "utf8")
      .digest("hex");
    const header = `t=${ts},v1=${sig}`;

    expect(verifyStripeWebhookSignature(rawBody, header, secret)).toBe(true);
    expect(verifyStripeWebhookSignature(rawBody, `t=${ts},v1=${"00".repeat(32)}`, secret)).toBe(false);

    // First delivery -> creates WebhookEvent
    mockPrisma.webhookEvent.createMany.mockResolvedValueOnce({ count: 1 });
    mockPrisma.paymentOrder.findUnique.mockResolvedValueOnce(
      { id: "po-1", tripRequestId: "tr-1", gateway: "stripe", amountInr: 4000 }
    );
    mockPrisma.paymentOrder.updateMany.mockResolvedValueOnce({ count: 1 });

    const { POST } = await import("@/app/api/payments/webhook/route");
    const req1 = new Request("http://localhost/api/payments/webhook", {
      method: "POST",
      headers: { "stripe-signature": header },
      body: rawBody,
    });
    const res1 = await POST(req1);
    expect(res1.status).toBe(200);
    expect((await res1.json()).duplicateIgnored).toBe(false);
    expect(mockPrisma.paymentOrder.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "po-1", status: { in: ["created", "authorized", "failed"] } },
      data: expect.objectContaining({ status: "verified" }),
    }));

    // Replay -> ignored via WebhookEvent table
    mockPrisma.webhookEvent.createMany.mockResolvedValueOnce({ count: 0 });
    const req2 = new Request("http://localhost/api/payments/webhook", {
      method: "POST",
      headers: { "stripe-signature": header },
      body: rawBody,
    });
    const res2 = await POST(req2);
    expect(res2.status).toBe(200);
    expect((await res2.json()).duplicateIgnored).toBe(true);
  });

  it("verifies the Razorpay signature and captured order amount in POST /api/payments/verify", async () => {
    const { getCurrentUser } = await import("@/lib/auth");
    vi.mocked(getCurrentUser).mockResolvedValue({
      id: "user-1",
      email: "u@test.com",
      fullName: "Test User",
      role: "employee",
      department: "Ops",
      preferredLang: "en",
      twoFactorEnabled: false,
    });

    process.env.RAZORPAY_KEY_SECRET = "rzp_live_secret_xyz";
    process.env.RAZORPAY_KEY_ID = "rzp_test_key_xyz";
    const orderId = "order_RZP_999";
    const paymentId = "pay_RZP_888";
    const validSig = crypto
      .createHmac("sha256", "rzp_live_secret_xyz")
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    mockPrisma.paymentOrder.findUnique.mockResolvedValue({
      id: "11111111-1111-4111-8111-111111111111",
      orderCode: "ORD-2026-1001",
      userId: "user-1",
      tripRequestId: "tr-1",
      gateway: "razorpay",
      gatewayOrderId: orderId,
      amountInr: 1250,
      status: "created",
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        status: "captured",
        order_id: orderId,
        amount: 125000,
        currency: "INR",
      }),
    }));

    const { POST } = await import("@/app/api/payments/verify/route");
    const req = new Request("http://localhost/api/payments/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        paymentOrderId: "11111111-1111-4111-8111-111111111111",
        gatewayPaymentId: paymentId,
        gatewaySignature: validSig,
      }),
    });

    const res = await POST(req);
    expect(res.status).toBe(200);
    expect((await res.json()).lifecycleState).toBe("PAYMENT_VERIFIED");
  });
});
