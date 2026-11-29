import { z } from "zod";

export const strictSegmentSchema = z.object({
  id: z.string().min(1).max(120).optional(),
  segmentOrder: z.coerce.number().int().min(1).max(20),
  role: z.enum(["first_mile", "main", "transfer", "last_mile"]).default("main"),
  mode: z.string().min(2).max(40),
  providerName: z.string().min(2).max(160),
  dataSource: z.enum(["demo_adapter", "partner_db", "external_deeplink"]).default("demo_adapter"),
  externalBookingUrl: z.string().url().optional().or(z.literal("")),
  partnerRouteId: z.string().uuid().optional().nullable(),
  fromName: z.string().min(1).max(160),
  toName: z.string().min(1).max(160),
  fromLat: z.coerce.number().min(-90).max(90).optional(),
  fromLng: z.coerce.number().min(-180).max(180).optional(),
  toLat: z.coerce.number().min(-90).max(90).optional(),
  toLng: z.coerce.number().min(-180).max(180).optional(),
  scheduledDepartAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Invalid departure timestamp"),
  scheduledArriveAt: z.string().refine((v) => !Number.isNaN(Date.parse(v)), "Invalid arrival timestamp"),
  platformOrGate: z.string().max(80).optional().nullable(),
  fareInr: z.coerce.number().min(0).max(500000),
  cancellationPolicy: z.string().max(400).optional(),
});

const ALLOWED_BOOKING_TRANSITIONS: Record<string, string[]> = {
  pending_payment: ["confirmed", "cancelled"],
  confirmed: ["active", "cancelled"],
  active: ["completed"],
  completed: [],
  cancelled: ["refunded"],
  partial_failure: ["refunded"],
  refunded: [],
};

export function isValidBookingStatusTransition(
  currentStatus: string,
  nextStatus: string,
  isAdmin: boolean
): boolean {
  if (currentStatus === nextStatus) return true;
  if (nextStatus === "refunded" && !isAdmin) return false;
  const allowed = ALLOWED_BOOKING_TRANSITIONS[currentStatus] || [];
  return allowed.includes(nextStatus);
}
