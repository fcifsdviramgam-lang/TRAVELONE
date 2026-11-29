"use client";

import { useUiFeedback } from "@/components/UiFeedback";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import { CheckCircle2, XCircle, MapPin, ReceiptIndianRupee } from "lucide-react";
import { formatINR, formatDateIST } from "@/lib/format";

interface PendingTrip {
  id: string;
  recordCode: string;
  title: string;
  origin: string;
  destination: string;
  startDate: string;
  endDate: string;
  budgetInr: number;
  owner: { fullName: string; department: string };
}

interface PendingExpense {
  id: string;
  recordCode: string;
  category: string;
  vendorName?: string | null;
  expenseDate: string;
  amountInr: number;
  user: { fullName: string; department: string };
  trip?: { recordCode: string; title: string } | null;
}

export default function ApprovalsPage() {
  const { notify } = useUiFeedback();
  const [trips, setTrips] = useState<PendingTrip[]>([]);
  const [expenses, setExpenses] = useState<PendingExpense[]>([]);
  const [remarksMap, setRemarksMap] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const loadQueue = async () => {
    const res = await fetch("/api/approvals");
    if (!res.ok) {
      setError((await res.json()).error || "Access denied");
      setLoading(false);
      return;
    }
    const data = await res.json();
    setTrips(data.trips || []);
    setExpenses(data.expenses || []);
    setLoading(false);
  };

  useEffect(() => {
    loadQueue();
  }, []);

  const decide = async (
    entityType: "trip" | "expense",
    id: string,
    decision: "approve" | "reject"
  ) => {
    const res = await fetch("/api/approvals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        entityType,
        id,
        decision,
        remarks: remarksMap[id] || "",
      }),
    });
    if (res.ok) loadQueue();
    else notify((await res.json()).error || "Action failed", "error");
  };

  if (error) {
    return (
      <div className="p-6 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
        {error}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <CheckCircle2 className="w-6 h-6 text-blue-600" /> Approvals Inbox
        </h1>
        <p className="text-sm text-slate-500">
          Review planned trips and pending expense claims from one unified queue
        </p>
      </div>

      {loading ? (
        <div className="h-32 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Pending Trips */}
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="font-semibold text-sm flex items-center gap-2">
              <MapPin className="w-4 h-4 text-blue-600" /> Trips Awaiting Approval ({trips.length})
            </h2>
            {!trips.length ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                No planned trips pending approval.
              </p>
            ) : (
              <div className="space-y-3">
                {trips.map((t) => (
                  <div
                    key={t.id}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5"
                  >
                    <div className="flex justify-between gap-2">
                      <div>
                        <Link
                          href={`/trips/${t.id}`}
                          className="font-semibold text-sm text-blue-600 hover:underline"
                        >
                          {t.title} ({t.recordCode})
                        </Link>
                        <p className="text-xs text-slate-500">
                          {t.origin} → {t.destination} • {formatDateIST(t.startDate)} –{" "}
                          {formatDateIST(t.endDate)}
                        </p>
                        <p className="text-xs text-slate-500">
                          Requested by {t.owner.fullName} ({t.owner.department})
                        </p>
                      </div>
                      <span className="font-bold text-sm whitespace-nowrap">
                        {formatINR(t.budgetInr)}
                      </span>
                    </div>
                    <input
                      value={remarksMap[t.id] || ""}
                      onChange={(e) => setRemarksMap({ ...remarksMap, [t.id]: e.target.value })}
                      placeholder="Optional approval remark..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                    <div className="flex gap-2">
                      <button
                        onClick={() => decide("trip", t.id, "approve")}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                      </button>
                      <button
                        onClick={() => decide("trip", t.id, "reject")}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Pending Expenses */}
          <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
            <h2 className="font-semibold text-sm flex items-center gap-2">
              <ReceiptIndianRupee className="w-4 h-4 text-emerald-600" /> Expenses Awaiting Review (
              {expenses.length})
            </h2>
            {!expenses.length ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                No pending expense claims.
              </p>
            ) : (
              <div className="space-y-3">
                {expenses.map((e) => (
                  <div
                    key={e.id}
                    className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2.5"
                  >
                    <div className="flex justify-between gap-2">
                      <div>
                        <p className="font-semibold text-sm">
                          {e.category} • {e.vendorName || "Expense"} ({e.recordCode})
                        </p>
                        <p className="text-xs text-slate-500">
                          {formatDateIST(e.expenseDate)}
                          {e.trip ? ` • Trip ${e.trip.recordCode}` : ""}
                        </p>
                        <p className="text-xs text-slate-500">
                          Submitted by {e.user.fullName} ({e.user.department})
                        </p>
                      </div>
                      <span className="font-bold text-sm whitespace-nowrap">
                        {formatINR(e.amountInr)}
                      </span>
                    </div>
                    <input
                      value={remarksMap[e.id] || ""}
                      onChange={(ev) => setRemarksMap({ ...remarksMap, [e.id]: ev.target.value })}
                      placeholder="Optional remark..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                    <div className="flex gap-2">
                      <button
                        onClick={() => decide("expense", e.id, "approve")}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Approve
                      </button>
                      <button
                        onClick={() => decide("expense", e.id, "reject")}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-medium"
                      >
                        <XCircle className="w-3.5 h-3.5" /> Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
