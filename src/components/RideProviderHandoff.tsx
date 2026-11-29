"use client";

import React, { useState } from "react";
import { ExternalLink } from "lucide-react";
import { formatProposedPickupIST, rideProvidersFor } from "@/lib/providers/ride-handoff";

export function RideProviderHandoff({ mode, fromName, toName, scheduledDepartAt, stage }: {
  mode: string;
  fromName: string;
  toName: string;
  scheduledDepartAt?: string;
  stage?: "Pickup ride" | "Final drop-off ride" | "Direct ride";
}) {
  const [copyStatus, setCopyStatus] = useState("");
  const providers = rideProvidersFor(mode);
  if (!providers.length) return null;
  const pickup = formatProposedPickupIST(scheduledDepartAt);
  const details = [["Pickup", fromName], ["Drop-off", toName], ["Suggested time", pickup]];

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyStatus(label + " copied.");
    } catch {
      setCopyStatus("Couldn’t copy automatically. Select the text and copy it.");
    }
  }

  const links = <ul className="grid grid-cols-3 gap-1.5 sm:gap-2">
    {providers.map(p => <li key={p.name}>
      <a href={p.href} target="_blank" rel="noopener noreferrer"
        className="flex min-h-11 items-center justify-center gap-1 rounded-lg border border-slate-300 px-1 py-2 font-semibold text-blue-800 hover:bg-blue-50 dark:border-slate-600 dark:text-blue-200 dark:hover:bg-slate-800">
        <span className="sr-only">Open </span>{p.name}<ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
      </a>
    </li>)}
  </ul>;

  const copyAndTips = <div className="mt-2 space-y-3">
    <dl className="space-y-1">
      {details.map(([label, value]) => (
        value && label ? <div key={label} className="flex flex-wrap items-center gap-x-2">
          <dt className="font-medium">{label}:</dt>
          <dd className="break-words">{value}</dd>
          <dd><button type="button" className="min-h-8 underline" onClick={() => copy(label, value)}>Copy {label.toLowerCase()}</button></dd>
        </div> : null
      ))}
    </dl>
    <button type="button" className="min-h-8 font-semibold underline" onClick={() =>
      copy("Ride details", details.filter(row => row[1]).map(([label, value]) => `${label}: ${value}`).join("\n"))
    }>Copy all ride details</button>
    <p role="status">{copyStatus}</p>
    <ul className="space-y-2">
      {providers.map(p => <li key={p.name}>
        <p className="text-slate-600 dark:text-slate-300"><strong>{p.name}:</strong> {p.guidance}</p>
        {"reserveHref" in p && <a href={p.reserveHref} target="_blank" rel="noopener noreferrer" className="underline">About Uber Reserve</a>}
        {"outstationHref" in p && <a href={p.outstationHref} target="_blank" rel="noopener noreferrer" className="underline">Open Ola Outstation</a>}
      </li>)}
    </ul>
  </div>;

  const notice = <p>Choose one provider for this leg. Check its fare, availability and pickup time before confirming. TravelOne does not book or charge you here.</p>;

  return stage ? (
    <section aria-label={stage + " providers"} className="mt-2 w-full space-y-2 rounded-lg border border-slate-200 bg-white p-3 text-xs dark:border-slate-700 dark:bg-slate-900">
      <p className="font-bold">{stage} options</p>
      {links}
      {notice}
      <details>
        <summary className="cursor-pointer font-semibold text-blue-700 dark:text-blue-300">Copy ride details or see scheduling tips</summary>
        {copyAndTips}
      </details>
    </section>
  ) : (
    <details className="mt-2 w-full rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700">
      <summary className="cursor-pointer font-semibold text-blue-700 dark:text-blue-300">Schedule or book with a ride provider</summary>
      <div className="mt-2 space-y-2">{links}{notice}{copyAndTips}</div>
    </details>
  );
}
