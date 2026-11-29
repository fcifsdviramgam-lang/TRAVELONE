import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { assertModuleEnabled } from "@/lib/module-guard";
import { parseJsonBody } from "@/lib/http";
import { generateRecordCode } from "@/lib/format";
import { searchAvailableBookingsForTrip } from "@/lib/ai/auto-booker";
import { logAudit } from "@/lib/audit";

const searchReqSchema = z.object({
  tripId: z.string().uuid().optional().nullable(),
  origin: z.string().min(2).max(160).optional(),
  destination: z.string().min(2).max(160).optional(),
  travelDate: z.string().min(8).optional(),
  departureTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  budgetInr: z.coerce.number().min(0).optional(),
  preferredMode: z.string().max(40).optional(),
  adults: z.coerce.number().int().min(0).max(20).optional(),
  children: z.coerce.number().int().min(0).max(15).optional(),
  seniors: z.coerce.number().int().min(0).max(15).optional(),
  luggage: z.enum(["light", "medium", "heavy"]).optional(),
  avoidFlights: z.boolean().optional(),
  accessibleOnly: z.boolean().optional(),
  maxTransfers: z.coerce.number().int().min(0).max(6).optional(),
});

export async function POST(req: Request) {
  const modErr = await assertModuleEnabled("ai");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "ai:use")) {
    return NextResponse.json({ error: "AI Booking Agent not permitted for your role" }, { status: 403 });
  }

  const parsed = await parseJsonBody(req, searchReqSchema);
  if (parsed.error) return parsed.error;
  const d = parsed.data;

  // Resolve trip context if user selected an existing Trip
  let origin = d.origin?.trim() || "";
  let destination = d.destination?.trim() || "";
  let travelDate = d.travelDate || new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  let budgetInr = d.budgetInr;
  let preferredMode = d.preferredMode;
  let linkedTripId: string | null = null;
  let prefillPassengers: { fullName: string; ageCategory: "adult" | "child" | "senior" | "infant" }[] = [];

  if (d.tripId) {
    const trip = await prisma.trip.findUnique({
      where: { id: d.tripId },
      include: {
        owner: { select: { fullName: true } },
        members: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!trip || trip.deletedAt) {
      return NextResponse.json({ error: "Selected trip was not found." }, { status: 404 });
    }
    if (!isElevatedRole(user.role) && trip.ownerId !== user.id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
    linkedTripId = trip.id;
    origin = origin || trip.origin;
    destination = destination || trip.destination;
    travelDate = d.travelDate || trip.startDate.toISOString().slice(0, 10);
    budgetInr = budgetInr ?? (Number(trip.budgetInr) > 0 ? Number(trip.budgetInr) : undefined);
    preferredMode = preferredMode || trip.mode;
    if (trip.members.length > 0) {
      prefillPassengers = trip.members.map((m) => ({
        fullName: m.name,
        ageCategory: "adult",
      }));
    } else {
      prefillPassengers = [{ fullName: trip.owner.fullName, ageCategory: "adult" }];
    }
  }

  if (!origin || !destination) {
    return NextResponse.json(
      { error: "Please select a Trip or provide both Origin and Destination." },
      { status: 400 }
    );
  }

  // Fallback to saved passengers or current user name
  if (prefillPassengers.length === 0) {
    const savedPax = await prisma.savedPassenger.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "asc" },
      take: 6,
    });
    const requestedCount = Math.max(
      1,
      (d.adults ?? 1) + (d.children ?? 0) + (d.seniors ?? 0)
    );
    for (let i = 0; i < requestedCount; i++) {
      const sp = savedPax[i];
      prefillPassengers.push({
        fullName: sp?.fullName || (i === 0 ? user.fullName : `Traveler ${i + 1}`),
        ageCategory:
          sp?.ageCategory && ["adult", "child", "senior", "infant"].includes(sp.ageCategory)
            ? (sp.ageCategory as "adult" | "child" | "senior" | "infant")
            : "adult",
      });
    }
  }

  const totalAdults = d.adults ?? prefillPassengers.filter((p) => p.ageCategory === "adult").length;
  const totalChildren = d.children ?? prefillPassengers.filter((p) => p.ageCategory === "child").length;
  const totalSeniors = d.seniors ?? prefillPassengers.filter((p) => p.ageCategory === "senior").length;

  const result = await searchAvailableBookingsForTrip({
    origin,
    destination,
    travelDate,
    departureTime: d.departureTime || "07:00",
    adults: totalAdults,
    children: totalChildren,
    seniors: totalSeniors,
    budgetInr,
    luggage: d.luggage || "medium",
    preferredMode,
    avoidFlights: d.avoidFlights,
    accessibleOnly: d.accessibleOnly,
    maxTransfers: d.maxTransfers,
  });

  // Create stateful 15-minute price-held AI Booking Proposal in PostgreSQL
  const expiresAt = new Date(Date.now() + 15 * 60_000);
  const proposal = await prisma.aiBookingProposal.create({
    data: {
      proposalCode: generateRecordCode("AIP"),
      userId: user.id,
      tripId: linkedTripId,
      origin,
      destination,
      travelDate,
      departureTime: d.departureTime || "07:00",
      passengerCount: prefillPassengers.length,
      passengersJson: prefillPassengers as unknown as Prisma.InputJsonValue,
      selectedOptionJson: result.recommended as unknown as Prisma.InputJsonValue,
      alternativesJson: result.alternatives as unknown as Prisma.InputJsonValue,
      quoteToken: result.recommended.quoteToken || "",
      subtotalInr: result.pricing.subtotalInr,
      convenienceFeeInr: result.pricing.convenienceFeeInr,
      gstAmountInr: result.pricing.gstAmountInr,
      discountInr: 0,
      totalPayableInr: result.pricing.totalPayableInr,
      availabilitySummary: result.availabilitySummary,
      aiRationale: result.aiRationale,
      status: "pending_confirmation",
      expiresAt,
    },
  });

  await logAudit({
    actorId: user.id,
    action: "AI_BOOKING_SEARCH",
    entityType: "AiBookingProposal",
    entityId: proposal.id,
    summary: `AI searched bookings for ${origin} → ${destination} (${proposal.proposalCode}, ₹${result.pricing.totalPayableInr})`,
  });

  return NextResponse.json(
    {
      proposal: {
        id: proposal.id,
        proposalCode: proposal.proposalCode,
        tripId: proposal.tripId,
        origin: proposal.origin,
        destination: proposal.destination,
        travelDate: proposal.travelDate,
        departureTime: proposal.departureTime,
        passengerCount: proposal.passengerCount,
        passengers: prefillPassengers,
        selectedOption: result.recommended,
        alternatives: result.alternatives,
        pricing: result.pricing,
        availabilityVerified: result.availabilityVerified,
        availabilitySummary: result.availabilitySummary,
        aiRationale: result.aiRationale,
        filtersRelaxed: result.filtersRelaxed,
        relaxedNotice: result.relaxedNotice,
        weather: result.weather,
        status: proposal.status,
        expiresAt: proposal.expiresAt,
      },
    },
    { status: 201 }
  );
}
