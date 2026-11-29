import { NextResponse } from "next/server";
import { authenticator } from "otplib";
import QRCode from "qrcode";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { encryptSecret } from "@/lib/crypto";

export async function POST() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const secret = authenticator.generateSecret();
  const otpauthUrl = authenticator.keyuri(user.email, "Travel One", secret);
  const qrDataUrl = await QRCode.toDataURL(otpauthUrl, { width: 220, margin: 1 });

  // Store encrypted secret while keeping twoFactorEnabled=false until verified
  await prisma.user.update({
    where: { id: user.id },
    data: { twoFactorSecretEnc: encryptSecret(secret) },
  });

  return NextResponse.json({
    secret,
    qrDataUrl,
  });
}
