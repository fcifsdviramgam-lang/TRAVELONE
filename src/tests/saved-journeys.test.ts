import { describe, expect, it } from "vitest";
import {
  addToChecklist, checklistOrder, offlineTripCard, parseChecklist, savedLegStatus,
  snapshotJourney, updateOutsideBooking,
} from "@/lib/booking/saved-journeys";
import type { CompleteJourneyOption } from "@/lib/providers/types";

const id = "3386768d-d6d7-40d8-92e5-2107d6ed4eee";
const date = "2099-12-02T10:00:00Z";
const base = {
  id: "raw-route", originLabel: "Home gate", destinationLabel: "Mumbai station",
  availabilityToken: "private-signed-token", quoteToken: "private-quote-token",
  availabilityPassengers: 2, totalFareInr: 450,
  segments: [
    { segmentOrder: 1, mode: "walk", fromName: "Home gate", toName: "Bus stop",
      providerName: "Walk", dataSource: "demo_adapter", scheduledDepartAt: date,
      scheduledArriveAt: date, fromLat: 22.313, providerBookingRef: "DO-NOT-COPY" },
    { segmentOrder: 2, mode: "private_bus", fromName: "Bus stop", toName: "Mumbai station",
      providerName: "Example coach", dataSource: "demo_adapter", scheduledDepartAt: date, scheduledArriveAt: date },
    { segmentOrder: 3, mode: "cab", fromName: "Mumbai station", toName: "Destination",
      providerName: "Example cab", dataSource: "external_deeplink", scheduledDepartAt: date, scheduledArriveAt: date },
  ],
} as unknown as CompleteJourneyOption;

describe("on-device saved journey checklist", () => {
  it("saves only the itinerary snapshot; no credentials, coordinates, payment or future booking claim", () => {
    const card = snapshotJourney(base, id);
    expect(card.legs.map(savedLegStatus)).toEqual(["No booking needed", "Still to book or verify", "Still to book or verify"]);
    expect(JSON.stringify(card)).not.toMatch(/private-signed-token|private-quote-token|DO-NOT-COPY|22.313|totalFare|availabilityPassengers/);
    expect(parseChecklist(JSON.stringify([card, card, { id: "broken" }]))).toEqual([card]);
    expect(parseChecklist("corrupt")).toEqual([]);
  });

  it("deduplicates repeated saves without replacing recorded references", () => {
    const card = snapshotJourney(base, id);
    const current = updateOutsideBooking([card], id, 2, true, " SAMPLE-42 ");
    const duplicate = snapshotJourney(base, "e8b5becd-0dce-4a21-bc96-0ca2bf99e242");
    const result = addToChecklist(current, duplicate);
    expect(result.alreadySaved).toBe(true);
    expect(result.cards).toHaveLength(1);
    expect(result.card.legs[1].reference).toBe("SAMPLE-42");
  });

  it("keeps pending legs first and never treats a manual mark as verified", () => {
    const card = snapshotJourney(base, id);
    const [saved] = updateOutsideBooking([card], id, 2, true, "SAMPLE-42");
    expect(checklistOrder(saved.legs).map(l => l.order)).toEqual([3,1,2]);
    expect(savedLegStatus(saved.legs[1])).toBe("Booked outside TravelOne · not verified");
    expect(updateOutsideBooking([saved], id, 2, false, "")[0].legs[1].reference).toBe("");
    expect(() => updateOutsideBooking([card], id, 1, true, "")).toThrow(/no longer/);
    expect(() => updateOutsideBooking([card], id, 2, true, "<invalid>")).toThrow(/reference/);
  });

  it("produces a plainly labeled offline itinerary without references or active links", () => {
    const [saved] = updateOutsideBooking([snapshotJourney(base, id)], id, 3, true, "SECRETREF");
    const file = offlineTripCard(saved);
    expect(file).toContain("Itinerary, not a ticket");
    expect(file).toContain("IST");
    expect(file).toContain("Example coach");
    expect(file).not.toMatch(/SECRETREF|http/);
    expect(file.indexOf("1. Walk")).toBeLessThan(file.indexOf("3. Cab"));
  });
});
