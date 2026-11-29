"use client";

import React, { useState } from "react";
import { usePathname } from "next/navigation";
import { Bot, X, Send, CheckCircle2, Sparkles } from "lucide-react";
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
          aria-label="Open TravelOne AI Assistant"
          className="fixed bottom-5 right-5 z-40 cos-btn-primary px-4 py-3 text-sm shadow-cos-float"
        >
          <Sparkles className="w-4 h-4" />
          <span className="hidden sm:inline">TravelOne AI</span>
        </button>
      )}

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="TravelOne AI Assistant"
          className="fixed bottom-5 right-5 z-50 w-[370px] max-w-[calc(100vw-2rem)] h-[530px] rounded-[28px] cos-glass shadow-cos-float flex flex-col overflow-hidden"
        >
          <div
            className="px-5 py-3.5 text-white flex items-center justify-between"
            style={{ background: "linear-gradient(135deg, #0066FF 0%, #0ea5e9 100%)" }}
          >
            <div className="flex items-center gap-2 text-sm font-bold">
              <Bot className="w-4 h-4" />
              <span>TravelOne AI</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/20">{pathname}</span>
            </div>
            <button
              onClick={() => setOpen(false)}
              aria-label="Close AI drawer"
              className="p-1 rounded-full hover:bg-white/20 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 text-sm">
            {!messages.length && (
              <p className="text-xs text-slate-500 text-center py-8">
                Ask about your trips, expenses, uploaded tickets, or say &ldquo;Take me from Mehsana to Mumbai Airport tomorrow&rdquo;.
              </p>
            )}
            {messages.map((m, idx) => (
              <div key={idx} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div
                  className={`max-w-[88%] rounded-[20px] px-3.5 py-2.5 text-xs whitespace-pre-wrap ${
                    m.role === "user"
                      ? "bg-[#0066FF] text-white"
                      : "bg-slate-200/75 dark:bg-slate-800/85 text-slate-900 dark:text-slate-100"
                  }`}
                >
                  {m.content}
                </div>
              </div>
            ))}
            {loading && <p className="text-xs text-slate-500 italic">Thinking...</p>}

            {pendingTrip && (
              <div className="p-3.5 rounded-2xl border border-[#0066FF]/40 bg-blue-50/90 dark:bg-blue-950/40 text-xs space-y-1.5">
                <p className="font-bold">{pendingTrip.title}</p>
                <p>
                  {pendingTrip.origin} → {pendingTrip.destination} ({formatINR(pendingTrip.budgetInr)})
                </p>
                <div className="flex gap-2 pt-1">
                  <button onClick={confirmTrip} className="cos-btn-primary px-3 py-1.5 text-xs">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Confirm &amp; Save
                  </button>
                  <button
                    onClick={() => setPendingTrip(null)}
                    className="cos-btn-secondary px-3 py-1.5 text-xs"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {savedNotice && <p className="text-xs text-emerald-600 font-semibold">{savedNotice}</p>}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              send();
            }}
            className="p-3 border-t border-slate-200/60 dark:border-white/10 flex gap-2"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask TravelOne AI..."
              className="cos-input flex-1 px-3.5 py-2 text-xs"
            />
            <button
              type="submit"
              disabled={loading}
              className="cos-btn-primary px-3.5 py-2"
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
