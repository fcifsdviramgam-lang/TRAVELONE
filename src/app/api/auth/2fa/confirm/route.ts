import { NextResponse } from "next/server";
import { authenticator } from "otplib";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { decryptSecret } from "@/lib/crypto";
import { logAudit } from "@/lib/audit";

const schema = z.object({
  code: z.string().regex(/^\d{6}$/, "Enter a valid 6-digit authenticator code"),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
  }

  const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
  if (!dbUser?.twoFactorSecretEnc) {
    return NextResponse.json({ error: "Please initiate 2FA setup first." }, { status: 400 });
  }

  const secret = decryptSecret(dbUser.twoFactorSecretEnc);
  const valid = authenticator.verify({ token: parsed.data.code, secret });
  if (!valid) {
    return NextResponse.json({ error: "Invalid 6-digit code. Please try again." }, { status: 400 });
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { twoFactorEnabled: true },
  });

  await logAudit({
    actorId: user.id,
    action: "SECURITY",
    entityType: "User",
    entityId: user.id,
    summary: "Enabled TOTP Two-Factor Authentication (2FA)",
  });

  return NextResponse.json({ ok: true });
}
