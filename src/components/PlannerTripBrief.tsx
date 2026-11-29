"use client";

import { useState } from "react";
import { parseTripBrief, type TripBrief } from "@/lib/routing/trip-brief";

export default function PlannerTripBrief({ onApply, disabled }: { onApply: (draft: TripBrief) => void; disabled: boolean }) {
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<TripBrief | null>(null);
  const [applied, setApplied] = useState(false);
  const items = draft ? [
    draft.origin && draft.destination ? `${draft.origin} → ${draft.destination}` : null,
    draft.budgetInr !== undefined ? `Up to ₹${draft.budgetInr.toLocaleString("en-IN")}` : null,
    draft.avoidFlights ? "No flights" : null,
    draft.maxTransfers !== undefined ? `Max ${draft.maxTransfers} transfers` : null,
    draft.maxWalkKm !== undefined ? `Max ${draft.maxWalkKm} km walking` : null,
    draft.accessibleOnly ? "Wheelchair-accessible only" : null,
  ].filter(Boolean) : [];

  return <section className="space-y-2 rounded-xl border border-slate-200 dark:border-slate-700 p-3 text-xs">
    <label className="block font-semibold" htmlFor="planner-trip-brief">Describe your trip (optional)</label>
    <div className="flex flex-wrap sm:flex-nowrap gap-2">
      <input id="planner-trip-brief" value={text} onChange={e => {
        setText(e.target.value); setDraft(null); setApplied(false);
      }} onKeyDown={e => {
        if (e.key === "Enter") { e.preventDefault(); setDraft(parseTripBrief(text)); setApplied(false); }
      }} maxLength={360} placeholder="Ahmedabad to Mumbai under ₹2,500, no flights, minimal walking"
        className="cos-input w-full px-3 py-2 text-xs" />
      <button type="button" className="cos-btn-primary shrink-0 px-3 py-1 text-xs" disabled={!text.trim() || disabled}
        onClick={() => { setDraft(parseTripBrief(text)); setApplied(false); }}>Preview filters</button>
    </div>
    <p className="text-slate-600 dark:text-slate-300">Recognizes common English phrases on this device. Review the filters and date before searching; nothing is sent or booked here.</p>
    {draft && (items.length ? <div className="space-y-2">
      <ul className="flex flex-wrap gap-1.5" aria-label="Recognized filters">
        {items.map(item => <li key={item} className="bg-blue-50 dark:bg-slate-800 rounded px-2 py-1">{item}</li>)}
      </ul>
      <button type="button" disabled={disabled || applied} onClick={() => { onApply(draft); setApplied(true); }}
        className="font-semibold underline disabled:opacity-50">Apply editable filters</button>
      {applied && <p role="status">Filters applied. Confirm your pickup and drop-off on the map or from address results before searching.</p>}
    </div> : <p role="status">No supported filters found. Edit the trip fields below or try the example wording.</p>)}
  </section>;
}
