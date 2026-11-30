import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { parseJsonBody } from "@/lib/http";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { availabilityLegSchema, legStatus, verifyAvailability } from "@/lib/booking/availability";

const input = z.object({
  token: z.string().regex(/^\d{13}\.[a-f0-9]{64}$/),
  passengers: z.number().int().min(1).max(50),
  legs: z.array(availabilityLegSchema).min(1).max(12),
});
const headers = { "Cache-Control": "private, no-store" };

export async function POST(req: Request) {
  const rate = await checkRateLimit(`availability:${getClientIp(req)}`, 30, 60_000);
  if (!rate.allowed) return NextResponse.json({ error: "Too many checks. Please wait and try again." }, {
    status: 429, headers: { ...headers, "Retry-After": String(rate.retryAfterSec) },
  });
  const parsed = await parseJsonBody(req, input);
  if (parsed.error) return parsed.error;
  const { token, passengers, legs } = parsed.data;
  if (!verifyAvailability(passengers, legs, token).valid) {
    return NextResponse.json({ error: "This journey quote has changed or expired. Search again to get a fresh itinerary." },
      { status: 409, headers });
  }
  const ids = [...new Set(legs.flatMap(leg =>
    leg.dataSource === "partner_db" && leg.partnerRouteId ? [leg.partnerRouteId] : []))];
  const rows = ids.length ? await prisma.partnerRoute.findMany({
    where: { id: { in: ids } },
    select: { id: true, seatsAvailable: true, isActive: true, partner: { select: { approvalStatus: true } } },
  }).catch(() => null) : [];
  const inventory = new Map(rows?.map(row => [row.id, row]));
  return NextResponse.json({
    checkedAt: new Date().toISOString(),
    legs: legs.map(leg => ({ order: leg.segmentOrder, status: legStatus(
      leg, passengers, leg.partnerRouteId ? inventory.get(leg.partnerRouteId) : undefined, rows === null,
    ) })),
  }, { headers });
}
