import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RideProviderHandoff } from "@/components/RideProviderHandoff";
import { formatProposedPickupIST, rideProvidersFor, showTrackedRideHandoff } from "@/lib/providers/ride-handoff";

describe("ride provider handoff", () => {
  it.each(["cab", "auto", "bike_taxi"])("offers all three providers for %s", (mode) => {
    expect(rideProvidersFor(mode).map(p => new URL(p.href).hostname).sort()).toEqual([
      "book.olacabs.com", "m.uber.com", "www.rapido.bike",
    ]);
  });
  it("leaves other transport modes unchanged", () => {
    expect(rideProvidersFor("train")).toEqual([]);
    expect(rideProvidersFor("walk")).toEqual([]);
  });
  it("uses the planned time in IST and omits invalid or timezone-ambiguous input", () => {
    expect(formatProposedPickupIST("2026-12-29T02:30:00.000Z")).toMatch(/29 Dec 2026.*8:00\s*am IST/i);
    expect(formatProposedPickupIST("2026-12-29T08:00:00")).toBeNull();
    expect(formatProposedPickupIST("not-a-date")).toBeNull();
  });
  it("shows handoff for unfinished or simulated segments, not an already confirmed ride", () => {
    const ride = { mode: "cab", dataSource: "partner_db" };
    expect(showTrackedRideHandoff({ ...ride, status: "external_required" })).toBe(true);
    expect(showTrackedRideHandoff({ ...ride, status: "confirmed", providerBookingRef: "SBX-CAB-123" })).toBe(true);
    expect(showTrackedRideHandoff({ ...ride, status: "confirmed", providerBookingRef: "OPERATOR123" })).toBe(false);
    expect(showTrackedRideHandoff({ ...ride, status: "cancelled", providerBookingRef: "SBX-CAB-123" })).toBe(false);
  });
  it.each(["Pickup ride", "Final drop-off ride", "Direct ride"] as const)("shows provider links before the collapsed tips for %s", stage => {
    const html = renderToStaticMarkup(createElement(RideProviderHandoff, {
      mode: "cab", stage, fromName: "Test pickup", toName: "Test drop-off",
    }));
    expect(html).toContain(`aria-label="${stage} providers"`);
    const expanded = html.split("<details>")[0];
    expect(expanded).toContain("https://m.uber.com/");
    expect(expanded).toContain("https://book.olacabs.com/");
    expect(expanded).toContain("https://www.rapido.bike/");
  });
  it("renders links without sending private pickup or drop-off in the provider URLs", () => {
    const html = renderToStaticMarkup(createElement(RideProviderHandoff, {
      mode: "auto", fromName: "Private pickup & flat number", toName: "Personal drop-off",
    }));
    expect(html).toContain("TravelOne does not book or charge you here");
    expect(html).toContain("Copy pickup");
    expect(html).toContain("Open Ola Outstation");
    expect(html).toContain("Advance scheduling isn’t verified");
    for (const link of Array.from(html.matchAll(/href="([^"]+)"/g), match => new URL(match[1]))) {
      expect(link.search).toBe("");
      expect(link.hash).toBe("");
    }
  });
});
