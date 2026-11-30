import { describe, it, expect, vi } from "vitest";
import { POST } from "@/app/api/journeys/search/route";
import { POST as places } from "@/app/api/journeys/places/route";
import { resolveHub, airportForEndpoint } from "@/lib/providers/hubs";
import { planMultimodalJourneys } from "@/lib/routing/engine";
import { indiaTimeMs, arrivesBy } from "@/lib/routing/india-time";
import { parseTripBrief } from "@/lib/routing/trip-brief";
import { safeAccountReturnPath } from "@/lib/privacy-return-path";

vi.mock("@/lib/prisma", () => ({ prisma: { partnerRoute: { findMany: vi.fn().mockResolvedValue([]) } } }));
vi.mock("@/lib/weather", () => ({ fetchDestinationWeather: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/auth", () => ({ getAuthSecretRaw: () => "local-audit-key" }));

const base = { origin: "Mehsana", destination: "Mumbai", travelDate: "2099-12-01", departureTime: "07:00",
  requireKnownLocations: true };
function search(overrides: Record<string, unknown>) {
  return POST(new Request("http://localhost/api/journeys/search", { method: "POST", body: JSON.stringify({ ...base, ...overrides }) }));
}

describe("airport identity, precise pins, and India-local deadlines", () => {
  it("keeps BOM and NMI distinct in exact airport estimates and hides unverified terminal and gate claims", async () => {
    expect(resolveHub("Chhatrapati Shivaji Maharaj Terminus, Mumbai").wantsAirport).toBe(false);
    for (const [destination, airportCode] of [["Mumbai Airport (BOM)", "BOM"], ["Navi Mumbai International Airport", "NMI"]]) {
      expect(resolveHub(destination).hub.airportCode).toBe(airportCode);
      const result = await search({ destination, preferredModes: ["flight"], strictFilters: true });
      expect(result.status).toBe(200);
      const { journeys } = await result.json();
      expect(journeys.length).toBeGreaterThan(0);
      expect(journeys[0].segments.find((s: { mode: string }) => s.mode === "flight")).toMatchObject({
        serviceCode: `AMD-${airportCode}`,
      });
      expect(journeys[0].segments.find((s: { mode: string }) => s.mode === "flight").platformOrGate).toBeFalsy();
    }
  });

  it("requires a choice for an ambiguous airport and an exact pin for an explicit terminal", async () => {
    const ambiguous = await search({ destination: "Mumbai Airport" });
    expect(ambiguous.status).toBe(422);
    expect((await ambiguous.json()).error).toMatch(/BOM.*NMI/);
    const terminal = await search({ destination: "BOM T2" });
    expect(terminal.status).toBe(422);
    expect((await terminal.json()).error).toMatch(/terminal entrance/i);
    const wrongPin = await search({ destination: "BOM T2", destinationPoint: { lat: 18.9944, lng: 73.0703 } });
    expect(wrongPin.status).toBe(422);
    expect((await wrongPin.json()).error).toMatch(/does not match BOM/);
  });

  it("does not invent a precise pin and preserves a chosen terminal through to the last leg", async () => {
    const area = await places(new Request("http://localhost/api/journeys/places", { method: "POST", body: JSON.stringify({ query: "NMI" }) }));
    expect((await area.json()).places).toMatchObject([{ label: expect.stringMatching(/NMI/), areaOnly: true }]);
    const point = { lat: 19.097, lng: 72.874 };
    const result = await search({ destination: "BOM T2", destinationPoint: point });
    expect(result.status).toBe(200);
    const { journeys } = await result.json();
    expect(journeys.length).toBeGreaterThan(0);
    expect(journeys[0].segments.at(-1)).toMatchObject({ toName: "BOM T2", toLat: point.lat, toLng: point.lng });
    expect(airportForEndpoint("Mumbai Airport", resolveHub("Mumbai").hub, {lat:18.9944,lng:73.0703}).airportCode).toBe("NMI");
  });

  it("accepts 16:45 and 17:00 IST but not 17:15 or the next day's 16:45", () => {
    expect(arrivesBy("2099-12-01T11:15:00Z", "2099-12-01", "17:00")).toBe(true);
    expect(arrivesBy("2099-12-01T11:30:00Z", "2099-12-01", "17:00")).toBe(true);
    expect(arrivesBy("2099-12-01T11:45:00Z", "2099-12-01", "17:00")).toBe(false);
    expect(arrivesBy("2099-12-02T11:15:00Z", "2099-12-01", "17:00")).toBe(false);
    expect(indiaTimeMs("2099-02-29", "17:00")).toBeNaN();
  });

  it("enforces an overnight arrival date and never silently relaxes a deadline", async () => {
    const invalid = await search({ departureTime: "23:50", requiredArrivalTime: "12:00" });
    expect(invalid.status).toBe(422);
    const overnight = await search({ departureTime: "23:50", requiredArrivalDate: "2099-12-02", requiredArrivalTime: "12:00" });
    expect(overnight.status).toBe(200);
    const data = await overnight.json();
    expect(data.journeys.length).toBeGreaterThan(0);
    expect(data.journeys.every((j: {arrivalAt: string}) => arrivesBy(j.arrivalAt, "2099-12-02", "12:00"))).toBe(true);
    expect(planMultimodalJourneys({ ...base, tripType: "one_way", adults: 1, children: 0, seniors: 0,
      luggage: "light", strictFilters: false, requiredArrivalTime: "07:01" })).toEqual([]);
  });

  it("interprets relative dates in India and rejects impossible 12-hour clocks", () => {
    expect(parseTripBrief("Mehsana to BOM by 5 p.m. tomorrow", new Date("2099-12-01T20:00:00Z"))).toMatchObject({
      requiredArrivalTime: "17:00", travelDate: "2099-12-03",
    });
    expect(parseTripBrief("Mehsana to BOM by 17 p.m.").requiredArrivalTime).toBeUndefined();
  });
});

describe("account navigation", () => {
  it("restores the requested account page and keeps return locations internal", () => {
    expect(safeAccountReturnPath("/autonomous")).toBe("/autonomous");
    expect(safeAccountReturnPath("/trips/example?view=legs")).toBe("/trips/example?view=legs");
    expect(safeAccountReturnPath("https://example.test/")).toBe("/dashboard");
    expect(safeAccountReturnPath("/api/auth/login")).toBe("/dashboard");
  });
});
