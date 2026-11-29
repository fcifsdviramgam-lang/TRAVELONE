"use client";

import { useUiFeedback } from "@/components/UiFeedback";
import { useLanguage } from "@/components/LanguageContext";
import React, { useEffect, useState } from "react";
import {
  Upload,
  Download,
  Trash2,
  FileText,
  Search,
  Sparkles,
  History,
  ScanLine,
  ReceiptIndianRupee,
} from "lucide-react";
import { formatDateIST, formatINR } from "@/lib/format";
import type { OcrStructuredResult } from "@/lib/ocr";

interface DocVersion {
  id: string;
  versionNumber: number;
  fileName: string;
  fileSizeBytes: number;
  uploadedBy: string;
  createdAt: string;
}

interface VaultDoc {
  id: string;
  title: string;
  fileName: string;
  fileSizeBytes: number;
  category: string;
  accessScope: string;
  currentVersion: number;
  ocrStatus: string;
  ocrMetadata?: OcrStructuredResult | null;
  isImage: boolean;
  hasRagText: boolean;
  trip?: { id: string; recordCode: string; title: string } | null;
  ownerName: string;
  versions: DocVersion[];
  createdAt: string;
}

interface TripOption {
  id: string;
  recordCode: string;
  title: string;
}

export default function DocumentsPage() {
  const { notify, confirmAction } = useUiFeedback();
  const { t } = useLanguage();
  const [docs, setDocs] = useState<VaultDoc[]>([]);
  const [trips, setTrips] = useState<TripOption[]>([]);
  const [q, setQ] = useState("");
  const [uploading, setUploading] = useState(false);
  const [scanningId, setScanningId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [historyDoc, setHistoryDoc] = useState<VaultDoc | null>(null);
  const [ocrModalDoc, setOcrModalDoc] = useState<VaultDoc | null>(null);

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Ticket / Boarding Pass");
  const [accessScope, setAccessScope] = useState("private");
  const [tripId, setTripId] = useState("");
  const [notesText, setNotesText] = useState("");
  const [autoOcr, setAutoOcr] = useState(true);

  const loadData = async () => {
    const params = q ? `?q=${encodeURIComponent(q)}` : "";
    const [dRes, tRes] = await Promise.all([fetch(`/api/documents${params}`), fetch("/api/trips")]);
    if (dRes.ok) setDocs((await dRes.json()).documents || []);
    if (tRes.ok) setTrips((await tRes.json()).trips || []);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError("Please select a file first.");
      return;
    }
    setError("");
    setNotice("");
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("title", title || file.name);
      fd.append("category", category);
      fd.append("accessScope", accessScope);
      fd.append("autoOcr", String(autoOcr));
      if (tripId) fd.append("tripId", tripId);
      if (notesText) fd.append("notesText", notesText);

      const res = await fetch("/api/documents", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Upload failed");
      } else {
        setFile(null);
        setTitle("");
        setNotesText("");
        setNotice(
          data.document?.ocrStatus === "vision_ocr"
            ? "Uploaded & scanned with AI Vision OCR! Click 'View Scan' to inspect extracted fields."
            : "Uploaded to Document Vault successfully."
        );
        loadData();
      }
    } finally {
      setUploading(false);
    }
  };

  const triggerOcrScan = async (doc: VaultDoc) => {
    setError("");
    setNotice("");
    setScanningId(doc.id);
    try {
      const res = await fetch(`/api/documents/${doc.id}/ocr`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Vision OCR failed");
      } else {
        setNotice(`AI Vision OCR extracted details from "${doc.title}".`);
        await loadData();
        setOcrModalDoc({ ...doc, ocrStatus: "vision_ocr", ocrMetadata: data.ocr });
      }
    } finally {
      setScanningId(null);
    }
  };

  const logOcrAsExpense = async (doc: VaultDoc) => {
    const meta = doc.ocrMetadata;
    if (!meta || !meta.amountInr) {
      notify("No INR amount was detected in this receipt.", "error");
      return;
    }
    const categoryMap: Record<string, string> = {
      "Cab Receipt": "Local Ride",
      "Hotel Voucher": "Stay",
      "Food Bill": "Food",
      Ticket: "Transport",
      "Boarding Pass": "Transport",
    };
    const res = await fetch("/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        tripId: doc.trip?.id || null,
        category: categoryMap[meta.documentType] || "Other",
        vendorName: meta.vendorName || doc.title,
        description: meta.pnr ? `${meta.summary} (PNR: ${meta.pnr})` : meta.summary,
        expenseDate: meta.date || new Date().toISOString().slice(0, 10),
        amountInr: meta.amountInr,
      }),
    });
    const data = await res.json();
    if (res.ok) {
      setNotice(`Logged ${formatINR(meta.amountInr)} as Expense ${data.expense.recordCode}!`);
      setOcrModalDoc(null);
    } else {
      notify(data.error || "Could not create expense", "error");
    }
  };

  const uploadNewVersion = async (docId: string, newFile: File | null) => {
    if (!newFile) return;
    const fd = new FormData();
    fd.append("file", newFile);
    const res = await fetch(`/api/documents/${docId}/versions`, { method: "POST", body: fd });
    if (res.ok) {
      loadData();
      setHistoryDoc(null);
    } else {
      notify((await res.json()).error || "Version upload failed", "error");
    }
  };

  const handleDelete = async (id: string) => {
    if (!(await confirmAction({ title: "Delete Document", message: "Permanently remove this file from the Document Vault?", confirmLabel: "Delete", danger: true }))) return;
    const res = await fetch(`/api/documents/${id}`, { method: "DELETE" });
    if (res.ok) loadData();
  };

  const formatSize = (bytes: number) =>
    bytes < 1024 * 1024
      ? `${Math.max(1, Math.round(bytes / 1024))} KB`
      : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">{t("documents")} (AI Vision OCR)</h1>
        <p className="text-sm text-slate-500">
          Auto-extracts text from <strong>PDF, Word, Excel, CSV, TXT</strong> and scans <strong>PNG/JPG/WEBP receipt &amp; ticket photos</strong> via Gemini/OpenAI Vision to pull PNR, vendor, date, and amount (₹).
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-sm text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-sm text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {/* Upload Card */}
      <form
        onSubmit={handleUpload}
        className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
      >
        <h2 className="font-semibold text-sm flex items-center gap-2">
          <Upload className="w-4 h-4 text-blue-600" /> Upload Ticket, Receipt Photo, or Document
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            type="file"
            required
            accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.csv,.docx,.xlsx"
            onChange={(e) => {
              const f = e.target.files?.[0] || null;
              setFile(f);
              if (f && !title) setTitle(f.name.replace(/\.[^.]+$/, ""));
            }}
            className="text-xs px-3 py-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
          />

          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Document Title (e.g., Uber Airport Receipt)"
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          />

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          >
            <option value="Ticket / Boarding Pass">Ticket / Boarding Pass</option>
            <option value="Hotel Voucher">Hotel Voucher</option>
            <option value="GST Invoice / Receipt">GST Invoice / Receipt</option>
            <option value="Travel Policy">Travel Policy</option>
            <option value="ID Proof">ID Proof</option>
          </select>

          <select
            value={accessScope}
            onChange={(e) => setAccessScope(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          >
            <option value="private">Private (Only Me)</option>
            <option value="department">Department Shared</option>
            <option value="organization">Organization Wide</option>
          </select>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <select
            value={tripId}
            onChange={(e) => setTripId(e.target.value)}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          >
            <option value="">Link to Trip (Optional)</option>
            {trips.map((t) => (
              <option key={t.id} value={t.id}>
                {t.recordCode} — {t.title}
              </option>
            ))}
          </select>

          <input
            value={notesText}
            onChange={(e) => setNotesText(e.target.value)}
            placeholder="Optional notes or PNR tags"
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={autoOcr}
              onChange={(e) => setAutoOcr(e.target.checked)}
            />
            <span>Auto-run AI Vision OCR on uploaded receipt/ticket photos</span>
          </label>
          <button
            type="submit"
            disabled={uploading}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium disabled:opacity-50"
          >
            {uploading ? "Uploading & Scanning..." : "Upload to Vault"}
          </button>
        </div>
      </form>

      {/* Search */}
      <div className="flex gap-2">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && loadData()}
            placeholder="Search tickets, PNR numbers, or OCR text..."
            className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm"
          />
        </div>
        <button
          onClick={loadData}
          className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium"
        >
          Search
        </button>
      </div>

      {/* Vault Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-4 py-3">Document &amp; Version</th>
              <th className="px-4 py-3">Category &amp; Scope</th>
              <th className="px-4 py-3">Linked Trip</th>
              <th className="px-4 py-3">Uploaded</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {!docs.length ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  No documents uploaded yet.
                </td>
              </tr>
            ) : (
              docs.map((doc) => (
                <tr key={doc.id}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <FileText className="w-4 h-4 text-blue-600 shrink-0" />
                      <div>
                        <p className="font-medium flex flex-wrap items-center gap-1.5">
                          <span>{doc.title}</span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono font-semibold">
                            v{doc.currentVersion}
                          </span>
                          {doc.hasRagText && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 text-[10px] font-semibold">
                              <Sparkles className="w-2.5 h-2.5" />{" "}
                              {doc.ocrStatus === "vision_ocr"
                                ? "Vision OCR"
                                : doc.ocrStatus === "indexed"
                                ? "Auto-Indexed"
                                : "AI Ready"}
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-slate-500">
                          {doc.fileName} • {formatSize(doc.fileSizeBytes)}
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <p className="font-medium">{doc.category}</p>
                    <p className="text-slate-500 capitalize">{doc.accessScope}</p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {doc.trip ? `${doc.trip.recordCode} (${doc.trip.title})` : "-"}
                  </td>
                  <td className="px-4 py-3 text-xs whitespace-nowrap">
                    <p>{formatDateIST(doc.createdAt)}</p>
                    <p className="text-slate-500">{doc.ownerName}</p>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                    {doc.isImage && doc.ocrMetadata && (
                      <button
                        onClick={() => setOcrModalDoc(doc)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-xs font-medium"
                      >
                        <ScanLine className="w-3.5 h-3.5" /> View Scan
                      </button>
                    )}
                    {doc.isImage && !doc.ocrMetadata && (
                      <button
                        onClick={() => triggerOcrScan(doc)}
                        disabled={scanningId === doc.id}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 text-xs font-medium disabled:opacity-50"
                      >
                        <ScanLine className="w-3.5 h-3.5" />{" "}
                        {scanningId === doc.id ? "Scanning..." : "AI Scan"}
                      </button>
                    )}
                    <button
                      onClick={() => setHistoryDoc(doc)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <History className="w-3.5 h-3.5" /> Versions
                    </button>
                    <a
                      href={`/api/documents/${doc.id}/download`}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-xs hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Download className="w-3.5 h-3.5" /> Download
                    </a>
                    <button
                      onClick={() => handleDelete(doc.id)}
                      className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded"
                      aria-label="Delete document"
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

      {/* Vision OCR Result Modal + One-Click Log as Expense */}
      {ocrModalDoc?.ocrMetadata && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="AI Vision OCR Result"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setOcrModalDoc(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm flex items-center gap-2">
                <ScanLine className="w-4 h-4 text-blue-600" /> AI Vision OCR Result — {ocrModalDoc.title}
              </h3>
              <button onClick={() => setOcrModalDoc(null)} className="text-xs text-slate-500">
                Close
              </button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl">
              <div>
                <p className="text-slate-500">Document Type</p>
                <p className="font-semibold">{ocrModalDoc.ocrMetadata.documentType}</p>
              </div>
              <div>
                <p className="text-slate-500">Vendor / Provider</p>
                <p className="font-semibold">{ocrModalDoc.ocrMetadata.vendorName || "-"}</p>
              </div>
              <div>
                <p className="text-slate-500">Detected Amount</p>
                <p className="font-semibold text-blue-600">
                  {ocrModalDoc.ocrMetadata.amountInr !== null
                    ? formatINR(ocrModalDoc.ocrMetadata.amountInr)
                    : "-"}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Date</p>
                <p className="font-semibold">{ocrModalDoc.ocrMetadata.date || "-"}</p>
              </div>
              <div>
                <p className="text-slate-500">PNR / Booking ID</p>
                <p className="font-mono font-semibold">{ocrModalDoc.ocrMetadata.pnr || "-"}</p>
              </div>
              <div>
                <p className="text-slate-500">Route</p>
                <p className="font-semibold">
                  {ocrModalDoc.ocrMetadata.origin || ocrModalDoc.ocrMetadata.destination
                    ? `${ocrModalDoc.ocrMetadata.origin || "?"} → ${ocrModalDoc.ocrMetadata.destination || "?"}`
                    : "-"}
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {ocrModalDoc.ocrMetadata.summary}
            </p>
            <div className="flex flex-wrap gap-2 pt-2">
              {ocrModalDoc.ocrMetadata.amountInr !== null && (
                <button
                  onClick={() => logOcrAsExpense(ocrModalDoc)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-medium"
                >
                  <ReceiptIndianRupee className="w-4 h-4" /> Log{" "}
                  {formatINR(ocrModalDoc.ocrMetadata.amountInr)} as Expense
                </button>
              )}
              <button
                onClick={() => triggerOcrScan(ocrModalDoc)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
              >
                Re-Scan Image
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Version History Modal */}
      {historyDoc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Document Version History"
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          onClick={() => setHistoryDoc(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm">Version History — {historyDoc.title}</h3>
              <button onClick={() => setHistoryDoc(null)} className="text-xs text-slate-500">
                Close
              </button>
            </div>
            <div className="space-y-2 max-h-60 overflow-y-auto text-xs divide-y divide-slate-200 dark:divide-slate-800">
              {historyDoc.versions.map((v) => (
                <div key={v.id} className="pt-2 flex justify-between">
                  <div>
                    <p className="font-semibold">
                      v{v.versionNumber} — {v.fileName}
                    </p>
                    <p className="text-slate-500">
                      {v.uploadedBy} • {formatDateIST(v.createdAt)} • {formatSize(v.fileSizeBytes)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <label className="block text-xs font-semibold">
                Upload New Revision (creates v{historyDoc.currentVersion + 1})
              </label>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp,.txt,.csv,.docx,.xlsx"
                onChange={(e) => uploadNewVersion(historyDoc.id, e.target.files?.[0] || null)}
                className="text-xs"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
