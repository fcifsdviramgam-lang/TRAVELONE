import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { generateRecordCode } from "@/lib/format";
import { planMultimodalJourneysDetailed, type PartnerRouteFeed } from "@/lib/routing/engine";
import { categorizeOptionsForAutonomousView } from "@/lib/providers/adapter";
import { signJourneyQuote } from "@/lib/booking/quote-signature";
import { resolveHub } from "@/lib/providers/hubs";
import { runDijkstraTransitPath } from "@/lib/routing/graph-router";
import { fetchDestinationWeather } from "@/lib/weather";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import type { TransportMode } from "@/lib/providers/types";

const searchReqSchema = z.object({
  rawPrompt: z.string().max(2000).optional(),
  pickupAddress: z.string().min(2).max(200),
  destinationAddress: z.string().min(2).max(200),
  tripType: z.enum(["one_way", "round_trip"]).default("one_way"),
  departureDate: z.string().min(8),
  departureTime: z.string().default("07:00"),
  expectedArrivalTime: z.string().optional().nullable(),
  returnDate: z.string().optional().nullable(),
  adults: z.coerce.number().int().min(0).max(20).default(1),
  children: z.coerce.number().int().min(0).max(15).default(0),
  seniors: z.coerce.number().int().min(0).max(15).default(0),
  maxBudgetInr: z.coerce.number().min(0).optional().nullable(),
  preferredModes: z.array(z.string()).default([]),
  avoidModes: z.array(z.string()).default([]),
  preferredClass: z.string().max(50).optional().nullable(),
  luggage: z.enum(["light", "medium", "heavy"]).default("medium"),
  accessibleOnly: z.boolean().default(false),
  maxWalkKm: z.coerce.number().min(0).max(15).optional().nullable(),
  maxTransfers: z.coerce.number().int().min(0).max(6).optional().nullable(),
  foodPreference: z.string().max(60).optional().nullable(),
  refundableOnly: z.boolean().default(false),
  preferredOperators: z.array(z.string()).default([]),
});

