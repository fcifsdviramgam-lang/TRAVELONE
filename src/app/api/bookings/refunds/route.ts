import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const whereOwner = isElevatedRole(user.role) ? {} : { userId: user.id };
  const [cancellations, refunds, cancellableBookings] = await Promise.all([
    prisma.cancellationRecord.findMany({
      where: whereOwner,
      include: {
        booking: {
          select: {
            id: true,
            bookingCode: true,
            originAddress: true,
            destinationAddress: true,
            lifecycleState: true,
            totalPayableInr: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 60,
    }),
    prisma.refundRecord.findMany({
      where: whereOwner,
      include: {
        booking: {
          select: {
            id: true,
            bookingCode: true,
            originAddress: true,
            destinationAddress: true,
            lifecycleState: true,
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 60,
    }),
    prisma.booking.findMany({
      where: {
        ...whereOwner,
        status: { in: ["confirmed", "active"] },
      },
      select: {
        id: true,
        bookingCode: true,
        originAddress: true,
        destinationAddress: true,
        totalPayableInr: true,
        lifecycleState: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
  ]);

  return NextResponse.json({
    cancellations: cancellations.map((c) => ({
      ...c,
      nonRefundableInr: Number(c.nonRefundableInr),
      eligibleRefundInr: Number(c.eligibleRefundInr),
      booking: { ...c.booking, totalPayableInr: Number(c.booking.totalPayableInr) },
    })),
    refunds: refunds.map((r) => ({
      ...r,
      amountInr: Number(r.amountInr),
      nonRefundableFeeInr: Number(r.nonRefundableFeeInr),
    })),
    cancellableBookings: cancellableBookings.map((b) => ({
      ...b,
      totalPayableInr: Number(b.totalPayableInr),
    })),
  });
}
