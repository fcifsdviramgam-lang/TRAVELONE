"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { RideProviderHandoff } from "@/components/RideProviderHandoff";
import {
  Sparkles,
  Search,
  CheckCircle2,
  ShieldCheck,
  CreditCard,
  Clock,
  AlertTriangle,
  CalendarPlus,
  Printer,
  Navigation,
  RefreshCw,
  XCircle,
  Loader2,
  SlidersHorizontal,
  Ticket,
  Radio,
  DownloadCloud,
} from "lucide-react";
import { saveBookingToOfflineWallet } from "@/lib/tickets/offline-wallet";
import JourneyMap from "@/components/JourneyMap";
import LocationAutocompleteInput from "@/components/LocationAutocompleteInput";
import { useUiFeedback } from "@/components/UiFeedback";
import { formatINR } from "@/lib/format";
import { TRANSPORT_MODES, type CompleteJourneyOption } from "@/lib/providers/types";
import type { AnalyzedTravelRequirements } from "@/lib/ai/requirement-analyzer";
import { indiaDate } from "@/lib/routing/india-time";

// The server disables demo transactions in production. Keep its UI in sync.
const demoCheckoutEnabled = process.env.NODE_ENV !== "production";

type EnrichedOption = CompleteJourneyOption & {
  displayBadge?: string;
  fullyRefundable?: boolean;
};

interface HoldInfo {
  id: string;
  holdCode: string;
  itineraryHash: string;
  expiresAt: string;
}

interface MasterTicket {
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

interface BookingEventItem {
  id: string;
  lifecycleState: string;
  stageMessage: string;
  createdAt: string;
}

function formatMins(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export default function AutonomousBookingPage() {
  const { notify, confirmAction } = useUiFeedback();

  const [stage, setStage] = useState<
    "requirements" | "options" | "confirm" | "progress" | "tickets"
  >("requirements");
  const [lifecycleState, setLifecycleState] = useState<string>("DRAFT");
  const [loadingMessage, setLoadingMessage] = useState<string>("");

  // Natural Language + Structured Requirements
  const [rawPrompt, setRawPrompt] = useState(
    "I want to travel from my home in Ahmedabad to a hotel in Mumbai tomorrow morning. My budget is ₹5,000. Prefer AC transportation and minimum waiting time."
  );
  const [analyzed, setAnalyzed] = useState<AnalyzedTravelRequirements | null>(null);
  const [pickupAddress, setPickupAddress] = useState("Ahmedabad, Gujarat");
  const [destinationAddress, setDestinationAddress] = useState("Mumbai, Maharashtra");
  const [departureDate, setDepartureDate] = useState(
    indiaDate(new Date(), 1)
  );
  const [departureTime, setDepartureTime] = useState("07:00");
  const [expectedArrivalTime, setExpectedArrivalTime] = useState("");
  const [sandboxScenario, setSandboxScenario] = useState<"normal" | "fare_jump" | "sold_out" | "timeout_recover" | "partial_fail">("normal");
  const [tripType, setTripType] = useState<"one_way" | "round_trip">("one_way");
  const [returnDate, setReturnDate] = useState(indiaDate(new Date(), 3));
  const [adults, setAdults] = useState(1);
  const [children, setChildren] = useState(0);
  const [seniors, setSeniors] = useState(0);
  const [maxBudgetInr, setMaxBudgetInr] = useState("5000");
  const [luggage, setLuggage] = useState<"light" | "medium" | "heavy">("medium");
  const [accessibleOnly, setAccessibleOnly] = useState(false);
  const [refundableOnly, setRefundableOnly] = useState(false);

  // Search & Options State
  const [tripRequestId, setTripRequestId] = useState<string | null>(null);
  const [options, setOptions] = useState<EnrichedOption[]>([]);
  const [returnOptions, setReturnOptions] = useState<EnrichedOption[]>([]);
  const [selectedReturnId, setSelectedReturnId] = useState<string | null>(null);
  const [graphInsights, setGraphInsights] = useState<{ fastest?: { totalDurationMin: number; totalFareInr: number } | null; cheapest?: { totalDurationMin: number; totalFareInr: number } | null } | null>(null);
  const [selectedOption, setSelectedOption] = useState<EnrichedOption | null>(null);
  const [sandboxDisclosure, setSandboxDisclosure] = useState("");
  const [relaxedNotice, setRelaxedNotice] = useState<string | null>(null);

  // Verification & Approval State
  const [hold, setHold] = useState<HoldInfo | null>(null);
  const [pricing, setPricing] = useState<{
    subtotalInr: number;
    convenienceFeeInr: number;
    gstAmountInr: number;
    totalPayableInr: number;
  } | null>(null);
  const [freshApprovalNotice, setFreshApprovalNotice] = useState<string | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"upi" | "card" | "netbanking" | "wallet">("upi");
  const [promoCode, setPromoCode] = useState("");
  const [appliedDiscountInr, setAppliedDiscountInr] = useState(0);
  const [liveCheckoutOrder, setLiveCheckoutOrder] = useState<{ id: string; gateway: string; gatewayOrderId: string; amountInr: number } | null>(null);
  const [liveGatewayPayId, setLiveGatewayPayId] = useState("");
  const [liveGatewaySig, setLiveGatewaySig] = useState("");
  const [promoStatusMsg, setPromoStatusMsg] = useState("");
  const [passengers, setPassengers] = useState<
    { fullName: string; ageCategory: "adult" | "child" | "senior" | "infant"; seatPreference: string }[]
  >([{ fullName: "", ageCategory: "adult", seatPreference: "Window / Lower" }]);

  // Live Progress & Master Ticket Wallet State
  const [progressSteps, setProgressSteps] = useState<string[]>([]);
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [bookingCode, setBookingCode] = useState<string>("");
  const [bookingEvents, setBookingEvents] = useState<BookingEventItem[]>([]);
  const [masterTickets, setMasterTickets] = useState<MasterTicket[]>([]);
  const [ticketDisclaimer, setTicketDisclaimer] = useState("");
  const [holdSecondsLeft, setHoldSecondsLeft] = useState<number>(0);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [stage]);

  // Countdown timer for active 15-min reservation hold
  useEffect(() => {
    if (!hold) return;
    const tick = () => {
      const diff = Math.max(0, Math.floor((Date.parse(hold.expiresAt) - Date.now()) / 1000));
      setHoldSecondsLeft(diff);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [hold]);

  const handleAnalyzePrompt = async () => {
    setLoadingMessage("Analyzing your travel requirements…");
    try {
      const res = await fetch("/api/ai/trip/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: rawPrompt,
          previous: analyzed ? {
            ...analyzed, pickupAddress, destinationAddress, departureDate, departureTime,
            expectedArrivalTime: expectedArrivalTime || null, tripType, returnDate: tripType === "round_trip" ? returnDate : null,
            adults, children, seniors, maxBudgetInr: maxBudgetInr ? Number(maxBudgetInr) : null,
            luggage, accessibleOnly, refundableOnly,
          } : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "Could not analyze request", "error");
        return;
      }
      const r: AnalyzedTravelRequirements = data.requirements;
      setAnalyzed(r);
      if (r.pickupAddress) setPickupAddress(r.pickupAddress);
      if (r.destinationAddress) setDestinationAddress(r.destinationAddress);
      if (!r.missingEssentialFields.includes("departureDate")) setDepartureDate(r.departureDate);
      setDepartureTime(r.departureTime);
      setExpectedArrivalTime(r.expectedArrivalTime || "");
      setTripType(r.tripType);
      if (r.returnDate) setReturnDate(r.returnDate);
      setAdults(r.adults);
      setChildren(r.children);
      setSeniors(r.seniors);
      setMaxBudgetInr(r.maxBudgetInr ? String(r.maxBudgetInr) : "");
      setLuggage(r.luggage);
      setAccessibleOnly(r.accessibleOnly);
      setRefundableOnly(r.refundableOnly);
      notify("Trip details updated.", "success");
    } catch {
      notify("Trip analysis is temporarily unavailable. You can still edit the search fields.", "error");
    } finally {
      setLoadingMessage("");
    }
  };

  const handleSearchProviders = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setLifecycleState("SEARCHING");
    setLoadingMessage("Searching transportation providers…");
    try {
      const res = await fetch("/api/trips/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawPrompt,
          pickupAddress,
          destinationAddress,
          tripType,
          departureDate,
          departureTime,
          expectedArrivalTime: expectedArrivalTime || undefined,
          returnDate: tripType === "round_trip" ? returnDate : undefined,
          adults,
          children,
          seniors,
          maxBudgetInr: maxBudgetInr ? Number(maxBudgetInr) : undefined,
          luggage,
          accessibleOnly,
          refundableOnly,
          preferredModes: analyzed?.preferredModes,
          avoidModes: analyzed?.avoidModes,
          maxWalkKm: analyzed?.maxWalkKm,
          maxTransfers: analyzed?.maxTransfers,
          preferredClass: analyzed?.preferredClass,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "Search failed", "error");
        setLifecycleState("DRAFT");
        return;
      }
      setTripRequestId(data.tripRequestId);
      setLifecycleState(data.lifecycleState);
      setOptions(data.options || []);
      setReturnOptions(data.returnOptions || []);
      setSelectedReturnId(data.returnOptions?.[0]?.id || null);
      setGraphInsights(data.graphInsights || null);
      setSelectedOption(data.options?.[0] || null);
      setSandboxDisclosure(data.sandboxDisclosure || "");
      setRelaxedNotice(data.filtersRelaxed ? data.relaxedNotice : null);
      setStage("options");
    } finally {
      setLoadingMessage("");
    }
  };

