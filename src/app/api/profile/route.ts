import { normalizePhone, isValidNormalizedPhone } from "@/lib/phone";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { parseJsonBody } from "@/lib/http";
import { newPasswordSchema } from "@/lib/password-policy";

const profilePatchSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  phone: z.string().max(25).optional().nullable(),
  department: z.string().max(80).optional(),
  seatPreference: z.string().max(40).optional().nullable(),
  mealPreference: z.string().max(40).optional().nullable(),
  preferredLang: z.enum(["en", "hi", "gu"]).optional(),
  currentPassword: z.string().max(128).optional(),
  newPassword: newPasswordSchema.optional(),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const profile = await prisma.user.findUnique({
    where: { id: user.id },
    select: {
      id: true,
      email: true,
      fullName: true,
      phone: true,
      role: true,
      department: true,
      preferredLang: true,
      seatPreference: true,
      mealPreference: true,
      twoFactorEnabled: true,
      authProvider: true,
      lastLoginAt: true,
      createdAt: true,
    },
  });

  return NextResponse.json({ profile });
}

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = await parseJsonBody(req, profilePatchSchema);
  if (parsed.error) return parsed.error;
  const d = parsed.data;
  const updateData: Record<string, unknown> = {};
  if (d.fullName !== undefined) updateData.fullName = d.fullName;
  if (d.phone !== undefined) {
    const current = await prisma.user.findUnique({ where: { id: user.id }, select: { phone: true, authProvider: true } });
    const norm = d.phone?.trim() ? normalizePhone(d.phone) : null;
    if (current?.authProvider === "mobile_otp" && norm !== current.phone) {
      return NextResponse.json({ error: "Your sign-in number can only be changed through a verified recovery process." }, { status: 400 });
    }
    if (norm) {
      if (!isValidNormalizedPhone(norm)) {
        return NextResponse.json({ error: "Enter a valid 10-digit mobile number." }, { status: 400 });
      }
      const phoneOwner = await prisma.user.findFirst({
        where: { phone: norm, id: { not: user.id } },
        select: { id: true },
      });
      if (phoneOwner) {
        return NextResponse.json(
          { error: "This mobile number is already linked to another TravelOne account." },
          { status: 409 }
        );
      }
      updateData.phone = norm;
    } else {
      updateData.phone = null;
    }
  }
  if (d.department !== undefined) updateData.department = d.department;
  if (d.seatPreference !== undefined) updateData.seatPreference = d.seatPreference || null;
  if (d.mealPreference !== undefined) updateData.mealPreference = d.mealPreference || null;
  if (d.preferredLang !== undefined) updateData.preferredLang = d.preferredLang;

  if (d.newPassword) {
    const dbUser = await prisma.user.findUnique({ where: { id: user.id } });
    if (!dbUser) return NextResponse.json({ error: "User not found" }, { status: 404 });
    if (dbUser.passwordHash) {
      if (!d.currentPassword) {
        return NextResponse.json(
          { error: "Current password is required to set a new password." },
          { status: 400 }
        );
      }
      if (!(await bcrypt.compare(d.currentPassword, dbUser.passwordHash))) {
        return NextResponse.json({ error: "Current password is incorrect." }, { status: 401 });
      }
    }
    updateData.passwordHash = await bcrypt.hash(d.newPassword, 12);
    if (dbUser.googleId) updateData.authProvider = "hybrid";
  }

  await prisma.$transaction(async tx => {
    await tx.user.update({ where: { id: user.id }, data: updateData });
    if (d.newPassword) {
      await tx.userSession.updateMany({
        where: { userId: user.id, revokedAt: null, ...(user.sessionId ? { id: { not: user.sessionId } } : {}) },
        data: { revokedAt: new Date() },
      });
    }
  });

  await logAudit({
    actorId: user.id,
    action: "UPDATE",
    entityType: "Profile",
    entityId: user.id,
    summary: d.newPassword ? "Updated profile & password" : "Updated profile details",
  });

  return NextResponse.json({ ok: true });
}
