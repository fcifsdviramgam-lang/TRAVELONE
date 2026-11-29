"use client";

import React, { useEffect, useState } from "react";
import * as XLSX from "xlsx";
import { formatINR, formatDateIST } from "@/lib/format";
import { Plus, Download, Upload, FileSpreadsheet, Trash2, CheckCircle2, XCircle } from "lucide-react";
import { useUiFeedback } from "@/components/UiFeedback";
import { useLanguage } from "@/components/LanguageContext";

interface Expense {
  id: string;
  recordCode: string;
  category: string;
  vendorName?: string | null;
  paidByName?: string | null;
  description?: string | null;
  expenseDate: string;
  amountInr: number;
  approvalStatus: string;
  trip?: { recordCode: string; title: string } | null;
}

interface TripOption {
  id: string;
  recordCode: string;
  title: string;
}

interface ParsedCsvRow {
  expenseDate: string;
  category: string;
  vendorName: string;
  amountInr: number;
  description: string;
}

export default function ExpensesPage() {
  const { notify, confirmAction } = useUiFeedback();
  const { t } = useLanguage();
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [trips, setTrips] = useState<TripOption[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [showImport, setShowImport] = useState(false);
  const [importRows, setImportRows] = useState<ParsedCsvRow[]>([]);
  const [importResult, setImportResult] = useState("");

  const [form, setForm] = useState({
    tripId: "",
    category: "Transport",
    vendorName: "",
    paidByName: "",
    description: "",
    expenseDate: new Date().toISOString().slice(0, 10),
    amountInr: "",
  });

  const loadData = async () => {
    const [eRes, tRes] = await Promise.all([fetch("/api/expenses"), fetch("/api/trips")]);
    if (eRes.ok) setExpenses((await eRes.json()).expenses || []);
    if (tRes.ok) setTrips((await tRes.json()).trips || []);
    setSelectedIds([]);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const res = await fetch("/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        tripId: form.tripId || null,
        amountInr: Number(form.amountInr),
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to save expense");
      return;
    }
    setForm({ ...form, vendorName: "", description: "", amountInr: "" });
    loadData();
  };

  const handleApproval = async (id: string, approvalStatus: "approved" | "rejected") => {
    const res = await fetch(`/api/expenses/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approvalStatus }),
    });
    if (!res.ok) {
      notify((await res.json()).error || "Not permitted", "error");
      return;
    }
    loadData();
  };

  const handleDelete = async (id: string) => {
    if (!(await confirmAction({ title: "Delete Expense", message: "Move this expense entry to the Recycle Bin?", confirmLabel: "Delete", danger: true }))) return;
    const res = await fetch(`/api/expenses/${id}`, { method: "DELETE" });
    if (res.ok) loadData();
  };

  const runBulkAction = async (action: "approve" | "reject" | "delete") => {
    if (!selectedIds.length) return;
    if (action === "delete" && !(await confirmAction({ title: "Bulk Delete Expenses", message: `Move ${selectedIds.length} selected expense(s) to the Recycle Bin?`, confirmLabel: "Delete All", danger: true }))) return;
    const res = await fetch("/api/expenses/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: selectedIds, action }),
    });
    if (!res.ok) {
      notify((await res.json()).error || "Bulk action failed", "error");
      return;
    }
    loadData();
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === expenses.length) setSelectedIds([]);
    else setSelectedIds(expenses.map((e) => e.id));
  };

  const exportExcel = () => {
    const rows = expenses.map((e) => ({
      Code: e.recordCode,
      Date: formatDateIST(e.expenseDate),
      Trip: e.trip?.recordCode || "-",
      Category: e.category,
      Vendor: e.vendorName || "-",
      "Paid By": e.paidByName || "-",
      "Amount (INR)": e.amountInr,
      Status: e.approvalStatus,
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(rows);
    XLSX.utils.book_append_sheet(wb, ws, "Expenses");
    XLSX.writeFile(wb, `travel-one-expenses-${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const downloadTemplate = () => {
    const sample = [
      "expenseDate,category,vendorName,amountInr,description",
      `${new Date().toISOString().slice(0, 10)},Transport,IRCTC,1450,Train ticket`,
      `${new Date().toISOString().slice(0, 10)},Local Ride,Uber,320,Station to hotel`,
    ].join("\n");
    const blob = new Blob([sample], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "travel-one-expense-import-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCsvFile = async (file: File | null) => {
    if (!file) return;
    setImportResult("");
    try {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array", raw: false });
      const firstSheet = wb.Sheets[wb.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: "" });
      const parsed: ParsedCsvRow[] = [];
      for (const r of rawRows) {
        const expenseDate = String(r.expenseDate || r.Date || r.date || "").trim();
        const category = String(r.category || r.Category || "").trim();
        const vendorName = String(r.vendorName || r.Vendor || "").trim();
        const amt = Number(r.amountInr ?? r.Amount ?? r["Amount (INR)"] ?? 0);
        const description = String(r.description || r.Description || "").trim();
        if (!expenseDate || !category || !Number.isFinite(amt) || amt <= 0) continue;
        parsed.push({ expenseDate, category, vendorName, amountInr: amt, description });
      }
      setImportRows(parsed);
      if (parsed.length === 0) {
        notify("No valid expense rows found in file. Download the template to check column headers.", "error");
      }
    } catch {
      notify("Could not parse uploaded spreadsheet/CSV file.", "error");
    }
  };

  const submitBulkImport = async () => {
    if (!importRows.length) return;
    const res = await fetch("/api/expenses/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rows: importRows }),
    });
    const data = await res.json();
    if (res.ok) {
      setImportResult(
        `Imported ${data.imported} expenses (${data.skippedDuplicates} duplicates skipped).`
      );
      setImportRows([]);
      loadData();
    } else {
      notify(data.error || "Import failed", "error");
    }
  };

  const total = expenses.reduce((sum, e) => sum + e.amountInr, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t("expenses")}</h1>
          <p className="text-sm text-slate-500">
            Total logged spend: <strong className="text-slate-900 dark:text-white">{formatINR(total)}</strong>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setShowImport(!showImport)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium"
          >
            <Upload className="w-4 h-4" /> Bulk CSV Import
          </button>
          <button
            onClick={exportExcel}
            disabled={!expenses.length}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-medium disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4" /> Export Excel
          </button>
        </div>
      </div>

      {/* Bulk CSV Import Drawer */}
      {showImport && (
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-blue-200 dark:border-blue-900 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold text-sm">Bulk Import Expenses (CSV with Duplicate Check)</h2>
            <button
              onClick={downloadTemplate}
              className="inline-flex items-center gap-1 text-xs text-blue-600 hover:underline font-medium"
            >
              <Download className="w-3.5 h-3.5" /> Download CSV Template
            </button>
          </div>
          <input
            type="file"
            accept=".csv,.xlsx"
            onChange={(e) => handleCsvFile(e.target.files?.[0] || null)}
            className="text-xs"
          />
          {importRows.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                Preview: {importRows.length} valid rows ready to import.
              </p>
              <button
                onClick={submitBulkImport}
                className="px-4 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium"
              >
                Import {importRows.length} Rows Now
              </button>
            </div>
          )}
          {importResult && <p className="text-xs text-emerald-600 font-medium">{importResult}</p>}
        </div>
      )}

      {/* Add Expense Form */}
      <form
        onSubmit={handleAdd}
        className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4"
      >
        <h2 className="font-semibold flex items-center gap-2">
          <Plus className="w-4 h-4 text-blue-600" /> Log New Expense
        </h2>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <select
            value={form.tripId}
            onChange={(e) => setForm({ ...form, tripId: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          >
            <option value="">No linked trip</option>
            {trips.map((t) => (
              <option key={t.id} value={t.id}>
                {t.recordCode} — {t.title}
              </option>
            ))}
          </select>

          <select
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          >
            <option value="Transport">Transport (Train/Flight/Bus)</option>
            <option value="Local Ride">Local Ride (Uber/Ola/Rapido)</option>
            <option value="Stay">Hotel &amp; Stay</option>
            <option value="Food">Food &amp; Dining</option>
            <option value="Other">Other</option>
          </select>

          <input
            type="date"
            required
            value={form.expenseDate}
            onChange={(e) => setForm({ ...form, expenseDate: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          />

          <input
            type="number"
            required
            min={1}
            step="0.01"
            value={form.amountInr}
            onChange={(e) => setForm({ ...form, amountInr: e.target.value })}
            placeholder="Amount (₹)"
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          />

          <input
            type="text"
            value={form.vendorName}
            onChange={(e) => setForm({ ...form, vendorName: e.target.value })}
            placeholder="Vendor (IRCTC / Uber)"
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          />

          <input
            type="text"
            value={form.paidByName}
            onChange={(e) => setForm({ ...form, paidByName: e.target.value })}
            placeholder="Paid By (for group split)"
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
          />
        </div>
        <button
          type="submit"
          className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
        >
          Add Expense
        </button>
      </form>

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold">{selectedIds.length} expense(s) selected</span>
          <div className="flex gap-2">
            <button
              onClick={() => runBulkAction("approve")}
              className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-medium"
            >
              Bulk Approve
            </button>
            <button
              onClick={() => runBulkAction("reject")}
              className="px-3 py-1.5 rounded-lg bg-amber-600 text-white font-medium"
            >
              Bulk Reject
            </button>
            <button
              onClick={() => runBulkAction("delete")}
              className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-medium"
            >
              Bulk Delete
            </button>
          </div>
        </div>
      )}

      {/* Expenses Table */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto">
        <table className="w-full text-sm text-left">
          <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-xs uppercase text-slate-500">
            <tr>
              <th className="px-3 py-3">
                <input
                  type="checkbox"
                  checked={expenses.length > 0 && selectedIds.length === expenses.length}
                  onChange={toggleSelectAll}
                  aria-label="Select all expenses"
                />
              </th>
              <th className="px-4 py-3">Code &amp; Date</th>
              <th className="px-4 py-3">Category &amp; Vendor</th>
              <th className="px-4 py-3">Trip / Paid By</th>
              <th className="px-4 py-3">Amount</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {!expenses.length ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                  No expenses logged yet.
                </td>
              </tr>
            ) : (
              expenses.map((exp) => (
                <tr key={exp.id}>
                  <td className="px-3 py-3">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(exp.id)}
                      onChange={() => toggleSelect(exp.id)}
                      aria-label={`Select ${exp.recordCode}`}
                    />
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <p className="font-medium">{exp.recordCode}</p>
                    <p className="text-xs text-slate-500">{formatDateIST(exp.expenseDate)}</p>
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium">{exp.category}</p>
                    <p className="text-xs text-slate-500">{exp.vendorName || "-"}</p>
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <p>{exp.trip ? `${exp.trip.recordCode} (${exp.trip.title})` : "-"}</p>
                    {exp.paidByName && <p className="text-slate-500">Paid by: {exp.paidByName}</p>}
                  </td>
                  <td className="px-4 py-3 font-semibold whitespace-nowrap">
                    {formatINR(exp.amountInr)}
                  </td>
                  <td className="px-4 py-3">
                    <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-slate-100 dark:bg-slate-800 capitalize">
                      {exp.approvalStatus}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap space-x-1">
                    {exp.approvalStatus === "pending" && (
                      <>
                        <button
                          onClick={() => handleApproval(exp.id, "approved")}
                          title="Approve"
                          className="p-1.5 text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 rounded"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </button>
                        <button
                          onClick={() => handleApproval(exp.id, "rejected")}
                          title="Reject"
                          className="p-1.5 text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/40 rounded"
                        >
                          <XCircle className="w-4 h-4" />
                        </button>
                      </>
                    )}
                    <button
                      onClick={() => handleDelete(exp.id)}
                      title="Delete"
                      className="p-1.5 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded"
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
    </div>
  );
}
