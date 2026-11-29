import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { assertModuleEnabled } from "@/lib/module-guard";
import { parseJsonBody } from "@/lib/http";
import { computeProposalPricing } from "@/lib/ai/auto-booker";
import { calculatePromoDiscount } from "@/lib/payments/gateway";
import type { CompleteJourneyOption } from "@/lib/providers/types";

const patchProposalSchema = z.object({
  selectOptionId: z.string().min(1).optional(),
  promoCode: z.string().max(40).optional().nullable(),
});

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const modErr = await assertModuleEnabled("ai");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const proposal = await prisma.aiBookingProposal.findUnique({ where: { id } });
  if (!proposal || proposal.userId !== user.id) {
    return NextResponse.json({ error: "AI booking proposal not found" }, { status: 404 });
  }
  if (proposal.status !== "pending_confirmation") {
    return NextResponse.json(
      { error: `Proposal is already "${proposal.status}".` },
      { status: 409 }
    );
  }
  if (proposal.expiresAt < new Date()) {
    await prisma.aiBookingProposal.update({ where: { id }, data: { status: "expired" } });
    return NextResponse.json(
      { error: "Fare hold expired. Please re-run AI Search for fresh availability." },
      { status: 410 }
    );
  }

  const parsed = await parseJsonBody(req, patchProposalSchema);
  if (parsed.error) return parsed.error;

  let selectedOption = proposal.selectedOptionJson as unknown as CompleteJourneyOption;
  let alternatives = (proposal.alternativesJson as unknown as CompleteJourneyOption[]) || [];

  if (parsed.data.selectOptionId && parsed.data.selectOptionId !== selectedOption.id) {
    const allOptions = [selectedOption, ...alternatives];
    const nextSel = allOptions.find((o) => o.id === parsed.data.selectOptionId);
    if (!nextSel) {
      return NextResponse.json({ error: "Selected journey option not found in proposal" }, { status: 400 });
    }
    alternatives = allOptions.filter((o) => o.id !== nextSel.id);
    selectedOption = nextSel;
  }

  const revRow = await prisma.appSetting
    .findUnique({ where: { key: "revenue_config" } })
    .catch(() => null);
  const revCfg =
    (revRow?.value as { convenienceFeeInr?: number; gstPct?: number } | null) || {};

  // Preview promo discount if provided
  let discountInr = 0;
  let validPromo: string | null = null;
  let promoMessage: string | null = null;
  const promoInput =
    parsed.data.promoCode !== undefined ? parsed.data.promoCode : proposal.promoCode;

  if (promoInput && promoInput.trim()) {
    const code = promoInput.trim().toUpperCase();
    const promo = await prisma.promoCode.findUnique({ where: { code } });
    if (
      promo &&
      promo.isActive &&
      promo.usedCount < promo.usageLimit &&
      (!promo.expiresAt || promo.expiresAt > new Date())
    ) {
      discountInr = calculatePromoDiscount({
        subtotalInr: selectedOption.totalFareInr,
        discountType: promo.discountType,
        discountValue: Number(promo.discountValue),
        maxDiscountInr: Number(promo.maxDiscountInr),
        minOrderInr: Number(promo.minOrderInr),
      });
      if (discountInr > 0) {
        validPromo = code;
        promoMessage = `Applied ${code}: saved ₹${discountInr}.`;
      } else {
        promoMessage = `Minimum order of ₹${Number(promo.minOrderInr)} required for ${code}.`;
      }
    } else {
      promoMessage = `Promo code "${code}" is invalid or expired.`;
    }
  }

  const pricing = computeProposalPricing({
    subtotalInr: selectedOption.totalFareInr,
    convenienceFeeInr: Number(revCfg.convenienceFeeInr ?? 49),
    gstPct: Number(revCfg.gstPct ?? 5),
    discountInr,
  });

  await prisma.aiBookingProposal.update({
    where: { id },
    data: {
      selectedOptionJson: selectedOption as unknown as Prisma.InputJsonValue,
      alternativesJson: alternatives as unknown as Prisma.InputJsonValue,
      quoteToken: selectedOption.quoteToken || proposal.quoteToken,
      subtotalInr: pricing.subtotalInr,
      convenienceFeeInr: pricing.convenienceFeeInr,
      gstAmountInr: pricing.gstAmountInr,
      discountInr: pricing.discountInr,
      totalPayableInr: pricing.totalPayableInr,
      promoCode: validPromo,
    },
  });

  return NextResponse.json({
    selectedOption,
    alternatives,
    pricing,
    promoCode: validPromo,
    promoMessage,
  });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const modErr = await assertModuleEnabled("ai");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  await prisma.aiBookingProposal.updateMany({
    where: { id, userId: user.id, status: "pending_confirmation" },
    data: { status: "cancelled" },
  });
  return NextResponse.json({ ok: true });
}
