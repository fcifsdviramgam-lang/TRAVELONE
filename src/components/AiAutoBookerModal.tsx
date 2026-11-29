"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  Bot,
  Sparkles,
  X,
  CheckCircle2,
  Clock,
  ShieldCheck,
  CreditCard,
  ArrowRight,
  AlertTriangle,
  CloudSun,
  Printer,
  Radio,
  Loader2,
} from "lucide-react";
import { formatINR } from "@/lib/format";
import { TRANSPORT_MODES, type CompleteJourneyOption } from "@/lib/providers/types";
import type { WeatherAdvisory } from "@/lib/weather";

export interface AiAutoBookerTriggerInput {
  tripId?: string | null;
  tripTitle?: string;
  origin?: string;
  destination?: string;
  travelDate?: string;
  budgetInr?: number;
  preferredMode?: string;
}

interface ProposalData {
  id: string;
  proposalCode: string;
  tripId: string | null;
  origin: string;
  destination: string;
  travelDate: string;
  departureTime: string;
  passengerCount: number;
  passengers: { fullName: string; ageCategory: "adult" | "child" | "senior" | "infant" }[];
  selectedOption: CompleteJourneyOption;
  alternatives: CompleteJourneyOption[];
  pricing: {
    subtotalInr: number;
    convenienceFeeInr: number;
    gstAmountInr: number;
    discountInr: number;
    totalPayableInr: number;
  };
  availabilityVerified: boolean;
  availabilitySummary: string;
  aiRationale: string;
  filtersRelaxed: boolean;
  relaxedNotice: string | null;
  weather: WeatherAdvisory;
  expiresAt: string;
}

interface ConfirmedBookingResult {
  booking: {
    id: string;
    bookingCode: string;
    status: string;
    totalPayableInr: number;
    segments: {
      id: string;
      segmentOrder: number;
      mode: string;
      providerName: string;
      providerBookingRef: string | null;
      fromName: string;
      toName: string;
      fareInr: number;
      status: string;
    }[];
  };
  tripId: string | null;
  syncedLegsCount: number;
}

