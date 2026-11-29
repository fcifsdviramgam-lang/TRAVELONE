import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "users:view")) {
    return NextResponse.json({ error: "Admin role required" }, { status: 403 });
  }

  const [bookings, segments, payments, partners] = await Promise.all([
    prisma.booking.findMany({ take: 500 }),
    prisma.bookingSegment.findMany({ take: 1000 }),
    prisma.paymentTransaction.findMany({ take: 500 }),
    prisma.partnerProfile.findMany({ select: { approvalStatus: true } }),
  ]);

  const totalBookings = bookings.length;
  const completedBookings = bookings.filter((b) => b.status === "completed").length;
  const cancelledBookings = bookings.filter(
    (b) => b.status === "cancelled" || b.status === "refunded" || b.status === "partial_failure"
  ).length;
  const missedConnectionIncidents = bookings.filter((b) =>
    Boolean(b.disruptionAlert && b.disruptionAlert.includes("MISSED CONNECTION"))
  ).length;

  const grossRevenueInr = payments
    .filter((p) => p.status === "captured")
    .reduce((s, p) => s + Number(p.amountInr), 0);
  const platformCommissionInr = payments
    .filter((p) => p.status === "captured")
    .reduce((s, p) => s + Number(p.commissionInr), 0);
  const avgJourneyValueInr =
    totalBookings > 0 ? Math.round(grossRevenueInr / Math.max(1, totalBookings - cancelledBookings)) : 0;

  const failedSegments = segments.filter((s) => s.status === "failed").length;
  const providerFailureRatePct =
    segments.length > 0 ? Math.round((failedSegments / segments.length) * 1000) / 10 : 0;

  const modeCounts: Record<string, number> = {};
  for (const s of segments) {
    modeCounts[s.mode] = (modeCounts[s.mode] || 0) + 1;
  }
  const popularModes = Object.entries(modeCounts)
    .map(([mode, count]) => ({ mode, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 8);

  return NextResponse.json({
    kpis: {
      totalBookings,
      completedBookings,
      cancelledBookings,
      grossRevenueInr,
      platformCommissionInr,
      avgJourneyValueInr,
      missedConnectionIncidents,
      providerFailureRatePct,
      approvedPartners: partners.filter((p) => p.approvalStatus === "approved").length,
      pendingPartners: partners.filter((p) => p.approvalStatus === "pending").length,
    },
    popularModes,
  });
}
