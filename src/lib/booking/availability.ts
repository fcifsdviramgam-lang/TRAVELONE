import { z } from "zod";
import { signJourneyQuote, verifyJourneyQuote } from "./quote-signature";
import { TRANSPORT_MODES } from "@/lib/providers/types";

export const availabilityLegSchema = z.object({
  segmentOrder: z.number().int().min(1).max(12),
  mode: z.string().refine(mode => Object.hasOwn(TRANSPORT_MODES, mode)),
  providerName: z.string().min(1).max(240),
  fromName: z.string().min(1).max(240),
  toName: z.string().min(1).max(240),
  fareInr: z.number().min(0),
  partnerRouteId: z.string().min(1).max(80).nullish(),
  dataSource: z.enum(["demo_adapter", "partner_db", "external_deeplink"]),
  scheduledDepartAt: z.string().datetime({ offset: true }),
});
export type AvailabilityLeg = z.infer<typeof availabilityLegSchema>;

import type { LegStatus } from "./availability-display";

function signable(pax: number, legs: AvailabilityLeg[]) {
  return [
    { segmentOrder: 0, mode: "availability-v1", fareInr: 0, fromName: "", toName: "", providerName: String(pax) },
    ...legs.map(leg => ({ ...leg, providerName: JSON.stringify([
      leg.providerName, leg.dataSource, leg.scheduledDepartAt, leg.fareInr,
    ]) })),
  ];
}

export function signAvailability(pax: number, legs: AvailabilityLeg[]) {
  return signJourneyQuote(signable(pax, legs));
}
export function verifyAvailability(pax: number, legs: AvailabilityLeg[], token: string) {
  return verifyJourneyQuote(signable(pax, legs), token);
}

type Inventory = { isActive: boolean; seatsAvailable: number; partner: { approvalStatus: string } };
export function legStatus(leg: AvailabilityLeg, pax: number, inventory?: Inventory, failed = false, now = Date.now()): LegStatus {
  if (Date.parse(leg.scheduledDepartAt) <= now) return "departed";
  if (["walk", "private_vehicle"].includes(leg.mode) && leg.dataSource !== "partner_db") return "no_reservation";
  if (leg.dataSource !== "partner_db" || !leg.partnerRouteId) return "external_check";
  if (failed) return "check_failed";
  if (!inventory?.isActive || inventory.partner.approvalStatus !== "approved") return "unavailable";
  return inventory.seatsAvailable < pax ? "sold_out" : "route_inventory_only";
}
