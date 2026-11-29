import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { generateRecordCode } from "@/lib/format";
import { logAudit } from "@/lib/audit";
import { executeGatewayRefund } from "@/lib/payments/gateway";

const refundSchema = z.object({
  reason: z.string().max(300).optional(),
  overrideAmountInr: z.coerce.number().min(0).optional(), // Admin only
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const parsed = await parseJsonBody(req, refundSchema);
  if (parsed.error) return parsed.error;

  const isAdmin = user.role === "super_admin" || user.role === "administrator";

  // Atomically inspect & claim the unsettled CancellationRecord inside a transaction
  const claim = await prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id },
      include: {
        cancellations: {
          where: { status: "cancelled" },
          orderBy: { createdAt: "desc" },
        },
        refunds: true,
        payments: { orderBy: { createdAt: "desc" } },
      },
    });
    if (!booking) return { error: "Booking not found", status: 404 as const };
    if (!isElevatedRole(user.role) && booking.userId !== user.id) {
      return { error: "Forbidden", status: 403 as const };
    }

    const alreadyRefunded = booking.refunds.reduce((s, r) => s + Number(r.amountInr), 0);
    const totalPaid = Number(booking.totalPayableInr);
    const maxRemaining = Math.max(0, totalPaid - alreadyRefunded);
    if (maxRemaining <= 0) {
      return { error: "Booking has already been fully refunded.", status: 409 as const };
    }

    const unsettledCancel = booking.cancellations[0];
    if (!unsettledCancel && !isAdmin) {
      return {
        error: "No unsettled cancellation found for this booking. Cancel first or wait for existing refund.",
        status: 409 as const,
      };
    }

    if (unsettledCancel) {
      const locked = await tx.cancellationRecord.updateMany({
        where: { id: unsettledCancel.id, status: "cancelled" },
        data: { status: "refund_pending" },
      });
      if (locked.count === 0) {
        return { error: "Refund is already being processed for this cancellation.", status: 409 as const };
      }
    }

    const nonRefundableFeeInr = unsettledCancel ? Number(unsettledCancel.nonRefundableInr) : 0;
    const computedEligible = unsettledCancel
      ? Math.min(maxRemaining, Number(unsettledCancel.eligibleRefundInr))
      : maxRemaining;
    const refundAmountInr =
      isAdmin && parsed.data.overrideAmountInr !== undefined
        ? Math.min(maxRemaining, parsed.data.overrideAmountInr)
        : computedEligible;

    return {
      ok: true as const,
      booking,
      unsettledCancel,
      alreadyRefunded,
      totalPaid,
      nonRefundableFeeInr,
      refundAmountInr,
    };
  });

  if ("error" in claim) {
    return NextResponse.json({ error: claim.error }, { status: claim.status });
  }

  const {
    booking,
    unsettledCancel,
    alreadyRefunded,
    totalPaid,
    nonRefundableFeeInr,
    refundAmountInr,
  } = claim;

  const refundIdemKey = unsettledCancel
    ? `rfd-cnl-${unsettledCancel.id}`
    : `rfd-admin-${booking.id}-${booking.refunds.length}`;

  const gwRefund = await executeGatewayRefund({
    gateway: booking.payments[0]?.gateway || "sandbox",
    gatewayPaymentId: booking.payments[0]?.gatewayPayId,
    amountInr: refundAmountInr,
    idempotencyKey: refundIdemKey,
  });

  if (gwRefund.status === "failed") {
    if (unsettledCancel) {
      await prisma.cancellationRecord.update({
        where: { id: unsettledCancel.id },
        data: { status: "cancelled" },
      });
    }
    return NextResponse.json(
      { error: "Gateway refund call failed. Cancellation remains eligible for retry." },
      { status: 502 }
    );
  }

  const isPartial = alreadyRefunded + refundAmountInr < totalPaid;
  const nextLifecycle = isPartial ? "PARTIALLY_REFUNDED" : "REFUNDED";

  const refund = await prisma.$transaction(async (tx) => {
    const created = await tx.refundRecord.create({
      data: {
        refundCode: generateRecordCode("RFD"),
        bookingId: booking.id,
        userId: booking.userId,
        gateway: gwRefund.gateway,
        gatewayRefundId: gwRefund.gatewayRefundId,
        amountInr: refundAmountInr,
        nonRefundableFeeInr,
        refundType: isPartial ? "partial" : "full",
        reason: parsed.data.reason || unsettledCancel?.reason || "Eligible cancellation refund",
        status: isPartial ? "partially_refunded" : "refunded",
      },
    });

    if (unsettledCancel) {
      await tx.cancellationRecord.update({
        where: { id: unsettledCancel.id },
        data: { status: "refunded" },
      });
    }

    await tx.booking.update({
      where: { id: booking.id },
      data: {
        status: isPartial ? booking.status : "refunded",
        lifecycleState: nextLifecycle,
      },
    });

    await tx.paymentTransaction.updateMany({
      where: { bookingId: booking.id },
      data: {
        status: "refunded",
        refundAmountInr: alreadyRefunded + refundAmountInr,
      },
    });

    await tx.bookingEvent.create({
      data: {
        bookingId: booking.id,
        lifecycleState: nextLifecycle,
        stageMessage: `${isPartial ? "Partial" : "Full"} refund of ₹${refundAmountInr} processed (non-refundable fees: ₹${nonRefundableFeeInr}).`,
      },
    });

    return created;
  });

  await logAudit({
    actorId: user.id,
    action: "BOOKING_REFUND",
    entityType: "Booking",
    entityId: booking.id,
    summary: `${refund.refundCode}: ${nextLifecycle} ₹${refundAmountInr}`,
  });

  return NextResponse.json(
    {
      refund: {
        ...refund,
        amountInr: Number(refund.amountInr),
        nonRefundableFeeInr: Number(refund.nonRefundableFeeInr),
      },
      lifecycleState: nextLifecycle,
    },
    { status: 201 }
  );
}
