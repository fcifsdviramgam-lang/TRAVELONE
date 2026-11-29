"use client";

import { useEffect, useRef, useState } from "react";
import { Sparkles } from "lucide-react";
import { priorityLabels, prioritySchema, routeFacts, type RoutePriority } from "@/lib/routing/route-recommendation";
import { formatMoney, type CurrencyCode } from "@/lib/currency";
import type { CompleteJourneyOption } from "@/lib/providers/types";

export default function PlannerRecommendation({ options, token, currency, onReview, relaxed }: {
  options: CompleteJourneyOption[]; token: string; currency: CurrencyCode;
  onReview: (option: CompleteJourneyOption) => void; relaxed?: boolean;
}) {
  const [priority, setPriority] = useState<RoutePriority>("balanced");
  const [result, setResult] = useState<{ index: number; source: "ai" | "rules" } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function recommend() {
    request.current?.abort();
    const abort = new AbortController();
    request.current = abort;
    setBusy(true); setResult(null); setError("");
    try {
      const response = await fetch("/api/journeys/recommendation", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, priority }), signal: abort.signal,
      });
      const data = await response.json();
      if (abort.signal.aborted) return;
      if (!response.ok) setError(data.error || "Could not compare the options. You can still review them below.");
      else if (Number.isInteger(data.index) && options[data.index] && ["ai", "rules"].includes(data.source)) {
        setResult({ index: data.index, source: data.source });
      } else setError("Could not compare the options. You can still review them below.");
    } catch {
      if (!abort.signal.aborted) setError("Could not compare the options. You can still review them below.");
    } finally {
      if (!abort.signal.aborted) setBusy(false);
    }
  }

  const option = result ? options[result.index] : null;
  const facts = option ? routeFacts(option) : null;
  const all = options.map(routeFacts);
  const merits = facts ? [
    facts.fare === Math.min(...all.map(item => item.fare)) && "lowest listed fare",
    facts.minutes === Math.min(...all.map(item => item.minutes)) && "shortest listed time",
    facts.transfers === Math.min(...all.map(item => item.transfers)) && "fewest transfers",
    facts.walkKm === Math.min(...all.map(item => item.walkKm)) && "least walking",
  ].filter(Boolean).join(", ") : "";
  return (
    <section className="cos-card p-4 space-y-2 text-xs">
      <h3 className="text-sm font-bold flex items-center gap-1.5"><Sparkles className="w-4 h-4" aria-hidden="true" />Compare journey options</h3>
      <p>Compare the routes already shown. AI can help balance the trade-offs when enabled; this does not confirm a fare or reserve seats.</p>
      <div className="flex flex-wrap gap-2 items-end">
        <label className="space-y-1">
          <span className="block font-semibold">What matters most?</span>
          <select className="cos-input px-2 py-1" value={priority} disabled={busy} onChange={e => {
            const next = prioritySchema.safeParse(e.target.value);
            if (next.success) { setPriority(next.data); setResult(null); setError(""); }
          }}>
            {prioritySchema.options.map(item => <option key={item} value={item}>{priorityLabels[item]}</option>)}
          </select>
        </label>
        <button type="button" onClick={recommend} disabled={busy} className="cos-btn-primary px-3 py-1.5">
          {busy ? "Comparing…" : "Recommend a journey"}
        </button>
      </div>
      {busy && <p role="status">Comparing the listed routes.</p>}
      {error && <p role="alert">{error}</p>}
      {result && option && facts && <div className="rounded-lg bg-blue-50 dark:bg-slate-800 p-3 space-y-1.5" aria-live="polite">
        <p className="font-bold">{result.source === "ai" ? "AI-assisted pick" : "Rules-based pick"}: Option {result.index + 1} · {option.category}</p>
        <p>{option.modesUsed.join(" → ").replaceAll("_", " ")} · {formatMoney(facts.fare, currency)}{facts.includesEstimates ? " estimated" : " listed"} · {facts.minutes} min · {facts.transfers} transfer(s) · {facts.walkKm} km walking</p>
        {merits && <p>Among the routes shown: {merits}.</p>}
        {relaxed && <p>Some search filters were relaxed. Check the route against your requirements.</p>}
        <p>Times and availability are not confirmed by this recommendation.</p>
        <button type="button" className="underline font-semibold text-blue-700 dark:text-blue-300" onClick={() => onReview(option)}>
          Check this journey’s availability
        </button>
      </div>}
    </section>
  );
}
