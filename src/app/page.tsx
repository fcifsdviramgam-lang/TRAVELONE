import Link from "next/link";
import PublicThemeToggle from "@/components/PublicThemeToggle";
import CosPaletteSwitcher from "@/components/CosPaletteSwitcher";
import { TRANSPORT_MODES } from "@/lib/providers/types";
import {
  Compass,
  Bot,
  ArrowRight,
  Route,
  ShieldAlert,
  Wallet,
  LifeBuoy,
  Sparkles,
} from "lucide-react";

const POPULAR_ROUTES = [
  { origin: "Mehsana, Gujarat", destination: "Mumbai Airport (BOM)", note: "Auto/Cab + Train/Flight + Airport Transfer" },
  { origin: "Ahmedabad, Gujarat", destination: "New Delhi", note: "Flight, Express Rail & Overnight Sleeper" },
  { origin: "Palanpur, Gujarat", destination: "Udaipur, Rajasthan", note: "Train, State Bus & Direct Highway Cab" },
  { origin: "Ahmedabad, Gujarat", destination: "Surat, Gujarat", note: "Intercity Express + Metro / Cab" },
  { origin: "Mumbai, Maharashtra", destination: "Pune, Maharashtra", note: "Express Train, Volvo Bus & Direct Cab" },
  { origin: "Bengaluru, Karnataka", destination: "Chennai, Tamil Nadu", note: "Rail, Flight & Metro Connectivity" },
];

const PUBLIC_NAV_ITEMS = [
  { href: "/autonomous", label: "Booking demo" },
  { href: "/plan", label: "Journey Planner" },
  { href: "/live", label: "Trip management" },
  { href: "/ai", label: "TravelOne AI" },
  { href: "/partner", label: "Partners" },
  { href: "/support", label: "Support" },
];

