import { afterEach, describe, expect, it, vi } from "vitest";
import { fromPixels, photonPlaces, toPixels } from "@/lib/routing/door-location";
import { POST as search } from "@/app/api/journeys/search/route";
import { POST as availability } from "@/app/api/journeys/availability/route";
import { POST as places } from "@/app/api/journeys/places/route";
import { signAvailability, type AvailabilityLeg } from "@/lib/booking/availability";
import type { CompleteJourneyOption } from "@/lib/providers/types";

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { partnerRoute: { findMany } } }));
vi.mock("@/lib/auth", () => ({ getAuthSecretRaw: () => "test-secret" }));
vi.mock("@/lib/weather", () => ({ fetchDestinationWeather: vi.fn().mockResolvedValue(null) }));

const pick = { lat: 23.0616, lng: 72.5802 };
const drop = { lat: 19.0522, lng: 72.8301 };
const post = (body: unknown) => new Request("https://travelone.test", {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
});

afterEach(() => {
  vi.unstubAllGlobals();
  findMany.mockReset();
});

describe("door-to-door journey planning", () => {
  it("preserves exact endpoints on the outbound, return and multi-city legs", async () => {
    findMany.mockResolvedValue([]);
    const payload = {
      origin: "Pickup map point", destination: "Destination map point",
      originPoint: pick, destinationPoint: drop,
      travelDate: "2035-01-02", returnDate: "2035-01-04",
      requireKnownLocations: true, requireDoorPoints: true,
    };
    const res = await search(post({ ...payload, tripType: "round_trip" }));
    expect(res.status).toBe(200);
    const data = await res.json();
    function check(options: CompleteJourneyOption[], from: typeof pick, to: typeof drop) {
      expect(options.length).toBeGreaterThan(0);
      for (const option of options) {
        expect(option.segments[0]).toMatchObject({ fromLat: from.lat, fromLng: from.lng });
        expect(option.segments.at(-1)).toMatchObject({ toLat: to.lat, toLng: to.lng });
        for (const [index, leg] of option.segments.slice(1).entries()) {
          const previous = option.segments[index];
          expect(leg).toMatchObject({ fromLat: previous.toLat, fromLng: previous.toLng, fromName: previous.toName });
          expect(Date.parse(leg.scheduledDepartAt)).toBeGreaterThanOrEqual(Date.parse(previous.scheduledArriveAt));
        }
        for (const leg of option.segments) {
          expect(leg.externalBookingUrl ?? "").not.toContain(encodeURIComponent(leg.toName));
          if (leg.role === "first_mile" || leg.role === "last_mile") expect(["auto", "cab"]).toContain(leg.mode);
          if (leg.role === "transfer") expect(["walk", "metro"]).toContain(leg.mode);
        }
      }
    }
    check(data.journeys, pick, drop);
    check(data.returnJourneys, drop, pick);

    const multi = await search(post({ ...payload, tripType: "multi_city", extraStops: [
      { origin: "Alternate pickup", destination: "Alternate drop", originPoint: drop, destinationPoint: pick,
        travelDate: "2035-01-05" },
    ] }));
    expect(multi.status).toBe(200);
    const multiData = await multi.json();
    check(multiData.multiCityLegs[0].options, drop, pick);
    check(multiData.journeys, pick, drop);
    const option = data.journeys[0];
    const checked = await availability(post({
      token: option.availabilityToken, passengers: option.availabilityPassengers, legs: option.segments,
    }));
    expect(checked.status).toBe(200);
    const availabilityResult = await checked.json();
    expect(Date.parse(availabilityResult.checkedAt)).not.toBeNaN();
    expect(availabilityResult.legs.some((leg: { status: string }) => leg.status === "external_check")).toBe(true);
  });

  it("rejects missing or identical doors before querying inventory; city estimates remain opt-in", async () => {
    const base = { origin: "Ahmedabad", destination: "Mumbai", travelDate: "2035-01-02", requireDoorPoints: true };
    expect((await search(post(base))).status).toBe(422);
    expect((await search(post({ ...base, originPoint: pick, destinationPoint: pick }))).status).toBe(422);
    expect(findMany).not.toHaveBeenCalled();
    findMany.mockResolvedValue([]);
    expect((await search(post({ ...base, requireDoorPoints: false }))).status).toBe(200);
  });

  it("returns only direct ride estimates between pins in the same city", async () => {
    findMany.mockResolvedValue([]);
    const near = { lat: 23.0366, lng: 72.5651 };
    const res = await search(post({ origin: "Home entrance", destination: "Office entrance",
      originPoint: pick, destinationPoint: near, requireDoorPoints: true, travelDate: "2035-01-02" }));
    expect(res.status).toBe(200);
    const routes: CompleteJourneyOption[] = (await res.json()).journeys;
    expect(routes.flatMap(j => j.modesUsed).sort()).toEqual(["auto", "cab"]);
    for (const r of routes) {
      expect(r.segments).toHaveLength(1);
      expect(r.segments[0]).toMatchObject({ fromLat: pick.lat, toLat: near.lat, fromName: "Home entrance", toName: "Office entrance" });
    }
  });

  it("rejects past precise pickup and a return before the outbound", async () => {
    const base = { origin: "Pickup entrance", destination: "Drop-off entrance", originPoint: pick, destinationPoint: drop, requireDoorPoints: true };
    expect((await search(post({ ...base, travelDate: "2020-01-02" }))).status).toBe(422);
    expect((await search(post({ ...base, tripType: "round_trip", travelDate: "2035-01-02", returnDate: "2035-01-01" }))).status).toBe(422);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("refuses unrecognized unpinned text instead of making up a doorstep", async () => {
    const res = await search(post({
      origin: "Zqx Unknown Place", destination: "Mumbai", travelDate: "2035-01-02", requireKnownLocations: true,
    }));
    expect(res.status).toBe(422);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("retains approved partner routes with estimated connectors to the selected doors", async () => {
    findMany.mockResolvedValue([{
      id: "partner-route", mode: "private_bus", originCity: "Ahmedabad", destCity: "Mumbai",
      departureTime: "17:00", durationMin: 480, fareInr: 300, seatsAvailable: 4,
      isAc: true, refundable: true, isSponsored: false, partner: { businessName: "Example Transport" },
    }]);
    const res = await search(post({
      origin: "Pickup point", destination: "Destination point", originPoint: pick,
      destinationPoint: drop, travelDate: "2035-01-02", departureTime: "07:00",
    }));
    const data = await res.json();
    const partner = data.journeys.find((opt: CompleteJourneyOption) => opt.segments.some(leg => leg.dataSource === "partner_db"));
    expect(partner).toBeDefined();
    expect(partner.segments[0]).toMatchObject({ fromLat: pick.lat, fromLng: pick.lng, dataSource: "demo_adapter" });
    expect(partner.segments[1]).toMatchObject({ partnerRouteId: "partner-route" });
    expect(partner.segments.at(-1)).toMatchObject({ toLat: drop.lat, toLng: drop.lng, dataSource: "demo_adapter" });
    expect(Date.parse(partner.segments[1].scheduledDepartAt) - Date.parse(partner.segments[0].scheduledArriveAt)).toBeGreaterThanOrEqual(20 * 60_000);
  });

  it("rechecks seat counts without assuming inventory is date-specific", async () => {
    const legs: AvailabilityLeg[] = [
      { segmentOrder: 1, mode: "walk", providerName: "Walk", fromName: "A", toName: "B", fareInr: 0, dataSource: "demo_adapter", scheduledDepartAt: "2035-01-02T12:00:00Z" },
      { segmentOrder: 2, mode: "train", providerName: "Estimate", fromName: "B", toName: "C", fareInr: 700, dataSource: "demo_adapter", scheduledDepartAt: "2035-01-02T14:00:00Z" },
      { segmentOrder: 3, mode: "cab", providerName: "Test partner", fromName: "C", toName: "D", fareInr: 300, dataSource: "partner_db", partnerRouteId: "partner-1", scheduledDepartAt: "2035-01-02T15:00:00Z" },
    ];
    const token = signAvailability(2, legs);
    const query = { token, legs, passengers: 2 };
    findMany.mockResolvedValueOnce([{ id: "partner-1", seatsAvailable: 2, isActive: true, partner: { approvalStatus: "approved" } }]);
    const check = await availability(post(query));
    expect(check.status).toBe(200);
    expect((await check.json()).legs).toEqual([
      { order: 1, status: "no_reservation" }, { order: 2, status: "external_check" }, { order: 3, status: "route_inventory_only" },
    ]);
    findMany.mockResolvedValueOnce([{ id: "partner-1", seatsAvailable: 1, isActive: true, partner: { approvalStatus: "approved" } }]);
    const recheck = await availability(post(query));
    expect((await recheck.json()).legs.at(-1)).toEqual({ order: 3, status: "sold_out" });
    expect((await availability(post({ ...query, passengers: 1 }))).status).toBe(409);
    expect((await availability(post({ ...query, legs: legs.map(leg => ({ ...leg, scheduledDepartAt: "2035-02-03T15:00:00Z" })) }))).status).toBe(409);
    expect(findMany).toHaveBeenCalledTimes(2);
  });
});

describe("place lookup and map pin", () => {
  const sample = { features: [
    { geometry: { coordinates: [pick.lng, pick.lat] }, properties: {
      name: "Test Home", city: "Ahmedabad", housenumber: "42", street: "Test Road", countrycode: "IN",
    } },
    { geometry: { coordinates: [51.5, 0] }, properties: { name: "Wrong country", countrycode: "GB" } },
  ] };
  it("returns usable address matches and round-trips the map projection", () => {
    expect(photonPlaces(sample)).toEqual([{ ...pick, label: "Test Home, 42 Test Road, Ahmedabad" }]);
    const { x, y } = toPixels(pick, 16);
    const actual = fromPixels(x, y, 16);
    expect(actual.lat).toBeCloseTo(pick.lat, 8);
    expect(actual.lng).toBeCloseTo(pick.lng, 8);
  });
  it("does not treat a city center result as a house", () => {
    expect(photonPlaces({ features: [{ geometry: { coordinates: [pick.lng, pick.lat] },
      properties: { name: "Ahmedabad", countrycode: "IN", type: "city" },
    }] })).toEqual([{ ...pick, label: "Ahmedabad", areaOnly: true }]);
  });

  it("sends only an explicit query, and returns private, sanitized results", async () => {
    const fake = vi.fn().mockResolvedValue(new Response(JSON.stringify(sample)));
    vi.stubGlobal("fetch", fake);
    const res = await places(post({ query: "42 Test Road Ahmedabad" }));
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect((await res.json()).places).toHaveLength(1);
    expect(fake.mock.calls[0][0].host).toBe("photon.komoot.io");
    expect(fake.mock.calls[0][0].searchParams.get("q")).toBe("42 Test Road Ahmedabad");
  });
});
