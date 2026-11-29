import { assertModuleEnabled } from "@/lib/module-guard";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { getAppSettings } from "@/lib/settings";

export async function GET(req: Request) {
  const modErr = await assertModuleEnabled("reports");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "reports:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const from = searchParams.get("from");
  const to = searchParams.get("to");
  const elevated = isElevatedRole(user.role);

  const dateFilter =
    from || to
      ? {
          ...(from ? { gte: new Date(from) } : {}),
          ...(to ? { lte: new Date(`${to}T23:59:59.999Z`) } : {}),
        }
      : undefined;

  const [trips, expenses, settings] = await Promise.all([
    prisma.trip.findMany({
      where: {
        deletedAt: null,
        ...(elevated ? {} : { ownerId: user.id }),
        ...(dateFilter ? { startDate: dateFilter } : {}),
      },
      orderBy: { startDate: "asc" },
    }),
    prisma.expense.findMany({
      where: {
        deletedAt: null,
        ...(elevated ? {} : { userId: user.id }),
        ...(dateFilter ? { expenseDate: dateFilter } : {}),
      },
      include: { trip: { select: { recordCode: true, title: true } } },
      orderBy: { expenseDate: "asc" },
    }),
    getAppSettings(),
  ]);

  // 1. Category breakdown
  const catMap: Record<string, number> = {};
  const monthMap: Record<string, number> = {};
  for (const e of expenses) {
    const amt = Number(e.amountInr);
    catMap[e.category] = (catMap[e.category] || 0) + amt;
    const ym = e.expenseDate.toISOString().slice(0, 7);
    monthMap[ym] = (monthMap[ym] || 0) + amt;
  }

  const spendByCategory = Object.entries(catMap).map(([name, value]) => ({
    name,
    value,
  }));

  const monthlyTrend = Object.entries(monthMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, spend]) => ({ month, spend }));

  const budgetVsActual = trips.slice(0, 12).map((t) => ({
    name: t.recordCode,
    title: t.title,
    budget: Number(t.budgetInr),
    actual: Number(t.actualSpendInr),
  }));

  const totalBudget = trips.reduce((s, t) => s + Number(t.budgetInr), 0);
  const totalSpend = expenses.reduce((s, e) => s + Number(e.amountInr), 0);

  return NextResponse.json({
    branding: settings.organization,
    summary: {
      tripCount: trips.length,
      expenseCount: expenses.length,
      totalBudget,
      totalSpend,
      variance: totalBudget - totalSpend,
    },
    spendByCategory,
    monthlyTrend,
    budgetVsActual,
    expenses: expenses.map((e) => ({
      recordCode: e.recordCode,
      date: e.expenseDate,
      category: e.category,
      vendor: e.vendorName || "-",
      trip: e.trip?.recordCode || "-",
      amountInr: Number(e.amountInr),
      status: e.approvalStatus,
    })),
  });
}
