import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";
import { isValidBookingStatusTransition } from "@/lib/booking/validation";
import { logAudit } from "@/lib/audit";

const patchSchema = z.object({
  status: z.enum(["confirmed", "active", "completed", "cancelled", "refunded"]).optional(),
  segmentId: z.string().uuid().optional(),
  segmentStatus: z.enum(["confirmed", "active", "completed", "cancelled"]).optional(),
});

export async function GET(
  _req: Request,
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
      shareLinks: { where: { revokedAt: null }, orderBy: { createdAt: "desc" } },
    },
  });

  if (!booking) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  if (!isElevatedRole(user.role) && booking.userId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  return NextResponse.json({
    booking: {
      ...booking,
      subtotalInr: Number(booking.subtotalInr),
      taxesAndFeesInr: Number(booking.taxesAndFeesInr),
      discountInr: Number(booking.discountInr),
      totalPayableInr: Number(booking.totalPayableInr),
      segments: booking.segments.map((s) => ({ ...s, fareInr: Number(s.fareInr) })),
      payments: booking.payments.map((p) => ({
        ...p,
        amountInr: Number(p.amountInr),
        gstAmountInr: Number(p.gstAmountInr),
        refundAmountInr: Number(p.refundAmountInr),
      })),
    },
  });
}

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const booking = await prisma.booking.findUnique({
    where: { id },
    include: { segments: true, payments: true },
  });
  if (!booking) return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  const isAdmin = user.role === "super_admin" || user.role === "administrator";
  if (!isElevatedRole(user.role) && booking.userId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid update" }, { status: 400 });

  // IDOR Fix: strictly scope segment mutation to parent bookingId
  if (parsed.data.segmentId && parsed.data.segmentStatus) {
    const res = await prisma.bookingSegment.updateMany({
      where: { id: parsed.data.segmentId, bookingId: id },
      data: { status: parsed.data.segmentStatus },
    });
    if (res.count === 0) {
      return NextResponse.json({ error: "Segment not found in this booking" }, { status: 404 });
    }
    // Automatically advance parent booking status when segments become active/completed
    if (parsed.data.segmentStatus === "active" && booking.status === "confirmed") {
      await prisma.booking.update({ where: { id }, data: { status: "active" } });
    }
  }

  if (parsed.data.status) {
    if (!isValidBookingStatusTransition(booking.status, parsed.data.status, isAdmin)) {
      return NextResponse.json(
        {
          error: `Cannot transition booking from "${booking.status}" to "${parsed.data.status}".`,
        },
        { status: 400 }
      );
    }

    await prisma.$transaction(async (tx) => {
      await tx.booking.update({
        where: { id },
        data: { status: parsed.data.status },
      });

      if (parsed.data.status === "cancelled" || parsed.data.status === "refunded") {
        await tx.bookingSegment.updateMany({
          where: { bookingId: id, status: { in: ["confirmed", "pending"] } },
          data: { status: "cancelled" },
        });
        // Restore partner route seat inventory when a confirmed booking is cancelled
        if (booking.status === "confirmed") {
          for (const seg of booking.segments) {
            if (seg.partnerRouteId) {
              await tx.partnerRoute.update({
                where: { id: seg.partnerRouteId },
                data: { seatsAvailable: { increment: booking.passengerCount } },
              });
            }
          }
        }
        if (parsed.data.status === "refunded" && isAdmin) {
          await tx.paymentTransaction.updateMany({
            where: { bookingId: id, status: "captured" },
            data: { status: "refunded", refundAmountInr: booking.totalPayableInr },
          });
        }
      }
    });

    await logAudit({
      actorId: user.id,
      action: "BOOKING_UPDATE",
      entityType: "Booking",
      entityId: id,
      summary: `Booking ${booking.bookingCode} status changed: ${booking.status} -> ${parsed.data.status}`,
    });
  }

  return NextResponse.json({ ok: true });
}
