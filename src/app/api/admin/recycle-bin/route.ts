import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { logAudit } from "@/lib/audit";

const restoreSchema = z.object({
  entityType: z.enum(["trip", "expense"]),
  id: z.string().uuid(),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "users:view")) {
    return NextResponse.json({ error: "Admin role required" }, { status: 403 });
  }

  const [deletedTrips, deletedExpenses] = await Promise.all([
    prisma.trip.findMany({
      where: { deletedAt: { not: null } },
      select: {
        id: true,
        recordCode: true,
        title: true,
        origin: true,
        destination: true,
        deletedAt: true,
        owner: { select: { fullName: true } },
      },
      orderBy: { deletedAt: "desc" },
      take: 50,
    }),
    prisma.expense.findMany({
      where: { deletedAt: { not: null } },
      select: {
        id: true,
        recordCode: true,
        category: true,
        vendorName: true,
        amountInr: true,
        deletedAt: true,
        user: { select: { fullName: true } },
      },
      orderBy: { deletedAt: "desc" },
      take: 50,
    }),
  ]);

  return NextResponse.json({
    trips: deletedTrips,
    expenses: deletedExpenses.map((e) => ({ ...e, amountInr: Number(e.amountInr) })),
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "users:manage")) {
    return NextResponse.json({ error: "Admin role required" }, { status: 403 });
  }

  const body = await req.json();
  const parsed = restoreSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid restore request" }, { status: 400 });
  }

  if (parsed.data.entityType === "trip") {
    const trip = await prisma.trip.update({
      where: { id: parsed.data.id },
      data: { deletedAt: null },
    });
    await logAudit({
      actorId: user.id,
      action: "RESTORE",
      entityType: "Trip",
      entityId: trip.id,
      summary: `Restored trip ${trip.recordCode} from Recycle Bin`,
    });
  } else {
    const exp = await prisma.$transaction(async (tx) => {
      const restored = await tx.expense.update({
        where: { id: parsed.data.id },
        data: { deletedAt: null },
      });
      if (restored.tripId) {
        await tx.trip.update({
          where: { id: restored.tripId },
          data: { actualSpendInr: { increment: Number(restored.amountInr) } },
        });
      }
      return restored;
    });
    await logAudit({
      actorId: user.id,
      action: "RESTORE",
      entityType: "Expense",
      entityId: exp.id,
      summary: `Restored expense ${exp.recordCode} from Recycle Bin`,
    });
  }

  return NextResponse.json({ ok: true });
}
