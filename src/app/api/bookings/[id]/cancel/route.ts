import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { generateRecordCode } from "@/lib/format";
import { SandboxTransportAdapter } from "@/lib/providers/adapter";
import { logAudit } from "@/lib/audit";

const cancelSchema = z.object({
  reason: z.string().max(300).optional(),
  segmentIds: z.array(z.string().uuid()).optional(), // Omit for full booking cancellation
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const booking = await prisma.booking.findUnique({
    where: { id },
    include: { segments: { orderBy: { segmentOrder: "asc" } } },
  });
  if (!booking) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  if (!isElevatedRole(user.role) && booking.userId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (booking.lifecycleState === "TRIP_COMPLETED" || booking.status === "completed") {
    return NextResponse.json({ error: "Completed journeys cannot be cancelled." }, { status: 400 });
  }

  const parsed = await parseJsonBody(req, cancelSchema);
  if (parsed.error) return parsed.error;

  const targetSegments = parsed.data.segmentIds?.length
    ? booking.segments.filter((s) => parsed.data.segmentIds!.includes(s.id))
    : booking.segments.filter((s) => s.status !== "cancelled");

  if (targetSegments.length === 0) {
    return NextResponse.json({ error: "No active segments eligible for cancellation." }, { status: 400 });
  }

  let totalNonRefundable = 0;
  let totalEligibleRefund = 0;

  for (const seg of targetSegments) {
    const res = await SandboxTransportAdapter.cancelSegment({
      mode: seg.mode,
      fareInr: Number(seg.fareInr),
      providerBookingRef: seg.providerBookingRef,
    });
    totalNonRefundable += res.nonRefundableInr;
    totalEligibleRefund += res.eligibleRefundInr;

    await prisma.bookingSegment.update({
      where: { id: seg.id },
      data: { status: "cancelled" },
    });
    if (seg.partnerRouteId && seg.status === "confirmed") {
      await prisma.partnerRoute
        .update({
          where: { id: seg.partnerRouteId },
          data: { seatsAvailable: { increment: booking.passengerCount } },
        })
        .catch(() => {});
    }
  }

  const remainingActive = booking.segments.filter(
    (s) => s.status !== "cancelled" && !targetSegments.some((t) => t.id === s.id)
  ).length;
  const isFullCancel = remainingActive === 0;
  const nextLifecycle = isFullCancel ? "REFUND_PENDING" : "PARTIALLY_BOOKED";

  const cancellation = await prisma.cancellationRecord.create({
    data: {
      cancellationCode: generateRecordCode("CNL"),
      bookingId: booking.id,
      userId: user.id,
      scope: isFullCancel ? "full" : "segment",
      segmentIdsJson: targetSegments.map((s) => s.id),
      reason: parsed.data.reason || "Traveler requested cancellation",
      nonRefundableInr: totalNonRefundable,
      eligibleRefundInr: totalEligibleRefund,
      status: "cancelled",
    },
  });

  await prisma.$transaction([
    prisma.booking.update({
      where: { id: booking.id },
      data: {
        status: isFullCancel ? "cancelled" : booking.status,
        lifecycleState: nextLifecycle,
      },
    }),
    prisma.bookingEvent.create({
      data: {
        bookingId: booking.id,
        lifecycleState: nextLifecycle,
        stageMessage: `Cancelled ${targetSegments.length} segment(s). Eligible refund: ₹${totalEligibleRefund} (non-refundable fees: ₹${totalNonRefundable}).`,
      },
    }),
  ]);

  await logAudit({
    actorId: user.id,
    action: "BOOKING_CANCEL",
    entityType: "Booking",
    entityId: booking.id,
    summary: `${cancellation.cancellationCode}: cancelled ${targetSegments.length} seg(s), eligible refund ₹${totalEligibleRefund}`,
  });

  return NextResponse.json({
    cancellation: {
      ...cancellation,
      nonRefundableInr: Number(cancellation.nonRefundableInr),
      eligibleRefundInr: Number(cancellation.eligibleRefundInr),
    },
    lifecycleState: nextLifecycle,
  });
}
