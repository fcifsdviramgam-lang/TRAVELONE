"use client";

import React, { useEffect, useState, use } from "react";
import Link from "next/link";
import { Compass, AlertTriangle } from "lucide-react";
import { TRANSPORT_MODES, type TransportMode } from "@/lib/providers/types";
import { formatDateIST } from "@/lib/format";

interface SharedPayload {
  travelerName: string;
  allowLiveLocation: boolean;
  expiresAt: string;
  booking: {
    bookingCode: string;
    originAddress: string;
    destinationAddress: string;
    status: string;
    connectionType: string;
    disruptionAlert?: string | null;
    segments: {
      segmentOrder: number;
      mode: string;
      providerName: string;
      fromName: string;
      toName: string;
      scheduledDepartAt: string;
      scheduledArriveAt: string;
      delayMinutes: number;
      platformOrGate?: string | null;
      status: string;
    }[];
  };
}

export default function SharedItineraryPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const [data, setData] = useState<SharedPayload | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/share/${token}`)
      .then(async (r) => {
        if (!r.ok) setError((await r.json()).error || "Link invalid or expired");
        else setData(await r.json());
      })
      .catch(() => setError("Unable to load shared itinerary"));
  }, [token]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 p-4 sm:p-8">
      <div className="max-w-2xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2 font-bold">
            <span className="p-1.5 rounded-lg bg-blue-600 text-white">
              <Compass className="w-4 h-4" />
            </span>
            <span>TravelOne Live Share</span>
          </Link>
          {data && (
            <span className="text-xs px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-semibold">
              {data.booking.bookingCode}
            </span>
          )}
        </div>

        {error ? (
          <div className="p-4 rounded-xl bg-red-50 text-red-700 text-sm">{error}</div>
        ) : !data ? (
          <div className="h-32 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
        ) : (
          <>
            <div>
              <p className="text-xs text-slate-500">Shared by {data.travelerName}</p>
              <h1 className="text-xl font-bold mt-0.5">
                {data.booking.originAddress} → {data.booking.destinationAddress}
              </h1>
              <p className="text-xs text-slate-500 mt-1">
                Status: <strong className="uppercase">{data.booking.status}</strong> • Link expires{" "}
                {formatDateIST(data.expiresAt)}
              </p>
            </div>

            {data.booking.disruptionAlert && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{data.booking.disruptionAlert}</span>
              </div>
            )}

            <div className="space-y-2.5">
              {data.booking.segments.map((s) => (
                <div
                  key={s.segmentOrder}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                >
                  <div className="flex justify-between font-semibold">
                    <span>
                      #{s.segmentOrder}{" "}
                      {TRANSPORT_MODES[s.mode as TransportMode]?.shortLabel || s.mode} —{" "}
                      {s.providerName}
                    </span>
                    <span className="capitalize">{s.status}</span>
                  </div>
                  <p>
                    {s.fromName} → {s.toName}
                  </p>
                  <p className="text-slate-500">
                    {s.platformOrGate ? `${s.platformOrGate} • ` : ""}
                    {s.delayMinutes > 0 ? `Delayed +${s.delayMinutes} min` : "On Schedule"}
                  </p>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
