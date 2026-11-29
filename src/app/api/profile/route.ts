import { normalizePhone, isValidNormalizedPhone } from "@/lib/phone";
import { NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { logAudit } from "@/lib/audit";

const profilePatchSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  phone: z.string().max(25).optional().nullable(),
  department: z.string().max(80).optional(),
  seatPreference: z.string().max(40).optional().nullable(),
  mealPreference: z.string().max(40).optional().nullable(),
  preferredLang: z.enum(["en", "hi", "gu"]).optional(),
  currentPassword: z.string().optional(),
  newPassword: z.string().min(8).optional(),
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

  const body = await req.json();
  const parsed = profilePatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid profile data" },
      { status: 400 }
    );
  }

  const d = parsed.data;
  const updateData: Record<string, unknown> = {};
  if (d.fullName !== undefined) updateData.fullName = d.fullName;
  if (d.phone !== undefined) {
    if (d.phone && d.phone.trim()) {
      const norm = normalizePhone(d.phone);
      if (!isValidNormalizedPhone(norm)) {
        return NextResponse.json({ error: "Enter a valid 10-digit mobile number." }, { status: 400 });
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

  await prisma.user.update({
    where: { id: user.id },
    data: updateData,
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
