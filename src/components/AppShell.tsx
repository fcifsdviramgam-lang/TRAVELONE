"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Compass,
  LayoutDashboard,
  MapPin,
  ReceiptIndianRupee,
  CheckCircle2,
  FileText,
  BarChart3,
  Bot,
  LifeBuoy,
  ShieldCheck,
  UserCheck,
  LogOut,
  Moon,
  Sun,
  Menu,
  X,
  Search,
  Bell,
  Megaphone,
  Route,
  Radio,
  Building2,
  Sparkles,
  Ticket,
  RotateCcw,
} from "lucide-react";
import CosPaletteSwitcher from "@/components/CosPaletteSwitcher";
import { type Lang } from "@/lib/i18n";
import { formatDateIST } from "@/lib/format";
import { LanguageProvider, useLanguage } from "@/components/LanguageContext";
import GlobalSearchModal from "@/components/GlobalSearchModal";
import FloatingAiDrawer from "@/components/FloatingAiDrawer";
import FluidCloudPill from "@/components/FluidCloudPill";
import type { AppSettingsBundle } from "@/lib/settings";

export interface ClientUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  department: string;
}

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  linkUrl?: string | null;
  isRead: boolean;
  createdAt: string;
}

interface AnnouncementItem {
  id: string;
  title: string;
  message: string;
  severity: "info" | "warning" | "urgent";
}

