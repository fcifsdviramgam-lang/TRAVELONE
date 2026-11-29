import { assertModuleEnabled } from "@/lib/module-guard";
import { NextResponse } from "next/server";
import crypto from "crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { generateRecordCode } from "@/lib/format";
import { logAudit } from "@/lib/audit";

const createExpenseSchema = z.object({
  tripId: z.string().uuid().optional().nullable(),
  category: z.string().min(2).max(60),
  vendorName: z.string().max(120).optional(),
  paidByName: z.string().max(100).optional(),
  description: z.string().max(500).optional(),
  expenseDate: z.string().min(8),
  amountInr: z.coerce.number().positive("Amount must be greater than 0"),
});

export async function GET(req: Request) {
  const modErr = await assertModuleEnabled("expenses");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "expenses:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const page = Math.max(1, Number(searchParams.get("page") || 1));
  const limit = Math.min(200, Math.max(1, Number(searchParams.get("limit") || 100)));
  const where = {
    deletedAt: null,
    ...(isElevatedRole(user.role) ? {} : { userId: user.id }),
  };

  const [total, expenses] = await Promise.all([
    prisma.expense.count({ where }),
    prisma.expense.findMany({
      where,
      include: {
        trip: { select: { recordCode: true, title: true } },
        user: { select: { fullName: true } },
      },
      orderBy: { expenseDate: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  return NextResponse.json({
    expenses: expenses.map((e) => ({
      ...e,
      amountInr: Number(e.amountInr),
    })),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
}

export async function POST(req: Request) {
  const modErr = await assertModuleEnabled("expenses");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "expenses:create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const body = await req.json();
    const parsed = createExpenseSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid expense data" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    if (d.tripId) {
      const ownedTrip = await prisma.trip.findFirst({
        where: {
          id: d.tripId,
          deletedAt: null,
          ...(isElevatedRole(user.role) ? {} : { ownerId: user.id }),
        },
        select: { id: true },
      });
      if (!ownedTrip) {
        return NextResponse.json(
          { error: "Selected trip was not found or you do not have access to link expenses to it." },
          { status: 403 }
        );
      }
    }
    const dedupeHash = crypto
      .createHash("sha256")
      .update(`${user.id}|${d.expenseDate}|${d.amountInr}|${(d.vendorName || "").toLowerCase()}`)
      .digest("hex");

    const duplicate = await prisma.expense.findFirst({
      where: { dedupeHash, deletedAt: null },
    });
    if (duplicate) {
      return NextResponse.json(
        { error: `Possible duplicate expense detected (${duplicate.recordCode}).` },
        { status: 409 }
      );
    }

    const expense = await prisma.$transaction(async (tx) => {
      const created = await tx.expense.create({
        data: {
          recordCode: generateRecordCode("EXP"),
          tripId: d.tripId || null,
          userId: user.id,
          category: d.category,
          vendorName: d.vendorName || null,
          paidByName: d.paidByName?.trim() || user.fullName,
          description: d.description || null,
          expenseDate: new Date(d.expenseDate),
          amountInr: d.amountInr,
          dedupeHash,
        },
      });

      if (d.tripId) {
        await tx.trip.update({
          where: { id: d.tripId },
          data: { actualSpendInr: { increment: d.amountInr } },
        });
      }

      return created;
    });

    await logAudit({
      actorId: user.id,
      action: "CREATE",
      entityType: "Expense",
      entityId: expense.id,
      summary: `Logged expense ${expense.recordCode} (₹${d.amountInr} - ${d.category})`,
    });

    return NextResponse.json(
      { expense: { ...expense, amountInr: Number(expense.amountInr) } },
      { status: 201 }
    );
  } catch (err) {
    console.error("Create expense error:", err);
    return NextResponse.json({ error: "Failed to add expense" }, { status: 500 });
  }
}
