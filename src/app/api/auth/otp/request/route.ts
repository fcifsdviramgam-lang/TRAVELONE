import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/http";
import crypto from "crypto";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { sha256Hex } from "@/lib/crypto";
import { normalizePhone, isValidNormalizedPhone } from "@/lib/phone";
import { sendMobileOtpSms } from "@/lib/sms";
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
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: "Mobile sign-in is unavailable until an SMS delivery provider is integrated." },
      { status: 503 }
    );
  }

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

  const otp = String(crypto.randomInt(100000, 999999));
  const otpHash = sha256Hex(`${normalizedPhone}:${otp}`);
  const otpExpiry = new Date(Date.now() + 10 * 60 * 1000);

  let user = await prisma.user.findFirst({ where: { phone: normalizedPhone } });
  if (!user) {
    const syntheticEmail = `mobile_${normalizedPhone.replace(/\+/g, "")}@travelone.local`;
    user = await prisma.user.upsert({
      where: { email: syntheticEmail },
      update: { phone: normalizedPhone, otpCodeHash: otpHash, otpExpiry },
      create: {
        email: syntheticEmail,
        phone: normalizedPhone,
        fullName: `Traveler ${normalizedPhone.slice(-4)}`,
        authProvider: "mobile_otp",
        role: "employee",
        otpCodeHash: otpHash,
        otpExpiry,
      },
    });
  } else {
    if (!user.isActive) {
      return NextResponse.json({ error: "Account is disabled." }, { status: 403 });
    }
    await prisma.user.update({
      where: { id: user.id },
      data: { otpCodeHash: otpHash, otpExpiry },
    });
  }

  const sms = await sendMobileOtpSms({ phone: normalizedPhone, otp });

  return NextResponse.json({
    ok: true,
    normalizedPhone,
    message: "6-digit OTP issued (valid for 10 minutes).",
    ...(sms.mode === "dev-preview" ? { devOtpPreview: otp } : {}),
  });
}
