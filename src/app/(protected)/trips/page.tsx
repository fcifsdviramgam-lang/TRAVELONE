"use client";

import { useUiFeedback } from "@/components/UiFeedback";
import { useLanguage } from "@/components/LanguageContext";
import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  formatINR,
  formatDateIST,
  buildUberDeepLink,
  buildOlaWebLink,
  buildRapidoWebLink,
} from "@/lib/format";
import { Plus, Trash2, Car, ExternalLink, Search, Check, Route, Sparkles } from "lucide-react";
import AiAutoBookerModal, { type AiAutoBookerTriggerInput } from "@/components/AiAutoBookerModal";

interface Trip {
  id: string;
  recordCode: string;
  title: string;
  origin: string;
  destination: string;
  startDate: string;
  endDate: string;
  mode: string;
  budgetInr: number;
  actualSpendInr: number;
  status: string;
  version?: number;
  notes?: string | null;
}

export default function TripsPage() {
  const { notify, confirmAction } = useUiFeedback();
  const { t } = useLanguage();
  const [trips, setTrips] = useState<Trip[]>([]);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [rideDestination, setRideDestination] = useState("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [aiBookTrigger, setAiBookTrigger] = useState<AiAutoBookerTriggerInput | null>(null);

  const [form, setForm] = useState({
    title: "",
    origin: "",
    destination: "",
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10),
    mode: "train",
    budgetInr: "5000",
    notes: "",
  });

  const loadTrips = async () => {
    const params = new URLSearchParams();
    if (query) params.set("q", query);
    if (statusFilter) params.set("status", statusFilter);
    const res = await fetch(`/api/trips?${params.toString()}`);
    if (res.ok) {
      const data = await res.json();
      setTrips(data.trips || []);
    }
  };

  useEffect(() => {
    loadTrips();
  }, [statusFilter]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const res = await fetch("/api/trips", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...form, budgetInr: Number(form.budgetInr) }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to create trip");
      return;
    }
    setShowForm(false);
    setForm({ ...form, title: "", origin: "", destination: "", notes: "" });
    loadTrips();
  };

  const handleStatusChange = async (id: string, status: string, expectedVersion?: number) => {
    const res = await fetch(`/api/trips/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, ...(expectedVersion ? { expectedVersion } : {}) }),
    });
    if (!res.ok) {
      const d = await res.json();
      notify(d.error || "Unable to update status", "error");
      return;
    }
    loadTrips();
  };

  const handleDelete = async (id: string) => {
    if (!(await confirmAction({ title: "Archive Trip", message: "Move this trip to the Recycle Bin?", confirmLabel: "Archive", danger: true }))) return;
    const res = await fetch(`/api/trips/${id}`, { method: "DELETE" });
    if (res.ok) loadTrips();
  };

  const copyAddressAndOpen = async (url: string) => {
    if (rideDestination.trim()) {
      try {
        await navigator.clipboard.writeText(rideDestination.trim());
        setCopied(true);
        setTimeout(() => setCopied(false), 2500);
      } catch {
        // Ignore clipboard errors
      }
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("trips")}</h1>
          <p className="text-sm text-slate-500">
            Click any trip to build multi-leg itineraries (flights, trains, hotels, cabs) or launch Uber/Ola/Rapido
          </p>
        </div>
        <button
          onClick={() => setShowForm(!showForm)}
          className="cos-btn-primary px-4 py-2 text-sm font-medium"
        >
          <Plus className="w-4 h-4" /> {showForm ? "Close Form" : "New Trip"}
        </button>
      </div>

      {/* Quick Ride Hub */}
      <div className="p-5 cos-card space-y-3">
        <div className="flex items-center gap-2 font-semibold">
          <Car className="w-4 h-4 text-blue-600" />
          <span>Quick Ride Hub (Door-to-Door Transfer)</span>
        </div>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={rideDestination}
            onChange={(e) => setRideDestination(e.target.value)}
            placeholder="Enter drop-off address, railway station, airport, or hotel..."
            className="flex-1 px-3 py-2 cos-input text-sm"
          />
          <div className="flex flex-wrap gap-2">
            <a
              href={buildUberDeepLink(rideDestination || "Airport")}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-medium"
            >
              Uber <ExternalLink className="w-3.5 h-3.5" />
            </a>
            <button
              type="button"
              onClick={() => copyAddressAndOpen(buildOlaWebLink())}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium"
            >
              Ola <ExternalLink className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => copyAddressAndOpen(buildRapidoWebLink())}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-sm font-medium"
            >
              Rapido <ExternalLink className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
        {copied && (
          <p className="text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
            <Check className="w-3.5 h-3.5" /> Drop-off address copied to clipboard for instant paste in Ola/Rapido.
          </p>
        )}
      </div>

      {/* Create Trip Form */}
      {showForm && (
        <form
          onSubmit={handleCreate}
          className="p-5 cos-card space-y-4"
        >
          <h2 className="font-semibold">Create New Trip</h2>
          {error && <p className="text-sm text-red-600">{error}</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Trip Title *</label>
              <input
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g., Udaipur Weekend Trip"
                className="w-full px-3 py-2 cos-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Origin *</label>
              <input
                required
                value={form.origin}
                onChange={(e) => setForm({ ...form, origin: e.target.value })}
                placeholder="e.g., Palanpur"
                className="w-full px-3 py-2 cos-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Destination *</label>
              <input
                required
                value={form.destination}
                onChange={(e) => setForm({ ...form, destination: e.target.value })}
                placeholder="e.g., Udaipur"
                className="w-full px-3 py-2 cos-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Start Date *</label>
              <input
                type="date"
                required
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                className="w-full px-3 py-2 cos-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">End Date *</label>
              <input
                type="date"
                required
                value={form.endDate}
                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                className="w-full px-3 py-2 cos-input text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Mode &amp; Budget (₹)</label>
              <div className="flex gap-2">
                <select
                  value={form.mode}
                  onChange={(e) => setForm({ ...form, mode: e.target.value })}
                  className="px-2.5 py-2 cos-input text-sm"
                >
                  <option value="train">Train</option>
                  <option value="flight">Flight</option>
                  <option value="bus">Bus</option>
                  <option value="car">Car</option>
                  <option value="mixed">Mixed</option>
                </select>
                <input
                  type="number"
                  min={0}
                  value={form.budgetInr}
                  onChange={(e) => setForm({ ...form, budgetInr: e.target.value })}
                  className="flex-1 px-3 py-2 cos-input text-sm"
                />
              </div>
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Notes</label>
            <textarea
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Train number, hotel name, or packing reminders..."
              className="w-full px-3 py-2 cos-input text-sm"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 cos-btn-primary text-sm font-medium"
          >
            Save Trip
          </button>
        </form>
      )}

      {/* Search & Filter */}
      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && loadTrips()}
            placeholder="Search by title, city, or code (press Enter)..."
            className="w-full pl-9 pr-3 py-2 cos-input text-sm"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 cos-input text-sm"
        >
          <option value="">All Statuses</option>
          <option value="planned">Planned</option>
          <option value="approved">Approved</option>
          <option value="active">Active</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <button
          onClick={loadTrips}
          className="px-3.5 py-2 cos-input text-sm font-medium"
        >
          Search
        </button>
      </div>

      {/* Trips Table */}
      <div className="cos-card overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Code / Trip</th>
              <th className="px-4 py-3">Route</th>
              <th className="px-4 py-3">Dates</th>
              <th className="px-4 py-3">Budget / Spend</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {!trips.length ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  No trips found. Click &ldquo;New Trip&rdquo; to create one.
                </td>
              </tr>
            ) : (
              trips.map((trip) => (
                <tr key={trip.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <Link
                      href={`/trips/${trip.id}`}
                      className="font-semibold text-blue-600 hover:underline"
                    >
                      {trip.title}
                    </Link>
                    <p className="text-xs text-slate-500">{trip.recordCode} • {trip.mode}</p>
                  </td>
                  <td className="px-4 py-3">
                    {trip.origin} → {trip.destination}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-xs">
                    {formatDateIST(trip.startDate)} – {formatDateIST(trip.endDate)}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <p className="font-medium">{formatINR(trip.budgetInr)}</p>
                    <p className="text-xs text-slate-500">Spent: {formatINR(trip.actualSpendInr)}</p>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={trip.status}
                      onChange={(e) => handleStatusChange(trip.id, e.target.value, trip.version)}
                      className="text-xs px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="planned">Planned</option>
                      <option value="approved">Approved</option>
                      <option value="active">Active</option>
                      <option value="completed">Completed</option>
                      <option value="cancelled">Cancelled</option>
                    </select>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setAiBookTrigger({
                          tripId: trip.id,
                          tripTitle: trip.title,
                          origin: trip.origin,
                          destination: trip.destination,
                          travelDate: trip.startDate.slice(0, 10),
                          budgetInr: trip.budgetInr,
                          preferredMode: trip.mode,
                        })
                      }
                      className="cos-btn-primary px-2.5 py-1 text-xs"
                    >
                      <Sparkles className="w-3.5 h-3.5" /> AI Book
                    </button>
                    <Link
                      href={`/trips/${trip.id}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-xs font-medium"
                    >
                      <Route className="w-3.5 h-3.5" /> Itinerary
                    </Link>
                    <button
                      onClick={() => setRideDestination(trip.destination)}
                      title="Set as Quick Ride drop-off"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Car className="w-3.5 h-3.5" /> Ride
                    </button>
                    <button
                      onClick={() => handleDelete(trip.id)}
                      title="Archive trip"
                      className="p-1.5 rounded text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <AiAutoBookerModal
        open={Boolean(aiBookTrigger)}
        trigger={aiBookTrigger}
        onClose={() => setAiBookTrigger(null)}
        onBooked={loadTrips}
      />
    </div>
  );
}
