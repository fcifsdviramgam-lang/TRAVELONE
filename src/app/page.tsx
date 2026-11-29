import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import HomeSearchPanel from "@/components/HomeSearchPanel";
import { TRANSPORT_MODES } from "@/lib/providers/types";
import {
  Compass,
  Bot,
  ArrowRight,
  Route,
  ShieldAlert,
  Wallet,
  LifeBuoy,
} from "lucide-react";

const POPULAR_ROUTES = [
  { origin: "Mehsana, Gujarat", destination: "Mumbai Airport (BOM)", note: "Auto/Cab + Train/Flight + Airport Transfer" },
  { origin: "Ahmedabad, Gujarat", destination: "New Delhi", note: "Flight, Express Rail & Overnight Sleeper" },
  { origin: "Palanpur, Gujarat", destination: "Udaipur, Rajasthan", note: "Train, State Bus & Direct Highway Cab" },
  { origin: "Ahmedabad, Gujarat", destination: "Surat, Gujarat", note: "Intercity Express + Metro / Cab" },
  { origin: "Mumbai, Maharashtra", destination: "Pune, Maharashtra", note: "Express Train, Volvo Bus & Direct Cab" },
  { origin: "Bengaluru, Karnataka", destination: "Chennai, Tamil Nadu", note: "Rail, Flight & Metro Connectivity" },
];

export default async function HomePage() {
  const user = await getCurrentUser();
  const modeList = Object.values(TRANSPORT_MODES);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Navigation */}
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2.5 font-bold text-lg">
            <span className="p-1.5 rounded-lg bg-blue-600 text-white">
              <Compass className="w-5 h-5" />
            </span>
            <div>
              <span className="block leading-tight">TravelOne</span>
              <span className="block text-[10px] font-medium text-slate-500">
                One Platform. Every Transport. Door to Door.
              </span>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-5 text-sm font-medium text-slate-600 dark:text-slate-300">
            <Link href="/plan" className="hover:text-blue-600">Journey Planner</Link>
            <Link href={user ? "/live" : "/login"} className="hover:text-blue-600">My Trips &amp; Live</Link>
            <Link href={user ? "/ai" : "/login"} className="hover:text-blue-600">TravelOne AI</Link>
            <Link href={user ? "/partner" : "/login"} className="hover:text-blue-600">Partner Portal</Link>
            <Link href={user ? "/support" : "/login"} className="hover:text-blue-600">Help</Link>
          </nav>

          <div className="flex items-center gap-2">
            <span className="hidden sm:inline-block px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold">
              INR (₹) • EN/हिं/ગુજ
            </span>
            {user ? (
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
              >
                Dashboard <ArrowRight className="w-4 h-4" />
              </Link>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium"
              >
                Sign In / Register
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Section */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-12 pb-14 text-center space-y-6">
          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight max-w-4xl mx-auto">
            Your Journey. Every Mode. One Platform.
          </h1>
          <p className="text-base sm:text-lg text-slate-600 dark:text-slate-400 max-w-2xl mx-auto">
            Plan your entire journey from your doorstep to your destination using flights, trains, buses, taxis, metros and more.
          </p>

          <div className="pt-2">
            <HomeSearchPanel />
          </div>
        </section>

        {/* All 18 Supported Transport Categories */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-14 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold">18 Connected Transportation Modes</h2>
            <Link href="/plan" className="text-xs font-semibold text-blue-600 hover:underline">
              Open Full Planner →
            </Link>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2.5">
            {modeList.map((m) => (
              <Link
                key={m.mode}
                href={`/plan?preferredMode=${m.mode}`}
                className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 flex items-center gap-2.5 text-xs font-medium"
              >
                <span
                  className="w-3 h-3 rounded-full shrink-0"
                  style={{ backgroundColor: m.color }}
                />
                <span className="truncate">{m.shortLabel}</span>
              </Link>
            ))}
          </div>
        </section>

        {/* How TravelOne Works */}
        <section className="bg-white dark:bg-slate-900 border-y border-slate-200 dark:border-slate-800 py-14">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
            <h2 className="text-2xl font-bold text-center">How TravelOne Works Door to Door</h2>
            <div className="grid grid-cols-1 md:grid-cols-4 gap-5">
              {[
                {
                  icon: Route,
                  step: "1. Enter Doorstep to Destination",
                  desc: "Combine first-mile auto/cab/bike taxi, main rail/flight/bus, and last-mile metro or shuttle with realistic transfer buffers.",
                },
                {
                  icon: Wallet,
                  step: "2. Compare Up to 4 Journeys",
                  desc: "Evaluate Cheapest, Fastest, Eco-Friendly, Family-Friendly, Senior-Friendly, Accessible, and Overnight options side by side.",
                },
                {
                  icon: Bot,
                  step: "3. Book & Ask TravelOne AI",
                  desc: "Unified saga checkout with transparent fees, promo codes, GST receipts, and verified external deep links where needed.",
                },
                {
                  icon: ShieldAlert,
                  step: "4. Smart Connection Protection",
                  desc: "If a train or flight is delayed, TravelOne calculates missed-connection risk and proposes alternative connections for your approval.",
                },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.step}
                    className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5"
                  >
                    <Icon className="w-5 h-5 text-blue-600" />
                    <h3 className="font-bold text-sm">{item.step}</h3>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {item.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Popular Indian Multimodal Routes */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-14 space-y-5">
          <h2 className="text-xl font-bold">Explore Indian Multimodal Corridors</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {POPULAR_ROUTES.map((r) => (
              <Link
                key={`${r.origin}-${r.destination}`}
                href={`/plan?origin=${encodeURIComponent(r.origin)}&destination=${encodeURIComponent(r.destination)}`}
                className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-500 flex items-center justify-between gap-3"
              >
                <div>
                  <p className="font-semibold text-sm">
                    {r.origin} → {r.destination}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">{r.note}</p>
                </div>
                <ArrowRight className="w-4 h-4 text-blue-600 shrink-0" />
              </Link>
            ))}
          </div>
        </section>

        {/* Support Banner */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-14">
          <div className="p-6 rounded-2xl bg-blue-600 text-white flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-lg font-bold flex items-center gap-2">
                <LifeBuoy className="w-5 h-5" /> Need Help or Want to Onboard as a Transport Partner?
              </h2>
              <p className="text-xs text-blue-100">
                Bus operators, cab fleets, airport shuttles, and regional services can register routes and fares directly in the Partner Portal.
              </p>
            </div>
            <div className="flex gap-2">
              <Link
                href={user ? "/partner" : "/login"}
                className="px-4 py-2 rounded-lg bg-white text-blue-700 font-semibold text-xs"
              >
                Partner Portal
              </Link>
              <Link
                href={user ? "/support" : "/login"}
                className="px-4 py-2 rounded-lg border border-white/40 text-white font-semibold text-xs"
              >
                Customer Support
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 py-6">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <p>© {new Date().getFullYear()} TravelOne — One Platform. Every Transport. Door to Door.</p>
          <div className="flex gap-4">
            <Link href="/privacy" className="hover:text-blue-600">Privacy Policy</Link>
            <Link href="/terms" className="hover:text-blue-600">Terms of Service</Link>
            <Link href="/api/health" className="hover:text-blue-600">API Health</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
