import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { logAudit } from "@/lib/audit";

const schema = z.object({
  password: z.string().min(1, "Current password is required"),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Password required" }, { status: 400 });
  }

  const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
  if (
    !dbUser ||
    !dbUser.passwordHash ||
    !(await bcrypt.compare(parsed.data.password, dbUser.passwordHash))
  ) {
    return NextResponse.json({ error: "Incorrect password" }, { status: 401 });
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { twoFactorEnabled: false, twoFactorSecretEnc: null },
  });

  await logAudit({
    actorId: user.id,
    action: "SECURITY",
    entityType: "User",
    entityId: user.id,
    summary: "Disabled TOTP Two-Factor Authentication (2FA)",
  });

  return NextResponse.json({ ok: true });
}
