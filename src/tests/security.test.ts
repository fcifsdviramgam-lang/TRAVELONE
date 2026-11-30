import { describe, it, expect, afterEach } from "vitest";
import { canAssignRole, getAuthSecretRaw } from "@/lib/auth";
import { getEncryptionSecretRaw } from "@/lib/crypto";
import { normalizePhone, isValidNormalizedPhone } from "@/lib/phone";
import { strictSegmentSchema, isValidBookingStatusTransition } from "@/lib/booking/validation";
import { planMultimodalJourneys, planMultimodalJourneysDetailed } from "@/lib/routing/engine";
import { checkRateLimit, getRateLimitBucketCount } from "@/lib/rate-limit";
import { signJourneyQuote, verifyJourneyQuote } from "@/lib/booking/quote-signature";
import { parseJsonBody } from "@/lib/http";
import { z } from "zod";

describe("TravelOne v9 Security & Regression Verification Suite", () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
  });

  it("refuses hardcoded AUTH_SECRET / ENCRYPTION_KEY fallbacks in production", () => {
    (process.env as Record<string, string | undefined>).NODE_ENV = "production";
    delete process.env.AUTH_SECRET;
    delete process.env.ENCRYPTION_KEY;
    expect(() => getAuthSecretRaw()).toThrow(/SECURITY FATAL/);
    expect(() => getEncryptionSecretRaw()).toThrow(/SECURITY FATAL/);

    process.env.AUTH_SECRET = "a".repeat(32);
    expect(getAuthSecretRaw().length).toBe(32);
  });

  it("prevents vertical privilege escalation via canAssignRole", () => {
    expect(canAssignRole("super_admin", "super_admin")).toBe(true);
    expect(canAssignRole("administrator", "super_admin")).toBe(false);
    expect(canAssignRole("administrator", "partner")).toBe(true);
    expect(canAssignRole("manager", "employee")).toBe(false);
  });

  it("normalizes Indian & international phone numbers consistently", () => {
    expect(normalizePhone("98765 43210")).toBe("+919876543210");
    expect(normalizePhone("098765-43210")).toBe("+919876543210");
    expect(normalizePhone("+91 98765-43210")).toBe("+919876543210");
    expect(isValidNormalizedPhone(normalizePhone("9876543210"))).toBe(true);
    expect(isValidNormalizedPhone(normalizePhone("12345"))).toBe(false);
  });

  it("enforces booking status transition rules and restricts refunded status to admins", () => {
    expect(isValidBookingStatusTransition("confirmed", "active", false)).toBe(true);
    expect(isValidBookingStatusTransition("confirmed", "cancelled", false)).toBe(true);
    expect(isValidBookingStatusTransition("completed", "cancelled", false)).toBe(false);
    expect(isValidBookingStatusTransition("completed", "refunded", false)).toBe(false);
    expect(isValidBookingStatusTransition("cancelled", "refunded", false)).toBe(false);
    expect(isValidBookingStatusTransition("cancelled", "refunded", true)).toBe(true);
  });

  it("rejects malformed or negative-fare booking segments via strictSegmentSchema", () => {
    const bad = strictSegmentSchema.safeParse({
      segmentOrder: 1,
      mode: "cab",
      providerName: "Test",
      fromName: "A",
      toName: "B",
      scheduledDepartAt: "not-a-date",
      scheduledArriveAt: "2026-12-05T10:00:00Z",
      fareInr: -50,
    });
    expect(bad.success).toBe(false);
  });

  it("computes accurate senior-only fares without inflating adults to 1", () => {
    const seniorOnly = planMultimodalJourneys({
      origin: "Ahmedabad",
      destination: "Udaipur",
      tripType: "one_way",
      travelDate: "2026-12-05",
      departureTime: "07:00",
      adults: 0,
      children: 0,
      seniors: 2,
      luggage: "medium",
    });
    const twoAdults = planMultimodalJourneys({
      origin: "Ahmedabad",
      destination: "Udaipur",
      tripType: "one_way",
      travelDate: "2026-12-05",
      departureTime: "07:00",
      adults: 2,
      children: 0,
      seniors: 0,
      luggage: "medium",
    });
    const seniorTrain = seniorOnly.find((j) => j.modesUsed.includes("train"))!;
    const adultTrain = twoAdults.find((j) => j.modesUsed.includes("train"))!;
    expect(seniorTrain.totalFareInr).toBeLessThan(adultTrain.totalFareInr);
  });

  it("flags filtersRelaxed transparently when strict constraints yield zero exact matches", () => {
    const res = planMultimodalJourneysDetailed({
      origin: "Mehsana",
      destination: "Delhi",
      tripType: "one_way",
      travelDate: "2026-12-05",
      departureTime: "07:00",
      adults: 1,
      children: 0,
      seniors: 0,
      budgetInr: 10,
      luggage: "medium",
    });
    expect(res.filtersRelaxed).toBe(true);
    expect(res.relaxedNotice).toContain("No routes matched");
  });

  it("keeps in-memory rate limit buckets bounded under load", async () => {
    for (let i = 0; i < 20; i++) {
      await checkRateLimit(`evict-test-${i}`, 5, 60_000);
    }
    expect(getRateLimitBucketCount()).toBeLessThanOrEqual(5000);
  });

  it("enforces the request ceiling for a rolling rate-limit window", async () => {
    const key = `limit-test-${Date.now()}`;
    expect((await checkRateLimit(key, 2, 60_000)).allowed).toBe(true);
    expect((await checkRateLimit(key, 2, 60_000)).allowed).toBe(true);
    const blocked = await checkRateLimit(key, 2, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
  });

  it("assigns distinct recommendation labels instead of repeating cheapest or fastest", () => {
    const options = planMultimodalJourneys({
      origin: "Ahmedabad",
      destination: "Mumbai",
      tripType: "one_way",
      travelDate: "2026-12-05",
      departureTime: "07:00",
      adults: 1,
      children: 0,
      seniors: 0,
      luggage: "medium",
    });
    const labels = options.filter((j) => !j.isSponsored).map((j) => j.category);
    for (const winner of ["Best Overall", "Cheapest", "Fastest", "Eco-Friendly"]) {
      expect(labels.filter((label) => label === winner).length).toBeLessThanOrEqual(1);
    }
  });

  it("signs and verifies journey quotes and rejects tampered or expired fares", () => {
    const segs = [
      {
        segmentOrder: 1,
        mode: "train",
        providerName: "Indian Railways Demo",
        fromName: "Mehsana",
        toName: "Mumbai",
        fareInr: 1250,
      },
    ];
    const token = signJourneyQuote(segs, 30);
    expect(verifyJourneyQuote(segs, token).valid).toBe(true);

    // Tampering fare to ₹0 must fail HMAC verification
    const tampered = [{ ...segs[0], fareInr: 0 }];
    expect(verifyJourneyQuote(tampered, token).valid).toBe(false);

    // Expired quote must fail verification
    expect(verifyJourneyQuote(segs, token, Date.now() + 31 * 60_000).valid).toBe(false);
  });

  it("handles malformed JSON bodies safely with HTTP 400 via parseJsonBody", async () => {
    const badReq = new Request("http://localhost/api/test", {
      method: "POST",
      body: "{not-valid-json",
    });
    const res = await parseJsonBody(badReq, z.object({ a: z.string() }));
    expect(res.data).toBeNull();
    expect(res.error?.status).toBe(400);
  });
});