function ShellInner({
  user,
  settings,
  children,
}: {
  user: ClientUser;
  settings: AppSettingsBundle;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const { lang, setLang, t } = useLanguage();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [dark, setDark] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [offline, setOffline] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);

  useEffect(() => {
    const isDark = localStorage.getItem("t1_theme") === "dark";
    setDark(isDark);
    document.documentElement.classList.toggle("dark", isDark);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const updateOnline = () => setOffline(!navigator.onLine);
    updateOnline();
    window.addEventListener("online", updateOnline);
    window.addEventListener("offline", updateOnline);

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("online", updateOnline);
      window.removeEventListener("offline", updateOnline);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const loadHeaderFeeds = async () => {
    try {
      const [nRes, aRes] = await Promise.all([
        fetch("/api/notifications"),
        fetch("/api/announcements"),
      ]);
      if (nRes.ok) {
        const data = await nRes.json();
        setNotifications(data.notifications || []);
        setUnreadCount(data.unreadCount || 0);
      }
      if (aRes.ok) {
        const aData = await aRes.json();
        setAnnouncements(aData.announcements || []);
      }
    } catch {
      // Ignore transient offline error
    }
  };

  useEffect(() => {
    loadHeaderFeeds();
  }, [pathname]);

  const markAllRead = async () => {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({}),
    });
    loadHeaderFeeds();
  };

  const toggleTheme = () => {
    const next = !dark;
    setDark(next);
    localStorage.setItem("t1_theme", next ? "dark" : "light");
    document.documentElement.classList.toggle("dark", next);
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  const isAdmin = user.role === "super_admin" || user.role === "administrator";
  const isApprover = isAdmin || user.role === "manager";
  const mods = settings.enabled_modules;

  const navItems = [
    { href: "/dashboard", label: t("dashboard"), icon: LayoutDashboard, enabled: true },
    { href: "/autonomous", label: "Autonomous AI Book", icon: Sparkles, enabled: true },
    { href: "/plan", label: t("planner"), icon: Route, enabled: true },
    { href: "/live", label: t("liveJourneys"), icon: Radio, enabled: true },
    { href: "/wallet", label: "Ticket Wallet", icon: Ticket, enabled: true },
    { href: "/refunds", label: "Refunds", icon: RotateCcw, enabled: true },
    { href: "/alerts", label: "Price Alerts", icon: Bell, enabled: true },
    { href: "/trips", label: t("trips"), icon: MapPin, enabled: mods.trips },
    { href: "/expenses", label: t("expenses"), icon: ReceiptIndianRupee, enabled: mods.expenses },
    { href: "/approvals", label: t("approvals"), icon: CheckCircle2, enabled: isApprover },
    { href: "/documents", label: t("documents"), icon: FileText, enabled: mods.documents },
    { href: "/reports", label: t("reports"), icon: BarChart3, enabled: mods.reports },
    { href: "/ai", label: t("aiAssistant"), icon: Bot, enabled: mods.ai && user.role !== "viewer" },
    { href: "/partner", label: t("partnerPortal"), icon: Building2, enabled: true },
    { href: "/support", label: t("support"), icon: LifeBuoy, enabled: true },
    { href: "/profile", label: t("profile"), icon: UserCheck, enabled: true },
    { href: "/admin", label: t("admin"), icon: ShieldCheck, enabled: isAdmin },
  ].filter((item) => item.enabled);

  const visibleAnnouncements = announcements.filter((a) => !dismissedIds.includes(a.id));

  return (
    <div className="min-h-screen flex">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-950/35 backdrop-blur-sm lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Floating ColorOS 17 Frosted Glass Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-[264px] shrink-0 p-3 transition-transform duration-300 ease-spring ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <div className="h-full cos-glass rounded-[26px] flex flex-col overflow-hidden">
          <div className="h-16 px-4 flex items-center justify-between border-b border-slate-200/60 dark:border-white/10">
            <Link
              href="/dashboard"
              className="flex items-center gap-2.5 font-bold text-base text-slate-900 dark:text-white"
            >
              <span
                className="w-9 h-9 rounded-2xl flex items-center justify-center text-white shadow-cos-glow"
                style={{ background: "linear-gradient(135deg, var(--cos-accent) 0%, var(--cos-accent-2) 100%)" }}
              >
                <Compass className="w-5 h-5" />
              </span>
              <div className="leading-tight min-w-0">
                <span className="block font-extrabold tracking-tight truncate">
                  {settings.organization.appName || t("appName")}
                </span>
                <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Door-to-Door OS
                </span>
              </div>
            </Link>
            <button
              onClick={() => setSidebarOpen(false)}
              className="lg:hidden p-1.5 rounded-full hover:bg-slate-200/60 dark:hover:bg-slate-800 text-slate-500"
              aria-label="Close sidebar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <nav className="flex-1 p-2.5 space-y-1 overflow-y-auto">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active =
                pathname === item.href ||
                (item.href !== "/dashboard" && pathname.startsWith(`${item.href}/`));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setSidebarOpen(false)}
                  className={`flex items-center gap-3 px-3.5 py-2.5 rounded-full text-[13px] font-medium transition-all duration-200 active:scale-[0.98] ${
                    active
                      ? "text-white shadow-cos-glow"
                      : "text-slate-700 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-white/10"
                  }`}
                  style={
                    active
                      ? { background: "linear-gradient(135deg, var(--cos-accent) 0%, var(--cos-accent-2) 100%)" }
                      : undefined
                  }
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>

          <div className="p-3 border-t border-slate-200/60 dark:border-white/10 space-y-2.5">
            <Link
              href="/profile"
              className="flex items-center gap-2.5 p-2 rounded-2xl hover:bg-slate-200/50 dark:hover:bg-white/5 transition-colors"
            >
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#0066FF] to-sky-400 text-white font-bold text-xs flex items-center justify-center shrink-0">
                {user.fullName.slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0 text-xs">
                <p className="font-bold text-slate-900 dark:text-white truncate">{user.fullName}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 uppercase font-semibold tracking-wide">
                  {user.role.replace("_", " ")}
                </p>
              </div>
            </Link>
            <button
              onClick={handleLogout}
              className="cos-btn-secondary w-full py-2 text-xs"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t("logout")}</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Floating ColorOS 17 Frosted Top Bar */}
        <header className="sticky top-0 z-20 px-4 lg:px-6 pt-3 pb-1 no-print">
          <div className="cos-glass rounded-full h-14 px-3 sm:px-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-1 max-w-xs">
              <button
                onClick={() => setSidebarOpen(true)}
                className="lg:hidden p-2 rounded-full hover:bg-slate-200/60 dark:hover:bg-white/10"
                aria-label="Open menu"
              >
                <Menu className="w-4 h-4" />
              </button>
              <button
                onClick={() => setSearchOpen(true)}
                className="flex-1 flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-slate-200/65 dark:bg-slate-800/80 text-xs text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 transition-colors text-left"
              >
                <Search className="w-3.5 h-3.5 shrink-0 text-[#0066FF]" />
                <span className="truncate">{t("searchPlaceholder")}</span>
              </button>
            </div>

            {/* Center ColorOS Fluid Cloud Live Capsule */}
            <div className="hidden md:flex justify-center">
              <FluidCloudPill offline={offline} authenticated={true} />
            </div>

            {/* Right Controls */}
            <div className="flex items-center gap-1.5 relative">
              <CosPaletteSwitcher />
              <div className="relative">
                <button
                  onClick={() => setNotifOpen(!notifOpen)}
                  aria-label="Notifications"
                  className="p-2 rounded-full hover:bg-slate-200/65 dark:hover:bg-white/10 transition-colors relative"
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shadow-sm">
                      {unreadCount > 9 ? "9+" : unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div className="absolute right-0 mt-3 w-80 rounded-[24px] cos-glass shadow-cos-float z-40 overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-200/60 dark:border-white/10 flex items-center justify-between text-xs">
                      <span className="font-bold">{t("notifications")}</span>
                      {unreadCount > 0 && (
                        <button
                          onClick={markAllRead}
                          className="text-[#0066FF] hover:underline font-semibold"
                        >
                          {t("markAllRead")}
                        </button>
                      )}
                    </div>
                    <div className="max-h-72 overflow-y-auto divide-y divide-slate-200/50 dark:divide-white/10">
                      {!notifications.length ? (
                        <p className="p-5 text-xs text-slate-500 text-center">
                          {t("noNotifications")}
                        </p>
                      ) : (
                        notifications.map((n) => (
                          <Link
                            key={n.id}
                            href={n.linkUrl || "/dashboard"}
                            onClick={() => setNotifOpen(false)}
                            className={`block p-3.5 text-xs hover:bg-slate-100/70 dark:hover:bg-white/5 transition-colors ${
                              !n.isRead ? "bg-blue-50/70 dark:bg-blue-950/30" : ""
                            }`}
                          >
                            <p className="font-bold">{n.title}</p>
                            <p className="text-slate-600 dark:text-slate-400 mt-0.5">{n.message}</p>
                            <p className="text-[10px] text-slate-400 mt-1">
                              {formatDateIST(n.createdAt)}
                            </p>
                          </Link>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              <select
                value={lang}
                onChange={(e) => setLang(e.target.value as Lang)}
                aria-label="Language"
                className="text-xs font-semibold px-3 py-1.5 rounded-full bg-slate-200/65 dark:bg-slate-800/80 text-slate-800 dark:text-slate-100 border-0 focus:outline-none focus:ring-2 focus:ring-[#0066FF]/30"
              >
                <option value="en">EN</option>
                <option value="hi">हिंदी</option>
                <option value="gu">ગુજરાતી</option>
              </select>

              <button
                onClick={toggleTheme}
                aria-label="Toggle light and dark theme"
                className="p-2 rounded-full bg-slate-200/65 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
              >
                {dark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-700" />}
              </button>
            </div>
          </div>
        </header>

        {/* Mobile Fluid Cloud Strip */}
        <div className="flex md:hidden justify-center px-4 pt-2 no-print">
          <FluidCloudPill offline={offline} authenticated={true} />
        </div>

        {/* Active System Announcements Pill Banner */}
        {visibleAnnouncements.length > 0 && (
          <div className="px-4 lg:px-6 pt-2 space-y-2 no-print">
            {visibleAnnouncements.map((a) => {
              const style =
                a.severity === "urgent"
                  ? "bg-rose-50/90 dark:bg-rose-950/60 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200"
                  : a.severity === "warning"
                  ? "bg-amber-50/90 dark:bg-amber-950/60 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200"
                  : "bg-blue-50/90 dark:bg-blue-950/60 border-blue-200 dark:border-blue-900 text-blue-900 dark:text-blue-200";
              return (
                <div
                  key={a.id}
                  className={`px-4 py-2.5 rounded-2xl border backdrop-blur-md text-xs flex items-center justify-between gap-3 ${style}`}
                >
                  <div className="flex items-center gap-2">
                    <Megaphone className="w-4 h-4 shrink-0" />
                    <span>
                      <strong>{a.title}:</strong> {a.message}
                    </span>
                  </div>
                  <button
                    onClick={() => setDismissedIds((prev) => [...prev, a.id])}
                    aria-label="Dismiss announcement"
                    className="opacity-70 hover:opacity-100"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        )}

        <main className="flex-1 p-4 lg:p-6 max-w-7xl w-full mx-auto cos-page-enter">{children}</main>
      </div>

      <GlobalSearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
      {mods.ai && user.role !== "viewer" && <FloatingAiDrawer />}
    </div>
  );
}

export default function AppShell({
  user,
  settings,
  children,
}: {
  user: ClientUser;
  settings: AppSettingsBundle;
  children: React.ReactNode;
}) {
  return (
    <LanguageProvider>
      <ShellInner user={user} settings={settings}>
        {children}
      </ShellInner>
    </LanguageProvider>
  );
}
