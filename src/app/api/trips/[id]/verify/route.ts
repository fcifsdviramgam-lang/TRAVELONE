import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { generateRecordCode } from "@/lib/format";
import { sha256Hex } from "@/lib/crypto";
import { SandboxTransportAdapter } from "@/lib/providers/adapter";
import { signJourneyQuote } from "@/lib/booking/quote-signature";
import { computeProposalPricing } from "@/lib/ai/auto-booker";
import type { CompleteJourneyOption } from "@/lib/providers/types";

const verifySchema = z.object({
  optionId: z.string().min(1),
  // Sandbox simulation knobs (strictly ignored when NODE_ENV === "production")
  simulateUnavailableOrder: z.coerce.number().int().min(1).max(12).optional(),
  simulateFareDeltaInr: z.coerce.number().min(-2000).max(5000).optional(),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const tr = await prisma.tripRequest.findUnique({ where: { id } });
  if (!tr) return NextResponse.json({ error: "Trip request not found" }, { status: 404 });
  if (tr.userId !== user.id && !isElevatedRole(user.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = await parseJsonBody(req, verifySchema);
  if (parsed.error) return parsed.error;

  const options = (tr.optionsJson as unknown as CompleteJourneyOption[]) || [];
  const chosen = options.find((o) => o.id === parsed.data.optionId);
  if (!chosen) {
    return NextResponse.json({ error: "Selected journey option not found." }, { status: 404 });
  }

  await prisma.tripRequest.update({
    where: { id },
    data: { lifecycleState: "VERIFYING_AVAILABILITY" },
  });

  const paxCount = Math.max(1, tr.adults + tr.children + tr.seniors);
  const allowSim = process.env.NODE_ENV !== "production";

  // Concurrent live verification for every segment
  const segResults = await Promise.all(
    chosen.segments.map(async (seg) => {
      if (seg.partnerRouteId) {
        const pr = await prisma.partnerRoute.findUnique({
          where: { id: seg.partnerRouteId },
          include: { partner: { select: { businessName: true, approvalStatus: true } } },
        });
        const available = Boolean(
          pr && pr.isActive && pr.partner.approvalStatus === "approved" && pr.seatsAvailable >= paxCount
        );
        const verifiedFare = pr ? Math.round(Number(pr.fareInr) * paxCount) : seg.fareInr;
        return {
          segmentOrder: seg.segmentOrder,
          mode: seg.mode,
          providerName: pr ? `${pr.partner.businessName} (Verified Partner)` : seg.providerName,
          dataSource: "partner_db",
          available,
          liveBookingSupported: true,
          previousFareInr: seg.fareInr,
          verifiedFareInr: verifiedFare,
          priceChanged: verifiedFare !== seg.fareInr,
          holdReference: available ? `PRT-${pr!.id.slice(0, 8).toUpperCase()}` : null,
          holdExpiresAt: new Date(Date.now() + 15 * 60_000).toISOString(),
          restrictions: available
            ? [`${pr!.seatsAvailable} live seat(s) confirmed available`]
            : ["Insufficient seats on partner route"],
          message: available
            ? "Verified live seat availability in TravelOne Partner inventory."
            : "Selected partner route sold out during verification.",
        };
      }

      return SandboxTransportAdapter.verifySegment(seg, paxCount, {
        unavailableOrder: allowSim ? parsed.data.simulateUnavailableOrder : undefined,
        fareDeltaInr: allowSim ? parsed.data.simulateFareDeltaInr : undefined,
      });
    })
  );

  const allAvailable = segResults.every((r) => r.available);
  const previousSubtotalInr = chosen.segments.reduce((s, x) => s + x.fareInr, 0);
  const verifiedSubtotalInr = segResults.reduce((s, x) => s + x.verifiedFareInr, 0);
  const priceChanged = verifiedSubtotalInr !== previousSubtotalInr;

  // Update segment fares if price changed
  const updatedSegments = chosen.segments.map((seg) => {
    const ver = segResults.find((r) => r.segmentOrder === seg.segmentOrder);
    return ver ? { ...seg, fareInr: ver.verifiedFareInr } : seg;
  });

  const updatedOption: CompleteJourneyOption = {
    ...chosen,
    segments: updatedSegments,
    totalFareInr: verifiedSubtotalInr,
    quoteToken: signJourneyQuote(updatedSegments, 15),
  };

  const alternatives = !allAvailable
    ? options.filter((o) => o.id !== chosen.id).slice(0, 3)
    : [];

  const revRow = await prisma.appSetting
    .findUnique({ where: { key: "revenue_config" } })
    .catch(() => null);
  const revCfg =
    (revRow?.value as { convenienceFeeInr?: number; gstPct?: number } | null) || {};
  const pricing = computeProposalPricing({
    subtotalInr: verifiedSubtotalInr,
    convenienceFeeInr: Number(revCfg.convenienceFeeInr ?? 49),
    gstPct: Number(revCfg.gstPct ?? 5),
  });

  await prisma.availabilityCheck.create({
    data: {
      tripRequestId: id,
      selectedOptionId: chosen.id,
      allAvailable,
      priceChanged,
      previousSubtotalInr,
      verifiedSubtotalInr,
      segmentResultsJson: segResults as unknown as Prisma.InputJsonValue,
      alternativesJson: alternatives as unknown as Prisma.InputJsonValue,
    },
  });

  if (!allAvailable) {
    await prisma.tripRequest.update({
      where: { id },
      data: { lifecycleState: "OPTIONS_AVAILABLE" },
    });
    return NextResponse.json({
      allAvailable: false,
      priceChanged,
      lifecycleState: "OPTIONS_AVAILABLE",
      segmentResults: segResults,
      alternatives,
      message:
        "One or more segments became unavailable during verification. TravelOne never silently substitutes a booking — select an alternative below.",
    });
  }

  // Create 15-minute ReservationHold with deterministic itinerary hash
  const itineraryHash = sha256Hex(
    JSON.stringify({
      optionId: updatedOption.id,
      subtotalInr: pricing.subtotalInr,
      totalPayableInr: pricing.totalPayableInr,
      segments: updatedSegments.map((s) => ({
        o: s.segmentOrder,
        m: s.mode,
        p: s.providerName,
        d: s.scheduledDepartAt,
        f: s.fareInr,
      })),
    })
  );

  // Release any prior active holds on this trip request
  await prisma.reservationHold.updateMany({
    where: { tripRequestId: id, status: "active" },
    data: { status: "released" },
  });

  const hold = await prisma.reservationHold.create({
    data: {
      holdCode: generateRecordCode("HLD"),
      tripRequestId: id,
      userId: user.id,
      optionId: updatedOption.id,
      quoteToken: updatedOption.quoteToken!,
      itineraryHash,
      subtotalInr: pricing.subtotalInr,
      taxesAndFeesInr: pricing.convenienceFeeInr + pricing.gstAmountInr,
      totalPayableInr: pricing.totalPayableInr,
      status: "active",
      expiresAt: new Date(Date.now() + 15 * 60_000),
    },
  });

  await prisma.tripRequest.update({
    where: { id },
    data: {
      lifecycleState: "AWAITING_USER_APPROVAL",
      selectedOptionId: updatedOption.id,
      selectedOptionJson: updatedOption as unknown as Prisma.InputJsonValue,
    },
  });

  return NextResponse.json({
    allAvailable: true,
    priceChanged,
    previousSubtotalInr,
    verifiedSubtotalInr,
    lifecycleState: "AWAITING_USER_APPROVAL",
    segmentResults: segResults,
    verifiedOption: updatedOption,
    pricing,
    hold: {
      id: hold.id,
      holdCode: hold.holdCode,
      itineraryHash: hold.itineraryHash,
      expiresAt: hold.expiresAt,
    },
    freshApprovalNotice: priceChanged
      ? `Fare changed from ₹${previousSubtotalInr} to ₹${verifiedSubtotalInr} during live verification. Please review and approve the updated total.`
      : null,
  });
}
