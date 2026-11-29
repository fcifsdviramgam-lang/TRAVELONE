import { assertModuleEnabled } from "@/lib/module-guard";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";

const createSchema = z.object({
  title: z.string().min(1).max(120).optional(),
});

const patchSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1).max(120),
});

export async function GET() {
  const modErr = await assertModuleEnabled("ai");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const conversations = await prisma.aiConversation.findMany({
    where: { userId: user.id },
    orderBy: { updatedAt: "desc" },
    take: 40,
  });

  return NextResponse.json({ conversations });
}

export async function POST(req: Request) {
  const modErr = await assertModuleEnabled("ai");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "ai:use")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = createSchema.safeParse(body);
  const conv = await prisma.aiConversation.create({
    data: {
      userId: user.id,
      title: parsed.success && parsed.data.title ? parsed.data.title : "New Trip Chat",
    },
  });

  return NextResponse.json({ conversation: conv }, { status: 201 });
}

export async function PATCH(req: Request) {
  const modErr = await assertModuleEnabled("ai");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid rename request" }, { status: 400 });

  await prisma.aiConversation.updateMany({
    where: { id: parsed.data.id, userId: user.id },
    data: { title: parsed.data.title.trim() },
  });

  return NextResponse.json({ ok: true });
}

export async function DELETE(req: Request) {
  const modErr = await assertModuleEnabled("ai");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "Conversation ID required" }, { status: 400 });

  await prisma.aiConversation.deleteMany({
    where: { id, userId: user.id },
  });
  return NextResponse.json({ ok: true });
}
