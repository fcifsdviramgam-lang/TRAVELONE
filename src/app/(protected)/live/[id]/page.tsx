"use client";

import { useUiFeedback } from "@/components/UiFeedback";
import React, { useEffect, useState, use } from "react";
import Link from "next/link";
import { showTrackedRideHandoff } from "@/lib/providers/ride-handoff";
import { RideProviderHandoff } from "@/components/RideProviderHandoff";
import {
  ArrowLeft,
  Radio,
  AlertTriangle,
  Share2,
  ExternalLink,
  CheckCircle2,
  XCircle,
  PhoneCall,
  CalendarPlus,
  CloudSun,
} from "lucide-react";
import { formatINR, formatDateIST } from "@/lib/format";
import { TRANSPORT_MODES, type TransportMode } from "@/lib/providers/types";
import { trackerLegLabel } from "@/lib/booking/availability-display";
import type { ConnectionRiskAssessment } from "@/lib/disruption/engine";

interface BookingDetail {
  id: string;
  bookingCode: string;
  originAddress: string;
  destinationAddress: string;
  journeyCategory: string;
  connectionType: string;
  subtotalInr: number;
  taxesAndFeesInr: number;
  discountInr: number;
  totalPayableInr: number;
  promoCodeUsed?: string | null;
  status: string;
  disruptionAlert?: string | null;
  segments: {
    id: string;
    segmentOrder: number;
    mode: string;
    providerName: string;
    dataSource: string;
    providerBookingRef?: string | null;
    externalBookingUrl?: string | null;
    fromName: string;
    toName: string;
    scheduledDepartAt: string;
    scheduledArriveAt: string;
    delayMinutes: number;
    platformOrGate?: string | null;
    fareInr: number;
    cancellationPolicy?: string | null;
    status: string;
  }[];
  payments: {
    id: string;
    transactionCode: string;
    gateway: string;
    method: string;
    amountInr: number;
    gstAmountInr: number;
    status: string;
    refundAmountInr: number;
  }[];
  shareLinks: {
    id: string;
    token: string;
    allowLiveLocation: boolean;
    expiresAt: string;
  }[];
}

