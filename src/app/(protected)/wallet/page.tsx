"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Ticket,
  DownloadCloud,
  CalendarPlus,
  Printer,
  Navigation,
  Radio,
  Sparkles,
  CheckCircle2,
} from "lucide-react";
import { formatINR, formatDateIST } from "@/lib/format";
import { TRANSPORT_MODES, type TransportMode } from "@/lib/providers/types";
import { saveBookingToOfflineWallet } from "@/lib/tickets/offline-wallet";
import { useUiFeedback } from "@/components/UiFeedback";

interface BookingSummary {
  id: string;
  bookingCode: string;
  originAddress: string;
  destinationAddress: string;
  journeyCategory: string;
  lifecycleState: string;
  status: string;
  totalPayableInr: number;
  createdAt: string;
}

interface WalletTicket {
  segmentId: string;
  segmentOrder: number;
  mode: string;
  providerName: string;
  dataSource: string;
  providerBookingRef: string | null;
  fromName: string;
  toName: string;
  fareInr: number;
  status: string;
  cancellationPolicy: string | null;
  qrDataUrl: string;
  mapsNavigationUrl: string;
  externalBookingUrl: string | null;
}

interface MasterWalletData {
  bookingId: string;
  bookingCode: string;
  lifecycleState: string;
  originAddress: string;
  destinationAddress: string;
  totalPayableInr: number;
  disclaimer: string;
  tickets: WalletTicket[];
}

