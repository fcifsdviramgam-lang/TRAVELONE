"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { rideProvidersFor } from "@/lib/providers/ride-handoff";
import { RideProviderHandoff } from "@/components/RideProviderHandoff";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Compass,
  Search,
  LocateFixed,
  Clock,
  Leaf,
  Footprints,
  ShieldCheck,
  ExternalLink,
  CheckCircle2,
  Scale,
  AlertTriangle,
  CloudSun,
  Plus,
  X,
  Moon,
  Sun,
} from "lucide-react";
import { useUiFeedback } from "@/components/UiFeedback";
import JourneyMap from "@/components/JourneyMap";
import FluidCloudPill from "@/components/FluidCloudPill";
import LocationAutocompleteInput from "@/components/LocationAutocompleteInput";
import {
  TRANSPORT_MODES,
  type CompleteJourneyOption,
  type TransportMode,
} from "@/lib/providers/types";
import { formatMoney, type CurrencyCode } from "@/lib/currency";
import type { WeatherAdvisory } from "@/lib/weather";

interface SavedAddr {
  id: string;
  label: string;
  address: string;
  city: string;
}

interface SavedPax {
  id: string;
  fullName: string;
  ageCategory: string;
  accessibilityNeeds?: string | null;
}

interface ExtraStop {
  origin: string;
  destination: string;
  travelDate: string;
  departureTime: string;
}

interface MultiCityLegResult {
  legIndex: number;
  origin: string;
  destination: string;
  travelDate: string;
  options: CompleteJourneyOption[];
}

