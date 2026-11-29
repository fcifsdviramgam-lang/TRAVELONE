import { describe, it, expect, beforeEach } from "vitest";
import crypto from "crypto";
import {
  runDijkstraTransitPath,
  getIstTrafficMultiplier,
  scoreJourneyMultiObjective,
  computeMissedConnectionProbability,
} from "@/lib/routing/graph-router";
import { planMultimodalJourneysDetailed } from "@/lib/routing/engine";
import {
  canCallProvider,
  recordProviderFailure,
  recordProviderSuccess,
  resetCircuitBreaker,
  getAllProviderHealth,
} from "@/lib/providers/circuit-breaker";
import { verifyRazorpayCheckoutSignature } from "@/lib/payments/gateway";
import { analyzeNaturalLanguageTripRequest } from "@/lib/ai/requirement-analyzer";

describe("TravelOne v14 Peak Logic & Algorithms Suite", () => {
  beforeEach(() => {
    resetCircuitBreaker();
  });

  it("solves multi-objective Dijkstra transit paths across Indian hubs (fastest vs cheapest vs eco)", () => {
    const fastest = runDijkstraTransitPath({
      originKey: "ahmedabad",
      destKey: "delhi",
      objective: "fastest",
      departureTimeHHMM: "08:00",
    });
    const cheapest = runDijkstraTransitPath({
      originKey: "ahmedabad",
      destKey: "delhi",
      objective: "cheapest",
      departureTimeHHMM: "08:00",
    });
    const eco = runDijkstraTransitPath({
      originKey: "ahmedabad",
      destKey: "delhi",
      objective: "eco",
      departureTimeHHMM: "08:00",
    });

    expect(fastest).not.toBeNull();
    expect(cheapest).not.toBeNull();
    expect(eco).not.toBeNull();
    expect(fastest!.totalDurationMin).toBeLessThan(cheapest!.totalDurationMin);
    expect(cheapest!.totalFareInr).toBeLessThan(fastest!.totalFareInr);
    expect(eco!.totalCarbonKg).toBeLessThan(fastest!.totalCarbonKg);
  });

  it("applies realistic IST peak-hour traffic multipliers to road modes only", () => {
    expect(getIstTrafficMultiplier("09:00", "cab")).toBe(1.25);
    expect(getIstTrafficMultiplier("18:30", "private_bus")).toBe(1.3);
    expect(getIstTrafficMultiplier("02:00", "cab")).toBe(0.9);
    expect(getIstTrafficMultiplier("18:30", "train")).toBe(1.0);
    expect(getIstTrafficMultiplier("18:30", "flight")).toBe(1.0);
  });

  it("attaches Pareto optimality, composite score & weather-sensitive missed-connection probability", () => {
    const clearRes = planMultimodalJourneysDetailed({
      origin: "Mehsana",
      destination: "Mumbai",
      tripType: "one_way",
      travelDate: "2026-12-10",
      departureTime: "07:00",
      adults: 1,
      children: 0,
      seniors: 0,
      luggage: "medium",
      weatherExtraBufferMin: 0,
    });
    const stormRes = planMultimodalJourneysDetailed({
      origin: "Mehsana",
      destination: "Mumbai",
      tripType: "one_way",
      travelDate: "2026-12-10",
      departureTime: "07:00",
      adults: 1,
      children: 0,
      seniors: 0,
      luggage: "medium",
      weatherExtraBufferMin: 30,
    });

    expect(clearRes.journeys.some((j) => j.isParetoOptimal)).toBe(true);
    const multiClear = clearRes.journeys.find((j) => j.transfersCount >= 2)!;
    const clearRisk = computeMissedConnectionProbability(multiClear, 0);
    const stormRisk = computeMissedConnectionProbability(multiClear, 30);
    expect(stormRisk).toBeGreaterThan(clearRisk);
    expect(scoreJourneyMultiObjective(multiClear, stormRes.journeys, 30).compositeScore).toBeGreaterThan(0);
  });

  it("enforces circuit-breaker transitions CLOSED -> OPEN -> HALF_OPEN -> CLOSED", () => {
    const key = "Test-Airline-API";
    const t0 = 1_000_000;
    expect(canCallProvider(key, t0)).toBe(true);
    for (let i = 0; i < 4; i++) {
      recordProviderFailure(key, "503 Upstream", 120, t0 + i * 100);
    }
    expect(canCallProvider(key, t0 + 5_000)).toBe(false); // OPEN during cooldown
    expect(canCallProvider(key, t0 + 65_000)).toBe(true); // HALF_OPEN after 60s cooldown
    recordProviderSuccess(key, 45, t0 + 65_500);
    const health = getAllProviderHealth().find((p) => p.provider === key)!;
    expect(health.state).toBe("CLOSED");
    expect(health.consecutiveFailures).toBe(0);
  });

  it("verifies live Razorpay checkout HMAC-SHA256 signatures accurately", () => {
    const secret = "rzp_secret_key_123";
    const orderId = "order_ABC123";
    const paymentId = "pay_XYZ789";
    const validSig = crypto
      .createHmac("sha256", secret)
      .update(`${orderId}|${paymentId}`)
      .digest("hex");

    expect(
      verifyRazorpayCheckoutSignature({ orderId, paymentId, signature: validSig, secret })
    ).toBe(true);
    expect(
      verifyRazorpayCheckoutSignature({ orderId, paymentId, signature: "00".repeat(32), secret })
    ).toBe(false);
  });

  it("parses Hindi, Gujarati, Hinglish & weekday travel queries cleanly", () => {
    const gu = analyzeNaturalLanguageTripRequest("અમદાવાદ થી મુંબઈ kal budget 4500");
    expect(gu.pickupAddress).toContain("Ahmedabad");
    expect(gu.destinationAddress).toContain("Mumbai");
    expect(gu.maxBudgetInr).toBe(4500);

    const hi = analyzeNaturalLanguageTripRequest("अहमदाबाद से दिल्ली Friday morning under ₹6000");
    expect(hi.pickupAddress).toContain("Ahmedabad");
    expect(hi.destinationAddress).toContain("Delhi");
    expect(hi.maxBudgetInr).toBe(6000);
  });
});
