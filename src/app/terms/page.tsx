import Link from "next/link";

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-12 px-4">
      <div className="max-w-3xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-5">
        <Link href="/" className="text-xs text-blue-600 hover:underline">
          ← Back to Travel One
        </Link>
        <h1 className="text-2xl font-bold">Terms of Service</h1>
        <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
          <p>
            Travel One provides trip planning, last-mile ride handoffs (Uber, Ola, Rapido), document vaulting, and expense management tools for personal and organizational travel.
          </p>
          <h2 className="font-semibold text-slate-900 dark:text-white">1. Third-Party Bookings &amp; Rides</h2>
          <p>
            External links and ride handoffs open third-party platforms (such as Uber, Ola, Rapido, airlines, or railways). Final fares, seat availability, and cancellations are governed by the respective transport provider.
          </p>
          <h2 className="font-semibold text-slate-900 dark:text-white">2. AI Suggestions &amp; Verification</h2>
          <p>
            AI-generated itineraries and OCR receipt scans are provided as assistive drafts. Always verify PNR numbers, departure timings, and financial totals before confirming bookings or submitting reimbursement claims.
          </p>
        </div>
      </div>
    </div>
  );
}