export default function TicketWalletPage() {
  const { notify } = useUiFeedback();
  const [bookings, setBookings] = useState<BookingSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [wallet, setWallet] = useState<MasterWalletData | null>(null);
  const [loadingList, setLoadingList] = useState(true);
  const [loadingTickets, setLoadingTickets] = useState(false);

  useEffect(() => {
    fetch("/api/bookings?mine=true")
      .then((r) => (r.ok ? r.json() : { bookings: [] }))
      .then((d) => {
        const list: BookingSummary[] = d.bookings || [];
        setBookings(list);
        if (list[0]?.id) setSelectedId(list[0].id);
      })
      .finally(() => setLoadingList(false));
  }, []);

  useEffect(() => {
    if (!selectedId) {
      setWallet(null);
      return;
    }
    setLoadingTickets(true);
    fetch(`/api/bookings/${selectedId}/tickets`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => setWallet(d?.masterItinerary || null))
      .finally(() => setLoadingTickets(false));
  }, [selectedId]);

  const handleSaveOffline = () => {
    if (!wallet) return;
    saveBookingToOfflineWallet({
      bookingId: wallet.bookingId,
      bookingCode: wallet.bookingCode,
      originAddress: wallet.originAddress,
      destinationAddress: wallet.destinationAddress,
      savedAt: new Date().toISOString(),
      tickets: wallet.tickets.map((t) => ({
        segmentOrder: t.segmentOrder,
        mode: t.mode,
        providerName: t.providerName,
        providerBookingRef: t.providerBookingRef,
        fromName: t.fromName,
        toName: t.toName,
        qrDataUrl: t.qrDataUrl,
        status: t.status,
      })),
    });
    notify("QR boarding passes saved for offline viewing on /offline.", "success");
  };

  return (
    <div className="space-y-6 cos-page-enter">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold flex items-center gap-2">
            <Ticket className="w-6 h-6 cos-accent-text" /> TravelOne Ticket Wallet
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            All multi-modal QR passes, PNRs, calendar exports, and offline boarding passes in one vault
          </p>
        </div>
        <Link href="/autonomous" className="cos-btn-primary px-4 py-2 text-xs">
          <Sparkles className="w-4 h-4" /> Book New Journey
        </Link>
      </div>

      {loadingList ? (
        <div className="h-44 rounded-[26px] bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
      ) : !bookings.length ? (
        <div className="cos-card p-10 text-center space-y-3">
          <p className="font-bold text-base">Your Ticket Wallet is empty</p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Once TravelOne confirms your multi-modal journey, every segment ticket, QR code, and navigation link appears here automatically.
          </p>
          <Link href="/autonomous" className="cos-btn-primary px-5 py-2.5 text-xs">
            Launch Autonomous AI Booker
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Booking Stack Selector */}
          <div className="lg:col-span-4 space-y-2.5 cos-stagger">
            {bookings.map((b) => {
              const active = b.id === selectedId;
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => setSelectedId(b.id)}
                  className={`w-full text-left cos-card p-4 border-2 transition-all ${
                    active ? "border-[var(--cos-accent)] scale-[1.01]" : "border-transparent"
                  }`}
                >
                  <div className="flex justify-between items-center gap-2 text-xs">
                    <span className="font-extrabold">{b.bookingCode}</span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-bold uppercase">
                      {b.lifecycleState || b.status}
                    </span>
                  </div>
                  <p className="font-bold text-sm mt-1 truncate">
                    {b.originAddress} → {b.destinationAddress}
                  </p>
                  <div className="flex justify-between text-[11px] text-slate-500 mt-1.5">
                    <span>{formatDateIST(b.createdAt)}</span>
                    <span className="font-bold tabular-nums">{formatINR(b.totalPayableInr)}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Active Master Ticket Passes */}
          <div className="lg:col-span-8 space-y-4">
            {loadingTickets || !wallet ? (
              <div className="h-64 rounded-[26px] bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />
            ) : (
              <div className="space-y-4 cos-pop-enter">
                <div className="cos-glass rounded-[26px] p-5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-bold uppercase cos-accent-text">
                      {wallet.bookingCode} • {wallet.lifecycleState}
                    </p>
                    <h2 className="text-lg font-extrabold">
                      {wallet.originAddress} → {wallet.destinationAddress}
                    </h2>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleSaveOffline}
                      className="cos-btn-primary px-3.5 py-2 text-xs"
                    >
                      <DownloadCloud className="w-3.5 h-3.5" /> Save Offline
                    </button>
                    <a
                      href={`/api/bookings/${wallet.bookingId}/tickets?format=ics`}
                      className="cos-btn-secondary px-3.5 py-2 text-xs"
                    >
                      <CalendarPlus className="w-3.5 h-3.5" /> Calendar (.ics)
                    </a>
                    <Link
                      href={`/live/${wallet.bookingId}/invoice`}
                      className="cos-btn-secondary px-3.5 py-2 text-xs"
                    >
                      <Printer className="w-3.5 h-3.5" /> GST Receipt
                    </Link>
                    <Link
                      href={`/live/${wallet.bookingId}`}
                      className="cos-btn-secondary px-3.5 py-2 text-xs"
                    >
                      <Radio className="w-3.5 h-3.5" /> Live Tracker
                    </Link>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 cos-stagger">
                  {wallet.tickets.map((t) => (
                    <div
                      key={t.segmentId}
                      className="cos-card p-4 flex items-center gap-4 hover:-translate-y-0.5"
                    >
                      <img
                        src={t.qrDataUrl}
                        alt={`QR pass segment ${t.segmentOrder}`}
                        className="w-24 h-24 rounded-2xl border border-slate-200 bg-white p-1.5 shrink-0"
                      />
                      <div className="min-w-0 flex-1 text-xs space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className="px-2.5 py-0.5 rounded-full text-white text-[10px] font-bold uppercase"
                            style={{
                              backgroundColor:
                                TRANSPORT_MODES[t.mode as TransportMode]?.color || "#0066FF",
                            }}
                          >
                            #{t.segmentOrder} • {t.mode}
                          </span>
                          <span className="inline-flex items-center gap-1 font-bold text-emerald-600 uppercase text-[10px]">
                            <CheckCircle2 className="w-3 h-3" /> {t.status}
                          </span>
                        </div>
                        <p className="font-bold text-sm truncate">{t.providerName}</p>
                        <p className="truncate text-slate-600 dark:text-slate-300">
                          {t.fromName} → {t.toName}
                        </p>
                        <p className="font-mono text-[11px] font-bold">
                          PNR / Ref: {t.providerBookingRef || "External"}
                        </p>
                        <div className="flex flex-wrap gap-3 pt-1">
                          <a
                            href={t.mapsNavigationUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 cos-accent-text font-semibold hover:underline"
                          >
                            <Navigation className="w-3 h-3" /> Directions
                          </a>
                          {t.externalBookingUrl && (
                            <a
                              href={t.externalBookingUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-slate-500 underline"
                            >
                              Carrier Portal
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="px-4 py-3 rounded-2xl bg-amber-50/90 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-900 dark:text-amber-200">
                  <strong>Official Ticket Notice:</strong> {wallet.disclaimer}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
