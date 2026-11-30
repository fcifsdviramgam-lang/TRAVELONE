import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/http";
import crypto from "crypto";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { sha256Hex } from "@/lib/crypto";
import { normalizePhone, isValidNormalizedPhone, mobileSignInEmail } from "@/lib/phone";
import { isMsg91Configured, sendMobileOtpSms } from "@/lib/sms";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const reqSchema = z.object({
  phone: z
    .string()
    .transform((s) => normalizePhone(s))
    .refine((s) => isValidNormalizedPhone(s), "Enter a valid 10-digit mobile number"),
});

export async function POST(req: Request) {
  const rl = await checkRateLimit(`otp-req:${getClientIp(req)}`, 6, 10 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many OTP requests. Please wait ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const parsed = await parseJsonBody(req, reqSchema);
  if (parsed.error) return parsed.error;

  const normalizedPhone = parsed.data.phone;
  const phoneRl = await checkRateLimit(
    `otp-req-phone:${sha256Hex(normalizedPhone)}`,
    3,
    10 * 60 * 1000
  );
  if (!phoneRl.allowed) {
    return NextResponse.json(
      { error: `Too many OTP requests for this number. Please wait ${phoneRl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const msg91Configured = isMsg91Configured();
  if (!msg91Configured && process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: "Mobile sign-in is unavailable until the SMS provider is configured." },
      { status: 503 }
    );
  }
  const otp = msg91Configured || process.env.NODE_ENV === "production"
    ? null
    : String(crypto.randomInt(100000, 999999));
  // MSG91 generates and verifies its own OTP. Store a random pending-challenge
  // marker so the app can enforce its own expiry and consume each login once.
  const challengeHash = otp
    ? sha256Hex(`${normalizedPhone}:${otp}`)
    : sha256Hex(`${normalizedPhone}:msg91:${crypto.randomBytes(32).toString("hex")}`);
  const otpExpiry = new Date(Date.now() + 10 * 60 * 1000);

  const identity = {
    email: mobileSignInEmail(normalizedPhone),
    phone: normalizedPhone,
    authProvider: "mobile_otp",
    isActive: true,
  };
  const challenge = { otpCodeHash: challengeHash, otpExpiry };
  let user = await prisma.user.findFirst({ where: identity, select: { id: true } });
  if (!user) {
    try {
      user = await prisma.user.create({
        data: {
          ...identity,
          ...challenge,
          fullName: `Traveler ${normalizedPhone.slice(-4)}`,
          role: "employee",
        },
        select: { id: true },
      });
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") throw err;
      user = await prisma.user.findFirst({ where: identity, select: { id: true } });
      if (!user) {
        return NextResponse.json(
          { error: "Mobile sign-in is unavailable for this number. Use your existing sign-in method." },
          { status: 409 }
        );
      }
    }
  }
  const pending = await prisma.user.updateMany({ where: { ...identity, id: user.id }, data: challenge });
  if (!pending.count) {
    return NextResponse.json({ error: "Mobile sign-in is unavailable for this number." }, { status: 409 });
  }

  const sms = await sendMobileOtpSms({ phone: normalizedPhone, otp: otp ?? "" });
  if (!sms.delivered && sms.mode !== "dev-preview") {
    await prisma.user.updateMany({
      where: { id: user.id, otpCodeHash: challengeHash },
      data: { otpCodeHash: null, otpExpiry: null },
    });
    return NextResponse.json(
      { error: "Could not send a verification code. Please try again later." },
      { status: 503 }
    );
  }

  return NextResponse.json({
    ok: true,
    normalizedPhone,
    message: sms.mode === "msg91"
      ? "Verification code sent. It is valid for 10 minutes."
      : "6-digit OTP issued (valid for 10 minutes).",
    ...(sms.mode === "dev-preview" && otp ? { devOtpPreview: otp } : {}),
  });
}
