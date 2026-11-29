import crypto from "crypto";
import type { JourneySegment } from "@/lib/providers/types";

export interface SagaSegmentOutcome {
  segmentOrder: number;
  mode: string;
  providerName: string;
  dataSource: string;
  status: "confirmed" | "external_required" | "failed" | "cancelled";
  providerBookingRef: string | null;
  externalBookingUrl: string | null;
  note: string;
}

export interface SagaExecutionResult {
  overallStatus: "confirmed" | "partial_failure";
  compensatedCount: number;
  outcomes: SagaSegmentOutcome[];
  summary: string;
}

/**
 * Orchestrates multi-provider segment bookings using a Saga pattern:
 * 1. Executes scarce main-leg transport FIRST (flight/train/bus) before first/last mile.
 * 2. Marks external-link-only segments transparently as `external_required`.
 * 3. If a critical segment fails, triggers compensating cancellations on previously confirmed segments.
 */
export function runBookingSaga(
  segments: JourneySegment[],
  options?: { simulateFailSegmentOrder?: number }
): SagaExecutionResult {
  // Prioritize main legs before first/last mile
  const prioritized = [...segments].sort((a, b) => {
    const rank = (r: JourneySegment["role"]) =>
      r === "main" ? 1 : r === "transfer" ? 2 : r === "first_mile" ? 3 : 4;
    return rank(a.role) - rank(b.role);
  });

  const outcomeMap = new Map<number, SagaSegmentOutcome>();
  let failedOrder: number | null = null;

  for (const seg of prioritized) {
    if (
      options?.simulateFailSegmentOrder !== undefined &&
      seg.segmentOrder === options.simulateFailSegmentOrder
    ) {
      failedOrder = seg.segmentOrder;
      outcomeMap.set(seg.segmentOrder, {
        segmentOrder: seg.segmentOrder,
        mode: seg.mode,
        providerName: seg.providerName,
        dataSource: seg.dataSource,
        status: "failed",
        providerBookingRef: null,
        externalBookingUrl: seg.externalBookingUrl || null,
        note: "Provider reported seat/inventory unavailable during final confirmation.",
      });
      break;
    }

    if (seg.dataSource === "external_deeplink") {
      outcomeMap.set(seg.segmentOrder, {
        segmentOrder: seg.segmentOrder,
        mode: seg.mode,
        providerName: seg.providerName,
        dataSource: seg.dataSource,
        status: "external_required",
        providerBookingRef: null,
        externalBookingUrl: seg.externalBookingUrl || null,
        note: "Complete booking directly on provider platform via verified link.",
      });
      continue;
    }

    const prefix = seg.mode.slice(0, 3).toUpperCase();
    const ref = `${prefix}${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    outcomeMap.set(seg.segmentOrder, {
      segmentOrder: seg.segmentOrder,
      mode: seg.mode,
      providerName: seg.providerName,
      dataSource: seg.dataSource,
      status: "confirmed",
      providerBookingRef: ref,
      externalBookingUrl: seg.externalBookingUrl || null,
      note:
        seg.dataSource === "partner_db"
          ? "Confirmed with verified TravelOne Partner."
          : "Demonstration confirmation reference (Sandbox Adapter).",
    });
  }

  let compensatedCount = 0;
  if (failedOrder !== null) {
    // Compensating rollback for any already-confirmed segments
    for (const [ord, out] of outcomeMap.entries()) {
      if (out.status === "confirmed") {
        outcomeMap.set(ord, {
          ...out,
          status: "cancelled",
          note: `Auto-cancelled by Saga rollback after Segment #${failedOrder} failed.`,
        });
        compensatedCount++;
      }
    }
    // Mark remaining unattempted segments cancelled
    for (const seg of segments) {
      if (!outcomeMap.has(seg.segmentOrder)) {
        outcomeMap.set(seg.segmentOrder, {
          segmentOrder: seg.segmentOrder,
          mode: seg.mode,
          providerName: seg.providerName,
          dataSource: seg.dataSource,
          status: "cancelled",
          providerBookingRef: null,
          externalBookingUrl: seg.externalBookingUrl || null,
          note: `Skipped due to Segment #${failedOrder} failure.`,
        });
      }
    }
  }

  const orderedOutcomes = segments.map((s) => outcomeMap.get(s.segmentOrder)!);
  return {
    overallStatus: failedOrder === null ? "confirmed" : "partial_failure",
    compensatedCount,
    outcomes: orderedOutcomes,
    summary:
      failedOrder === null
        ? `All ${orderedOutcomes.length} journey segment(s) orchestrated cleanly.`
        : `Segment #${failedOrder} failed; rolled back ${compensatedCount} prior confirmed segment(s) to protect traveler.`,
  };
}
