import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";

const addrSchema = z.object({
  label: z.string().min(2).max(40),
  address: z.string().min(3).max(240),
  city: z.string().min(2).max(80),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const addresses = await prisma.savedAddress.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
  });
  return NextResponse.json({ addresses });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json();
  const parsed = addrSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid address" }, { status: 400 });

  const address = await prisma.savedAddress.create({
    data: { userId: user.id, ...parsed.data },
  });
  return NextResponse.json({ address }, { status: 201 });
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "ID required" }, { status: 400 });
  await prisma.savedAddress.deleteMany({ where: { id, userId: user.id } });
  return NextResponse.json({ ok: true });
}
