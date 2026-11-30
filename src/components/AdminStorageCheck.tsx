"use client";

import { useState } from "react";

type CheckResult = { status: "ready" | "unconfigured" | "failed"; error?: string; durationMs?: number };

export function AdminStorageCheck() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<CheckResult | null>(null);

  async function check() {
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch("/api/admin/storage-check", { method: "POST" });
      const data = await response.json();
      setResult(data as CheckResult);
    } catch {
      setResult({ status: "failed", error: "Could not connect to the storage check." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" onClick={check} disabled={busy}
        className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50">
        {busy ? "Checking…" : "Test S3 access"}
      </button>
      {result && <span role={result.status === "failed" ? "alert" : "status"} className="max-w-xs text-xs">
        {result.status === "ready" ? `Read/write/delete verified (${result.durationMs} ms)` : result.error}
      </span>}
    </span>
  );
}
