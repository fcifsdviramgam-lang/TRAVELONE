"use client";

import React, { useEffect, useState, use } from "react";
import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";
import { formatINR, formatDateIST } from "@/lib/format";
import { TRANSPORT_MODES, type TransportMode } from "@/lib/providers/types";

interface InvoiceBooking {
  bookingCode: string;
  originAddress: string;
  destinationAddress: string;
  journeyCategory: string;
  connectionType: string;
  passengerCount: number;
  passengersJson: { fullName: string; ageCategory?: string }[];
  subtotalInr: number;
  taxesAndFeesInr: number;
  discountInr: number;
  totalPayableInr: number;
  promoCodeUsed?: string | null;
  status: string;
  createdAt: string;
  segments: {
    id: string;
    segmentOrder: number;
    mode: string;
    providerName: string;
    providerBookingRef?: string | null;
    fromName: string;
    toName: string;
    scheduledDepartAt: string;
    scheduledArriveAt: string;
    fareInr: number;
    status: string;
  }[];
  payments: {
    transactionCode: string;
    gateway: string;
    method: string;
    amountInr: number;
    gstAmountInr: number;
    status: string;
  }[];
}

export default function BookingInvoicePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [booking, setBooking] = useState<InvoiceBooking | null>(null);

  useEffect(() => {
    fetch(`/api/bookings/${id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setBooking(d.booking));
  }, [id]);

  if (!booking) return <div className="h-40 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />;

  const pay = booking.payments[0];
  const isDemo = booking.payments.some((p) => p.gateway === "sandbox") || booking.segments.some((s) => /^SBX-/i.test(s.providerBookingRef || ""));
  const gst = pay?.gstAmountInr ?? 0;
  const cgst = Math.round((gst / 2) * 100) / 100;
  const sgst = Math.round((gst - cgst) * 100) / 100;
  const convFee = Math.max(0, booking.taxesAndFeesInr - gst);

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <div className="flex items-center justify-between no-print">
        <Link
          href={`/live/${id}`}
          className="inline-flex items-center gap-1.5 text-xs text-blue-600 hover:underline"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to Live Tracker
        </Link>
        <button
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
        >
          <Printer className="w-4 h-4" /> Print / Save PDF
        </button>
      </div>

      <div className="bg-white text-slate-900 border border-slate-300 rounded-2xl p-6 sm:p-8 space-y-6">
        <div className="flex justify-between items-start border-b-2 border-slate-900 pb-4">
          <div>
            <h1 className="text-xl font-extrabold text-blue-700">TravelOne</h1>
            <p className="text-xs text-slate-600">
              One Platform. Every Transport. Door to Door.
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              {isDemo ? "Demo itinerary · Not a tax invoice" : "Unified Multimodal Itinerary (IST)"}
            </p>
          </div>
          <div className="text-right text-xs">
            <p className="font-bold text-sm">{isDemo ? "Demo" : "Itinerary"} #{booking.bookingCode}</p>
            <p>Issued: {formatDateIST(booking.createdAt)}</p>
            <p className="uppercase font-semibold mt-0.5">Status: {booking.status}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 text-xs">
          <div>
            <p className="text-slate-500 uppercase text-[10px] font-bold">Route</p>
            <p className="font-bold text-sm">
              {booking.originAddress} → {booking.destinationAddress}
            </p>
            <p className="text-slate-600">
              {booking.journeyCategory} •{" "}
              {booking.connectionType === "protected" ? "Direct" : "Self-Transfer"}
            </p>
          </div>
          <div>
            <p className="text-slate-500 uppercase text-[10px] font-bold">Passenger(s)</p>
            {Array.isArray(booking.passengersJson) && booking.passengersJson.length > 0 ? (
              booking.passengersJson.map((p, i) => (
                <p key={i} className="font-medium">
                  {p.fullName} ({p.ageCategory || "adult"})
                </p>
              ))
            ) : (
              <p>{booking.passengerCount} Passenger(s)</p>
            )}
          </div>
        </div>

        <div>
          <h2 className="text-xs font-bold uppercase text-slate-500 mb-2">
            Booked Segments &amp; Provider References
          </h2>
          <table className="w-full text-xs border border-slate-200">
            <thead className="bg-slate-100 text-left">
              <tr>
                <th className="p-2 border-b">#</th>
                <th className="p-2 border-b">Mode &amp; Provider</th>
                <th className="p-2 border-b">Segment</th>
                <th className="p-2 border-b">Booking Ref</th>
                <th className="p-2 border-b text-right">Fare (INR)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {booking.segments.map((s) => (
                <tr key={s.id}>
                  <td className="p-2">{s.segmentOrder}</td>
                  <td className="p-2">
                    <span className="font-semibold">
                      {TRANSPORT_MODES[s.mode as TransportMode]?.shortLabel || s.mode}
                    </span>
                    <div className="text-[11px] text-slate-600">{s.providerName}</div>
                  </td>
                  <td className="p-2">
                    {s.fromName} → {s.toName}
                  </td>
                  <td className="p-2 font-mono">{s.providerBookingRef || s.status}</td>
                  <td className="p-2 text-right font-semibold">{formatINR(s.fareInr)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex justify-end">
          <div className="w-full sm:w-72 text-xs space-y-1.5 border border-slate-200 rounded-xl p-4">
            <div className="flex justify-between">
              <span>Segments Subtotal</span>
              <span>{formatINR(booking.subtotalInr)}</span>
            </div>
            <div className="flex justify-between">
              <span>Platform Convenience Fee</span>
              <span>{formatINR(convFee)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>CGST (2.5%)</span>
              <span>{formatINR(cgst)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>SGST (2.5%)</span>
              <span>{formatINR(sgst)}</span>
            </div>
            {booking.discountInr > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Promo Discount ({booking.promoCodeUsed})</span>
                <span>-{formatINR(booking.discountInr)}</span>
              </div>
            )}
            <div className="flex justify-between font-extrabold text-sm pt-2 border-t border-slate-300">
              <span>{isDemo ? "Simulated total (not charged)" : "Itinerary total"}</span>
              <span>{formatINR(booking.totalPayableInr)}</span>
            </div>
          </div>
        </div>

        {pay && (
          <div className="text-[11px] text-slate-500 border-t border-slate-200 pt-3 flex flex-wrap justify-between gap-2">
            <span>
              Payment Ref: <strong>{pay.transactionCode}</strong> ({pay.gateway.toUpperCase()} /{" "}
              {pay.method.toUpperCase()})
            </span>
            <span>{isDemo ? "No payment was taken." : "Check the provider for an official receipt."}</span>
          </div>
        )}
      </div>
    </div>
  );
}
