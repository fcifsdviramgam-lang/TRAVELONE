import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { planMultimodalJourneys, planMultimodalJourneysDetailed, type PartnerRouteFeed } from "@/lib/routing/engine";
import { INDIAN_HUBS, airportSelectionIssue, explicitMumbaiAirport, findNearestHubByCoords, resolveHub } from "@/lib/providers/hubs";
import { fetchDestinationWeather } from "@/lib/weather";
import { signJourneyQuote } from "@/lib/booking/quote-signature";
import { doorPointSchema, doorSelectionIssue } from "@/lib/routing/door-location";
import { signRecommendation } from "@/lib/booking/recommendation-token";
import { signAvailability } from "@/lib/booking/availability";
import { indiaTimeMs } from "@/lib/routing/india-time";
import { parseJsonBody } from "@/lib/http";
import type { CompleteJourneyOption, TransportMode } from "@/lib/providers/types";

const dateString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(d => {
  const parsed = new Date(d);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === d;
}, "Choose a valid travel date.");
const timeString = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

const searchSchema = z.object({
  origin: z.string().min(2).max(240),
  destination: z.string().min(2).max(240),
  originPoint: doorPointSchema.optional(),
  destinationPoint: doorPointSchema.optional(),
  requireDoorPoints: z.boolean().optional(),
  requireKnownLocations: z.boolean().optional(),
  strictFilters: z.boolean().optional(),
  tripType: z.enum(["one_way", "round_trip", "multi_city"]).default("one_way"),
  travelDate: dateString,
  departureTime: timeString.default("07:00"),
  returnDate: dateString.optional(),
  returnTime: timeString.optional(),
  extraStops: z
    .array(
      z.object({
        origin: z.string().min(2).max(240),
        destination: z.string().min(2).max(240),
        originPoint: doorPointSchema.optional(),
        destinationPoint: doorPointSchema.optional(),
        travelDate: dateString,
        departureTime: timeString.default("09:00"),
      })
    )
    .optional(),
  requiredArrivalTime: timeString.optional(),
  requiredArrivalDate: dateString.optional(),
  adults: z.coerce.number().int().min(0).max(20).default(1),
  children: z.coerce.number().int().min(0).max(15).default(0),
  seniors: z.coerce.number().int().min(0).max(15).default(0),
  budgetInr: z.coerce.number().min(0).optional(),
  luggage: z.enum(["light", "medium", "heavy"]).default("medium"),
  preferredModes: z.array(z.string()).optional(),
  avoidModes: z.array(z.string()).optional(),
  accessibleOnly: z.boolean().optional(),
  maxTransfers: z.coerce.number().int().min(0).max(6).optional(),
  maxWalkKm: z.coerce.number().min(0).max(10).optional(),
});

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const latParam = searchParams.get("lat");
  const lngParam = searchParams.get("lng");
  if (latParam && lngParam) {
    const lat = Number(latParam);
    const lng = Number(lngParam);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      const nearest = findNearestHubByCoords(lat, lng);
      return NextResponse.json({
        label: `${nearest.city}, ${nearest.state}`,
        hub: nearest,
      });
    }
  }

  const q = (searchParams.get("q") || "").toLowerCase().trim();
  const suggestions = INDIAN_HUBS.filter(
    (h) =>
      !q ||
      h.city.toLowerCase().includes(q) ||
      h.state.toLowerCase().includes(q) ||
      h.aliases.some((a) => a.includes(q)) ||
      (h.airportName && h.airportName.toLowerCase().includes(q))
  ).flatMap((h) => [
    { label: `${h.city}, ${h.state}`, type: "City", lat: h.lat, lng: h.lng },
    ...(h.airportName
      ? [{ label: `${h.city} Airport (${h.airportCode})`, type: "Airport", lat: h.airportLat!, lng: h.airportLng! }]
      : []),
    { label: h.railwayStation, type: "Railway", lat: h.railLat, lng: h.railLng },
  ]);

  return NextResponse.json({ suggestions: suggestions.slice(0, 10) });
}

