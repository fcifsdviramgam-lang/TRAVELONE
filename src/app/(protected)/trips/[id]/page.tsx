"use client";

import { useUiFeedback } from "@/components/UiFeedback";
import React, { useEffect, useState, use } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Plus,
  Trash2,
  ExternalLink,
  FileText,
  ReceiptIndianRupee,
  Route,
  CheckSquare,
  Square,
  Sparkles,
  MessageSquare,
  Send,
  Users,
  FileDown,
} from "lucide-react";
import {
  formatINR,
  formatDateIST,
  buildUberDeepLink,
  buildOlaWebLink,
  buildRapidoWebLink,
} from "@/lib/format";
import type { SplitCalculation } from "@/lib/split";

interface TripLeg {
  id: string;
  legOrder: number;
  mode: string;
  providerName?: string | null;
  bookingRef?: string | null;
  fromLocation?: string | null;
  toLocation?: string | null;
  departureAt?: string | null;
  fareInr: number;
  bookingStatus: string;
  notes?: string | null;
}

interface TripMemberItem {
  id: string;
  name: string;
  email?: string | null;
  roleLabel: string;
}

interface TripTaskItem {
  id: string;
  title: string;
  category: string;
  priority: string;
  isDone: boolean;
}

interface TripComment {
  id: string;
  body: string;
  createdAt: string;
  author: { fullName: string; role: string };
}

interface TripDetail {
  id: string;
  recordCode: string;
  title: string;
  origin: string;
  destination: string;
  startDate: string;
  endDate: string;
  mode: string;
  status: string;
  budgetInr: number;
  actualSpendInr: number;
  notes?: string | null;
  legs: TripLeg[];
  members: TripMemberItem[];
  tasks: TripTaskItem[];
  comments: TripComment[];
  expenses: {
    id: string;
    recordCode: string;
    category: string;
    paidByName?: string | null;
    amountInr: number;
    expenseDate: string;
  }[];
  documents: { id: string; title: string; fileName: string; category: string }[];
  split: SplitCalculation;
}

