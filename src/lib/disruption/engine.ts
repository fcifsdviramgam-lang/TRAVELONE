import { TRANSPORT_MODES, type TransportMode } from "@/lib/providers/types";
import { planMultimodalJourneys } from "@/lib/routing/engine";

export interface TrackedSegment {
  id: string;
  segmentOrder: number;
  mode: string;
  providerName: string;
  fromName: string;
  toName: string;
  scheduledDepartAt: string;
  scheduledArriveAt: string;
  delayMinutes: number;
  fareInr: number;
  cancellationPolicy?: string | null;
}

export interface ConnectionRiskAssessment {
  riskLevel: "safe" | "tight" | "missed_connection";
  affectedSegmentOrder: number | null;
  revisedArrivalAt: string;
  nextDepartureAt: string | null;
  availableBufferMin: number | null;
  requiredBufferMin: number | null;
  explanation: string;
  alternativeOptions: {
    id: string;
    category: string;
    modesUsed: string[];
    departureAt: string;
    arrivalAt: string;
    totalDurationMin: number;
    additionalCostInr: number;
    explanation: string;
  }[];
}

export function evaluateConnectionDisruption(params: {
  segments: TrackedSegment[];
  delayedSegmentOrder: number;
  delayMinutes: number;
  finalDestination: string;
}): ConnectionRiskAssessment {
  const sorted = [...params.segments].sort((a, b) => a.segmentOrder - b.segmentOrder);
  const delayed = sorted.find((s) => s.segmentOrder === params.delayedSegmentOrder) || sorted[0];
  const next = sorted.find((s) => s.segmentOrder === delayed.segmentOrder + 1) || null;

  const revisedArrivalMs =
    new Date(delayed.scheduledArriveAt).getTime() + params.delayMinutes * 60_000;
  const revisedArrivalAt = new Date(revisedArrivalMs).toISOString();

  if (!next) {
    return {
      riskLevel: "safe",
      affectedSegmentOrder: null,
      revisedArrivalAt,
      nextDepartureAt: null,
      availableBufferMin: null,
      requiredBufferMin: null,
      explanation: `This is the final segment. Revised arrival is shifted by +${params.delayMinutes} minutes with no downstream connection at risk.`,
      alternativeOptions: [],
    };
  }

  const nextDepartMs = new Date(next.scheduledDepartAt).getTime();
  const availableBufferMin = Math.round((nextDepartMs - revisedArrivalMs) / 60_000);
  const nextMeta = TRANSPORT_MODES[next.mode as TransportMode] || TRANSPORT_MODES.cab;
  const requiredBufferMin = Math.max(10, nextMeta.minTransferBufferMin);

  if (availableBufferMin >= requiredBufferMin) {
    return {
      riskLevel: "safe",
      affectedSegmentOrder: null,
      revisedArrivalAt,
      nextDepartureAt: next.scheduledDepartAt,
      availableBufferMin,
      requiredBufferMin,
      explanation: `Connection remains SAFE: ${availableBufferMin} min transfer window exceeds the required ${requiredBufferMin} min buffer for ${nextMeta.shortLabel}.`,
      alternativeOptions: [],
    };
  }

  const riskLevel = availableBufferMin >= Math.floor(requiredBufferMin * 0.5) ? "tight" : "missed_connection";

  // Deterministic recalculation of replacement journeys starting AFTER revised arrival + buffer
  const replanStart = new Date(revisedArrivalMs + 15 * 60_000);
  const istDate = new Date(replanStart.getTime() + 330 * 60_000);
  const dateStr = istDate.toISOString().slice(0, 10);
  const timeStr = istDate.toISOString().slice(11, 16);

  const replanned = planMultimodalJourneys({
    origin: delayed.toName,
    destination: params.finalDestination,
    tripType: "one_way",
    travelDate: dateStr,
    departureTime: timeStr,
    adults: 1,
    children: 0,
    seniors: 0,
    luggage: "medium",
  }).slice(0, 3);

  return {
    riskLevel,
    affectedSegmentOrder: next.segmentOrder,
    revisedArrivalAt,
    nextDepartureAt: next.scheduledDepartAt,
    availableBufferMin,
    requiredBufferMin,
    explanation:
      riskLevel === "missed_connection"
        ? `MISSED CONNECTION RISK: A +${params.delayMinutes} min delay leaves only ${availableBufferMin} min before Segment #${next.segmentOrder} (${next.providerName}), below the ${requiredBufferMin} min safe buffer. Review replacement options below before approving any rebooking.`
        : `TIGHT CONNECTION WARNING: Only ${availableBufferMin} min remain (recommended ${requiredBufferMin} min). Consider backup options below.`,
    alternativeOptions: replanned.map((j) => ({
      id: j.id,
      category: j.category,
      modesUsed: j.modesUsed,
      departureAt: j.departureAt,
      arrivalAt: j.arrivalAt,
      totalDurationMin: j.totalDurationMin,
      additionalCostInr: j.totalFareInr,
      explanation: j.explanation,
    })),
  };
}