export async function POST(req: Request) {
  const rl = await checkRateLimit(`trip-search:${getClientIp(req)}`, 40, 10 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many searches. Please wait ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in to start an autonomous booking search." }, { status: 401 });

  const parsed = await parseJsonBody(req, searchReqSchema);
  if (parsed.error) return parsed.error;
  const d = parsed.data;
  const totalPax = Math.max(1, d.adults + d.children + d.seniors);

  // Concurrent multi-provider fetch: Partner DB routes + Destination Weather
  const { hub: destHub } = resolveHub(d.destinationAddress);
  const [dbRoutes, weather] = await Promise.all([
    prisma.partnerRoute
      .findMany({
        where: {
          isActive: true,
          seatsAvailable: { gte: totalPax },
          partner: { approvalStatus: "approved" },
        },
        include: { partner: { select: { businessName: true } } },
        take: 100,
      })
      .catch(() => []),
    fetchDestinationWeather(destHub.city, destHub.lat, destHub.lng),
  ]);

  const partnerFeed: PartnerRouteFeed[] = dbRoutes.map((r) => ({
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

  const detailed = planMultimodalJourneysDetailed(
    {
      origin: d.pickupAddress,
      destination: d.destinationAddress,
      tripType: d.tripType,
      travelDate: d.departureDate,
      departureTime: d.departureTime,
      adults: d.adults,
      children: d.children,
      seniors: d.seniors,
      budgetInr: d.maxBudgetInr ?? undefined,
      luggage: d.luggage,
      preferredModes: d.preferredModes.length ? (d.preferredModes as TransportMode[]) : undefined,
      avoidModes: d.avoidModes.length ? (d.avoidModes as TransportMode[]) : undefined,
      accessibleOnly: d.accessibleOnly,
      maxWalkKm: d.maxWalkKm ?? undefined,
      maxTransfers: d.maxTransfers ?? undefined,
      requiredArrivalTime: d.expectedArrivalTime ?? undefined,
      weatherExtraBufferMin: weather.extraBufferMin,
    },
    partnerFeed
  );

  // Graph-based Dijkstra shortest-path benchmark for transparent explanation
  const { hub: origHub } = resolveHub(d.pickupAddress);
  const graphFastest = runDijkstraTransitPath({
    originKey: origHub.key,
    destKey: destHub.key,
    objective: "fastest",
    departureTimeHHMM: d.departureTime,
    avoidModes: d.avoidModes as TransportMode[],
  });
  const graphCheapest = runDijkstraTransitPath({
    originKey: origHub.key,
    destKey: destHub.key,
    objective: "cheapest",
    departureTimeHHMM: d.departureTime,
    avoidModes: d.avoidModes as TransportMode[],
  });

  // Round-trip return options when requested
  const returnOptions =
    d.tripType === "round_trip"
      ? categorizeOptionsForAutonomousView(
          planMultimodalJourneysDetailed(
            {
              origin: d.destinationAddress,
              destination: d.pickupAddress,
              tripType: "one_way",
              travelDate:
                d.returnDate ||
                new Date(Date.parse(d.departureDate) + 2 * 86400_000).toISOString().slice(0, 10),
              departureTime: "17:00",
              adults: d.adults,
              children: d.children,
              seniors: d.seniors,
              luggage: d.luggage,
              weatherExtraBufferMin: weather.extraBufferMin,
            },
            partnerFeed
          ).journeys.slice(0, 4)
        ).map((opt) => ({ ...opt, quoteToken: signJourneyQuote(opt.segments, 20) }))
      : [];

  const categorized = categorizeOptionsForAutonomousView(detailed.journeys, {
    refundableOnly: d.refundableOnly,
    preferAc: d.preferredClass?.toUpperCase().includes("AC"),
  }).map((opt) => ({
    ...opt,
    quoteToken: signJourneyQuote(opt.segments, 20),
  }));

  const tripRequest = await prisma.tripRequest.create({
    data: {
      requestCode: generateRecordCode("TRQ"),
      userId: user.id,
      rawPrompt: d.rawPrompt || null,
      pickupAddress: d.pickupAddress,
      destinationAddress: d.destinationAddress,
      tripType: d.tripType,
      departureDate: d.departureDate,
      departureTime: d.departureTime,
      expectedArrivalTime: d.expectedArrivalTime || null,
      returnDate: d.returnDate || null,
      adults: d.adults,
      children: d.children,
      seniors: d.seniors,
      maxBudgetInr: d.maxBudgetInr ?? null,
      preferredModesJson: d.preferredModes as unknown as Prisma.InputJsonValue,
      preferredClass: d.preferredClass || null,
      luggage: d.luggage,
      accessibleOnly: d.accessibleOnly,
      maxWalkKm: d.maxWalkKm ?? null,
      maxTransfers: d.maxTransfers ?? null,
      foodPreference: d.foodPreference || null,
      refundableOnly: d.refundableOnly,
      preferredOperators: d.preferredOperators as unknown as Prisma.InputJsonValue,
      lifecycleState: "OPTIONS_AVAILABLE",
      optionsJson: categorized as unknown as Prisma.InputJsonValue,
      selectedOptionId: categorized[0]?.id || null,
      selectedOptionJson: (categorized[0] ?? Prisma.JsonNull) as unknown as Prisma.InputJsonValue,
    },
  });

  return NextResponse.json(
    {
      tripRequestId: tripRequest.id,
      requestCode: tripRequest.requestCode,
      lifecycleState: tripRequest.lifecycleState,
      options: categorized,
      returnOptions,
      graphInsights: { fastest: graphFastest, cheapest: graphCheapest },
      filtersRelaxed: detailed.filtersRelaxed,
      relaxedNotice: detailed.relaxedNotice,
      weather,
      sandboxDisclosure:
        "Partner routes reflect live database inventory; non-partner flights, trains, buses, and local rides use clearly labeled TravelOne Sandbox Provider Adapters until commercial partner keys are activated.",
    },
    { status: 201 }
  );
}
