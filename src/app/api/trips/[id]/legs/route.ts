import { assertModuleEnabled } from "@/lib/module-guard";
import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/http";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { logAudit } from "@/lib/audit";

const createLegSchema = z.object({
  mode: z.enum(["flight", "train", "bus", "hotel", "rapido", "uber", "ola", "ondc"]),
  providerName: z.string().max(100).optional(),
  bookingRef: z.string().max(80).optional(),
  fromLocation: z.string().max(150).optional(),
  toLocation: z.string().max(150).optional(),
  departureAt: z.string().optional().nullable(),
  arrivalAt: z.string().optional().nullable(),
  fareInr: z.coerce.number().min(0).default(0),
  bookingStatus: z.enum(["planned", "held", "confirmed", "cancelled"]).default("planned"),
  notes: z.string().max(500).optional(),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const modErr = await assertModuleEnabled("trips");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "trips:edit")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const trip = await prisma.trip.findUnique({ where: { id } });
  if (!trip || trip.deletedAt) {
    return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  }
  if (!isElevatedRole(user.role) && trip.ownerId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = await parseJsonBody(req, createLegSchema);
  if (parsed.error) return parsed.error;

  const legCount = await prisma.tripLeg.count({ where: { tripId: id } });
  const d = parsed.data;
  const leg = await prisma.tripLeg.create({
    data: {
      tripId: id,
      legOrder: legCount + 1,
      mode: d.mode,
      providerName: d.providerName || null,
      bookingRef: d.bookingRef || null,
      fromLocation: d.fromLocation || null,
      toLocation: d.toLocation || null,
      departureAt: d.departureAt ? new Date(d.departureAt) : null,
      arrivalAt: d.arrivalAt ? new Date(d.arrivalAt) : null,
      fareInr: d.fareInr,
      bookingStatus: d.bookingStatus,
      notes: d.notes || null,
    },
  });

  await logAudit({
    actorId: user.id,
    action: "CREATE",
    entityType: "TripLeg",
    entityId: leg.id,
    summary: `Added ${leg.mode.toUpperCase()} leg to ${trip.recordCode} (${leg.providerName || "Custom"})`,
  });

  return NextResponse.json({ leg: { ...leg, fareInr: Number(leg.fareInr) } }, { status: 201 });
}
