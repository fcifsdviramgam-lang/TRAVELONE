import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { signJourneyQuote } from "@/lib/booking/quote-signature";
import { TRANSPORT_MODES, type CompleteJourneyOption, type TransportMode } from "@/lib/providers/types";

const customizeSchema = z.object({
  optionId: z.string().min(1),
  customizeSegmentOrder: z.coerce.number().int().min(1).max(12).optional(),
  newMode: z.enum(["cab", "auto", "bike_taxi", "metro", "e_rickshaw", "shuttle", "walk"]).optional(),
});

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const tr = await prisma.tripRequest.findUnique({ where: { id } });
  if (!tr) return NextResponse.json({ error: "Trip request not found" }, { status: 404 });
  if (!isElevatedRole(user.role) && tr.userId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  return NextResponse.json({
    tripRequestId: tr.id,
    requestCode: tr.requestCode,
    lifecycleState: tr.lifecycleState,
    pickupAddress: tr.pickupAddress,
    destinationAddress: tr.destinationAddress,
    departureDate: tr.departureDate,
    options: tr.optionsJson,
    selectedOptionId: tr.selectedOptionId,
    selectedOption: tr.selectedOptionJson,
  });
}

/**
 * Allows customizing ONLY first_mile or last_mile local feeder segments.
 * Main intercity carrier segments & verified partner routes are strictly immutable.
 * First-mile changes shift pickup time BACKWARD to preserve fixed train/flight departures.
 */
export async function PATCH(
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

  const parsed = await parseJsonBody(req, customizeSchema);
  if (parsed.error) return parsed.error;

  const options = (tr.optionsJson as unknown as CompleteJourneyOption[]) || [];
  const targetIdx = options.findIndex((o) => o.id === parsed.data.optionId);
  if (targetIdx === -1) {
    return NextResponse.json({ error: "Option not found in trip request" }, { status: 404 });
  }

  let updatedOpt = { ...options[targetIdx] };
  if (parsed.data.customizeSegmentOrder && parsed.data.newMode) {
    const targetSeg = updatedOpt.segments.find(
      (s) => s.segmentOrder === parsed.data.customizeSegmentOrder
    );
    if (!targetSeg) {
      return NextResponse.json({ error: "Segment not found in option." }, { status: 404 });
    }

    // High #3 Fix: Block mutating main/transfer/partner segments
    if (
      (targetSeg.role !== "first_mile" && targetSeg.role !== "last_mile") ||
      Boolean(targetSeg.partnerRouteId)
    ) {
      return NextResponse.json(
        {
          error:
            "Only first-mile and last-mile feeder segments can be customized. Select a different journey option to change main transport.",
        },
        { status: 400 }
      );
    }

    const newMode = parsed.data.newMode as TransportMode;
    const meta = TRANSPORT_MODES[newMode];
    const pax = Math.max(1, tr.adults + tr.children + tr.seniors);
    const dist = Math.max(1, targetSeg.distanceKm || 4);
    const newDuration = Math.max(8, Math.round((dist / meta.avgSpeedKmh) * 60));
    const newFare =
      newMode === "walk"
        ? 0
        : newMode === "cab"
        ? Math.round((95 + dist * 19) * Math.max(1, Math.ceil(pax / 4)))
        : newMode === "metro"
        ? Math.round(Math.min(70, 20 + dist * 2.5) * pax)
        : newMode === "bike_taxi"
        ? Math.round((25 + dist * 8) * pax)
        : Math.round((35 + dist * 14) * Math.max(1, Math.ceil(pax / 3)));

    const sorted = [...updatedOpt.segments].sort((a, b) => a.segmentOrder - b.segmentOrder);
    const recalculated = sorted.map((seg, idx) => {
      if (seg.segmentOrder !== parsed.data.customizeSegmentOrder) return seg;

      // Keep main carrier departure fixed: shift first_mile pickup backward; shift last_mile arrival forward
      let scheduledDepartAt = seg.scheduledDepartAt;
      let scheduledArriveAt = seg.scheduledArriveAt;
      if (seg.role === "first_mile" && sorted[idx + 1]) {
        const nextDepartMs = Date.parse(sorted[idx + 1].scheduledDepartAt);
        const bufMs = (seg.transferBufferMin || 15) * 60_000;
        const arriveMs = nextDepartMs - bufMs;
        const departMs = arriveMs - newDuration * 60_000;
        scheduledDepartAt = new Date(departMs).toISOString();
        scheduledArriveAt = new Date(arriveMs).toISOString();
      } else {
        const departMs = Date.parse(seg.scheduledDepartAt);
        scheduledArriveAt = new Date(departMs + newDuration * 60_000).toISOString();
      }

      return {
        ...seg,
        mode: newMode,
        providerName: `${meta.shortLabel} (Customized — Sandbox Est.)`,
        isAc: newMode === "cab" || newMode === "metro" || newMode === "shuttle",
        durationMin: newDuration,
        scheduledDepartAt,
        scheduledArriveAt,
        fareInr: newFare,
        co2Kg: Math.round(dist * meta.co2KgPerKm * 100) / 100,
      };
    });

    const totalFareInr = recalculated.reduce((s, x) => s + x.fareInr, 0);
    const totalCarbonKg = Math.round(recalculated.reduce((s, x) => s + x.co2Kg, 0) * 100) / 100;
    const totalDurationMin = Math.max(
      10,
      Math.round(
        (Date.parse(recalculated[recalculated.length - 1].scheduledArriveAt) -
          Date.parse(recalculated[0].scheduledDepartAt)) /
          60_000
      )
    );

    updatedOpt = {
      ...updatedOpt,
      segments: recalculated,
      departureAt: recalculated[0].scheduledDepartAt,
      arrivalAt: recalculated[recalculated.length - 1].scheduledArriveAt,
      totalDurationMin,
      totalFareInr,
      estimatedFareInr: totalFareInr,
      totalCarbonKg,
      modesUsed: Array.from(new Set(recalculated.map((s) => s.mode))),
      quoteToken: signJourneyQuote(recalculated, 20),
    };
    options[targetIdx] = updatedOpt;
  }

  await prisma.tripRequest.update({
    where: { id },
    data: {
      optionsJson: options as unknown as Prisma.InputJsonValue,
      selectedOptionId: updatedOpt.id,
      selectedOptionJson: updatedOpt as unknown as Prisma.InputJsonValue,
      lifecycleState: "OPTIONS_AVAILABLE",
    },
  });

  return NextResponse.json({
    selectedOption: updatedOpt,
    options,
  });
}
