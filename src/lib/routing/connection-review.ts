import { TRANSPORT_MODES, type CompleteJourneyOption, type JourneySegment } from "@/lib/providers/types";

type Segment = Pick<JourneySegment, "toName" | "fromName" | "mode" |
  "scheduledArriveAt" | "scheduledDepartAt" | "transferBufferMin">;
export type Connection = { order: number; arrivalPoint: string; departurePoint: string;
  gapMinutes: number; planningBuffer: number; changesLocation: boolean; tight: boolean };

export function connectionsFor(legs: Segment[]): Connection[] {
  return legs.slice(0, -1).flatMap((leg, index) => {
    const next = legs[index + 1];
    const gap = (Date.parse(next.scheduledDepartAt) - Date.parse(leg.scheduledArriveAt)) / 60_000;
    if (!Number.isFinite(gap)) return [];
    const gapMinutes = Math.floor(gap);
    const planningBuffer = Math.max(leg.transferBufferMin, TRANSPORT_MODES[next.mode].minTransferBufferMin);
    const changesLocation = leg.toName.trim().toLowerCase() !== next.fromName.trim().toLowerCase();
    return [{ order: index, arrivalPoint: leg.toName, departurePoint: next.fromName,
      gapMinutes, planningBuffer, changesLocation, tight: gapMinutes - planningBuffer < 10 || changesLocation }];
  });
}

export function backupFor(current: CompleteJourneyOption, group: CompleteJourneyOption[]): CompleteJourneyOption | undefined {
  const consider = (option: CompleteJourneyOption) => connectionsFor(option.segments).filter(c => c.tight).length;
  const currentTight = consider(current);
  return group.filter(other => other.id !== current.id &&
    other.originLabel === current.originLabel && other.destinationLabel === current.destinationLabel &&
    consider(other) < currentTight && other.segments.length > 0)
    .sort((a, b) => consider(a) - consider(b) || a.totalFareInr - b.totalFareInr)[0];
}
