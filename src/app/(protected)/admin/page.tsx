"use client";
import { AdminProviderMatrix } from "@/components/AdminProviderMatrix";
import { AdminRideApiCheck } from "@/components/AdminRideApiCheck";
import { AdminStorageCheck } from "@/components/AdminStorageCheck";
import { useUiFeedback } from "@/components/UiFeedback";

import React, { useEffect, useState } from "react";
import {
  ShieldCheck,
  Save,
  Cpu,
  RotateCcw,
  Download,
  HardDrive,
  Megaphone,
  BellRing,
  Trash2,
  Building2,
  Tag,
  TrendingUp,
} from "lucide-react";
import { formatDateIST, formatINR } from "@/lib/format";
import type { AppSettingsBundle } from "@/lib/settings";

interface AdminUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  department: string;
  isActive: boolean;
}

interface PartnerRow {
  id: string;
  businessName: string;
  operatorType: string;
  city: string;
  approvalStatus: string;
  commissionPct: number;
  user: { fullName: string; email: string };
  _count: { vehicles: number; routes: number };
}

interface PromoRow {
  id: string;
  code: string;
  description: string;
  discountType: string;
  discountValue: number;
  maxDiscountInr: number;
  usedCount: number;
  usageLimit: number;
}

interface AnalyticsPayload {
  kpis: {
    totalBookings: number;
    completedBookings: number;
    cancelledBookings: number;
    grossRevenueInr: number;
    platformCommissionInr: number;
    avgJourneyValueInr: number;
    missedConnectionIncidents: number;
    providerFailureRatePct: number;
    approvedPartners: number;
    pendingPartners: number;
  };
  popularModes: { mode: string; count: number }[];
}

interface AiUsagePayload {
  summary: {
    totalRequests: number;
    totalTokens: number;
    totalCostUsd: number;
    totalCostInr: number;
  };
  byUser: {
    fullName: string;
    email: string;
    requests: number;
    tokens: number;
    costInr: number;
  }[];
}

interface RecycleBinPayload {
  trips: {
    id: string;
    recordCode: string;
    title: string;
    origin: string;
    destination: string;
    deletedAt: string;
  }[];
  expenses: {
    id: string;
    recordCode: string;
    category: string;
    vendorName: string | null;
    amountInr: number;
    deletedAt: string;
  }[];
}

interface AuditEntry {
  id: string;
  action: string;
  summary: string;
  createdAt: string;
  actor?: { fullName: string } | null;
}

type AdminTab =
  | "analytics"
  | "partners"
  | "promos"
  | "users"
  | "settings"
  | "ai-usage"
  | "recycle"
  | "ops"
  | "recovery"
  | "audit";

