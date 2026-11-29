import Link from "next/link";

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 py-12 px-4">
      <div className="max-w-3xl mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-5">
        <Link href="/" className="text-xs text-blue-600 hover:underline">
          ← Back to Travel One
        </Link>
        <h1 className="text-2xl font-bold">Privacy Policy</h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Travel One stores only the account details, itineraries, expenses, and documents you choose to save inside your organization&apos;s PostgreSQL database and configured storage bucket.
        </p>
        <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
          <h2 className="font-semibold text-slate-900 dark:text-white">1. Data Isolation &amp; Security</h2>
          <p>
            Passwords are hashed with bcrypt, 2FA secrets are encrypted at rest with AES-256-GCM, and sessions are protected with HTTP-only cookies and server-side revocation.
          </p>
          <h2 className="font-semibold text-slate-900 dark:text-white">2. AI &amp; OCR Processing</h2>
          <p>
            When you use the AI Travel Agent or Vision OCR scanner, only your authorized query context or selected receipt image is transmitted server-side to the configured AI provider (Google Gemini or OpenAI). API keys are never exposed in client code.
          </p>
          <h2 className="font-semibold text-slate-900 dark:text-white">3. Google OAuth</h2>
          <p>
            If Google Sign-In is enabled, Travel One accesses only your verified email address, name, and Google account identifier to authenticate your account.
          </p>
        </div>
      </div>
    </div>
  );
}
