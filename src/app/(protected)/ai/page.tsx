"use client";

import { useUiFeedback } from "@/components/UiFeedback";
import React, { useEffect, useState } from "react";
import {
  Bot,
  Send,
  CheckCircle2,
  Sparkles,
  Plus,
  Trash2,
  Copy,
  Check,
  Download,
  Mic,
  MicOff,
  Pencil,
} from "lucide-react";
import { formatINR } from "@/lib/format";
import type { TripSuggestion } from "@/lib/ai";
import AiAutoBookerModal, { type AiAutoBookerTriggerInput } from "@/components/AiAutoBookerModal";

interface ConversationItem {
  id: string;
  title: string;
  updatedAt: string;
}

interface ChatMessage {
  id: string;
  role: string;
  content: string;
  provider?: string | null;
}

export default function AiWorkspacePage() {
  const { notify, confirmAction, promptInput } = useUiFeedback();
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [includeDocuments, setIncludeDocuments] = useState(false);
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [pendingTrip, setPendingTrip] = useState<TripSuggestion | null>(null);
  const [confirmMessage, setConfirmMessage] = useState("");
  const [userTrips, setUserTrips] = useState<
    { id: string; recordCode: string; title: string; origin: string; destination: string; startDate: string; budgetInr: number; mode: string }[]
  >([]);
  const [selectedTripId, setSelectedTripId] = useState("");
  const [aiBookTrigger, setAiBookTrigger] = useState<AiAutoBookerTriggerInput | null>(null);

  const loadConversations = async (selectId?: string | null) => {
    const res = await fetch("/api/ai/conversations");
    if (!res.ok) return;
    const list: ConversationItem[] = (await res.json()).conversations || [];
    setConversations(list);
    if (selectId !== undefined) {
      setActiveConvId(selectId);
    } else if (!activeConvId && list.length > 0) {
      setActiveConvId(list[0].id);
    }
  };

  const loadMessages = async (convId: string | null) => {
    if (!convId) {
      setMessages([]);
      return;
    }
    const res = await fetch(`/api/ai/chat?conversationId=${convId}`);
    if (res.ok) setMessages((await res.json()).messages || []);
  };

  useEffect(() => {
    loadConversations();
    fetch("/api/trips")
      .then((r) => (r.ok ? r.json() : { trips: [] }))
      .then((d) => {
        const list = d.trips || [];
        setUserTrips(list);
        if (list[0]?.id) setSelectedTripId(list[0].id);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadMessages(activeConvId);
  }, [activeConvId]);

  const startNewChat = async () => {
    const res = await fetch("/api/ai/conversations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "New Trip Chat" }),
    });
    if (res.ok) {
      const { conversation } = await res.json();
      setPendingTrip(null);
      setConfirmMessage("");
      await loadConversations(conversation.id);
      setMessages([]);
    }
  };

  const renameConversation = async (conv: ConversationItem) => {
    const next = await promptInput("Rename Conversation", conv.title);
    if (!next || !next.trim()) return;
    await fetch("/api/ai/conversations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: conv.id, title: next.trim() }),
    });
    loadConversations(activeConvId);
  };

  const deleteConversation = async (id: string) => {
    if (!(await confirmAction({ title: "Delete Conversation", message: "Delete this AI chat thread permanently?", confirmLabel: "Delete", danger: true }))) return;
    await fetch(`/api/ai/conversations?id=${id}`, { method: "DELETE" });
    const nextId = activeConvId === id ? null : activeConvId;
    await loadConversations(nextId);
    if (!nextId) setMessages([]);
  };

  const sendMessage = async (textOverride?: string) => {
    const message = (textOverride ?? input).trim();
    if (!message || loading) return;

    setInput("");
    setConfirmMessage("");
    setMessages((prev) => [...prev, { id: `temp-${Date.now()}`, role: "user", content: message }]);
    setLoading(true);

    try {
      const res = await fetch("/api/ai/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message, conversationId: activeConvId, contextRoute: "/ai", includeDocuments }),
      });
      const data = await res.json();
      if (res.ok && data.reply) {
        if (!activeConvId && data.conversationId) {
          await loadConversations(data.conversationId);
        } else {
          loadConversations(activeConvId);
        }
        setMessages((prev) => [...prev, data.reply]);
        if (data.suggestedTrip) setPendingTrip(data.suggestedTrip);
      } else {
        setMessages((prev) => [
          ...prev,
          { id: `err-${Date.now()}`, role: "assistant", content: data.error || "AI request failed." },
        ]);
      }
    } finally {
      setLoading(false);
    }
  };

  const confirmAndSaveTrip = async () => {
    if (!pendingTrip) return;
    const res = await fetch("/api/trips", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(pendingTrip),
    });
    const data = await res.json();
    if (res.ok) {
      setConfirmMessage(`Confirmed & saved to database as ${data.trip.recordCode}!`);
      setPendingTrip(null);
    } else {
      notify(data.error || "Could not save trip", "error");
    }
  };

  const copyMessage = async (m: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(m.content);
      setCopiedId(m.id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const exportMarkdown = () => {
    if (!messages.length) return;
    const title =
      conversations.find((c) => c.id === activeConvId)?.title || "Travel One AI Chat";
    const md = [
      `# ${title}`,
      "",
      ...messages.map((m) => `### ${m.role === "user" ? "You" : "Travel One AI"}\n\n${m.content}\n`),
    ].join("\n");
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `travel-one-chat-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const toggleVoiceInput = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: { [i: number]: { [j: number]: { transcript: string } } } }) => void;
        onend: () => void;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: (e: { results: { [i: number]: { [j: number]: { transcript: string } } } }) => void;
        onend: () => void;
        start: () => void;
      };
    };
    const Rec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Rec) {
      notify("Voice input is not supported in this browser.", "error");
      return;
    }
    const recognition = new Rec();
    recognition.lang = "en-IN";
    recognition.interimResults = false;
    setListening(true);
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript || "";
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    recognition.onend = () => setListening(false);
    recognition.start();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
      {/* Conversations Sidebar */}
      <div className="lg:col-span-1 cos-card p-3 flex flex-col max-h-[620px]">
        <button
          onClick={startNewChat}
          className="w-full mb-3 px-3 py-2 cos-btn-primary text-xs font-medium"
        >
          <Plus className="w-4 h-4" /> New Conversation
        </button>

        <div className="flex-1 overflow-y-auto space-y-1">
          {!conversations.length ? (
            <p className="text-xs text-slate-500 text-center py-6">No saved chats yet.</p>
          ) : (
            conversations.map((c) => (
              <div
                key={c.id}
                className={`group flex items-center justify-between gap-1 px-2.5 py-2 rounded-lg text-xs cursor-pointer ${
                  activeConvId === c.id
                    ? "bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-semibold"
                    : "hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
                }`}
                onClick={() => setActiveConvId(c.id)}
              >
                <span className="truncate flex-1">{c.title}</span>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    renameConversation(c);
                  }}
                  title="Rename"
                  className="opacity-60 hover:opacity-100 p-0.5"
                >
                  <Pencil className="w-3 h-3" />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteConversation(c.id);
                  }}
                  title="Delete"
                  className="opacity-60 hover:opacity-100 text-red-500 p-0.5"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Main Chat Panel */}
      <div className="lg:col-span-3 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Bot className="w-6 h-6 text-blue-600" /> AI Travel Agent
            </h1>
            <p className="text-xs text-slate-500">
              Reads your authorized trips, expenses &amp; vaulted documents. Confirmation required before saving any record.
            </p>
          </div>
          <button
            onClick={exportMarkdown}
            disabled={!messages.length}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 cos-input text-xs font-medium disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5" /> Export .md
          </button>
        </div>

        {/* Select Trip -> AI Auto-Search & Book Launcher */}
        <div className="cos-card p-3.5 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-xs font-bold">
            <Sparkles className="w-4 h-4 text-[#0066FF]" />
            <span>Select a Trip &amp; Let AI Search Availability + Book All:</span>
          </div>
          <div className="flex flex-wrap items-center gap-2 flex-1 justify-end">
            <select
              value={selectedTripId}
              onChange={(e) => setSelectedTripId(e.target.value)}
              aria-label="Select trip for AI auto-booking"
              className="cos-input px-3 py-1.5 text-xs min-w-[200px]"
            >
              {!userTrips.length && <option value="">No trips yet — ask AI below to plan one</option>}
              {userTrips.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.recordCode} — {t.title} ({t.origin} → {t.destination})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!selectedTripId}
              onClick={() => {
                const t = userTrips.find((x) => x.id === selectedTripId);
                if (!t) return;
                setAiBookTrigger({
                  tripId: t.id,
                  tripTitle: t.title,
                  origin: t.origin,
                  destination: t.destination,
                  travelDate: t.startDate.slice(0, 10),
                  budgetInr: t.budgetInr,
                  preferredMode: t.mode,
                });
              }}
              className="cos-btn-primary px-4 py-1.5 text-xs"
            >
              <Sparkles className="w-3.5 h-3.5" /> AI Search &amp; Book Trip
            </button>
          </div>
        </div>

        {/* Suggested Prompts */}
        <div className="flex flex-wrap gap-2">
          {[
            "Plan a 2-day trip from Ahmedabad to Udaipur under ₹8,000",
            "Summarize my trips, expenses, and pending approvals",
            "What PNR or booking details are in my uploaded tickets?",
            "Translate my trip summary into Hindi and Gujarati",
          ].map((prompt) => (
            <button
              key={prompt}
              onClick={() => sendMessage(prompt)}
              className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-600" /> {prompt}
            </button>
          ))}
        </div>

        {/* Chat History */}
        <div className="h-[400px] overflow-y-auto p-4 cos-card space-y-3">
          {!messages.length && (
            <p className="text-sm text-slate-500 text-center py-12">
              Start a conversation — ask the agent to plan a route, check expenses, or read uploaded tickets.
            </p>
          )}
          {messages.map((m) => (
            <div
              key={m.id}
              className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
            >
              <div
                className={`max-w-[88%] rounded-xl px-4 py-2.5 text-sm whitespace-pre-wrap ${
                  m.role === "user"
                    ? "bg-blue-600 text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100"
                }`}
              >
                <div>{m.content}</div>
                {m.role === "assistant" && (
                  <div className="mt-2 pt-1.5 border-t border-slate-200/70 dark:border-slate-700/70 flex items-center justify-between gap-3 text-[10px] text-slate-500">
                    <span>{m.provider || "Travel One AI"}</span>
                    <button
                      onClick={() => copyMessage(m)}
                      className="inline-flex items-center gap-1 hover:text-blue-600"
                    >
                      {copiedId === m.id ? (
                        <>
                          <Check className="w-3 h-3" /> Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" /> Copy
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            </div>
          ))}
          {loading && (
            <div className="text-xs text-slate-500 italic">AI Agent is checking routes &amp; records...</div>
          )}
        </div>

        {/* Confirmation Gate Card */}
        {pendingTrip && (
          <div className="p-4 rounded-xl border-2 border-blue-600 bg-blue-50 dark:bg-blue-950/30 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm">Confirm Trip Draft Before Saving</h3>
              <span className="text-xs font-semibold px-2 py-0.5 rounded bg-blue-600 text-white uppercase">
                {pendingTrip.mode}
              </span>
            </div>
            <p className="text-sm">
              <strong>{pendingTrip.title}</strong> ({pendingTrip.origin} → {pendingTrip.destination})
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Dates: {pendingTrip.startDate} to {pendingTrip.endDate} • Est. Budget:{" "}
              <strong>{formatINR(pendingTrip.budgetInr)}</strong>
            </p>
            {pendingTrip.notes && (
              <p className="text-xs text-slate-600 dark:text-slate-400">{pendingTrip.notes}</p>
            )}
            <div className="flex flex-wrap gap-2 pt-2">
              <button
                type="button"
                onClick={() =>
                  setAiBookTrigger({
                    tripTitle: pendingTrip.title,
                    origin: pendingTrip.origin,
                    destination: pendingTrip.destination,
                    travelDate: pendingTrip.startDate,
                    budgetInr: pendingTrip.budgetInr,
                    preferredMode: pendingTrip.mode,
                  })
                }
                className="cos-btn-primary px-4 py-1.5 text-xs"
              >
                <Sparkles className="w-4 h-4" /> Check Availability &amp; Auto-Book Now
              </button>
              <button
                type="button"
                onClick={confirmAndSaveTrip}
                className="cos-btn-secondary px-3.5 py-1.5 text-xs"
              >
                <CheckCircle2 className="w-4 h-4" /> Save Draft Only
              </button>
              <button
                onClick={() => setPendingTrip(null)}
                className="px-3.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {confirmMessage && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-700 dark:text-emerald-300">
            {confirmMessage}
          </div>
        )}

        {/* Input with Voice Mic */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="space-y-2"
        >
          <label className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input type="checkbox" checked={includeDocuments} onChange={(e) => setIncludeDocuments(e.target.checked)} className="mt-0.5" />
            <span>Include relevant saved document excerpts with AI messages while this setting is enabled. Matching text will be sent to the configured AI provider.</span>
          </label>
          <div className="flex gap-2">
          <button
            type="button"
            onClick={toggleVoiceInput}
            title="Voice input"
            className={`px-3 py-2.5 rounded-xl border text-sm ${
              listening
                ? "border-red-500 bg-red-50 text-red-600"
                : "border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300"
            }`}
          >
            {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask about routes, trips, expenses, uploaded tickets, or translations..."
            className="flex-1 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
          <button
            type="submit"
            disabled={loading}
            className="cos-btn-primary px-4 py-2.5 text-sm"
          >
            <Send className="w-4 h-4" /> Send
          </button>
          </div>
        </form>
      </div>

      <AiAutoBookerModal
        open={Boolean(aiBookTrigger)}
        trigger={aiBookTrigger}
        onClose={() => setAiBookTrigger(null)}
      />
    </div>
  );
}
