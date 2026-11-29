"use client";

import React, { useState } from "react";
import { ExternalLink } from "lucide-react";
import { formatProposedPickupIST, rideProvidersFor } from "@/lib/providers/ride-handoff";

export function RideProviderHandoff({ mode, fromName, toName, scheduledDepartAt }: {
  mode: string;
  fromName: string;
  toName: string;
  scheduledDepartAt?: string;
}) {
  const [copyStatus, setCopyStatus] = useState("");
  const providers = rideProvidersFor(mode);
  if (!providers.length) return null;
  const pickup = formatProposedPickupIST(scheduledDepartAt);

  async function copy(label: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopyStatus(label + " copied.");
    } catch {
      setCopyStatus("Couldn’t copy automatically. Select the text and copy it.");
    }
  }

  return (
    <details className="mt-2 w-full rounded-lg border border-slate-200 p-3 text-xs dark:border-slate-700">
      <summary className="cursor-pointer font-semibold text-blue-700 dark:text-blue-300">
        Schedule or book with a ride provider
      </summary>
      <div className="mt-2 space-y-3">
        <p>Pick one provider to avoid duplicate rides. Confirm availability, fare, pickup time and payment with that provider. TravelOne does not book or charge you here.</p>
        <dl className="space-y-1">
          {[["Pickup", fromName], ["Drop-off", toName], ["Suggested time", pickup]].map(([label, value]) => (
            value && label ? <div key={label} className="flex flex-wrap items-center gap-x-2">
              <dt className="font-medium">{label}:</dt>
              <dd className="break-words">{value}</dd>
              <dd><button type="button" className="underline" onClick={() => copy(label, value)}>Copy {label.toLowerCase()}</button></dd>
            </div> : null
          ))}
        </dl>
        <p role="status">{copyStatus}</p>
        <ul className="space-y-2">
          {providers.map(p => (
            <li key={p.name}>
              <a href={p.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold underline">
                Open {p.name} <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
              <p className="text-slate-600 dark:text-slate-300">{p.guidance}</p>
              {"outstationHref" in p && (
                <a href={p.outstationHref} target="_blank" rel="noopener noreferrer" className="underline">Open Ola Outstation</a>
              )}
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
