import { NextResponse } from "next/server";
import QRCode from "qrcode";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";
import { generateJourneyIcsCalendar } from "@/lib/tickets/ics";
import { buildUberDeepLink } from "@/lib/format";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const booking = await prisma.booking.findUnique({
    where: { id },
    include: {
      segments: { orderBy: { segmentOrder: "asc" } },
      payments: { orderBy: { createdAt: "desc" } },
      user: { select: { fullName: true, email: true, phone: true } },
    },
  });

  if (!booking) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  if (!isElevatedRole(user.role) && booking.userId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Calendar (.ics) export mode
  if (new URL(req.url).searchParams.get("format") === "ics") {
    const ics = generateJourneyIcsCalendar({
      bookingCode: booking.bookingCode,
      origin: booking.originAddress,
      destination: booking.destinationAddress,
      segments: booking.segments,
    });
    return new NextResponse(ics, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="${booking.bookingCode}-itinerary.ics"`,
      },
    });
  }

  const tickets = await Promise.all(
    booking.segments.map(async (seg) => {
      const qrText = `TRAVELONE|${booking.bookingCode}|SEG${seg.segmentOrder}|${
        seg.providerBookingRef || seg.status
      }|${seg.fromName}->${seg.toName}`;
      const qrDataUrl = await QRCode.toDataURL(qrText, { width: 160, margin: 1 });
      return {
        segmentId: seg.id,
        segmentOrder: seg.segmentOrder,
        mode: seg.mode,
        providerName: seg.providerName,
        dataSource: seg.dataSource,
        providerBookingRef: seg.providerBookingRef,
        fromName: seg.fromName,
        toName: seg.toName,
        scheduledDepartAt: seg.scheduledDepartAt,
        scheduledArriveAt: seg.scheduledArriveAt,
        platformOrGate: seg.platformOrGate,
        fareInr: Number(seg.fareInr),
        cancellationPolicy: seg.cancellationPolicy,
        status: seg.status,
        qrDataUrl,
        mapsNavigationUrl: `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(
          seg.fromName
        )}&destination=${encodeURIComponent(seg.toName)}`,
        rideHandoffUrl: buildUberDeepLink(seg.toName),
        externalBookingUrl: seg.externalBookingUrl,
      };
    })
  );

  return NextResponse.json({
    masterItinerary: {
      bookingId: booking.id,
      bookingCode: booking.bookingCode,
      lifecycleState: booking.lifecycleState,
      originAddress: booking.originAddress,
      destinationAddress: booking.destinationAddress,
      connectionType: booking.connectionType,
      passengers: booking.passengersJson,
      totalPayableInr: Number(booking.totalPayableInr),
      payment: booking.payments[0]
        ? {
            transactionCode: booking.payments[0].transactionCode,
            method: booking.payments[0].method,
            status: booking.payments[0].status,
            amountInr: Number(booking.payments[0].amountInr),
          }
        : null,
      emergencyContacts: [
        { label: "National Emergency", number: "112" },
        { label: "Indian Railways (RailMadad)", number: "139" },
        { label: "Highway Assistance", number: "1033" },
        { label: "Women Helpline", number: "1091" },
      ],
      disclaimer:
        "This TravelOne Master Itinerary consolidates your multi-modal segments for convenience and does not replace official carrier-issued boarding passes or IRCTC/operator tickets. Sandbox tickets are simulated demonstration records.",
      tickets,
    },
  });
}
