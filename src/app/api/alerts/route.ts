import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { logAudit } from "@/lib/audit";

const createAlertSchema = z.object({
  origin: z.string().min(2).max(160),
  destination: z.string().min(2).max(160),
  travelDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "travelDate must be YYYY-MM-DD"),
  alertType: z
    .enum([
      "fare_drop",
      "seat_availability",
      "waitlist_change",
      "preferred_train",
      "preferred_flight",
      "bus_seat",
    ])
    .default("fare_drop"),
  preferredMode: z
    .enum(["flight", "train", "govt_bus", "private_bus", "any"])
    .optional()
    .nullable(),
  preferredOperator: z.string().max(100).optional().nullable(),
  maxBudgetInr: z.coerce.number().positive().max(500000),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const alerts = await prisma.priceAlert.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({
    alerts: alerts.map((a) => ({
      ...a,
      maxBudgetInr: Number(a.maxBudgetInr),
      lastObservedFareInr: a.lastObservedFareInr !== null ? Number(a.lastObservedFareInr) : null,
    })),
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = await parseJsonBody(req, createAlertSchema);
  if (parsed.error) return parsed.error;
  const d = parsed.data;

  const alert = await prisma.priceAlert.create({
    data: {
      userId: user.id,
      origin: d.origin.trim(),
      destination: d.destination.trim(),
      travelDate: d.travelDate,
      alertType: d.alertType,
      preferredMode: d.preferredMode || "any",
      preferredOperator: d.preferredOperator?.trim() || null,
      maxBudgetInr: d.maxBudgetInr,
      lastStatus: "monitoring",
      isActive: true,
    },
  });

  await logAudit({
    actorId: user.id,
    action: "PRICE_ALERT_CREATE",
    entityType: "PriceAlert",
    entityId: alert.id,
    summary: `Created ${d.alertType} alert for ${d.origin} -> ${d.destination} on ${d.travelDate} (<= ₹${d.maxBudgetInr})`,
  });

  return NextResponse.json(
    {
      alert: {
        ...alert,
        maxBudgetInr: Number(alert.maxBudgetInr),
      },
    },
    { status: 201 }
  );
}
