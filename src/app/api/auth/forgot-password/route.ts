import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { randomTokenHex, sha256Hex } from "@/lib/crypto";
import { sendPasswordResetEmail } from "@/lib/email";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const schema = z.object({
  email: z.string().email().toLowerCase(),
});

export async function POST(req: Request) {
  const rl = checkRateLimit(`forgot:${getClientIp(req)}`, 5, 15 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many reset requests. Please try again in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Please enter a valid email address." }, { status: 400 });
  }

  const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  let devResetUrl: string | undefined;

  if (user && user.isActive) {
    const rawToken = randomTokenHex(32);
    const tokenHash = sha256Hex(rawToken);
    const expiry = new Date(Date.now() + 30 * 60 * 1000);

    await prisma.user.update({
      where: { id: user.id },
      data: { resetTokenHash: tokenHash, resetTokenExpiry: expiry },
    });

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || process.env.RENDER_EXTERNAL_URL || "http://localhost:3000";
    const resetUrl = `${baseUrl.replace(/\/$/, "")}/reset-password?token=${rawToken}`;
    const delivery = await sendPasswordResetEmail({
      to: user.email,
      fullName: user.fullName,
      resetUrl,
    });

    // Only expose devResetUrl in non-production when email API key is absent
    if (!delivery.delivered && process.env.NODE_ENV !== "production") {
      devResetUrl = resetUrl;
    }
  }

  return NextResponse.json({
    message:
      "If an account exists for that email, password reset instructions have been issued (valid for 30 minutes).",
    ...(devResetUrl ? { devResetUrl } : {}),
  });
}
