"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { ArrowLeft, Download } from "lucide-react";
import { TRANSPORT_MODES } from "@/lib/providers/types";
import { bookingSearch } from "@/lib/booking/provider-search-links";
import { RideProviderHandoff } from "@/components/RideProviderHandoff";
import { formatProposedPickupIST, rideProvidersFor } from "@/lib/providers/ride-handoff";
import {
  CHECKLIST_CHANGE, CHECKLIST_KEY, checklistOrder, offlineTripCard, readDeviceChecklist, savedLegStatus,
  updateOutsideBooking, writeDeviceChecklist, type SavedJourney, type SavedLeg,
} from "@/lib/booking/saved-journeys";

function download(card: SavedJourney) {
  const url = URL.createObjectURL(new Blob([offlineTripCard(card)], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = "TravelOne-itinerary-not-a-ticket.txt";
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15_000);
}

function LegRow({ leg, total, onUpdate }: { leg: SavedLeg; total: number; onUpdate: (booked: boolean, reference: string) => boolean }) {
  const [editing, setEditing] = useState(false);
  const [reference, setReference] = useState(leg.reference);
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (onUpdate(true, reference)) setEditing(false);
  }
  const rideStage = total === 1 ? "Direct ride" :
    leg.order === 1 ? "Pickup ride" : leg.order === total ? "Final drop-off ride" : undefined;
  const lookup = leg.needsBooking && !leg.bookedOutside ? bookingSearch[leg.mode] : undefined;
  return <li className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-1.5">
    <p className="font-semibold">{leg.order}. {TRANSPORT_MODES[leg.mode].shortLabel} · {savedLegStatus(leg)}</p>
    <p className="text-xs text-slate-600 dark:text-slate-300">Planned operator: {leg.provider}</p>
    <p className="text-xs">Pickup: {leg.from} · {formatProposedPickupIST(leg.depart)}</p>
    <p className="text-xs">Drop-off: {leg.to} · {formatProposedPickupIST(leg.arrive)}</p>
    {leg.needsBooking && !leg.bookedOutside && (rideProvidersFor(leg.mode).length > 0
      ? <RideProviderHandoff mode={leg.mode} fromName={leg.from} toName={leg.to} scheduledDepartAt={leg.depart} stage={rideStage} />
      : lookup ? <a href={lookup.href} target="_blank" rel="noopener noreferrer" className="text-xs underline">{lookup.label}</a>
        : <p className="text-xs">Check availability with the operator before paying.</p>)}
    {leg.reference && <p className="text-xs break-all">Reference you entered: {leg.reference}</p>}
    {leg.needsBooking && (editing ? <form onSubmit={save} className="space-y-2">
      <label className="block text-xs font-medium">
        Booking reference (optional)
        <input className="cos-input block w-full sm:w-72 px-2 py-1 mt-1" value={reference}
          maxLength={64} autoComplete="off" onChange={e => setReference(e.target.value)} />
      </label>
      <p className="text-xs">This is your note, not provider verification. Do not enter passenger, identity or payment details.</p>
      <div className="flex flex-wrap gap-3 text-xs">
        <button className="cos-btn-primary px-2.5 py-1.5" type="submit">Save outside booking</button>
        <button type="button" onClick={() => setEditing(false)} className="underline">Cancel edit</button>
      </div>
    </form> : <div className="flex flex-wrap gap-3 text-xs">
      <button type="button" className="underline font-semibold" onClick={() => {
        setReference(leg.reference); setEditing(true);
      }}>{leg.bookedOutside ? "Edit reference" : "Mark booked outside TravelOne"}</button>
      {leg.bookedOutside && <button type="button" className="underline" onClick={() => onUpdate(false, "")}>
        Mark as still to book
      </button>}
    </div>)}
  </li>;
}

export default function SavedJourneysPage() {
  const [cards, setCards] = useState<SavedJourney[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  useEffect(() => {
    function load() {
      try { setCards(readDeviceChecklist()); }
      catch { setError("Saved journeys are unavailable because this browser blocks storage."); }
      finally { setReady(true); }
    }
    function sync(e: StorageEvent) { if (e.key === CHECKLIST_KEY || e.key === null) load(); }
    load(); window.addEventListener("storage", sync); window.addEventListener(CHECKLIST_CHANGE, load);
    return () => { window.removeEventListener("storage", sync); window.removeEventListener(CHECKLIST_CHANGE, load); };
  }, []);

  function update(card: SavedJourney, leg: SavedLeg, booked: boolean, ref: string) {
    setError(""); setStatus("");
    try {
      writeDeviceChecklist(updateOutsideBooking(readDeviceChecklist(), card.id, leg.order, booked, ref));
      setStatus(booked ? "Outside booking noted. Nothing was confirmed with the provider." : "Leg marked as still to book.");
      return true;
    } catch (err) {
      const msg = err instanceof Error && /reference|checklist/.test(err.message) ? err.message : "Could not update this browser’s checklist.";
      setError(msg); return false;
    }
  }
  return <main className="max-w-3xl mx-auto px-4 py-6 space-y-4">
    <Link href="/plan" className="inline-flex gap-1 items-center text-sm underline"><ArrowLeft className="w-4 h-4" /> Back to planner</Link>
    <h1 className="text-2xl font-bold">Saved journeys</h1>
    <p className="text-sm">These checklists stay in this browser. They are not synced to your account. A manually recorded booking is not verified by TravelOne.</p>
    {error && <p role="alert" className="rounded-lg bg-red-50 text-red-900 p-2 text-sm">{error}</p>}
    {status && <p role="status" className="text-sm">{status}</p>}
    {!ready && <p role="status" className="text-sm">Loading saved journeys…</p>}
    {ready && cards.length === 0 && !error && <p className="cos-card p-4 text-sm">No journeys saved. Open a route’s availability review and choose <strong>Save journey checklist</strong>.</p>}
    {cards.map(card => {
      const pending = card.legs.filter(leg => leg.needsBooking && !leg.bookedOutside).length;
      return <article className="cos-card p-4 space-y-3" key={card.id}>
        <div className="flex flex-wrap justify-between gap-2">
          <div>
            <h2 className="font-bold">{card.origin} → {card.destination}</h2>
            <p className="text-xs">{pending} {pending === 1 ? "leg" : "legs"} still to book or verify · unfinished first</p>
          </div>
          <button type="button" className="inline-flex items-center gap-1.5 text-xs underline" onClick={() => download(card)}>
            <Download className="w-4 h-4" aria-hidden="true" /> Download offline itinerary
          </button>
        </div>
        <p className="text-xs">Download includes planned pickup and drop-off, but no personal booking references. It is not a ticket.</p>
        <ul className="space-y-2">{checklistOrder(card.legs).map(leg =>
          <LegRow key={leg.order} leg={leg} total={card.legs.length} onUpdate={(booked, ref) => update(card, leg, booked, ref)} />)}</ul>
        {removing === card.id ? <div className="flex flex-wrap gap-2 text-xs">
          <span>Remove this journey and its references from this browser?</span>
          <button type="button" className="underline font-semibold" onClick={() => {
            setError(""); setStatus("");
            try { writeDeviceChecklist(readDeviceChecklist().filter(item => item.id !== card.id)); setRemoving(null); setStatus("Journey removed from this browser."); }
            catch { setError("Could not remove this journey. Check browser storage settings."); }
          }}>Yes, remove</button>
          <button type="button" className="underline" onClick={() => setRemoving(null)}>Keep journey</button>
        </div> : <button type="button" className="text-xs underline" onClick={() => setRemoving(card.id)}>Remove saved journey</button>}
      </article>;
    })}
  </main>;
}
