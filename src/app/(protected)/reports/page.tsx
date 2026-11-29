"use client";

import React, { useEffect, useState } from "react";
import * as XLSX from "xlsx";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  AreaChart,
  Area,
  Legend,
} from "recharts";
import { FileSpreadsheet, Printer, Filter } from "lucide-react";
import { formatINR, formatDateIST } from "@/lib/format";
import { useLanguage } from "@/components/LanguageContext";

interface ReportPayload {
  branding: {
    appName: string;
    organizationName: string;
    reportHeader: string;
    reportFooter: string;
  };
  summary: {
    tripCount: number;
    expenseCount: number;
    totalBudget: number;
    totalSpend: number;
    variance: number;
  };
  spendByCategory: { name: string; value: number }[];
  monthlyTrend: { month: string; spend: number }[];
  budgetVsActual: { name: string; title: string; budget: number; actual: number }[];
  expenses: {
    recordCode: string;
    date: string;
    category: string;
    vendor: string;
    trip: string;
    amountInr: number;
    status: string;
  }[];
}

const CHART_COLORS = ["#1d4ed8", "#0d9488", "#d97706", "#e11d48", "#6d28d9", "#475569"];

export default function ReportsPage() {
  const { t } = useLanguage();
  const [data, setData] = useState<ReportPayload | null>(null);
  const [loadError, setLoadError] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const loadReport = async () => {
    const params = new URLSearchParams();
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    setLoadError("");
    try {
      const res = await fetch(`/api/reports?${params.toString()}`);
      if (res.ok) setData(await res.json());
      else setLoadError((await res.json()).error || "Failed to load report data.");
    } catch {
      setLoadError("Network error while loading report.");
    }
  };

  useEffect(() => {
    loadReport();
  }, []);

  const exportExcel = () => {
    if (!data) return;
    const wb = XLSX.utils.book_new();
    const expRows = data.expenses.map((e) => ({
      Code: e.recordCode,
      Date: formatDateIST(e.date),
      Trip: e.trip,
      Category: e.category,
      Vendor: e.vendor,
      "Amount (INR)": e.amountInr,
      Status: e.status,
    }));
    const wsExp = XLSX.utils.json_to_sheet(expRows);
    XLSX.utils.book_append_sheet(wb, wsExp, "Expenses");

    const wsTrips = XLSX.utils.json_to_sheet(
      data.budgetVsActual.map((t) => ({
        Code: t.name,
        Trip: t.title,
        "Budget (INR)": t.budget,
        "Actual Spend (INR)": t.actual,
        "Variance (INR)": t.budget - t.actual,
      }))
    );
    XLSX.utils.book_append_sheet(wb, wsTrips, "Budget vs Actual");

    XLSX.writeFile(wb, `travel-one-report-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  return (
    <div className="space-y-6">
      {/* A4 Print Header (visible mainly on print) */}
      <div className="hidden print:block border-b-2 border-slate-900 pb-3 mb-4">
        <h1 className="text-xl font-bold">{data?.branding.reportHeader || "Travel One Report"}</h1>
        <p className="text-xs text-slate-600">
          {data?.branding.organizationName} • Generated on {formatDateIST(new Date())} (IST)
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <h1 className="text-2xl font-bold">{t("reports")}</h1>
          <p className="text-sm text-slate-500">
            Interactive Recharts analytics, Excel (.xlsx) exports, and A4 print statements
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={exportExcel}
            disabled={!data}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4" /> Export Excel (.xlsx)
          </button>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium"
          >
            <Printer className="w-4 h-4" /> Print A4 Statement
          </button>
        </div>
      </div>

      {loadError && <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">{loadError}</div>}
      {/* Date Range Filters */}
      <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-end gap-3 no-print">
        <div>
          <label className="block text-xs font-medium mb-1">From Date</label>
          <input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium mb-1">To Date</label>
          <input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          />
        </div>
        <button
          onClick={loadReport}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
        >
          <Filter className="w-4 h-4" /> Apply Filter
        </button>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 uppercase">Trips in Range</p>
          <p className="text-xl font-bold mt-1">{data?.summary.tripCount ?? 0}</p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 uppercase">Total Budget</p>
          <p className="text-xl font-bold mt-1">{formatINR(data?.summary.totalBudget ?? 0)}</p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 uppercase">Actual Spend</p>
          <p className="text-xl font-bold mt-1">{formatINR(data?.summary.totalSpend ?? 0)}</p>
        </div>
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 uppercase">Budget Variance</p>
          <p className="text-xl font-bold mt-1">{formatINR(data?.summary.variance ?? 0)}</p>
        </div>
      </div>

      {/* Recharts Visualizations */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <h2 className="font-semibold text-sm mb-4">Trip Budget vs. Actual Spend (₹)</h2>
          {!data?.budgetVsActual.length ? (
            <p className="text-xs text-slate-500 py-12 text-center">No trip records in selected range.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.budgetVsActual}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(v: number) => formatINR(v)} />
                  <Legend />
                  <Bar dataKey="budget" name="Budget" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="actual" name="Actual Spend" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <h2 className="font-semibold text-sm mb-4">Expense Distribution by Category</h2>
          {!data?.spendByCategory.length ? (
            <p className="text-xs text-slate-500 py-12 text-center">No expense records in selected range.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.spendByCategory}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={85}
                    label={({ name }) => name}
                  >
                    {data.spendByCategory.map((_, i) => (
                      <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v: number) => formatINR(v)} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>

      {/* Monthly Spend Trend */}
      <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        <h2 className="font-semibold text-sm mb-4">Monthly Spend Trend (₹)</h2>
        {!data?.monthlyTrend.length ? (
          <p className="text-xs text-slate-500 py-8 text-center">Add expenses across months to view trend curve.</p>
        ) : (
          <div className="h-60">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.monthlyTrend}>
                <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v: number) => formatINR(v)} />
                <Area type="monotone" dataKey="spend" stroke="#1d4ed8" fill="#dbeafe" />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Statement Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-semibold text-sm">
          Itemized Expense Ledger ({data?.expenses.length ?? 0} Records)
        </div>
        <table className="w-full text-xs text-left">
          <thead className="bg-slate-50 dark:bg-slate-800/60 uppercase text-slate-500">
            <tr>
              <th className="px-4 py-2.5">Code</th>
              <th className="px-4 py-2.5">Date</th>
              <th className="px-4 py-2.5">Trip</th>
              <th className="px-4 py-2.5">Category</th>
              <th className="px-4 py-2.5">Vendor</th>
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5 text-right">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {data?.expenses.map((e) => (
              <tr key={e.recordCode}>
                <td className="px-4 py-2 font-medium">{e.recordCode}</td>
                <td className="px-4 py-2">{formatDateIST(e.date)}</td>
                <td className="px-4 py-2">{e.trip}</td>
                <td className="px-4 py-2">{e.category}</td>
                <td className="px-4 py-2">{e.vendor}</td>
                <td className="px-4 py-2 capitalize">{e.status}</td>
                <td className="px-4 py-2 text-right font-semibold">{formatINR(e.amountInr)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="hidden print:block text-[10px] text-slate-500 text-center pt-4 border-t">
        {data?.branding.reportFooter}
      </p>
    </div>
  );
}