export default function TripDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { notify, confirmAction } = useUiFeedback();
  const [trip, setTrip] = useState<TripDetail | null>(null);
  const [error, setError] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [taskCategory, setTaskCategory] = useState<"Packing" | "Booking" | "Documents" | "Pre-Trip">("Packing");
  const [commentBody, setCommentBody] = useState("");
  const [memberName, setMemberName] = useState("");
  const [memberRole, setMemberRole] = useState("Traveler");

  const [legForm, setLegForm] = useState({
    mode: "train",
    providerName: "",
    bookingRef: "",
    fromLocation: "",
    toLocation: "",
    departureAt: "",
    fareInr: "",
    bookingStatus: "planned",
    notes: "",
  });

  const loadTrip = async () => {
    const res = await fetch(`/api/trips/${id}`);
    if (!res.ok) {
      setError((await res.json()).error || "Trip not found");
      return;
    }
    setTrip((await res.json()).trip);
  };

  useEffect(() => {
    loadTrip();
  }, [id]);

  const addLeg = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch(`/api/trips/${id}/legs`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...legForm,
        fareInr: Number(legForm.fareInr || 0),
        departureAt: legForm.departureAt || null,
      }),
    });
    if (res.ok) {
      setLegForm({
        mode: "train",
        providerName: "",
        bookingRef: "",
        fromLocation: "",
        toLocation: "",
        departureAt: "",
        fareInr: "",
        bookingStatus: "planned",
        notes: "",
      });
      loadTrip();
    } else {
      notify((await res.json()).error || "Could not add leg", "error");
    }
  };

  const updateLegStatus = async (legId: string, bookingStatus: string) => {
    await fetch(`/api/trips/${id}/legs/${legId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ bookingStatus }),
    });
    loadTrip();
  };

  const deleteLeg = async (legId: string) => {
    if (!(await confirmAction({ title: "Remove Leg", message: "Delete this itinerary leg?", confirmLabel: "Remove", danger: true }))) return;
    await fetch(`/api/trips/${id}/legs/${legId}`, { method: "DELETE" });
    loadTrip();
  };

  const addMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberName.trim()) return;
    const res = await fetch(`/api/trips/${id}/members`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: memberName.trim(), roleLabel: memberRole }),
    });
    if (res.ok) {
      setMemberName("");
      loadTrip();
    }
  };

  const deleteMember = async (memberId: string) => {
    await fetch(`/api/trips/${id}/members/${memberId}`, { method: "DELETE" });
    loadTrip();
  };

  const addTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    const res = await fetch(`/api/trips/${id}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: taskTitle.trim(), category: taskCategory, priority: "medium" }),
    });
    if (res.ok) {
      setTaskTitle("");
      loadTrip();
    }
  };

  const autoGeneratePacking = async () => {
    const res = await fetch(`/api/trips/${id}/tasks`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ autoGenerate: true }),
    });
    if (res.ok) loadTrip();
  };

  const toggleTask = async (task: TripTaskItem) => {
    await fetch(`/api/trips/${id}/tasks/${task.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isDone: !task.isDone }),
    });
    loadTrip();
  };

  const deleteTask = async (taskId: string) => {
    await fetch(`/api/trips/${id}/tasks/${taskId}`, { method: "DELETE" });
    loadTrip();
  };

  const postComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentBody.trim()) return;
    const res = await fetch(`/api/trips/${id}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: commentBody.trim() }),
    });
    if (res.ok) {
      setCommentBody("");
      loadTrip();
    }
  };

  if (error) {
    return (
      <div className="space-y-3">
        <Link href="/trips" className="inline-flex items-center gap-1 text-sm text-blue-600">
          <ArrowLeft className="w-4 h-4" /> Back to Trips
        </Link>
        <div className="p-4 rounded-xl bg-red-50 text-red-700 text-sm">{error}</div>
      </div>
    );
  }

  if (!trip) {
    return <div className="h-40 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />;
  }

  const totalLegFare = trip.legs.reduce((s, l) => s + l.fareInr, 0);
  const completedTasks = trip.tasks.filter((t) => t.isDone).length;

  return (
    <div className="space-y-6">
      <div>
        <Link href="/trips" className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline mb-2">
          <ArrowLeft className="w-3.5 h-3.5" /> All Trips
        </Link>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold">{trip.title}</h1>
            <p className="text-sm text-slate-500">
              {trip.recordCode} • {trip.origin} → {trip.destination} • {formatDateIST(trip.startDate)} to{" "}
              {formatDateIST(trip.endDate)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-right text-sm">
            <a
              href={`/api/trips/${trip.id}/export-docx`}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium"
            >
              <FileDown className="w-4 h-4" /> Export Word (.docx)
            </a>
            <div>
              <p className="text-xs text-slate-500">Budget</p>
              <p className="font-bold">{formatINR(trip.budgetInr)}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Itinerary Fares</p>
              <p className="font-bold text-blue-600">{formatINR(totalLegFare)}</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">Logged Spend</p>
              <p className="font-bold">{formatINR(trip.actualSpendInr)}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Add Leg Form */}
      <form
        onSubmit={addLeg}
        className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
      >
        <h2 className="font-semibold flex items-center gap-2 text-sm">
          <Plus className="w-4 h-4 text-blue-600" /> Add Itinerary Leg (Flight, Train, Bus, Hotel, or Ride)
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <select
            value={legForm.mode}
            onChange={(e) => setLegForm({ ...legForm, mode: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          >
            <option value="train">Train (IRCTC)</option>
            <option value="flight">Flight</option>
            <option value="bus">Intercity Bus</option>
            <option value="hotel">Hotel Stay</option>
            <option value="uber">Uber Cab</option>
            <option value="ola">Ola Cab / Auto</option>
            <option value="rapido">Rapido Bike / Auto</option>
            <option value="ondc">ONDC Mobility</option>
          </select>

          <input
            value={legForm.providerName}
            onChange={(e) => setLegForm({ ...legForm, providerName: e.target.value })}
            placeholder="Provider (e.g., IndiGo 6E-204 / Hotel Taj)"
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          />

          <input
            value={legForm.bookingRef}
            onChange={(e) => setLegForm({ ...legForm, bookingRef: e.target.value })}
            placeholder="PNR / Booking Reference"
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          />

          <input
            type="number"
            min={0}
            value={legForm.fareInr}
            onChange={(e) => setLegForm({ ...legForm, fareInr: e.target.value })}
            placeholder="Fare / Rate (₹)"
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          />

          <input
            value={legForm.fromLocation}
            onChange={(e) => setLegForm({ ...legForm, fromLocation: e.target.value })}
            placeholder="From (Station / Airport / Address)"
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          />

          <input
            value={legForm.toLocation}
            onChange={(e) => setLegForm({ ...legForm, toLocation: e.target.value })}
            placeholder="To (Destination / Hotel Address)"
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          />

          <input
            type="datetime-local"
            value={legForm.departureAt}
            onChange={(e) => setLegForm({ ...legForm, departureAt: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          />

          <select
            value={legForm.bookingStatus}
            onChange={(e) => setLegForm({ ...legForm, bookingStatus: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          >
            <option value="planned">Planned</option>
            <option value="held">Fare Held</option>
            <option value="confirmed">Confirmed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>

        <button
          type="submit"
          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
        >
          Add Leg to Itinerary
        </button>
      </form>

      {/* Multi-Leg Timeline */}
      <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <h2 className="font-semibold flex items-center gap-2">
          <Route className="w-4 h-4 text-blue-600" /> Door-to-Door Itinerary ({trip.legs.length} Legs)
        </h2>
        {!trip.legs.length ? (
          <p className="text-sm text-slate-500 py-6 text-center">
            No legs added yet. Add your train/flight, hotel check-in, and local Rapido/Uber/Ola legs above.
          </p>
        ) : (
          <div className="space-y-3">
            {trip.legs.map((leg, i) => (
              <div
                key={leg.id}
                className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 uppercase">
                      Leg {i + 1} • {leg.mode}
                    </span>
                    <span className="font-semibold text-sm">{leg.providerName || "Custom Leg"}</span>
                    {leg.bookingRef && (
                      <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                        PNR: {leg.bookingRef}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {leg.fromLocation || trip.origin} → {leg.toLocation || trip.destination}
                    {leg.departureAt ? ` • ${formatDateIST(leg.departureAt)}` : ""}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-sm mr-2">{formatINR(leg.fareInr)}</span>
                  <select
                    value={leg.bookingStatus}
                    onChange={(e) => updateLegStatus(leg.id, e.target.value)}
                    className="text-xs px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                  >
                    <option value="planned">Planned</option>
                    <option value="held">Fare Held</option>
                    <option value="confirmed">Confirmed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                  {leg.toLocation && (
                    <a
                      href={buildUberDeepLink(leg.toLocation)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs"
                    >
                      Uber <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <a
                    href={buildOlaWebLink()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2 py-1 rounded bg-emerald-700 text-white text-xs"
                  >
                    Ola
                  </a>
                  <a
                    href={buildRapidoWebLink()}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-2 py-1 rounded bg-amber-500 text-slate-950 text-xs"
                  >
                    Rapido
                  </a>
                  <button
                    onClick={() => deleteLeg(leg.id)}
                    className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded"
                    aria-label="Delete leg"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Group Travelers & Who-Owes-Whom Split Settlement */}
      <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-600" /> Group Travelers &amp; Expense Split Settlement
          </h2>
          <span className="text-xs text-slate-500">
            Equal Share: <strong>{formatINR(trip.split.perPersonShareInr)}</strong> / person
          </span>
        </div>

        <form onSubmit={addMember} className="flex flex-wrap gap-2">
          <input
            value={memberName}
            onChange={(e) => setMemberName(e.target.value)}
            placeholder="Add companion name (e.g., Rahul / Priya)..."
            className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
          />
          <select
            value={memberRole}
            onChange={(e) => setMemberRole(e.target.value)}
            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
          >
            <option value="Traveler">Traveler</option>
            <option value="Family">Family</option>
            <option value="Colleague">Colleague</option>
            <option value="Lead">Lead</option>
          </select>
          <button
            type="submit"
            className="px-3.5 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium"
          >
            Add Member
          </button>
        </form>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="space-y-1.5">
            <p className="font-semibold text-slate-500 uppercase text-[11px]">Member Balances</p>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 px-3">
              {trip.split.balances.map((b) => {
                const mem = trip.members.find((m) => m.name === b.name);
                return (
                  <div key={b.name} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold">{b.name}</span>
                      <span className="text-slate-500 ml-2">Paid {formatINR(b.paidInr)}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-semibold ${
                          b.netInr > 0
                            ? "text-emerald-600"
                            : b.netInr < 0
                            ? "text-red-600"
                            : "text-slate-500"
                        }`}
                      >
                        {b.netInr > 0
                          ? `+${formatINR(b.netInr)}`
                          : b.netInr < 0
                          ? `-${formatINR(-b.netInr)}`
                          : "Settled"}
                      </span>
                      {mem && (
                        <button
                          onClick={() => deleteMember(mem.id)}
                          className="text-red-500 hover:underline"
                          title="Remove member"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="font-semibold text-slate-500 uppercase text-[11px]">
              Minimum Settlement Transfers
            </p>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2 bg-slate-50 dark:bg-slate-800/40">
              {!trip.split.settlements.length ? (
                <p className="text-slate-500">All balances are settled.</p>
              ) : (
                trip.split.settlements.map((s, idx) => (
                  <div key={idx} className="flex items-center justify-between">
                    <span>
                      <strong>{s.from}</strong> pays <strong>{s.to}</strong>
                    </span>
                    <span className="font-bold text-blue-600">{formatINR(s.amountInr)}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Packing Checklist & Remarks */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-sm flex items-center gap-2">
              <CheckSquare className="w-4 h-4 text-blue-600" /> Packing &amp; Prep Checklist (
              {completedTasks}/{trip.tasks.length})
            </h2>
            <button
              onClick={autoGeneratePacking}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-xs font-medium"
            >
              <Sparkles className="w-3.5 h-3.5" /> Auto-Generate ({trip.mode})
            </button>
          </div>

          <form onSubmit={addTask} className="flex gap-2">
            <select
              value={taskCategory}
              onChange={(e) =>
                setTaskCategory(e.target.value as "Packing" | "Booking" | "Documents" | "Pre-Trip")
              }
              className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            >
              <option value="Packing">Packing</option>
              <option value="Documents">Documents</option>
              <option value="Booking">Booking</option>
              <option value="Pre-Trip">Pre-Trip</option>
            </select>
            <input
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="Add checklist item..."
              className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
            <button
              type="submit"
              className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium"
            >
              Add
            </button>
          </form>

          {!trip.tasks.length ? (
            <p className="text-xs text-slate-500 text-center py-4">
              Click &ldquo;Auto-Generate&rdquo; to create a tailored {trip.mode} checklist.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-64 overflow-y-auto">
              {trip.tasks.map((task) => (
                <div key={task.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <button
                    onClick={() => toggleTask(task)}
                    className="flex items-center gap-2 text-left flex-1"
                  >
                    {task.isDone ? (
                      <CheckSquare className="w-4 h-4 text-emerald-600 shrink-0" />
                    ) : (
                      <Square className="w-4 h-4 text-slate-400 shrink-0" />
                    )}
                    <span className={task.isDone ? "line-through text-slate-400" : ""}>
                      {task.title}
                    </span>
                  </button>
                  <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] text-slate-500">
                    {task.category}
                  </span>
                  <button
                    onClick={() => deleteTask(task.id)}
                    className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 rounded"
                    aria-label="Delete task"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col space-y-3">
          <h2 className="font-semibold text-sm flex items-center gap-2">
            <MessageSquare className="w-4 h-4 text-blue-600" /> Trip Notes &amp; Approval Remarks (
            {trip.comments.length})
          </h2>
          <div className="flex-1 max-h-56 overflow-y-auto space-y-2.5">
            {!trip.comments.length ? (
              <p className="text-xs text-slate-500 text-center py-6">
                No remarks yet. Leave updates for yourself or approvers below.
              </p>
            ) : (
              trip.comments.map((c) => (
                <div key={c.id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 text-xs">
                  <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                      {c.author.fullName} ({c.author.role.replace("_", " ")})
                    </span>
                    <span>{formatDateIST(c.createdAt)}</span>
                  </div>
                  <p className="whitespace-pre-wrap">{c.body}</p>
                </div>
              ))
            )}
          </div>
          <form onSubmit={postComment} className="flex gap-2 pt-1">
            <input
              value={commentBody}
              onChange={(e) => setCommentBody(e.target.value)}
              placeholder="Write a remark or approval note..."
              className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-blue-600 text-white text-xs font-medium"
            >
              <Send className="w-3.5 h-3.5" /> Post
            </button>
          </form>
        </div>
      </div>

      {/* Linked Expenses & Documents */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-sm flex items-center gap-2">
              <ReceiptIndianRupee className="w-4 h-4 text-emerald-600" /> Linked Expenses ({trip.expenses.length})
            </h3>
            <Link href="/expenses" className="text-xs text-blue-600 hover:underline">
              Add expense
            </Link>
          </div>
          {!trip.expenses.length ? (
            <p className="text-xs text-slate-500">No expenses linked to this trip yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {trip.expenses.map((e) => (
                <div key={e.id} className="py-2 flex justify-between">
                  <span>
                    {e.recordCode} • {e.category}
                    {e.paidByName ? ` (Paid by ${e.paidByName})` : ""} • {formatDateIST(e.expenseDate)}
                  </span>
                  <span className="font-semibold">{formatINR(e.amountInr)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-sm flex items-center gap-2">
              <FileText className="w-4 h-4 text-amber-600" /> Ticket Vault Files ({trip.documents.length})
            </h3>
            <Link href="/documents" className="text-xs text-blue-600 hover:underline">
              Upload ticket
            </Link>
          </div>
          {!trip.documents.length ? (
            <p className="text-xs text-slate-500">No tickets or vouchers attached to this trip yet.</p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {trip.documents.map((d) => (
                <div key={d.id} className="py-2 flex justify-between items-center">
                  <span>
                    {d.title} <span className="text-slate-400">({d.category})</span>
                  </span>
                  <a
                    href={`/api/documents/${d.id}/download`}
                    className="text-blue-600 hover:underline font-medium"
                  >
                    Download
                  </a>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
