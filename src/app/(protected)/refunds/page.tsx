"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { RotateCcw, XCircle, ReceiptIndianRupee, CheckCircle2 } from "lucide-react";
import { formatINR, formatDateIST } from "@/lib/format";
import { useUiFeedback } from "@/components/UiFeedback";

interface RefundsPayload {
  cancellations: {
    id: string;
    cancellationCode: string;
    scope: string;
    reason: string | null;
    nonRefundableInr: number;
    eligibleRefundInr: number;
    status: string;
    createdAt: string;
    booking: {
      id: string;
      bookingCode: string;
      originAddress: string;
      destinationAddress: string;
      lifecycleState: string;
      totalPayableInr: number;
    };
  }[];
  refunds: {
    id: string;
    refundCode: string;
    gateway: string;
    gatewayRefundId: string | null;
    amountInr: number;
    nonRefundableFeeInr: number;
    refundType: string;
    status: string;
    processedAt: string;
    booking: {
      id: string;
      bookingCode: string;
      originAddress: string;
      destinationAddress: string;
    };
  }[];
  cancellableBookings: {
    id: string;
    bookingCode: string;
    originAddress: string;
    destinationAddress: string;
    totalPayableInr: number;
    lifecycleState: string;
    createdAt: string;
  }[];
}

