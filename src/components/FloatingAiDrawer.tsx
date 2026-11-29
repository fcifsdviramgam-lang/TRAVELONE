"use client";

import React, { useState } from "react";
import { usePathname } from "next/navigation";
import { Bot, X, Send, CheckCircle2 } from "lucide-react";
import { formatINR } from "@/lib/format";
import type { TripSuggestion } from "@/lib/ai";

interface MiniMsg {
  role: "user" | "assistant";
  content: string;
}

export default function FloatingAiDrawer() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<MiniMsg[]>([]);
  const [pendingTrip, setPendingTrip] = useState<TripSuggestion | null>(null);
  const [savedNotice, setSavedNotice] = useState("");

  // Hide floating button on dedicated /ai page
  if (pathname === "/ai") return null;

  const send = async () => {
    const text = input.trim();
    if (!text || loading) return;
    setInput("");
    setSavedNotice("");
    setMessages((prev) => [...prev, { role: "user", content: text }]);
    setLoading(true);
    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text, contextRoute: pathname }),
      });
      const data = await res.json();
      if (res.ok && data.reply) {
        setMessages((prev) => [...prev, { role: "assistant", content: data.reply.content }]);
        if (data.suggestedTrip) setPendingTrip(data.suggestedTrip);
      } else {
        setMessages((prev) => [
          ...prev,
          { role: "assistant", content: data.error || "Unable to reach AI assistant." },
        ]);
      }
    } finally {
      setLoading(false);
    }
  };

  const confirmTrip = async () => {
    if (!pendingTrip) return;
    const res = await fetch("/api/trips", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(pendingTrip),
    });
    const data = await res.json();
    if (res.ok) {
      setSavedNotice(`Saved trip ${data.trip.recordCode} to database.`);
      setPendingTrip(null);
    }
  };

  return (
    <div className="no-print">
      {!open && (
        <button
          onClick={() => setOpen(true)}
          aria-label="Open AI Travel Assistant"
          className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-3 rounded-full bg-blue-600 hover:bg-blue-700 text-white shadow-lg text-sm font-medium"
        >
          <Bot className="w-4 h-4" />
          <span className="hidden sm:inline">Ask Travel AI</span>
        </button>
      )}

      {open && (
        <div className="fixed bottom-5 right-5 z-50 w-[360px] max-w-[calc(100vw-2rem)] h-[520px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 bg-blue-600 text-white flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold">
              <Bot className="w-4 h-4" />
              <span>Travel One AI</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/20">{pathname}</span>
            </div>
            <button onClick={() => setOpen(false)} aria-label="Close AI drawer">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3 space-y-2.5 text-sm">
            {!messages.length && (
              <p className="text-xs text-slate-500 text-center py-8">
                Ask about your trips, expenses, uploaded tickets, or say &ldquo;Plan a trip from Surat to Jaipur&rdquo;.
              </p>
            )}
            {messages.map((m, idx) => (
              <div key={idx} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[88%] rounded-xl px-3 py-2 text-xs whitespace-pre-wrap ${
                    m.role === "user"
                      ? "bg-blue-600 text-white"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                  }`}
                >
                  {m.content}
                </div>
              </div>
            ))}
            {loading && <p className="text-xs text-slate-500 italic">Thinking...</p>}

            {pendingTrip && (
              <div className="p-3 rounded-xl border border-blue-500 bg-blue-50 dark:bg-blue-950/30 text-xs space-y-1.5">
                <p className="font-semibold">{pendingTrip.title}</p>
                <p>
                  {pendingTrip.origin} → {pendingTrip.destination} ({formatINR(pendingTrip.budgetInr)})
                </p>
                <div className="flex gap-2 pt-1">
                  <button
                    onClick={confirmTrip}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-blue-600 text-white font-medium"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Confirm &amp; Save
                  </button>
                  <button
                    onClick={() => setPendingTrip(null)}
                    className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {savedNotice && (
              <p className="text-xs text-emerald-600 font-medium">{savedNotice}</p>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
            className="p-2.5 border-t border-slate-200 dark:border-slate-800 flex gap-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask AI..."
              className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
            />
            <button
              type="submit"
              disabled={loading}
              className="px-3 py-2 rounded-lg bg-blue-600 text-white disabled:opacity-50"
              aria-label="Send message"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
