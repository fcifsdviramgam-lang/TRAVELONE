"use client";

import React, { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Compass,
  Search,
  LocateFixed,
  Clock,
  Leaf,
  Footprints,
  ShieldCheck,
  Scale,
  AlertTriangle,
  CloudSun,
  Plus,
  X,
  Moon,
  Sun,
} from "lucide-react";
import { useUiFeedback } from "@/components/UiFeedback";
import { LanguageProvider, useLanguage } from "@/components/LanguageContext";
import JourneyMap from "@/components/JourneyMap";
import FluidCloudPill from "@/components/FluidCloudPill";
import PlannerPlaceInput from "@/components/PlannerPlaceInput";
import PlannerRecommendation from "@/components/PlannerRecommendation";
import PlannerTripBrief from "@/components/PlannerTripBrief";
import type { TripBrief } from "@/lib/routing/trip-brief";
import { indiaDate } from "@/lib/routing/india-time";
import { backupFor, connectionsFor } from "@/lib/routing/connection-review";
import JourneyAvailability from "@/components/JourneyAvailability";
import { DuffelFlightOffers, type DuffelFlightSearch } from "@/components/DuffelFlightOffers";
import { doorPointSchema, doorSelectionIssue, pinLabel, type DoorPoint } from "@/lib/routing/door-location";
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

interface ExtraStop {
  originPoint?: DoorPoint;
  destinationPoint?: DoorPoint;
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
  recommendationToken?: string | null;
}

