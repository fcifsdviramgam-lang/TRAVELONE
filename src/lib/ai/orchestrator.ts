import { analyzeNaturalLanguageTripRequest } from "@/lib/ai/requirement-analyzer";
import { planMultimodalJourneysDetailed, type PartnerRouteFeed } from "@/lib/routing/engine";
import { runDijkstraTransitPath } from "@/lib/routing/graph-router";
import { resolveHub } from "@/lib/providers/hubs";
import {
  getMergedProviderCatalog,
  resolveAvailabilityIndicator,
  resolveSegmentBookingMode,
  type AvailabilityIndicator,
  type BookingMode,
} from "@/lib/providers/registry";
import { SandboxTransportAdapter } from "@/lib/providers/adapter";
import { evaluateConnectionDisruption } from "@/lib/disruption/engine";
import type { CompleteJourneyOption, TransportMode } from "@/lib/providers/types";

export interface SearchStageProgress {
  stage: string;
  label: string;
  status: "completed" | "partial" | "skipped" | "failed";
  detail: string;
  timestamp: string;
}

export interface PricedItineraryBreakdown {
  confirmedFareInr: number;
  estimatedFareInr: number;
  taxesInr: number;
  convenienceFeeInr: number;
  transferExpensesInr: number;
  totalJourneyCostInr: number;
  hasUnverifiedEstimates: boolean;
}

export interface EnrichedItinerary extends CompleteJourneyOption {
  priceBreakdown: PricedItineraryBreakdown;
  overallBookingMode: BookingMode;
  availabilityIndicator: AvailabilityIndicator;
  availabilityLabel: string;
  lastCheckedAt: string;
  unprotectedTransferWarning: string | null;
  fullyRefundable: boolean;
  segmentModes: {
    segmentOrder: number;
    bookingMode: BookingMode;
    officialBookingUrl: string;
    guidance: string;
    availabilityIndicator: AvailabilityIndicator;
    availabilityLabel: string;
  }[];
}

export interface SevenCategoryRecommendations {
  cheapest: EnrichedItinerary | null;
  fastest: EnrichedItinerary | null;
  mostComfortable: EnrichedItinerary | null;
  bestValue: EnrichedItinerary | null;
  minimumTransfers: EnrichedItinerary | null;
  familyFriendly: EnrichedItinerary | null;
  lowestWalking: EnrichedItinerary | null;
}

export interface ItineraryComparisonResult {
  comparedCount: number;
  recommendedId: string | null;
  explanation: string;
  rows: {
    id: string;
    label: string;
    totalCostInr: number;
    confirmedFareInr: number;
    estimatedFareInr: number;
    totalDurationMin: number;
    comfortScore: number;
    transfers: number;
    waitingTimeMin: number;
    walkingKm: number;
    cancellationFlexibility: string;
    availabilityLabel: string;
    connectionRisk: string;
    bookingMode: BookingMode;
  }[];
}

export function runPriceComparisonAgent(
  option: CompleteJourneyOption,
  convenienceFeeInr = 99,
  gstPct = 5
): PricedItineraryBreakdown {
  let confirmedFareInr = 0;
  let estimatedFareInr = 0;
  let transferExpensesInr = 0;

  for (const seg of option.segments) {
    const isConfirmedSource = seg.dataSource === "partner_db";
    if (isConfirmedSource) {
      confirmedFareInr += seg.fareInr;
    } else {
      estimatedFareInr += seg.fareInr;
    }
    if (seg.role === "first_mile" || seg.role === "last_mile" || seg.role === "transfer") {
      transferExpensesInr += seg.fareInr;
    }
  }

  const subtotal = confirmedFareInr + estimatedFareInr;
  const taxesInr = Math.round((subtotal * gstPct) / 100);
  const totalJourneyCostInr = Math.round(subtotal + taxesInr + convenienceFeeInr);

  return {
    confirmedFareInr: Math.round(confirmedFareInr),
    estimatedFareInr: Math.round(estimatedFareInr),
    taxesInr,
    convenienceFeeInr,
    transferExpensesInr: Math.round(transferExpensesInr),
    totalJourneyCostInr,
    hasUnverifiedEstimates: estimatedFareInr > 0,
  };
}

