"use client";

import { useActionState } from "react";
import type { TestFlight } from "@/lib/providers/duffel-sandbox";
import { runFlightPilot, type PilotState } from "./actions";

const initial: PilotState = {};
const inputStyle = "block rounded border bg-transparent px-2 py-1";
const buttonStyle = "rounded border px-3 py-1 font-medium disabled:opacity-50";
const stateText: Record<string, string> = {
  order_pending: "Test order not verified. Do not place another order.",
  verified_test_order: "Test order verified. This is not a ticket.",
  cancel_quote_ready: "Test refund quote ready. Nothing has been cancelled.",
  cancel_quote_pending: "Test refund quote not verified.",
  cancel_pending: "Test cancellation not verified. Check status, do not resubmit.",
  cancelled: "Test cancellation verified. No real refund was made.",
};

function Flight({ offer }: { offer: TestFlight }) {
  return <div className="space-y-1">
    <p className="font-semibold">{offer.currency} {offer.amount} total for one test adult</p>
    <ul className="space-y-1">
      {offer.legs.map((leg, index) => <li key={index}>
        {leg.carrier} {leg.number}: {leg.from} {leg.departure.replace("T", " ")} → {leg.to} {leg.arrival.replace("T", " ")}
      </li>)}
    </ul>
    <p className="text-sm">Airport local times. Offer expires {offer.expiresAt}.</p>
    <p className="text-sm">{offer.refundBeforeDeparture || "Provider did not supply refund terms. A cancellation quote is separate."}</p>
  </div>;
}

function Attempt({ item }: { item: PilotState }) {
  const [state, action, busy] = useActionState(runFlightPilot, initial);
  const view = state.attemptId ? state : item;
  if (!view.attemptId) return null;
  return <article className="space-y-2 rounded border p-3">
    <p className="font-semibold">{stateText[view.status || ""] || "Check the provider for this test attempt."}</p>
    <p className="text-xs break-all">Attempt: {view.attemptId}</p>
    {view.orderId && <p className="text-xs break-all">Provider test order: {view.orderId}</p>}
    {view.reference && <p>Test reference: {view.reference}</p>}
    {view.error && <p role="alert">{view.error}</p>}
    {busy && <p role="status">Verifying with the test provider…</p>}
    {view.status !== "cancelled" && <form action={action} className="flex flex-wrap items-end gap-2">
      <input type="hidden" name="step" value="status" />
      <input type="hidden" name="attemptId" value={view.attemptId} />
      {!view.orderId && <label className="text-sm">
        Order ID from Duffel test dashboard <input className={inputStyle} name="providerOrderId" required placeholder="ord_…" maxLength={104} />
      </label>}
      <button className={buttonStyle} disabled={busy}>Verify test order status</button>
    </form>}
    {(view.status === "verified_test_order" || view.status === "cancel_quote_ready") && <form action={action}>
      <input type="hidden" name="step" value="quote_cancellation" />
      <input type="hidden" name="attemptId" value={view.attemptId} />
      <button className={buttonStyle} disabled={busy}>Get test cancellation quote</button>
    </form>}
    {view.cancellation && !view.cancellation.confirmed && view.approval && (
      <form key={view.approval} action={action} className="space-y-2">
        <p>Test refund: <strong>{view.cancellation.currency} {view.cancellation.amount}</strong> ({view.cancellation.destination.replaceAll("_", " ")}).</p>
        <p className="text-sm">{view.cancellation.expiresAt ? `Provider quote expires ${view.cancellation.expiresAt}.` : "Approval expires in 10 minutes."}</p>
        <input type="hidden" name="step" value="confirm_cancel" />
        <input type="hidden" name="attemptId" value={view.attemptId} />
        <input type="hidden" name="approval" value={view.approval} />
        <label className="flex items-center gap-2"><input required type="checkbox" name="confirm" value="yes" /> I approve this test cancellation and refund amount.</label>
        <button className={buttonStyle} disabled={busy}>Approve and cancel test order</button>
      </form>
    )}
  </article>;
}

export function FlightPilot({ recent = [] }: { recent?: PilotState[] }) {
  const [search, searchAction, searching] = useActionState(runFlightPilot, initial);
  const [verified, verifyAction, verifying] = useActionState(runFlightPilot, initial);
  const [booked, bookAction, booking] = useActionState(runFlightPilot, initial);
  const visibleResult = !searching && search.offers?.some(offer => offer.id === verified.rechecked?.id);
  return <section className="space-y-4">
    <form action={searchAction} className="flex flex-wrap items-end gap-3">
      <input type="hidden" name="step" value="search" />
      <label>Origin <input className={inputStyle} name="origin" defaultValue="AMD" maxLength={3} required /></label>
      <label>Destination <input className={inputStyle} name="destination" defaultValue="DEL" maxLength={3} required /></label>
      <label>Departure <input className={inputStyle} name="date" type="date" required /></label>
      <button className={buttonStyle} disabled={searching || verifying || booking}>Search test flights</button>
    </form>
    {searching && <p role="status">Searching Duffel test inventory…</p>}
    {search.error && <p role="alert">{search.error}</p>}
    {search.offers?.length === 0 && <p role="status">No matching test fares. Try LHR to JFK with a future date.</p>}
    {search.offers?.map(offer => <article key={offer.id} className="space-y-2 rounded border p-3">
      <Flight offer={offer} />
      <form action={verifyAction}>
        <input name="step" type="hidden" value="recheck" />
        <input name="offerId" type="hidden" value={offer.id} />
        <button className={buttonStyle} disabled={searching || verifying || booking}>Recheck this test fare</button>
      </form>
    </article>)}
    {verifying && <p role="status">Rechecking with Duffel…</p>}
    {verified.error && <p role="alert">{verified.error}</p>}
    {!verifying && visibleResult && verified.rechecked && verified.approval && (
      <form key={verified.approval} action={bookAction} className="space-y-2 rounded border p-3">
        <h2 className="font-semibold">Approve this test fare</h2>
        <Flight offer={verified.rechecked} />
        <p>Uses the fictional passenger Alex Example and test balance. No real payment or airline ticket.</p>
        <input type="hidden" name="step" value="book" />
        <input type="hidden" name="offerId" value={verified.rechecked.id} />
        <input type="hidden" name="approval" value={verified.approval} />
        <label className="flex items-center gap-2"><input required type="checkbox" name="confirm" value="yes" />
          I approve the exact test itinerary and total.</label>
        <button className={buttonStyle} disabled={booking || searching || verifying || booked.status === "order_pending"}>Approve and create test order</button>
      </form>
    )}
    {booking && <p role="status">Creating and verifying the test order…</p>}
    {booked.error && !booked.attemptId && <p role="alert">{booked.error}</p>}
    {booked.attemptId && <Attempt key={booked.attemptId} item={booked} />}
    {recent.filter(item => item.attemptId !== booked.attemptId).map(item => <Attempt key={item.attemptId} item={item} />)}
  </section>;
}
