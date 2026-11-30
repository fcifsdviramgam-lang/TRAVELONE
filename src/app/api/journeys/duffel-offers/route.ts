import { NextResponse } from "next/server";
import { z } from "zod";
import { parseJsonBody } from "@/lib/http";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { resolveHub, findNearestAirportHub } from "@/lib/providers/hubs";
import { createDuffelLiveClient, isDuffelLiveToken } from "@/lib/providers/duffel-live";

export const dynamic = "force-dynamic";

const schema = z.object({
  origin: z.string().min(2).max(240),
  destination: z.string().min(2).max(240),
  travelDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  adults: z.number().int().min(0).max(20),
  seniors: z.number().int().min(0).max(15).default(0),
  children: z.number().int().min(0).max(15).default(0),
  budgetInr: z.number().min(0).optional(),
  requiredArrivalTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
  accessibleOnly: z.boolean().optional(),
  luggage: z.enum(["light", "medium", "heavy"]).default("medium"),
  maxTransfers: z.number().int().min(0).max(6).optional(),
  tripType: z.enum(["one_way", "round_trip", "multi_city"]).default("one_way"),
});

export async function POST(req: Request) {
  const rate = await checkRateLimit(`duffel-live-search:${getClientIp(req)}`, 10, 60_000);
  if (!rate.allowed) return NextResponse.json({ status: "rate_limited", offers: [] }, { status: 429 });
  const parsed = await parseJsonBody(req, schema);
  if (parsed.error) return parsed.error;
  const input = parsed.data;
  if (input.children > 0) {
    return NextResponse.json({ status: "not_supported", reason: "children", offers: [] });
  }
  if (input.adults < 1 || input.adults > 9) {
    return NextResponse.json({ status: "not_supported", reason: "passenger_count", offers: [] });
  }
  if (input.tripType !== "one_way") {
    return NextResponse.json({ status: "not_supported", reason: "trip_type", offers: [] });
  }
  if (input.budgetInr !== undefined) {
    return NextResponse.json({ status: "not_supported", reason: "budget", offers: [] });
  }
  if (input.accessibleOnly) {
    return NextResponse.json({ status: "not_supported", reason: "accessibility", offers: [] });
  }

  const origin = findNearestAirportHub(resolveHub(input.origin).hub);
  const destination = findNearestAirportHub(resolveHub(input.destination).hub);
  if (!origin.airportCode || !destination.airportCode || origin.airportCode === destination.airportCode) {
    return NextResponse.json({ status: "not_supported", reason: "airport", offers: [] });
  }

  const token = process.env.DUFFEL_API_KEY?.trim();
  if (!token) return NextResponse.json({ status: "unconfigured", offers: [] });
  if (token.startsWith("duffel_test_")) return NextResponse.json({ status: "test_mode_only", offers: [] });
  if (!isDuffelLiveToken(token)) {
    return NextResponse.json({ status: "misconfigured", offers: [] });
  }

  try {
    const api = createDuffelLiveClient(token);
    let offers = await api.search(origin.airportCode, destination.airportCode, input.travelDate, input.adults, Math.min(input.maxTransfers ?? 1, 5));
    if (input.requiredArrivalTime) {
      const deadline = `${input.travelDate}T${input.requiredArrivalTime}`;
      offers = offers.filter((offer) => {
        const lastArrival = offer.legs.at(-1)?.arrival || "";
        const match = lastArrival.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
        return Boolean(match && `${match[1]}T${match[2]}` <= deadline);
      });
    }
    return NextResponse.json({
      status: "checked",
      checkedAt: new Date().toISOString(),
      market: { origin: origin.airportCode, destination: destination.airportCode, date: input.travelDate },
      offers,
      passengers: input.adults,
      seniorsPricedAsAdults: input.seniors > 0,
      luggageStatus: input.luggage === "heavy" ? "not_verified_for_heavy_luggage" : "provider_rules_not_returned",
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return NextResponse.json({ status: "unavailable", offers: [] }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  }
}
