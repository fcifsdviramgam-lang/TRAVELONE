"use client";

import { useUiFeedback } from "@/components/UiFeedback";
import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { LocateFixed, Search, ArrowRightLeft } from "lucide-react";
import LocationAutocompleteInput from "@/components/LocationAutocompleteInput";

export default function HomeSearchPanel() {
  const { notify } = useUiFeedback();
  const router = useRouter();
  const [origin, setOrigin] = useState("Mehsana, Gujarat");
  const [destination, setDestination] = useState("Mumbai Airport (BOM)");
  const [tripType, setTripType] = useState<"one_way" | "round_trip" | "multi_city">("one_way");
  const [travelDate, setTravelDate] = useState(
    new Date(Date.now() + 86400000).toISOString().slice(0, 10)
  );
  const [returnDate, setReturnDate] = useState(
    new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10)
  );
  const [departureTime, setDepartureTime] = useState("07:00");
  const [adults, setAdults] = useState("1");
  const [seniors, setSeniors] = useState("0");
  const [budgetInr, setBudgetInr] = useState("");
  const [luggage, setLuggage] = useState<"light" | "medium" | "heavy">("medium");
  const [locating, setLocating] = useState(false);

  const useCurrentLocation = () => {
    if (!navigator.geolocation) {
      notify("Geolocation is not supported in this browser.", "error");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await fetch(
            `/api/journeys/search?lat=${pos.coords.latitude}&lng=${pos.coords.longitude}`
          );
          if (res.ok) {
            const data = await res.json();
            if (data.label) setOrigin(data.label);
          }
        } finally {
          setLocating(false);
        }
      },
      () => {
        setLocating(false);
        notify("Location permission denied. Enter your pickup city or address manually.", "error");
      }
    );
  };

  const handleFindJourney = (e: React.FormEvent) => {
    e.preventDefault();
    const params = new URLSearchParams({
      origin: origin.trim(),
      destination: destination.trim(),
      tripType,
      travelDate,
      departureTime,
      adults,
      seniors,
      luggage,
      ...(tripType === "round_trip" ? { returnDate } : {}),
      ...(budgetInr ? { budgetInr } : {}),
    });
    router.push(`/plan?${params.toString()}`);
  };

  return (
    <form
      onSubmit={handleFindJourney}
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-lg p-5 sm:p-6 text-left space-y-4 max-w-5xl mx-auto"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-1 text-xs font-medium">
          {[
            { id: "one_way", label: "One-Way" },
            { id: "round_trip", label: "Round-Trip" },
            { id: "multi_city", label: "Multi-City" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTripType(t.id as "one_way" | "round_trip" | "multi_city")}
              className={`px-3 py-1.5 rounded-md ${
                tripType === t.id
                  ? "bg-white dark:bg-slate-900 text-blue-600 shadow-sm"
                  : "text-slate-600 dark:text-slate-400"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={useCurrentLocation}
          disabled={locating}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 hover:underline disabled:opacity-50"
        >
          <LocateFixed className="w-3.5 h-3.5" />
          {locating ? "Detecting GPS..." : "Use Current Location"}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        <div className="md:col-span-5">
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
            From (Doorstep, City, Station or Airport)
          </label>
          <LocationAutocompleteInput
            required
            value={origin}
            onChange={setOrigin}
            placeholder="e.g., Home in Mehsana, Gujarat"
          />
        </div>

        <div className="md:col-span-1 flex justify-center">
          <button
            type="button"
            onClick={() => {
              const tmp = origin;
              setOrigin(destination);
              setDestination(tmp);
            }}
            title="Swap origin and destination"
            className="p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <ArrowRightLeft className="w-4 h-4" />
          </button>
        </div>

        <div className="md:col-span-6">
          <label className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1">
            To (Destination Address, Airport or City)
          </label>
          <LocationAutocompleteInput
            required
            value={destination}
            onChange={setDestination}
            placeholder="e.g., Mumbai Airport (BOM) or New Delhi"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 items-end">
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Travel Date</label>
          <input
            type="date"
            required
            value={travelDate}
            onChange={(e) => setTravelDate(e.target.value)}
            className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
          />
        </div>
        {tripType === "round_trip" ? (
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Return Date</label>
            <input
              type="date"
              required
              value={returnDate}
              onChange={(e) => setReturnDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
          </div>
        ) : (
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Depart Time</label>
            <input
              type="time"
              value={departureTime}
              onChange={(e) => setDepartureTime(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
          </div>
        )}
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Adults / Seniors</label>
          <div className="flex gap-1.5">
            <input
              type="number"
              min={0}
              max={15}
              value={adults}
              onChange={(e) => setAdults(e.target.value)}
              title="Adults"
              className="w-1/2 px-2 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
            <input
              type="number"
              min={0}
              max={10}
              value={seniors}
              onChange={(e) => setSeniors(e.target.value)}
              title="Senior Citizens"
              className="w-1/2 px-2 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Luggage</label>
          <select
            value={luggage}
            onChange={(e) => setLuggage(e.target.value as "light" | "medium" | "heavy")}
            className="w-full px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
          >
            <option value="light">Light (Backpack)</option>
            <option value="medium">Medium (1 Bag)</option>
            <option value="heavy">Heavy / Family</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-500 mb-1">Max Budget (₹)</label>
          <input
            type="number"
            min={0}
            value={budgetInr}
            onChange={(e) => setBudgetInr(e.target.value)}
            placeholder="Optional"
            className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
          />
        </div>
        <div>
          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-semibold text-sm"
          >
            <Search className="w-4 h-4" /> Find My Journey
          </button>
        </div>
      </div>
    </form>
  );
}
