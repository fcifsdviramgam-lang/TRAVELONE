import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { createNotification } from "@/lib/notifications";
import { logAudit } from "@/lib/audit";

async function runReminders(actorId: string | null) {
  const now = new Date();
  const in48Hours = new Date(now.getTime() + 48 * 60 * 60 * 1000);
  const todayKey = now.toISOString().slice(0, 10);

  // 1. Departure reminders for trips starting within 48 hours (idempotent per day)
  const upcomingTrips = await prisma.trip.findMany({
    where: {
      deletedAt: null,
      status: { in: ["planned", "approved", "active"] },
      startDate: { gte: now, lte: in48Hours },
      OR: [
        { reminderSentForDate: null },
        { reminderSentForDate: { not: todayKey } },
      ],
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
      message: `${trip.recordCode} (${trip.origin} → ${trip.destination}) starts soon. Review your Ticket Vault and Quick Ride Hub (Uber/Ola/Rapido).`,
      linkUrl: `/trips/${trip.id}`,
    });
    departureRemindersSent++;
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
    summary: `Ran reminders: ${departureRemindersSent} departure alert(s), ${managerAlertsSent} approval alert(s)`,
  });

  return {
    ok: true,
    runDate: todayKey,
    departureRemindersSent,
    staleExpensesCount,
    managerAlertsSent,
  };
}

export async function POST(req: Request) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  const authHeader = req.headers.get("authorization") || "";

  // Allow either Bearer CRON_SECRET (for GitHub Actions / Render Cron) OR an authenticated Admin
  if (cronSecret && authHeader === `Bearer ${cronSecret}`) {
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
