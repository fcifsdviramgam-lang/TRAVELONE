"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Radio, ChevronDown, ArrowRight, WifiOff, Sparkles } from "lucide-react";

interface ActiveBookingSummary {
  id: string;
  bookingCode: string;
  originAddress: string;
  destinationAddress: string;
  status: string;
  disruptionAlert?: string | null;
}

export default function FluidCloudPill({
  offline,
  authenticated = true,
}: {
  offline?: boolean;
  authenticated?: boolean;
}) {
  const pathname = usePathname();
  const containerRef = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [activeBooking, setActiveBooking] = useState<ActiveBookingSummary | null>(null);

  useEffect(() => {
    if (!authenticated || offline) {
      setActiveBooking(null);
      return;
    }
    let cancelled = false;
    fetch("/api/bookings?mine=true")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled) return;
        const list: ActiveBookingSummary[] = data?.bookings || [];
        const live =
          list.find((b) => b.status === "active" || b.status === "confirmed") || null;
        setActiveBooking(live);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [authenticated, offline, pathname]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setExpanded(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setExpanded(false);
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [expanded]);

  if (offline) {
    return (
      <span className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-amber-500 text-slate-950 text-xs font-bold shadow-sm">
        <WifiOff className="w-3.5 h-3.5" /> Offline Mode
      </span>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setExpanded((prev) => !prev)}
        className="cos-fluid-cloud max-w-[230px] sm:max-w-[340px]"
        aria-expanded={expanded}
        aria-label="TravelOne Fluid Cloud live status"
      >
        <span className="relative flex h-2 w-2 shrink-0">
          <span
            className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
              activeBooking?.disruptionAlert
                ? "bg-amber-400"
                : activeBooking
                ? "bg-emerald-400"
                : "bg-sky-400"
            }`}
          />
          <span
            className={`relative inline-flex rounded-full h-2 w-2 ${
              activeBooking?.disruptionAlert
                ? "bg-amber-400"
                : activeBooking
                ? "bg-emerald-400"
                : "bg-sky-400"
            }`}
          />
        </span>

        {activeBooking ? (
          <span className="truncate">
            {activeBooking.bookingCode} • {activeBooking.originAddress.split(",")[0]} →{" "}
            {activeBooking.destinationAddress.split(",")[0]}
          </span>
        ) : (
          <span className="truncate flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-sky-400 shrink-0" />
            <span>{authenticated ? "Fluid Cloud • Ready" : "TravelOne Live"}</span>
          </span>
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 opacity-70 transition-transform duration-200 ${
            expanded ? "rotate-180" : ""
          }`}
        />
      </button>

      {expanded && (
        <div
          role="dialog"
          aria-label="Live Journey Status"
          className="absolute left-1/2 -translate-x-1/2 mt-2.5 w-80 max-w-[calc(100vw-2rem)] rounded-[24px] cos-glass p-4 shadow-cos-float z-50 space-y-3 cos-pop-enter"
        >
          {activeBooking ? (
            <>
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-bold text-[#0066FF] dark:text-blue-400">
                  <Radio className="w-3.5 h-3.5" /> Live Journey Capsule
                </span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold uppercase">
                  {activeBooking.status}
                </span>
              </div>
              <div className="text-xs space-y-1">
                <p className="font-bold text-slate-900 dark:text-white">
                  {activeBooking.originAddress} → {activeBooking.destinationAddress}
                </p>
                <p className="text-slate-500">Ref: {activeBooking.bookingCode}</p>
                {activeBooking.disruptionAlert && (
                  <p className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-200 text-[11px]">
                    {activeBooking.disruptionAlert}
                  </p>
                )}
              </div>
              <Link
                href={`/live/${activeBooking.id}`}
                onClick={() => setExpanded(false)}
                className="cos-btn-primary w-full py-2 text-xs"
              >
                Open Live Tracker <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </>
          ) : (
            <div className="space-y-2.5 text-xs">
              <p className="font-bold text-slate-900 dark:text-white">
                {authenticated ? "No active departures right now" : "Sign in for Live Fluid Cloud"}
              </p>
              <p className="text-slate-500 dark:text-slate-400">
                When you book a door-to-door journey, Fluid Cloud tracks delays, boarding gates, and Uber/Ola/Rapido transfers live here.
              </p>
              <div className="flex gap-2">
                <Link
                  href="/plan"
                  onClick={() => setExpanded(false)}
                  className="cos-btn-primary flex-1 py-2 text-xs"
                >
                  Plan Journey
                </Link>
                <Link
                  href={authenticated ? "/ai" : "/login"}
                  onClick={() => setExpanded(false)}
                  className="cos-btn-secondary flex-1 py-2 text-xs"
                >
                  {authenticated ? "Ask AI" : "Sign In"}
                </Link>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
