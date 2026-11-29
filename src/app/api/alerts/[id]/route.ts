import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";

const patchAlertSchema = z.object({
  isActive: z.boolean().optional(),
  maxBudgetInr: z.coerce.number().positive().max(500000).optional(),
  lastStatus: z.enum(["monitoring", "triggered", "paused"]).optional(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const existing = await prisma.priceAlert.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Alert not found" }, { status: 404 });
  if (!isElevatedRole(user.role) && existing.userId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = await parseJsonBody(req, patchAlertSchema);
  if (parsed.error) return parsed.error;

  const updated = await prisma.priceAlert.update({
    where: { id },
    data: {
      ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
      ...(parsed.data.maxBudgetInr !== undefined ? { maxBudgetInr: parsed.data.maxBudgetInr } : {}),
      ...(parsed.data.lastStatus !== undefined ? { lastStatus: parsed.data.lastStatus } : {}),
    },
  });

  return NextResponse.json({
    alert: {
      ...updated,
      maxBudgetInr: Number(updated.maxBudgetInr),
      lastObservedFareInr:
        updated.lastObservedFareInr !== null ? Number(updated.lastObservedFareInr) : null,
    },
  });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const existing = await prisma.priceAlert.findUnique({ where: { id } });
  if (!existing) return NextResponse.json({ error: "Alert not found" }, { status: 404 });
  if (!isElevatedRole(user.role) && existing.userId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  await prisma.priceAlert.delete({ where: { id } });
  return NextResponse.json({ deleted: true, id });
}
