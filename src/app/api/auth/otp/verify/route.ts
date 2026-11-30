import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/http";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { sha256Hex } from "@/lib/crypto";
import { isValidNormalizedPhone, mobileSignInEmail, normalizePhone } from "@/lib/phone";
import {
  createSessionForUser,
  createTwoFactorChallengeToken,
  setSessionCookie,
} from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { isMsg91Configured, verifyMobileOtp } from "@/lib/sms";

const verifySchema = z.object({
  phone: z.string().transform(normalizePhone).refine(isValidNormalizedPhone, "Enter a valid mobile number."),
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

  const now = new Date();

  const user = await prisma.user.findFirst({
    where: {
      phone,
      email: mobileSignInEmail(phone),
      authProvider: "mobile_otp",
      otpCodeHash: { not: null },
      otpExpiry: { gt: now },
      isActive: true,
    },
  });

  if (!user) {
    return NextResponse.json({ error: "Invalid or expired OTP." }, { status: 401 });
  }

  if (isMsg91Configured()) {
    const verification = await verifyMobileOtp({ phone, otp });
    if (verification === "unavailable") {
      return NextResponse.json(
        { error: "Mobile verification is temporarily unavailable. Please try again." },
        { status: 503 }
      );
    }
    if (verification !== "verified") {
      return NextResponse.json({ error: "Invalid or expired OTP." }, { status: 401 });
    }
  } else {
    // Local development keeps its existing one-time preview code. Production
    // can never verify a locally generated OTP when MSG91 is not configured.
    if (process.env.NODE_ENV === "production") {
      return NextResponse.json(
        { error: "Mobile verification is unavailable until the SMS provider is configured." },
        { status: 503 }
      );
    }
    const expectedHash = sha256Hex(`${phone}:${otp}`);
    if (user.otpCodeHash !== expectedHash) {
      return NextResponse.json({ error: "Invalid or expired OTP." }, { status: 401 });
    }
  }

  const consumed = await prisma.user.updateMany({
    where: {
      id: user.id,
      otpCodeHash: user.otpCodeHash,
      otpExpiry: { gt: new Date() },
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