function formatMins(totalMin: number): string {
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function formatTimeIST(iso: string, locale = "en-IN"): string {
  return new Intl.DateTimeFormat(locale, {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

function PlannerInner() {
  const searchParams = useSearchParams();
  const { lang, setLang, t } = useLanguage();

  const [currency, setCurrency] = useState<CurrencyCode>("INR");
  const [tripType, setTripType] = useState<"one_way" | "round_trip" | "multi_city">(
    (searchParams.get("tripType") as "one_way" | "round_trip" | "multi_city") || "one_way"
  );
  const [originPoint, setOriginPoint] = useState<DoorPoint | null>(null);
  const [destinationPoint, setDestinationPoint] = useState<DoorPoint | null>(null);
  const [origin, setOrigin] = useState(searchParams.get("origin") || "");
  const [destination, setDestination] = useState(
    searchParams.get("destination") || ""
  );
  const [travelDate, setTravelDate] = useState(
    searchParams.get("travelDate") || indiaDate(new Date(), 1)
  );
  const [returnDate, setReturnDate] = useState(
    searchParams.get("returnDate") || indiaDate(new Date(), 3)
  );
  const [returnTime, setReturnTime] = useState(searchParams.get("returnTime") || "17:00");
  const [departureTime, setDepartureTime] = useState(searchParams.get("departureTime") || "07:00");
  const [requiredArrivalTime, setRequiredArrivalTime] = useState(searchParams.get("requiredArrivalTime") || "");
  const [requiredArrivalDate, setRequiredArrivalDate] = useState(searchParams.get("requiredArrivalDate") || "");
  const [extraStops, setExtraStops] = useState<ExtraStop[]>([]);
  const [roughSearch, setRoughSearch] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [resultCoverage, setResultCoverage] = useState<"doors" | "area" | null>(null);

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
  const [maxWalkKm, setMaxWalkKm] = useState("");
  const [searchedRoundTrip, setSearchedRoundTrip] = useState(false);
  const [filterMode, setFilterMode] = useState<string>(searchParams.get("preferredMode") || "");

  const [journeys, setJourneys] = useState<CompleteJourneyOption[]>([]);
  const [recommendationToken, setRecommendationToken] = useState<string | null>(null);
  const [returnRecommendationToken, setReturnRecommendationToken] = useState<string | null>(null);
  const [returnJourneys, setReturnJourneys] = useState<CompleteJourneyOption[]>([]);
  const [multiCityLegs, setMultiCityLegs] = useState<MultiCityLegResult[]>([]);
  const [weather, setWeather] = useState<WeatherAdvisory | null>(null);
  const { notify } = useUiFeedback();
  const [dark, setDark] = useState(false);
  const [disclaimer, setDisclaimer] = useState("");
  const [relaxedNotice, setRelaxedNotice] = useState<string | null>(null);
  const [reviewJourney, setReviewJourney] = useState<CompleteJourneyOption | null>(null);
  const [activeLegView, setActiveLegView] = useState<"outbound" | "return">("outbound");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [showCompare, setShowCompare] = useState(false);
  const compareDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = compareDialog.current;
    if (showCompare && dialog && !dialog.open) dialog.showModal();
    if (!showCompare && dialog?.open) dialog.close();
  }, [showCompare]);
  const [loading, setLoading] = useState(false);
  const [duffelFlightSearch, setDuffelFlightSearch] = useState<DuffelFlightSearch | null>(null);
  const flightSearchSequence = useRef(0);

  // User Saved Addresses & Saved Passengers (auto-loaded when signed in)
  const replaceBookingCode = searchParams.get("replaceBooking") || "";
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [savedAddresses, setSavedAddresses] = useState<SavedAddr[]>([]);
  useEffect(() => {
    const isDark = localStorage.getItem("t1_theme") === "dark";
    setDark(isDark);
    document.documentElement.classList.toggle("dark", isDark);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowCompare(false);
        setReviewJourney(null);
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

  useEffect(() => {
    fetch("/api/profile/addresses").then(async res => {
      if (!res.ok) return;
      setIsAuthenticated(true);
      setSavedAddresses((await res.json()).addresses || []);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!reviewJourney) return;
    const heading = document.getElementById("journey-availability-heading");
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: "nearest" });
  }, [reviewJourney]);

  function applyTripBrief(draft: TripBrief) {
    if (draft.origin && draft.destination) {
      if (draft.origin !== origin) { setOrigin(draft.origin); setOriginPoint(null); }
      if (draft.destination !== destination) { setDestination(draft.destination); setDestinationPoint(null); }
    }
    if (draft.budgetInr !== undefined) setBudgetInr(String(draft.budgetInr));
    if (draft.travelDate) setTravelDate(draft.travelDate);
    if (draft.requiredArrivalTime) { setRequiredArrivalTime(draft.requiredArrivalTime); setRequiredArrivalDate(""); }
    if (draft.adults !== undefined) setAdults(draft.adults);
    if (draft.luggage) setLuggage(draft.luggage);
    if (draft.maxWalkKm !== undefined) setMaxWalkKm(String(draft.maxWalkKm));
    if (draft.maxTransfers !== undefined) setMaxTransfers(String(draft.maxTransfers));
    if (draft.accessibleOnly) setAccessibleOnly(true);
    if (draft.avoidFlights) { setAvoidFlights(true); if (filterMode === "flight") setFilterMode(""); }
    setReviewJourney(null);
    setJourneys([]); setReturnJourneys([]); setMultiCityLegs([]); setCompareIds([]);
    setRecommendationToken(null); setReturnRecommendationToken(null);
    setRelaxedNotice(null); setWeather(null); setDisclaimer(""); setSearchedRoundTrip(false); setResultCoverage(null); setSearchError("");
  }

  const runSearch = async () => {
    if (loading) return;
    const requestId = ++flightSearchSequence.current;
    const precise = !roughSearch;
    const firstIssue = precise ? doorSelectionIssue(originPoint, destinationPoint) : null;
    if (firstIssue) { setSearchError(firstIssue.startsWith("Select both") ? t("chooseBothDoors") : t("chooseDifferentDoors")); return; }
    if (tripType === "multi_city") {
      if (!extraStops.length) { setSearchError(t("addLegOrOneWay")); return; }
      for (const [index, stop] of extraStops.entries()) {
        const issue = precise ? doorSelectionIssue(stop.originPoint, stop.destinationPoint) : null;
        if (issue) { setSearchError(`Leg ${index + 2}: ${issue}`); return; }
      }
    }
    if (!origin.trim() || !destination.trim()) { setSearchError(t("enterPickupDropoff")); return; }
    setSearchError("");
    setResultCoverage(null);
    setLoading(true);
    setSearchedRoundTrip(false);
    setReviewJourney(null);
    setRecommendationToken(null); setReturnRecommendationToken(null);
    setJourneys([]); setReturnJourneys([]); setMultiCityLegs([]); setCompareIds([]);
    setDuffelFlightSearch(null);
    setWeather(null); setDisclaimer(""); setRelaxedNotice(null);
    try {
      const res = await fetch("/api/journeys/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          origin: origin.trim(),
          originPoint: originPoint ?? undefined,
          destinationPoint: destinationPoint ?? undefined,
          requireKnownLocations: true,
          requireDoorPoints: precise,
          strictFilters: true,
          destination: destination.trim(),
          tripType,
          travelDate,
          departureTime,
          requiredArrivalTime: requiredArrivalTime || undefined,
          requiredArrivalDate: requiredArrivalTime ? requiredArrivalDate || undefined : undefined,
          returnDate: tripType === "round_trip" ? returnDate : undefined,
          returnTime: tripType === "round_trip" ? returnTime : undefined,
          extraStops: tripType === "multi_city" ? extraStops : undefined,
          adults,
          children,
          seniors,
          luggage,
          budgetInr: budgetInr ? Number(budgetInr) : undefined,
          accessibleOnly,
          maxTransfers: maxTransfers !== "" ? Number(maxTransfers) : undefined,
          maxWalkKm: maxWalkKm !== "" ? Number(maxWalkKm) : undefined,
          preferredModes: filterMode ? [filterMode as TransportMode] : undefined,
          avoidModes: avoidFlights ? ["flight"] : undefined,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setSearchedRoundTrip(tripType === "round_trip");
        setResultCoverage(precise ? "doors" : "area");
        setJourneys(data.journeys || []);
        setRecommendationToken(data.recommendationToken || null);
        setReturnRecommendationToken(data.returnRecommendationToken || null);
        setReturnJourneys(data.returnJourneys || []);
        setMultiCityLegs(data.multiCityLegs || []);
        setWeather(data.weather || null);
        setDisclaimer(data.disclaimer || "");
        setRelaxedNotice(data.filtersRelaxed ? data.relaxedNotice : null);
        setActiveLegView("outbound");
        setSelectedId(data.journeys?.[0]?.id || null);
        const flightEligible = tripType === "one_way" && !avoidFlights && (!filterMode || filterMode === "flight");
        if (flightEligible) {
          setDuffelFlightSearch({ status: "checking", offers: [] });
          void fetch("/api/journeys/duffel-offers", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              origin: origin.trim(), destination: destination.trim(), travelDate,
              adults: adults + seniors, seniors, children, budgetInr: budgetInr ? Number(budgetInr) : undefined,
              requiredArrivalTime: requiredArrivalTime || undefined,
              requiredArrivalDate: requiredArrivalTime ? requiredArrivalDate || undefined : undefined,
              accessibleOnly, luggage, tripType,
              maxTransfers: maxTransfers !== "" ? Number(maxTransfers) : undefined,
            }),
          }).then(async response => {
            const result = await response.json();
            if (requestId === flightSearchSequence.current) setDuffelFlightSearch({ ...result, offers: result.offers || [] });
          }).catch(() => {
            if (requestId === flightSearchSequence.current) setDuffelFlightSearch({ status: "unavailable", offers: [] });
          });
        } else {
          setDuffelFlightSearch({ status: "skipped", offers: [] });
        }
      } else {
        const data = await res.json();
        setSearchError(data.error || "Could not search for journeys.");
      }
    } catch {
      setSearchError(t("searchFailed"));
    } finally {
      setLoading(false);
    }
  };

  const detectGps = () => {
    if (!navigator.geolocation) {
      notify(t("geolocationUnsupported"), "error");
      return;
    }
    navigator.geolocation.getCurrentPosition((pos) => {
      if (!Number.isFinite(pos.coords.accuracy) || pos.coords.accuracy > 250) {
        notify(t("locationUnavailable"), "error");
        return;
      }
      const point = doorPointSchema.safeParse({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      if (!point.success) return notify(t("IndiaOnly"), "error");
      setOrigin(pinLabel(point.data)); setOriginPoint(point.data);
    }, () => notify(t("locationUnavailable"), "error"), { timeout: 8000, maximumAge: 30_000 });
  };

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 4) return prev;
      return [...prev, id];
    });
  };

  const activeList = activeLegView === "return" ? returnJourneys : journeys;
  const activeRecommendation = activeLegView === "return"
    ? returnRecommendationToken : recommendationToken;
  const selectedJourney = activeList.find((j) => j.id === selectedId) || activeList[0] || null;
  const comparedJourneys = activeList.filter((j) => compareIds.includes(j.id));
  const reviewGroup = reviewJourney
    ? multiCityLegs.find(leg => leg.options.includes(reviewJourney))?.options ?? activeList : [];
  const backup = reviewJourney ? backupFor(reviewJourney, reviewGroup) : undefined;

  return (
    <div className="min-h-screen text-slate-900 dark:text-slate-100">
      <header className="sticky top-0 z-30 px-4 sm:px-6 pt-3">
        <div className="max-w-7xl mx-auto cos-glass rounded-[24px] min-h-14 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2">
        <Link href="/" className="flex shrink-0 items-center gap-2 font-extrabold">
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
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-xs font-medium">
          <select aria-label={t("language")} value={lang} onChange={e => setLang(e.target.value as "en" | "hi" | "gu")}
            className="px-2 py-1.5 rounded-full bg-slate-200/70 dark:bg-slate-800/80 text-xs font-semibold border-0">
            <option value="en">English</option><option value="hi">हिंदी</option><option value="gu">ગુજરાતી</option>
          </select>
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
          <Link href="/dashboard" className="hidden xl:inline hover:text-blue-600">Dashboard</Link>
          <Link href="/live" className="hidden xl:inline hover:text-blue-600">Live</Link>
          <Link href="/ai" className="hidden xl:inline hover:text-blue-600">TravelOne AI</Link>
          {compareIds.length >= 2 && (
            <button
              onClick={() => setShowCompare(true)}
              className="hidden md:inline-flex cos-btn-primary px-3.5 py-1.5 text-xs"
            >
              <Scale className="w-3.5 h-3.5" /> Compare ({compareIds.length}/4)
            </button>
          )}
        </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-4 sm:p-6 space-y-5">
        {replaceBookingCode && (
          <div className="px-4 py-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
            <span>
              <strong>Disruption Recovery Mode:</strong> Selecting a replacement connection for delayed booking <strong>{replaceBookingCode}</strong>. Check the replacement with its provider. This does not change the existing booking.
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
          noValidate
          className="cos-glass rounded-[26px] p-5 space-y-3.5 shadow-cos-soft"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <h1 className="text-xl sm:text-2xl font-extrabold">{t("planFromDoor")}</h1>
              <p className="text-xs text-slate-600 dark:text-slate-300">{t("plannerDescription")}</p>
            </div>
            <Link className="text-xs font-semibold underline" href="/saved-journeys">{t("savedJourneys")}</Link>
          </div>
          <fieldset disabled={loading} aria-busy={loading} className="m-0 min-w-0 space-y-3.5 border-0 p-0 disabled:opacity-80">
          <label className="flex w-fit items-center gap-2 text-xs">
            <input type="checkbox" checked={roughSearch} onChange={e => { setRoughSearch(e.target.checked); setSearchError(""); }} />
            {t("cityOnly")}
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="cos-segment flex-wrap text-xs font-semibold">
              {[
                { id: "one_way", label: t("oneWay") },
                { id: "round_trip", label: t("roundTrip") },
                { id: "multi_city", label: t("multiCity") },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={tripType === t.id}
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
                    onClick={() => { setOrigin(`${addr.address}, ${addr.city}`); setOriginPoint(null); }}
                    className="px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 font-medium hover:underline"
                  >
                    {addr.label}: {addr.city}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-start">
            <div className="md:col-span-3">
              <p className="text-[11px] font-medium text-slate-500 mb-1">1. {t("pickupDoor")}</p>
              <PlannerPlaceInput value={origin} name={t("pickupDoor")} point={originPoint}
                onChange={(label, point) => { setOrigin(label); setOriginPoint(point ?? null); }} />
              <button type="button" onClick={detectGps} className="text-[11px] text-blue-600 dark:text-blue-300 underline">
                <LocateFixed className="w-3 h-3 inline mr-1" />{t("useMyLocation")}
              </button>
            </div>
            <div className="md:col-span-3">
              <p className="text-[11px] font-medium text-slate-500 mb-1">2. {t("dropoffDoor")}</p>
              <PlannerPlaceInput value={destination} name={t("dropoffDoor")} point={destinationPoint}
                onChange={(label, point) => { setDestination(label); setDestinationPoint(point ?? null); }} />
            </div>
            <div className="md:col-span-2">
              <div className="text-[11px] font-medium text-slate-500 mb-1">{t("dateTime")}</div>
              <div className="flex gap-1">
                <input type="date" required aria-label={t("travelDate")} value={travelDate} min={indiaDate()}
                  onChange={e => setTravelDate(e.target.value)} className="w-1/2 min-w-0 px-2 py-2 cos-input text-xs" />
                <input type="time" required aria-label={t("departureTime")} value={departureTime}
                  onChange={e => setDepartureTime(e.target.value)} className="w-1/2 min-w-0 px-2 py-2 cos-input text-xs" />
              </div>
              {tripType === "round_trip" && <>
                <div className="text-[11px] font-medium text-slate-500 mb-1 mt-2">{t("returnPickup")}</div>
                <div className="flex gap-1">
                  <input type="date" required aria-label={t("returnDate")} value={returnDate} min={travelDate}
                    onChange={e => setReturnDate(e.target.value)} className="w-1/2 min-w-0 px-2 py-2 cos-input text-xs" />
                  <input type="time" required aria-label={t("returnTime")} value={returnTime}
                    onChange={e => setReturnTime(e.target.value)} className="w-1/2 min-w-0 px-2 py-2 cos-input text-xs" />
                </div>
              </>}
            </div>
            <div className="md:col-span-2">
              <label className="block text-[11px] font-medium text-slate-500 mb-1">{t("modeMaxTransfers")}</label>
              <div className="flex gap-1">
                <select
                  aria-label="Transport mode"
                  value={filterMode}
                  onChange={(e) => setFilterMode(e.target.value)}
                  className="w-1/2 px-2 py-2 cos-input text-xs"
                >
                  <option value="">{t("allModes")}</option>
                  {Object.values(TRANSPORT_MODES).map((m) => (
                    <option key={m.mode} value={m.mode}>
                      {m.shortLabel}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Maximum transfers"
                  value={maxTransfers}
                  onChange={(e) => setMaxTransfers(e.target.value)}
                  className="w-1/2 px-2 py-2 cos-input text-xs"
                >
                  <option value="">{t("anyTransfers")}</option>
                  <option value="0">0 Xfer</option>
                  <option value="1">Max 1</option>
                  {[2, 3, 4, 5, 6].map(count => <option key={count} value={count}>Max {count}</option>)}
                </select>
              </div>
            </div>
            <div className="md:col-span-2">
              <button
                type="submit"
                disabled={loading}
                className="cos-btn-primary w-full py-2.5 px-4 text-xs"
              >
                <Search className="w-3.5 h-3.5" /> {loading ? t("findingRoutes") : roughSearch ? t("exploreAreaRoutes") : t("findDoorRoutes")}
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
                    <PlannerPlaceInput name={`Leg ${idx + 2} pickup`} point={stop.originPoint ?? null}
                      value={stop.origin}
                      onChange={(val, point) =>
                        setExtraStops((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, origin: val, originPoint: point } : s))
                        )
                      }
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <PlannerPlaceInput name={`Leg ${idx + 2} destination`} point={stop.destinationPoint ?? null}
                      value={stop.destination}
                      onChange={(val, point) =>
                        setExtraStops((prev) =>
                          prev.map((s, i) => (i === idx ? { ...s, destination: val, destinationPoint: point } : s))
                        )
                      }
                    />
                  </div>
                  <input
                    type="date"
                    aria-label={`Leg ${idx + 2} pickup date`}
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
                        origin: prev.length ? prev[prev.length - 1].destination : destination,
                        originPoint: prev.length ? prev[prev.length - 1].destinationPoint : destinationPoint ?? undefined,
                        destination: "",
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

          <details className="pt-1 border-t border-slate-200 dark:border-slate-800">
            <summary className="cursor-pointer py-2 text-xs font-semibold text-slate-700 dark:text-slate-200">{t("advancedFilters")}</summary>
          <div className="flex flex-wrap items-center gap-4 text-xs pt-1">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={avoidFlights}
                onChange={(e) => setAvoidFlights(e.target.checked)}
              />
              <span>{t("avoidFlights")}</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={accessibleOnly}
                onChange={(e) => setAccessibleOnly(e.target.checked)}
              />
              <span>{t("accessibleOnly")}</span>
            </label>
            <div className="inline-flex items-center gap-1.5">
              <label htmlFor="plan-budget">{t("budgetCap")}:</label>
              <input
                type="number"
                id="plan-budget" min={0} step="0.01"
                value={budgetInr}
                onChange={(e) => setBudgetInr(e.target.value)}
                placeholder="Any"
                className="w-24 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
            </div>
            <div className="inline-flex items-center gap-1.5">
              <label htmlFor="plan-walk">{t("maxWalking")}:</label>
              <input id="plan-walk" type="number" min={0} max={10} step="any" value={maxWalkKm}
                onChange={e => setMaxWalkKm(e.target.value)} placeholder="Any"
                className="w-20 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
            </div>
            <div className="inline-flex items-center gap-1.5">
              <label htmlFor="plan-arrival-by">{t("arriveBy")}:</label>
              <input id="plan-arrival-by" type="time" value={requiredArrivalTime}
                onChange={e => setRequiredArrivalTime(e.target.value)}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
              {requiredArrivalTime && <button type="button" className="underline" onClick={() => { setRequiredArrivalTime(""); setRequiredArrivalDate(""); }}>Clear</button>}
            </div>
            <div className="inline-flex items-center gap-1.5">
              <label htmlFor="plan-luggage">{t("luggage")}:</label>
              <select id="plan-luggage" value={luggage} onChange={e => setLuggage(e.target.value as "light" | "medium" | "heavy")}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs">
                <option value="light">{t("lightLuggage")}</option>
                <option value="medium">{t("mediumLuggage")}</option>
                <option value="heavy">{t("heavyLuggage")}</option>
              </select>
            </div>
            {requiredArrivalTime && <label className="inline-flex items-center gap-1.5">
              {t("arrivalDate")}:
              <input type="date" value={requiredArrivalDate || travelDate} min={travelDate}
                onChange={e => setRequiredArrivalDate(e.target.value)}
                className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
            </label>}
            {requiredArrivalTime && <p className="basis-full text-[11px] text-slate-600 dark:text-slate-300">{t("etaDeadlineHelp")}</p>}
            <div className="inline-flex items-center gap-1.5">
              <label htmlFor="plan-adults">{t("adults")}:</label>
              <input
                type="number"
                id="plan-adults" max={20}
                min={0}
                value={adults}
                onChange={(e) => setAdults(Number(e.target.value))}
                className="w-12 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
              <label htmlFor="plan-children">{t("children")}:</label>
              <input
                type="number"
                id="plan-children" max={15}
                min={0}
                value={children}
                onChange={(e) => setChildren(Number(e.target.value))}
                className="w-12 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
              <label htmlFor="plan-seniors">{t("seniors")}:</label>
              <input
                type="number"
                id="plan-seniors" max={15}
                min={0}
                value={seniors}
                onChange={(e) => setSeniors(Number(e.target.value))}
                className="w-12 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
              />
            </div>
          </div>
          </details>
          <PlannerTripBrief disabled={loading} onApply={applyTripBrief} />
          {searchError && <p role="alert" className="rounded-lg bg-red-50 dark:bg-red-950 px-3 py-2 text-sm text-red-900 dark:text-red-200">{searchError}</p>}
          </fieldset>
        </form>
        {loading && <p role="status" className="cos-card px-4 py-3 text-sm">Finding journey options. The first search may take longer while the server starts.</p>}
        {comparedJourneys.length >= 2 && <button type="button" onClick={() => setShowCompare(true)}
          className="cos-btn-primary w-full px-4 py-2 text-sm md:hidden">Compare {comparedJourneys.length} journeys</button>}

        {resultCoverage && (
          <div className="cos-card px-4 py-3 space-y-1">
            <h2 className="font-bold">{resultCoverage === "doors" ? "Your door-to-door options" : "Area estimates only"}</h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">{resultCoverage === "doors"
              ? "Each route uses your selected pickup and drop-off. Times and fares are estimates unless labeled as listed; availability is checked separately."
              : "City-level endpoints may not be your actual doors. Select both doors and search again before making bookings."}</p>
          </div>
        )}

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
                  {weather.city} current weather:{" "}
                  {weather.temperatureC !== null ? `${weather.temperatureC}°C • ` : ""}
                  {weather.condition}
                </p>
                <p className="text-blue-800/80 dark:text-blue-300">{weather.advisory}</p>
                {weather.source === "unavailable" && <a className="text-blue-800 underline dark:text-blue-300"
                  href="https://mausam.imd.gov.in/" target="_blank" rel="noopener noreferrer">Open IMD weather forecast</a>}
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
        {tripType === "round_trip" && searchedRoundTrip && (
          <div className="flex gap-2">
            <button
              onClick={() => {
                setReviewJourney(null);
                setActiveLegView("outbound");
                setSelectedId(journeys[0]?.id || null);
              }}
              className={`px-4 py-2 rounded-xl text-xs font-semibold ${
                activeLegView === "outbound"
                  ? "bg-blue-600 text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              }`}
            >
              Outbound ({journeys.length})
            </button>
            <button
              onClick={() => {
                setReviewJourney(null);
                setActiveLegView("return");
                setSelectedId(returnJourneys[0]?.id || null);
              }}
              className={`px-4 py-2 rounded-xl text-xs font-semibold ${
                activeLegView === "return"
                  ? "bg-blue-600 text-white"
                  : "bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
              }`}
            >
              Return ({returnJourneys.length})
            </button>
          </div>
        )}

        {/* Main Split Layout: Journey Cards + Map */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="min-w-0 lg:col-span-7 space-y-4">
            {reviewJourney && <JourneyAvailability key={reviewJourney.availabilityToken}
              journey={reviewJourney} currency={currency} backup={backup} onReviewBackup={(option) => {
                setSelectedId(option.id); setReviewJourney(option);
              }} onClose={() => setReviewJourney(null)} />}
            <DuffelFlightOffers result={duffelFlightSearch} />
            {activeList.length === 0 && !loading && resultCoverage &&
              <p className="cos-card p-4 text-sm">{activeLegView === "return" ? t("noReturnOptions") : t("noOutboundOptions")}</p>}
            {activeRecommendation && activeList.length > 1 && (
              <PlannerRecommendation key={`${activeLegView}:${activeRecommendation}`} token={activeRecommendation}
                options={activeList} currency={currency} relaxed={activeLegView === "outbound" && !!relaxedNotice}
                onReview={(option) => { setSelectedId(option.id); setReviewJourney(option); }} />
            )}
            {activeList.map((j, index) => {
              const isSelected = selectedJourney?.id === j.id;
              const isCompared = compareIds.includes(j.id);
              const connections = connectionsFor(j.segments);
              const tight = connections.filter(c => c.tight).length;
              return (
                <div
                  key={j.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedId(j.id)}
                  onKeyDown={(e) => {
                    if (e.currentTarget === e.target && (e.key === "Enter" || e.key === " ")) {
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
                        Option {index + 1} · {j.category}
                      </span>
                      {j.isSponsored && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-semibold">
                          Sponsored
                        </span>
                      )}
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold">
                        {j.transfersCount === 0 ? "Direct" : "Separate legs"}
                      </span>
                      {tight > 0 && <span className="rounded-full bg-amber-100 text-amber-950 px-2 py-0.5 text-[10px] font-semibold">
                        {tight} transfer{tight > 1 ? "s" : ""} to verify
                      </span>}
                    </div>
                    <div className="text-right">
                      <p className="text-xl font-extrabold">{formatMoney(j.totalFareInr, currency)}</p>
                      <p className="text-[11px] text-slate-500">{j.priceVerificationStatus === "partner_verified" ? "Listed total" : "Estimated total"}</p>
                      <p className="text-[11px] text-slate-500">
                        {formatTimeIST(j.departureAt, lang === "hi" ? "hi-IN" : lang === "gu" ? "gu-IN" : "en-IN")} → {formatTimeIST(j.arrivalAt, lang === "hi" ? "hi-IN" : lang === "gu" ? "gu-IN" : "en-IN")}
                      </p>
                      <p className="text-[10px] text-slate-500">{t("estimatedTimes")}</p>
                    </div>
                  </div>

                  <div className="space-y-1 break-words text-xs">
                    <p><strong>{resultCoverage === "doors" ? "Pickup door" : "Planned pickup"}:</strong> {j.segments[0]?.fromName}</p>
                    <p><strong>{resultCoverage === "doors" ? "Drop-off door" : "Planned drop-off"}:</strong> {j.segments.at(-1)?.toName}</p>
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
                            → ({connections.find(c => c.order === idx)?.gapMinutes ?? s.transferBufferMin}m planned) →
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
                      <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" /> {t("transferVerify")}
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
                        setSelectedId(j.id);
                        setReviewJourney(j);
                      }}
                      className="cos-btn-primary px-4 py-2 text-xs"
                    >
                      Check availability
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
                    {leg.recommendationToken && leg.options.length > 1 && <PlannerRecommendation
                      key={leg.recommendationToken} token={leg.recommendationToken} options={leg.options}
                      currency={currency} onReview={setReviewJourney} />}
                    {leg.options.length === 0 && <p className="text-xs">{t("noLegOptions")}</p>}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                      {leg.options.map((opt, index) => (
                        <div
                          key={opt.id}
                          className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1"
                        >
                          <p className="font-bold">Option {index + 1} · {opt.category}</p>
                          <p className="text-blue-600 font-bold">
                            {formatMoney(opt.totalFareInr, currency)}
                          </p>
                          <p className="text-slate-500">
                            {formatMins(opt.totalDurationMin)} • {opt.modesUsed.join(" → ")}
                          </p>
                          <button
                            type="button"
                            onClick={() => setReviewJourney(opt)}
                            className="mt-1 px-2.5 py-1 rounded cos-btn-primary text-[11px]"
                          >
                            Check availability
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
          <div className="min-w-0 lg:col-span-5 space-y-4">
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
                          {s.providerName} • {formatTimeIST(s.scheduledDepartAt, lang === "hi" ? "hi-IN" : lang === "gu" ? "gu-IN" : "en-IN")} –{" "}
                          {formatTimeIST(s.scheduledArriveAt, lang === "hi" ? "hi-IN" : lang === "gu" ? "gu-IN" : "en-IN")} ({formatMins(s.durationMin)})
                        </p>
                        <p className="text-[11px] text-slate-500">Use Check availability for booking options.</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* Side-by-Side Comparison Modal */}
        <dialog
          ref={compareDialog}
          aria-labelledby="journey-comparison-title"
          onClose={() => setShowCompare(false)}
          className="m-auto max-h-[90vh] w-11/12 max-w-5xl overflow-y-auto rounded-[28px] bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100 backdrop:bg-slate-950/60"
        >
          <div
            className="p-4 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 id="journey-comparison-title" className="font-bold text-base">Journey comparison</h2>
              <button type="button" aria-label="Close journey comparison" onClick={() => setShowCompare(false)}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="overflow-x-auto">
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
        </dialog>

    </div>
  );
}

export default function PlanPage() {
  return (
    <LanguageProvider>
      <Suspense fallback={<div className="min-h-screen bg-slate-50 dark:bg-slate-950" />}>
        <PlannerInner />
      </Suspense>
    </LanguageProvider>
  );
}
