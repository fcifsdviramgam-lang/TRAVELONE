import crypto from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { createNotification } from "@/lib/notifications";
import { logAudit } from "@/lib/audit";

function verifyBearerSecret(authHeader: string, secret: string): boolean {
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(authHeader, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

async function runReminders(actorId: string | null) {
  const now = new Date();
  const in48Hours = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  const todayKey = now.toISOString().slice(0, 10);

  // 1. Departure reminders for Trips starting within 48 hours
  const upcomingTrips = await prisma.trip.findMany({
    where: {
      deletedAt: null,
      status: { in: ["planned", "approved", "active"] },
      startDate: { gte: now, lte: in48Hours },
      OR: [{ reminderSentForDate: null }, { reminderSentForDate: { not: todayKey } }],
    },
    take: 50,
  });

  let departureRemindersSent = 0;
  for (const trip of upcomingTrips) {
    await prisma.trip.update({
      where: { id: trip.id },
      data: { reminderSentForDate: todayKey },
    });
    await createNotification({
      userId: trip.ownerId,
      type: "trip",
      title: `Upcoming Departure: ${trip.title}`,
      message: `${trip.recordCode} (${trip.origin} → ${trip.destination}) starts soon. Review your Ticket Vault and Quick Ride Hub.`,
      linkUrl: `/trips/${trip.id}`,
    });
    departureRemindersSent++;
  }

  // 1b. Departure reminders for confirmed Multimodal Bookings departing within 48 hours
  const upcomingBookings = await prisma.booking.findMany({
    where: {
      status: { in: ["confirmed", "active"] },
      OR: [{ reminderSentForDate: null }, { reminderSentForDate: { not: todayKey } }],
      segments: {
        some: {
          segmentOrder: 1,
          scheduledDepartAt: { gte: now, lte: in48Hours },
        },
      },
    },
    take: 50,
  });

  let bookingRemindersSent = 0;
  for (const bk of upcomingBookings) {
    await prisma.booking.update({
      where: { id: bk.id },
      data: { reminderSentForDate: todayKey },
    });
    await createNotification({
      userId: bk.userId,
      type: "trip",
      title: `Upcoming Multimodal Booking: ${bk.bookingCode}`,
      message: `${bk.originAddress} → ${bk.destinationAddress} departs within 48h. Save your QR boarding passes offline before leaving.`,
      linkUrl: `/live/${bk.id}`,
    });
    bookingRemindersSent++;
  }

  // 2. Pending expense reminders older than 48h -> notify active Managers & Admins
  const olderThan48h = new Date(now.getTime() - 48 * 60 * 60 * 1000);
  const staleExpensesCount = await prisma.expense.count({
    where: {
      deletedAt: null,
      approvalStatus: "pending",
      createdAt: { lte: olderThan48h },
    },
  });

  let managerAlertsSent = 0;
  if (staleExpensesCount > 0) {
    const reviewers = await prisma.user.findMany({
      where: {
        isActive: true,
        role: { in: ["super_admin", "administrator", "manager"] },
      },
      select: { id: true },
      take: 25,
    });
    for (const r of reviewers) {
      await createNotification({
        userId: r.id,
        type: "approval",
        title: `${staleExpensesCount} Pending Expense(s) Awaiting Review`,
        message: `You have ${staleExpensesCount} expense claim(s) waiting for approval for more than 48 hours.`,
        linkUrl: "/approvals",
      });
      managerAlertsSent++;
    }
  }

  await logAudit({
    actorId,
    action: "CRON_REMINDERS",
    entityType: "System",
    summary: `Ran reminders: ${departureRemindersSent} trip(s), ${bookingRemindersSent} booking(s), ${managerAlertsSent} approval alert(s)`,
  });

  return {
    ok: true,
    runDate: todayKey,
    departureRemindersSent,
    bookingRemindersSent,
    staleExpensesCount,
    managerAlertsSent,
  };
}

export async function POST(req: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.get("authorization") || "";

  if (cronSecret && verifyBearerSecret(authHeader, cronSecret)) {
    const result = await runReminders(null);
    return NextResponse.json(result);
  }

  const user = await getCurrentUser();
  if (user && hasPermission(user.role, "settings:manage")) {
    const result = await runReminders(user.id);
    return NextResponse.json(result);
  }

  return NextResponse.json({ error: "Unauthorized cron trigger" }, { status: 401 });
}
