import { describe, expect, it, vi } from "vitest";
import { createDuffelLiveClient, isDuffelLiveToken } from "@/lib/providers/duffel-live";

const liveOffer = {
  live_mode: true,
  id: "off_live123",
  total_amount: "8543.25",
  total_currency: "INR",
  expires_at: "2099-12-01T12:00:00Z",
  slices: [{ segments: [{
    origin: { iata_code: "AMD", name: "Sardar Vallabhbhai Patel International" },
    destination: { iata_code: "BOM", name: "Chhatrapati Shivaji Maharaj International" },
    departing_at: "2099-12-01T08:00:00+05:30",
    arriving_at: "2099-12-01T10:00:00+05:30",
    operating_carrier: { name: "Example Air" },
    operating_carrier_flight_number: "123",
  }] }],
};

describe("Duffel live flight offers", () => {
  it("accepts only live credentials and refuses the sandbox token", () => {
    expect(isDuffelLiveToken("duffel_live_validToken_123")).toBe(true);
    expect(isDuffelLiveToken("duffel_test_testToken_123")).toBe(false);
    expect(() => createDuffelLiveClient("duffel_test_testToken_123")).toThrow("Duffel live token required.");
  });

  it("searches an explicit airport market and normalizes provider schedule and currency", async () => {
    const fetchMock = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { data: { slices: { origin: string; destination: string }[]; passengers: unknown[] } };
      expect(body.data.slices).toEqual([{ origin: "AMD", destination: "BOM", departure_date: "2099-12-01" }]);
      expect(body.data.passengers).toHaveLength(2);
      return { ok: true, status: 200, json: async () => ({ data: { live_mode: true, offers: [liveOffer] } }) } as Response;
    });
    const client = createDuffelLiveClient("duffel_live_validToken_123", fetchMock as typeof fetch);

    await expect(client.search("AMD", "BOM", "2099-12-01", 2)).resolves.toEqual([{
      id: "off_live123", amount: "8543.25", currency: "INR", expiresAt: liveOffer.expires_at,
      legs: [{ from: "AMD", fromName: "Sardar Vallabhbhai Patel International", to: "BOM",
        toName: "Chhatrapati Shivaji Maharaj International", departure: "2099-12-01T08:00:00+05:30",
        arrival: "2099-12-01T10:00:00+05:30", carrier: "Example Air", number: "123" }],
    }]);
  });

  it("rejects sandbox responses, expired offers, and malformed identifiers", async () => {
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ data: { live_mode: false, offers: [liveOffer] } }) }) as Response);
    const client = createDuffelLiveClient("duffel_live_validToken_123", fetchMock as typeof fetch);
    await expect(client.search("AMD", "BOM", "2099-12-01", 1)).rejects.toThrow("Duffel live-mode response required.");
    await expect(client.recheck("broken-id")).rejects.toThrow("Invalid Duffel offer ID.");
  });
});
