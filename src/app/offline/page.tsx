"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { WifiOff, Ticket, Trash2, RefreshCw } from "lucide-react";
import {
  loadOfflineTicketWallet,
  clearOfflineTicketWallet,
  type OfflineTicketCard,
} from "@/lib/tickets/offline-wallet";

export default function OfflinePage() {
  const [cards, setCards] = useState<OfflineTicketCard[]>([]);

  useEffect(() => {
    setCards(loadOfflineTicketWallet());
  }, []);

  const handleClear = () => {
    clearOfflineTicketWallet();
    setCards([]);
  };

  return (
    <div className="min-h-screen p-4 sm:p-8 flex flex-col items-center justify-center">
      <div className="w-full max-w-2xl cos-glass rounded-[28px] p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center">
              <WifiOff className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold">Offline Companion Mode</h1>
              <p className="text-xs text-slate-500">
                No internet connection detected. Showing your explicitly saved offline boarding passes.
              </p>
            </div>
          </div>
          <Link href="/dashboard" className="cos-btn-primary px-4 py-2 text-xs">
            <RefreshCw className="w-3.5 h-3.5" /> Retry Connection
          </Link>
        </div>

        {!cards.length ? (
          <div className="cos-card p-6 text-center space-y-2 text-xs text-slate-500">
            <p className="font-semibold text-slate-700 dark:text-slate-200">
              No offline tickets saved on this device.
            </p>
            <p>
              TravelOne never caches private database records without consent. When online, tap &ldquo;Save Offline&rdquo; on any confirmed booking to access QR codes and PNRs with zero signal.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold flex items-center gap-1.5">
                <Ticket className="w-4 h-4 text-[#0066FF]" /> Saved Offline Bookings ({cards.length})
              </span>
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex items-center gap-1 text-red-600 font-semibold hover:underline"
              >
                <Trash2 className="w-3.5 h-3.5" /> Clear Offline Tickets
              </button>
            </div>

            {cards.map((card) => (
              <div key={card.bookingId} className="cos-card p-4 space-y-3 text-xs">
                <div className="flex justify-between items-center">
                  <p className="font-extrabold text-sm">
                    {card.bookingCode}: {card.originAddress} → {card.destinationAddress}
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {card.tickets.map((t) => (
                    <div
                      key={t.segmentOrder}
                      className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 flex items-center gap-3"
                    >
                      <img
                        src={t.qrDataUrl}
                        alt={`Offline QR ${t.segmentOrder}`}
                        className="w-16 h-16 rounded-lg bg-white p-1 border"
                      />
                      <div className="min-w-0">
                        <p className="font-bold uppercase text-[10px] text-[#0066FF]">
                          Seg #{t.segmentOrder} • {t.mode}
                        </p>
                        <p className="font-semibold truncate">{t.providerName}</p>
                        <p className="font-mono text-[11px] font-bold">
                          Ref: {t.providerBookingRef || t.status}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
