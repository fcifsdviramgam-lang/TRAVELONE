import crypto from "crypto";
import type { JourneySegment, CompleteJourneyOption } from "@/lib/providers/types";

export interface ProviderVerificationItem {
  segmentOrder: number;
  mode: string;
  providerName: string;
  dataSource: string;
  available: boolean;
  liveBookingSupported: boolean;
  previousFareInr: number;
  verifiedFareInr: number;
  priceChanged: boolean;
  holdReference: string | null;
  holdExpiresAt: string;
  restrictions: string[];
  message: string;
}

export interface ProviderBookResponse {
  status: "confirmed" | "timeout" | "failed" | "external_required";
  providerBookingRef: string | null;
  ticketQrPayload: string | null;
  message: string;
  nonRefundableInr: number;
}

export interface ProviderStatusResponse {
  exists: boolean;
  status: "confirmed" | "not_found" | "cancelled";
  providerBookingRef: string | null;
}

/**
 * Modular Transportation Provider Adapter interface.
 * Live commercial APIs (Amadeus/TBO Flights, IRCTC B2B, ONDC Mobility, Uber 3P)
 * plug in cleanly behind this exact contract without modifying core orchestration.
 */
export interface TransportProviderAdapter {
  name: string;
  isSandbox: boolean;
  verifySegment(
    segment: JourneySegment,
    paxCount: number,
    sim?: { unavailableOrder?: number; fareDeltaInr?: number }
  ): Promise<ProviderVerificationItem>;
  bookSegment(
    segment: JourneySegment,
    idempotencyKey: string,
    sim?: { failOrder?: number; timeoutOrder?: number; recoveredOnStatusCheck?: boolean }
  ): Promise<ProviderBookResponse>;
  checkBookingStatus(
    segment: JourneySegment,
    idempotencyKey: string,
    sim?: { recoveredOnStatusCheck?: boolean }
  ): Promise<ProviderStatusResponse>;
  cancelSegment(
    segment: { mode: string; fareInr: number; providerBookingRef?: string | null }
  ): Promise<{ cancelled: boolean; nonRefundableInr: number; eligibleRefundInr: number }>;
}

// Track simulated idempotency confirmations in memory for sandbox timeout-recovery testing
const sandboxConfirmedByKey = new Map<string, string>();

