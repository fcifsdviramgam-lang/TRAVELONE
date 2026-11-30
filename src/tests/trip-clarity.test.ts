import { describe, expect, it, vi } from "vitest";
import { parseTripBrief } from "@/lib/routing/trip-brief";
import { backupFor, connectionsFor } from "@/lib/routing/connection-review";
import { formatAvailabilityCheckedAt, trackerLegLabel } from "@/lib/booking/availability-display";
import { POST } from "@/app/api/journeys/search/route";
import type { CompleteJourneyOption, JourneySegment } from "@/lib/providers/types";

vi.mock("@/lib/prisma", () => ({ prisma: { partnerRoute: { findMany: vi.fn().mockResolvedValue([]) } } }));
vi.mock("@/lib/weather", () => ({ fetchDestinationWeather: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/auth", () => ({ getAuthSecretRaw: () => "planner-test-key" }));

function search(body: Record<string, unknown>) {
  return POST(new Request("http://localhost/api/journeys/search", {
    method: "POST", body: JSON.stringify({
      origin: "Ahmedabad", destination: "Mumbai", travelDate: "2099-12-01", returnDate: "2099-12-03",
      departureTime: "07:00", requireKnownLocations: true, ...body,
    }),
  }));
}

describe("editable brief and strict planner search", () => {
  it("extracts the example into valid independent filters", () => {
    expect(parseTripBrief("Ahmedabad to Mumbai under ₹2,500, no flights, minimal walking")).toEqual({
      origin: "Ahmedabad", destination: "Mumbai", budgetInr: 2500, avoidFlights: true, maxWalkKm: 0.5,
    });
    expect(parseTripBrief("From Vadodara to Pune on Friday; max one transfer; max 250 metres walking")).toEqual({
      origin: "Vadodara", destination: "Pune", maxTransfers: 1, maxWalkKm: 0.25,
    });
  });

  it("does not assume a budget in another currency or invert wheelchair preference", () => {
    expect(parseTripBrief("under 50 USD; no wheelchair")).toEqual({});
    expect(parseTripBrief("under 2,300.50 INR, direct only")).toEqual({ budgetInr: 2300.5, maxTransfers: 0 });
    expect(parseTripBrief("tomorrow, at most 2 transfers", new Date(2099, 10, 30))).toEqual({
      travelDate: "2099-12-01", maxTransfers: 2,
    });
  });

  it("previews the deadline, date, passengers and route extracted from a natural-language brief", () => {
    expect(parseTripBrief(
      "Pick me up from my home in Mehsana and get me to Mumbai Airport by 5 p.m. tomorrow. Two adults, one suitcase, budget ₹6,000.",
      new Date(2099, 10, 30),
    )).toMatchObject({
      origin: "my home in Mehsana", destination: "Mumbai Airport", travelDate: "2099-12-01",
      requiredArrivalTime: "17:00", adults: 2, luggage: "medium", budgetInr: 6000,
    });
  });

  it("does not silently relax an impossible budget or exclusion for strict return and multi-city requests", async () => {
    const one = await (await search({ strictFilters: true, avoidModes: ["flight"], budgetInr: 1, tripType: "round_trip" })).json();
    expect(one.journeys).toEqual([]);
    expect(one.returnJourneys).toEqual([]);
    expect(one.relaxedNotice).toMatch(/no filters were relaxed/i);
    const multi = await (await search({ strictFilters: true, budgetInr: 1, tripType: "multi_city", extraStops: [{
      origin: "Mumbai", destination: "Pune", travelDate: "2099-12-02", departureTime: "08:00",
    }] })).json();
    expect(multi.multiCityLegs[0].options).toEqual([]);
  });

  it("preserves eligible modes, walking cap and total in actual returned options", async () => {
    const result = await (await search({ strictFilters: true, avoidModes: ["flight"], budgetInr: 2500, maxWalkKm: 0.5 })).json();
    expect(result.journeys.length).toBeGreaterThan(0);
    for (const o of result.journeys) {
      expect(o.modesUsed).not.toContain("flight");
      expect(o.totalFareInr).toBeLessThanOrEqual(2500);
      expect(o.walkingDistanceKm).toBeLessThanOrEqual(0.5);
    }
  });

  it("honors a required arrival time and explains when no route meets it", async () => {
    const result = await (await search({ strictFilters: true, requiredArrivalTime: "07:01" })).json();
    expect(result.journeys).toEqual([]);
    expect(result.filtersRelaxed).toBe(true);
    expect(result.relaxedNotice).toMatch(/no filters were relaxed/i);
  });
});

const first = { toName: "Station A", scheduledArriveAt: "2099-12-01T20:55:00Z", transferBufferMin: 15,
  scheduledDepartAt: "2099-12-01T20:00:00Z", fromName: "Pickup", mode: "cab" } as JourneySegment;
const next = { fromName: "Station B", scheduledDepartAt: "2099-12-01T21:00:00Z", mode: "train" } as JourneySegment;
const make = (id: string, segments: JourneySegment[], to = "Mumbai") =>
  ({ id, segments, originLabel: "Ahmedabad", destinationLabel: to, totalFareInr: 1000 }) as CompleteJourneyOption;

describe("transfer warnings and honest booking status", () => {
  it("shows availability-check timestamps in India time and handles invalid responses", () => {
    expect(formatAvailabilityCheckedAt("2026-11-30T09:02:03.672Z")).toBe("30 Nov 2026, 2:32 pm IST");
    expect(formatAvailabilityCheckedAt("not-a-timestamp")).toBeNull();
  });

  it("measures the real timestamp gap, flags cross-station transfers, and offers only eligible alternatives", () => {
    const original = make("tight", [first, next]);
    const direct = make("direct", [first]);
    expect(connectionsFor(original.segments)[0]).toMatchObject({
      gapMinutes: 5, planningBuffer: 30, changesLocation: true, tight: true,
    });
    expect(connectionsFor([first, { ...next, fromName: first.toName, scheduledDepartAt: "2099-12-01T22:00:00Z" }])[0].tight).toBe(false);
    expect(backupFor(original, [original, make("other", [first], "Pune"), direct])).toBe(direct);
    expect(backupFor(direct, [original])).toBeUndefined();
  });

  it("does not label demo references, partner inventory or unknown confirmations as provider tickets", () => {
    const status = "confirmed";
    expect(trackerLegLabel({ status, dataSource: "demo_adapter", providerBookingRef: "TRAABCDEF" })).toMatch(/Demo only/);
    expect(trackerLegLabel({ status, dataSource: "partner_db" })).toMatch(/verify with operator/);
    expect(trackerLegLabel({ status, dataSource: "external_deeplink" })).toBe("Book with provider");
    expect(trackerLegLabel({ status, dataSource: "unknown" })).toBe("Confirmation not verified");
  });
});
