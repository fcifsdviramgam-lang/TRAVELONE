import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { isTestToken } from "@/lib/providers/duffel-sandbox";
import { FlightPilot } from "./pilot";

export default async function FlightPilotPage() {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user.role, "settings:manage")) notFound();
  const configured = isTestToken(process.env.DUFFEL_TEST_TOKEN);
  return (
    <main className="space-y-5 p-4">
      <Link href="/admin" className="text-sm underline">Back to Admin</Link>
      <h1 className="text-2xl font-semibold">Duffel flight pilot</h1>
      <p>This admin-only test shows sample flights from Duffel Airways. It cannot buy tickets or charge anyone.</p>
      {configured ? <FlightPilot /> : (
        <p role="status">Test mode is not configured. Set DUFFEL_TEST_TOKEN in the server’s secret settings. Live keys are not accepted.</p>
      )}
    </main>
  );
}
