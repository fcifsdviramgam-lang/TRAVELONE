import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/http";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { decryptSecret } from "@/lib/crypto";
import { logAudit } from "@/lib/audit";
import { verifyAuthenticatorCode } from "@/lib/totp";

const schema = z.object({
  code: z.string().regex(/^\d{6}$/, "Enter a valid 6-digit authenticator code"),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = await parseJsonBody(req, schema);
  if (parsed.error) return parsed.error;

  const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
  if (!dbUser?.twoFactorSecretEnc) {
    return NextResponse.json({ error: "Please initiate 2FA setup first." }, { status: 400 });
  }

  const secret = decryptSecret(dbUser.twoFactorSecretEnc);
  const valid = verifyAuthenticatorCode(parsed.data.code, secret);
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
