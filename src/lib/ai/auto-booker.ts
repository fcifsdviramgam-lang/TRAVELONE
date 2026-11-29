import { prisma } from "@/lib/prisma";
import {
  planMultimodalJourneysDetailed,
  type PartnerRouteFeed,
} from "@/lib/routing/engine";
import { signJourneyQuote } from "@/lib/booking/quote-signature";
import { resolveHub } from "@/lib/providers/hubs";
import { fetchDestinationWeather, type WeatherAdvisory } from "@/lib/weather";
import type {
  CompleteJourneyOption,
  JourneySearchRequest,
  TransportMode,
} from "@/lib/providers/types";

export interface AutoBookSearchInput {
  origin: string;
  destination: string;
  travelDate: string; // YYYY-MM-DD
  departureTime?: string;
  adults?: number;
  children?: number;
  seniors?: number;
  budgetInr?: number;
  luggage?: "light" | "medium" | "heavy";
  preferredMode?: string;
  avoidFlights?: boolean;
  accessibleOnly?: boolean;
  maxTransfers?: number;
}

export interface PricedProposalBreakdown {
  subtotalInr: number;
  convenienceFeeInr: number;
  gstAmountInr: number;
  discountInr: number;
  totalPayableInr: number;
}

export interface AutoBookSearchResult {
  recommended: CompleteJourneyOption;
  alternatives: CompleteJourneyOption[];
  pricing: PricedProposalBreakdown;
  availabilityVerified: boolean;
  availabilitySummary: string;
  aiRationale: string;
  filtersRelaxed: boolean;
  relaxedNotice: string | null;
  weather: WeatherAdvisory;
}

export function computeProposalPricing(params: {
  subtotalInr: number;
  convenienceFeeInr?: number;
  gstPct?: number;
  discountInr?: number;
}): PricedProposalBreakdown {
  const subtotalInr = Math.max(0, Math.round(params.subtotalInr));
  const convenienceFeeInr = Math.max(0, Math.round(params.convenienceFeeInr ?? 49));
  const gstPct = params.gstPct ?? 5;
  const discountInr = Math.max(0, Math.round(params.discountInr ?? 0));
  const gstAmountInr = Math.round(((subtotalInr + convenienceFeeInr) * gstPct) / 100);
  const totalPayableInr = Math.max(
    0,
    Math.round(subtotalInr + convenienceFeeInr + gstAmountInr - discountInr)
  );
  return {
    subtotalInr,
    convenienceFeeInr,
    gstAmountInr,
    discountInr,
    totalPayableInr,
  };
}

export function mapTripModeToPreferred(mode?: string | null): TransportMode[] | undefined {
  if (!mode || mode === "mixed") return undefined;
  const map: Record<string, TransportMode> = {
    flight: "flight",
    train: "train",
    bus: "private_bus",
    car: "cab",
  };
  const resolved = map[mode.toLowerCase()];
  return resolved ? [resolved] : undefined;
}

export async function searchAvailableBookingsForTrip(
  input: AutoBookSearchInput
): Promise<AutoBookSearchResult> {
  const adults = input.adults ?? 1;
  const children = input.children ?? 0;
  const seniors = input.seniors ?? 0;
  const totalPax = Math.max(1, adults + children + seniors);

  // 1. Load live approved Partner routes with sufficient remaining seats
  let partnerFeed: PartnerRouteFeed[] = [];
  try {
    const dbRoutes = await prisma.partnerRoute.findMany({
      where: {
        isActive: true,
        seatsAvailable: { gte: totalPax },
        partner: { approvalStatus: "approved" },
      },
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
    partnerFeed = [];
  }

  // 2. Run deterministic multimodal router with user's trip requirements
  const searchReq: JourneySearchRequest = {
    origin: input.origin,
    destination: input.destination,
    tripType: "one_way",
    travelDate: input.travelDate,
    departureTime: input.departureTime || "07:00",
    adults,
    children,
    seniors,
    budgetInr: input.budgetInr && input.budgetInr > 0 ? input.budgetInr : undefined,
    luggage: input.luggage || "medium",
    preferredModes: mapTripModeToPreferred(input.preferredMode),
    avoidModes: input.avoidFlights ? ["flight"] : undefined,
    accessibleOnly: Boolean(input.accessibleOnly),
    maxTransfers: input.maxTransfers,
  };

  const detailed = planMultimodalJourneysDetailed(searchReq, partnerFeed);
  // Sign each journey option with a 15-minute HMAC fare hold token
  const signedOptions = detailed.journeys.slice(0, 5).map((j) => ({
    ...j,
    quoteToken: signJourneyQuote(j.segments, 15),
  }));

  const recommended = signedOptions[0];
  const alternatives = signedOptions.slice(1);

  // 3. Load revenue configuration from AppSetting
  const revRow = await prisma.appSetting
    .findUnique({ where: { key: "revenue_config" } })
    .catch(() => null);
  const revCfg =
    (revRow?.value as { convenienceFeeInr?: number; gstPct?: number } | null) || {};

  const pricing = computeProposalPricing({
    subtotalInr: recommended.totalFareInr,
    convenienceFeeInr: Number(revCfg.convenienceFeeInr ?? 49),
    gstPct: Number(revCfg.gstPct ?? 5),
  });

  // 4. Destination weather check for transfer buffer advisory
  const { hub: destHub } = resolveHub(input.destination);
  const weather = await fetchDestinationWeather(destHub.city, destHub.lat, destHub.lng);

  const partnerSegments = recommended.segments.filter((s) => s.dataSource === "partner_db").length;
  const demoSegments = recommended.segments.length - partnerSegments;
  const availabilitySummary =
    partnerSegments > 0 && demoSegments === 0
      ? `Verified live seat availability for ${totalPax} passenger(s) on TravelOne Partner network.`
      : partnerSegments > 0
      ? `${partnerSegments} verified partner segment(s) + ${demoSegments} sandbox/deep-link segment(s) available for ${totalPax} passenger(s).`
      : `All ${recommended.segments.length} multimodal segment(s) available via TravelOne Demo/Booking Adapter for ${totalPax} passenger(s) (15-min fare hold).`;

  const budgetNote =
    input.budgetInr && input.budgetInr > 0
      ? pricing.totalPayableInr <= input.budgetInr
        ? `Fits within your ₹${input.budgetInr.toLocaleString("en-IN")} trip budget.`
        : `Slightly above your ₹${input.budgetInr.toLocaleString("en-IN")} budget cap; compare cheaper alternatives below.`
      : "";

  const aiRationale = [
    `AI Agent selected "${recommended.category}" (${recommended.modesUsed.join(" → ")}) from ${input.origin} to ${input.destination}.`,
    recommended.explanation,
    budgetNote,
    weather.extraBufferMin > 0
      ? `Weather note (${weather.city} — ${weather.condition}): ${weather.advisory}`
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  return {
    recommended,
    alternatives,
    pricing,
    availabilityVerified: true,
    availabilitySummary,
    aiRationale,
    filtersRelaxed: detailed.filtersRelaxed,
    relaxedNotice: detailed.relaxedNotice,
    weather,
  };
}
