import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";
import { resolveHub } from "@/lib/providers/hubs";
import { fetchDestinationWeather } from "@/lib/weather";
import { evaluateConnectionDisruption } from "@/lib/disruption/engine";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  // Accepts either Booking ID, TripRequest ID, or Trip ID
  const booking = await prisma.booking.findFirst({
    where: {
      OR: [{ id }, { tripRequestId: id }, { tripId: id }],
    },
    include: {
      segments: { orderBy: { segmentOrder: "asc" } },
      events: { orderBy: { createdAt: "desc" }, take: 10 },
    },
    orderBy: { createdAt: "desc" },
  });

  if (!booking) {
    return NextResponse.json({ error: "No active booking found for this trip." }, { status: 404 });
  }
  if (!isElevatedRole(user.role) && booking.userId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const simulatedDelayMin = Number(new URL(req.url).searchParams.get("delayMinutes") || 0);
  const delayedSeg =
    booking.segments.find((s) => s.delayMinutes > 0) ||
    (simulatedDelayMin > 0 ? booking.segments[0] : null);

  const effectiveDelay =
    simulatedDelayMin > 0 ? simulatedDelayMin : delayedSeg?.delayMinutes || 0;

  const { hub: destHub } = resolveHub(booking.destinationAddress);
  const weather = await fetchDestinationWeather(destHub.city, destHub.lat, destHub.lng);

  let disruption = null;
  let proactivePrompt: string | null = null;
  if (delayedSeg && effectiveDelay > 0) {
    disruption = evaluateConnectionDisruption({
      segments: booking.segments.map((s) => ({
        id: s.id,
        segmentOrder: s.segmentOrder,
        mode: s.mode,
        providerName: s.providerName,
        fromName: s.fromName,
        toName: s.toName,
        scheduledDepartAt: s.scheduledDepartAt.toISOString(),
        scheduledArriveAt: s.scheduledArriveAt.toISOString(),
        delayMinutes: s.segmentOrder === delayedSeg.segmentOrder ? effectiveDelay : s.delayMinutes,
        fareInr: Number(s.fareInr),
        cancellationPolicy: s.cancellationPolicy,
      })),
      delayedSegmentOrder: delayedSeg.segmentOrder,
      delayMinutes: effectiveDelay,
      finalDestination: booking.destinationAddress,
    });
    proactivePrompt = `Your ${delayedSeg.mode} segment (#${delayedSeg.segmentOrder}) is delayed by ${effectiveDelay} minutes. ${
      disruption.affectedSegmentOrder
        ? `Your connecting Segment #${disruption.affectedSegmentOrder} may need to be rescheduled. Would you like to review and approve a revised connection?`
        : "Your final arrival time has shifted, with no downstream connection at risk."
    }`;
  }

  return NextResponse.json({
    bookingId: booking.id,
    bookingCode: booking.bookingCode,
    lifecycleState: booking.lifecycleState,
    weather,
    disruption,
    proactivePrompt,
    segments: booking.segments.map((s) => ({
      segmentOrder: s.segmentOrder,
      mode: s.mode,
      providerName: s.providerName,
      fromName: s.fromName,
      toName: s.toName,
      scheduledDepartAt: s.scheduledDepartAt,
      scheduledArriveAt: s.scheduledArriveAt,
      delayMinutes: s.delayMinutes,
      platformOrGate: s.platformOrGate,
      status: s.status,
    })),
    recentEvents: booking.events,
  });
}
