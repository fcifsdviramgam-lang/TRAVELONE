import { assertModuleEnabled } from "@/lib/module-guard";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { createNotification } from "@/lib/notifications";

const bulkActionSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(100),
  action: z.enum(["approve", "reject", "delete"]),
});

export async function POST(req: Request) {
  const modErr = await assertModuleEnabled("expenses");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = bulkActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid bulk request" }, { status: 400 });
  }

  const { ids, action } = parsed.data;

  if ((action === "approve" || action === "reject") && !hasPermission(user.role, "expenses:approve")) {
    return NextResponse.json({ error: "Manager or Admin role required" }, { status: 403 });
  }
  if (action === "delete" && !hasPermission(user.role, "expenses:delete")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const items = await prisma.expense.findMany({
    where: {
      id: { in: ids },
      deletedAt: null,
      ...(isElevatedRole(user.role) ? {} : { userId: user.id }),
    },
  });

  if (action === "delete") {
    for (const item of items) {
      await prisma.$transaction(async (tx) => {
        await tx.expense.update({ where: { id: item.id }, data: { deletedAt: new Date() } });
        if (item.tripId) {
          await tx.trip.update({
            where: { id: item.tripId },
            data: { actualSpendInr: { decrement: Number(item.amountInr) } },
          });
        }
      });
    }
  } else {
    const nextStatus = action === "approve" ? "approved" : "rejected";
    await prisma.expense.updateMany({
      where: { id: { in: items.map((i) => i.id) } },
      data: { approvalStatus: nextStatus },
    });

    // Notify distinct owners
    const notifiedUsers = new Set<string>();
    for (const item of items) {
      if (item.userId !== user.id && !notifiedUsers.has(item.userId)) {
        notifiedUsers.add(item.userId);
        await createNotification({
          userId: item.userId,
          type: "approval",
          title: `Expenses ${nextStatus.toUpperCase()}`,
          message: `${user.fullName} bulk-${nextStatus} your submitted expense entries.`,
          linkUrl: "/expenses",
        });
      }
    }
  }

  await logAudit({
    actorId: user.id,
    action: `BULK_${action.toUpperCase()}`,
    entityType: "Expense",
    summary: `Bulk ${action} on ${items.length} expense(s)`,
  });

  return NextResponse.json({ affected: items.length });
}
