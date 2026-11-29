"use client";

import { useActionState } from "react";
import type { TestFlight } from "@/lib/providers/duffel-sandbox";
import { runFlightPilot, type PilotState } from "./actions";

const initial: PilotState = {};
const inputStyle = "block rounded border bg-transparent px-2 py-1";
const buttonStyle = "rounded border px-3 py-1 font-medium disabled:opacity-50";

function Flight({ offer }: { offer: TestFlight }) {
  return (
    <div>
      <p className="font-semibold">{offer.currency} {offer.amount} total for one adult</p>
      <ul className="my-2 space-y-1">
        {offer.legs.map((leg, index) => (
          <li key={index}>
            {leg.carrier}: {leg.from} {leg.departure.replace("T", " ")} → {leg.to} {leg.arrival.replace("T", " ")}
          </li>
        ))}
      </ul>
      <p className="text-sm">Airport local times. Offer expires {offer.expiresAt}.</p>
    </div>
  );
}

export function FlightPilot() {
  const [search, searchAction, searching] = useActionState(runFlightPilot, initial);
  const [verified, verifyAction, verifying] = useActionState(runFlightPilot, initial);
  const visibleResult = !searching && search.offers?.some(offer => offer.id === verified.rechecked?.id);
  return (
    <section className="space-y-4">
      <form action={searchAction} className="flex flex-wrap items-end gap-3">
        <label>Origin <input className={inputStyle} name="origin" defaultValue="AMD" maxLength={3} required /></label>
        <label>Destination <input className={inputStyle} name="destination" defaultValue="DEL" maxLength={3} required /></label>
        <label>Departure <input className={inputStyle} name="date" type="date" required /></label>
        <button className={buttonStyle} disabled={searching || verifying}>Search test flights</button>
      </form>
      {searching && <p role="status">Searching Duffel test inventory…</p>}
      {search.error && <p role="alert">{search.error}</p>}
      {search.offers?.length === 0 && <p role="status">No matching test fares. Try LHR to JFK with a future date.</p>}
      {search.offers?.map(offer => (
        <article key={offer.id} className="space-y-2 rounded border p-3">
          <Flight offer={offer} />
          <form action={verifyAction}>
            <input name="recheck" type="hidden" value={offer.id} />
            <button className={buttonStyle} disabled={searching || verifying}>Recheck this test fare</button>
          </form>
        </article>
      ))}
      {verifying && <p role="status">Rechecking with Duffel…</p>}
      {verified.error && <p role="alert">{verified.error}</p>}
      {!verifying && visibleResult && verified.rechecked && (
        <div role="status" className="rounded border p-3">
          <h2 className="font-semibold">Rechecked test fare</h2>
          <Flight offer={verified.rechecked} />
          <p>This is not a reservation or a live ticket.</p>
        </div>
      )}
    </section>
  );
}
