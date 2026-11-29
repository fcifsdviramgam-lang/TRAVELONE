import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { randomTokenHex } from "@/lib/crypto";

const shareSchema = z.object({
  allowLiveLocation: z.boolean().default(false),
  expiresInHours: z.coerce.number().int().min(1).max(168).default(24),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const booking = await prisma.booking.findUnique({ where: { id } });
  if (!booking || booking.userId !== user.id) {
    return NextResponse.json({ error: "Booking not found" }, { status: 404 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = shareSchema.safeParse(body);
  const cfg = parsed.success ? parsed.data : { allowLiveLocation: false, expiresInHours: 24 };

  const token = randomTokenHex(16);
  const expiresAt = new Date(Date.now() + cfg.expiresInHours * 3600 * 1000);

  const link = await prisma.shareLink.create({
    data: {
      token,
      bookingId: id,
      createdByUserId: user.id,
      allowLiveLocation: cfg.allowLiveLocation,
      expiresAt,
    },
  });

  return NextResponse.json({ shareLink: link }, { status: 201 });
}

export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const { searchParams } = new URL(req.url);
  const linkId = searchParams.get("linkId");

  await prisma.shareLink.updateMany({
    where: {
      bookingId: id,
      createdByUserId: user.id,
      ...(linkId ? { id: linkId } : {}),
    },
    data: { revokedAt: new Date() },
  });

  return NextResponse.json({ ok: true });
}
