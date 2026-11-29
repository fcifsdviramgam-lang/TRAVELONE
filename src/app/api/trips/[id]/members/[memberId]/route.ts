import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { assertModuleEnabled } from "@/lib/module-guard";

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string; memberId: string }> }
) {
  const disabled = await assertModuleEnabled("trips");
  if (disabled) return disabled;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "trips:edit")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id, memberId } = await params;
  const trip = await prisma.trip.findUnique({ where: { id } });
  if (!trip || trip.deletedAt || (!isElevatedRole(user.role) && trip.ownerId !== user.id)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const res = await prisma.tripMember.deleteMany({ where: { id: memberId, tripId: id } });
  if (res.count === 0) {
    return NextResponse.json({ error: "Member not found in this trip" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