function formatMins(totalMin: number): string {
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function formatTimeIST(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

function PlannerInner() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [currency, setCurrency] = useState<CurrencyCode>("INR");
  const [tripType, setTripType] = useState<"one_way" | "round_trip" | "multi_city">(
    (searchParams.get("tripType") as "one_way" | "round_trip" | "multi_city") || "one_way"
  );
  const [origin, setOrigin] = useState(searchParams.get("origin") || "Mehsana, Gujarat");
  const [destination, setDestination] = useState(
    searchParams.get("destination") || "Mumbai Airport (BOM)"
  );
  const [travelDate, setTravelDate] = useState(
    searchParams.get("travelDate") || new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  );
  const [returnDate, setReturnDate] = useState(
    searchParams.get("returnDate") || new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10)
  );
  const [departureTime, setDepartureTime] = useState(searchParams.get("departureTime") || "07:00");
  const [extraStops, setExtraStops] = useState<ExtraStop[]>([
    {
      origin: "Mumbai, Maharashtra",
      destination: "Goa",
      travelDate: new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10),
      departureTime: "09:00",
    },
  ]);

  const [adults, setAdults] = useState(Number(searchParams.get("adults") || 1));
  const [children, setChildren] = useState(0);
  const [seniors, setSeniors] = useState(Number(searchParams.get("seniors") || 0));
  const [luggage, setLuggage] = useState<"light" | "medium" | "heavy">(
    (searchParams.get("luggage") as "light" | "medium" | "heavy") || "medium"
  );
  const [budgetInr, setBudgetInr] = useState(searchParams.get("budgetInr") || "");
  const [accessibleOnly, setAccessibleOnly] = useState(false);
  const [avoidFlights, setAvoidFlights] = useState(false);
  const [maxTransfers, setMaxTransfers] = useState("");
  const [filterMode, setFilterMode] = useState<string>(searchParams.get("preferredMode") || "");

  const [journeys, setJourneys] = useState<CompleteJourneyOption[]>([]);
  const [returnJourneys, setReturnJourneys] = useState<CompleteJourneyOption[]>([]);
  const [multiCityLegs, setMultiCityLegs] = useState<MultiCityLegResult[]>([]);
  const [weather, setWeather] = useState<WeatherAdvisory | null>(null);
  const { notify } = useUiFeedback();
  const [dark, setDark] = useState(false);
  const [disclaimer, setDisclaimer] = useState("");
  const [relaxedNotice, setRelaxedNotice] = useState<string | null>(null);
  const [checkoutIdempotencyKey, setCheckoutIdempotencyKey] = useState("");
  const [activeLegView, setActiveLegView] = useState<"outbound" | "return">("outbound");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showCompare, setShowCompare] = useState(false);
  const [loading, setLoading] = useState(false);

  // User Saved Addresses & Saved Passengers (auto-loaded when signed in)
  const replaceBookingCode = searchParams.get("replaceBooking") || "";
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState<SavedAddr[]>([]);
  const [savedPassengers, setSavedPassengers] = useState<SavedPax[]>([]);

  // Unified Booking Checkout Modal
  const [bookingJourney, setBookingJourney] = useState<CompleteJourneyOption | null>(null);
  const [checkoutPassengers, setCheckoutPassengers] = useState<{ fullName: string; ageCategory: "adult" | "child" | "senior" | "infant" }[]>([{ fullName: "", ageCategory: "adult" }]);
  const [promoCode, setPromoCode] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"upi" | "card" | "netbanking" | "wallet">("upi");
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [bookingSubmitting, setBookingSubmitting] = useState(false);
  const [bookingError, setBookingError] = useState("");

  useEffect(() => {
    const isDark = localStorage.getItem("t1_theme") === "dark";
    setDark(isDark);
    document.documentElement.classList.toggle("dark", isDark);

    try {
      const savedDraft = sessionStorage.getItem("t1_pending_checkout");
      if (savedDraft) {
        const parsed = JSON.parse(savedDraft);
        if (parsed?.journey) {
          setBookingJourney(parsed.journey);
          if (Array.isArray(parsed.passengers) && parsed.passengers.length > 0) {
            setCheckoutPassengers(parsed.passengers);
          }
          if (parsed.promoCode) setPromoCode(parsed.promoCode);
          setCheckoutIdempotencyKey(
            typeof crypto !== "undefined" && crypto.randomUUID
              ? crypto.randomUUID()
              : `bk-${Date.now()}`
          );
          sessionStorage.removeItem("t1_pending_checkout");
        }
      }
    } catch {
      // Ignore malformed session draft
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowCompare(false);
        setBookingJourney(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    localStorage.setItem("t1_theme", next ? "dark" : "light");
    document.documentElement.classList.toggle("dark", next);
  };

  const openCheckoutModal = (journey: CompleteJourneyOption) => {
    const slots: { fullName: string; ageCategory: "adult" | "child" | "senior" | "infant" }[] = [];
    for (let i = 0; i < adults; i++) slots.push({ fullName: "", ageCategory: "adult" });
    for (let i = 0; i < seniors; i++) slots.push({ fullName: "", ageCategory: "senior" });
    for (let i = 0; i < children; i++) slots.push({ fullName: "", ageCategory: "child" });
    if (slots.length === 0) slots.push({ fullName: "", ageCategory: "adult" });

    // Pre-fill from saved passengers where available
    slots.forEach((slot, idx) => {
      if (savedPassengers[idx]?.fullName) {
        slot.fullName = savedPassengers[idx].fullName;
      }
    });

    setCheckoutPassengers(slots);
    setBookingJourney(journey);
    setBookingError("");
    setCheckoutIdempotencyKey(
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `bk-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    );
  };

  useEffect(() => {
    Promise.all([fetch("/api/profile/addresses"), fetch("/api/profile/passengers")])
      .then(async ([aRes, pRes]) => {
        if (aRes.ok) {
          setIsAuthenticated(true);
          setSavedAddresses((await aRes.json()).addresses || []);
        }
        if (pRes.ok) {
          setIsAuthenticated(true);
          const pax = (await pRes.json()).passengers || [];
          setSavedPassengers(pax);
        }
      })
      .catch(() => {});
  }, []);

  const runSearch = async () => {
    if (!origin.trim() || !destination.trim()) return;
    setLoading(true);
    try {
      const res = await fetch("/api/journeys/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          origin: origin.trim(),
          destination: destination.trim(),
          tripType,
          travelDate,
          departureTime,
          returnDate: tripType === "round_trip" ? returnDate : undefined,
          extraStops: tripType === "multi_city" ? extraStops : undefined,
          adults,
          children,
          seniors,
          luggage,
          budgetInr: budgetInr ? Number(budgetInr) : undefined,
          accessibleOnly,
          maxTransfers: maxTransfers !== "" ? Number(maxTransfers) : undefined,
          preferredModes: filterMode ? [filterMode as TransportMode] : undefined,
          avoidModes: avoidFlights ? ["flight"] : undefined,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setJourneys(data.journeys || []);
        setReturnJourneys(data.returnJourneys || []);
        setMultiCityLegs(data.multiCityLegs || []);
        setWeather(data.weather || null);
        setDisclaimer(data.disclaimer || "");
        setRelaxedNotice(data.filtersRelaxed ? data.relaxedNotice : null);
        setActiveLegView("outbound");
        setSelectedId(data.journeys?.[0]?.id || null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runSearch();
  }, []);

  const detectGps = () => {
    if (!navigator.geolocation) {
      notify("Geolocation is not supported in this browser.", "error");
      return;
    }
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const res = await fetch(
        `/api/journeys/search?lat=${pos.coords.latitude}&lng=${pos.coords.longitude}`
      );
      if (res.ok) {
        const d = await res.json();
        if (d.label) setOrigin(d.label);
      }
    });
  };

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 4) return prev;
      return [...prev, id];
    });
  };

  const submitUnifiedBooking = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bookingJourney) return;
    setBookingError("");
    setBookingSubmitting(true);
    try {
      const res = await fetch("/api/bookings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originAddress: bookingJourney.originLabel,
          destinationAddress: bookingJourney.destinationLabel,
          journeyCategory: bookingJourney.category,
          connectionType: bookingJourney.connectionType,
          totalDurationMin: bookingJourney.totalDurationMin,
          totalCarbonKg: bookingJourney.totalCarbonKg,
          paymentMethod,
          promoCode: promoCode.trim() || undefined,
          idempotencyKey: checkoutIdempotencyKey || undefined,
          quoteToken: bookingJourney.quoteToken || undefined,
          simulateFailSegmentOrder: simulateFailure
            ? bookingJourney.segments[bookingJourney.segments.length - 1]?.segmentOrder
            : undefined,
          passengers: checkoutPassengers.map((p, idx) => ({
            fullName: p.fullName.trim() || `Traveler ${idx + 1}`,
            ageCategory: p.ageCategory,
          })),
          segments: bookingJourney.segments,
        }),
      });
      const data = await res.json();
      if (res.status === 401) {
        try {
          sessionStorage.setItem(
            "t1_pending_checkout",
            JSON.stringify({ journey: bookingJourney, passengers: checkoutPassengers, promoCode })
          );
        } catch {
          // Ignore storage quota errors
        }
        setBookingError("Please sign in first — your selected journey & passenger details are saved.");
        return;
      }
      if (!res.ok) {
        setBookingError(data.error || "Booking failed");
        return;
      }
      router.push(`/live/${data.booking.id}`);
    } finally {
      setBookingSubmitting(false);
    }
  };

  const activeList = activeLegView === "return" && returnJourneys.length ? returnJourneys : journeys;
  const selectedJourney = activeList.find((j) => j.id === selectedId) || activeList[0] || null;
  const comparedJourneys = activeList.filter((j) => compareIds.includes(j.id));

  return (
    <div className="min-h-screen text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 px-4 sm:px-6 pt-3">
        <div className="max-w-7xl mx-auto cos-glass rounded-full h-14 px-4 flex items-center justify-between gap-2">
        <Link href="/" className="flex items-center gap-2 font-extrabold">
          <span
            className="w-8 h-8 rounded-2xl flex items-center justify-center text-white shadow-cos-glow"
            style={{ background: "linear-gradient(145deg, #1a7aff 0%, #0052cc 100%)" }}
          >
            <Compass className="w-4 h-4" />
          </span>
          <span>TravelOne</span>
        </Link>
        <div className="hidden lg:flex">
          <FluidCloudPill authenticated={isAuthenticated} />
        </div>
        <div className="flex items-center gap-3 text-xs font-medium">
          <select
            value={currency}
            onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
            aria-label="Currency"
            className="px-3 py-1.5 rounded-full bg-slate-200/70 dark:bg-slate-800/80 text-xs font-semibold border-0"
          >
            <option value="INR">INR (₹)</option>
            <option value="USD">USD ($)</option>
            <option value="EUR">EUR (€)</option>
            <option value="AED">AED</option>
          </select>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Toggle dark mode"
            className="p-2 rounded-full bg-slate-200/70 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            {dark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          </button>
          <Link href="/dashboard" className="hover:text-blue-600">Dashboard</Link>
          <Link href="/live" className="hover:text-blue-600">Live</Link>
          <Link href="/ai" className="hover:text-blue-600">TravelOne AI</Link>
          {compareIds.length >= 2 && (
            <button
              onClick={() => setShowCompare(true)}
              className="cos-btn-primary px-3.5 py-1.5 text-xs"
            >
              <Scale className="w-3.5 h-3.5" /> Compare ({compareIds.length}/4)
            </button>
          )}
        </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-5">
        {replaceBookingCode && (
          <div className="px-4 py-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
            <span>
              <strong>Disruption Recovery Mode:</strong> Selecting a replacement connection for delayed booking <strong>{replaceBookingCode}</strong>. Confirming a replacement requires your explicit approval at checkout.
            </span>
            <Link href="/live" className="underline font-bold shrink-0">Back to Live</Link>
          </div>
        )}

        {/* Search & Filters Card */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runSearch();
          }}
          className="cos-glass rounded-[26px] p-5 space-y-3.5 shadow-cos-soft"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="cos-segment text-xs font-semibold">
              {[
                { id: "one_way", label: "One-Way" },
                { id: "round_trip", label: "Round-Trip" },
                { id: "multi_city", label: "Multi-City" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTripType(t.id as "one_way" | "round_trip" | "multi_city")}
                  className={`px-3.5 py-1.5 rounded-full transition-all ${
                    tripType === t.id
                      ? "bg-white dark:bg-slate-900 text-blue-600 shadow-sm"
                      : "text-slate-600 dark:text-slate-400"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {savedAddresses.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-slate-500">Saved:</span>
                {savedAddresses.map((addr) => (
                  <button
                    key={addr.id}
                    type="button"
                    onClick={() => setOrigin(`${addr.address}, ${addr.city}`)}
                    className="px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-medium hover:underline"
                  >
                    {addr.label}: {addr.city}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
            <div className="md:col-span-3">
              <label className="block text-[11px] font-medium text-slate-500 mb-1">From</label>
              <div className="flex gap-1">
                <LocationAutocompleteInput
                  required
                  value={origin}
                  onChange={setOrigin}
                  className="w-full px-3 py-2 cos-input text-xs"
                />
                <button
                  type="button"
                  onClick={detectGps}
                  title="Use GPS location"
                  className="px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <LocateFixed className="w-3.5 h-3.5 text-blue-600" />
                </button>
              </div>
            </div>
            <div className="md:col-span-3">
              <label className="block text-[11px] font-medium text-slate-500 mb-1">To</label>
              <LocationAutocompleteInput
                required
                value={destination}
                onChange={setDestination}
                className="w-full px-3 py-2 cos-input text-xs"
              />
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                {tripType === "round_trip" ? "Depart / Return" : "Date & Time"}
              </label>
              <div className="flex gap-1">
                <input
                  type="date"
                  value={travelDate}
                  onChange={(e) => setTravelDate(e.target.value)}
                  className="w-1/2 px-2 py-2 cos-input text-xs"
                />
                {tripType === "round_trip" ? (
                  <input
                    type="date"
                    value={returnDate}
                    onChange={(e) => setReturnDate(e.target.value)}
                    className="w-1/2 px-2 py-2 cos-input text-xs"
                  />
                ) : (
                  <input
                    type="time"
                    value={departureTime}
                    onChange={(e) => setDepartureTime(e.target.value)}
                    className="w-1/2 px-2 py-2 cos-input text-xs"
                  />
                )}
              </div>
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Mode / Max Xfer</label>
              <div className="flex gap-1">
                <select
                  value={filterMode}
                  onChange={(e) => setFilterMode(e.target.value)}
                  className="w-1/2 px-2 py-2 cos-input text-xs"
                >
                  <option value="">All Modes</option>
                  {Object.values(TRANSPORT_MODES).map((m) => (
                    <option key={m.mode} value={m.mode}>
                      {m.shortLabel}
                    </option>
                  ))}
                </select>
                <select
                  value={maxTransfers}
                  onChange={(e) => setMaxTransfers(e.target.value)}
                  className="w-1/2 px-2 py-2 cos-input text-xs"
                >
                  <option value="">Any Xfer</option>
                  <option value="0">0 Xfer</option>
                  <option value="1">Max 1</option>
                  <option value="2">Max 2</option>
                </select>
              </div>
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={loading}
                className="cos-btn-primary w-full py-2.5 px-4 text-xs"
              >
                <Search className="w-3.5 h-3.5" /> {loading ? "Routing..." : "Search Routes"}
              </button>
            </div>
          </div>

          {/* Multi-City Extra Legs */}
          {tripType === "multi_city" && (
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              {extraStops.map((stop, idx) => (
                <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center text-xs">
                  <span className="sm:col-span-1 font-bold text-slate-500">Leg {idx + 2}</span>
                  <div className="sm:col-span-4">
                    <LocationAutocompleteInput
                      value={stop.origin}
                      onChange={(val) =>
                        setExtraStops((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, origin: val } : s))
                        )
                      }
                      className="w-full px-2.5 py-1.5 cos-input text-xs"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <LocationAutocompleteInput
                      value={stop.destination}
                      onChange={(val) =>
                        setExtraStops((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, destination: val } : s))
                        )
                      }
                      className="w-full px-2.5 py-1.5 cos-input text-xs"
                    />
                  </div>
                  <input
                    type="date"
                    value={stop.travelDate}
                    onChange={(e) =>
                      setExtraStops((prev) =>
                        prev.map((s, i) => (i === idx ? { ...s, travelDate: e.target.value } : s))
                      )
                    }
                    className="sm:col-span-2 px-2 py-1.5 cos-input text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setExtraStops((prev) => prev.filter((_, i) => i !== idx))}
                    className="sm:col-span-1 text-red-500 text-xs hover:underline"
                  >
                    Remove
                  </button>
                </div>
              ))}
              {extraStops.length < 3 && (
                <button
                  type="button"
                  onClick={() =>
                    setExtraStops((prev) => [
                      ...prev,
                      {
                        origin: prev[prev.length - 1]?.destination || destination,
                        destination: "Delhi",
                        travelDate: returnDate,
                        departureTime: "10:00",
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 text-xs text-blue-600 font-medium hover:underline"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Another City Leg
                </button>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4 text-xs pt-1 border-t border-slate-200 dark:border-slate-800">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={avoidFlights}
                onChange={(e) => setAvoidFlights(e.target.checked)}
              />
              <span>Avoid Flights</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={accessibleOnly}
                onChange={(e) => setAccessibleOnly(e.target.checked)}
              />
              <span>Accessible / Wheelchair Only</span>
            </label>
            <div className="inline-flex items-center gap-1.5">
              <span>Budget Cap (₹):</span>
              <input
                type="number"
                value={budgetInr}
                onChange={(e) => setBudgetInr(e.target.value)}
                placeholder="Any"
                className="w-24 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
            </div>
            <div className="inline-flex items-center gap-1.5">
              <span>Adults:</span>
              <input
                type="number"
                min={0}
                value={adults}
                onChange={(e) => setAdults(Number(e.target.value))}
                className="w-12 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
              <span>Children:</span>
              <input
                type="number"
                min={0}
                value={children}
                onChange={(e) => setChildren(Number(e.target.value))}
                className="w-12 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
              <span>Seniors:</span>
              <input
                type="number"
                min={0}
                value={seniors}
                onChange={(e) => setSeniors(Number(e.target.value))}
                className="w-12 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
            </div>
          </div>
        </form>

        {relaxedNotice && (
          <div className="px-4 py-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-800 dark:text-red-200 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              <strong>Filter Alert:</strong> {relaxedNotice}
            </span>
          </div>
        )}

        {/* Destination Live Weather Advisory + Transparency Banner */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {weather && (
            <div className="px-4 py-2.5 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-xs flex items-start gap-2.5">
              <CloudSun className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-blue-900 dark:text-blue-200">
                  {weather.city} Weather:{" "}
                  {weather.temperatureC !== null ? `${weather.temperatureC}°C • ` : ""}
                  {weather.condition}
                </p>
                <p className="text-blue-800/80 dark:text-blue-300">{weather.advisory}</p>
              </div>
            </div>
          )}
          {disclaimer && (
            <div className="px-4 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200">
              <strong>Data Transparency:</strong> {disclaimer}
            </div>
          )}
        </div>

        {/* Round-Trip Outbound / Return Switcher */}
        {tripType === "round_trip" && returnJourneys.length > 0 && (
          <div className="flex gap-2">
            <button
              onClick={() => {
                setActiveLegView("outbound");
                setSelectedId(journeys[0]?.id || null);
              }}
              className={`px-4 py-2 rounded-xl text-xs font-semibold ${
                activeLegView === "outbound"
                  ? "bg-blue-600 text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              }`}
            >
              Outbound: {origin} → {destination} ({journeys.length})
            </button>
            <button
              onClick={() => {
                setActiveLegView("return");
                setSelectedId(returnJourneys[0]?.id || null);
              }}
              className={`px-4 py-2 rounded-xl text-xs font-semibold ${
                activeLegView === "return"
                  ? "bg-blue-600 text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              }`}
            >
              Return ({returnDate}): {destination} → {origin} ({returnJourneys.length})
            </button>
          </div>
        )}

        {/* Main Split Layout: Journey Cards + Map */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-4">
            {activeList.map((j) => {
              const isSelected = selectedJourney?.id === j.id;
              const isCompared = compareIds.includes(j.id);
              return (
                <div
                  key={j.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedId(j.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedId(j.id);
                    }
                  }}
                  className={`cos-card p-5 border-2 cursor-pointer space-y-3 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0066FF] ${
                    isSelected
                      ? "border-blue-600"
                      : "border-slate-200 dark:border-slate-800 hover:border-blue-300"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2.5 py-0.5 rounded-full bg-[#0066FF] text-white text-[11px] font-bold">
                        {j.category}
                      </span>
                      {j.isSponsored && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-semibold">
                          Sponsored
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold">
                        {j.connectionType === "protected" ? "Direct / Protected" : "Self-Transfer"}
                      </span>
                    </div>
                    <div className="text-right">
                      <p className="text-xl font-extrabold">{formatMoney(j.totalFareInr, currency)}</p>
                      <p className="text-[11px] text-slate-500">
                        {formatTimeIST(j.departureAt)} → {formatTimeIST(j.arrivalAt)}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 py-1">
                    {j.segments.map((s, idx) => (
                      <React.Fragment key={s.id}>
                        <span
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-white text-xs font-semibold"
                          style={{ backgroundColor: TRANSPORT_MODES[s.mode]?.color || "#2563eb" }}
                        >
                          {TRANSPORT_MODES[s.mode]?.shortLabel || s.mode} • {formatMins(s.durationMin)}
                        </span>
                        {idx < j.segments.length - 1 && (
                          <span className="text-[10px] text-slate-500 font-medium">
                            → ({s.transferBufferMin}m) →
                          </span>
                        )}
                      </React.Fragment>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-3 text-xs text-slate-600 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" /> {formatMins(j.totalDurationMin)}
                    </span>
                    <span>• {j.transfersCount} transfer(s)</span>
                    <span className="inline-flex items-center gap-1">
                      <Footprints className="w-3.5 h-3.5" /> {j.walkingDistanceKm} km walk
                    </span>
                    <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                      <Leaf className="w-3.5 h-3.5" /> {j.totalCarbonKg} kg CO₂
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" /> {j.reliabilityScore}%
                    </span>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 p-2.5 rounded-lg">
                    <strong>Why recommended:</strong> {j.explanation}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <label
                      onClick={(e) => e.stopPropagation()}
                      className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={isCompared}
                        onChange={() => toggleCompare(j.id)}
                      />
                      <span>Compare ({compareIds.length}/4)</span>
                    </label>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openCheckoutModal(j);
                      }}
                      className="cos-btn-primary px-4 py-2 text-xs"
                    >
                      Book Journey
                    </button>
                  </div>
                </div>
              );
            })}

            {/* Multi-City Continuation Legs */}
            {tripType === "multi_city" && multiCityLegs.length > 0 && (
              <div className="space-y-3 pt-2">
                <h2 className="font-bold text-sm">Multi-City Continuation Legs</h2>
                {multiCityLegs.map((leg) => (
                  <div
                    key={leg.legIndex}
                    className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5"
                  >
                    <p className="font-bold text-xs text-blue-600">
                      Leg {leg.legIndex}: {leg.origin} → {leg.destination} ({leg.travelDate})
                    </p>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                      {leg.options.map((opt) => (
                        <div
                          key={opt.id}
                          className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1"
                        >
                          <p className="font-bold">{opt.category}</p>
                          <p className="text-blue-600 font-bold">
                            {formatMoney(opt.totalFareInr, currency)}
                          </p>
                          <p className="text-slate-500">
                            {formatMins(opt.totalDurationMin)} • {opt.modesUsed.join(" → ")}
                          </p>
                          <button
                            type="button"
                            onClick={() => openCheckoutModal(opt)}
                            className="mt-1 px-2.5 py-1 rounded cos-btn-primary text-[11px]"
                          >
                            Book Leg
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right Map + Segment Details */}
          <div className="lg:col-span-5 space-y-4">
            <div className="lg:sticky lg:top-20 space-y-4">
              <JourneyMap
                segments={selectedJourney?.segments || []}
                title={
                  selectedJourney
                    ? `${selectedJourney.category}: ${selectedJourney.originLabel} → ${selectedJourney.destinationLabel}`
                    : undefined
                }
              />

              {selectedJourney && (
                <div className="cos-card p-5 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-sm">Segment-by-Segment Itinerary</h3>
                    <span className="text-xs font-semibold text-blue-600">
                      {formatMoney(selectedJourney.totalFareInr, currency)}
                    </span>
                  </div>
                  <div className="space-y-2.5">
                    {selectedJourney.segments.map((s) => (
                      <div
                        key={s.id}
                        className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs space-y-1"
                      >
                        <div className="flex justify-between font-semibold">
                          <span>
                            #{s.segmentOrder} {TRANSPORT_MODES[s.mode]?.label || s.mode}
                          </span>
                          <span>{formatMoney(s.fareInr, currency)}</span>
                        </div>
                        <p className="text-slate-600 dark:text-slate-300">
                          {s.fromName} → {s.toName}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {s.providerName} • {formatTimeIST(s.scheduledDepartAt)} –{" "}
                          {formatTimeIST(s.scheduledArriveAt)} ({formatMins(s.durationMin)})
                        </p>
                        <RideProviderHandoff {...s} />
                        {!rideProvidersFor(s.mode).length && s.externalBookingUrl && (
                          <a
                            href={s.externalBookingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-blue-600 hover:underline font-medium"
                          >
                            Open Verified Provider Link <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Side-by-Side Comparison Modal */}
      {showCompare && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Side-by-Side Journey Comparison"
          className="fixed inset-0 z-50 bg-slate-950/35 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowCompare(false)}
        >
          <div
            className="w-full max-w-5xl rounded-[28px] cos-glass shadow-cos-float p-6 overflow-x-auto space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base">Side-by-Side Journey Comparison</h2>
              <button onClick={() => setShowCompare(false)}>
                <X className="w-4 h-4" />
              </button>
            </div>
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2 pr-3 text-slate-500">Metric</th>
                  {comparedJourneys.map((j) => (
                    <th key={j.id} className="py-2 px-3 font-bold">{j.category}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                <tr>
                  <td className="py-2 pr-3 font-medium">Total Est. Cost</td>
                  {comparedJourneys.map((j) => (
                    <td key={j.id} className="py-2 px-3 font-bold text-blue-600">
                      {formatMoney(j.totalFareInr, currency)}
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2 pr-3 font-medium">Total Duration</td>
                  {comparedJourneys.map((j) => (
                    <td key={j.id} className="py-2 px-3">{formatMins(j.totalDurationMin)}</td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2 pr-3 font-medium">Transfers / Walk</td>
                  {comparedJourneys.map((j) => (
                    <td key={j.id} className="py-2 px-3">
                      {j.transfersCount} xfer • {j.walkingDistanceKm} km
                    </td>
                  ))}
                </tr>
                <tr>
                  <td className="py-2 pr-3 font-medium">Carbon</td>
                  {comparedJourneys.map((j) => (
                    <td key={j.id} className="py-2 px-3">{j.totalCarbonKg} kg CO₂</td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Unified Saga Booking Checkout Modal */}
      {bookingJourney && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Review and Confirm Unified Booking"
          className="fixed inset-0 z-50 bg-slate-950/35 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setBookingJourney(null)}
        >
          <form
            onSubmit={submitUnifiedBooking}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-[28px] cos-glass shadow-cos-float p-6 space-y-4 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-base">Review &amp; Confirm Unified Booking</h2>
              <button type="button" onClick={() => setBookingJourney(null)}>
                <X className="w-4 h-4" />
              </button>
            </div>

            {bookingError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
                <span>{bookingError}</span>
                {bookingError.includes("sign in") && (
                  <Link href={`/login?next=${encodeURIComponent(`/plan?${searchParams.toString()}`)}`} className="underline font-bold">Sign In &amp; Resume</Link>
                )}
              </div>
            )}

            <div className="space-y-3 text-xs">
              {savedPassengers.length > 0 && (
                <div className="flex flex-wrap gap-1.5 items-center">
                  <span className="text-slate-500">Quick-Fill Saved:</span>
                  {savedPassengers.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        setCheckoutPassengers((prev) => {
                          const idx = prev.findIndex((s) => !s.fullName.trim());
                          const targetIdx = idx === -1 ? 0 : idx;
                          return prev.map((s, i) =>
                            i === targetIdx ? { ...s, fullName: p.fullName } : s
                          );
                        })
                      }
                      className="px-2.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950 text-[#0066FF] dark:text-sky-300 font-semibold"
                    >
                      + {p.fullName}
                    </button>
                  ))}
                </div>
              )}

              <div className="space-y-2">
                <label className="block font-semibold">
                  Passengers ({checkoutPassengers.length}) *
                </label>
                {checkoutPassengers.map((pax, idx) => (
                  <div key={idx} className="flex gap-2">
                    <input
                      required
                      value={pax.fullName}
                      onChange={(e) =>
                        setCheckoutPassengers((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, fullName: e.target.value } : item
                          )
                        )
                      }
                      placeholder={`Passenger ${idx + 1} Full Name (as on Gov ID)`}
                      className="cos-input flex-1 px-3.5 py-2 text-sm"
                    />
                    <span className="px-3 py-2 rounded-2xl bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold uppercase self-center">
                      {pax.ageCategory}
                    </span>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium mb-1">Payment Method</label>
                  <select
                    value={paymentMethod}
                    onChange={(e) =>
                      setPaymentMethod(e.target.value as "upi" | "card" | "netbanking" | "wallet")
                    }
                    className="w-full px-3 py-2 cos-input text-xs"
                  >
                    <option value="upi">UPI (GPay / PhonePe / Paytm)</option>
                    <option value="card">Credit / Debit Card</option>
                    <option value="netbanking">Net Banking</option>
                    <option value="wallet">Digital Wallet</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium mb-1">Promo Code (WELCOME10)</label>
                  <input
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                    placeholder="WELCOME10"
                    className="w-full px-3 py-2 cos-input text-xs uppercase"
                  />
                </div>
              </div>

              <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 space-y-1">
                <div className="flex justify-between">
                  <span>Segment Fares Subtotal</span>
                  <span>{formatMoney(bookingJourney.totalFareInr, currency)}</span>
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>Convenience Fee + GST (5%)</span>
                  <span>
                    {formatMoney(
                      49 + Math.round(((bookingJourney.totalFareInr + 49) * 5) / 100),
                      currency
                    )}
                  </span>
                </div>
                <div className="flex justify-between font-bold text-sm pt-1 border-t border-slate-200 dark:border-slate-800">
                  <span>Est. Payable</span>
                  <span>
                    {formatMoney(
                      bookingJourney.totalFareInr +
                        49 +
                        Math.round(((bookingJourney.totalFareInr + 49) * 5) / 100),
                      currency
                    )}
                  </span>
                </div>
              </div>

              {process.env.NODE_ENV !== "production" && (
                <label className="flex items-center gap-2 p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={simulateFailure}
                    onChange={(e) => setSimulateFailure(e.target.checked)}
                  />
                  <span className="inline-flex items-center gap-1">
                    <AlertTriangle className="w-3.5 h-3.5" /> Dev Only: Test Saga Rollback &amp; Auto-Refund
                  </span>
                </label>
              )}
            </div>

            <button
              type="submit"
              disabled={bookingSubmitting}
              className="cos-btn-primary w-full py-3 text-sm"
            >
              <CheckCircle2 className="w-4 h-4" />
              {bookingSubmitting ? "Orchestrating Booking..." : "Approve & Pay Securely"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

export default function PlanPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-slate-50 dark:bg-slate-950" />}>
      <PlannerInner />
    </Suspense>
  );
}
