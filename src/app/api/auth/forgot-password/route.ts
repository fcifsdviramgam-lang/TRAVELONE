import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/http";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { randomTokenHex, sha256Hex } from "@/lib/crypto";
import { sendPasswordResetEmail } from "@/lib/email";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { getAppOrigin } from "@/lib/app-origin";

const schema = z.object({
  email: z.string().trim().email().max(254).toLowerCase(),
});

export async function POST(req: Request) {
  const rl = await checkRateLimit(`forgot:${getClientIp(req)}`, 5, 15 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Too many reset requests. Please try again in ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const parsed = await parseJsonBody(req, schema);
  if (parsed.error) return parsed.error;

  const baseUrl = getAppOrigin();
  if (process.env.NODE_ENV === "production" && (!baseUrl || !process.env.RESEND_API_KEY?.trim())) {
    return NextResponse.json({ error: "Password reset email is temporarily unavailable." }, { status: 503 });
  }

  const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  let devResetUrl: string | undefined;

  if (user?.isActive && baseUrl && !user.email.endsWith("@travelone.local")) {
    const rawToken = randomTokenHex(32);
    const tokenHash = sha256Hex(rawToken);
    const expiry = new Date(Date.now() + 30 * 60 * 1000);

    await prisma.user.update({
      where: { id: user.id },
      data: { resetTokenHash: tokenHash, resetTokenExpiry: expiry },
    });

    const resetUrl = `${baseUrl}/reset-password?token=${rawToken}`;
    const delivered = await sendPasswordResetEmail({
      to: user.email,
      resetUrl,
    });

    if (!delivered && process.env.NODE_ENV !== "production" && !process.env.RESEND_API_KEY?.trim()) {
      devResetUrl = resetUrl;
    } else if (!delivered) {
      await prisma.user.updateMany({
        where: { id: user.id, resetTokenHash: tokenHash },
        data: { resetTokenHash: null, resetTokenExpiry: null },
      });
    }
  }

  return NextResponse.json({
    message:
      "If an eligible account exists, check your email for a reset link. The link expires in 30 minutes.",
    ...(devResetUrl ? { devResetUrl } : {}),
  });
}