export default function RefundsDashboardPage() {
  const { notify, confirmAction } = useUiFeedback();
  const [data, setData] = useState<RefundsPayload | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadLedger = async () => {
    const res = await fetch("/api/bookings/refunds");
    if (res.ok) setData(await res.json());
  };

  useEffect(() => {
    loadLedger();
  }, []);

  const cancelBooking = async (bookingId: string, bookingCode: string) => {
    const ok = await confirmAction({
      title: `Cancel Booking ${bookingCode}`,
      message:
        "Cancel all active segments on this booking? Non-refundable provider fees (if any) will be clearly disclosed before refund processing.",
      confirmLabel: "Cancel Booking",
      danger: true,
    });
    if (!ok) return;

    setBusyId(bookingId);
    try {
      const res = await fetch(`/api/bookings/${bookingId}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: "Cancelled from Refunds Dashboard" }),
      });
      const json = await res.json();
      if (!res.ok) {
        notify(json.error || "Cancellation failed", "error");
      } else {
        notify(
          `Cancelled ${bookingCode}. Eligible refund: ${formatINR(json.cancellation.eligibleRefundInr)} (Non-refundable: ${formatINR(json.cancellation.nonRefundableInr)}).`,
          "success"
        );
        loadLedger();
      }
    } finally {
      setBusyId(null);
    }
  };

  const initiateRefund = async (bookingId: string, cancellationCode: string) => {
    setBusyId(bookingId);
    try {
      const res = await fetch(`/api/bookings/${bookingId}/refund`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: `Settling ${cancellationCode}` }),
      });
      const json = await res.json();
      if (!res.ok) {
        notify(json.error || "Refund initiation failed", "error");
      } else {
        notify(
          `Refund ${json.refund.refundCode} processed (${formatINR(json.refund.amountInr)}).`,
          "success"
        );
        loadLedger();
      }
    } finally {
      setBusyId(null);
    }
  };

  if (!data) {
    return <div className="h-44 rounded-[26px] bg-slate-200/70 dark:bg-slate-800/70 animate-pulse" />;
  }

  const totalRefunded = data.refunds.reduce((s, r) => s + r.amountInr, 0);

  return (
    <div className="space-y-6 cos-page-enter">
      <div>
        <h1 className="text-2xl font-extrabold flex items-center gap-2">
          <RotateCcw className="w-6 h-6 cos-accent-text" /> Cancellations &amp; Refunds Dashboard
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Manage cancellations, view disclosed provider fees, and track full or partial gateway refunds
        </p>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 cos-stagger">
        <div className="cos-card p-5">
          <p className="text-xs font-semibold text-slate-500 uppercase">Active Cancellable Bookings</p>
          <p className="text-2xl font-extrabold tabular-nums mt-1">
            {data.cancellableBookings.length}
          </p>
        </div>
        <div className="cos-card p-5">
          <p className="text-xs font-semibold text-slate-500 uppercase">Cancellation Records</p>
          <p className="text-2xl font-extrabold tabular-nums mt-1">{data.cancellations.length}</p>
        </div>
        <div className="cos-card p-5">
          <p className="text-xs font-semibold text-slate-500 uppercase">Total Refunded</p>
          <p className="text-2xl font-extrabold tabular-nums text-emerald-600 mt-1">
            {formatINR(totalRefunded)}
          </p>
        </div>
      </div>

      {/* Active Bookings Eligible for Cancellation */}
      <div className="cos-card p-5 space-y-3">
        <h2 className="font-bold text-sm flex items-center gap-2">
          <XCircle className="w-4 h-4 text-rose-500" /> Active Bookings ({data.cancellableBookings.length})
        </h2>
        {!data.cancellableBookings.length ? (
          <p className="text-xs text-slate-500 py-3">No active cancellable bookings.</p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {data.cancellableBookings.map((b) => (
              <div key={b.id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <Link href={`/live/${b.id}`} className="font-bold cos-accent-text hover:underline">
                    {b.bookingCode} — {b.originAddress} → {b.destinationAddress}
                  </Link>
                  <p className="text-slate-500">
                    {formatDateIST(b.createdAt)} • {formatINR(b.totalPayableInr)} • {b.lifecycleState}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyId === b.id}
                  onClick={() => cancelBooking(b.id, b.bookingCode)}
                  className="cos-btn-secondary px-3.5 py-1.5 text-xs text-rose-600"
                >
                  Cancel Booking
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Cancellations & Pending Refunds */}
        <div className="cos-card p-5 space-y-3">
          <h2 className="font-bold text-sm">Cancellation Ledger ({data.cancellations.length})</h2>
          {!data.cancellations.length ? (
            <p className="text-xs text-slate-500 py-4 text-center">No cancellations recorded.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {data.cancellations.map((c) => (
                <div key={c.id} className="py-3 space-y-1.5">
                  <div className="flex justify-between items-center">
                    <span className="font-bold">
                      {c.cancellationCode} ({c.booking.bookingCode})
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-bold uppercase">
                      {c.status}
                    </span>
                  </div>
                  <p className="text-slate-500">
                    {c.booking.originAddress} → {c.booking.destinationAddress}
                  </p>
                  <div className="flex flex-wrap justify-between items-center gap-2 pt-1">
                    <span>
                      Eligible: <strong className="text-emerald-600">{formatINR(c.eligibleRefundInr)}</strong> •
                      Non-refundable fee: <strong>{formatINR(c.nonRefundableInr)}</strong>
                    </span>
                    {c.status === "cancelled" && (
                      <button
                        type="button"
                        disabled={busyId === c.booking.id}
                        onClick={() => initiateRefund(c.booking.id, c.cancellationCode)}
                        className="cos-btn-primary px-3 py-1 text-[11px]"
                      >
                        Initiate Refund
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Processed Refunds */}
        <div className="cos-card p-5 space-y-3">
          <h2 className="font-bold text-sm flex items-center gap-2">
            <ReceiptIndianRupee className="w-4 h-4 text-emerald-600" /> Processed Refunds (
            {data.refunds.length})
          </h2>
          {!data.refunds.length ? (
            <p className="text-xs text-slate-500 py-4 text-center">No refunds processed yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {data.refunds.map((r) => (
                <div key={r.id} className="py-3 flex justify-between items-start gap-2">
                  <div>
                    <p className="font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      {r.refundCode} ({r.booking.bookingCode})
                    </p>
                    <p className="text-slate-500">
                      {r.gateway.toUpperCase()} • {r.gatewayRefundId || "Processed"} •{" "}
                      {formatDateIST(r.processedAt)}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Type: {r.refundType} • Non-refundable disclosed: {formatINR(r.nonRefundableFeeInr)}
                    </p>
                  </div>
                  <span className="font-extrabold text-emerald-600 tabular-nums">
                    {formatINR(r.amountInr)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
