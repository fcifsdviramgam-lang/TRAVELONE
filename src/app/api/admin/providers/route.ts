import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { getMergedProviderCatalog, PROVIDER_CATALOG } from "@/lib/providers/registry";
import { logAudit } from "@/lib/audit";

const updateProviderSchema = z.object({
  providerKey: z.string().min(2).max(60),
  isEnabled: z.boolean(),
  bookingMode: z.enum(["automatic", "assisted", "info_only"]).optional(),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "settings:manage")) {
    return NextResponse.json({ error: "Admin permission required" }, { status: 403 });
  }

  const [providers, recentLogs] = await Promise.all([
    getMergedProviderCatalog(),
    prisma.providerApiLog.findMany({
      orderBy: { createdAt: "desc" },
      take: 40,
    }),
  ]);

  return NextResponse.json({
    providers,
    recentLogs,
  });
}

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "settings:manage")) {
    return NextResponse.json({ error: "Admin permission required" }, { status: 403 });
  }

  const parsed = await parseJsonBody(req, updateProviderSchema);
  if (parsed.error) return parsed.error;
  const { providerKey, isEnabled, bookingMode } = parsed.data;

  const def = PROVIDER_CATALOG.find((p) => p.providerKey === providerKey);
  if (!def) {
    return NextResponse.json({ error: "Unknown providerKey" }, { status: 404 });
  }

  const saved = await prisma.providerConfig.upsert({
    where: { providerKey },
    create: {
      providerKey,
      displayName: def.displayName,
      category: def.category,
      isEnabled,
      bookingMode: bookingMode || def.defaultBookingMode,
      supportsLiveSearch: def.supportsLiveSearch,
      supportsAvailability: def.supportsAvailability,
      supportsDirectBooking: def.supportsDirectBooking,
      supportsAssistedBooking: def.supportsAssistedBooking,
      supportsCancellation: def.supportsCancellation,
      supportsRefundTracking: def.supportsRefundTracking,
      officialBookingUrl: def.officialBookingUrl,
      lastStatus: isEnabled ? "configured" : "disabled",
      lastCheckedAt: new Date(),
    },
    update: {
      isEnabled,
      ...(bookingMode ? { bookingMode } : {}),
      lastStatus: isEnabled ? "configured" : "disabled",
      lastCheckedAt: new Date(),
    },
  });

  await logAudit({
    actorId: user.id,
    action: "ADMIN_PROVIDER_UPDATE",
    entityType: "ProviderConfig",
    entityId: saved.id,
    summary: `Set provider ${providerKey} enabled=${isEnabled} mode=${saved.bookingMode}`,
  });

  return NextResponse.json({ provider: saved });
}
