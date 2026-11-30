import { NextResponse } from "next/server";
import { getMergedProviderCatalog } from "@/lib/providers/registry";

export async function GET() {
  const providers = await getMergedProviderCatalog();
  const summary = {
    total: providers.length,
    live: providers.filter((p) => p.runtimeStatus === "live").length,
    configured: providers.filter((p) => p.runtimeStatus === "configured").length,
    unconfigured: providers.filter((p) => p.runtimeStatus === "unconfigured").length,
    degraded: providers.filter((p) => p.runtimeStatus === "degraded").length,
    disabled: providers.filter((p) => p.runtimeStatus === "disabled").length,
  };

  return NextResponse.json({
    summary,
    providers: providers.map((p) => ({
      providerKey: p.providerKey,
      displayName: p.displayName,
      category: p.category,
      modes: p.modes,
      isEnabled: p.isEnabled,
      credentialsConfigured: p.credentialsConfigured,
      effectiveBookingMode: p.effectiveBookingMode,
      runtimeStatus: p.runtimeStatus,
      capabilities: {
        liveSearch: p.supportsLiveSearch,
        availabilityVerification: p.supportsAvailability,
        directBooking: p.supportsDirectBooking && p.credentialsConfigured,
        assistedBooking: p.supportsAssistedBooking,
        cancellation: p.supportsCancellation,
        refundTracking: p.supportsRefundTracking,
      },
      officialBookingUrl: p.officialBookingUrl,
      avgResponseMs: p.avgResponseMs,
      circuitState: p.circuitState,
      lastCheckedAt: p.lastCheckedAt,
    })),
    checkedAt: new Date().toISOString(),
  });
}
