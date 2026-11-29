import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const today = new Date().toISOString().slice(0, 10);

  const [trips, bookings, refunds, savedPassengers, alerts] = await Promise.all([
    prisma.trip.findMany({
      where: { ownerId: user.id, deletedAt: null },
      include: { legs: { orderBy: { legOrder: "asc" } } },
      orderBy: { startDate: "desc" },
      take: 50,
    }),
    prisma.booking.findMany({
      where: { userId: user.id },
      include: {
        segments: { orderBy: { segmentOrder: "asc" } },
        refunds: { orderBy: { createdAt: "desc" } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    prisma.refundRecord.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
    prisma.savedPassenger.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
    }),
    prisma.priceAlert.findMany({
      where: { userId: user.id, isActive: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const upcomingBookings = bookings.filter(
    (b) => (b.segments[0]?.scheduledDepartAt.toISOString().slice(0, 10) || b.createdAt.toISOString().slice(0, 10)) >= today && !["cancelled", "refunded", "failed"].includes(b.status)
  );
  const completedBookings = bookings.filter(
    (b) => (b.segments[0]?.scheduledDepartAt.toISOString().slice(0, 10) || b.createdAt.toISOString().slice(0, 10)) < today && b.status === "confirmed"
  );
  const pendingBookings = bookings.filter((b) =>
    ["pending", "pending_provider_confirmation", "processing", "info_only_plan"].includes(b.status)
  );
  const cancelledBookings = bookings.filter((b) =>
    ["cancelled", "refunded", "partially_refunded"].includes(b.status)
  );

  return NextResponse.json({
    summary: {
      upcomingCount: upcomingBookings.length,
      completedCount: completedBookings.length,
      savedTripsCount: trips.length,
      pendingBookingsCount: pendingBookings.length,
      cancelledCount: cancelledBookings.length,
      activeAlertsCount: alerts.length,
      savedPassengersCount: savedPassengers.length,
    },
    upcomingBookings,
    completedBookings,
    pendingBookings,
    cancelledBookings,
    savedTrips: trips,
    refunds,
    savedPassengers,
    alerts,
  });
}