// Keep the landing page static. Account and role checks belong to protected routes.
export default function HomePage() {
  const modeList = Object.values(TRANSPORT_MODES);

  return (
    <div className="min-h-screen flex flex-col">
      {/* Floating ColorOS 17 Glass Header */}
      <header className="sticky top-0 z-30 px-4 sm:px-6 pt-3">
        <div className="max-w-7xl mx-auto cos-glass rounded-full h-16 px-4 sm:px-5 flex items-center justify-between gap-3">
          <Link href="/" className="flex items-center gap-2.5 font-bold text-lg">
            <span
              className="w-9 h-9 rounded-2xl flex items-center justify-center text-white shadow-cos-glow"
              style={{ background: "linear-gradient(135deg, var(--cos-accent) 0%, var(--cos-accent-2) 100%)" }}
            >
              <Compass className="w-5 h-5" />
            </span>
            <div>
              <span className="block leading-tight font-extrabold tracking-tight">TravelOne</span>
              <span className="hidden sm:block text-[10px] font-medium text-slate-500 dark:text-slate-400">
                One Platform. Every Transport. Door to Door.
              </span>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-1 text-xs font-semibold text-slate-700 dark:text-slate-200">
            {PUBLIC_NAV_ITEMS.map((nav) => (
              <Link
                key={nav.label}
                href={nav.href}
                prefetch={nav.href === "/plan" ? undefined : false}
                className="px-3.5 py-2 rounded-full hover:bg-slate-200/65 dark:hover:bg-white/10 transition-colors"
              >
                {nav.label}
              </Link>
            ))}
          </nav>

          <details className="md:hidden relative">
            <summary aria-label="Open site navigation" className="list-none cursor-pointer rounded-full border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold">Menu</summary>
            <nav aria-label="Main navigation" className="absolute right-0 top-12 z-50 w-52 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 shadow-xl">
              {PUBLIC_NAV_ITEMS.map((item) => <Link key={item.href} href={item.href} className="block rounded-xl px-3 py-2.5 text-sm hover:bg-slate-100 dark:hover:bg-slate-800">{item.label}</Link>)}
            </nav>
          </details>

          <div className="flex items-center gap-2">
            <CosPaletteSwitcher />
            <PublicThemeToggle />
            <Link href="/dashboard" prefetch={false} className="cos-btn-primary px-4 py-2 text-xs sm:text-sm">
              My account <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Luminous Hero Section */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-12 pb-16 text-center space-y-6 cos-page-enter">
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full cos-glass text-xs font-semibold text-[#0066FF] dark:text-sky-300">
            <Sparkles className="w-3.5 h-3.5" />
            <span>18 Multimodal Transports • INR (₹) • EN / हिंदी / ગુજરાતી</span>
          </div>

          <h1 className="text-4xl sm:text-6xl font-extrabold tracking-tight max-w-4xl mx-auto text-slate-900 dark:text-white leading-[1.1]">
            From your door{" "}
            <span className="cos-accent-text">to their door.</span>
          </h1>
          <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 max-w-2xl mx-auto">
            Pick a home, office, hotel, or any destination on the map. Compare a direct ride with a trip that connects local rides to a train, bus, or flight.
          </p>

          <div className="pt-3 flex flex-wrap justify-center gap-3">
            <Link href="/plan" className="cos-btn-primary px-6 py-3 text-sm">Plan a door-to-door trip <ArrowRight className="w-4 h-4" /></Link>
            <Link href="/saved-journeys" className="cos-btn-secondary px-5 py-3 text-sm">Saved journeys</Link>
          </div>
        </section>

        {/* Squircle Grid: 18 Connected Modes */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-16 space-y-5">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-extrabold tracking-tight">18 Connected Transportation Modes</h2>
            <Link href="/plan" className="text-xs font-bold text-[#0066FF] hover:underline">
              Open Full Planner →
            </Link>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-3">
            {modeList.map((m) => (
              <Link
                key={m.mode}
                prefetch={false}
                href={`/plan?preferredMode=${m.mode}`}
                className="cos-card p-3.5 hover:-translate-y-0.5 hover:border-[#0066FF]/50 flex items-center gap-2.5 text-xs font-semibold"
              >
                <span
                  className="w-3 h-3 rounded-full shrink-0 shadow-sm"
                  style={{ backgroundColor: m.color }}
                />
                <span className="truncate">{m.shortLabel}</span>
              </Link>
            ))}
          </div>
        </section>

        {/* Bento Grid: How TravelOne Works */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-16 space-y-6">
          <h2 className="text-2xl font-extrabold tracking-tight text-center">
            Fluid Door-to-Door Intelligence
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 cos-stagger">
            {[
              {
                icon: Route,
                step: "1. Doorstep to Destination",
                desc: "Combine first-mile auto/cab/bike taxi, main rail/flight/bus, and last-mile metro or shuttle with realistic transfer buffers.",
              },
              {
                icon: Wallet,
                step: "2. Compare Up to 4 Routes",
                desc: "Evaluate Cheapest, Fastest, Eco-Friendly, Family-Friendly, Senior-Friendly, Accessible, and Overnight options side by side.",
              },
              {
                icon: Bot,
                step: "3. Check each leg with its provider",
                desc: "Review which legs have partner inventory, which are estimates, and where to continue on an operator’s booking page. TravelOne does not book or charge for planner routes yet.",
              },
              {
                icon: ShieldAlert,
                step: "4. Review your transfers",
                desc: "See planned connection buffers and pickup changes. Confirm station, terminal, platform and timing details with each operator before travel.",
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div key={item.step} className="cos-card p-6 space-y-3 hover:-translate-y-0.5">
                  <div className="w-11 h-11 rounded-2xl bg-[#0066FF]/10 text-[#0066FF] dark:text-sky-400 flex items-center justify-center">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h3 className="font-bold text-sm">{item.step}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Popular Indian Corridors */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-16 space-y-5">
          <h2 className="text-xl font-extrabold tracking-tight">Popular Multimodal Corridors</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {POPULAR_ROUTES.map((r) => (
              <Link
                key={`${r.origin}-${r.destination}`}
                prefetch={false}
                href={`/plan?origin=${encodeURIComponent(r.origin)}&destination=${encodeURIComponent(r.destination)}`}
                className="cos-card p-5 hover:-translate-y-0.5 hover:border-[#0066FF]/50 flex items-center justify-between gap-3"
              >
                <div>
                  <p className="font-bold text-sm">
                    {r.origin} → {r.destination}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{r.note}</p>
                </div>
                <span className="w-8 h-8 rounded-full bg-[#0066FF]/10 text-[#0066FF] flex items-center justify-center shrink-0">
                  <ArrowRight className="w-4 h-4" />
                </span>
              </Link>
            ))}
          </div>
        </section>

        {/* Luminous Partner & Support Banner */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pb-16">
          <div
            className="rounded-[28px] p-7 text-white flex flex-wrap items-center justify-between gap-4 shadow-cos-float"
            style={{ background: "linear-gradient(135deg, var(--cos-accent) 0%, var(--cos-accent-2) 100%)" }}
          >
            <div className="space-y-1.5 max-w-2xl">
              <h2 className="text-xl font-extrabold flex items-center gap-2">
                <LifeBuoy className="w-5 h-5" /> Onboard as a Transport Partner or Get Support
              </h2>
              <p className="text-xs sm:text-sm text-blue-50">
                Bus operators, cab fleets, airport shuttles, and regional services can publish live routes and fares directly inside TravelOne.
              </p>
            </div>
            <div className="flex flex-wrap gap-2.5">
              <Link
                href="/partner"
                prefetch={false}
                className="px-5 py-2.5 rounded-full bg-white text-[#0066FF] font-bold text-xs shadow-sm hover:bg-blue-50 transition-colors"
              >
                Partner Portal
              </Link>
              <Link
                href="/support"
                prefetch={false}
                className="px-5 py-2.5 rounded-full bg-white/15 border border-white/35 text-white font-bold text-xs hover:bg-white/25 transition-colors"
              >
                Customer Support
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="px-4 sm:px-6 pb-6">
        <div className="max-w-7xl mx-auto cos-glass rounded-full px-6 py-4 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <p>© {new Date().getFullYear()} TravelOne — One Platform. Every Transport. Door to Door.</p>
          <div className="flex gap-5 font-medium">
            <Link href="/privacy" className="hover:text-[#0066FF]">Privacy Policy</Link>
            <Link href="/terms" className="hover:text-[#0066FF]">Terms of Service</Link>
            <a href="/api/health" className="hover:text-[#0066FF]">API Health</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
