"use client";

import { useState } from "react";
import { useLanguage } from "@/components/LanguageContext";

export type DuffelFlightOffer = {
  id: string;
  amount: string;
  currency: string;
  expiresAt: string;
  legs: Array<{
    from: string;
    fromName: string;
    to: string;
    toName: string;
    departure: string;
    arrival: string;
    carrier: string;
    number: string;
  }>;
};

export type DuffelFlightSearch = {
  status: string;
  reason?: string;
  checkedAt?: string;
  market?: { origin: string; destination: string; date: string };
  passengers?: number;
  seniorsPricedAsAdults?: boolean;
  luggageStatus?: string;
  offers: DuffelFlightOffer[];
};

function localAirportTime(value: string) {
  const match = value.match(/T(\d{2}:\d{2})(?::\d{2})?(Z|[+-]\d{2}:\d{2})/);
  return match ? `${match[1]} ${match[2] === "Z" ? "UTC" : match[2]}` : "Time unavailable";
}

function money(amount: string, currency: string) {
  const n = Number(amount);
  if (!Number.isFinite(n)) return `${currency} ${amount}`;
  try {
    return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(n);
  } catch {
    return `${currency} ${amount}`;
  }
}

function time(value?: string) {
  if (!value) return "";
  return new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(value));
}

export function DuffelFlightOffers({ result }: { result: DuffelFlightSearch | null }) {
  const { t } = useLanguage();
  const [verified, setVerified] = useState<Record<string, { offer: DuffelFlightOffer; checkedAt: string }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  if (!result || result.status === "skipped") return null;

  async function recheck(id: string) {
    setBusy(id);
    setErrors((current) => ({ ...current, [id]: "" }));
    try {
      const response = await fetch("/api/journeys/duffel-offers/recheck", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offerId: id }),
      });
      const data = await response.json();
      if (!response.ok || !data.offer) throw new Error(data.error || "Could not recheck this fare.");
      setVerified((current) => ({ ...current, [id]: { offer: data.offer, checkedAt: data.checkedAt } }));
    } catch (err) {
      setErrors((current) => ({ ...current, [id]: err instanceof Error ? err.message : "Could not recheck this fare." }));
    } finally {
      setBusy(null);
    }
  }

  const reasonKey: Record<string, string> = { children: "duffelChildren", trip_type: "duffelTripType",
    budget: "duffelBudget", accessibility: "duffelAccessibility", airport: "duffelAirport",
    passenger_count: "duffelPassengerCount" };
  const statusKey = result.reason ? reasonKey[result.reason] : ({
    checking: "duffelSearching",
    unconfigured: "duffelUnconfigured",
    test_mode_only: "duffelTestOnly",
    unavailable: "duffelUnavailable",
    rate_limited: "duffelRateLimited",
    misconfigured: "duffelMisconfigured",
  } as Record<string, string>)[result.status];
  const message = statusKey ? t(statusKey) : result.status === "checked" ? "" : t("duffelNoConnection");

  return <section className="cos-card p-4 sm:p-5 space-y-3" aria-labelledby="duffel-live-heading">
    <div className="space-y-1">
      <h2 id="duffel-live-heading" className="font-bold">{t("duffelOffers")}
        {result.market && <span className="ml-2 text-xs font-normal text-slate-500">{result.market.origin} → {result.market.destination} · {result.market.date}</span>}
      </h2>
      <p className="text-xs text-slate-600 dark:text-slate-300">{t("duffelAirportOnly")}</p>
      <p className="text-xs text-slate-500 dark:text-slate-400">{t("duffelPrivacy")}</p>
    </div>
    {message && <p role="status" className="text-sm">{message}</p>}
    {result.status === "checked" && result.offers.length === 0 && <p role="status" className="text-sm">{t("duffelNoOffers")}</p>}
    {result.status === "checked" && result.offers.length > 0 && <p className="text-xs text-slate-500">
      {t("duffelChecked")} {time(result.checkedAt)} · prices and availability may change.
    </p>}
    <div className="grid gap-3 md:grid-cols-2">
      {result.offers.map((initial) => {
        const current = verified[initial.id]?.offer || initial;
        const changed = current.amount !== initial.amount || current.currency !== initial.currency ||
          JSON.stringify(current.legs) !== JSON.stringify(initial.legs);
        return <article key={initial.id} className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2">
          <p className="text-lg font-bold">{money(current.amount, current.currency)} <span className="text-xs font-medium text-slate-500">
            {t("duffelQuote")} · {result.passengers || 1} {t("adults").toLowerCase()} {t("duffelAdultTotal")}</span></p>
          <ol className="space-y-2">
            {current.legs.map((leg, index) => <li key={`${leg.number}-${leg.departure}`} className="text-xs space-y-0.5">
              <p className="font-semibold">{index === 0 ? leg.from : current.legs[index - 1].to} {localAirportTime(leg.departure)} → {leg.to} {localAirportTime(leg.arrival)}</p>
              <p>{leg.fromName} → {leg.toName}</p>
              <p>{leg.carrier} {leg.number}</p>
            </li>)}
          </ol>
          <p className="text-xs text-slate-500">{t("duffelExpires")} {time(current.expiresAt)}. {t("duffelLuggageUnknown")}</p>
          {result.seniorsPricedAsAdults && <p className="text-xs text-amber-800 dark:text-amber-300">{t("duffelSenior")}</p>}
          {result.luggageStatus === "not_verified_for_heavy_luggage" && <p className="text-xs text-amber-800 dark:text-amber-300">{t("duffelHeavyLuggage")}</p>}
          {verified[initial.id] && <p role="status" className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            {changed ? t("duffelChanged") : `${t("duffelRechecked")} ${time(verified[initial.id].checkedAt)}.`}
          </p>}
          {errors[initial.id] && <p role="alert" className="text-xs text-rose-700">{errors[initial.id]}</p>}
          <button type="button" disabled={busy !== null} onClick={() => recheck(initial.id)}
            className="rounded-lg border px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50">
            {busy === initial.id ? "Checking…" : t("duffelRecheck")}
          </button>
        </article>;
      })}
    </div>
    {result.status === "checked" && result.offers.length > 0 && <p className="text-xs text-amber-800 dark:text-amber-300">{t("duffelNoBook")}</p>}
  </section>;
}
