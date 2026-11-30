import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/http";
import crypto from "crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { sha256Hex } from "@/lib/crypto";
import { normalizePhone, isValidNormalizedPhone } from "@/lib/phone";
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

  let user = await prisma.user.findFirst({ where: { phone: normalizedPhone } });
  if (!user) {
    const syntheticEmail = `mobile_${normalizedPhone.replace(/\+/g, "")}@travelone.local`;
    user = await prisma.user.upsert({
      where: { email: syntheticEmail },
      update: { phone: normalizedPhone, otpCodeHash: challengeHash, otpExpiry },
      create: {
        email: syntheticEmail,
        phone: normalizedPhone,
        fullName: `Traveler ${normalizedPhone.slice(-4)}`,
        authProvider: "mobile_otp",
        role: "employee",
        otpCodeHash: challengeHash,
        otpExpiry,
      },
    });
  } else {
    if (!user.isActive) {
      return NextResponse.json({ error: "Account is disabled." }, { status: 403 });
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { otpCodeHash: challengeHash, otpExpiry },
    });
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
