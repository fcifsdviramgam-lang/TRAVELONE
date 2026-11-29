import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const elevated = isElevatedRole(user.role);
  const tripWhere = elevated ? { deletedAt: null } : { ownerId: user.id, deletedAt: null };
  const expenseWhere = elevated ? { deletedAt: null } : { userId: user.id, deletedAt: null };
  const bookingWhere = elevated ? {} : { userId: user.id };

  const [
    totalTrips,
    activeTrips,
    tripBudgetAgg,
    expenseAgg,
    pendingApprovals,
    categoryGroups,
    upcomingTrips,
    totalBookings,
    activeBookings,
    bookingSpendAgg,
    recentBookings,
    recentLogs,
  ] = await Promise.all([
    prisma.trip.count({ where: tripWhere }),
    prisma.trip.count({
      where: { ...tripWhere, status: { in: ["planned", "approved", "active"] } },
    }),
    prisma.trip.aggregate({
      where: tripWhere,
      _sum: { budgetInr: true },
    }),
    prisma.expense.aggregate({
      where: expenseWhere,
      _sum: { amountInr: true },
    }),
    prisma.expense.count({
      where: { ...expenseWhere, approvalStatus: "pending" },
    }),
    prisma.expense.groupBy({
      by: ["category"],
      where: expenseWhere,
      _sum: { amountInr: true },
    }),
    prisma.trip.findMany({
      where: tripWhere,
      orderBy: { startDate: "asc" },
      take: 5,
    }),
    prisma.booking.count({ where: bookingWhere }),
    prisma.booking.count({
      where: { ...bookingWhere, status: { in: ["confirmed", "active"] } },
    }),
    prisma.booking.aggregate({
      where: { ...bookingWhere, status: { in: ["confirmed", "active", "completed"] } },
      _sum: { totalPayableInr: true },
    }),
    prisma.booking.findMany({
      where: bookingWhere,
      orderBy: { createdAt: "desc" },
      take: 5,
      include: { _count: { select: { segments: true } } },
    }),
    prisma.auditLog.findMany({
      where: elevated ? {} : { actorId: user.id },
      orderBy: { createdAt: "desc" },
      take: 8,
      include: { actor: { select: { fullName: true } } },
    }),
  ]);

  return NextResponse.json({
    stats: {
      totalTrips,
      activeTrips,
      totalBookings,
      activeBookings,
      totalBudget: Number(tripBudgetAgg._sum.budgetInr || 0),
      totalSpend: Number(expenseAgg._sum.amountInr || 0),
      bookingSpendInr: Number(bookingSpendAgg._sum.totalPayableInr || 0),
      pendingApprovals,
    },
    upcomingTrips: upcomingTrips.map((t) => ({
      id: t.id,
      recordCode: t.recordCode,
      title: t.title,
      origin: t.origin,
      destination: t.destination,
      startDate: t.startDate,
      endDate: t.endDate,
      status: t.status,
      budgetInr: Number(t.budgetInr),
      actualSpendInr: Number(t.actualSpendInr),
    })),
    recentBookings: recentBookings.map((b) => ({
      id: b.id,
      bookingCode: b.bookingCode,
      originAddress: b.originAddress,
      destinationAddress: b.destinationAddress,
      journeyCategory: b.journeyCategory,
      status: b.status,
      totalPayableInr: Number(b.totalPayableInr),
      segmentCount: b._count.segments,
      createdAt: b.createdAt,
    })),
    spendByCategory: categoryGroups.map((g) => ({
      category: g.category,
      amount: Number(g._sum.amountInr || 0),
    })),
    recentLogs: recentLogs.map((l) => ({
      id: l.id,
      action: l.action,
      summary: l.summary,
      actorName: l.actor?.fullName || "System",
      createdAt: l.createdAt,
    })),
  });
}
