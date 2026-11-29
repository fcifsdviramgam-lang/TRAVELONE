import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { enrichItinerary, runAvailabilityVerificationAgent } from "@/lib/ai/orchestrator";
import { signJourneyQuote } from "@/lib/booking/quote-signature";
import type { CompleteJourneyOption } from "@/lib/providers/types";

const quoteSchema = z.object({
  tripRequestId: z.string().uuid(),
  optionId: z.string().min(1),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = await parseJsonBody(req, quoteSchema);
  if (parsed.error) return parsed.error;
  const { tripRequestId, optionId } = parsed.data;

  const reqRecord = await prisma.tripRequest.findUnique({ where: { id: tripRequestId } });
  if (!reqRecord) {
    return NextResponse.json({ error: "Trip request not found" }, { status: 404 });
  }
  if (!isElevatedRole(user.role) && reqRecord.userId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rawOptions = Array.isArray(reqRecord.optionsJson)
    ? (reqRecord.optionsJson as unknown as CompleteJourneyOption[])
    : [];
  const selected = rawOptions.find((o) => o.id === optionId);
  if (!selected) {
    return NextResponse.json({ error: "Itinerary option not found." }, { status: 404 });
  }

  const paxCount = Math.max(1, reqRecord.adults + reqRecord.children + reqRecord.seniors);
  const revalidation = await runAvailabilityVerificationAgent(selected, paxCount);
  if (!revalidation.allAvailable) {
    return NextResponse.json(
      {
        error: "One or more segments are sold out at revalidation. Please pick another option.",
        revalidation,
      },
      { status: 409 }
    );
  }

  const enriched = enrichItinerary(selected);
  const quoteToken = signJourneyQuote(selected.segments, 15);
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();

  return NextResponse.json({
    tripRequestId: reqRecord.id,
    optionId: selected.id,
    quoteToken,
    expiresAt,
    overallBookingMode: enriched.overallBookingMode,
    availabilityIndicator: enriched.availabilityIndicator,
    availabilityLabel: enriched.availabilityLabel,
    priceBreakdown: enriched.priceBreakdown,
    unprotectedTransferWarning: enriched.unprotectedTransferWarning,
    cancellationTerms: enriched.fullyRefundable
      ? "Refundable per operator cancellation slab before departure."
      : "Mixed or operator-specific cancellation rules apply; non-refundable portions are disclosed per segment.",
    segments: enriched.segmentModes.map((sm, idx) => ({
      ...sm,
      mode: selected.segments[idx]?.mode,
      providerName: selected.segments[idx]?.providerName,
      fromName: selected.segments[idx]?.fromName,
      toName: selected.segments[idx]?.toName,
      fareInr: selected.segments[idx]?.fareInr ?? 0,
    })),
    authorizationPrompt: `Confirm and Pay ₹${enriched.priceBreakdown.totalJourneyCostInr.toLocaleString("en-IN")}`,
  });
}
