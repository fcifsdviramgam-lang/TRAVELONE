import { describe, it, expect } from "vitest";
import { computeProposalPricing, mapTripModeToPreferred } from "@/lib/ai/auto-booker";
import { planMultimodalJourneysDetailed } from "@/lib/routing/engine";
import { signJourneyQuote, verifyJourneyQuote } from "@/lib/booking/quote-signature";
import { runBookingSaga } from "@/lib/booking/saga";

describe("TravelOne v12 AI Trip Auto-Search, Confirm Payment & Auto-Book Suite", () => {
  it("computes itemized proposal pricing with convenience fee, GST and promo discount", () => {
    const p1 = computeProposalPricing({
      subtotalInr: 4000,
      convenienceFeeInr: 49,
      gstPct: 5,
      discountInr: 400,
    });
    expect(p1.gstAmountInr).toBe(Math.round((4049 * 5) / 100));
    expect(p1.totalPayableInr).toBe(4000 + 49 + p1.gstAmountInr - 400);
  });

  it("maps Trip.mode cleanly to multimodal transport preferences", () => {
    expect(mapTripModeToPreferred("train")).toEqual(["train"]);
    expect(mapTripModeToPreferred("bus")).toEqual(["private_bus"]);
    expect(mapTripModeToPreferred("car")).toEqual(["cab"]);
    expect(mapTripModeToPreferred("mixed")).toBeUndefined();
  });

  it("runs full Select Trip -> AI Search -> 15m HMAC Hold -> Saga Auto-Book pipeline", () => {
    const detailed = planMultimodalJourneysDetailed({
      origin: "Mehsana, Gujarat",
      destination: "Mumbai Airport (BOM)",
      tripType: "one_way",
      travelDate: "2026-12-10",
      departureTime: "07:00",
      adults: 2,
      children: 0,
      seniors: 0,
      budgetInr: 15000,
      luggage: "medium",
    });

    expect(detailed.journeys.length).toBeGreaterThanOrEqual(3);
    const chosen = detailed.journeys[0];
    const holdToken = signJourneyQuote(chosen.segments, 15);
    expect(verifyJourneyQuote(chosen.segments, holdToken).valid).toBe(true);

    const saga = runBookingSaga(chosen.segments);
    expect(saga.overallStatus).toBe("confirmed");
    expect(saga.outcomes.length).toBe(chosen.segments.length);
    expect(saga.outcomes.every((o) => o.status === "confirmed" && Boolean(o.providerBookingRef))).toBe(true);
  });
});