export function enrichItinerary(option: CompleteJourneyOption): EnrichedItinerary {
  const checkedAt = new Date().toISOString();
  const priceBreakdown = runPriceComparisonAgent(option);
  const fullyRefundable = option.segments.every((s) => s.refundable || s.mode === "walk");

  const segmentModes = option.segments.map((seg) => {
    const modeInfo = resolveSegmentBookingMode(seg);
    const avail = resolveAvailabilityIndicator({
      dataSource: seg.dataSource,
      seatsAvailable: seg.availability === "limited" ? 3 : 12,
      isLiveApi: seg.dataSource === "partner_db",
    });
    return {
      segmentOrder: seg.segmentOrder,
      bookingMode: modeInfo.bookingMode,
      officialBookingUrl: seg.externalBookingUrl || modeInfo.officialBookingUrl,
      guidance: modeInfo.guidance,
      availabilityIndicator: avail.indicator,
      availabilityLabel: avail.label,
    };
  });

  const nonWalkModes = segmentModes.filter((_, idx) => option.segments[idx]?.mode !== "walk");
  let overallBookingMode: BookingMode = "info_only";
  if (nonWalkModes.length > 0 && nonWalkModes.every((s) => s.bookingMode === "automatic")) {
    overallBookingMode = "automatic";
  } else if (nonWalkModes.some((s) => s.bookingMode === "automatic" || s.bookingMode === "assisted")) {
    overallBookingMode = "assisted";
  }

  const hasSoldOut = segmentModes.some((s) => s.availabilityIndicator === "sold_out");
  const allLive = nonWalkModes.length > 0 && nonWalkModes.every((s) => s.availabilityIndicator === "live_verified");
  const hasLimited = segmentModes.some((s) => s.availabilityIndicator === "limited_availability");

  const availabilityIndicator: AvailabilityIndicator = hasSoldOut
    ? "sold_out"
    : allLive
    ? "live_verified"
    : hasLimited
    ? "limited_availability"
    : priceBreakdown.hasUnverifiedEstimates
    ? "estimated_fare"
    : "provider_verification_required";

  const availabilityLabel =
    availabilityIndicator === "sold_out"
      ? "Sold out"
      : availabilityIndicator === "live_verified"
      ? "Live verified"
      : availabilityIndicator === "limited_availability"
      ? "Limited availability"
      : availabilityIndicator === "estimated_fare"
      ? "Estimated fare (verify with provider)"
      : "Provider verification required";

  const unprotectedTransferWarning =
    option.connectionType === "self_transfer" && option.transfersCount > 0
      ? `Includes ${option.transfersCount} independently booked self-transfer(s). Missed connections are not automatically protected by separate operators.`
      : null;

  return {
    ...option,
    priceBreakdown,
    overallBookingMode,
    availabilityIndicator,
    availabilityLabel,
    lastCheckedAt: checkedAt,
    unprotectedTransferWarning,
    fullyRefundable,
    segmentModes,
  };
}

export function runRecommendationAgent(itineraries: EnrichedItinerary[]): SevenCategoryRecommendations {
  if (itineraries.length === 0) {
    return {
      cheapest: null,
      fastest: null,
      mostComfortable: null,
      bestValue: null,
      minimumTransfers: null,
      familyFriendly: null,
      lowestWalking: null,
    };
  }

  const comfortRank = (it: EnrichedItinerary) =>
    it.reliabilityScore + (it.segments.every((s) => s.isAc || s.mode === "walk") ? 15 : 0) - it.transfersCount * 8;
  const valueRank = (it: EnrichedItinerary) => it.compositeScore ?? it.reliabilityScore;

  const byCheapest = [...itineraries].sort(
    (a, b) => a.priceBreakdown.totalJourneyCostInr - b.priceBreakdown.totalJourneyCostInr
  );
  const byFastest = [...itineraries].sort((a, b) => a.totalDurationMin - b.totalDurationMin);
  const byComfort = [...itineraries].sort((a, b) => comfortRank(b) - comfortRank(a));
  const byValue = [...itineraries].sort((a, b) => valueRank(b) - valueRank(a));
  const byTransfers = [...itineraries].sort(
    (a, b) => a.transfersCount - b.transfersCount || a.totalDurationMin - b.totalDurationMin
  );
  const byFamily = [...itineraries].sort(
    (a, b) =>
      (comfortRank(b) - b.transfersCount * 10 - b.walkingDistanceKm * 8) -
      (comfortRank(a) - a.transfersCount * 10 - a.walkingDistanceKm * 8)
  );
  const byWalking = [...itineraries].sort(
    (a, b) => a.walkingDistanceKm - b.walkingDistanceKm || a.transfersCount - b.transfersCount
  );

  return {
    cheapest: byCheapest[0] || null,
    fastest: byFastest[0] || null,
    mostComfortable: byComfort[0] || null,
    bestValue: byValue[0] || null,
    minimumTransfers: byTransfers[0] || null,
    familyFriendly: byFamily[0] || null,
    lowestWalking: byWalking[0] || null,
  };
}

