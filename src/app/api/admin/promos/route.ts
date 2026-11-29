import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";

const createSchema = z.object({
  code: z.string().min(3).max(30).transform((s) => s.trim().toUpperCase()),
  description: z.string().min(3).max(160),
  discountType: z.enum(["percent", "flat"]).default("percent"),
  discountValue: z.coerce.number().positive(),
  maxDiscountInr: z.coerce.number().positive().default(500),
  minOrderInr: z.coerce.number().min(0).default(500),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const promos = await prisma.promoCode.findMany({ orderBy: { createdAt: "desc" } });
  return NextResponse.json({
    promos: promos.map((p) => ({
      ...p,
      discountValue: Number(p.discountValue),
      maxDiscountInr: Number(p.maxDiscountInr),
      minOrderInr: Number(p.minOrderInr),
    })),
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "settings:manage")) {
    return NextResponse.json({ error: "Admin role required" }, { status: 403 });
  }
  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid promo code" }, { status: 400 });

  const promo = await prisma.promoCode.create({ data: parsed.data });
  return NextResponse.json({ promo }, { status: 201 });
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "settings:manage")) {
    return NextResponse.json({ error: "Admin role required" }, { status: 403 });
  }
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "ID required" }, { status: 400 });
  await prisma.promoCode.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
