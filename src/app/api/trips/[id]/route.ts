import { assertModuleEnabled } from "@/lib/module-guard";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { createNotification } from "@/lib/notifications";
import { calculateGroupSplit } from "@/lib/split";

const updateTripSchema = z.object({
  status: z.enum(["planned", "approved", "active", "completed", "cancelled"]).optional(),
  budgetInr: z.coerce.number().min(0).optional(),
  notes: z.string().max(1000).optional(),
  expectedVersion: z.number().int().positive().optional(),
});

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const modErr = await assertModuleEnabled("trips");
  if (modErr) return modErr;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "trips:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const trip = await prisma.trip.findUnique({
    where: { id },
    include: {
      owner: { select: { fullName: true, email: true } },
      legs: { orderBy: { legOrder: "asc" } },
      members: { orderBy: { createdAt: "asc" } },
      tasks: { orderBy: [{ isDone: "asc" }, { createdAt: "asc" }] },
      comments: {
        include: { author: { select: { fullName: true, role: true } } },
        orderBy: { createdAt: "asc" },
      },
      expenses: {
        where: { deletedAt: null },
        orderBy: { expenseDate: "desc" },
      },
      documents: {
        where: { deletedAt: null },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!trip || trip.deletedAt) {
    return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  }
  if (!isElevatedRole(user.role) && trip.ownerId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const participants =
    trip.members.length > 0
      ? trip.members.map((m) => ({ name: m.name }))
      : [{ name: trip.owner.fullName }];

  const split = calculateGroupSplit(
    participants,
    trip.expenses.map((e) => ({
      paidByName: e.paidByName || trip.owner.fullName,
      amountInr: Number(e.amountInr),
    })),
    trip.owner.fullName
  );

  return NextResponse.json({
    trip: {
      ...trip,
      budgetInr: Number(trip.budgetInr),
      actualSpendInr: Number(trip.actualSpendInr),
      legs: trip.legs.map((l) => ({ ...l, fareInr: Number(l.fareInr) })),
      expenses: trip.expenses.map((e) => ({ ...e, amountInr: Number(e.amountInr) })),
      split,
    },
  });
}

export async function PATCH(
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
  const existing = await prisma.trip.findUnique({ where: { id } });
  if (!existing || existing.deletedAt) {
    return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  }
  if (!isElevatedRole(user.role) && existing.ownerId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json();
  const parsed = updateTripSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });
  }

  const { expectedVersion, ...fields } = parsed.data;
  if (expectedVersion !== undefined && existing.version !== expectedVersion) {
    return NextResponse.json(
      { error: "This trip was modified by another user. Please refresh and try again." },
      { status: 409 }
    );
  }

  if (fields.status === "approved" && !hasPermission(user.role, "trips:approve")) {
    return NextResponse.json({ error: "Manager/Admin role required to approve trips" }, { status: 403 });
  }

  const updated = await prisma.trip.update({
    where: { id },
    data: { ...fields, version: { increment: 1 } },
  });

  if (fields.status && fields.status !== existing.status && existing.ownerId !== user.id) {
    await createNotification({
      userId: existing.ownerId,
      type: "trip",
      title: `Trip ${updated.recordCode} Updated`,
      message: `${user.fullName} changed "${updated.title}" status to ${updated.status}.`,
      linkUrl: `/trips/${updated.id}`,
    });
  }

  await logAudit({
    actorId: user.id,
    action: "UPDATE",
    entityType: "Trip",
    entityId: updated.id,
    summary: `Updated trip ${updated.recordCode} (v${updated.version}, status=${updated.status})`,
  });

  return NextResponse.json({
    trip: {
      ...updated,
      budgetInr: Number(updated.budgetInr),
      actualSpendInr: Number(updated.actualSpendInr),
    },
  });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const modErr = await assertModuleEnabled("trips");
  if (modErr) return modErr;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "trips:delete")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const existing = await prisma.trip.findUnique({ where: { id } });
  if (!existing || existing.deletedAt) {
    return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  }
  if (!isElevatedRole(user.role) && existing.ownerId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await prisma.trip.update({
    where: { id },
    data: { deletedAt: new Date() },
  });

  await logAudit({
    actorId: user.id,
    action: "DELETE",
    entityType: "Trip",
    entityId: id,
    summary: `Moved trip ${existing.recordCode} to Recycle Bin`,
  });

  return NextResponse.json({ ok: true });
}