export const SandboxTransportAdapter: TransportProviderAdapter = {
  name: "TravelOne Sandbox Provider Adapter",
  isSandbox: true,

  async verifySegment(segment, paxCount, sim) {
    const holdExpiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    const unavailable = sim?.unavailableOrder === segment.segmentOrder;
    const delta =
      sim?.fareDeltaInr && segment.role === "main" ? Math.round(sim.fareDeltaInr) : 0;
    const verifiedFareInr = Math.max(0, Math.round(segment.fareInr + delta));

    const liveBookingSupported = segment.dataSource !== "external_deeplink";
    return {
      segmentOrder: segment.segmentOrder,
      mode: segment.mode,
      providerName: segment.providerName,
      dataSource: segment.dataSource,
      available: !unavailable,
      liveBookingSupported,
      previousFareInr: segment.fareInr,
      verifiedFareInr,
      priceChanged: verifiedFareInr !== segment.fareInr,
      holdReference: !unavailable
        ? `HLD-${segment.mode.slice(0, 3).toUpperCase()}-${crypto.randomBytes(2).toString("hex").toUpperCase()}`
        : null,
      holdExpiresAt,
      restrictions: [
        `Sandbox Verification for ${paxCount} traveler(s)`,
        segment.refundable ? "Refundable per provider policy" : "Non-refundable / airline fee applies",
      ],
      message: unavailable
        ? `Segment #${segment.segmentOrder} (${segment.providerName}) sold out during live re-check.`
        : delta !== 0
        ? `Fare updated from ₹${segment.fareInr} to ₹${verifiedFareInr} (fresh approval required).`
        : liveBookingSupported
        ? "Verified available (Sandbox Hold — simulated provider response)."
        : "Live direct booking API unavailable; verified external booking link provided.",
    };
  },

  async bookSegment(segment, idempotencyKey, sim) {
    // Respect existing idempotent booking
    const priorRef = sandboxConfirmedByKey.get(idempotencyKey);
    if (priorRef) {
      return {
        status: "confirmed",
        providerBookingRef: priorRef,
        ticketQrPayload: `TRAVELONE-SANDBOX|${priorRef}|${segment.fromName}|${segment.toName}`,
        message: "Returned existing idempotent Sandbox booking confirmation.",
        nonRefundableInr: segment.refundable ? 0 : Math.round(segment.fareInr * 0.2),
      };
    }

    if (segment.dataSource === "external_deeplink") {
      return {
        status: "external_required",
        providerBookingRef: null,
        ticketQrPayload: null,
        message: "Live API unavailable for this provider — complete separately via verified link.",
        nonRefundableInr: 0,
      };
    }

    if (sim?.timeoutOrder === segment.segmentOrder) {
      // Optionally simulate the real-world edge case where provider timed out AFTER creating ticket
      if (sim.recoveredOnStatusCheck) {
        const ref = `SBX-${segment.mode.slice(0, 3).toUpperCase()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
        sandboxConfirmedByKey.set(idempotencyKey, ref);
      }
      return {
        status: "timeout",
        providerBookingRef: null,
        ticketQrPayload: null,
        message: "Provider API request timed out — status check required before retrying.",
        nonRefundableInr: 0,
      };
    }

    if (sim?.failOrder === segment.segmentOrder) {
      return {
        status: "failed",
        providerBookingRef: null,
        ticketQrPayload: null,
        message: "Provider rejected booking (inventory exhausted at ticketing).",
        nonRefundableInr: 0,
      };
    }

    const ref = `SBX-${segment.mode.slice(0, 3).toUpperCase()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
    sandboxConfirmedByKey.set(idempotencyKey, ref);
    return {
      status: "confirmed",
      providerBookingRef: ref,
      ticketQrPayload: `TRAVELONE-SANDBOX|${ref}|${segment.fromName}|${segment.toName}`,
      message: "Confirmed via TravelOne Sandbox Adapter (Simulated Demonstration Ticket).",
      nonRefundableInr: segment.refundable ? 0 : Math.round(segment.fareInr * 0.2),
    };
  },

  async checkBookingStatus(_segment, idempotencyKey, sim) {
    const existing = sandboxConfirmedByKey.get(idempotencyKey);
    if (existing) {
      return { exists: true, status: "confirmed", providerBookingRef: existing };
    }
    if (sim?.recoveredOnStatusCheck) {
      const ref = `SBX-REC-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
      sandboxConfirmedByKey.set(idempotencyKey, ref);
      return { exists: true, status: "confirmed", providerBookingRef: ref };
    }
    return { exists: false, status: "not_found", providerBookingRef: null };
  },

  async cancelSegment(segment) {
    const fare = Math.max(0, Math.round(segment.fareInr));
    // Realistic Indian cancellation fee disclosure: flights carry higher fee, rail/bus minor slab, cabs free
    const feePct =
      segment.mode === "flight"
        ? 0.25
        : segment.mode === "train" || segment.mode === "private_bus"
        ? 0.1
        : 0;
    const nonRefundableInr = Math.round(fare * feePct);
    const eligibleRefundInr = Math.max(0, fare - nonRefundableInr);
    return { cancelled: true, nonRefundableInr, eligibleRefundInr };
  },
};

/**
 * Enriches routing options with Section 5 specialty categories:
 * AI Recommended, Cheapest, Fastest, Most Comfortable, Minimum Transfers, Eco-Friendly, Premium, Fully Refundable.
 */
export function categorizeOptionsForAutonomousView(
  options: CompleteJourneyOption[],
  prefs?: { refundableOnly?: boolean; preferAc?: boolean }
): (CompleteJourneyOption & { displayBadge: string; fullyRefundable: boolean })[] {
  const enriched = options.map((opt) => {
    const fullyRefundable = opt.segments.every((s) => s.refundable);
    let displayBadge: string = opt.category;
    if (opt.category === "Best Overall") displayBadge = "AI Recommended";
    if (opt.category === "Fewest Transfers") displayBadge = "Minimum Transfers";
    if (opt.modesUsed.includes("flight") && opt.totalFareInr >= 4500 && opt.category !== "Fastest") {
      displayBadge = "Premium";
    }
    if (fullyRefundable && prefs?.refundableOnly) {
      displayBadge = "Fully Refundable";
    }
    return { ...opt, displayBadge, fullyRefundable };
  });

  // Tag at least one fully refundable option clearly if present
  const hasRefundableBadge = enriched.some((e) => e.displayBadge === "Fully Refundable");
  if (!hasRefundableBadge) {
    const candidate = enriched.find(
      (e) => e.fullyRefundable && !["AI Recommended", "Fastest", "Cheapest"].includes(e.displayBadge)
    );
    if (candidate) candidate.displayBadge = "Fully Refundable";
  }

  return enriched;
}
