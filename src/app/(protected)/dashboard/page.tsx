"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { formatINR, formatDateIST } from "@/lib/format";
import { useLanguage } from "@/components/LanguageContext";
import { Plus, Bot, MapPin, ReceiptIndianRupee, Clock, Radio, Route, RefreshCw } from "lucide-react";

interface DashboardData {
  stats: {
    totalTrips: number;
    activeTrips: number;
    totalBookings: number;
    activeBookings: number;
    totalBudget: number;
    totalSpend: number;
    bookingSpendInr: number;
    pendingApprovals: number;
  };
  upcomingTrips: {
    id: string;
    recordCode: string;
    title: string;
    origin: string;
    destination: string;
    startDate: string;
    endDate: string;
    status: string;
    budgetInr: number;
    actualSpendInr: number;
  }[];
  recentBookings: {
    id: string;
    bookingCode: string;
    originAddress: string;
    destinationAddress: string;
    journeyCategory: string;
    status: string;
    totalPayableInr: number;
    segmentCount: number;
    createdAt: string;
  }[];
  spendByCategory: { category: string; amount: number }[];
  recentLogs: {
    id: string;
    action: string;
    summary: string;
    actorName: string;
    createdAt: string;
  }[];
}

export default function DashboardPage() {
  const { t } = useLanguage();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadDashboard = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/dashboard");
      if (!res.ok) {
        setError("Could not load dashboard metrics. Please try again.");
      } else {
        setData(await res.json());
      }
    } catch {
      setError("Network error while loading dashboard.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-red-700 dark:text-red-300">{error}</p>
        <button
          onClick={loadDashboard}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold"
        >
          <RefreshCw className="w-3.5 h-3.5" /> {t("retry")}
        </button>
      </div>
    );
  }

  const stats = data?.stats ?? {
    totalTrips: 0,
    activeTrips: 0,
    totalBookings: 0,
    activeBookings: 0,
    totalBudget: 0,
    totalSpend: 0,
    bookingSpendInr: 0,
    pendingApprovals: 0,
  };

  const maxCat = Math.max(...(data?.spendByCategory.map((c) => c.amount) || [1]), 1);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 dark:text-white">{t("dashboard")}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Live database overview (INR • IST • DD/MM/YYYY)
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/plan"
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
          >
            <Route className="w-4 h-4" /> {t("planJourney")}
          </Link>
          <Link
            href="/trips"
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium"
          >
            <Plus className="w-4 h-4" /> {t("newTrip")}
          </Link>
          <Link
            href="/ai"
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium"
          >
            <Bot className="w-4 h-4" /> {t("aiAssistant")}
          </Link>
        </div>
      </div>

      {/* Exact Database KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs font-medium text-slate-500 uppercase">{t("liveBookings")}</p>
          <p className="mt-2 text-2xl font-bold">{stats.totalBookings}</p>
          <p className="text-xs text-slate-500 mt-1">
            {stats.activeBookings} active • {formatINR(stats.bookingSpendInr)}
          </p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs font-medium text-slate-500 uppercase">{t("totalTrips")}</p>
          <p className="mt-2 text-2xl font-bold">{stats.totalTrips}</p>
          <p className="text-xs text-slate-500 mt-1">{stats.activeTrips} active or planned</p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs font-medium text-slate-500 uppercase">{t("plannedBudget")}</p>
          <p className="mt-2 text-2xl font-bold">{formatINR(stats.totalBudget)}</p>
          <p className="text-xs text-slate-500 mt-1">Exact aggregate across trips</p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs font-medium text-slate-500 uppercase">{t("actualSpend")}</p>
          <p className="mt-2 text-2xl font-bold">{formatINR(stats.totalSpend)}</p>
          <p className="text-xs text-slate-500 mt-1">Logged in Expenses</p>
        </div>
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs font-medium text-slate-500 uppercase">{t("pendingApprovals")}</p>
          <p className="mt-2 text-2xl font-bold">{stats.pendingApprovals}</p>
          <p className="text-xs text-slate-500 mt-1">Expenses awaiting review</p>
        </div>
      </div>

      {/* Recent Multimodal Bookings */}
      <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold flex items-center gap-2">
            <Radio className="w-4 h-4 text-blue-600" /> {t("recentBookings")}
          </h2>
          <Link href="/live" className="text-xs text-blue-600 font-medium hover:underline">
            View all
          </Link>
        </div>
        {!data?.recentBookings?.length ? (
          <p className="text-sm text-slate-500 py-4 text-center">
            No multimodal bookings yet. Plan a door-to-door journey to track live segments here.
          </p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {data.recentBookings.map((b) => (
              <Link
                key={b.id}
                href={`/live/${b.id}`}
                className="py-3 flex flex-wrap items-center justify-between gap-2 hover:opacity-80"
              >
                <div>
                  <p className="text-sm font-semibold">
                    {b.bookingCode} — {b.originAddress} → {b.destinationAddress}
                  </p>
                  <p className="text-xs text-slate-500">
                    {b.journeyCategory} • {b.segmentCount} segments • {formatDateIST(b.createdAt)}
                  </p>
                </div>
                <div className="text-right">
                  <span className="inline-block px-2 py-0.5 text-[11px] rounded-full bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-semibold uppercase">
                    {b.status.replace("_", " ")}
                  </span>
                  <p className="text-xs font-bold mt-1">{formatINR(b.totalPayableInr)}</p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold flex items-center gap-2">
              <MapPin className="w-4 h-4 text-blue-600" /> {t("tripsOverview")}
            </h2>
            <Link href="/trips" className="text-xs text-blue-600 font-medium hover:underline">
              View all
            </Link>
          </div>
          {!data?.upcomingTrips.length ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No trips in database yet. Create a trip or ask TravelOne AI to draft one.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {data.upcomingTrips.map((trip) => (
                <Link
                  key={trip.id}
                  href={`/trips/${trip.id}`}
                  className="py-3 flex items-center justify-between gap-3 hover:opacity-80"
                >
                  <div>
                    <p className="text-sm font-semibold">{trip.title}</p>
                    <p className="text-xs text-slate-500">
                      {trip.recordCode} • {trip.origin} → {trip.destination} •{" "}
                      {formatDateIST(trip.startDate)}
                    </p>
                  </div>
                  <div className="text-right">
                    <span className="inline-block px-2 py-0.5 text-xs rounded-full bg-slate-100 dark:bg-slate-800 font-medium capitalize">
                      {trip.status}
                    </span>
                    <p className="text-xs text-slate-500 mt-1">{formatINR(trip.budgetInr)}</p>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-semibold flex items-center gap-2">
              <ReceiptIndianRupee className="w-4 h-4 text-blue-600" /> {t("spendByCategory")}
            </h2>
            <Link href="/expenses" className="text-xs text-blue-600 font-medium hover:underline">
              Manage expenses
            </Link>
          </div>
          {!data?.spendByCategory.length ? (
            <p className="text-sm text-slate-500 py-6 text-center">
              No expenses recorded yet. Real category bars will appear as you add expenses.
            </p>
          ) : (
            <div className="space-y-3">
              {data.spendByCategory.map((item) => {
                const pct = Math.max(4, Math.round((item.amount / maxCat) * 100));
                return (
                  <div key={item.category}>
                    <div className="flex justify-between text-xs font-medium mb-1">
                      <span>{item.category}</span>
                      <span>{formatINR(item.amount)}</span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                      <div className="h-full rounded-full bg-blue-600" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <h2 className="font-semibold flex items-center gap-2 mb-4">
          <Clock className="w-4 h-4 text-blue-600" /> {t("recentActivity")}
        </h2>
        {!data?.recentLogs.length ? (
          <p className="text-sm text-slate-500">No activity recorded yet.</p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {data.recentLogs.map((log) => (
              <div key={log.id} className="py-2.5 flex flex-wrap justify-between gap-2 text-sm">
                <div>
                  <span className="inline-block mr-2 px-1.5 py-0.5 text-[11px] font-semibold rounded bg-slate-100 dark:bg-slate-800">
                    {log.action}
                  </span>
                  <span>{log.summary}</span>
                </div>
                <span className="text-xs text-slate-500">
                  {log.actorName} • {formatDateIST(log.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
