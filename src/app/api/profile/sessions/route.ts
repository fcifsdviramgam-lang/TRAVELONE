import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const sessions = await prisma.userSession.findMany({
    where: {
      userId: user.id,
      revokedAt: null,
      expiresAt: { gt: new Date() },
    },
    select: {
      id: true,
      userAgent: true,
      createdAt: true,
      expiresAt: true,
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({
    sessions: sessions.map((s) => ({
      ...s,
      isCurrent: s.id === user.sessionId,
    })),
  });
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const sessionId = searchParams.get("id");

  if (sessionId) {
    await prisma.userSession.updateMany({
      where: { id: sessionId, userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  } else {
    // Revoke all other sessions except the current one
    await prisma.userSession.updateMany({
      where: {
        userId: user.id,
        revokedAt: null,
        ...(user.sessionId ? { id: { not: user.sessionId } } : {}),
      },
      data: { revokedAt: new Date() },
    });
  }

  return NextResponse.json({ ok: true });
}