export function compareItineraries(itineraries: EnrichedItinerary[]): ItineraryComparisonResult {
  if (itineraries.length === 0) {
    return {
      comparedCount: 0,
      recommendedId: null,
      explanation: "No itineraries provided for comparison.",
      rows: [],
    };
  }

  const rows = itineraries.map((it) => {
    const waitingTimeMin = it.totalWaitingMin || it.segments.reduce((acc, s) => acc + (s.transferBufferMin || 0), 0);
    const connectionRisk =
      it.transfersCount === 0
        ? "Low (direct)"
        : it.connectionType === "protected"
        ? "Low (protected)"
        : waitingTimeMin >= 45
        ? "Moderate (self-transfer with buffer)"
        : "Elevated (tight self-transfer)";

    return {
      id: it.id,
      label: `${it.category} (${it.modesUsed.join(" + ")})`,
      totalCostInr: it.priceBreakdown.totalJourneyCostInr,
      confirmedFareInr: it.priceBreakdown.confirmedFareInr,
      estimatedFareInr: it.priceBreakdown.estimatedFareInr,
      totalDurationMin: it.totalDurationMin,
      comfortScore: it.reliabilityScore,
      transfers: it.transfersCount,
      waitingTimeMin,
      walkingKm: Number(it.walkingDistanceKm.toFixed(2)),
      cancellationFlexibility: it.fullyRefundable ? "Refundable" : it.cancellationSummary || "Operator Rules",
      availabilityLabel: it.availabilityLabel,
      connectionRisk,
      bookingMode: it.overallBookingMode,
    };
  });

  const sorted = [...itineraries].sort((a, b) => {
    const aAvail = a.availabilityIndicator === "sold_out" ? -1000 : a.availabilityIndicator === "live_verified" ? 20 : 0;
    const bAvail = b.availabilityIndicator === "sold_out" ? -1000 : b.availabilityIndicator === "live_verified" ? 20 : 0;
    return (b.compositeScore ?? b.reliabilityScore) + bAvail - ((a.compositeScore ?? a.reliabilityScore) + aAvail);
  });

  const winner = sorted[0];
  const runnerUp = sorted[1];
  const parts: string[] = [];
  if (runnerUp) {
    if (winner.transfersCount < runnerUp.transfersCount) {
      parts.push(`fewer transfers (${winner.transfersCount} vs ${runnerUp.transfersCount})`);
    }
    if (winner.priceBreakdown.totalJourneyCostInr < runnerUp.priceBreakdown.totalJourneyCostInr) {
      const saved = runnerUp.priceBreakdown.totalJourneyCostInr - winner.priceBreakdown.totalJourneyCostInr;
      parts.push(`₹${saved.toLocaleString("en-IN")} lower total door-to-door cost`);
    }
    if (winner.totalDurationMin < runnerUp.totalDurationMin) {
      parts.push(`${runnerUp.totalDurationMin - winner.totalDurationMin} min shorter total duration`);
    }
  }
  parts.push(`status "${winner.availabilityLabel}" at last check`);

  return {
    comparedCount: rows.length,
    recommendedId: winner.id,
    explanation: `Recommended "${winner.category}" because it offers ${parts.join(", ")}.`,
    rows,
  };
}

