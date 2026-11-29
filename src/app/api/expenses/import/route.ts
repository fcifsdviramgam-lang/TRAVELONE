import { assertModuleEnabled } from "@/lib/module-guard";
import { NextResponse } from "next/server";
import crypto from "crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { generateRecordCode } from "@/lib/format";
import { logAudit } from "@/lib/audit";

const rowSchema = z.object({
  expenseDate: z.string().min(8),
  category: z.string().min(2).max(60),
  vendorName: z.string().max(120).optional(),
  description: z.string().max(500).optional(),
  amountInr: z.coerce.number().positive(),
  tripId: z.string().uuid().optional().nullable(),
});

const bulkSchema = z.object({
  rows: z.array(rowSchema).min(1).max(200),
});

export async function POST(req: Request) {
  const modErr = await assertModuleEnabled("expenses");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "expenses:create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json();
  const parsed = bulkSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid import rows" },
      { status: 400 }
    );
  }

  let imported = 0;
  let skippedDuplicates = 0;

  for (const row of parsed.data.rows) {
    const dedupeHash = crypto
      .createHash("sha256")
      .update(
        `${user.id}|${row.expenseDate}|${row.amountInr}|${(row.vendorName || "").toLowerCase()}`
      )
      .digest("hex");

    const exists = await prisma.expense.findFirst({
      where: { dedupeHash, deletedAt: null },
      select: { id: true },
    });

    if (exists) {
      skippedDuplicates++;
      continue;
    }

    await prisma.$transaction(async (tx) => {
      await tx.expense.create({
        data: {
          recordCode: generateRecordCode("EXP"),
          tripId: row.tripId || null,
          userId: user.id,
          category: row.category,
          vendorName: row.vendorName || null,
          description: row.description || null,
          expenseDate: new Date(row.expenseDate),
          amountInr: row.amountInr,
          dedupeHash,
        },
      });
      if (row.tripId) {
        await tx.trip.update({
          where: { id: row.tripId },
          data: { actualSpendInr: { increment: row.amountInr } },
        });
      }
    });
    imported++;
  }

  await logAudit({
    actorId: user.id,
    action: "IMPORT",
    entityType: "Expense",
    summary: `Bulk imported ${imported} expenses (${skippedDuplicates} duplicates skipped)`,
  });

  return NextResponse.json({ imported, skippedDuplicates }, { status: 201 });
}
