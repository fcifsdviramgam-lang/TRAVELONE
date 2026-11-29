import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { isTestToken } from "@/lib/providers/duffel-sandbox";
import { prisma } from "@/lib/prisma";
import { FlightPilot } from "./pilot";

export default async function FlightPilotPage() {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user.role, "settings:manage")) notFound();
  const configured = isTestToken(process.env.DUFFEL_TEST_TOKEN);
  const recent = configured ? await prisma.sandboxFlightAttempt.findMany({
    where: { userId: user.id }, take: 8, orderBy: { createdAt: "desc" },
    select: { id: true, state: true, providerOrderId: true, providerReference: true },
  }).catch(() => null) : [];
  return (
    <main className="space-y-5 p-4">
      <Link href="/admin" className="text-sm underline">Back to Admin</Link>
      <h1 className="text-2xl font-semibold">Duffel flight pilot</h1>
      <p>This admin-only pilot uses Duffel Airways test flights. Search, review and approve a test order, then review a separate test cancellation. It cannot buy real tickets or charge anyone.</p>
      {configured ? (recent ? <FlightPilot recent={recent.map(row => ({ attemptId: row.id, status: row.state,
        orderId: row.providerOrderId ?? undefined, reference: row.providerReference ?? undefined }))} />
        : <p role="alert">The test audit store is unavailable. No test order can be submitted.</p>) : (
        <p role="status">Test mode is not configured. Set DUFFEL_TEST_TOKEN in the server’s secret settings. Live keys are not accepted.</p>
      )}
    </main>
  );
}
