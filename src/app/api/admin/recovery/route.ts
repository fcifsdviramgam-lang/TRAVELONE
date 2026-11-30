import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { logAudit } from "@/lib/audit";
import { getAllProviderHealth } from "@/lib/providers/circuit-breaker";

const recoveryActionSchema = z.object({
  bookingId: z.string().uuid(),
  action: z.enum(["mark_resolved", "escalate_recovery", "mark_completed"]),
  note: z.string().max(400).optional(),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "users:view")) {
    return NextResponse.json({ error: "Admin role required" }, { status: 403 });
  }

  const [exceptionBookings, recentOrders, recentRefunds] = await Promise.all([
    prisma.booking.findMany({
      where: {
        OR: [
          { status: { in: ["partial_failure", "cancelled"] } },
          {
            lifecycleState: {
              in: [
                "PARTIALLY_BOOKED",
                "BOOKING_FAILED",
                "RECOVERY_REQUIRED",
                "REFUND_PENDING",
                "PARTIALLY_REFUNDED",
              ],
            },
          },
          { disruptionAlert: { not: null } },
        ],
      },
      include: {
        user: { select: { fullName: true, email: true } },
        segments: { orderBy: { segmentOrder: "asc" } },
        refunds: true,
        events: { orderBy: { createdAt: "desc" }, take: 5 },
      },
      orderBy: { updatedAt: "desc" },
      take: 40,
    }),
    prisma.paymentOrder.findMany({
      orderBy: { createdAt: "desc" },
      take: 30,
      include: { user: { select: { fullName: true, email: true } } },
    }),
    prisma.refundRecord.findMany({
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
  ]);

  // Basic fraud / anomaly indicators: multiple failed payment orders per user
  const failedByUser = new Map<string, number>();
  for (const o of recentOrders) {
    if (o.status === "failed") {
      failedByUser.set(o.user.email, (failedByUser.get(o.user.email) || 0) + 1);
    }
  }
  const fraudAlerts = Array.from(failedByUser.entries())
    .filter(([, count]) => count >= 2)
    .map(([email, failedAttempts]) => ({
      email,
      failedAttempts,
      alert: `Multiple failed payment attempts (${failedAttempts}) detected.`,
    }));

  return NextResponse.json({
    exceptionBookings: exceptionBookings.map((b) => ({
      ...b,
      totalPayableInr: Number(b.totalPayableInr),
      segments: b.segments.map((s) => ({ ...s, fareInr: Number(s.fareInr) })),
      refunds: b.refunds.map((r) => ({ ...r, amountInr: Number(r.amountInr) })),
    })),
    reconciliation: {
      ordersCount: recentOrders.length,
      verifiedOrdersCount: recentOrders.filter((o) => o.status === "verified").length,
      failedOrdersCount: recentOrders.filter((o) => o.status === "failed").length,
      totalRefundedInr: recentRefunds.reduce((s, r) => s + Number(r.amountInr), 0),
    },
    fraudAlerts,
    providerHealth: getAllProviderHealth(),
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "users:manage")) {
    return NextResponse.json({ error: "Admin role required" }, { status: 403 });
  }

  const parsed = await parseJsonBody(req, recoveryActionSchema);
  if (parsed.error) return parsed.error;

  const { bookingId, action, note } = parsed.data;
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId }, select: { status: true, lifecycleState: true, disruptionAlert: true },
  });
  if (!booking) return NextResponse.json({ error: "Booking not found." }, { status: 404 });
  const active = ["confirmed", "active"].includes(booking.status);
  if ((action === "mark_completed" && !active) ||
      (action === "mark_resolved" && !booking.disruptionAlert) ||
      (action === "escalate_recovery" && ["completed", "cancelled", "refunded"].includes(booking.status))) {
    return NextResponse.json({ error: "This action is unavailable in the current booking state." }, { status: 409 });
  }
  const nextLifecycle = action === "mark_completed" ? "TRIP_COMPLETED"
    : action === "escalate_recovery" ? "RECOVERY_REQUIRED" : booking.lifecycleState;

  const applied = await prisma.$transaction(async tx => {
    const result = await tx.booking.updateMany({
      where: { id: bookingId, status: booking.status, lifecycleState: booking.lifecycleState, disruptionAlert: booking.disruptionAlert },
      data: {
        lifecycleState: nextLifecycle,
        ...(action === "mark_completed" ? { status: "completed" } : {}),
        ...(action === "mark_resolved" ? { disruptionAlert: null } : {}),
      },
    });
    if (!result.count) return false;
    await tx.bookingEvent.create({
      data: {
        bookingId,
        lifecycleState: nextLifecycle,
        stageMessage: `Admin ${user.fullName}: ${action.replace("_", " ")}${note ? ` — ${note}` : ""}`,
      },
    });
    return true;
  });
  if (!applied) return NextResponse.json({ error: "The booking changed. Refresh before retrying." }, { status: 409 });

  await logAudit({
    actorId: user.id,
    action: "ADMIN_RECOVERY",
    entityType: "Booking",
    entityId: bookingId,
    summary: `Manual recovery action ${action} -> ${nextLifecycle}`,
  });

  return NextResponse.json({ ok: true, lifecycleState: nextLifecycle });
}
