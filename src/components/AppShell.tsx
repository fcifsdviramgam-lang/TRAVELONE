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
  WifiOff,
  Megaphone,
  Route,
  Radio,
  Building2,
} from "lucide-react";
import { type Lang } from "@/lib/i18n";
import { formatDateIST } from "@/lib/format";
import { LanguageProvider, useLanguage } from "@/components/LanguageContext";
import GlobalSearchModal from "@/components/GlobalSearchModal";
import FloatingAiDrawer from "@/components/FloatingAiDrawer";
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
    { href: "/plan", label: t("planner"), icon: Route, enabled: true },
    { href: "/live", label: t("liveJourneys"), icon: Radio, enabled: true },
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
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950">
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col transition-transform ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <Link
            href="/dashboard"
            className="flex items-center gap-2.5 font-bold text-lg text-slate-900 dark:text-white"
          >
            <span className="p-1.5 rounded-lg bg-blue-600 text-white">
              <Compass className="w-5 h-5" />
            </span>
            <span className="truncate">{settings.organization.appName || t("appName")}</span>
          </Link>
          <button
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-1 text-slate-500"
            aria-label="Close sidebar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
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
                className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  active
                    ? "bg-blue-600 text-white"
                    : "text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <Link href="/profile" className="block text-xs hover:opacity-80">
            <p className="font-semibold text-slate-900 dark:text-white truncate">{user.fullName}</p>
            <p className="text-slate-500 dark:text-slate-400 truncate">{user.email}</p>
            <span className="inline-block mt-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 uppercase tracking-wide text-[10px] font-semibold">
              {user.role.replace("_", " ")}
            </span>
          </Link>
          <button
            onClick={handleLogout}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <LogOut className="w-4 h-4" />
            <span>{t("logout")}</span>
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 px-4 lg:px-6 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-3 flex-1 max-w-md">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <button
              onClick={() => setSearchOpen(true)}
              className="flex-1 flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-500 hover:border-blue-500 text-left"
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{t("searchPlaceholder")}</span>
            </button>
          </div>

          <div className="flex items-center gap-2 relative">
            {offline && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 text-xs font-semibold">
                <WifiOff className="w-3.5 h-3.5" /> Offline
              </span>
            )}

            <div className="relative">
              <button
                onClick={() => setNotifOpen(!notifOpen)}
                aria-label="Notifications"
                className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 relative"
              >
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-red-600 text-white text-[10px] font-bold flex items-center justify-center">
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl z-40 overflow-hidden">
                  <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs">
                    <span className="font-semibold">{t("notifications")}</span>
                    {unreadCount > 0 && (
                      <button
                        onClick={markAllRead}
                        className="text-blue-600 hover:underline font-medium"
                      >
                        {t("markAllRead")}
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-200 dark:divide-slate-800">
                    {!notifications.length ? (
                      <p className="p-4 text-xs text-slate-500 text-center">
                        {t("noNotifications")}
                      </p>
                    ) : (
                      notifications.map((n) => (
                        <Link
                          key={n.id}
                          href={n.linkUrl || "/dashboard"}
                          onClick={() => setNotifOpen(false)}
                          className={`block p-3 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 ${
                            !n.isRead ? "bg-blue-50/50 dark:bg-blue-950/20" : ""
                          }`}
                        >
                          <p className="font-semibold">{n.title}</p>
                          <p className="text-slate-600 dark:text-slate-400 mt-0.5">{n.message}</p>
                          <p className="text-[10px] text-slate-400 mt-1">{formatDateIST(n.createdAt)}</p>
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
              className="text-xs font-medium px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100"
            >
              <option value="en">EN</option>
              <option value="hi">हिंदी</option>
              <option value="gu">ગુજરાતી</option>
            </select>

            <button
              onClick={toggleTheme}
              aria-label="Toggle light and dark theme"
              className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Active System Announcements Banner */}
        {visibleAnnouncements.length > 0 && (
          <div className="px-4 lg:px-6 pt-3 space-y-2 no-print">
            {visibleAnnouncements.map((a) => {
              const style =
                a.severity === "urgent"
                  ? "bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200"
                  : a.severity === "warning"
                  ? "bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-200"
                  : "bg-blue-50 dark:bg-blue-950/50 border-blue-200 dark:border-blue-900 text-blue-900 dark:text-blue-200";
              return (
                <div
                  key={a.id}
                  className={`px-4 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-3 ${style}`}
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

        <main className="flex-1 p-4 lg:p-6 max-w-7xl w-full mx-auto">{children}</main>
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
