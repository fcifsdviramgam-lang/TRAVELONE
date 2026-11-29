import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";
import { evaluateConnectionDisruption } from "@/lib/disruption/engine";
import { createNotification } from "@/lib/notifications";
import { logAudit } from "@/lib/audit";

const disruptionSchema = z.object({
  bookingId: z.string().uuid(),
  segmentOrder: z.coerce.number().int().min(1),
  delayMinutes: z.coerce.number().int().min(0).max(600),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = disruptionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid disruption payload" }, { status: 400 });
  }

  const booking = await prisma.booking.findUnique({
    where: { id: parsed.data.bookingId },
    include: { segments: { orderBy: { segmentOrder: "asc" } } },
  });
  if (!booking) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  if (!isElevatedRole(user.role) && booking.userId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Persist reported delay on the segment
  const targetSeg = booking.segments.find((s) => s.segmentOrder === parsed.data.segmentOrder);
  if (targetSeg) {
    await prisma.bookingSegment.update({
      where: { id: targetSeg.id },
      data: { delayMinutes: parsed.data.delayMinutes },
    });
  }

  const assessment = evaluateConnectionDisruption({
    segments: booking.segments.map((s) => ({
      id: s.id,
      segmentOrder: s.segmentOrder,
      mode: s.mode,
      providerName: s.providerName,
      fromName: s.fromName,
      toName: s.toName,
      scheduledDepartAt: s.scheduledDepartAt.toISOString(),
      scheduledArriveAt: s.scheduledArriveAt.toISOString(),
      delayMinutes:
        s.segmentOrder === parsed.data.segmentOrder
          ? parsed.data.delayMinutes
          : s.delayMinutes,
      fareInr: Number(s.fareInr),
      cancellationPolicy: s.cancellationPolicy,
    })),
    delayedSegmentOrder: parsed.data.segmentOrder,
    delayMinutes: parsed.data.delayMinutes,
    finalDestination: booking.destinationAddress,
  });

  await prisma.booking.update({
    where: { id: booking.id },
    data: {
      disruptionAlert:
        assessment.riskLevel === "safe" ? null : assessment.explanation,
    },
  });

  if (assessment.riskLevel !== "safe") {
    await createNotification({
      userId: booking.userId,
      type: "trip",
      title: `Connection Alert on ${booking.bookingCode}`,
      message: assessment.explanation.slice(0, 180),
      linkUrl: `/live/${booking.id}`,
    });
  }

  await logAudit({
    actorId: user.id,
    action: "DISRUPTION_CHECK",
    entityType: "Booking",
    entityId: booking.id,
    summary: `Delay +${parsed.data.delayMinutes}m on Seg #${parsed.data.segmentOrder} -> ${assessment.riskLevel}`,
  });

  return NextResponse.json({ assessment });
}
