import Link from "next/link";

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 dark:bg-slate-950">
      <div className="max-w-md text-center space-y-4">
        <p className="text-5xl font-bold text-blue-600">404</p>
        <h1 className="text-xl font-bold">Page Not Found</h1>
        <p className="text-sm text-slate-500">
          The route or trip record you requested could not be found.
        </p>
        <Link
          href="/dashboard"
          className="inline-block px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium"
        >
          Return to Dashboard
        </Link>
      </div>
    </div>
  );
}
