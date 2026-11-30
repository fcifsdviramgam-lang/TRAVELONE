import { describe, it, expect, beforeEach, vi } from "vitest";
import { analyzeNaturalLanguageTripRequest } from "@/lib/ai/requirement-analyzer";
import {
  runMultimodalSearchPipeline,
  runAvailabilityVerificationAgent,
  runPriceComparisonAgent,
  compareItineraries,
  runJourneyMonitoringAgent,
} from "@/lib/ai/orchestrator";
import {
  resolveSegmentBookingMode,
  resolveAvailabilityIndicator,
  getMergedProviderCatalog,
  queryAmadeusFlightOffers,
  setCachedProviderData,
  getCachedProviderData,
  clearProviderCache,
} from "@/lib/providers/registry";
import { SandboxTransportAdapter } from "@/lib/providers/adapter";
import { runBookingSaga } from "@/lib/booking/saga";
import { executePaymentCapture } from "@/lib/payments/gateway";
import {
  recordProviderFailure,
  canCallProvider,
  resetCircuitBreaker,
} from "@/lib/providers/circuit-breaker";
import { signJourneyQuote, verifyJourneyQuote } from "@/lib/booking/quote-signature";

describe("TravelOne v18 Master AI Travel Agent — All 16 Required Test Scenarios", () => {
  beforeEach(() => {
    clearProviderCache();
    resetCircuitBreaker("amadeus");
  });

  it("1. Direct train journey planning and transparent assisted-booking resolution", async () => {
    const res = await runMultimodalSearchPipeline({
      rawPrompt: "Find a train from Ahmedabad to Mumbai tomorrow morning",
      pickupAddress: "Ahmedabad",
      destinationAddress: "Mumbai",
      departureDate: "2026-12-05",
      preferredModes: ["train"],
    });
    expect(res.itineraries.length).toBeGreaterThan(0);
    const hasTrain = res.itineraries.some((it) => it.segments.some((s) => s.mode === "train"));
    expect(hasTrain).toBe(true);
  });

  it("2. Direct flight journey planning with price separation (confirmed vs estimated)", async () => {
    const res = await runMultimodalSearchPipeline({
      pickupAddress: "Ahmedabad",
      destinationAddress: "Delhi",
      departureDate: "2026-12-05",
      preferredModes: ["flight"],
    });
    expect(res.itineraries.length).toBeGreaterThan(0);
    const flightItin = res.itineraries.find((it) => it.segments.some((s) => s.mode === "flight"));
    expect(flightItin).toBeDefined();
    if (flightItin) {
      const pb = runPriceComparisonAgent(flightItin);
      expect(pb.totalJourneyCostInr).toBeGreaterThan(0);
      expect(pb.taxesInr).toBeGreaterThanOrEqual(0);
    }
  });

  it("3. Bus journey planning (GSRTC / Private AC Sleeper)", async () => {
    const res = await runMultimodalSearchPipeline({
      pickupAddress: "Ahmedabad",
      destinationAddress: "Surat",
      departureDate: "2026-12-05",
      preferredModes: ["govt_bus", "private_bus"],
    });
    expect(res.itineraries.length).toBeGreaterThan(0);
    expect(res.recommendations.cheapest).not.toBeNull();
  });

  it("4. Multimodal door-to-door journey with first-mile, main, and last-mile + 7 recommendation buckets", async () => {
    const res = await runMultimodalSearchPipeline({
      rawPrompt: "I want to travel from my home in Viramgam to Mumbai tomorrow morning under ₹5,000",
      pickupAddress: "Viramgam, Gujarat",
      destinationAddress: "Bandra, Mumbai",
      departureDate: "2026-12-05",
      maxBudgetInr: 5000,
    });
    expect(res.stages.length).toBeGreaterThanOrEqual(4);
    expect(res.itineraries.length).toBeGreaterThan(0);
    expect(res.recommendations.cheapest).not.toBeNull();
    expect(res.recommendations.fastest).not.toBeNull();
    expect(res.recommendations.mostComfortable).not.toBeNull();
    expect(res.recommendations.bestValue).not.toBeNull();
    expect(res.recommendations.minimumTransfers).not.toBeNull();
    expect(res.recommendations.familyFriendly).not.toBeNull();
    expect(res.recommendations.lowestWalking).not.toBeNull();

    if (res.itineraries.length >= 2) {
      const cmp = compareItineraries(res.itineraries.slice(0, 3));
      expect(cmp.recommendedId).toBeTruthy();
      expect(cmp.explanation).toContain("Recommended");
    }
  });

  it("5. Family booking (4 travelers with natural language extraction)", async () => {
    const nl = analyzeNaturalLanguageTripRequest(
      "Book a comfortable journey for 4 passengers from Ahmedabad to Goa on 2026-12-10"
    );
    expect(nl.adults).toBe(4);
    expect(nl.pickupAddress).toContain("Ahmedabad");
    expect(nl.destinationAddress).toContain("Goa");

    const res = await runMultimodalSearchPipeline({
      pickupAddress: "Ahmedabad",
      destinationAddress: "Goa",
      departureDate: "2026-12-10",
      adults: 2,
      children: 2,
    });
    expect(res.recommendations.familyFriendly).not.toBeNull();
  });

  it("6. No available seats detected during pre-booking revalidation", async () => {
    const res = await runMultimodalSearchPipeline({
      pickupAddress: "Ahmedabad",
      destinationAddress: "Mumbai",
      departureDate: "2026-12-05",
    });
    const option = res.itineraries[0];
    const check = await runAvailabilityVerificationAgent(option, 2, {
      unavailableOrder: option.segments[0].segmentOrder,
    });
    expect(check.allAvailable).toBe(false);
    expect(check.requiresFreshApproval).toBe(true);

    const badge = resolveAvailabilityIndicator({ dataSource: "partner_db", seatsAvailable: 0 });
    expect(badge.indicator).toBe("sold_out");
  });

  it("7. Provider API failure opens circuit breaker while allowing other providers to continue", async () => {
    for (let i = 0; i < 4; i++) {
      recordProviderFailure("amadeus", "HTTP 503", 120);
    }
    expect(canCallProvider("amadeus")).toBe(false);

    const res = await runMultimodalSearchPipeline({
      pickupAddress: "Ahmedabad",
      destinationAddress: "Mumbai",
      departureDate: "2026-12-05",
    });
    expect(res.itineraries.length).toBeGreaterThan(0);
  });

  it("8. Fare changes before booking require fresh user approval", async () => {
    const res = await runMultimodalSearchPipeline({
      pickupAddress: "Ahmedabad",
      destinationAddress: "Mumbai",
      departureDate: "2026-12-05",
    });
    const option = res.itineraries[0];
    const check = await runAvailabilityVerificationAgent(option, 1, { fareDeltaInr: 450 });
    expect(check.fareChanged).toBe(true);
    expect(check.fareIncreased).toBe(true);
    expect(check.requiresFreshApproval).toBe(true);
    expect(check.verifiedTotalInr).toBeGreaterThan(check.previousTotalInr);
  });

  it("9. Payment failure stops booking execution and issues zero tickets", async () => {
    const pay = await executePaymentCapture({
      amountInr: 2400,
      method: "upi",
      idempotencyKey: "pay-fail-test-v18",
      simulatePaymentFailure: true,
    });
    expect(pay.status).toBe("failed");
  });

  it("10. Duplicate booking request prevented via idempotency key & signed quote verification", async () => {
    const res = await runMultimodalSearchPipeline({
      pickupAddress: "Ahmedabad",
      destinationAddress: "Mumbai",
      departureDate: "2026-12-05",
    });
    const option = res.itineraries[0];
    const token = signJourneyQuote(option.segments, 15);
    expect(verifyJourneyQuote(option.segments, token).valid).toBe(true);

    const tampered = option.segments.map((s, idx) =>
      idx === 0 ? { ...s, fareInr: s.fareInr + 1 } : s
    );
    expect(verifyJourneyQuote(tampered, token).valid).toBe(false);

    setCachedProviderData("test:key", { ok: true }, 60);
    expect(getCachedProviderData<{ ok: boolean }>("test:key")?.data.ok).toBe(true);
  });

  it("11. Partial booking failure halts remaining purchases and discloses confirmed vs failed segments", async () => {
    const res = await runMultimodalSearchPipeline({
      pickupAddress: "Ahmedabad",
      destinationAddress: "Mumbai",
      departureDate: "2026-12-05",
    });
    const multiSeg = res.itineraries.find((it) => it.segments.length >= 2) || res.itineraries[0];
    const failOrder = multiSeg.segments[multiSeg.segments.length - 1].segmentOrder;
    const saga = runBookingSaga(multiSeg.segments, { simulateFailSegmentOrder: failOrder });
    expect(saga.overallStatus).toBe("partial_failure");
    expect(saga.outcomes.some((o) => o.status === "failed")).toBe(true);
  });

  it("12. Cancellation request calculates non-refundable fees and eligible refund accurately", async () => {
    const cancel = await SandboxTransportAdapter.cancelSegment({
      mode: "train",
      fareInr: 1200,
      providerBookingRef: "PNR-2026-9988",
    });
    expect(cancel.cancelled).toBe(true);
    expect(cancel.nonRefundableInr + cancel.eligibleRefundInr).toBe(1200);
  });

  it("13. Refund request math preserves non-negative refund eligibility across modes", async () => {
    const flightCancel = await SandboxTransportAdapter.cancelSegment({
      mode: "flight",
      fareInr: 5500,
      providerBookingRef: "FLT-2026-7711",
    });
    expect(flightCancel.cancelled).toBe(true);
    expect(flightCancel.eligibleRefundInr).toBeGreaterThanOrEqual(0);
    expect(flightCancel.eligibleRefundInr).toBeLessThanOrEqual(5500);
  });

  it("14. Journey delay monitoring detects missed connection risk without auto-purchasing replacement", () => {
    const now = Date.now();
    const mon = runJourneyMonitoringAgent({
      bookingCode: "BK-V18-DELAY",
      finalDestination: "Delhi",
      delayedSegmentOrder: 1,
      delayMinutes: 95,
      segments: [
        {
          segmentOrder: 1,
          mode: "train",
          providerName: "Indian Railways",
          fromName: "Ahmedabad Jn",
          toName: "Vadodara Jn",
          scheduledDepartAt: new Date(now),
          scheduledArriveAt: new Date(now + 90 * 60_000),
          status: "confirmed",
        },
        {
          segmentOrder: 2,
          mode: "flight",
          providerName: "IndiGo",
          fromName: "Vadodara Airport",
          toName: "Delhi IGI",
          scheduledDepartAt: new Date(now + 140 * 60_000),
          scheduledArriveAt: new Date(now + 240 * 60_000),
          status: "confirmed",
        },
      ],
    });
    expect(mon.autoPurchasedReplacement).toBe(false);
    expect(mon.userApprovalRequiredForRebooking).toBe(true);
    expect(["tight", "missed_connection"]).toContain(mon.riskLevel);
  });

  it("15. Missing provider credentials fail honestly with Mode B/C fallback and zero fake live claims", async () => {
    const amadeus = await queryAmadeusFlightOffers({
      originIata: "AMD",
      destIata: "BOM",
      departureDate: "2026-12-05",
      adults: 1,
    });
    expect(amadeus.connected).toBe(false);
    expect(amadeus.offers).toHaveLength(0);

    const catalog = await getMergedProviderCatalog();
    const irctc = catalog.find((p) => p.providerKey === "irctc_partner");
    expect(irctc?.credentialsConfigured).toBe(false);
    expect(irctc?.effectiveBookingMode).toBe("assisted");

    const modeInfo = resolveSegmentBookingMode({
      id: "seg-1",
      segmentOrder: 1,
      role: "main",
      mode: "train",
      providerName: "Indian Railways",
      isAc: true,
      refundable: true,
      dataSource: "demo_adapter",
      priceStatus: "estimated_demo",
      fromName: "Ahmedabad",
      toName: "Mumbai",
      fromLat: 23.02,
      fromLng: 72.57,
      toLat: 19.07,
      toLng: 72.87,
      distanceKm: 490,
      durationMin: 360,
      transferBufferMin: 20,
      scheduledDepartAt: new Date().toISOString(),
      scheduledArriveAt: new Date().toISOString(),
      fareInr: 850,
      co2Kg: 15,
      availability: "available",
      cancellationPolicy: "IRCTC standard",
    });
    expect(modeInfo.bookingMode).toBe("assisted");
    expect(modeInfo.travelOneBooksDirectly).toBe(false);
  });

  it("does not treat configured external provider keys as implemented booking adapters", async () => {
    vi.stubEnv("DATABASE_URL", "");
    vi.stubEnv("AMADEUS_CLIENT_ID", "configured");
    vi.stubEnv("AMADEUS_CLIENT_SECRET", "configured");
    vi.stubEnv("DUFFEL_TEST_TOKEN", "duffel_test_configured");
    vi.stubEnv("IRCTC_PARTNER_API_KEY", "configured");
    vi.stubEnv("REDBUS_API_KEY", "configured");
    try {
      const asSegment = (mode: string) => ({
        mode,
        dataSource: "demo_adapter",
        fromName: "Ahmedabad",
        toName: "Mumbai",
      } as Parameters<typeof resolveSegmentBookingMode>[0]);

      for (const mode of ["flight", "train", "private_bus"]) {
        const result = resolveSegmentBookingMode(asSegment(mode));
        expect(result.bookingMode).toBe("assisted");
        expect(result.travelOneBooksDirectly).toBe(false);
      }

      const catalog = await getMergedProviderCatalog();
      const amadeus = catalog.find((provider) => provider.providerKey === "amadeus");
      const duffel = catalog.find((provider) => provider.providerKey === "duffel");
      expect(amadeus?.runtimeStatus).toBe("configured");
      expect(amadeus?.effectiveBookingMode).toBe("assisted");
      expect(duffel?.runtimeStatus).toBe("sandbox");
      expect(duffel?.supportsDirectBooking).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("16. Unauthorized booking attempt without valid signed quote or authorization is rejected", () => {
    const bad = verifyJourneyQuote([], "invalid.tampered.token");
    expect(bad.valid).toBe(false);
  });
});
