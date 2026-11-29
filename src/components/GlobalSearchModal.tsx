"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Search, X, MapPin, ReceiptIndianRupee, FileText, Radio } from "lucide-react";
import { formatINR } from "@/lib/format";

interface SearchResults {
  bookings: {
    id: string;
    bookingCode: string;
    originAddress: string;
    destinationAddress: string;
    status: string;
    totalPayableInr: number;
  }[];
  trips: { id: string; recordCode: string; title: string; origin: string; destination: string; status: string }[];
  expenses: { id: string; recordCode: string; category: string; vendorName: string | null; amountInr: number }[];
  documents: { id: string; title: string; fileName: string; category: string }[];
}

export default function GlobalSearchModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<SearchResults>({
    bookings: [],
    trips: [],
    expenses: [],
    documents: [],
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setQ("");
      setResults({ bookings: [], trips: [], expenses: [], documents: [] });
      return;
    }
    const timer = setTimeout(async () => {
      if (q.trim().length < 2) {
        setResults({ bookings: [], trips: [], expenses: [], documents: [] });
        return;
      }
      setLoading(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q.trim())}`);
        if (res.ok) setResults(await res.json());
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [q, open]);

  if (!open) return null;

  const hasAny =
    (results.bookings?.length || 0) > 0 ||
    results.trips.length > 0 ||
    results.expenses.length > 0 ||
    results.documents.length > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Global Search"
      className="fixed inset-0 z-50 bg-black/50 flex items-start justify-center pt-16 p-4 no-print"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-slate-200 dark:border-slate-800">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search bookings, trips, cities, expenses, or ticket vault..."
            className="flex-1 bg-transparent text-sm outline-none text-slate-900 dark:text-white"
          />
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
            aria-label="Close search"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-96 overflow-y-auto p-3 space-y-4">
          {q.trim().length < 2 ? (
            <p className="text-xs text-slate-500 text-center py-8">
              Type at least 2 characters to search Bookings, Trips, Expenses, and Documents. Press Esc to close.
            </p>
          ) : loading ? (
            <p className="text-xs text-slate-500 text-center py-8">Searching...</p>
          ) : !hasAny ? (
            <p className="text-xs text-slate-500 text-center py-8">
              No matching records found for &ldquo;{q}&rdquo;.
            </p>
          ) : (
            <>
              {results.bookings?.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold uppercase text-slate-500 px-2 mb-1">
                    Multimodal Bookings
                  </p>
                  {results.bookings.map((b) => (
                    <Link
                      key={b.id}
                      href={`/live/${b.id}`}
                      onClick={onClose}
                      className="flex items-center justify-between px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-sm"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <Radio className="w-4 h-4 text-blue-600 shrink-0" />
                        <span className="truncate">
                          <strong>{b.bookingCode}</strong> ({b.originAddress} → {b.destinationAddress})
                        </span>
                      </span>
                      <span className="text-xs font-semibold shrink-0">{formatINR(b.totalPayableInr)}</span>
                    </Link>
                  ))}
                </div>
              )}

              {results.trips.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold uppercase text-slate-500 px-2 mb-1">
                    Trips
                  </p>
                  {results.trips.map((t) => (
                    <Link
                      key={t.id}
                      href={`/trips/${t.id}`}
                      onClick={onClose}
                      className="flex items-center justify-between px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-sm"
                    >
                      <span className="flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-blue-600" />
                        <span>
                          <strong>{t.title}</strong> ({t.origin} → {t.destination})
                        </span>
                      </span>
                      <span className="text-xs text-slate-500">{t.recordCode}</span>
                    </Link>
                  ))}
                </div>
              )}

              {results.expenses.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold uppercase text-slate-500 px-2 mb-1">
                    Expenses
                  </p>
                  {results.expenses.map((e) => (
                    <Link
                      key={e.id}
                      href="/expenses"
                      onClick={onClose}
                      className="flex items-center justify-between px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-sm"
                    >
                      <span className="flex items-center gap-2">
                        <ReceiptIndianRupee className="w-4 h-4 text-emerald-600" />
                        <span>
                          {e.category} {e.vendorName ? `• ${e.vendorName}` : ""}
                        </span>
                      </span>
                      <span className="text-xs font-semibold">{formatINR(e.amountInr)}</span>
                    </Link>
                  ))}
                </div>
              )}

              {results.documents.length > 0 && (
                <div>
                  <p className="text-[11px] font-semibold uppercase text-slate-500 px-2 mb-1">
                    Documents &amp; Tickets
                  </p>
                  {results.documents.map((d) => (
                    <Link
                      key={d.id}
                      href="/documents"
                      onClick={onClose}
                      className="flex items-center justify-between px-2.5 py-2 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-sm"
                    >
                      <span className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-amber-600" />
                        <span>{d.title}</span>
                      </span>
                      <span className="text-xs text-slate-500">{d.category}</span>
                    </Link>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
