import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";

const TERMINAL_STATES = new Set([
  "BOOKING_CONFIRMED",
  "BOOKING_FAILED",
  "PARTIALLY_REFUNDED",
  "REFUNDED",
  "CANCELLED",
  "TRIP_COMPLETED",
]);

async function loadBookingSnapshot(id: string) {
  const booking = await prisma.booking.findUnique({
    where: { id },
    include: {
      segments: { orderBy: { segmentOrder: "asc" } },
      events: { orderBy: { createdAt: "asc" } },
      attempts: { orderBy: { createdAt: "asc" } },
      refunds: { orderBy: { createdAt: "desc" } },
    },
  });
  if (!booking) return null;
  return {
    userId: booking.userId,
    payload: {
      bookingId: booking.id,
      bookingCode: booking.bookingCode,
      status: booking.status,
      lifecycleState: booking.lifecycleState,
      disruptionAlert: booking.disruptionAlert,
      segments: booking.segments.map((s) => ({
        id: s.id,
        segmentOrder: s.segmentOrder,
        mode: s.mode,
        providerName: s.providerName,
        providerBookingRef: s.providerBookingRef,
        status: s.status,
        delayMinutes: s.delayMinutes,
        fareInr: Number(s.fareInr),
      })),
      events: booking.events,
      attempts: booking.attempts,
      refunds: booking.refunds.map((r) => ({
        ...r,
        amountInr: Number(r.amountInr),
        nonRefundableFeeInr: Number(r.nonRefundableFeeInr),
      })),
    },
  };
}

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const initial = await loadBookingSnapshot(id);
  if (!initial) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  if (!isElevatedRole(user.role) && initial.userId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Real controlled Server-Sent Events stream (emits updates up to 15s or until terminal state)
  if (new URL(req.url).searchParams.get("stream") === "true") {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        let lastEventCount = -1;
        for (let tick = 0; tick < 15; tick++) {
          const snap = tick === 0 ? initial : await loadBookingSnapshot(id);
          if (!snap) break;
          if (snap.payload.events.length !== lastEventCount || tick === 0) {
            lastEventCount = snap.payload.events.length;
            controller.enqueue(
              encoder.encode(`event: status\ndata: ${JSON.stringify(snap.payload)}\n\n`)
            );
          }
          if (TERMINAL_STATES.has(snap.payload.lifecycleState)) {
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
        controller.enqueue(encoder.encode("event: done\ndata: {}\n\n"));
        controller.close();
      },
    });
    return new NextResponse(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  }

  return NextResponse.json(initial.payload);
}
