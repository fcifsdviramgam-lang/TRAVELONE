import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/http";
import { authenticator } from "otplib";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  verifyTwoFactorChallengeToken,
  getAndClearPendingTwoFactorCookie,
  createSessionForUser,
  setSessionCookie,
} from "@/lib/auth";
import { decryptSecret } from "@/lib/crypto";
import { logAudit } from "@/lib/audit";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const schema = z.object({
  challengeToken: z.string().min(10).optional(),
  code: z.string().regex(/^\d{6}$/, "Enter a valid 6-digit code"),
});

export async function POST(req: Request) {
  const rl = await checkRateLimit(`2fa:${getClientIp(req)}`, 10, 10 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many 2FA attempts. Wait ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const parsed = await parseJsonBody(req, schema);
  if (parsed.error) return parsed.error;

  const tokenToVerify =
    parsed.data.challengeToken || (await getAndClearPendingTwoFactorCookie());
  if (!tokenToVerify) {
    return NextResponse.json({ error: "2FA session expired. Please sign in again." }, { status: 401 });
  }

  const userId = await verifyTwoFactorChallengeToken(tokenToVerify);
  if (!userId) {
    return NextResponse.json({ error: "2FA session expired. Please sign in again." }, { status: 401 });
  }

  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user || !user.isActive || !user.twoFactorSecretEnc) {
    return NextResponse.json({ error: "Invalid account state" }, { status: 401 });
  }

  const secret = decryptSecret(user.twoFactorSecretEnc);
  if (!authenticator.verify({ token: parsed.data.code, secret })) {
    return NextResponse.json({ error: "Invalid 6-digit authenticator code" }, { status: 401 });
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  const token = await createSessionForUser(user.id, user.role, req.headers.get("user-agent"));
  await setSessionCookie(token);
  await logAudit({
    actorId: user.id,
    action: "LOGIN_2FA",
    entityType: "User",
    entityId: user.id,
    summary: `Signed in with 2FA as ${user.email}`,
  });

  return NextResponse.json({ ok: true });
}