export async function POST(req: Request) {
  try {
    const parsed = await parseJsonBody(req, searchSchema);
    if (parsed.error) return parsed.error;

    const d = parsed.data;
    const extras = d.tripType === "multi_city" ? d.extraStops?.slice(0, 3) ?? [] : [];
    for (const [index, leg] of [d, ...extras].entries()) {
      const issue = airportSelectionIssue(leg.origin, leg.originPoint) ?? airportSelectionIssue(leg.destination, leg.destinationPoint);
      if (issue) return NextResponse.json({ error: index ? `Leg ${index + 1}: ${issue}` : issue }, { status: 422 });
    }
    if (d.requiredArrivalDate && !d.requiredArrivalTime) {
      return NextResponse.json({ error: "Choose an arrival time for the arrival date." }, { status: 422 });
    }
    if (d.requiredArrivalTime &&
        indiaTimeMs(d.requiredArrivalDate ?? d.travelDate, d.requiredArrivalTime) <= indiaTimeMs(d.travelDate, d.departureTime)) {
      return NextResponse.json({ error: "Choose an arrival deadline after the outbound pickup (IST)." }, { status: 422 });
    }
    if (d.requireDoorPoints) {
      for (const [index, leg] of [d, ...extras].entries()) {
        const issue = doorSelectionIssue(leg.originPoint, leg.destinationPoint);
        if (issue) return NextResponse.json({ error: index ? `Leg ${index + 1}: ${issue}` : issue }, { status: 422 });
      }
      const earliest = Date.parse(`${d.travelDate}T${d.departureTime}:00+05:30`);
      if (earliest <= Date.now()) {
        return NextResponse.json({ error: "Choose a future pickup date and time (IST)." }, { status: 422 });
      }
      if (d.tripType === "round_trip" &&
          (!d.returnDate || Date.parse(`${d.returnDate}T${d.returnTime || "17:00"}:00+05:30`) <= earliest)) {
        return NextResponse.json({ error: "Choose a return pickup after the outbound pickup." }, { status: 422 });
      }
      let previous = earliest;
      for (const stop of extras) {
        const next = Date.parse(`${stop.travelDate}T${stop.departureTime}:00+05:30`);
        if (next <= previous) return NextResponse.json({ error: "Choose pickup times in order for each city leg." }, { status: 422 });
        previous = next;
      }
    }
    if (d.requireKnownLocations && [d, ...extras].some(leg =>
      (!leg.originPoint && !explicitMumbaiAirport(leg.origin) && !INDIAN_HUBS.includes(resolveHub(leg.origin).hub)) ||
      (!leg.destinationPoint && !explicitMumbaiAirport(leg.destination) && !INDIAN_HUBS.includes(resolveHub(leg.destination).hub))
    )) return NextResponse.json({ error: "Choose a matching address or map pin for each place outside our supported cities." }, { status: 422 });

    let partnerFeed: PartnerRouteFeed[] = [];
    try {
      const dbRoutes = await prisma.partnerRoute.findMany({
        where: { isActive: true, partner: { approvalStatus: "approved" } },
        include: { partner: { select: { businessName: true } } },
        take: 100,
      });
      partnerFeed = dbRoutes.map((r) => ({
        id: r.id,
        businessName: r.partner.businessName,
        mode: r.mode,
        originCity: r.originCity,
        destCity: r.destCity,
        departureTime: r.departureTime,
        durationMin: r.durationMin,
        fareInr: Number(r.fareInr),
        seatsAvailable: r.seatsAvailable,
        isAc: r.isAc,
        refundable: r.refundable,
        isSponsored: r.isSponsored,
      }));
    } catch {
      // Safe fallback when partner table is empty
    }

    const passengers = Math.max(1, d.adults + d.children + d.seniors);
    const withQuotes = (j: CompleteJourneyOption) => ({
      ...j, quoteToken: signJourneyQuote(j.segments),
      availabilityToken: signAvailability(passengers, j.segments), availabilityPassengers: passengers,
    });
    const baseReq = {
      ...d,
      preferredModes: d.preferredModes as TransportMode[] | undefined,
      avoidModes: d.avoidModes as TransportMode[] | undefined,
    };

    const detailed = planMultimodalJourneysDetailed(baseReq, partnerFeed);
    const journeys = detailed.journeys.map(withQuotes);

    // Round-trip return journeys
    const returnJourneys =
      d.tripType === "round_trip"
        ? planMultimodalJourneys(
            {
              ...baseReq,
              requiredArrivalTime: undefined,
              requiredArrivalDate: undefined,
              origin: d.destination,
              destination: d.origin,
              originPoint: d.destinationPoint,
              destinationPoint: d.originPoint,
              travelDate:
                d.returnDate ||
                new Date(new Date(d.travelDate).getTime() + 86400000 * 2)
                  .toISOString()
                  .slice(0, 10),
              departureTime: d.returnTime || "17:00",
            },
            partnerFeed
          ).slice(0, 4).map(withQuotes)
        : [];

    // Multi-city extra legs
    const multiCityLegs =
      d.tripType === "multi_city" && d.extraStops?.length
        ? d.extraStops.slice(0, 3).map((stop, idx) => ({
            legIndex: idx + 2,
            origin: stop.origin,
            destination: stop.destination,
            travelDate: stop.travelDate,
            options: planMultimodalJourneys(
              {
                ...baseReq,
                requiredArrivalTime: undefined,
              requiredArrivalDate: undefined,
                origin: stop.origin,
                destination: stop.destination,
                originPoint: stop.originPoint,
                destinationPoint: stop.destinationPoint,
                travelDate: stop.travelDate,
                departureTime: stop.departureTime,
              },
              partnerFeed
            ).slice(0, 3).map(withQuotes),
          }))
        : [];

    // Destination Weather Advisory
    // Weather receives only a city hub, not a private address or exact doorstep coordinates.
    const destHub = d.destinationPoint
      ? findNearestHubByCoords(d.destinationPoint.lat, d.destinationPoint.lng) : resolveHub(d.destination).hub;
    const weather = await fetchDestinationWeather(destHub.city, destHub.lat, destHub.lng);

    return NextResponse.json({
      journeys,
      recommendationToken: signRecommendation(journeys),
      returnRecommendationToken: signRecommendation(returnJourneys),
      filtersRelaxed: detailed.filtersRelaxed,
      relaxedNotice: detailed.relaxedNotice,
      returnJourneys,
      multiCityLegs: multiCityLegs.map(leg => ({ ...leg, recommendationToken: signRecommendation(leg.options) })),
      weather,
      disclaimer:
        "Partner routes reflect database fares; non-partner schedules and fares are clearly labeled demonstration estimates until commercial provider APIs are connected.",
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error("Journey search error:", err);
    return NextResponse.json({ error: "Journey search failed" }, { status: 500 });
  }
}
