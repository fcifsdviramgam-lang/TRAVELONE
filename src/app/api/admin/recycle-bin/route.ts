import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { parseJsonBody } from "@/lib/http";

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

  const parsed = await parseJsonBody(req, restoreSchema);
  if (parsed.error) return parsed.error;

  if (parsed.data.entityType === "trip") {
    const res = await prisma.trip.updateMany({
      where: { id: parsed.data.id, deletedAt: { not: null } },
      data: { deletedAt: null },
    });
    if (res.count === 0) {
      return NextResponse.json({ error: "Trip is not in the Recycle Bin." }, { status: 409 });
    }
    await logAudit({
      actorId: user.id,
      action: "RESTORE",
      entityType: "Trip",
      entityId: parsed.data.id,
      summary: `Restored trip ${parsed.data.id} from Recycle Bin`,
    });
  } else {
    const restoredExpense = await prisma.$transaction(async (tx) => {
      const res = await tx.expense.updateMany({
        where: { id: parsed.data.id, deletedAt: { not: null } },
        data: { deletedAt: null },
      });
      if (res.count === 0) return null;
      const exp = await tx.expense.findUnique({ where: { id: parsed.data.id } });
      if (exp?.tripId) {
        await tx.trip.update({
          where: { id: exp.tripId },
          data: { actualSpendInr: { increment: Number(exp.amountInr) } },
        });
      }
      return exp;
    });
    if (!restoredExpense) {
      return NextResponse.json({ error: "Expense is not in the Recycle Bin." }, { status: 409 });
    }
    await logAudit({
      actorId: user.id,
      action: "RESTORE",
      entityType: "Expense",
      entityId: restoredExpense.id,
      summary: `Restored expense ${restoredExpense.recordCode} from Recycle Bin`,
    });
  }

  return NextResponse.json({ ok: true });
}
