import { encryptSecret } from "@/lib/crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";

const paxSchema = z.object({
  fullName: z.string().min(2).max(120),
  ageCategory: z.enum(["adult", "child", "senior", "infant"]).default("adult"),
  gender: z.string().max(20).optional(),
  idType: z.string().max(40).optional(),
  idLast4: z.string().max(8).optional(),
  idNumber: z.string().max(40).optional(),
  accessibilityNeeds: z.string().max(120).optional(),
  seatPreference: z.string().max(50).optional(),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const passengers = await prisma.savedPassenger.findMany({
    where: { userId: user.id },
    select: {
      id: true,
      fullName: true,
      ageCategory: true,
      gender: true,
      idType: true,
      idLast4: true,
      accessibilityNeeds: true,
      seatPreference: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ passengers });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json();
  const parsed = paxSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid passenger details" }, { status: 400 });

  const { idNumber, ...rest } = parsed.data;
  const encryptedIdEnc = idNumber?.trim() ? encryptSecret(idNumber.trim()) : null;
  const derivedLast4 = idNumber?.trim() ? idNumber.trim().slice(-4) : rest.idLast4 || null;
  const passenger = await prisma.savedPassenger.create({
    data: {
      userId: user.id,
      ...rest,
      idLast4: derivedLast4,
      encryptedIdEnc,
    },
    select: {
      id: true,
      fullName: true,
      ageCategory: true,
      idType: true,
      idLast4: true,
      accessibilityNeeds: true,
      seatPreference: true,
    },
  });
  return NextResponse.json({ passenger }, { status: 201 });
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "ID required" }, { status: 400 });
  await prisma.savedPassenger.deleteMany({ where: { id, userId: user.id } });
  return NextResponse.json({ ok: true });
}
