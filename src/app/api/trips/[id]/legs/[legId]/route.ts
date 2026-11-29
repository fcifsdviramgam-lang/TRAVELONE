import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { assertModuleEnabled } from "@/lib/module-guard";

const patchLegSchema = z.object({
  bookingStatus: z.enum(["planned", "held", "confirmed", "cancelled"]).optional(),
  bookingRef: z.string().max(80).optional(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string; legId: string }> }
) {
  const disabled = await assertModuleEnabled("trips");
  if (disabled) return disabled;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "trips:edit")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id, legId } = await params;
  const trip = await prisma.trip.findUnique({ where: { id } });
  if (!trip || trip.deletedAt || (!isElevatedRole(user.role) && trip.ownerId !== user.id)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json();
  const parsed = patchLegSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update" }, { status: 400 });
  }

  const res = await prisma.tripLeg.updateMany({
    where: { id: legId, tripId: id },
    data: parsed.data,
  });
  if (res.count === 0) {
    return NextResponse.json({ error: "Leg not found in this trip" }, { status: 404 });
  }

  return NextResponse.json({ ok: true });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string; legId: string }> }
) {
  const disabled = await assertModuleEnabled("trips");
  if (disabled) return disabled;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "trips:edit")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id, legId } = await params;
  const trip = await prisma.trip.findUnique({ where: { id } });
  if (!trip || trip.deletedAt || (!isElevatedRole(user.role) && trip.ownerId !== user.id)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const res = await prisma.tripLeg.deleteMany({ where: { id: legId, tripId: id } });
  if (res.count === 0) {
    return NextResponse.json({ error: "Leg not found in this trip" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
