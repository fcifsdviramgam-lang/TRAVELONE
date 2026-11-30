import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/http";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { sha256Hex } from "@/lib/crypto";
import { normalizePhone } from "@/lib/phone";
import {
  createSessionForUser,
  createTwoFactorChallengeToken,
  setSessionCookie,
} from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const verifySchema = z.object({
  phone: z.string().transform((s) => normalizePhone(s)),
  otp: z.string().regex(/^\d{6}$/, "Enter a valid 6-digit OTP"),
});

export async function POST(req: Request) {
  const rl = await checkRateLimit(`otp-ver:${getClientIp(req)}`, 10, 10 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many OTP attempts. Wait ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const parsed = await parseJsonBody(req, verifySchema);
  if (parsed.error) return parsed.error;

  const { phone, otp } = parsed.data;
  const phoneRl = await checkRateLimit(
    `otp-ver-phone:${sha256Hex(phone)}`,
    5,
    10 * 60 * 1000
  );
  if (!phoneRl.allowed) {
    return NextResponse.json(
      { error: `Too many OTP attempts for this number. Wait ${phoneRl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const expectedHash = sha256Hex(`${phone}:${otp}`);
  const now = new Date();

  const user = await prisma.user.findFirst({
    where: {
      phone,
      otpCodeHash: expectedHash,
      otpExpiry: { gt: now },
      isActive: true,
    },
  });

  if (!user) {
    return NextResponse.json({ error: "Invalid or expired OTP." }, { status: 401 });
  }

  const consumed = await prisma.user.updateMany({
    where: {
      id: user.id,
      otpCodeHash: expectedHash,
      otpExpiry: { gt: now },
      isActive: true,
    },
    data: { otpCodeHash: null, otpExpiry: null },
  });
  if (consumed.count !== 1) {
    return NextResponse.json({ error: "Invalid or expired OTP." }, { status: 401 });
  }

  // High #4 Fix: Never bypass TOTP 2FA on Mobile OTP login
  if (user.twoFactorEnabled && user.twoFactorSecretEnc) {
    const challengeToken = await createTwoFactorChallengeToken(user.id);
    return NextResponse.json({
      requiresTwoFactor: true,
      challengeToken,
    });
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { lastLoginAt: new Date() },
  });

  const token = await createSessionForUser(user.id, user.role, req.headers.get("user-agent"));
  await setSessionCookie(token);
  await logAudit({
    actorId: user.id,
    action: "LOGIN_OTP",
    entityType: "User",
    entityId: user.id,
    summary: `Signed in via Mobile OTP (${phone})`,
  });

  return NextResponse.json({ ok: true, requiresTwoFactor: false });
}
