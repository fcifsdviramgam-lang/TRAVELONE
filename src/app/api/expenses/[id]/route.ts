import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { assertModuleEnabled } from "@/lib/module-guard";
import { parseJsonBody } from "@/lib/http";
import { logAudit } from "@/lib/audit";
import { createNotification } from "@/lib/notifications";

const patchExpenseSchema = z.object({
  approvalStatus: z.enum(["pending", "approved", "rejected"]),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const modErr = await assertModuleEnabled("expenses");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "expenses:approve")) {
    return NextResponse.json({ error: "Manager or Admin role required" }, { status: 403 });
  }

  const { id } = await params;
  const existing = await prisma.expense.findUnique({ where: { id } });
  if (!existing || existing.deletedAt) {
    return NextResponse.json({ error: "Expense not found" }, { status: 404 });
  }

  const parsed = await parseJsonBody(req, patchExpenseSchema);
  if (parsed.error) return parsed.error;

  const updated = await prisma.expense.update({
    where: { id },
    data: { approvalStatus: parsed.data.approvalStatus },
  });

  if (updated.userId !== user.id) {
    await createNotification({
      userId: updated.userId,
      type: "approval",
      title: `Expense ${updated.recordCode} ${parsed.data.approvalStatus.toUpperCase()}`,
      message: `${user.fullName} marked your ₹${Number(updated.amountInr)} (${updated.category}) expense as ${parsed.data.approvalStatus}.`,
      linkUrl: "/expenses",
    });
  }

  await logAudit({
    actorId: user.id,
    action: parsed.data.approvalStatus === "approved" ? "APPROVE" : "REJECT",
    entityType: "Expense",
    entityId: id,
    summary: `${parsed.data.approvalStatus.toUpperCase()} expense ${updated.recordCode}`,
  });

  return NextResponse.json({
    expense: { ...updated, amountInr: Number(updated.amountInr) },
  });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const modErr = await assertModuleEnabled("expenses");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "expenses:delete")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const existing = await prisma.expense.findUnique({ where: { id } });
  if (!existing || existing.deletedAt) {
    return NextResponse.json({ error: "Expense not found" }, { status: 404 });
  }
  if (!isElevatedRole(user.role) && existing.userId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await prisma.$transaction(async (tx) => {
    const softDel = await tx.expense.updateMany({
      where: { id, deletedAt: null },
      data: { deletedAt: new Date() },
    });
    if (softDel.count === 1 && existing.tripId) {
      await tx.trip.update({
        where: { id: existing.tripId },
        data: { actualSpendInr: { decrement: Number(existing.amountInr) } },
      });
    }
  });

  await logAudit({
    actorId: user.id,
    action: "DELETE",
    entityType: "Expense",
    entityId: id,
    summary: `Soft-deleted expense ${existing.recordCode}`,
  });

  return NextResponse.json({ ok: true });
}
