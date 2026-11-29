import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { logAudit } from "@/lib/audit";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "settings:manage")) {
    return NextResponse.json({ error: "Admin role required" }, { status: 403 });
  }

  const [
    users,
    savedAddresses,
    savedPassengers,
    trips,
    legs,
    members,
    tasks,
    comments,
    bookings,
    bookingSegments,
    payments,
    promoCodes,
    partners,
    partnerVehicles,
    partnerRoutes,
    expenses,
    documents,
    announcements,
    supportTickets,
    settings,
    auditLogs,
  ] = await Promise.all([
    prisma.user.findMany({
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        department: true,
        preferredLang: true,
        twoFactorEnabled: true,
        isActive: true,
        createdAt: true,
      },
    }),
    prisma.savedAddress.findMany(),
    prisma.savedPassenger.findMany(),
    prisma.trip.findMany(),
    prisma.tripLeg.findMany(),
    prisma.tripMember.findMany(),
    prisma.tripTask.findMany(),
    prisma.recordComment.findMany(),
    prisma.booking.findMany(),
    prisma.bookingSegment.findMany(),
    prisma.paymentTransaction.findMany(),
    prisma.promoCode.findMany(),
    prisma.partnerProfile.findMany(),
    prisma.partnerVehicle.findMany(),
    prisma.partnerRoute.findMany(),
    prisma.expense.findMany(),
    prisma.document.findMany({
      select: {
        id: true,
        title: true,
        fileName: true,
        category: true,
        accessScope: true,
        currentVersion: true,
        ocrStatus: true,
        tripId: true,
        ownerId: true,
        createdAt: true,
      },
    }),
    prisma.announcement.findMany(),
    prisma.supportTicket.findMany(),
    prisma.appSetting.findMany(),
    prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 1000 }),
  ]);

  const payload = {
    exportedAt: new Date().toISOString(),
    exportedBy: user.email,
    appVersion: "9.0.0",
    counts: {
      users: users.length,
      trips: trips.length,
      bookings: bookings.length,
      bookingSegments: bookingSegments.length,
      payments: payments.length,
      partners: partners.length,
      partnerRoutes: partnerRoutes.length,
      promoCodes: promoCodes.length,
      expenses: expenses.length,
      documents: documents.length,
      supportTickets: supportTickets.length,
    },
    data: {
      users,
      savedAddresses,
      savedPassengers,
      trips,
      legs,
      members,
      tasks,
      comments,
      bookings,
      bookingSegments,
      payments,
      promoCodes,
      partners,
      partnerVehicles,
      partnerRoutes,
      expenses,
      documents,
      announcements,
      supportTickets,
      settings,
      auditLogs,
    },
  };

  await logAudit({
    actorId: user.id,
    action: "BACKUP_EXPORT",
    entityType: "System",
    summary: `Exported complete JSON snapshot (${bookings.length} bookings, ${trips.length} trips, ${expenses.length} expenses)`,
  });

  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(payload, null, 2), {
    headers: {
      "Content-Type": "application/json",
      "Content-Disposition": `attachment; filename="travelone-backup-${stamp}.json"`,
    },
  });
}
