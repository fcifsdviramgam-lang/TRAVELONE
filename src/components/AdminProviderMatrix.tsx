"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { CheckCircle2, XCircle, RefreshCw, ShieldCheck } from "lucide-react";

interface ProviderRow {
  providerKey: string;
  displayName: string;
  category: string;
  isEnabled: boolean;
  credentialsConfigured: boolean;
  effectiveBookingMode: "automatic" | "assisted" | "info_only";
  runtimeStatus: string;
  supportsLiveSearch: boolean;
  supportsAvailability: boolean;
  supportsDirectBooking: boolean;
  supportsAssistedBooking: boolean;
  supportsCancellation: boolean;
  supportsRefundTracking: boolean;
  avgResponseMs: number;
  circuitState: string;
}

export function AdminProviderMatrix() {
  const [providers, setProviders] = useState<ProviderRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/providers");
      if (res.ok) {
        const data = await res.json();
        setProviders(data.providers || []);
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  async function toggleEnabled(row: ProviderRow) {
    setBusyKey(row.providerKey);
    try {
      const res = await fetch("/api/admin/providers", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerKey: row.providerKey,
          isEnabled: !row.isEnabled,
        }),
      });
      if (res.ok) await load();
    } finally {
      setBusyKey(null);
    }
  }

  const Tick = ({ ok }: { ok: boolean }) =>
    ok ? (
      <CheckCircle2 className="h-4 w-4 text-emerald-600 mx-auto" />
    ) : (
      <XCircle className="h-4 w-4 text-slate-300 dark:text-slate-600 mx-auto" />
    );

  return (
    <div className="cos-card p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-blue-600" />
            Transportation Provider Capability Matrix
          </h2>
          <p className="text-xs text-slate-500">
            Enable or disable providers and inspect live credentials, booking modes, and API capabilities.
          </p>
        </div>
        <Link href="/admin/flight-pilot" className="rounded-lg border px-3 py-1.5 text-xs font-medium">
          Test Duffel flight search
        </Link>
        <button
          onClick={load}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Loading provider registry...</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                <th className="py-2 pr-3">Provider</th>
                <th className="py-2 px-2">Status</th>
                <th className="py-2 px-2">Booking Mode</th>
                <th className="py-2 px-1 text-center">Live Search</th>
                <th className="py-2 px-1 text-center">Verify</th>
                <th className="py-2 px-1 text-center">Direct</th>
                <th className="py-2 px-1 text-center">Assisted</th>
                <th className="py-2 px-1 text-center">Cancel</th>
                <th className="py-2 px-1 text-center">Refund</th>
                <th className="py-2 pl-2 text-right">Control</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {providers.map((p) => (
                <tr key={p.providerKey}>
                  <td className="py-2.5 pr-3">
                    <div className="font-semibold">{p.displayName}</div>
                    <div className="text-[11px] text-slate-400 uppercase">{p.category}</div>
                  </td>
                  <td className="py-2.5 px-2">
                    <span
                      className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        p.runtimeStatus === "live"
                          ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                          : p.runtimeStatus === "disabled"
                          ? "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                          : "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                      }`}
                    >
                      {p.runtimeStatus}
                    </span>
                  </td>
                  <td className="py-2.5 px-2 font-medium capitalize">
                    {p.effectiveBookingMode.replace("_", " ")}
                  </td>
                  <td className="py-2.5 px-1"><Tick ok={p.supportsLiveSearch} /></td>
                  <td className="py-2.5 px-1"><Tick ok={p.supportsAvailability} /></td>
                  <td className="py-2.5 px-1"><Tick ok={p.supportsDirectBooking && p.credentialsConfigured} /></td>
                  <td className="py-2.5 px-1"><Tick ok={p.supportsAssistedBooking} /></td>
                  <td className="py-2.5 px-1"><Tick ok={p.supportsCancellation} /></td>
                  <td className="py-2.5 px-1"><Tick ok={p.supportsRefundTracking} /></td>
                  <td className="py-2.5 pl-2 text-right">
                    <button
                      disabled={busyKey === p.providerKey}
                      onClick={() => toggleEnabled(p)}
                      className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold border ${
                        p.isEnabled
                          ? "border-rose-200 text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
                          : "border-emerald-200 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-900 dark:text-emerald-400"
                      }`}
                    >
                      {busyKey === p.providerKey ? "..." : p.isEnabled ? "Disable" : "Enable"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
