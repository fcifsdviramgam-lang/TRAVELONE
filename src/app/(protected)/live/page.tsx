"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Radio, ArrowRight, AlertTriangle, Plus } from "lucide-react";
import { formatINR, formatDateIST } from "@/lib/format";
import { useLanguage } from "@/components/LanguageContext";

interface BookingRow {
  id: string;
  bookingCode: string;
  originAddress: string;
  destinationAddress: string;
  journeyCategory: string;
  connectionType: string;
  totalPayableInr: number;
  status: string;
  disruptionAlert?: string | null;
  createdAt: string;
  segments: { id: string; mode: string; status: string }[];
}

export default function LiveBookingsListPage() {
  const { t } = useLanguage();
  const [bookings, setBookings] = useState<BookingRow[]>([]);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch("/api/bookings")
      .then(async (r) => {
        if (!r.ok) {
          setLoadError("Could not load your bookings. Please refresh.");
          return { bookings: [] };
        }
        return r.json();
      })
      .then((d) => setBookings(d.bookings || []))
      .catch(() => setLoadError("Network error while loading live journeys."))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Radio className="w-6 h-6 text-blue-600" /> {t("liveJourneys")}
          </h1>
          <p className="text-sm text-slate-500">
            Track active segments, test Smart Connection disruption recovery, and share live itineraries with family
          </p>
        </div>
        <Link
          href="/plan"
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
        >
          <Plus className="w-4 h-4" /> Plan &amp; Book Journey
        </Link>
      </div>

      {loadError && <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">{loadError}</div>}
      {loading ? (
        <div className="h-32 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
      ) : !bookings.length ? (
        <div className="p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3">
          <p className="text-sm text-slate-500">
            You have no multimodal bookings yet. Search a door-to-door route in Journey Planner to book and track it live.
          </p>
          <Link
            href="/plan"
            className="inline-block px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium"
          >
            Open Journey Planner
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {bookings.map((b) => (
            <Link
              key={b.id}
              href={`/live/${b.id}`}
              className="block p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 transition-colors"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm">{b.bookingCode}</span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300">
                      {b.journeyCategory}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 uppercase">
                      {b.status.replace("_", " ")}
                    </span>
                  </div>
                  <p className="text-sm font-semibold">
                    {b.originAddress} → {b.destinationAddress}
                  </p>
                  <p className="text-xs text-slate-500">
                    {b.segments.length} segment(s) • Booked {formatDateIST(b.createdAt)} •{" "}
                    {b.connectionType === "protected" ? "Direct / Protected" : "Self-Transfer"}
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <span className="font-bold text-base">{formatINR(b.totalPayableInr)}</span>
                  <ArrowRight className="w-4 h-4 text-blue-600" />
                </div>
              </div>
              {b.disruptionAlert && (
                <div className="mt-2.5 p-2 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{b.disruptionAlert}</span>
                </div>
              )}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