export default function LiveBookingDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { notify, confirmAction } = useUiFeedback();
  const [booking, setBooking] = useState<BookingDetail | null>(null);
  const [error, setError] = useState("");
  const [delaySegOrder, setDelaySegOrder] = useState(1);
  const [delayMin, setDelayMin] = useState("45");
  const [assessment, setAssessment] = useState<ConnectionRiskAssessment | null>(null);
  const [checkingDelay, setCheckingDelay] = useState(false);
  const [shareMsg, setShareMsg] = useState("");
  const [liveWeather, setLiveWeather] = useState<{ city: string; temperatureC: number | null; condition: string; advisory: string } | null>(null);
  const [proactiveMsg, setProactiveMsg] = useState<string | null>(null);

  const loadBooking = async () => {
    const res = await fetch(`/api/bookings/${id}`);
    if (!res.ok) {
      setError((await res.json()).error || "Booking not found");
      return;
    }
    const data = await res.json();
    setBooking(data.booking);
    fetch(`/api/trips/${id}/live-status`)
      .then((r) => (r.ok ? r.json() : null))
      .then((ls) => {
        if (ls?.weather) setLiveWeather(ls.weather);
        if (ls?.proactivePrompt) setProactiveMsg(ls.proactivePrompt);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadBooking();
  }, [id]);

  const checkDisruption = async (e: React.FormEvent) => {
    e.preventDefault();
    setCheckingDelay(true);
    try {
      const res = await fetch("/api/journeys/disruption", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bookingId: id,
          segmentOrder: delaySegOrder,
          delayMinutes: Number(delayMin),
        }),
      });
      if (res.ok) {
        const d = await res.json();
        setAssessment(d.assessment);
        loadBooking();
      }
    } finally {
      setCheckingDelay(false);
    }
  };

  const updateSegmentStatus = async (segmentId: string, segmentStatus: string) => {
    await fetch(`/api/bookings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ segmentId, segmentStatus }),
    });
    loadBooking();
  };

  const cancelBooking = async () => {
    if (!(await confirmAction({ title: "Cancel Booking", message: "Cancel this booking? Partner seats will be released automatically.", confirmLabel: "Cancel Booking", danger: true }))) return;
    const res = await fetch(`/api/bookings/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "cancelled" }),
    });
    if (!res.ok) notify((await res.json()).error || "Unable to cancel booking", "error");
    else notify("Booking cancelled.", "success");
    loadBooking();
  };

  const createShareLink = async (allowLiveLocation: boolean) => {
    const res = await fetch(`/api/bookings/${id}/share`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ allowLiveLocation, expiresInHours: 24 }),
    });
    if (res.ok) {
      const { shareLink } = await res.json();
      const fullUrl = `${window.location.origin}/share/${shareLink.token}`;
      try {
        await navigator.clipboard.writeText(fullUrl);
        setShareMsg(`Copied family share link (expires in 24h): ${fullUrl}`);
      } catch {
        setShareMsg(`Created family share link: ${fullUrl}`);
      }
      loadBooking();
    }
  };

  const revokeShareLinks = async () => {
    await fetch(`/api/bookings/${id}/share`, { method: "DELETE" });
    setShareMsg("All active share links revoked.");
    loadBooking();
  };

  if (error) return <div className="p-4 rounded-xl bg-red-50 text-red-700 text-sm">{error}</div>;
  if (!booking) return <div className="h-40 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/live" className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline mb-2">
          <ArrowLeft className="w-3.5 h-3.5" /> All Live Journeys
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Radio className="w-5 h-5 text-blue-600" /> {booking.bookingCode} — Live Trip Tracker
            </h1>
            <p className="text-sm text-slate-500">
              {booking.originAddress} → {booking.destinationAddress} •{" "}
              <strong>{booking.status === "confirmed"
                ? "Itinerary saved · verify reservations below"
                : booking.status.replaceAll("_", " ")}</strong> •{" "}
              {booking.connectionType === "protected" ? "Direct / Protected" : "Self-Transfer"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => createShareLink(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 cos-input text-xs font-medium"
            >
              <Share2 className="w-3.5 h-3.5" /> Share w/ Family (24h)
            </button>
            <a
              href={`/api/bookings/${booking.id}/tickets?format=ics`}
              className="cos-btn-secondary px-3 py-2 text-xs"
            >
              <CalendarPlus className="w-3.5 h-3.5" /> Calendar (.ics)
            </a>
            <Link
              href={`/live/${booking.id}/invoice`}
              className="cos-btn-secondary px-3 py-2 text-xs"
            >
              GST Invoice / Print
            </Link>
            {booking.status !== "cancelled" && booking.status !== "partial_failure" && (
              <button
                onClick={cancelBooking}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-red-600 text-white text-xs font-medium"
              >
                <XCircle className="w-3.5 h-3.5" /> Cancel &amp; Refund
              </button>
            )}
          </div>
        </div>
      </div>

      {shareMsg && (
        <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-xs text-blue-800 dark:text-blue-200 flex flex-wrap justify-between gap-2">
          <span className="break-all">{shareMsg}</span>
          <button onClick={revokeShareLinks} className="underline font-bold">
            Revoke All Links
          </button>
        </div>
      )}

      {liveWeather && liveWeather.temperatureC !== null && (
        <div className="px-4 py-2.5 rounded-2xl bg-blue-50/90 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-xs text-blue-900 dark:text-blue-200 flex items-center gap-2">
          <CloudSun className="w-4 h-4 text-[#0066FF] shrink-0" />
          <span>
            <strong>{liveWeather.city} Live Weather:</strong> {liveWeather.temperatureC}°C •{" "}
            {liveWeather.condition} — {liveWeather.advisory}
          </span>
        </div>
      )}
      {proactiveMsg && (
        <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 text-xs text-amber-900 dark:text-amber-200">
          <strong>TravelOne AI Live Assistant:</strong> {proactiveMsg}
        </div>
      )}
      {booking.disruptionAlert && (
        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{booking.disruptionAlert}</span>
        </div>
      )}

      {/* Segment Progress Cards */}
      <div className="p-5 cos-card space-y-3">
        <h2 className="font-semibold text-sm">Connected Journey Segments</h2>
        {booking.segments.map((s) => (
          <div
            key={s.id}
            className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs"
          >
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="px-2 py-0.5 rounded text-white font-bold uppercase text-[10px]"
                  style={{
                    backgroundColor: TRANSPORT_MODES[s.mode as TransportMode]?.color || "#2563eb",
                  }}
                >
                  Seg #{s.segmentOrder} • {TRANSPORT_MODES[s.mode as TransportMode]?.shortLabel || s.mode}
                </span>
                <span className="font-semibold text-sm">{s.providerName}</span>
                {s.providerBookingRef && (
                  <span className="font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                    {s.dataSource === "demo_adapter" || /^SBX-/i.test(s.providerBookingRef) ? "Demo ref" : "Recorded ref"}: {s.providerBookingRef}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 uppercase text-[10px] font-bold">
                  {trackerLegLabel(s)}
                </span>
              </div>
              <p>
                {s.fromName} → {s.toName}
                {s.platformOrGate ? ` • ${s.platformOrGate}` : ""}
                {s.delayMinutes > 0 ? ` • Delayed +${s.delayMinutes}m` : ""}
              </p>
              <p className="text-[11px] text-slate-500">
                Fare: {formatINR(s.fareInr)} • {s.cancellationPolicy}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!showTrackedRideHandoff(s) && s.externalBookingUrl && (
                <a
                  href={s.externalBookingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 font-medium"
                >
                  Provider App <ExternalLink className="w-3 h-3" />
                </a>
              )}
              {s.status === "confirmed" && (
                <button
                  onClick={() => updateSegmentStatus(s.id, "active")}
                  className="px-2.5 py-1 rounded bg-blue-600 text-white font-medium"
                >
                  Start Leg
                </button>
              )}
              {s.status === "active" && (
                <button
                  onClick={() => updateSegmentStatus(s.id, "completed")}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 text-white font-medium"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Complete Leg
                </button>
              )}
            </div>
            {showTrackedRideHandoff(s) && <RideProviderHandoff {...s} />}
          </div>
        ))}
      </div>

      {/* Smart Connection Management & Disruption Engine */}
      <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-900 space-y-4">
        <div>
          <h2 className="font-bold text-sm flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600" /> Smart Connection Management &amp; Delay Recovery
          </h2>
          <p className="text-xs text-slate-500">
            Report or simulate a delay on any segment to evaluate missed-connection risk and calculate replacement routes.
          </p>
        </div>

        <form onSubmit={checkDisruption} className="flex flex-wrap items-end gap-3 text-xs">
          <div>
            <label className="block font-medium mb-1">Delayed Segment</label>
            <select
              value={delaySegOrder}
              onChange={(e) => setDelaySegOrder(Number(e.target.value))}
              className="px-3 py-2 cos-input"
            >
              {booking.segments.map((s) => (
                <option key={s.id} value={s.segmentOrder}>
                  Seg #{s.segmentOrder}: {s.mode} ({s.fromName} → {s.toName})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-medium mb-1">Delay (Minutes)</label>
            <input
              type="number"
              min={0}
              max={600}
              value={delayMin}
              onChange={(e) => setDelayMin(e.target.value)}
              className="w-28 px-3 py-2 cos-input"
            />
          </div>
          <button
            type="submit"
            disabled={checkingDelay}
            className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-semibold"
          >
            {checkingDelay ? "Evaluating..." : "Check Connection Risk"}
          </button>
        </form>

        {assessment && (
          <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div
              className={`p-3 rounded-xl font-medium ${
                assessment.riskLevel === "missed_connection"
                  ? "bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200"
                  : assessment.riskLevel === "tight"
                  ? "bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200"
                  : "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200"
              }`}
            >
              {assessment.explanation}
            </div>

            {assessment.alternativeOptions.length > 0 && (
              <div className="space-y-2">
                <p className="font-semibold">
                  Recommended Replacement Connections (Requires Explicit User Approval):
                </p>
                {assessment.alternativeOptions.map((alt) => (
                  <div
                    key={alt.id}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-semibold">
                        [{alt.category}] {alt.modesUsed.join(" → ")} ({alt.totalDurationMin} min)
                      </p>
                      <p className="text-slate-500">{alt.explanation}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-blue-600">
                        +{formatINR(alt.additionalCostInr)}
                      </span>
                      <Link
                        href={`/plan?origin=${encodeURIComponent(
                          booking.segments[0]?.toName || booking.originAddress
                        )}&destination=${encodeURIComponent(booking.destinationAddress)}&replaceBooking=${booking.bookingCode}`}
                        className="px-3 py-1.5 cos-btn-primary font-medium"
                      >
                        Review &amp; Approve
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Payment Receipt & Emergency Contacts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
        <div className="p-5 cos-card space-y-2">
          <h3 className="font-semibold text-sm">Payment &amp; GST Receipt</h3>
          <div className="flex justify-between">
            <span>Segment Subtotal</span>
            <span>{formatINR(booking.subtotalInr)}</span>
          </div>
          <div className="flex justify-between">
            <span>Convenience Fee + GST</span>
            <span>{formatINR(booking.taxesAndFeesInr)}</span>
          </div>
          {booking.discountInr > 0 && (
            <div className="flex justify-between text-emerald-600">
              <span>Promo ({booking.promoCodeUsed})</span>
              <span>-{formatINR(booking.discountInr)}</span>
            </div>
          )}
          <div className="flex justify-between font-bold text-sm pt-2 border-t border-slate-200 dark:border-slate-800">
            <span>Total Paid</span>
            <span>{formatINR(booking.totalPayableInr)}</span>
          </div>
          {booking.payments[0] && (
            <p className="text-[11px] text-slate-500 pt-1">
              Txn: {booking.payments[0].transactionCode} • {booking.payments[0].gateway.toUpperCase()} (
              {booking.payments[0].method.toUpperCase()}) • Status: {booking.payments[0].status.toUpperCase()}
            </p>
          )}
        </div>

        <div className="p-5 cos-card space-y-2">
          <h3 className="font-semibold text-sm flex items-center gap-1.5">
            <PhoneCall className="w-4 h-4 text-red-600" /> India Emergency &amp; Travel Helplines
          </h3>
          <p>National Emergency: <strong>112</strong> • Railway Helpline (RailMadad): <strong>139</strong></p>
          <p>Highway Helpline: <strong>1033</strong> • Women Helpline: <strong>1091</strong></p>
          <p className="pt-1">
            Need TravelOne help?{" "}
            <Link href="/support" className="text-blue-600 underline font-semibold">
              Open Support Desk
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
