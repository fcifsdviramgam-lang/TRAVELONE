"use client";
import { useState } from "react";
import Link from "next/link";
import { Bookmark } from "lucide-react";
import type { CompleteJourneyOption } from "@/lib/providers/types";
import { addToChecklist, CHECKLIST_LIMIT, readDeviceChecklist, snapshotJourney, writeDeviceChecklist } from "@/lib/booking/saved-journeys";

export default function SaveJourneyOnDevice({ journey }: { journey: CompleteJourneyOption }) {
  const [saved, setSaved] = useState(false);
  const [message, setMessage] = useState("");
  function save() {
    setMessage("");
    try {
      const cards = readDeviceChecklist();
      const result = addToChecklist(cards, snapshotJourney(journey, crypto.randomUUID()));
      if (!result.alreadySaved) writeDeviceChecklist(result.cards);
      setSaved(true);
      setMessage(result.alreadySaved ? "Already on your checklist." : "Saved on this device. Nothing was booked.");
    } catch {
      try {
        if (readDeviceChecklist().length >= CHECKLIST_LIMIT) {
          setMessage("This browser has 12 saved journeys. Remove one in Saved journeys before adding another.");
          return;
        }
      } catch { /* Browser storage denied. */ }
      setMessage("Could not save to this browser. Check browser storage settings and try again.");
    }
  }
  return <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-2 space-y-1 text-xs">
    <div className="flex flex-wrap gap-3 items-center">
      <button type="button" className="cos-btn-primary px-2.5 py-1.5" onClick={save}>
        <Bookmark className="w-3.5 h-3.5" aria-hidden="true" /> Save journey checklist
      </button>
      <Link className="underline font-medium" href="/saved-journeys">Open saved journeys</Link>
    </div>
    <p>{saved ? message : "Saved only in this browser, including the planned pickup points. Avoid saving on shared devices."}</p>
    {!saved && message && <p role="alert">{message}</p>}
    {saved && <span className="sr-only" role="status">{message}</span>}
  </div>;
}
