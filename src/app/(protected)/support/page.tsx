"use client";

import { useUiFeedback } from "@/components/UiFeedback";
import React, { useEffect, useState } from "react";
import { LifeBuoy, Send } from "lucide-react";
import { formatDateIST } from "@/lib/format";

interface Ticket {
  id: string;
  ticketCode: string;
  subject: string;
  category: string;
  priority: string;
  message: string;
  status: string;
  adminReply?: string | null;
  createdAt: string;
  user: { fullName: string; email: string };
}

export default function SupportPage() {
  const { notify } = useUiFeedback();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [subject, setSubject] = useState("");
  const [category, setCategory] = useState("General");
  const [priority, setPriority] = useState("medium");
  const [message, setMessage] = useState("");
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");

  const loadTickets = async () => {
    const res = await fetch("/api/support");
    if (res.ok) {
      const data = await res.json();
      setTickets(data.tickets || []);
      setCanManage(Boolean(data.canManage));
    }
  };

  useEffect(() => {
    loadTickets();
  }, []);

  const submitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice("");
    const res = await fetch("/api/support", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject, category, priority, message }),
    });
    if (res.ok) {
      setSubject("");
      setMessage("");
      setNotice("Support ticket submitted.");
      loadTickets();
    } else {
      notify((await res.json()).error || "Could not submit ticket", "error");
    }
  };

  const updateTicket = async (id: string, status: string) => {
    const res = await fetch("/api/support", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, status, adminReply: replyDrafts[id] }),
    });
    if (res.ok) loadTickets();
  };

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <LifeBuoy className="w-6 h-6 text-blue-600" /> Help &amp; Support Desk
        </h1>
        <p className="text-sm text-slate-500">
          Report booking issues, reimbursement questions, or feature requests
        </p>
      </div>

      {notice && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      <form
        onSubmit={submitTicket}
        className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
      >
        <h2 className="font-semibold text-sm">Raise a New Support Request</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input
            required
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Brief subject..."
            className="sm:col-span-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          >
            <option value="General">General</option>
            <option value="Booking">Booking / Itinerary</option>
            <option value="Expense">Expense / Reimbursement</option>
            <option value="Technical">Technical / App Bug</option>
            <option value="Access">Role / Account Access</option>
          </select>
          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          >
            <option value="low">Low Priority</option>
            <option value="medium">Medium Priority</option>
            <option value="high">High Priority</option>
          </select>
        </div>
        <textarea
          required
          rows={3}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Describe your issue or request clearly..."
          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
        >
          <Send className="w-4 h-4" /> Submit Ticket
        </button>
      </form>

      <div className="space-y-3">
        <h2 className="font-semibold text-sm">Tickets ({tickets.length})</h2>
        {!tickets.length ? (
          <p className="text-xs text-slate-500">No support tickets found.</p>
        ) : (
          tickets.map((t) => (
            <div
              key={t.id}
              className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-sm">
                    {t.ticketCode} — {t.subject}
                  </p>
                  <p className="text-xs text-slate-500">
                    {t.user.fullName} • {t.category} • {t.priority.toUpperCase()} •{" "}
                    {formatDateIST(t.createdAt)}
                  </p>
                </div>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 dark:bg-slate-800 capitalize">
                  {t.status.replace("_", " ")}
                </span>
              </div>
              <p className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap">
                {t.message}
              </p>
              {t.adminReply && (
                <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/30 text-xs">
                  <strong className="text-blue-700 dark:text-blue-300">Support Response:</strong>{" "}
                  {t.adminReply}
                </div>
              )}
              {canManage && (
                <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <input
                    value={replyDrafts[t.id] ?? t.adminReply ?? ""}
                    onChange={(e) => setReplyDrafts({ ...replyDrafts, [t.id]: e.target.value })}
                    placeholder="Write admin reply..."
                    className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  />
                  <button
                    onClick={() => updateTicket(t.id, "in_progress")}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
                  >
                    In Progress
                  </button>
                  <button
                    onClick={() => updateTicket(t.id, "resolved")}
                    className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium"
                  >
                    Resolve &amp; Notify
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
