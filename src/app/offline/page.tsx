import Link from "next/link";
import { WifiOff } from "lucide-react";

export default function OfflinePage() {
  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 dark:bg-slate-950">
      <div className="max-w-md text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center mx-auto">
          <WifiOff className="w-6 h-6" />
        </div>
        <h1 className="text-2xl font-bold">You are currently offline</h1>
        <p className="text-sm text-slate-500">
          Travel One does not cache private database records insecurely offline. Reconnect to mobile data or Wi-Fi and reload to continue.
        </p>
        <Link
          href="/dashboard"
          className="inline-block px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium"
        >
          Retry Dashboard
        </Link>
      </div>
    </div>
  );
}
