import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { runFlightPilot } from "@/app/(protected)/admin/flight-pilot/actions";

const { user, allowed, db } = vi.hoisted(() => ({
  user: vi.fn(), allowed: vi.fn(), db: {
    findUnique: vi.fn(), findFirst: vi.fn(), create: vi.fn(), update: vi.fn(), updateMany: vi.fn(),
  },
}));
vi.mock("@/lib/auth", () => ({ getCurrentUser: user, hasPermission: allowed, getAuthSecretRaw: () => "sandbox-signing-key" }));
vi.mock("@/lib/prisma", () => ({ prisma: { sandboxFlightAttempt: db } }));

const rowId = "7af763d0-026f-4328-bb6e-dca9d0641eb9";
const fare = {
  id: "off_test1", live_mode: false, owner: { iata_code: "ZZ" },
  total_amount: "8000.50", total_currency: "INR", passengers: [{ id: "pas_test1" }],
  expires_at: "2099-12-02T08:00:00Z",
  conditions: { refund_before_departure: { allowed: true, penalty_amount: "200", penalty_currency: "INR" } },
  slices: [{ segments: [{
    origin: { iata_code: "AMD" }, destination: { iata_code: "DEL" },
    departing_at: "2099-12-03T12:00:00", arriving_at: "2099-12-03T13:30:00",
    operating_carrier: { name: "Duffel Airways" }, operating_carrier_flight_number: "123",
  }] }],
};
const order = {
  id: "ord_test1", live_mode: false, total_amount: "8000.50", total_currency: "INR",
  metadata: { travelone_test_attempt: rowId }, payment_status: { awaiting_payment: false },
  booking_reference: "TEST123",
};
const quote = {
  id: "ore_test1", live_mode: false, order_id: "ord_test1", refund_amount: "7800.50",
  refund_currency: "INR", expires_at: "2099-12-02T08:00:00Z", refund_to: "balance", confirmed_at: null,
};
const row = {
  id: rowId, userId: "admin", state: "verified_test_order", providerOrderId: "ord_test1",
  providerReference: "TEST123", fareAmount: "8000.50", fareCurrency: "INR", cancellationId: quote.id,
  updatedAt: new Date(),
};
const data = (v: unknown) => Response.json({ data: v });
const action = (fields: Record<string, string>) => {
  const form = new FormData();
  Object.entries(fields).forEach(([key, value]) => form.set(key, value));
  return runFlightPilot({}, form);
};
const setup = (items: (object | Error)[]) => {
  const fetcher = vi.fn<typeof fetch>();
  for (const item of items) {
    if (item instanceof Error) fetcher.mockRejectedValueOnce(item);
    else fetcher.mockResolvedValueOnce(data(item));
  }
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
};
const paths = (f: ReturnType<typeof setup>) => f.mock.calls.map(([url, init]) => [init?.method, new URL(String(url)).pathname] as const);

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("DUFFEL_TEST_TOKEN", "duffel_test_mock");
  user.mockResolvedValue({ id: "admin", role: "administrator" });
  allowed.mockReturnValue(true);
  db.findUnique.mockResolvedValue(null);
  db.create.mockResolvedValue({ id: rowId });
  db.update.mockResolvedValue({});
  db.updateMany.mockResolvedValue({ count: 1 });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("approved Duffel test booking", () => {
  it("rejects non-admin, live credentials, and missing approval without a provider call", async () => {
    const f = setup([]);
    const req = { step: "book", offerId: fare.id };
    allowed.mockReturnValue(false);
    expect(await action(req)).toMatchObject({ error: "Admin permission required." });
    allowed.mockReturnValue(true);
    vi.stubEnv("DUFFEL_TEST_TOKEN", "duffel_live_mock");
    expect(await action(req)).toMatchObject({ error: "A server-side Duffel test token is required." });
    vi.stubEnv("DUFFEL_TEST_TOKEN", "duffel_test_mock");
    expect(await action(req)).toMatchObject({ error: "Explicit approval of the test fare is required." });
    expect(f).not.toHaveBeenCalled();
  });

  it("rechecks the exact fare, records approval before booking and verifies the provider reference", async () => {
    const f = setup([fare, fare, order, order]);
    const review = await action({ step: "recheck", offerId: fare.id });
    expect(review.rechecked).toMatchObject({ amount: "8000.50", currency: "INR" });
    expect(review.rechecked).not.toHaveProperty("passengerId");
    const result = await action({ step: "book", offerId: fare.id, approval: review.approval!, confirm: "yes" });
    expect(result).toMatchObject({ status: "verified_test_order", reference: "TEST123" });
    expect(paths(f)).toEqual([["GET","/air/offers/off_test1"],["GET","/air/offers/off_test1"],
      ["POST","/air/orders"],["GET","/air/orders/ord_test1"]]);
    expect(db.create.mock.invocationCallOrder[0]).toBeLessThan(f.mock.invocationCallOrder[2]);
    const sent = JSON.parse(String(f.mock.calls[2][1]?.body)).data;
    expect(sent).toMatchObject({ metadata: { travelone_test_attempt: rowId }, payments: [
      { type: "balance", amount: "8000.50", currency: "INR" },
    ], passengers: [{ given_name: "Alex", family_name: "Example" }] });
  });

  it("stops when a price changes or a different admin submits the approval", async () => {
    const f = setup([fare, { ...fare, total_amount: "9000.00" }, fare]);
    const review = await action({ step: "recheck", offerId: fare.id });
    const request = { step: "book", offerId: fare.id, approval: review.approval!, confirm: "yes" };
    expect((await action(request)).error).toMatch(/changed or expired/);
    user.mockResolvedValue({ id: "another-admin", role: "administrator" });
    expect((await action(request)).error).toMatch(/changed or expired/);
    expect(paths(f).every(([method]) => method === "GET")).toBe(true);
    expect(db.create).not.toHaveBeenCalled();
  });

  it("will not resend after a timeout or submit another offer until reconciled", async () => {
    const f = setup([fare, fare, new Error("timeout")]);
    const review = await action({ step: "recheck", offerId: fare.id });
    const request = { step: "book", offerId: fare.id, approval: review.approval!, confirm: "yes" };
    expect(await action(request)).toMatchObject({ status: "order_pending", attemptId: rowId });
    db.findUnique.mockResolvedValueOnce({ ...row, providerOrderId: null, state: "order_pending" });
    expect(await action(request)).toMatchObject({ status: "order_pending" });
    db.findUnique.mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ ...row, providerOrderId: null, state: "order_pending" });
    expect(await action({ ...request, offerId: "off_other" })).toMatchObject({ status: "order_pending" });
    expect(paths(f).filter(([m]) => m === "POST")).toHaveLength(1);
  });

  it("requires separate approval of the refund and verifies that both provider records show cancellation", async () => {
    const confirmedAt = "2099-12-01T08:00:00Z";
    const f = setup([quote, quote, { ...quote, confirmed_at: confirmedAt },
      { ...quote, confirmed_at: confirmedAt }, { ...order, cancelled_at: confirmedAt }]);
    db.findFirst.mockResolvedValueOnce(row).mockResolvedValue({ ...row, state: "cancel_quote_ready" });
    const q = await action({ step: "quote_cancellation", attemptId: rowId });
    expect(q.cancellation).toMatchObject({ amount: "7800.50", confirmed: false });
    const r = { step: "confirm_cancel", attemptId: rowId, approval: q.approval! };
    expect((await action(r)).error).toMatch(/explicit approval/i);
    expect(await action({ ...r, confirm: "yes" })).toMatchObject({ status: "cancelled" });
    expect(paths(f)).toEqual([["POST","/air/order_cancellations"],["GET","/air/order_cancellations/ore_test1"],
      ["POST","/air/order_cancellations/ore_test1/actions/confirm"],
      ["GET","/air/order_cancellations/ore_test1"],["GET","/air/orders/ord_test1"]]);
    expect(f.mock.calls[2][1]?.body).toBeUndefined();
  });

  it("does not confirm a changed refund, and rejects an order with a different attempt reference", async () => {
    const f = setup([quote, { ...quote, refund_amount: "5000.00" },
      { ...order, metadata: { travelone_test_attempt: "another-attempt" } }]);
    db.findFirst.mockResolvedValueOnce(row).mockResolvedValue({ ...row, state: "cancel_quote_ready" });
    const q = await action({ step: "quote_cancellation", attemptId: rowId });
    expect((await action({ step: "confirm_cancel", attemptId: rowId, approval: q.approval!, confirm: "yes" })).error)
      .toMatch(/changed or expired/);
    expect((await action({ step: "status", attemptId: rowId })).error).toMatch(/Could not verify/);
    expect(paths(f).some(([, path]) => path.endsWith("/actions/confirm"))).toBe(false);
  });
});
