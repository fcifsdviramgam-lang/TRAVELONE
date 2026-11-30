import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { generateRecordCode } from "@/lib/format";
import { enrichItinerary, runAvailabilityVerificationAgent } from "@/lib/ai/orchestrator";
import { verifyJourneyQuote } from "@/lib/booking/quote-signature";
import { productionBookingDisabledResponse } from "@/lib/booking/execution-policy";
import { logAudit } from "@/lib/audit";
import type { CompleteJourneyOption } from "@/lib/providers/types";

const confirmBookingSchema = z.object({
  tripRequestId: z.string().uuid(),
  optionId: z.string().min(1),
  quoteToken: z.string().min(10),
  explicitUserAuthorization: z.literal(true),
  approvedMaxPayableInr: z.coerce.number().positive(),
  idempotencyKey: z.string().min(8).max(80),
  assistedExternalRefs: z.record(z.string(), z.string().max(60)).optional(),
  passengers: z
    .array(
      z.object({
        fullName: z.string().min(2).max(120),
        ageCategory: z.enum(["adult", "child", "senior", "infant"]).default("adult"),
        phone: z.string().max(24).optional(),
        seatPreference: z.string().max(40).optional(),
      })
    )
    .min(1)
    .max(20),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const bookingDisabled = productionBookingDisabledResponse();
  if (bookingDisabled) return bookingDisabled;

  const parsed = await parseJsonBody(req, confirmBookingSchema);
  if (parsed.error) return parsed.error;
  const d = parsed.data;

  const existingBooking = await prisma.booking.findFirst({
    where: { idempotencyKey: d.idempotencyKey, userId: user.id },
    include: { segments: { orderBy: { segmentOrder: "asc" } } },
  });
  if (existingBooking) {
    return NextResponse.json({
      idempotentReplay: true,
      booking: existingBooking,
      message: "Returned existing booking for this idempotency key (duplicate booking prevented).",
    });
  }

  const reqRecord = await prisma.tripRequest.findUnique({ where: { id: d.tripRequestId } });
  if (!reqRecord) {
    return NextResponse.json({ error: "Trip request not found" }, { status: 404 });
  }
  if (!isElevatedRole(user.role) && reqRecord.userId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rawOptions = Array.isArray(reqRecord.optionsJson)
    ? (reqRecord.optionsJson as unknown as CompleteJourneyOption[])
    : [];
  const selected = rawOptions.find((o) => o.id === d.optionId);
  if (!selected) {
    return NextResponse.json({ error: "Selected itinerary option not found." }, { status: 404 });
  }

  const sig = verifyJourneyQuote(selected.segments, d.quoteToken);
  if (!sig.valid) {
    return NextResponse.json(
      { error: sig.reason || "Quote signature expired or invalid. Please re-quote." },
      { status: 409 }
    );
  }

  const revalidation = await runAvailabilityVerificationAgent(selected, d.passengers.length);
  if (!revalidation.allAvailable) {
    return NextResponse.json(
      { error: "Availability changed — one or more segments are no longer available.", revalidation },
      { status: 409 }
    );
  }

  const enriched = enrichItinerary(selected);
  const finalTotalInr = enriched.priceBreakdown.totalJourneyCostInr;

  if (finalTotalInr > d.approvedMaxPayableInr) {
    return NextResponse.json(
      {
        error: `Verified fare (₹${finalTotalInr}) exceeds your approved maximum (₹${d.approvedMaxPayableInr}). Fresh approval is required.`,
        requiresFreshApproval: true,
        verifiedTotalInr: finalTotalInr,
      },
      { status: 409 }
    );
  }

  const bookingMode = enriched.overallBookingMode;
  const bookingCode = generateRecordCode("BK");

  const initialStatus =
    bookingMode === "info_only"
      ? "info_only_plan"
      : bookingMode === "assisted"
      ? "pending_provider_confirmation"
      : "confirmed";

  const booking = await prisma.booking.create({
    data: {
      bookingCode,
      userId: user.id,
      tripRequestId: reqRecord.id,
      idempotencyKey: d.idempotencyKey,
      originAddress: reqRecord.pickupAddress,
      destinationAddress: reqRecord.destinationAddress,
      journeyCategory: selected.category,
      connectionType: selected.connectionType,
      passengerCount: d.passengers.length,
      passengersJson: d.passengers as unknown as object,
      subtotalInr: enriched.priceBreakdown.confirmedFareInr + enriched.priceBreakdown.estimatedFareInr,
      taxesAndFeesInr: enriched.priceBreakdown.taxesInr + enriched.priceBreakdown.convenienceFeeInr,
      totalPayableInr: finalTotalInr,
      totalDurationMin: selected.totalDurationMin,
      totalCarbonKg: selected.totalCarbonKg,
      status: initialStatus,
      lifecycleState:
        bookingMode === "automatic" ? "BOOKING_CONFIRMED" : "PENDING_EXTERNAL_CONFIRMATION",
      segments: {
        create: selected.segments.map((seg, idx) => {
          const sm = enriched.segmentModes[idx];
          const externalRef = d.assistedExternalRefs?.[String(seg.segmentOrder)] || null;
          return {
            segmentOrder: seg.segmentOrder,
            mode: seg.mode,
            providerName: seg.providerName,
            dataSource: seg.dataSource,
            providerBookingRef: externalRef,
            externalBookingUrl: sm?.officialBookingUrl || seg.externalBookingUrl || null,
            fromName: seg.fromName,
            toName: seg.toName,
            fromLat: seg.fromLat,
            fromLng: seg.fromLng,
            toLat: seg.toLat,
            toLng: seg.toLng,
            scheduledDepartAt: new Date(seg.scheduledDepartAt),
            scheduledArriveAt: new Date(seg.scheduledArriveAt),
            platformOrGate: seg.platformOrGate || null,
            fareInr: seg.fareInr,
            cancellationPolicy: seg.cancellationPolicy,
            status:
              sm?.bookingMode === "automatic"
                ? "confirmed"
                : externalRef
                ? "confirmed"
                : sm?.bookingMode === "assisted"
                ? "external_required"
                : "pending",
          };
        }),
      },
    },
    include: { segments: { orderBy: { segmentOrder: "asc" } } },
  });

  await logAudit({
    actorId: user.id,
    action: "BOOKING_CONFIRM_V18",
    entityType: "Booking",
    entityId: booking.id,
    summary: `${bookingCode} (${bookingMode}) ₹${finalTotalInr} — ${reqRecord.pickupAddress} to ${reqRecord.destinationAddress}`,
  });

  return NextResponse.json(
    {
      booking,
      bookingMode,
      travelOneBookedAllSegments: bookingMode === "automatic",
      assistedLinks: enriched.segmentModes.filter((s) => s.bookingMode !== "automatic"),
      disclaimer:
        bookingMode === "info_only"
          ? "TravelOne has saved this itinerary as an informational plan only and has NOT booked tickets with external providers."
          : bookingMode === "assisted"
          ? "One or more legs require completing booking on the official provider website using the provided Assisted Booking links."
          : "All segments confirmed via authorized provider integration.",
    },
    { status: 201 }
  );
}
