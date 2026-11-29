import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { createNotification } from "@/lib/notifications";
import { logAudit } from "@/lib/audit";

const decideSchema = z.object({
  entityType: z.enum(["trip", "expense"]),
  id: z.string().uuid(),
  decision: z.enum(["approve", "reject"]),
  remarks: z.string().max(400).optional(),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "expenses:approve") && !hasPermission(user.role, "trips:approve")) {
    return NextResponse.json({ error: "Manager or Admin role required" }, { status: 403 });
  }

  const [pendingTrips, pendingExpenses] = await Promise.all([
    prisma.trip.findMany({
      where: { deletedAt: null, status: "planned" },
      include: { owner: { select: { fullName: true, email: true, department: true } } },
      orderBy: { startDate: "asc" },
      take: 60,
    }),
    prisma.expense.findMany({
      where: { deletedAt: null, approvalStatus: "pending" },
      include: {
        user: { select: { fullName: true, email: true, department: true } },
        trip: { select: { recordCode: true, title: true } },
      },
      orderBy: { expenseDate: "desc" },
      take: 80,
    }),
  ]);

  return NextResponse.json({
    trips: pendingTrips.map((t) => ({
      ...t,
      budgetInr: Number(t.budgetInr),
      actualSpendInr: Number(t.actualSpendInr),
    })),
    expenses: pendingExpenses.map((e) => ({
      ...e,
      amountInr: Number(e.amountInr),
    })),
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "expenses:approve") && !hasPermission(user.role, "trips:approve")) {
    return NextResponse.json({ error: "Manager or Admin role required" }, { status: 403 });
  }

  const body = await req.json();
  const parsed = decideSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid approval payload" }, { status: 400 });
  }

  const { entityType, id, decision, remarks } = parsed.data;

  if (entityType === "trip") {
    const nextStatus = decision === "approve" ? "approved" : "cancelled";
    const updated = await prisma.trip.update({
      where: { id },
      data: { status: nextStatus, version: { increment: 1 } },
    });
    if (remarks?.trim()) {
      await prisma.recordComment.create({
        data: {
          tripId: id,
          authorId: user.id,
          body: `[${decision.toUpperCase()}] ${remarks.trim()}`,
        },
      });
    }
    await createNotification({
      userId: updated.ownerId,
      type: "approval",
      title: `Trip ${updated.recordCode} ${decision === "approve" ? "Approved" : "Rejected"}`,
      message: `${user.fullName} ${decision === "approve" ? "approved" : "cancelled"} "${updated.title}"${remarks ? `: ${remarks}` : "."}`,
      linkUrl: `/trips/${updated.id}`,
    });
    await logAudit({
      actorId: user.id,
      action: decision === "approve" ? "APPROVE" : "REJECT",
      entityType: "Trip",
      entityId: id,
      summary: `${decision.toUpperCase()} trip ${updated.recordCode}`,
    });
  } else {
    const nextStatus = decision === "approve" ? "approved" : "rejected";
    const updated = await prisma.expense.update({
      where: { id },
      data: { approvalStatus: nextStatus },
    });
    await createNotification({
      userId: updated.userId,
      type: "approval",
      title: `Expense ${updated.recordCode} ${nextStatus.toUpperCase()}`,
      message: `${user.fullName} marked ₹${Number(updated.amountInr)} (${updated.category}) as ${nextStatus}${remarks ? `: ${remarks}` : "."}`,
      linkUrl: "/expenses",
    });
    await logAudit({
      actorId: user.id,
      action: decision === "approve" ? "APPROVE" : "REJECT",
      entityType: "Expense",
      entityId: id,
      summary: `${decision.toUpperCase()} expense ${updated.recordCode}`,
    });
  }

  return NextResponse.json({ ok: true });
}
