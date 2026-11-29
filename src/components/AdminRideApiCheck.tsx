"use client";

import { useEffect, useState, type FormEvent } from "react";

const endpoint = "/api/admin/providers/ride-sandbox";
type Provider = "uber" | "ola";
type Status = Record<Provider, "ready" | "missing_credentials"> & { rapido: "app_only" };
type Quote = { name: string; price: string; scheduling: "scheduled" | "reserve" | "ride_later" | null };

export function AdminRideApiCheck() {
  const [status, setStatus] = useState<Status | null>(null);
  const [provider, setProvider] = useState<Provider>("uber");
  const [timing, setTiming] = useState<"now" | "later">("later");
  const [busy, setBusy] = useState(false);
  const [accessNote, setAccessNote] = useState("");
  const [note, setNote] = useState("");
  const [quotes, setQuotes] = useState<Quote[]>([]);

  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint, { cache: "no-store", signal: controller.signal })
      .then((res) => {
        if (!res.ok) throw new Error("Unavailable");
        return res.json();
      })
      .then(setStatus)
      .catch(() => {
        if (!controller.signal.aborted) setAccessNote("Could not check API setup. Reload to try again.");
      });
    return () => controller.abort();
  }, []);

  async function run(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || status?.[provider] !== "ready") return;
    setQuotes([]);
    setNote("Checking the provider’s sandbox…");
    setBusy(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider, timing }),
      });
      const data = await res.json();
      if (res.ok && data.status === "sandbox") {
        setQuotes(data.quotes);
        setNote(data.quotes.length
          ? "Test fares only. No ride was booked or charged."
          : "No matching test fares returned. This does not indicate real-world availability.");
      } else if (data.reason === "access" || data.status === "missing_credentials") {
        setNote("The provider did not grant access. Check the sandbox credentials and, for Uber, the sandbox run.");
      } else if (res.status === 429 || data.reason === "limit") {
        setNote("Too many checks. Wait and try again.");
      } else {
        setNote("Could not retrieve test fares. Check the sandbox setup and try again.");
      }
    } catch {
      setNote("Could not retrieve test fares. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function clearResult() {
    setNote("");
    setQuotes([]);
  }
  const stateText = (value: string | undefined) =>
    value === "ready" ? "Credentials set, not yet verified" :
    value === "missing_credentials" ? "Needs sandbox credentials" : "Not checked";

  return (
    <section className="cos-card p-4 space-y-3" aria-labelledby="ride-api-check-heading">
      <h2 className="font-bold text-sm" id="ride-api-check-heading">Ride provider API checks</h2>
      <p className="text-sm text-slate-600 dark:text-slate-300">
        Test fares and advance-booking eligibility using sample locations. This does not send travelers’ details, book rides, or take payment.
      </p>
      <ul className="text-sm space-y-1">
        <li>Uber Guest Rides: {stateText(status?.uber)}</li>
        <li>Ola Partner: {stateText(status?.ola)}</li>
        <li>Rapido: app or website only. No official partner API verified.</li>
      </ul>
      {accessNote && <p className="text-sm" role="status">{accessNote}</p>}
      <form className="flex flex-wrap gap-3 items-end" onSubmit={run}>
        <label className="text-sm">
          <span className="block mb-1">Provider</span>
          <select className="cos-input" value={provider} disabled={busy} onChange={(event) => {
            setProvider(event.target.value === "ola" ? "ola" : "uber"); clearResult();
          }}>
            <option value="uber">Uber (San Francisco test route)</option>
            <option value="ola">Ola (Bengaluru test route)</option>
          </select>
        </label>
        <label className="text-sm">
          <span className="block mb-1">Ride type</span>
          <select className="cos-input" value={timing} disabled={busy} onChange={(event) => {
            setTiming(event.target.value === "now" ? "now" : "later"); clearResult();
          }}>
            <option value="later">Advance booking</option>
            <option value="now">Ride now</option>
          </select>
        </label>
        <button className="cos-btn-primary disabled:opacity-50" disabled={busy || status?.[provider] !== "ready"}>
          Check sandbox fares
        </button>
      </form>
      {note && <p className="text-sm" role="status">{note}</p>}
      {quotes.length > 0 && (
        <ul className="text-sm list-disc pl-5 space-y-1">
          {quotes.map(({ name, price, scheduling }, index) => (
            <li key={index}>
              {name}: {price}
              {scheduling === "reserve" ? " (Reserve)" :
                scheduling === "scheduled" ? " (Scheduled)" :
                scheduling === "ride_later" ? " (Ride Later category)" : ""}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