function formatMins(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export default function AiAutoBookerModal({
  open,
  trigger,
  onClose,
  onBooked,
}: {
  open: boolean;
  trigger: AiAutoBookerTriggerInput | null;
  onClose: () => void;
  onBooked?: () => void;
}) {
  const [step, setStep] = useState<"searching" | "review" | "payment" | "booking" | "done">("searching");
  const [proposal, setProposal] = useState<ProposalData | null>(null);
  const [passengers, setPassengers] = useState<
    { fullName: string; ageCategory: "adult" | "child" | "senior" | "infant" }[]
  >([]);
  const [promoCode, setPromoCode] = useState("");
  const [promoNote, setPromoNote] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"upi" | "card" | "netbanking" | "wallet">("upi");
  const [syncToTripLegs, setSyncToTripLegs] = useState(true);
  const [error, setError] = useState("");
  const [updatingOption, setUpdatingOption] = useState(false);
  const [bookedResult, setBookedResult] = useState<ConfirmedBookingResult | null>(null);

  useEffect(() => {
    if (!open || !trigger) return;
    let cancelled = false;

    const runAiSearch = async () => {
      setStep("searching");
      setError("");
      setProposal(null);
      setBookedResult(null);
      setPromoCode("");
      setPromoNote("");

      try {
        const res = await fetch("/api/ai/trip-agent/search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            tripId: trigger.tripId || undefined,
            origin: trigger.origin || undefined,
            destination: trigger.destination || undefined,
            travelDate: trigger.travelDate || undefined,
            budgetInr: trigger.budgetInr || undefined,
            preferredMode: trigger.preferredMode || undefined,
          }),
        });
        const data = await res.json();
        if (cancelled) return;
        if (!res.ok) {
          setError(data.error || "AI Agent could not find available bookings for this trip.");
          setStep("review");
          return;
        }
        setProposal(data.proposal);
        setPassengers(data.proposal.passengers || [{ fullName: "", ageCategory: "adult" }]);
        setStep("review");
      } catch {
        if (!cancelled) {
          setError("Network error while AI Agent searched available bookings.");
          setStep("review");
        }
      }
    };

    runAiSearch();
    return () => {
      cancelled = true;
    };
  }, [open, trigger]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && step !== "booking") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, step, onClose]);

  if (!open) return null;

  const updateProposal = async (patch: { selectOptionId?: string; promoCode?: string }) => {
    if (!proposal) return;
    setUpdatingOption(true);
    setError("");
    try {
      const res = await fetch(`/api/ai/trip-agent/proposals/${proposal.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not update selected option.");
      } else {
        setProposal((prev) =>
          prev
            ? {
                ...prev,
                selectedOption: data.selectedOption,
                alternatives: data.alternatives,
                pricing: data.pricing,
              }
            : null
        );
        if (data.promoMessage) setPromoNote(data.promoMessage);
      }
    } finally {
      setUpdatingOption(false);
    }
  };

  const confirmAndAutoBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!proposal) return;
    setError("");
    setStep("booking");

    try {
      const res = await fetch("/api/ai/trip-agent/confirm-book", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          proposalId: proposal.id,
          paymentMethod,
          promoCode: promoCode.trim() || undefined,
          syncToTripLegs,
          idempotencyKey: `ai-book-${proposal.id}`,
          passengers: passengers.map((p, i) => ({
            fullName: p.fullName.trim() || `Traveler ${i + 1}`,
            ageCategory: p.ageCategory,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "AI booking execution failed.");
        setStep("payment");
        return;
      }
      setBookedResult(data);
      setStep("done");
      onBooked?.();
    } catch {
      setError("Network failure during AI booking orchestration.");
      setStep("payment");
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="TravelOne AI Auto-Booking Agent"
      className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-sm flex items-center justify-center p-4 no-print"
      onClick={() => step !== "booking" && onClose()}
    >
      <div
        className="w-full max-w-3xl max-h-[92vh] overflow-y-auto rounded-[28px] cos-glass shadow-cos-float p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className="w-10 h-10 rounded-2xl flex items-center justify-center text-white shadow-cos-glow shrink-0"
              style={{ background: "linear-gradient(145deg, #1a7aff 0%, #0ea5e9 100%)" }}
            >
              <Bot className="w-5 h-5" />
            </span>
            <div>
              <h2 className="font-extrabold text-base sm:text-lg">
                TravelOne AI — Search, Confirm &amp; Auto-Book
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {trigger?.tripTitle
                  ? `Trip: ${trigger.tripTitle}`
                  : `${trigger?.origin || ""} → ${trigger?.destination || ""}`}
                {proposal ? ` • Ref ${proposal.proposalCode}` : ""}
              </p>
            </div>
          </div>
          {step !== "booking" && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close AI Auto-Booker"
              className="p-2 rounded-full hover:bg-slate-200/70 dark:hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* 4-Step Progress Indicator */}
        <div className="grid grid-cols-4 gap-2 text-[11px] font-semibold text-center">
          {[
            { id: "searching", label: "1. AI Search" },
            { id: "review", label: "2. Availability" },
            { id: "payment", label: "3. Approve & Pay" },
            { id: "done", label: "4. AI Booked" },
          ].map((s, idx) => {
            const order = ["searching", "review", "payment", "booking", "done"];
            const currentIdx = order.indexOf(step);
            const active =
              (s.id === "done" && (step === "booking" || step === "done")) ||
              currentIdx >= idx;
            return (
              <div
                key={s.id}
                className={`py-1.5 px-2 rounded-full transition-colors ${
                  active
                    ? "bg-[#0066FF] text-white"
                    : "bg-slate-200/70 dark:bg-slate-800 text-slate-500"
                }`}
              >
                {s.label}
              </div>
            );
          })}
        </div>

        {error && (
          <div className="p-3.5 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* STEP 1: AI SEARCHING */}
        {step === "searching" && (
          <div className="py-12 text-center space-y-4">
            <Loader2 className="w-10 h-10 text-[#0066FF] animate-spin mx-auto" />
            <div className="space-y-1">
              <p className="font-bold text-sm">
                AI Agent is checking available seats, routes, fares &amp; transfer buffers...
              </p>
              <p className="text-xs text-slate-500">
                Scanning verified TravelOne Partner routes, intercity rail/flight/bus options, last-mile Uber/Ola/Rapido feeders, and live destination weather.
              </p>
            </div>
          </div>
        )}

        {/* STEP 2: REVIEW AVAILABILITY & OPTIONS */}
        {step === "review" && proposal && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-emerald-50/90 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs space-y-1.5">
              <p className="font-bold text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" /> Bookings Available — 15-Minute Fare Hold Active
              </p>
              <p className="text-emerald-900/80 dark:text-emerald-300">
                {proposal.availabilitySummary}
              </p>
              <p className="text-slate-700 dark:text-slate-300 pt-1">
                <strong>AI Recommendation:</strong> {proposal.aiRationale}
              </p>
            </div>

            {proposal.filtersRelaxed && proposal.relaxedNotice && (
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
                <strong>Note:</strong> {proposal.relaxedNotice}
              </div>
            )}

            {proposal.weather && proposal.weather.temperatureC !== null && (
              <div className="px-3.5 py-2 rounded-2xl bg-blue-50/80 dark:bg-blue-950/30 text-xs flex items-center gap-2 text-blue-900 dark:text-blue-200">
                <CloudSun className="w-4 h-4 shrink-0 text-[#0066FF]" />
                <span>
                  <strong>{proposal.weather.city}:</strong> {proposal.weather.temperatureC}°C •{" "}
                  {proposal.weather.condition} — {proposal.weather.advisory}
                </span>
              </div>
            )}

            {/* Selected Itinerary Card */}
            <div className="cos-card p-4 space-y-3 border-2 border-[#0066FF]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="px-2.5 py-0.5 rounded-full bg-[#0066FF] text-white text-[11px] font-bold">
                    Selected: {proposal.selectedOption.category}
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold">
                    {formatMins(proposal.selectedOption.totalDurationMin)} •{" "}
                    {proposal.selectedOption.transfersCount} transfer(s)
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold">
                    {proposal.selectedOption.priceVerificationStatus === "partner_verified"
                      ? "Partner Verified"
                      : "Sandbox / Demo Adapter"}
                  </span>
                </div>
                <p className="text-lg font-extrabold tabular-nums text-[#0066FF]">
                  {formatINR(proposal.pricing.totalPayableInr)}{" "}
                  <span className="text-[10px] font-medium text-slate-500">incl. GST &amp; fees</span>
                </p>
              </div>

              <div className="space-y-2 text-xs">
                {proposal.selectedOption.segments.map((seg) => (
                  <div
                    key={seg.id}
                    className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 flex flex-wrap items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="px-2 py-0.5 rounded-full text-white text-[10px] font-bold uppercase"
                        style={{
                          backgroundColor: TRANSPORT_MODES[seg.mode]?.color || "#0066FF",
                        }}
                      >
                        {TRANSPORT_MODES[seg.mode]?.shortLabel || seg.mode}
                      </span>
                      <div>
                        <p className="font-semibold">
                          {seg.fromName} → {seg.toName}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {seg.providerName} • {formatMins(seg.durationMin)}
                          {seg.transferBufferMin > 0
                            ? ` • +${seg.transferBufferMin}m safe buffer`
                            : ""}
                        </p>
                      </div>
                    </div>
                    <span className="font-bold tabular-nums">{formatINR(seg.fareInr)}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Switch Alternative Options */}
            {proposal.alternatives.length > 0 && (
              <div className="space-y-2">
                <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  Or switch to another available option before paying:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {proposal.alternatives.slice(0, 4).map((alt) => (
                    <button
                      key={alt.id}
                      type="button"
                      disabled={updatingOption}
                      onClick={() => updateProposal({ selectOptionId: alt.id })}
                      className="cos-card p-3 text-left hover:border-[#0066FF] text-xs space-y-1 disabled:opacity-50"
                    >
                      <div className="flex justify-between font-bold">
                        <span>{alt.category}</span>
                        <span className="text-[#0066FF] tabular-nums">
                          {formatINR(alt.totalFareInr)}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 truncate">
                        {alt.modesUsed.join(" → ")} • {formatMins(alt.totalDurationMin)} •{" "}
                        {alt.transfersCount} xfer
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap justify-between items-center gap-3 pt-2">
              <button type="button" onClick={onClose} className="cos-btn-secondary px-4 py-2 text-xs">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => setStep("payment")}
                className="cos-btn-primary px-5 py-2.5 text-sm"
              >
                Continue to Payment Approval <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: EXPLICIT USER PAYMENT APPROVAL GATE */}
        {step === "payment" && proposal && (
          <form onSubmit={confirmAndAutoBook} className="space-y-4 text-xs">
            <div className="p-3.5 rounded-2xl bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900 flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 font-semibold text-blue-900 dark:text-blue-200">
                <ShieldCheck className="w-4 h-4 text-[#0066FF]" />
                Human-in-the-Loop Payment Gate: AI will book all{" "}
                {proposal.selectedOption.segments.length} segments only after your approval.
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 shrink-0">
                <Clock className="w-3.5 h-3.5" /> Hold Active
              </span>
            </div>

            {/* Passengers */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="font-bold">Travelers ({passengers.length}) *</label>
                <button
                  type="button"
                  onClick={() =>
                    setPassengers((prev) => [...prev, { fullName: "", ageCategory: "adult" }])
                  }
                  className="text-[#0066FF] font-semibold hover:underline"
                >
                  + Add Traveler
                </button>
              </div>
              {passengers.map((p, idx) => (
                <div key={idx} className="flex gap-2">
                  <input
                    required
                    value={p.fullName}
                    onChange={(e) =>
                      setPassengers((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, fullName: e.target.value } : item
                        )
                      )
                    }
                    placeholder={`Traveler ${idx + 1} full name (as on Gov ID)`}
                    className="cos-input flex-1 px-3.5 py-2 text-sm"
                  />
                  <select
                    value={p.ageCategory}
                    onChange={(e) =>
                      setPassengers((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? {
                                ...item,
                                ageCategory: e.target.value as
                                  | "adult"
                                  | "child"
                                  | "senior"
                                  | "infant",
                              }
                            : item
                        )
                      )
                    }
                    className="cos-input px-2.5 py-2 text-xs"
                  >
                    <option value="adult">Adult</option>
                    <option value="senior">Senior</option>
                    <option value="child">Child</option>
                    <option value="infant">Infant</option>
                  </select>
                </div>
              ))}
            </div>

            {/* Payment Method & Promo Code */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold mb-1">Payment Method</label>
                <select
                  value={paymentMethod}
                  onChange={(e) =>
                    setPaymentMethod(
                      e.target.value as "upi" | "card" | "netbanking" | "wallet"
                    )
                  }
                  className="cos-input w-full px-3.5 py-2.5 text-xs"
                >
                  <option value="upi">UPI (GPay / PhonePe / Paytm / UPI Reserve)</option>
                  <option value="card">Credit / Debit Card (Tokenized)</option>
                  <option value="netbanking">Net Banking</option>
                  <option value="wallet">Digital Wallet</option>
                </select>
              </div>
              <div>
                <label className="block font-bold mb-1">Promo Code (Try WELCOME10)</label>
                <div className="flex gap-2">
                  <input
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                    placeholder="WELCOME10"
                    className="cos-input flex-1 px-3.5 py-2 text-xs uppercase"
                  />
                  <button
                    type="button"
                    disabled={updatingOption || !promoCode.trim()}
                    onClick={() => updateProposal({ promoCode: promoCode.trim() })}
                    className="cos-btn-secondary px-3.5 py-2 text-xs"
                  >
                    Apply
                  </button>
                </div>
                {promoNote && <p className="text-[11px] text-emerald-600 mt-1">{promoNote}</p>}
              </div>
            </div>

            {/* Price Breakdown */}
            <div className="cos-card p-4 space-y-1.5">
              <div className="flex justify-between">
                <span>All {proposal.selectedOption.segments.length} Segment Fares</span>
                <span className="tabular-nums">{formatINR(proposal.pricing.subtotalInr)}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>Platform Convenience Fee</span>
                <span className="tabular-nums">{formatINR(proposal.pricing.convenienceFeeInr)}</span>
              </div>
              <div className="flex justify-between text-slate-500">
                <span>GST (5%)</span>
                <span className="tabular-nums">{formatINR(proposal.pricing.gstAmountInr)}</span>
              </div>
              {proposal.pricing.discountInr > 0 && (
                <div className="flex justify-between text-emerald-600 font-semibold">
                  <span>Promo Discount</span>
                  <span className="tabular-nums">-{formatINR(proposal.pricing.discountInr)}</span>
                </div>
              )}
              <div className="flex justify-between font-extrabold text-sm pt-2 border-t border-slate-200 dark:border-slate-800">
                <span>Total Payable Now</span>
                <span className="tabular-nums text-[#0066FF]">
                  {formatINR(proposal.pricing.totalPayableInr)}
                </span>
              </div>
            </div>

            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={syncToTripLegs}
                onChange={(e) => setSyncToTripLegs(e.target.checked)}
              />
              <span>
                Automatically save all booked segments &amp; PNRs into my Trip Itinerary &amp; Live Tracker
              </span>
            </label>

            <div className="flex flex-wrap justify-between items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep("review")}
                className="cos-btn-secondary px-4 py-2 text-xs"
              >
                ← Change Option
              </button>
              <button type="submit" className="cos-btn-primary px-6 py-3 text-sm">
                <CreditCard className="w-4 h-4" />
                Approve {formatINR(proposal.pricing.totalPayableInr)} &amp; Let AI Book All
              </button>
            </div>
          </form>
        )}

        {/* STEP 4A: AI BOOKING IN PROGRESS */}
        {step === "booking" && (
          <div className="py-12 text-center space-y-4">
            <Loader2 className="w-10 h-10 text-[#0066FF] animate-spin mx-auto" />
            <div className="space-y-1">
              <p className="font-bold text-sm">
                AI Agent is executing your full trip booking (Saga Orchestrator)...
              </p>
              <p className="text-xs text-slate-500">
                Verifying payment, reserving scarce main transport leg first, issuing segment PNRs, and syncing to your Trip &amp; Fluid Cloud.
              </p>
            </div>
          </div>
        )}

        {/* STEP 4B: BOOKED RECEIPT */}
        {step === "done" && bookedResult && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 space-y-1 text-xs">
              <p className="font-extrabold text-sm text-emerald-800 dark:text-emerald-200 flex items-center gap-2">
                <Sparkles className="w-4 h-4" /> Full Trip Booked by TravelOne AI! (
                {bookedResult.booking.bookingCode})
              </p>
              <p className="text-emerald-900/80 dark:text-emerald-300">
                Paid {formatINR(bookedResult.booking.totalPayableInr)} •{" "}
                {bookedResult.booking.segments.length} segment(s) confirmed •{" "}
                {bookedResult.syncedLegsCount} leg(s) synced automatically to your Trip Itinerary.
              </p>
            </div>

            <div className="space-y-2 text-xs">
              {bookedResult.booking.segments.map((seg) => (
                <div
                  key={seg.id}
                  className="cos-card p-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div>
                    <p className="font-bold">
                      #{seg.segmentOrder} {TRANSPORT_MODES[seg.mode as keyof typeof TRANSPORT_MODES]?.shortLabel || seg.mode} — {seg.providerName}
                    </p>
                    <p className="text-slate-500">
                      {seg.fromName} → {seg.toName}
                    </p>
                  </div>
                  <div className="text-right">
                    {seg.providerBookingRef && (
                      <span className="font-mono px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 font-bold">
                        Ref: {seg.providerBookingRef}
                      </span>
                    )}
                    <p className="text-[11px] text-emerald-600 font-semibold uppercase mt-0.5">
                      {seg.status} • {formatINR(seg.fareInr)}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2.5 pt-2">
              <Link
                href={`/live/${bookedResult.booking.id}`}
                onClick={onClose}
                className="cos-btn-primary px-5 py-2.5 text-xs"
              >
                <Radio className="w-4 h-4" /> Open Live Tracker
              </Link>
              <Link
                href={`/live/${bookedResult.booking.id}/invoice`}
                onClick={onClose}
                className="cos-btn-secondary px-4 py-2.5 text-xs"
              >
                <Printer className="w-4 h-4" /> Print GST Invoice
              </Link>
              {bookedResult.tripId && (
                <Link
                  href={`/trips/${bookedResult.tripId}`}
                  onClick={onClose}
                  className="cos-btn-secondary px-4 py-2.5 text-xs"
                >
                  View Synced Trip
                </Link>
              )}
              <button
                type="button"
                onClick={onClose}
                className="cos-btn-secondary px-4 py-2.5 text-xs ml-auto"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