export async function runMultimodalSearchPipeline(params: {
  rawPrompt?: string;
  pickupAddress: string;
  destinationAddress: string;
  departureDate: string;
  departureTime?: string;
  adults?: number;
  children?: number;
  seniors?: number;
  maxBudgetInr?: number;
  preferredModes?: TransportMode[];
  avoidModes?: TransportMode[];
  luggage?: "light" | "medium" | "heavy";
  accessibleOnly?: boolean;
  maxWalkKm?: number;
  maxTransfers?: number;
  requiredArrivalTime?: string;
  partnerFeed?: PartnerRouteFeed[];
}) {
  const stages: SearchStageProgress[] = [];
  const pushStage = (
    stage: string,
    label: string,
    status: SearchStageProgress["status"],
    detail: string
  ) => {
    stages.push({ stage, label, status, detail, timestamp: new Date().toISOString() });
  };

  const nlAnalysis = params.rawPrompt ? analyzeNaturalLanguageTripRequest(params.rawPrompt) : null;
  pushStage(
    "requirement_analysis",
    "Understanding your travel requirements",
    "completed",
    `Parsed door-to-door route from ${params.pickupAddress} to ${params.destinationAddress} on ${params.departureDate}.`
  );

  const providers = await getMergedProviderCatalog();
  const liveCount = providers.filter((p) => p.runtimeStatus === "live").length;
  const unconfiguredCount = providers.filter((p) => p.runtimeStatus === "unconfigured").length;
  const { hub: origHub } = resolveHub(params.pickupAddress);
  const { hub: destHub } = resolveHub(params.destinationAddress);

  pushStage(
    "hub_resolution",
    "Identifying nearby railway stations, bus hubs, and airports",
    "completed",
    `Origin hub: ${origHub.city} | Destination hub: ${destHub.city}.`
  );
  pushStage(
    "provider_enquiry",
    "Checking connected transportation providers",
    liveCount > 0 ? "completed" : "partial",
    `${liveCount} live provider(s) active; ${unconfiguredCount} provider(s) require commercial credentials and are flagged transparently.`
  );

  const planned = planMultimodalJourneysDetailed(
    {
      origin: params.pickupAddress,
      destination: params.destinationAddress,
      tripType: "one_way",
      travelDate: params.departureDate,
      departureTime: params.departureTime || "07:00",
      adults: params.adults ?? 1,
      children: params.children ?? 0,
      seniors: params.seniors ?? 0,
      budgetInr: params.maxBudgetInr,
      luggage: params.luggage || "medium",
      preferredModes: params.preferredModes,
      avoidModes: params.avoidModes,
      accessibleOnly: params.accessibleOnly,
      maxWalkKm: params.maxWalkKm,
      maxTransfers: params.maxTransfers,
      requiredArrivalTime: params.requiredArrivalTime,
    },
    params.partnerFeed || []
  );

  const graphFastest = runDijkstraTransitPath({
    originKey: origHub.key,
    destKey: destHub.key,
    objective: "fastest",
    departureTimeHHMM: params.departureTime || "07:00",
    avoidModes: params.avoidModes || [],
  });

  pushStage(
    "route_planning",
    "Calculating connecting door-to-door journeys",
    "completed",
    `Built ${planned.journeys.length} multimodal itinerary option(s) with transfer buffers.`
  );

  const enriched = planned.journeys.map((j) => enrichItinerary(j));
  const recommendations = runRecommendationAgent(enriched);
  const comparison = compareItineraries(enriched.slice(0, 4));

  pushStage(
    "price_and_ranking",
    "Comparing fares and preparing recommended travel options",
    "completed",
    `Ranked across 7 categories (Cheapest, Fastest, Most Comfortable, Best Value, Minimum Transfers, Family-Friendly, Lowest Walking).`
  );

  return {
    nlAnalysis,
    stages,
    itineraries: enriched,
    recommendations,
    comparison,
    graphFastest,
    providerSummary: {
      liveCount,
      unconfiguredCount,
      providers: providers.map((p) => ({
        providerKey: p.providerKey,
        displayName: p.displayName,
        category: p.category,
        runtimeStatus: p.runtimeStatus,
        effectiveBookingMode: p.effectiveBookingMode,
      })),
    },
  };
}

export async function runAvailabilityVerificationAgent(
  option: CompleteJourneyOption,
  paxCount: number,
  sim?: { unavailableOrder?: number; fareDeltaInr?: number }
) {
  const results = await Promise.all(
    option.segments.map((seg) => SandboxTransportAdapter.verifySegment(seg, paxCount, sim))
  );
  const allAvailable = results.every((r) => r.available);
  const previousTotalInr = results.reduce((s, r) => s + r.previousFareInr, 0);
  const verifiedTotalInr = results.reduce((s, r) => s + r.verifiedFareInr, 0);
  const fareDeltaInr = verifiedTotalInr - previousTotalInr;

  return {
    allAvailable,
    fareChanged: fareDeltaInr !== 0,
    fareIncreased: fareDeltaInr > 0,
    requiresFreshApproval: !allAvailable || fareDeltaInr > 0,
    previousTotalInr,
    verifiedTotalInr,
    fareDeltaInr,
    verifiedAt: new Date().toISOString(),
    segments: results,
  };
}

export function runJourneyMonitoringAgent(params: {
  bookingCode: string;
  finalDestination: string;
  delayedSegmentOrder: number;
  delayMinutes: number;
  segments: {
    segmentOrder: number;
    mode: TransportMode;
    providerName: string;
    fromName: string;
    toName: string;
    scheduledDepartAt: Date;
    scheduledArriveAt: Date;
    status: string;
  }[];
}) {
  const evaluation = evaluateConnectionDisruption({
    segments: params.segments.map((s) => ({
      id: `seg-${s.segmentOrder}`,
      fareInr: 0,
      segmentOrder: s.segmentOrder,
      mode: s.mode,
      providerName: s.providerName,
      fromName: s.fromName,
      toName: s.toName,
      scheduledDepartAt: s.scheduledDepartAt.toISOString(),
      scheduledArriveAt: s.scheduledArriveAt.toISOString(),
      delayMinutes: s.segmentOrder === params.delayedSegmentOrder ? params.delayMinutes : 0,
    })),
    delayedSegmentOrder: params.delayedSegmentOrder,
    delayMinutes: params.delayMinutes,
    finalDestination: params.finalDestination,
  });

  return {
    bookingCode: params.bookingCode,
    ...evaluation,
    autoPurchasedReplacement: false,
    userApprovalRequiredForRebooking: true,
  };
}