  const handleCustomizeSegment = async (
    optionId: string,
    segmentOrder: number,
    newMode: "cab" | "auto" | "bike_taxi" | "metro" | "e_rickshaw" | "shuttle" | "walk"
  ) => {
    if (!tripRequestId) return;
    const res = await fetch(`/api/trips/${tripRequestId}/options`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ optionId, customizeSegmentOrder: segmentOrder, newMode }),
    });
    const data = await res.json();
    if (res.ok) {
      setOptions(data.options);
      setSelectedOption(data.selectedOption);
      notify(`Recalculated itinerary with ${newMode.replace("_", " ")}.`, "success");
    } else {
      notify(data.error || "Could not customize segment", "error");
    }
  };

  const handleVerifyAvailability = async (opt: EnrichedOption) => {
    if (!tripRequestId) return;
    setLifecycleState("VERIFYING_AVAILABILITY");
    setLoadingMessage("Verifying seat availability and checking final fare…");
    try {
      const res = await fetch(`/api/trips/${tripRequestId}/verify`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          optionId: opt.id,
          ...(sandboxScenario === "sold_out" ? { simulateUnavailableOrder: 1 } : {}),
          ...(sandboxScenario === "fare_jump" ? { simulateFareDeltaInr: 450 } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        notify(data.error || "Verification failed", "error");
        return;
      }
      if (!data.allAvailable) {
        notify(data.message || "Segment unavailable — pick an alternative.", "error");
        setLifecycleState("OPTIONS_AVAILABLE");
        return;
      }

      // Build passenger input slots matching adults + children + seniors
      const slots: { fullName: string; ageCategory: "adult" | "child" | "senior" | "infant"; seatPreference: string }[] = [];
      for (let i = 0; i < adults; i++) slots.push({ fullName: "", ageCategory: "adult", seatPreference: "Window / Lower" });
      for (let i = 0; i < seniors; i++) slots.push({ fullName: "", ageCategory: "senior", seatPreference: "Lower Berth" });
      for (let i = 0; i < children; i++) slots.push({ fullName: "", ageCategory: "child", seatPreference: "Adjacent" });
      if (slots.length === 0) slots.push({ fullName: "", ageCategory: "adult", seatPreference: "Window" });

      setPassengers(slots);
      setSelectedOption(data.verifiedOption);
      setPricing(data.pricing);
      setHold(data.hold);
      setFreshApprovalNotice(data.freshApprovalNotice);
      setLifecycleState(data.lifecycleState);
      setTermsAccepted(false);
      setAppliedDiscountInr(0);
      setPromoStatusMsg("");
      setStage("confirm");
    } finally {
      setLoadingMessage("");
    }
  };

  const handleApplyPromo = async () => {
    if (!tripRequestId || !hold || !promoCode.trim()) return;
    setPromoStatusMsg("");
    const res = await fetch(`/api/trips/${tripRequestId}/promo-preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ holdId: hold.id, promoCode: promoCode.trim() }),
    });
    const data = await res.json();
    if (!res.ok) {
      setAppliedDiscountInr(0);
      setPromoStatusMsg(data.error || "Invalid promo code.");
      notify(data.error || "Invalid promo code.", "error");
    } else {
      setAppliedDiscountInr(data.discountInr);
      setPromoStatusMsg(data.message);
      notify(data.message, "success");
    }
  };

  const handleConfirmAndPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!demoCheckoutEnabled || !tripRequestId || !hold || !selectedOption) return;
    if (!termsAccepted) {
      notify("Please check the confirmation box to authorize payment and booking.", "error");
      return;
    }

    setStage("progress");
    setProgressSteps([
      "Verifying seat availability…",
      "Checking final fare…",
      "Recording explicit user approval…",
    ]);

    try {
      // 1. Explicit User Approval
      const appRes = await fetch(`/api/trips/${tripRequestId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          holdId: hold.id,
          itineraryHash: hold.itineraryHash,
          termsAccepted: true,
          promoCode: appliedDiscountInr > 0 ? promoCode.trim() : undefined,
          passengers,
        }),
      });
      const appData = await appRes.json();
      if (!appRes.ok) {
        notify(appData.error || "Approval failed", "error");
        setStage("confirm");
        return;
      }

      setLifecycleState("AWAITING_PAYMENT");
      setProgressSteps((prev) => [...prev, "Waiting for secure payment…"]);

      // 2. Backend Payment Order Creation & Verification
      const payRes = await fetch("/api/payments/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tripRequestId,
          approvalId: appData.approval.id,
          method: paymentMethod,
          promoCode: promoCode.trim() || undefined,
          idempotencyKey: `pay-${hold.id}`,
        }),
      });
      const payData = await payRes.json();
      if (!payRes.ok) {
        notify(payData.error || "Payment failed", "error");
        setStage("confirm");
        return;
      }

      if (payData.requiresClientCheckout) {
        setLiveCheckoutOrder({
          id: payData.paymentOrder.id,
          gateway: payData.paymentOrder.gateway,
          gatewayOrderId: payData.paymentOrder.gatewayOrderId,
          amountInr: payData.paymentOrder.amountInr,
        });
        notify(
          `Live ${payData.paymentOrder.gateway.toUpperCase()} order created (${payData.paymentOrder.gatewayOrderId}). Complete checkout & verify payment below.`,
          "info"
        );
        setStage("confirm");
        return;
      }

      setLifecycleState("BOOKING_IN_PROGRESS");
      setProgressSteps((prev) => [
        ...prev,
        "Payment verified securely on server.",
        "Running Booking Orchestrator Saga across providers…",
      ]);

      // 3. Autonomous Booking Orchestrator Execution
      const execRes = await fetch("/api/bookings/execute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tripRequestId,
          paymentOrderId: payData.paymentOrder.id,
          idempotencyKey: `exec-${payData.paymentOrder.id}`,
          ...(sandboxScenario === "partial_fail"
            ? { simulateFailOrder: selectedOption.segments[selectedOption.segments.length - 1]?.segmentOrder }
            : {}),
          ...(sandboxScenario === "timeout_recover"
            ? { simulateTimeoutOrder: selectedOption.segments[0]?.segmentOrder, simulateRecoveredOnStatusCheck: true }
            : {}),
        }),
      });
      const execData = await execRes.json();
      if (!execRes.ok) {
        notify(execData.error || "Booking orchestration failed", "error");
        setStage("confirm");
        return;
      }

      const b = execData.booking;
      setBookingId(b.id);
      setBookingCode(b.bookingCode);
      setLifecycleState(b.lifecycleState);
      const serverEvents: BookingEventItem[] = b.events || [];
      setBookingEvents(serverEvents);
      if (serverEvents.length > 0) {
        setProgressSteps(serverEvents.map((ev) => `[${ev.lifecycleState}] ${ev.stageMessage}`));
      }

      // Subscribe briefly to live SSE status feed for any trailing status updates
      try {
        const es = new EventSource(`/api/bookings/${b.id}/status?stream=true`);
        es.addEventListener("status", (evt) => {
          const parsedEvt = JSON.parse((evt as MessageEvent).data);
          if (parsedEvt?.lifecycleState) setLifecycleState(parsedEvt.lifecycleState);
          if (Array.isArray(parsedEvt?.events)) setBookingEvents(parsedEvt.events);
        });
        es.addEventListener("done", () => es.close());
        es.onerror = () => es.close();
      } catch {
        // SSE optional fallback
      }

      // 4. Fetch Master Tickets & QR Codes
      const tRes = await fetch(`/api/bookings/${b.id}/tickets`);
      if (tRes.ok) {
        const tData = await tRes.json();
        setMasterTickets(tData.masterItinerary.tickets || []);
        setTicketDisclaimer(tData.masterItinerary.disclaimer || "");
      }

      setProgressSteps((prev) => [
        ...prev,
        b.lifecycleState === "BOOKING_CONFIRMED"
          ? "All journey segments confirmed."
          : `Final state: ${b.lifecycleState}`,
      ]);
      setStage("tickets");
    } catch {
      notify("Network interruption during booking execution.", "error");
      setStage("confirm");
    }
  };

  const handleCancelAndRefund = async () => {
    if (!bookingId) return;
    const ok = await confirmAction({
      title: "Cancel Booking & Initiate Refund",
      message:
        "Cancel all active segments and initiate eligible refund? Provider cancellation fees will be disclosed clearly.",
      confirmLabel: "Cancel & Refund",
      danger: true,
    });
    if (!ok) return;

    const cRes = await fetch(`/api/bookings/${bookingId}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "User requested cancellation from Ticket Wallet" }),
    });
    if (!cRes.ok) {
      notify((await cRes.json()).error || "Cancellation failed", "error");
      return;
    }

    const rRes = await fetch(`/api/bookings/${bookingId}/refund`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "Automatic refund after cancellation" }),
    });
    const rData = await rRes.json();
    if (rRes.ok) {
      setLifecycleState(rData.lifecycleState);
      notify(
        `Refund ${rData.refund.refundCode} processed: ${formatINR(rData.refund.amountInr)} (Non-refundable fee: ${formatINR(rData.refund.nonRefundableFeeInr)}).`,
        "success"
      );
      const stRes = await fetch(`/api/bookings/${bookingId}/status`);
      if (stRes.ok) {
        const st = await stRes.json();
        setBookingEvents(st.events || []);
      }
    }
  };

  const holdMin = Math.floor(holdSecondsLeft / 60);
  const holdSec = holdSecondsLeft % 60;

  return (
    <div className="space-y-6">
      {/* Header & Lifecycle Pill */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold flex items-center gap-2">
            <Sparkles className="w-6 h-6 text-[#0066FF]" /> AI Trip Proposal Sandbox
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
            Request interpretation → planner estimates → review a proposal. Provider booking and payment are disabled in production.
          </p>
        </div>
        <span className="px-3.5 py-1.5 rounded-full bg-slate-900 dark:bg-slate-800 text-white text-xs font-bold tracking-wide">
          STATE: {lifecycleState}
        </span>
      </div>

      {/* Stage Stepper */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-semibold text-center">
        {[
          { id: "requirements", label: "1. Requirements" },
          { id: "options", label: "2. Compare & Customize" },
          { id: "confirm", label: "3. Verify & Approve" },
          { id: "progress", label: "4. Booking demo" },
          { id: "tickets", label: "5. Demo itinerary" },
        ].map((s, idx) => {
          const stages = ["requirements", "options", "confirm", "progress", "tickets"];
          const active = stages.indexOf(stage) >= idx;
          return (
            <div
              key={s.id}
              className={`py-2 px-3 rounded-full ${
                active
                  ? "bg-[#0066FF] text-white shadow-cos-glow"
                  : "bg-slate-200/70 dark:bg-slate-800 text-slate-500"
              }`}
            >
              {s.label}
            </div>
          );
        })}
      </div>

      {loadingMessage && (
        <div role="status" className="cos-glass rounded-2xl p-4 flex items-center gap-3 text-sm font-semibold text-[#0066FF]">
          <Loader2 className="w-5 h-5 animate-spin shrink-0" />
          <span>{loadingMessage}</span>
        </div>
      )}

      {/* STAGE 1: NATURAL LANGUAGE + STRUCTURED REQUIREMENT ANALYSIS */}
      {stage === "requirements" && (
        <div className="space-y-5">
          <div className="cos-glass rounded-[26px] p-5 space-y-3">
            <label htmlFor="trip-request-text" className="block text-xs font-bold text-[#0066FF] uppercase tracking-wide">
              Describe Your Trip in Plain Language (TravelOne AI)
            </label>
            <textarea
              id="trip-request-text"
              rows={2}
              maxLength={2000}
              value={rawPrompt}
              onChange={(e) => setRawPrompt(e.target.value)}
              placeholder="e.g., I want to travel from my home in Ahmedabad to a hotel in Mumbai tomorrow morning. My budget is ₹5,000. Prefer AC and minimum waiting."
              className="cos-input w-full px-4 py-3 text-sm"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-slate-500">
                {analyzed ? "Ask for changes to this trip, or enter a new pickup and destination." : "Enter a destination, departure time and travel preferences."}
              </p>
              <button
                type="button"
                onClick={handleAnalyzePrompt}
                disabled={Boolean(loadingMessage) || rawPrompt.trim().length < 3}
                className="cos-btn-secondary px-4 py-2 text-xs text-[#0066FF]"
              >
                <Sparkles className="w-3.5 h-3.5" /> {analyzed ? "Update trip details" : "Analyze trip"}
              </button>
            </div>
            {analyzed && (
              <div className="p-3 rounded-2xl bg-blue-50/80 dark:bg-blue-950/30 text-xs space-y-1">
                <p className="font-semibold text-blue-900 dark:text-blue-200">{analyzed.summary}</p>
                {analyzed.followUpQuestions.length > 0 && (
                  <p className="text-amber-700 dark:text-amber-300 font-medium">
                    Missing info needed: {analyzed.followUpQuestions.join(" ")}
                  </p>
                )}
              </div>
            )}
          </div>

          <form onSubmit={handleSearchProviders} className="cos-card p-6 space-y-4">
            <h2 className="font-bold text-sm flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#0066FF]" /> Structured Journey Requirements
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-semibold mb-1">Exact Pickup Address / City *</label>
                <LocationAutocompleteInput
                  required
                  value={pickupAddress}
                  onChange={setPickupAddress}
                  className="cos-input w-full px-3.5 py-2.5 text-sm"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Final Destination Address / City *</label>
                <LocationAutocompleteInput
                  required
                  value={destinationAddress}
                  onChange={setDestinationAddress}
                  className="cos-input w-full px-3.5 py-2.5 text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Departure Date</label>
                <input
                  type="date"
                  required
                  value={departureDate}
                  onChange={(e) => setDepartureDate(e.target.value)}
                  className="cos-input w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Depart Time</label>
                <input
                  type="time"
                  value={departureTime}
                  onChange={(e) => setDepartureTime(e.target.value)}
                  className="cos-input w-full px-3 py-2"
                />
              </div>
              {tripType === "round_trip" && <label className="block font-semibold">
                Return date
                <input type="date" className="cos-input mt-1 w-full px-3 py-2" required min={departureDate}
                  value={returnDate} onChange={event => setReturnDate(event.target.value)} />
              </label>}
              <div>
                <label className="block font-semibold mb-1">Adults</label>
                <input
                  type="number"
                  min={0}
                  max={15}
                  value={adults}
                  onChange={(e) => setAdults(Number(e.target.value))}
                  className="cos-input w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Seniors / Kids</label>
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={seniors}
                    onChange={(e) => setSeniors(Number(e.target.value))}
                    title="Seniors"
                    className="cos-input w-1/2 px-2 py-2"
                  />
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={children}
                    onChange={(e) => setChildren(Number(e.target.value))}
                    title="Children"
                    className="cos-input w-1/2 px-2 py-2"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Max Budget (₹)</label>
                <input
                  type="number"
                  min={0}
                  value={maxBudgetInr}
                  onChange={(e) => setMaxBudgetInr(e.target.value)}
                  placeholder="Optional"
                  className="cos-input w-full px-3 py-2"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Luggage</label>
                <select
                  value={luggage}
                  onChange={(e) => setLuggage(e.target.value as "light" | "medium" | "heavy")}
                  className="cos-input w-full px-3 py-2"
                >
                  <option value="light">Light</option>
                  <option value="medium">Medium</option>
                  <option value="heavy">Heavy / Family</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <div className="flex flex-wrap gap-4 text-xs">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={accessibleOnly}
                    onChange={(e) => setAccessibleOnly(e.target.checked)}
                  />
                  <span>Accessible / Minimal Walk</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={refundableOnly}
                    onChange={(e) => setRefundableOnly(e.target.checked)}
                  />
                  <span>Prefer Fully Refundable</span>
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <span className="text-slate-500">Arrive Before:</span>
                  <input
                    type="time"
                    value={expectedArrivalTime}
                    onChange={(e) => setExpectedArrivalTime(e.target.value)}
                    className="cos-input px-2 py-1 text-xs"
                  />
                </label>
                {process.env.NODE_ENV !== "production" && (
                  <label className="inline-flex items-center gap-1.5">
                    <span className="text-amber-600 font-semibold">Sandbox Test:</span>
                    <select
                      value={sandboxScenario}
                      onChange={(e) =>
                        setSandboxScenario(
                          e.target.value as
                            | "normal"
                            | "fare_jump"
                            | "sold_out"
                            | "timeout_recover"
                            | "partial_fail"
                        )
                      }
                      className="cos-input px-2 py-1 text-xs"
                    >
                      <option value="normal">Normal Success</option>
                      <option value="fare_jump">Fare Jump (+₹450)</option>
                      <option value="sold_out">Sold-Out Segment</option>
                      <option value="timeout_recover">API Timeout + Status Recovery</option>
                      <option value="partial_fail">Partial Failure + Saga Rollback</option>
                    </select>
                  </label>
                )}
              </div>
              <button type="submit" className="cos-btn-primary px-6 py-2.5 text-sm">
                <Search className="w-4 h-4" /> Search Multi-Modal Availability
              </button>
            </div>
          </form>
        </div>
      )}

      {/* STAGE 2: COMPARE AI RECOMMENDATIONS & CUSTOMIZE SEGMENTS */}
      {stage === "options" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setStage("requirements")}
              className="cos-btn-secondary px-4 py-1.5 text-xs"
            >
              ← Modify Search Requirements
            </button>
            <span className="text-xs text-slate-500">
              {options.length} multi-modal door-to-door options found
            </span>
          </div>

          {sandboxDisclosure && (
            <div className="px-4 py-2.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
              <strong>Provider Disclosure:</strong> {sandboxDisclosure}
            </div>
          )}

          {relaxedNotice && (
            <div className="px-4 py-2.5 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-200">
              <strong>Filter Alert:</strong> {relaxedNotice}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 space-y-3.5">
              {options.map((opt) => {
                const isSelected = selectedOption?.id === opt.id;
                return (
                  <div
                    key={opt.id}
                    className={`cos-card p-5 space-y-3 border-2 ${
                      isSelected ? "border-[#0066FF]" : "border-transparent"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2.5 py-0.5 rounded-full bg-[#0066FF] text-white text-[11px] font-bold">
                          {opt.displayBadge || opt.category}
                        </span>
                        {opt.fullyRefundable && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                            Refundable
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold">
                          {opt.connectionType === "protected" ? "Direct" : "Self-Transfer"}
                        </span>
                        {opt.isParetoOptimal && (
                          <span className="px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 text-[10px] font-bold">
                            Pareto Optimal • Score {opt.compositeScore ?? 90}
                          </span>
                        )}
                        {opt.missedConnectionProbPct !== undefined && (
                          <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold">
                            Miss Risk: {opt.missedConnectionProbPct}%
                          </span>
                        )}
                      </div>
                      <div className="text-right">
                        <p className="text-xl font-extrabold tabular-nums">
                          {formatINR(opt.totalFareInr)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {formatMins(opt.totalDurationMin)} • {opt.transfersCount} transfer(s)
                        </p>
                      </div>
                    </div>

                    {/* Segments with inline First/Last-Mile Customization */}
                    <div className="space-y-2 text-xs">
                      {opt.segments.map((seg) => (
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
                            <span>
                              <strong>{seg.fromName}</strong> → <strong>{seg.toName}</strong> ({formatMins(seg.durationMin)})
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            {(seg.role === "first_mile" || seg.role === "last_mile") && (
                              <select
                                aria-label={`Customize leg ${seg.segmentOrder} transport`}
                                value={seg.mode}
                                onChange={(e) =>
                                  handleCustomizeSegment(
                                    opt.id,
                                    seg.segmentOrder,
                                    e.target.value as
                                      | "cab"
                                      | "auto"
                                      | "bike_taxi"
                                      | "metro"
                                      | "e_rickshaw"
                                      | "shuttle"
                                      | "walk"
                                  )
                                }
                                className="cos-input px-2 py-1 text-[11px]"
                              >
                                <option value="cab">Cab</option>
                                <option value="auto">Auto</option>
                                <option value="bike_taxi">Bike Taxi</option>
                                <option value="metro">Metro</option>
                                <option value="e_rickshaw">E-Rickshaw</option>
                                <option value="shuttle">Shuttle</option>
                                <option value="walk">Walk</option>
                              </select>
                            )}
                            <span className="font-bold tabular-nums">{formatINR(seg.fareInr)}</span>
                          </div>
                          <RideProviderHandoff {...seg} />
                        </div>
                      ))}
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      <strong>AI Explanation:</strong> {opt.explanation}
                    </p>

                    <div className="flex justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setSelectedOption(opt)}
                        className="cos-btn-secondary px-3.5 py-1.5 text-xs"
                      >
                        Preview on Map
                      </button>
                      <button
                        type="button"
                        onClick={() => handleVerifyAvailability(opt)}
                        className="cos-btn-primary px-4 py-2 text-xs"
                      >
                        Verify Availability &amp; Continue
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {graphInsights && (graphInsights.fastest || graphInsights.cheapest) && (
              <div className="lg:col-span-7 px-4 py-2.5 rounded-2xl bg-slate-100/80 dark:bg-slate-800/70 text-xs flex flex-wrap gap-4">
                <span className="font-bold text-[#0066FF]">Dijkstra Graph Benchmark:</span>
                {graphInsights.fastest && (
                  <span>
                    Fastest Hub Path: <strong>{formatMins(graphInsights.fastest.totalDurationMin)}</strong> (~
                    {formatINR(graphInsights.fastest.totalFareInr)})
                  </span>
                )}
                {graphInsights.cheapest && (
                  <span>
                    Cheapest Hub Path: <strong>{formatINR(graphInsights.cheapest.totalFareInr)}</strong> (~
                    {formatMins(graphInsights.cheapest.totalDurationMin)})
                  </span>
                )}
              </div>
            )}

            {returnOptions.length > 0 && (
              <div className="lg:col-span-7 cos-card p-4 space-y-2.5 text-xs">
                <p className="font-bold text-[#0066FF]">
                  Select Round-Trip Return Option ({returnOptions.length} Available)
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {returnOptions.map((ro) => (
                    <button
                      key={ro.id}
                      type="button"
                      onClick={() => {
                        setSelectedReturnId(ro.id);
                        setSelectedOption(ro);
                      }}
                      className={`p-3 rounded-xl text-left border-2 transition-all ${
                        selectedReturnId === ro.id
                          ? "border-[#0066FF] bg-blue-50/60 dark:bg-blue-950/30"
                          : "border-transparent bg-slate-50 dark:bg-slate-800/70 hover:border-slate-300"
                      }`}
                    >
                      <p className="font-bold">
                        {ro.displayBadge || ro.category} — {formatINR(ro.totalFareInr)}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {ro.modesUsed.join(" → ")} • {formatMins(ro.totalDurationMin)}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="lg:col-span-5">
              <div className="lg:sticky lg:top-24">
                <JourneyMap
                  segments={selectedOption?.segments || []}
                  title={
                    selectedOption
                      ? `${selectedOption.displayBadge || selectedOption.category}: ${selectedOption.originLabel} → ${selectedOption.destinationLabel}`
                      : undefined
                  }
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STAGE 3: TRIP CONFIRMATION & EXPLICIT APPROVAL PAGE (SECTION 7) */}
      {stage === "confirm" && selectedOption && pricing && hold && (
        <form onSubmit={handleConfirmAndPay} className="cos-glass rounded-[28px] p-6 space-y-5 max-w-3xl mx-auto">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-extrabold flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[#0066FF]" /> Final Trip Confirmation &amp; Payment Approval
              </h2>
              <p className="text-xs text-slate-500">
                Hold Ref: <strong>{hold.holdCode}</strong> • {selectedOption.originLabel} →{" "}
                {selectedOption.destinationLabel}
              </p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold tabular-nums ${
                holdSecondsLeft < 180
                  ? "bg-red-100 text-red-700"
                  : "bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300"
              }`}
            >
              <Clock className="w-3.5 h-3.5" /> Hold expires in {holdMin}:
              {String(holdSec).padStart(2, "0")}
            </span>
          </div>

          {freshApprovalNotice && (
            <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{freshApprovalNotice}</span>
            </div>
          )}

          {/* Verified Segments */}
          <div className="space-y-2 text-xs">
            {selectedOption.segments.map((s) => (
              <div key={s.id} className="cos-card p-3.5 flex flex-wrap justify-between gap-2">
                <div>
                  <p className="font-bold">
                    #{s.segmentOrder} {TRANSPORT_MODES[s.mode]?.label || s.mode} — {s.providerName}
                  </p>
                  <p className="text-slate-500">
                    {s.fromName} → {s.toName} • Cancellation: {s.cancellationPolicy}
                  </p>
                </div>
                <span className="font-extrabold tabular-nums">{formatINR(s.fareInr)}</span>
              </div>
            ))}
          </div>

          {/* Passengers */}
          <div className="space-y-2 text-xs">
            <p className="font-bold">Passenger Details ({passengers.length}) *</p>
            {passengers.map((p, idx) => (
              <div key={idx} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  required
                  value={p.fullName}
                  onChange={(e) =>
                    setPassengers((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, fullName: e.target.value } : x))
                    )
                  }
                  placeholder={`Passenger ${idx + 1} Full Name`}
                  className="cos-input sm:col-span-2 px-3.5 py-2 text-sm"
                />
                <input
                  value={p.seatPreference}
                  onChange={(e) =>
                    setPassengers((prev) =>
                      prev.map((x, i) => (i === idx ? { ...x, seatPreference: e.target.value } : x))
                    )
                  }
                  placeholder="Seat preference"
                  className="cos-input px-3 py-2 text-xs"
                />
              </div>
            ))}
          </div>

          {/* Payment Method & Promo */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-bold mb-1">Unified Payment Method</label>
              <select
                value={paymentMethod}
                onChange={(e) =>
                  setPaymentMethod(e.target.value as "upi" | "card" | "netbanking" | "wallet")
                }
                className="cos-input w-full px-3.5 py-2.5"
              >
                <option value="upi">UPI (GPay / PhonePe / Paytm)</option>
                <option value="card">Credit / Debit Card (Tokenized)</option>
                <option value="netbanking">Net Banking</option>
                <option value="wallet">Digital Wallet</option>
              </select>
            </div>
            <div>
              <label htmlFor="auto-promo-input" className="block font-bold mb-1">
                Promo Code (Optional: WELCOME10)
              </label>
              <div className="flex gap-2">
                <input
                  id="auto-promo-input"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  placeholder="WELCOME10"
                  className="cos-input flex-1 px-3.5 py-2.5 uppercase"
                />
                <button
                  type="button"
                  onClick={handleApplyPromo}
                  disabled={!promoCode.trim()}
                  className="cos-btn-secondary px-3.5 py-2 text-xs"
                >
                  Apply
                </button>
              </div>
              {promoStatusMsg && (
                <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-1">
                  {promoStatusMsg}
                </p>
              )}
            </div>
          </div>

          {/* Price Summary */}
          <div className="cos-card p-4 text-xs space-y-1.5">
            <div className="flex justify-between">
              <span>Verified Segment Fares</span>
              <span className="tabular-nums">{formatINR(pricing.subtotalInr)}</span>
            </div>
            <div className="flex justify-between text-slate-500">
              <span>Platform Service Fee</span>
              <span className="tabular-nums">{formatINR(pricing.convenienceFeeInr)}</span>
            </div>
            <div className="flex justify-between text-slate-500">
              <span>GST (5%)</span>
              <span className="tabular-nums">{formatINR(pricing.gstAmountInr)}</span>
            </div>
            {appliedDiscountInr > 0 && (
              <div className="flex justify-between text-emerald-600 font-semibold">
                <span>Verified Promo Discount ({promoCode})</span>
                <span className="tabular-nums">-{formatINR(appliedDiscountInr)}</span>
              </div>
            )}
            <div className="flex justify-between font-extrabold text-base pt-2 border-t border-slate-200 dark:border-slate-800">
              <span>Estimated total</span>
              <span className="tabular-nums text-[#0066FF]">
                {formatINR(Math.max(0, pricing.totalPayableInr - appliedDiscountInr))}
              </span>
            </div>
          </div>

          {demoCheckoutEnabled ? <label className="flex items-start gap-2.5 text-xs cursor-pointer p-3 rounded-2xl bg-slate-100/80 dark:bg-slate-800/70">
            <input
              type="checkbox"
              checked={termsAccepted}
              onChange={(e) => setTermsAccepted(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              I explicitly approve this verified itinerary, individual provider cancellation rules, separate-ticket connection disclosures, and authorize TravelOne to process{" "}
              <strong>{formatINR(Math.max(0, pricing.totalPayableInr - appliedDiscountInr))}</strong> and book all segments.
            </span>
          </label> : <p role="status" className="rounded-2xl bg-slate-100/80 p-3 text-xs dark:bg-slate-800/70">
            TravelOne cannot take payment or book this trip here. Use the provider links in the{" "}
            <Link className="underline" href="/plan">journey planner</Link> to continue.
          </p>}

          {/* Confirmation actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setStage("requirements")}
                className="cos-btn-secondary px-3.5 py-2 text-xs"
              >
                Modify Trip
              </button>
              <button
                type="button"
                onClick={() => setStage("options")}
                className="cos-btn-secondary px-3.5 py-2 text-xs"
              >
                Find Alternative
              </button>
              <button
                type="button"
                onClick={() => {
                  setHold(null);
                  setStage("requirements");
                }}
                className="cos-btn-secondary px-3.5 py-2 text-xs text-red-600"
              >
                Cancel
              </button>
            </div>
            <button
              type="submit"
              disabled={!demoCheckoutEnabled || holdSecondsLeft === 0 || !termsAccepted}
              className="cos-btn-primary px-6 py-3 text-sm"
            >
              <CreditCard className="w-4 h-4" /> {demoCheckoutEnabled ? `Confirm and Pay ${formatINR(Math.max(0, pricing.totalPayableInr - appliedDiscountInr))}` : "Checkout unavailable"}
            </button>
          </div>
        </form>
      )}

      {/* Live Gateway Payment Verification Panel (Razorpay / Stripe 2-step) */}
      {stage === "confirm" && liveCheckoutOrder && (
        <div className="cos-glass rounded-[26px] p-5 max-w-3xl mx-auto space-y-3 border-2 border-[var(--cos-accent)] cos-pop-enter text-xs">
          <p className="font-extrabold text-sm cos-accent-text">
            Complete Live {liveCheckoutOrder.gateway.toUpperCase()} Verification ({liveCheckoutOrder.gatewayOrderId})
          </p>
          <p className="text-slate-500">
            After authorizing {formatINR(liveCheckoutOrder.amountInr)} in your {liveCheckoutOrder.gateway} checkout sheet, verify the gateway payment reference below to trigger the Booking Orchestrator:
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              value={liveGatewayPayId}
              onChange={(e) => setLiveGatewayPayId(e.target.value)}
              placeholder="Gateway Payment ID (e.g., pay_... or pi_...)"
              className="cos-input px-3 py-2"
            />
            {liveCheckoutOrder.gateway === "razorpay" && (
              <input
                value={liveGatewaySig}
                onChange={(e) => setLiveGatewaySig(e.target.value)}
                placeholder="Razorpay HMAC Signature"
                className="cos-input px-3 py-2"
              />
            )}
          </div>
          <button
            type="button"
            onClick={async () => {
              const vRes = await fetch("/api/payments/verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  paymentOrderId: liveCheckoutOrder.id,
                  gatewayPaymentId: liveGatewayPayId.trim(),
                  gatewaySignature: liveGatewaySig.trim() || undefined,
                }),
              });
              const vData = await vRes.json();
              if (!vRes.ok) {
                notify(vData.error || "Payment verification failed.", "error");
                return;
              }
              setLiveCheckoutOrder(null);
              notify("Payment verified cryptographically! Executing booking…", "success");
              setStage("progress");
              const exRes = await fetch("/api/bookings/execute", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  tripRequestId,
                  paymentOrderId: liveCheckoutOrder.id,
                  idempotencyKey: `exec-${liveCheckoutOrder.id}`,
                }),
              });
              const exData = await exRes.json();
              if (exRes.ok) {
                setBookingId(exData.booking.id);
                setBookingCode(exData.booking.bookingCode);
                setLifecycleState(exData.booking.lifecycleState);
                setBookingEvents(exData.booking.events || []);
                const tRes = await fetch(`/api/bookings/${exData.booking.id}/tickets`);
                if (tRes.ok) setMasterTickets((await tRes.json()).masterItinerary.tickets || []);
                setStage("tickets");
              } else {
                notify(exData.error || "Orchestration failed.", "error");
                setStage("confirm");
              }
            }}
            className="cos-btn-primary px-5 py-2 text-xs"
          >
            Verify Gateway Signature &amp; Execute Booking
          </button>
        </div>
      )}

      {/* STAGE 4: REAL-TIME BOOKING PROGRESS SCREEN */}
      {stage === "progress" && (
        <div className="cos-glass rounded-[28px] p-8 max-w-xl mx-auto space-y-5 text-center cos-pop-enter">
          <div className="h-2 w-full rounded-full overflow-hidden bg-slate-200 dark:bg-slate-800"><div className="h-full w-full cos-progress-shimmer rounded-full" /></div>
          <Loader2 className="w-10 h-10 text-[#0066FF] animate-spin mx-auto" />
          <h2 className="text-lg font-extrabold">Autonomous Booking Orchestrator Running</h2>
          <div className="text-left space-y-2 text-xs">
            {progressSteps.map((msg, i) => (
              <div
                key={i}
                className="p-3 rounded-2xl bg-slate-100/80 dark:bg-slate-800/80 flex items-center gap-2 font-medium"
              >
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>{msg}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* STAGE 5: UNIFIED MASTER TICKET WALLET & LIFECYCLE AUDIT */}
      {stage === "tickets" && bookingId && (
        <div className="space-y-5">
          <div className="cos-glass rounded-[26px] p-5 flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-bold text-emerald-600 uppercase">
                Master Booking • {lifecycleState}
              </p>
              <h2 className="text-xl font-extrabold flex items-center gap-2">
                <Ticket className="w-5 h-5 text-[#0066FF]" /> {bookingCode} — Master Travel Wallet
              </h2>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  saveBookingToOfflineWallet({
                    bookingId,
                    bookingCode,
                    originAddress: pickupAddress,
                    destinationAddress,
                    savedAt: new Date().toISOString(),
                    tickets: masterTickets.map((t) => ({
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
                  notify("Saved QR boarding passes for offline viewing.", "success");
                }}
                className="cos-btn-secondary px-3.5 py-2 text-xs text-[#0066FF]"
              >
                <DownloadCloud className="w-4 h-4" /> Save Offline
              </button>
              <a
                href={`/api/bookings/${bookingId}/tickets?format=ics`}
                className="cos-btn-secondary px-3.5 py-2 text-xs"
              >
                <CalendarPlus className="w-4 h-4" /> Add to Calendar (.ics)
              </a>
              <Link
                href={`/live/${bookingId}/invoice`}
                className="cos-btn-secondary px-3.5 py-2 text-xs"
              >
                <Printer className="w-4 h-4" /> PDF / Print Receipt
              </Link>
              <Link href={`/live/${bookingId}`} className="cos-btn-primary px-4 py-2 text-xs">
                <Radio className="w-4 h-4" /> Live Travel Assistant
              </Link>
              {lifecycleState === "BOOKING_CONFIRMED" && (
                <button
                  type="button"
                  onClick={handleCancelAndRefund}
                  className="cos-btn-secondary px-3.5 py-2 text-xs text-red-600"
                >
                  <XCircle className="w-4 h-4" /> Cancel &amp; Refund
                </button>
              )}
            </div>
          </div>

          {ticketDisclaimer && (
            <div className="px-4 py-2.5 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
              <strong>Important:</strong> {ticketDisclaimer}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {masterTickets.map((t) => (
              <div key={t.segmentId} className="cos-card p-4 flex gap-4 items-center">
                <img
                  src={t.qrDataUrl}
                  alt={`QR Code for Segment ${t.segmentOrder}`}
                  className="w-24 h-24 rounded-xl border border-slate-200 bg-white p-1 shrink-0"
                />
                <div className="min-w-0 flex-1 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded-full bg-[#0066FF] text-white text-[10px] font-bold uppercase">
                      Seg #{t.segmentOrder} • {t.mode}
                    </span>
                    <span className="font-bold uppercase text-emerald-600">{t.status}</span>
                  </div>
                  <p className="font-bold text-sm truncate">{t.providerName}</p>
                  <p className="truncate">
                    {t.fromName} → {t.toName}
                  </p>
                  <p className="font-mono text-[11px] font-bold">
                    Ref / PNR: {t.providerBookingRef || "External"}
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <a
                      href={t.mapsNavigationUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[#0066FF] font-semibold hover:underline"
                    >
                      <Navigation className="w-3 h-3" /> Navigate
                    </a>
                    {t.externalBookingUrl && (
                      <a
                        href={t.externalBookingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-slate-600 dark:text-slate-300 underline"
                      >
                        Provider Portal
                      </a>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Orchestrator Audit Events */}
          <div className="cos-card p-5 space-y-2.5 text-xs">
            <h3 className="font-bold text-sm flex items-center gap-2">
              <RefreshCw className="w-4 h-4 text-[#0066FF]" /> Booking Orchestration Timeline
            </h3>
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {bookingEvents.map((ev) => (
                <div key={ev.id} className="py-2 flex flex-wrap justify-between gap-2">
                  <span>
                    <strong className="mr-2 text-[#0066FF]">[{ev.lifecycleState}]</strong>
                    {ev.stageMessage}
                  </span>
                  <span className="text-slate-400">
                    {new Date(ev.createdAt).toLocaleTimeString("en-IN")}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
