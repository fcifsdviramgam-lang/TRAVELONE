import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const link = await prisma.shareLink.findUnique({
    where: { token },
    include: {
      booking: {
        include: {
          segments: { orderBy: { segmentOrder: "asc" } },
          user: { select: { fullName: true } },
        },
      },
    },
  });

  if (!link || link.revokedAt || link.expiresAt < new Date()) {
    return NextResponse.json(
      { error: "This shared itinerary link has expired or was revoked." },
      { status: 404 }
    );
  }

  return NextResponse.json({
    travelerName: link.booking.user.fullName,
    allowLiveLocation: link.allowLiveLocation,
    expiresAt: link.expiresAt,
    booking: {
      bookingCode: link.booking.bookingCode,
      originAddress: link.booking.originAddress,
      destinationAddress: link.booking.destinationAddress,
      status: link.booking.status,
      connectionType: link.booking.connectionType,
      disruptionAlert: link.booking.disruptionAlert,
      segments: link.booking.segments.map((s) => ({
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
    },
  });
}
