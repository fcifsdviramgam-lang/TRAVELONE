"use client";

import { useEffect, useState } from "react";
import { Bell, Plus, Trash2, Pause, Play, RefreshCw, IndianRupee } from "lucide-react";

interface PriceAlertItem {
  id: string;
  origin: string;
  destination: string;
  travelDate: string;
  alertType: string;
  preferredMode: string | null;
  preferredOperator: string | null;
  maxBudgetInr: number;
  lastObservedFareInr: number | null;
  lastStatus: string;
  isActive: boolean;
  createdAt: string;
}

const ALERT_TYPE_LABELS: Record<string, string> = {
  fare_drop: "Fare Reduction",
  seat_availability: "Seat Availability",
  waitlist_change: "Waitlist Status Change",
  preferred_train: "Preferred Train",
  preferred_flight: "Preferred Flight",
  bus_seat: "Bus Seat Availability",
};

export default function PriceAlertsPage() {
  const [alerts, setAlerts] = useState<PriceAlertItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [origin, setOrigin] = useState("Ahmedabad");
  const [destination, setDestination] = useState("Mumbai");
  const [travelDate, setTravelDate] = useState(() =>
    new Date(Date.now() + 3 * 86400_000).toISOString().slice(0, 10)
  );
  const [alertType, setAlertType] = useState("fare_drop");
  const [preferredMode, setPreferredMode] = useState("any");
  const [preferredOperator, setPreferredOperator] = useState("");
  const [maxBudgetInr, setMaxBudgetInr] = useState("3500");

  async function loadAlerts() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/alerts");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load alerts");
      setAlerts(data.alerts || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load alerts");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAlerts();
  }, []);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          origin,
          destination,
          travelDate,
          alertType,
          preferredMode,
          preferredOperator: preferredOperator || undefined,
          maxBudgetInr: Number(maxBudgetInr),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create alert");
      setPreferredOperator("");
      await loadAlerts();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create alert");
    } finally {
      setSaving(false);
    }
  }

  async function toggleAlert(item: PriceAlertItem) {
    await fetch(`/api/alerts/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        isActive: !item.isActive,
        lastStatus: !item.isActive ? "monitoring" : "paused",
      }),
    });
    await loadAlerts();
  }

  async function deleteAlert(id: string) {
    await fetch(`/api/alerts/${id}`, { method: "DELETE" });
    setAlerts((prev) => prev.filter((a) => a.id !== id));
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Bell className="h-6 w-6 text-blue-600" />
            Price &amp; Availability Alerts
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Get notified when verified fares drop below your target budget or seats open up on trains, flights, or buses.
          </p>
        </div>
        <button
          onClick={loadAlerts}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <RefreshCw className="h-4 w-4" /> Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
          {error}
        </div>
      )}

      <form onSubmit={handleCreate} className="cos-card p-5 space-y-4">
        <h2 className="text-base font-semibold">Create New Alert</h2>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Pickup / Origin</label>
            <input
              value={origin}
              onChange={(e) => setOrigin(e.target.value)}
              required
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
              placeholder="e.g. Viramgam or Ahmedabad"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Destination</label>
            <input
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              required
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
              placeholder="e.g. Mumbai or Delhi"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Travel Date</label>
            <input
              type="date"
              value={travelDate}
              onChange={(e) => setTravelDate(e.target.value)}
              required
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Alert Trigger</label>
            <select
              value={alertType}
              onChange={(e) => setAlertType(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
            >
              {Object.entries(ALERT_TYPE_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Preferred Mode</label>
            <select
              value={preferredMode}
              onChange={(e) => setPreferredMode(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm"
            >
              <option value="any">Any Transport Mode</option>
              <option value="train">Indian Railways / Vande Bharat</option>
              <option value="flight">Flight</option>
              <option value="govt_bus">Government Bus (GSRTC/SRTC)</option>
              <option value="private_bus">Private Sleeper / Volvo Bus</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Max Budget (INR)</label>
            <div className="relative">
              <IndianRupee className="h-4 w-4 absolute left-3 top-2.5 text-slate-400" />
              <input
                type="number"
                min={100}
                max={500000}
                value={maxBudgetInr}
                onChange={(e) => setMaxBudgetInr(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent pl-8 pr-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            value={preferredOperator}
            onChange={(e) => setPreferredOperator(e.target.value)}
            placeholder="Optional train/flight/operator filter (e.g. Vande Bharat, IndiGo, GSRTC)"
            className="flex-1 min-w-[240px] rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-sm"
          />
          <button
            type="submit"
            disabled={saving}
            className="cos-btn-primary inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold disabled:opacity-50"
          >
            <Plus className="h-4 w-4" /> {saving ? "Saving..." : "Create Alert"}
          </button>
        </div>
      </form>

      <div className="cos-card p-5 space-y-3">
        <h2 className="text-base font-semibold">Your Active &amp; Paused Alerts ({alerts.length})</h2>
        {loading ? (
          <p className="text-sm text-slate-500">Loading alerts...</p>
        ) : alerts.length === 0 ? (
          <p className="text-sm text-slate-500">No alerts yet. Create one above to track fare drops or seat availability.</p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {alerts.map((a) => (
              <div key={a.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-sm">
                    {a.origin} → {a.destination} <span className="text-slate-400">•</span> {a.travelDate}
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-2">
                    <span className="rounded-full bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 px-2 py-0.5 font-medium">
                      {ALERT_TYPE_LABELS[a.alertType] || a.alertType}
                    </span>
                    <span>Budget ≤ ₹{a.maxBudgetInr.toLocaleString("en-IN")}</span>
                    <span>Mode: {a.preferredMode || "any"}</span>
                    {a.preferredOperator && <span>Operator: {a.preferredOperator}</span>}
                    <span className="uppercase font-medium text-emerald-600 dark:text-emerald-400">
                      {a.isActive ? a.lastStatus : "paused"}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => toggleAlert(a)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    {a.isActive ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                    {a.isActive ? "Pause" : "Resume"}
                  </button>
                  <button
                    onClick={() => deleteAlert(a.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 text-rose-600 dark:border-rose-900 dark:text-rose-400 px-2.5 py-1.5 text-xs font-medium hover:bg-rose-50 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
