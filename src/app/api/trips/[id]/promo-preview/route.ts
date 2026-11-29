import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { calculatePromoDiscount } from "@/lib/payments/gateway";

const previewSchema = z.object({
  holdId: z.string().uuid(),
  promoCode: z.string().min(1).max(40),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const parsed = await parseJsonBody(req, previewSchema);
  if (parsed.error) return parsed.error;

  const hold = await prisma.reservationHold.findUnique({ where: { id: parsed.data.holdId } });
  if (!hold || hold.tripRequestId !== id || hold.userId !== user.id) {
    return NextResponse.json({ error: "Active hold not found." }, { status: 404 });
  }

  const code = parsed.data.promoCode.trim().toUpperCase();
  const promo = await prisma.promoCode.findUnique({ where: { code } });
  if (
    !promo ||
    !promo.isActive ||
    promo.usedCount >= promo.usageLimit ||
    (promo.expiresAt && promo.expiresAt <= new Date())
  ) {
    return NextResponse.json({ error: `Promo code "${code}" is invalid or expired.` }, { status: 400 });
  }

  const subtotalInr = Number(hold.subtotalInr);
  const discountInr = calculatePromoDiscount({
    subtotalInr,
    discountType: promo.discountType,
    discountValue: Number(promo.discountValue),
    maxDiscountInr: Number(promo.maxDiscountInr),
    minOrderInr: Number(promo.minOrderInr),
  });

  if (discountInr <= 0) {
    return NextResponse.json(
      { error: `Minimum fare of ₹${Number(promo.minOrderInr)} required for ${code}.` },
      { status: 400 }
    );
  }

  const finalPayableInr = Math.max(0, Math.round(Number(hold.totalPayableInr) - discountInr));
  return NextResponse.json({
    valid: true,
    promoCode: code,
    discountInr,
    finalPayableInr,
    message: `Applied ${code}: saved ₹${discountInr}.`,
  });
}
