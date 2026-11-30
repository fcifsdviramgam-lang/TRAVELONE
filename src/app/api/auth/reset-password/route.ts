import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/http";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { sha256Hex } from "@/lib/crypto";
import { logAudit } from "@/lib/audit";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { newPasswordSchema } from "@/lib/password-policy";

const schema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/, "Invalid reset link."),
  newPassword: newPasswordSchema,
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
      isActive: true,
    },
    select: { id: true },
  });

  if (!user) {
    return NextResponse.json(
      { error: "Reset link is invalid or has expired. Please request a new one." },
      { status: 400 }
    );
  }

  const passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);

  const reset = await prisma.$transaction(async tx => {
    const now = new Date();
    const claimed = await tx.user.updateMany({
      where: { id: user.id, resetTokenHash: tokenHash, resetTokenExpiry: { gt: now }, isActive: true },
      data: {
        passwordHash,
        resetTokenHash: null,
        resetTokenExpiry: null,
      },
    });
    if (!claimed.count) return false;
    await tx.userSession.updateMany({
      where: { userId: user.id, revokedAt: null },
      data: { revokedAt: now },
    });
    return true;
  });
  if (!reset) {
    return NextResponse.json({ error: "Reset link is invalid or has expired. Please request a new one." }, { status: 400 });
  }

  await logAudit({
    actorId: user.id,
    action: "PASSWORD_RESET",
    entityType: "User",
    entityId: user.id,
    summary: "Reset password and revoked prior sessions",
  });

  return NextResponse.json({ ok: true });
}
