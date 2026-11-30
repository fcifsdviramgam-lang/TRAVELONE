import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/http";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { sha256Hex } from "@/lib/crypto";
import { logAudit } from "@/lib/audit";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const schema = z.object({
  token: z.string().min(20),
  newPassword: z.string().min(8, "New password must be at least 8 characters"),
});

export async function POST(req: Request) {
  const rl = await checkRateLimit(`reset-pw:${getClientIp(req)}`, 8, 15 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many password reset attempts. Please wait ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }
  const parsed = await parseJsonBody(req, schema);
  if (parsed.error) return parsed.error;

  const tokenHash = sha256Hex(parsed.data.token);
  const user = await prisma.user.findFirst({
    where: {
      resetTokenHash: tokenHash,
      resetTokenExpiry: { gt: new Date() },
    },
  });

  if (!user) {
    return NextResponse.json(
      { error: "Reset link is invalid or has expired. Please request a new one." },
      { status: 400 }
    );
  }

  const passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);

  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        resetTokenHash: null,
        resetTokenExpiry: null,
      },
    }),
    // Revoke all active sessions after password reset
    prisma.userSession.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);

  await logAudit({
    actorId: user.id,
    action: "PASSWORD_RESET",
    entityType: "User",
    entityId: user.id,
    summary: `Reset password and revoked prior sessions for ${user.email}`,
  });

  return NextResponse.json({ ok: true });
}
