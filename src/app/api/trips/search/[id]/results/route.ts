import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";
import { enrichItinerary, runRecommendationAgent } from "@/lib/ai/orchestrator";
import type { CompleteJourneyOption } from "@/lib/providers/types";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const reqRecord = await prisma.tripRequest.findUnique({ where: { id } });
  if (!reqRecord) {
    return NextResponse.json({ error: "Search request not found" }, { status: 404 });
  }
  if (!isElevatedRole(user.role) && reqRecord.userId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rawOptions = Array.isArray(reqRecord.optionsJson)
    ? (reqRecord.optionsJson as unknown as CompleteJourneyOption[])
    : [];

  let enriched = rawOptions.map((opt) => enrichItinerary(opt));

  // Optional query filters (Section 8)
  const url = new URL(req.url);
  const maxPrice = url.searchParams.get("maxPrice") ? Number(url.searchParams.get("maxPrice")) : null;
  const maxTransfers = url.searchParams.get("maxTransfers") ? Number(url.searchParams.get("maxTransfers")) : null;
  const modeFilter = url.searchParams.get("mode")?.trim() || null;
  const refundableOnly = url.searchParams.get("refundableOnly") === "true";

  if (maxPrice !== null && Number.isFinite(maxPrice)) {
    enriched = enriched.filter((o) => o.priceBreakdown.totalJourneyCostInr <= maxPrice);
  }
  if (maxTransfers !== null && Number.isFinite(maxTransfers)) {
    enriched = enriched.filter((o) => o.transfersCount <= maxTransfers);
  }
  if (modeFilter) {
    enriched = enriched.filter((o) => o.segments.some((s) => s.mode === modeFilter));
  }
  if (refundableOnly) {
    enriched = enriched.filter((o) => o.fullyRefundable);
  }

  const recommendations = runRecommendationAgent(enriched);

  return NextResponse.json({
    searchId: reqRecord.id,
    requestCode: reqRecord.requestCode,
    pickupAddress: reqRecord.pickupAddress,
    destinationAddress: reqRecord.destinationAddress,
    departureDate: reqRecord.departureDate,
    lifecycleState: reqRecord.lifecycleState,
    resultCount: enriched.length,
    results: enriched,
    recommendations,
    lastCheckedAt: reqRecord.updatedAt.toISOString(),
  });
}
