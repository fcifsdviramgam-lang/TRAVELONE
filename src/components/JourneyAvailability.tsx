"use client";

import { useEffect, useState } from "react";
import { bookingSearch } from "@/lib/booking/provider-search-links";
import { connectionsFor } from "@/lib/routing/connection-review";
import { formatMoney, type CurrencyCode } from "@/lib/currency";
import SaveJourneyOnDevice from "./SaveJourneyOnDevice";
import { RideProviderHandoff } from "./RideProviderHandoff";
import { availabilityText, formatAvailabilityCheckedAt, type LegStatus } from "@/lib/booking/availability-display";
import { TRANSPORT_MODES, type CompleteJourneyOption } from "@/lib/providers/types";
import { formatProposedPickupIST, rideProvidersFor } from "@/lib/providers/ride-handoff";
import { useLanguage } from "@/components/LanguageContext";

type Check = { status: LegStatus; order: number };
type AvailabilityResponse = { checkedAt?: string; legs: Check[] };

export default function JourneyAvailability({ journey, onClose, backup, onReviewBackup, currency }: {
  journey: CompleteJourneyOption; onClose: () => void; currency: CurrencyCode;
  backup?: CompleteJourneyOption; onReviewBackup: (option: CompleteJourneyOption) => void;
}) {
  const { lang, t } = useLanguage();
  const [results, setResults] = useState<Check[] | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  const connections = connectionsFor(journey.segments);
  const translatedAvailability: Record<LegStatus, string> = {
    no_reservation: t("noReservationNeeded"),
    external_check: t("checkProvider"),
    sold_out: t("seatsNotListed"),
    route_inventory_only: t("askOperatorDate"),
    unavailable: t("partnerUnavailable"),
    check_failed: t("partnerCheckFailed"),
    departed: t("departurePassed"),
  };

  useEffect(() => {
    const abort = new AbortController();
    setResults(null); setCheckedAt(null); setError("");
    fetch("/api/journeys/availability", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: abort.signal,
      body: JSON.stringify({ token: journey.availabilityToken, passengers: journey.availabilityPassengers, legs: journey.segments }),
    }).then(async res => {
      const data = await res.json();
      if (abort.signal.aborted) return;
      if (res.ok) {
        const result = data as AvailabilityResponse;
        setResults(result.legs);
        setCheckedAt(result.checkedAt || null);
      }
      else setError(data.error || "Could not check this journey. No bookings have been made.");
    }).catch(() => {
      if (!abort.signal.aborted) setError("Could not connect. No bookings have been made.");
    });
    return () => abort.abort();
  }, [journey, attempt]);

  return (
    <section className="cos-card p-5 border-2 border-blue-600 space-y-3" aria-labelledby="journey-availability-heading">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="journey-availability-heading" className="font-bold" tabIndex={-1}>{t("availabilityHeading")}</h2>
        <button type="button" className="text-xs underline" onClick={onClose}>{t("close")}</button>
      </div>
      <p className="text-xs"><strong>{journey.category}:</strong> {journey.originLabel} → {journey.destinationLabel}</p>
      <div className="rounded-lg bg-slate-50 dark:bg-slate-800 p-2 text-xs">
        <p><strong>{journey.priceVerificationStatus === "partner_verified" ? t("listedTotal") : t("estimatedTotal")}: {formatMoney(journey.totalFareInr, currency)}</strong></p>
        <p>Before you approve payment, check the final price, fees and cancellation terms with each operator.</p>
      </div>
      <p className="text-xs text-slate-600 dark:text-slate-300">
        {t("noBookingCharge")}
      </p>
      <SaveJourneyOnDevice key={journey.availabilityToken || journey.id} journey={journey} />
      {!results && <p role={error ? "alert" : "status"} className="text-sm">{error || t("checkingEachLeg")}</p>}
      {error && <button className="text-xs underline" type="button" onClick={() => retry(attempt + 1)}>Try again</button>}
      {results && (
        <>
          <p className="text-xs text-slate-500 dark:text-slate-400" aria-label="Availability check time">
            Checked {checkedAt ? formatAvailabilityCheckedAt(checkedAt, lang === "hi" ? "hi-IN" : lang === "gu" ? "gu-IN" : "en-IN") || "time unavailable" : "time unavailable"}
          </p>
          {results.some(r => r.status !== "no_reservation") && <p className="text-xs rounded-lg bg-amber-50 dark:bg-slate-800 p-2">
            {t("cannotBookYet")}
          </p>}
          <p role="status" className="text-sm font-semibold">
            {results.every(r => r.status === "no_reservation")
              ? t("noReservations")
              : results.some(r => ["sold_out", "unavailable", "departed"].includes(r.status))
                ? t("oneLegUnavailable")
                : t("notFullyVerified")}
          </p>
          <ol className="space-y-2">
            {journey.segments.map((leg, index) => {
              const connection = connections[index]?.order === index ? connections[index] : connections.find(c => c.order === index);
              const status = results.find(r => r.order === leg.segmentOrder)?.status || "check_failed";
              const external = status === "external_check" ? bookingSearch[leg.mode] : undefined;
              const rideStage = journey.segments.length === 1 ? "Direct ride" :
                leg.role === "first_mile" ? "Pickup ride" : leg.role === "last_mile" ? "Final drop-off ride" : undefined;
              return <li key={leg.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                <div className="flex flex-wrap gap-x-2 gap-y-1">
                  <p className="font-semibold">{leg.segmentOrder}. {journey.segments.length === 1 ? "Direct ride" :
                    leg.role === "first_mile" ? "Pickup connection" : leg.role === "last_mile" ? "Final connection" :
                    "Main leg"} · {TRANSPORT_MODES[leg.mode].shortLabel}</p>
                  <span className="font-semibold rounded bg-slate-100 dark:bg-slate-800 px-1.5">
                    {status === "no_reservation" ? t("noBookingNeeded") : t("notBookedHere")}
                  </span>
                </div>
                <p>Pickup: {leg.fromName} · {formatProposedPickupIST(leg.scheduledDepartAt)}</p>
                <p>Drop-off: {leg.toName} · {formatProposedPickupIST(leg.scheduledArriveAt)}</p>
                <p>{leg.priceStatus === "confirmed_partner" ? t("listedFare") : t("estimatedFare")}: {formatMoney(leg.fareInr, currency)}</p>
                <p className="font-semibold">{translatedAvailability[status] || availabilityText[status]}</p>
                {status === "external_check" && <RideProviderHandoff {...leg} stage={rideStage} />}
                {external && <a className="inline-block text-blue-700 dark:text-blue-300 underline"
                  target="_blank" rel="noopener noreferrer" href={external.href}>{external.label}</a>}
                {status === "external_check" && !external && !rideProvidersFor(leg.mode).length &&
                  <p>Use the operator’s website or ticket counter to verify the route, timetable and fare.</p>}
                {status === "route_inventory_only" && <p>Contact {leg.providerName} for exact boarding, departure and payment details.</p>}
                {connection && <div className={connection.tight
                  ? "rounded-lg bg-amber-50 dark:bg-amber-950/50 p-2 mt-2 space-y-1"
                  : "rounded-lg bg-slate-50 dark:bg-slate-800 p-2 mt-2 space-y-1"}>
                  <p className="font-semibold">{connection.gapMinutes < 0 ? "Planned legs overlap" :
                    `${connection.gapMinutes} min until the next leg`}{connection.tight ? " · Verify transfer" : ""}</p>
                  <p>{connection.changesLocation ? `Arrive at ${connection.arrivalPoint}; depart from ${connection.departurePoint}.` :
                    `Transfer at ${connection.departurePoint}.`}</p>
                  <p>Planner’s estimated buffer: {connection.planningBuffer} min. Confirm pickup points, terminals, platforms and check-in times with the operators.</p>
                </div>}
              </li>;
            })}
          </ol>
          {connections.some(c => c.tight) && <div className="space-y-1 text-xs">
            {backup ? <>
              <p><strong>Compare a backup:</strong> {backup.category}, {formatMoney(backup.totalFareInr, currency)} {backup.priceVerificationStatus === "partner_verified" ? "listed total" : "estimated total"}. It has fewer transfers to verify using the planner’s estimates.</p>
              <button type="button" className="underline font-semibold" onClick={() => onReviewBackup(backup)}>
                Review backup option
              </button>
            </> : <p>No backup with fewer transfer warnings matches these filters. Verify the connections before booking.</p>}
          </div>}
          <div className="flex gap-3 text-xs">
            <button type="button" className="underline" onClick={() => retry(attempt + 1)}>Check again</button>
              <button type="button" className="underline" onClick={onClose}>Choose another journey</button>
          </div>
        </>
      )}
    </section>
  );
}
