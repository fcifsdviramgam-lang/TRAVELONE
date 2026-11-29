import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, canAssignRole, type UserRole } from "@/lib/auth";
import { logAudit } from "@/lib/audit";

const updateUserSchema = z.object({
  userId: z.string().uuid(),
  role: z
    .enum(["super_admin", "administrator", "manager", "partner", "employee", "viewer"])
    .optional(),
  isActive: z.boolean().optional(),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "users:view")) {
    return NextResponse.json({ error: "Admin role required" }, { status: 403 });
  }

  const [users, logs] = await Promise.all([
    prisma.user.findMany({
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        department: true,
        isActive: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.auditLog.findMany({
      include: { actor: { select: { fullName: true, email: true } } },
      orderBy: { createdAt: "desc" },
      take: 40,
    }),
  ]);

  return NextResponse.json({ users, logs });
}

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "users:manage")) {
    return NextResponse.json({ error: "Admin role required" }, { status: 403 });
  }

  const body = await req.json();
  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const { userId, role, isActive } = parsed.data;
  const target = await prisma.user.findUnique({ where: { id: userId } });
  if (!target) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  // Prevent privilege escalation: only super_admin may edit or assign super_admin
  if (target.role === "super_admin" && user.role !== "super_admin") {
    return NextResponse.json(
      { error: "Only a Super Admin can modify another Super Admin account." },
      { status: 403 }
    );
  }
  if (role && !canAssignRole(user.role, role as UserRole)) {
    return NextResponse.json(
      { error: "You do not have permission to assign the Super Admin role." },
      { status: 403 }
    );
  }

  // Prevent self-lockout and disabling/demoting the last active super_admin
  if (userId === user.id && isActive === false) {
    return NextResponse.json({ error: "You cannot deactivate your own account." }, { status: 400 });
  }
  if (
    target.role === "super_admin" &&
    ((role && role !== "super_admin") || isActive === false)
  ) {
    const activeSuperAdmins = await prisma.user.count({
      where: { role: "super_admin", isActive: true },
    });
    if (activeSuperAdmins <= 1) {
      return NextResponse.json(
        { error: "Cannot demote or disable the last active Super Admin." },
        { status: 400 }
      );
    }
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      ...(role ? { role } : {}),
      ...(typeof isActive === "boolean" ? { isActive } : {}),
    },
    select: { id: true, email: true, role: true, isActive: true },
  });

  // Immediately revoke active sessions if account was deactivated
  if (isActive === false) {
    await prisma.userSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  await logAudit({
    actorId: user.id,
    action: "UPDATE",
    entityType: "User",
    entityId: updated.id,
    summary: `Updated ${updated.email}: role=${updated.role}, active=${updated.isActive}`,
  });

  return NextResponse.json({ user: updated });
}
