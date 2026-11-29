import { assertModuleEnabled } from "@/lib/module-guard";
import { NextResponse } from "next/server";
import crypto from "crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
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

  const parsed = await parseJsonBody(req, bulkSchema);
  if (parsed.error) return parsed.error;

  let imported = 0;
  let skippedDuplicates = 0;

  // Pre-verify all referenced tripIds belong to caller
  const distinctTripIds = Array.from(
    new Set(parsed.data.rows.map((r) => r.tripId).filter((v): v is string => Boolean(v)))
  );
  if (distinctTripIds.length > 0) {
    const ownedTrips = await prisma.trip.findMany({
      where: {
        id: { in: distinctTripIds },
        deletedAt: null,
        ...(isElevatedRole(user.role) ? {} : { ownerId: user.id }),
      },
      select: { id: true },
    });
    if (ownedTrips.length !== distinctTripIds.length) {
      return NextResponse.json(
        { error: "One or more linked tripId values are invalid or unauthorized." },
        { status: 403 }
      );
    }
  }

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
