import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { planMultimodalJourneys, planMultimodalJourneysDetailed, type PartnerRouteFeed } from "@/lib/routing/engine";
import { INDIAN_HUBS, findNearestHubByCoords, resolveHub } from "@/lib/providers/hubs";
import { fetchDestinationWeather } from "@/lib/weather";
import { signJourneyQuote } from "@/lib/booking/quote-signature";
import type { TransportMode } from "@/lib/providers/types";

const searchSchema = z.object({
  origin: z.string().min(2).max(160),
  destination: z.string().min(2).max(160),
  tripType: z.enum(["one_way", "round_trip", "multi_city"]).default("one_way"),
  travelDate: z.string().min(8),
  departureTime: z.string().default("07:00"),
  returnDate: z.string().optional(),
  returnTime: z.string().optional(),
  extraStops: z
    .array(
      z.object({
        origin: z.string().min(2),
        destination: z.string().min(2),
        travelDate: z.string().min(8),
        departureTime: z.string().default("09:00"),
      })
    )
    .optional(),
  requiredArrivalTime: z.string().optional(),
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
    const body = await req.json();
    const parsed = searchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid search criteria" },
        { status: 400 }
      );
    }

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

    const d = parsed.data;
    const baseReq = {
      ...d,
      preferredModes: d.preferredModes as TransportMode[] | undefined,
      avoidModes: d.avoidModes as TransportMode[] | undefined,
    };

    const detailed = planMultimodalJourneysDetailed(baseReq, partnerFeed);
    const journeys = detailed.journeys.map((j) => ({ ...j, quoteToken: signJourneyQuote(j.segments) }));

    // Round-trip return journeys
    const returnJourneys =
      d.tripType === "round_trip"
        ? planMultimodalJourneys(
            {
              ...baseReq,
              origin: d.destination,
              destination: d.origin,
              travelDate:
                d.returnDate ||
                new Date(new Date(d.travelDate).getTime() + 86400000 * 2)
                  .toISOString()
                  .slice(0, 10),
              departureTime: d.returnTime || "17:00",
            },
            partnerFeed
          ).slice(0, 4).map((j) => ({ ...j, quoteToken: signJourneyQuote(j.segments) }))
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
                origin: stop.origin,
                destination: stop.destination,
                travelDate: stop.travelDate,
                departureTime: stop.departureTime,
              },
              partnerFeed
            ).slice(0, 3).map((j) => ({ ...j, quoteToken: signJourneyQuote(j.segments) })),
          }))
        : [];

    // Destination Weather Advisory
    const { hub: destHub } = resolveHub(d.destination);
    const weather = await fetchDestinationWeather(destHub.city, destHub.lat, destHub.lng);

    return NextResponse.json({
      journeys,
      filtersRelaxed: detailed.filtersRelaxed,
      relaxedNotice: detailed.relaxedNotice,
      returnJourneys,
      multiCityLegs,
      weather,
      disclaimer:
        "Partner routes reflect database fares; non-partner schedules and fares are clearly labeled demonstration estimates until commercial provider APIs are connected.",
    });
  } catch (err) {
    console.error("Journey search error:", err);
    return NextResponse.json({ error: "Journey search failed" }, { status: 500 });
  }
}