export default function AdminPage() {
  const { notify } = useUiFeedback();
  const [tab, setTab] = useState<AdminTab>("analytics");
  const [analytics, setAnalytics] = useState<AnalyticsPayload | null>(null);
  const [partners, setPartners] = useState<PartnerRow[]>([]);
  const [promos, setPromos] = useState<PromoRow[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [settings, setSettings] = useState<AppSettingsBundle | null>(null);
  const [aiUsage, setAiUsage] = useState<AiUsagePayload | null>(null);
  const [recycleBin, setRecycleBin] = useState<RecycleBinPayload>({ trips: [], expenses: [] });
  const [announcements, setAnnouncements] = useState<
    { id: string; title: string; message: string; severity: string }[]
  >([]);
  const [recoveryData, setRecoveryData] = useState<{
    exceptionBookings: {
      id: string;
      bookingCode: string;
      lifecycleState: string;
      totalPayableInr: number;
      disruptionAlert: string | null;
      user: { fullName: string; email: string };
    }[];
    reconciliation: {
      ordersCount: number;
      verifiedOrdersCount: number;
      failedOrdersCount: number;
      totalRefundedInr: number;
    };
    fraudAlerts: { email: string; failedAttempts: number; alert: string }[];
    providerHealth?: {
      provider: string;
      state: string;
      totalCalls: number;
      avgLatencyMs: number;
      failureRatePct: number;
    }[];
  } | null>(null);
  const [storageMode, setStorageMode] = useState("checking...");
  const [savedMsg, setSavedMsg] = useState("");
  const [cronResult, setCronResult] = useState("");
  const [error, setError] = useState("");

  const [promoForm, setPromoForm] = useState({
    code: "",
    description: "",
    discountType: "percent",
    discountValue: "10",
    maxDiscountInr: "500",
    minOrderInr: "500",
  });
  const [annForm, setAnnForm] = useState({
    title: "",
    message: "",
    severity: "info" as "info" | "warning" | "urgent",
  });

  const loadAdmin = async () => {
    const [uRes, sRes, anRes, pRes, prRes, aiRes, rbRes, bRes, hRes, recRes] = await Promise.all([
      fetch("/api/admin/users"),
      fetch("/api/admin/settings"),
      fetch("/api/admin/analytics"),
      fetch("/api/admin/partners"),
      fetch("/api/admin/promos"),
      fetch("/api/admin/ai-usage"),
      fetch("/api/admin/recycle-bin"),
      fetch("/api/announcements?all=true"),
      fetch("/api/health"),
      fetch("/api/admin/recovery"),
    ]);
    if (!uRes.ok) {
      setError((await uRes.json()).error || "Access denied");
      return;
    }
    const uData = await uRes.json();
    setUsers(uData.users || []);
    setLogs(uData.logs || []);
    if (sRes.ok) setSettings((await sRes.json()).settings);
    if (anRes.ok) setAnalytics(await anRes.json());
    if (pRes.ok) setPartners((await pRes.json()).partners || []);
    if (prRes.ok) setPromos((await prRes.json()).promos || []);
    if (aiRes.ok) setAiUsage(await aiRes.json());
    if (rbRes.ok) setRecycleBin(await rbRes.json());
    if (bRes.ok) setAnnouncements((await bRes.json()).announcements || []);
    if (hRes.ok) setStorageMode((await hRes.json()).storage || "local-disk");
    if (recRes.ok) setRecoveryData(await recRes.json());
  };

  useEffect(() => {
    loadAdmin();
  }, []);

  const reviewPartner = async (partnerId: string, approvalStatus: string) => {
    await fetch("/api/admin/partners", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ partnerId, approvalStatus }),
    });
    loadAdmin();
  };

  const createPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/admin/promos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...promoForm,
        discountValue: Number(promoForm.discountValue),
        maxDiscountInr: Number(promoForm.maxDiscountInr),
        minOrderInr: Number(promoForm.minOrderInr),
      }),
    });
    if (res.ok) {
      setPromoForm({ ...promoForm, code: "", description: "" });
      loadAdmin();
    }
  };

  const deletePromo = async (id: string) => {
    await fetch(`/api/admin/promos?id=${id}`, { method: "DELETE" });
    loadAdmin();
  };

  const updateUser = async (userId: string, patch: { role?: string; isActive?: boolean }) => {
    await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ userId, ...patch }),
    });
    loadAdmin();
  };

  const restoreRecord = async (entityType: "trip" | "expense", id: string) => {
    const res = await fetch("/api/admin/recycle-bin", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entityType, id }),
    });
    if (res.ok) loadAdmin();
  };

  const publishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    await fetch("/api/announcements", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(annForm),
    });
    setAnnForm({ title: "", message: "", severity: "info" });
    loadAdmin();
  };

  const deleteAnnouncement = async (id: string) => {
    await fetch(`/api/announcements?id=${id}`, { method: "DELETE" });
    loadAdmin();
  };

  const triggerRemindersNow = async () => {
    const res = await fetch("/api/cron/reminders", { method: "POST" });
    const d = await res.json();
    setCronResult(
      res.ok
        ? `Sent ${d.departureRemindersSent} departure alert(s) & ${d.managerAlertsSent} approval alert(s).`
        : d.error || "Failed"
    );
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    const res = await fetch("/api/admin/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    });
    if (res.ok) setSavedMsg("Settings saved to PostgreSQL.");
  };

  if (error) return <div className="p-6 rounded-xl bg-red-50 text-red-700 text-sm">{error}</div>;

  const deletedCount = recycleBin.trips.length + recycleBin.expenses.length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-blue-600" /> TravelOne Admin Command Center
          </h1>
          <p className="text-sm text-slate-500">
            Analytics, partners, promos, RBAC, AI metering, recycle bin, broadcasts &amp; backups
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium">
            <HardDrive className="w-3.5 h-3.5 text-blue-600" />{" "}
            {storageMode === "s3-cloud" ? "Cloud storage configured" : "Local Disk"}
          </span>
          <AdminStorageCheck />
          <a
            href="/api/admin/backup"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-medium"
          >
            <Download className="w-3.5 h-3.5" /> JSON Backup
          </a>
        </div>
      </div>

      {/* Complete 9-Tab Navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2 text-xs">
        {[
          { id: "analytics", label: "Business Analytics" },
          { id: "partners", label: `Partners (${partners.length})` },
          { id: "promos", label: `Promos (${promos.length})` },
          { id: "users", label: `Users (${users.length})` },
          { id: "settings", label: "AI & Modules" },
          { id: "ai-usage", label: "AI Cost" },
          { id: "recycle", label: `Recycle Bin (${deletedCount})` },
          { id: "recovery", label: "Recovery & Recon" },
          { id: "ops", label: "Broadcasts & Cron" },
          { id: "audit", label: `Audit (${logs.length})` },
        ].map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id as AdminTab)}
            className={`px-3.5 py-2 rounded-full font-semibold transition-all ${
              tab === item.id
                ? "bg-[#0066FF] text-white shadow-cos-glow"
                : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "analytics" && analytics && (
        <div className="space-y-5">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 cos-card">
              <p className="text-xs text-slate-500">Total Bookings</p>
              <p className="text-2xl font-bold mt-1">{analytics.kpis.totalBookings}</p>
              <p className="text-[11px] text-slate-500">
                {analytics.kpis.completedBookings} completed • {analytics.kpis.cancelledBookings} cancelled
              </p>
            </div>
            <div className="p-4 cos-card">
              <p className="text-xs text-slate-500">Captured Revenue</p>
              <p className="text-2xl font-bold mt-1">{formatINR(analytics.kpis.grossRevenueInr)}</p>
              <p className="text-[11px] text-emerald-600">
                Commission: {formatINR(analytics.kpis.platformCommissionInr)}
              </p>
            </div>
            <div className="p-4 cos-card">
              <p className="text-xs text-slate-500">Avg Journey Value</p>
              <p className="text-2xl font-bold mt-1">{formatINR(analytics.kpis.avgJourneyValueInr)}</p>
              <p className="text-[11px] text-slate-500">
                Failure Rate: {analytics.kpis.providerFailureRatePct}%
              </p>
            </div>
            <div className="p-4 cos-card">
              <p className="text-xs text-slate-500">Missed Connections / Partners</p>
              <p className="text-2xl font-bold mt-1">{analytics.kpis.missedConnectionIncidents}</p>
              <p className="text-[11px] text-slate-500">
                {analytics.kpis.approvedPartners} approved / {analytics.kpis.pendingPartners} pending partners
              </p>
            </div>
          </div>

          <div className="p-5 cos-card">
            <h2 className="font-semibold text-sm flex items-center gap-2 mb-3">
              <TrendingUp className="w-4 h-4 text-blue-600" /> Most Booked Transport Modes
            </h2>
            {!analytics.popularModes.length ? (
              <p className="text-xs text-slate-500">No booked segments recorded yet.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {analytics.popularModes.map((m) => (
                  <span key={m.mode} className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold">
                    {m.mode}: {m.count}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "partners" && (
        <div className="cos-card overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Partner Business</th>
                <th className="px-4 py-3">Type &amp; City</th>
                <th className="px-4 py-3">Fleet / Routes</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {!partners.length ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                    No partner applications yet. Operators can register at /partner.
                  </td>
                </tr>
              ) : (
                partners.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold flex items-center gap-1">
                        <Building2 className="w-3.5 h-3.5 text-blue-600" /> {p.businessName}
                      </p>
                      <p className="text-slate-500">{p.user.email}</p>
                    </td>
                    <td className="px-4 py-3">{p.operatorType} • {p.city}</td>
                    <td className="px-4 py-3">{p._count.vehicles} vehicles / {p._count.routes} routes</td>
                    <td className="px-4 py-3 uppercase font-bold">{p.approvalStatus}</td>
                    <td className="px-4 py-3 text-right space-x-2">
                      <button
                        onClick={() => reviewPartner(p.id, "approved")}
                        className="px-2.5 py-1 rounded bg-emerald-700 text-white font-medium"
                      >
                        Approve
                      </button>
                      <button
                        onClick={() => reviewPartner(p.id, "suspended")}
                        className="px-2.5 py-1 rounded bg-red-600 text-white font-medium"
                      >
                        Suspend
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === "promos" && (
        <div className="space-y-4">
          <form
            onSubmit={createPromo}
            className="p-4 cos-card grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs"
          >
            <input
              required
              value={promoForm.code}
              onChange={(e) => setPromoForm({ ...promoForm, code: e.target.value.toUpperCase() })}
              placeholder="CODE (e.g. SAVE15)"
              className="px-2.5 py-2 cos-input uppercase"
            />
            <input
              required
              value={promoForm.description}
              onChange={(e) => setPromoForm({ ...promoForm, description: e.target.value })}
              placeholder="Description"
              className="sm:col-span-2 px-2.5 py-2 cos-input"
            />
            <select
              value={promoForm.discountType}
              onChange={(e) => setPromoForm({ ...promoForm, discountType: e.target.value })}
              className="px-2 py-2 cos-input"
            >
              <option value="percent">% Off</option>
              <option value="flat">Flat ₹ Off</option>
            </select>
            <input
              type="number"
              required
              value={promoForm.discountValue}
              onChange={(e) => setPromoForm({ ...promoForm, discountValue: e.target.value })}
              placeholder="Value"
              className="px-2.5 py-2 cos-input"
            />
            <button type="submit" className="px-3 py-2 cos-btn-primary font-semibold">
              Add Promo
            </button>
          </form>

          <div className="cos-card divide-y divide-slate-200 dark:divide-slate-800 text-xs">
            {promos.map((pr) => (
              <div key={pr.id} className="p-3.5 flex justify-between items-center">
                <div>
                  <p className="font-bold flex items-center gap-1.5">
                    <Tag className="w-3.5 h-3.5 text-blue-600" /> {pr.code} —{" "}
                    {pr.discountType === "percent"
                      ? `${pr.discountValue}% (max ₹${pr.maxDiscountInr})`
                      : `₹${pr.discountValue} flat`}
                  </p>
                  <p className="text-slate-500">
                    {pr.description} • Used {pr.usedCount}/{pr.usageLimit}
                  </p>
                </div>
                <button onClick={() => deletePromo(pr.id)} className="text-red-500">
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "users" && (
        <div className="cos-card overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 text-xs uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">User</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3">
                    <p className="font-medium">{u.fullName}</p>
                    <p className="text-xs text-slate-500">{u.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    <select
                      value={u.role}
                      onChange={(e) => updateUser(u.id, { role: e.target.value })}
                      className="text-xs px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
                    >
                      <option value="super_admin">Super Admin</option>
                      <option value="administrator">Administrator</option>
                      <option value="manager">Manager</option>
                      <option value="partner">Partner</option>
                      <option value="employee">Employee</option>
                      <option value="viewer">Viewer</option>
                    </select>
                  </td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() => updateUser(u.id, { isActive: !u.isActive })}
                      className="px-2.5 py-1 rounded text-xs font-medium bg-slate-100 dark:bg-slate-800"
                    >
                      {u.isActive ? "Active" : "Disabled"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === "settings" && settings && (
        <form onSubmit={saveSettings} className="space-y-5">
          <div className="p-5 cos-card space-y-4">
            <h2 className="font-semibold text-sm flex items-center gap-2">
              <Cpu className="w-4 h-4 text-blue-600" /> Branding, AI Provider &amp; Quotas
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <input
                value={settings.organization.appName}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    organization: { ...settings.organization, appName: e.target.value },
                  })
                }
                placeholder="App Name"
                className="px-3 py-2 cos-input"
              />
              <select
                value={settings.ai_config.provider}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    ai_config: {
                      ...settings.ai_config,
                      provider: e.target.value as "gemini" | "openai",
                    },
                  })
                }
                className="px-3 py-2 cos-input"
              >
                <option value="gemini">Google Gemini</option>
                <option value="openai">OpenAI</option>
              </select>
              <input
                value={settings.ai_config.model}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    ai_config: { ...settings.ai_config, model: e.target.value },
                  })
                }
                placeholder="Model"
                className="px-3 py-2 cos-input"
              />
              <input
                type="number"
                value={settings.ai_config.monthlyTokenLimitPerUser}
                onChange={(e) =>
                  setSettings({
                    ...settings,
                    ai_config: {
                      ...settings.ai_config,
                      monthlyTokenLimitPerUser: Number(e.target.value),
                    },
                  })
                }
                placeholder="Monthly Tokens / User"
                className="px-3 py-2 cos-input"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-2">
              {(Object.keys(settings.enabled_modules) as (keyof AppSettingsBundle["enabled_modules"])[]).map(
                (mod) => (
                  <label
                    key={mod}
                    className="flex items-center gap-2 p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 text-xs capitalize cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={settings.enabled_modules[mod]}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          enabled_modules: {
                            ...settings.enabled_modules,
                            [mod]: e.target.checked,
                          },
                        })
                      }
                    />
                    <span>{mod}</span>
                  </label>
                )
              )}
            </div>
          </div>

          {savedMsg && <p className="text-xs text-emerald-600">{savedMsg}</p>}
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 cos-btn-primary text-xs font-medium"
          >
            <Save className="w-4 h-4" /> Save Settings
          </button>
        </form>
      )}

      {tab === "ai-usage" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 cos-card">
              <p className="text-xs text-slate-500">Total AI Requests</p>
              <p className="text-2xl font-bold mt-1">{aiUsage?.summary.totalRequests ?? 0}</p>
            </div>
            <div className="p-4 cos-card">
              <p className="text-xs text-slate-500">Total Tokens</p>
              <p className="text-2xl font-bold mt-1">
                {(aiUsage?.summary.totalTokens ?? 0).toLocaleString()}
              </p>
            </div>
            <div className="p-4 cos-card">
              <p className="text-xs text-slate-500">Estimated Cost</p>
              <p className="text-2xl font-bold mt-1">{formatINR(aiUsage?.summary.totalCostInr ?? 0)}</p>
              <p className="text-[11px] text-slate-500">
                (${(aiUsage?.summary.totalCostUsd ?? 0).toFixed(4)} USD)
              </p>
            </div>
          </div>

          <div className="cos-card overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 dark:bg-slate-800/60 uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Requests</th>
                  <th className="px-4 py-3">Tokens</th>
                  <th className="px-4 py-3 text-right">Est. Cost (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {!aiUsage?.byUser.length ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                      No AI usage recorded yet.
                    </td>
                  </tr>
                ) : (
                  aiUsage.byUser.map((u) => (
                    <tr key={u.email}>
                      <td className="px-4 py-2.5">
                        <p className="font-medium">{u.fullName}</p>
                        <p className="text-slate-500">{u.email}</p>
                      </td>
                      <td className="px-4 py-2.5">{u.requests}</td>
                      <td className="px-4 py-2.5 font-mono">{u.tokens.toLocaleString()}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{formatINR(u.costInr)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "recycle" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 text-xs">
          <div className="cos-card p-4 space-y-3">
            <h2 className="font-semibold text-sm">Deleted Trips ({recycleBin.trips.length})</h2>
            {!recycleBin.trips.length ? (
              <p className="text-slate-500 py-4 text-center">No deleted trips.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {recycleBin.trips.map((t) => (
                  <div key={t.id} className="py-2.5 flex justify-between items-center gap-2">
                    <div>
                      <p className="font-semibold">{t.recordCode} — {t.title}</p>
                      <p className="text-slate-500">{t.origin} → {t.destination}</p>
                    </div>
                    <button
                      onClick={() => restoreRecord("trip", t.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white font-medium"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Restore
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="cos-card p-4 space-y-3">
            <h2 className="font-semibold text-sm">Deleted Expenses ({recycleBin.expenses.length})</h2>
            {!recycleBin.expenses.length ? (
              <p className="text-slate-500 py-4 text-center">No deleted expenses.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {recycleBin.expenses.map((e) => (
                  <div key={e.id} className="py-2.5 flex justify-between items-center gap-2">
                    <div>
                      <p className="font-semibold">
                        {e.recordCode} — {e.category} ({formatINR(e.amountInr)})
                      </p>
                      <p className="text-slate-500">{e.vendorName || "-"}</p>
                    </div>
                    <button
                      onClick={() => restoreRecord("expense", e.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-600 text-white font-medium"
                    >
                      <RotateCcw className="w-3.5 h-3.5" /> Restore
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "recovery" && (
        <div className="space-y-5 text-xs">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="cos-card p-4">
              <p className="text-slate-500">Payment Orders</p>
              <p className="text-2xl font-extrabold mt-1">
                {recoveryData?.reconciliation.ordersCount ?? 0}
              </p>
            </div>
            <div className="cos-card p-4">
              <p className="text-slate-500">Verified Captures</p>
              <p className="text-2xl font-extrabold text-emerald-600 mt-1">
                {recoveryData?.reconciliation.verifiedOrdersCount ?? 0}
              </p>
            </div>
            <div className="cos-card p-4">
              <p className="text-slate-500">Failed Attempts</p>
              <p className="text-2xl font-extrabold text-rose-600 mt-1">
                {recoveryData?.reconciliation.failedOrdersCount ?? 0}
              </p>
            </div>
            <div className="cos-card p-4">
              <p className="text-slate-500">Total Refunded</p>
              <p className="text-2xl font-extrabold mt-1">
                {formatINR(recoveryData?.reconciliation.totalRefundedInr ?? 0)}
              </p>
            </div>
          </div>

          {recoveryData?.fraudAlerts && recoveryData.fraudAlerts.length > 0 && (
            <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 space-y-1">
              <p className="font-bold text-rose-800 dark:text-rose-200">Fraud &amp; Anomaly Alerts</p>
              {recoveryData.fraudAlerts.map((f) => (
                <p key={f.email}>
                  <strong>{f.email}:</strong> {f.alert}
                </p>
              ))}
            </div>
          )}

          {recoveryData?.providerHealth && (
            <div className="cos-card p-4 space-y-3">
              <h2 className="font-bold text-sm">Transportation Provider Circuit Breakers &amp; API Health</h2>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {recoveryData.providerHealth.map((ph) => (
                  <div key={ph.provider} className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 space-y-1">
                    <div className="flex justify-between items-center">
                      <span className="font-bold truncate">{ph.provider}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          ph.state === "CLOSED"
                            ? "bg-emerald-100 text-emerald-700"
                            : ph.state === "HALF_OPEN"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-rose-100 text-rose-700"
                        }`}
                      >
                        {ph.state}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Calls: {ph.totalCalls} • Avg {ph.avgLatencyMs}ms • Fail: {ph.failureRatePct}%
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="cos-card p-4 space-y-3">
            <h2 className="font-bold text-sm">
              Partial, Failed &amp; Disrupted Bookings ({recoveryData?.exceptionBookings.length ?? 0})
            </h2>
            {!recoveryData?.exceptionBookings.length ? (
              <p className="text-slate-500 py-4 text-center">No bookings currently require recovery.</p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {recoveryData.exceptionBookings.map((b) => (
                  <div key={b.id} className="py-3 flex flex-wrap justify-between items-center gap-2">
                    <div>
                      <p className="font-bold">
                        {b.bookingCode} [{b.lifecycleState}] — {formatINR(b.totalPayableInr)}
                      </p>
                      <p className="text-slate-500">
                        {b.user.fullName} ({b.user.email})
                      </p>
                      {b.disruptionAlert && <p className="text-amber-700 mt-0.5">{b.disruptionAlert}</p>}
                    </div>
                    {b.disruptionAlert && <button
                      type="button"
                      onClick={async () => {
                        const response = await fetch("/api/admin/recovery", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ bookingId: b.id, action: "mark_resolved" }),
                        });
                        if (!response.ok) {
                          const result = await response.json().catch(() => null);
                          notify(result?.error || "Could not clear the disruption alert.", "error");
                          return;
                        }
                        loadAdmin();
                      }}
                      className="cos-btn-primary px-3 py-1.5 text-xs"
                    >
                      Clear disruption alert
                    </button>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === "ops" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="p-5 cos-card space-y-3">
            <h2 className="font-semibold text-sm flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-blue-600" /> Live Announcements ({announcements.length})
            </h2>
            <form onSubmit={publishAnnouncement} className="space-y-2 text-xs">
              <input
                required
                value={annForm.title}
                onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })}
                placeholder="Title"
                className="w-full px-3 py-2 cos-input"
              />
              <input
                required
                value={annForm.message}
                onChange={(e) => setAnnForm({ ...annForm, message: e.target.value })}
                placeholder="Message"
                className="w-full px-3 py-2 cos-input"
              />
              <button type="submit" className="px-4 py-2 cos-btn-primary font-medium">
                Publish Banner
              </button>
            </form>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {announcements.map((a) => (
                <div key={a.id} className="py-2 flex justify-between items-center">
                  <span><strong>{a.title}:</strong> {a.message}</span>
                  <button onClick={() => deleteAnnouncement(a.id)} className="text-red-500">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="p-5 cos-card space-y-3">
            <h2 className="font-semibold text-sm flex items-center gap-2">
              <BellRing className="w-4 h-4 text-blue-600" /> Reminder Engine
            </h2>
            <button
              onClick={triggerRemindersNow}
              className="px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium"
            >
              Run Departure &amp; Approval Reminders Now
            </button>
            {cronResult && <p className="text-xs text-emerald-600">{cronResult}</p>}
          </div>
        </div>
      )}

      {tab === "audit" && (
        <div className="cos-card overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-800/60 uppercase text-slate-500">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Summary</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-4 py-2.5 whitespace-nowrap">{formatDateIST(l.createdAt)}</td>
                  <td className="px-4 py-2.5">{l.actor?.fullName || "System"}</td>
                  <td className="px-4 py-2.5 font-semibold">{l.action}</td>
                  <td className="px-4 py-2.5">{l.summary}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <a href="/admin/flight-pilot" className="block cos-card p-4 text-sm font-semibold text-blue-700 dark:text-blue-300 underline">
        Duffel test booking and cancellation
      </a>
      <AdminRideApiCheck />
      <AdminProviderMatrix />
    </div>
  );
}
