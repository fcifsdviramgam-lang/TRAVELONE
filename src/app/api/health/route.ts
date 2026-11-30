import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getStorageBackendName } from "@/lib/storage";
import { getActivePaymentGateway } from "@/lib/payments/gateway";
import { getAllProviderHealth } from "@/lib/providers/circuit-breaker";

export async function GET() {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const providers = getAllProviderHealth();
    const openBreakers = providers.filter((p) => p.state === "OPEN").length;
    return NextResponse.json({
      status: openBreakers > 0 ? "degraded" : "ok",
      database: "connected",
      storage: getStorageBackendName(),
      paymentGateway: getActivePaymentGateway(),
      providers,
      timestamp: new Date().toISOString(),
    });
  } catch {
    console.error("Health check failed: database unavailable.");
    return NextResponse.json(
      { status: "error", database: "disconnected" },
      { status: 503 }
    );
  }
}
