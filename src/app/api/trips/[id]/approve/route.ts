import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { getClientIp } from "@/lib/rate-limit";
import { logAudit } from "@/lib/audit";
import { calculatePromoDiscount } from "@/lib/payments/gateway";

const approveSchema = z.object({
  holdId: z.string().uuid(),
  itineraryHash: z.string().min(16),
  promoCode: z.string().max(40).optional().nullable(),
  termsAccepted: z.boolean().refine((v) => v === true, {
    message: "You must explicitly accept the itinerary, fares, and cancellation terms.",
  }),
  passengers: z
    .array(
      z.object({
        fullName: z.string().min(2).max(120),
        ageCategory: z.enum(["adult", "child", "senior", "infant"]).default("adult"),
        seatPreference: z.string().max(40).optional(),
        accessibilityNeeds: z.string().max(120).optional(),
      })
    )
    .min(1)
    .max(20),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const parsed = await parseJsonBody(req, approveSchema);
  if (parsed.error) return parsed.error;
  const d = parsed.data;

  const hold = await prisma.reservationHold.findUnique({ where: { id: d.holdId } });
  if (!hold || hold.tripRequestId !== id || hold.userId !== user.id) {
    return NextResponse.json({ error: "Reservation hold not found for this trip." }, { status: 404 });
  }
  if (hold.status !== "active") {
    return NextResponse.json({ error: `Reservation hold is "${hold.status}".` }, { status: 409 });
  }
  if (hold.expiresAt < new Date()) {
    await prisma.reservationHold.update({ where: { id: hold.id }, data: { status: "expired" } });
    return NextResponse.json(
      { error: "Reservation hold expired. Please re-verify availability." },
      { status: 410 }
    );
  }
  if (hold.itineraryHash !== d.itineraryHash) {
    return NextResponse.json(
      { error: "Itinerary changed since verification. Please review and re-approve the updated quote." },
      { status: 409 }
    );
  }

  let discountInr = 0;
  let validPromo: string | null = null;
  if (d.promoCode?.trim()) {
    const code = d.promoCode.trim().toUpperCase();
    const promo = await prisma.promoCode.findUnique({ where: { code } });
    if (
      promo &&
      promo.isActive &&
      promo.usedCount < promo.usageLimit &&
      (!promo.expiresAt || promo.expiresAt > new Date())
    ) {
      discountInr = calculatePromoDiscount({
        subtotalInr: Number(hold.subtotalInr),
        discountType: promo.discountType,
        discountValue: Number(promo.discountValue),
        maxDiscountInr: Number(promo.maxDiscountInr),
        minOrderInr: Number(promo.minOrderInr),
      });
      if (discountInr > 0) validPromo = code;
    }
  }
  const approvedAmountInr = Math.max(0, Math.round(Number(hold.totalPayableInr) - discountInr));
  const priorCount = await prisma.userApproval.count({ where: { tripRequestId: id } });

  const [approval] = await prisma.$transaction([
    prisma.userApproval.create({
      data: {
        tripRequestId: id,
        userId: user.id,
        holdId: hold.id,
        itineraryVersion: priorCount + 1,
        itineraryHash: hold.itineraryHash,
        approvedAmountInr,
        discountInr,
        promoCode: validPromo,
        termsAccepted: true,
        passengersJson: d.passengers as unknown as Prisma.InputJsonValue,
        ipAddress: getClientIp(req),
      },
    }),
    prisma.reservationHold.update({
      where: { id: hold.id },
      data: { status: "approved" },
    }),
    prisma.tripRequest.update({
      where: { id },
      data: { lifecycleState: "AWAITING_PAYMENT" },
    }),
  ]);

  await logAudit({
    actorId: user.id,
    action: "USER_APPROVAL",
    entityType: "TripRequest",
    entityId: id,
    summary: `Approved v${approval.itineraryVersion} itinerary (₹${Number(approval.approvedAmountInr)}) for hold ${hold.holdCode}`,
  });

  return NextResponse.json(
    {
      approval: {
        id: approval.id,
        itineraryVersion: approval.itineraryVersion,
        approvedAmountInr: Number(approval.approvedAmountInr),
        approvedAt: approval.approvedAt,
      },
      lifecycleState: "AWAITING_PAYMENT",
    },
    { status: 201 }
  );
}
