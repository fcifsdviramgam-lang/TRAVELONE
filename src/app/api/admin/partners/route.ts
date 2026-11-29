import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { createNotification } from "@/lib/notifications";
import { logAudit } from "@/lib/audit";

const patchSchema = z.object({
  partnerId: z.string().uuid(),
  approvalStatus: z.enum(["pending", "approved", "suspended"]),
  commissionPct: z.coerce.number().min(0).max(40).optional(),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "users:view")) {
    return NextResponse.json({ error: "Admin role required" }, { status: 403 });
  }

  const partners = await prisma.partnerProfile.findMany({
    include: {
      user: { select: { fullName: true, email: true } },
      _count: { select: { vehicles: true, routes: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({
    partners: partners.map((p) => ({ ...p, commissionPct: Number(p.commissionPct) })),
  });
}

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "users:manage")) {
    return NextResponse.json({ error: "Admin role required" }, { status: 403 });
  }

  const body = await req.json();
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const updated = await prisma.partnerProfile.update({
    where: { id: parsed.data.partnerId },
    data: {
      approvalStatus: parsed.data.approvalStatus,
      ...(parsed.data.commissionPct !== undefined ? { commissionPct: parsed.data.commissionPct } : {}),
    },
    include: { user: { select: { role: true } } },
  });

  // High #5 Fix: Only upgrade employee/viewer to partner; never demote admins or managers
  if (
    parsed.data.approvalStatus === "approved" &&
    ["employee", "viewer"].includes(updated.user.role)
  ) {
    await prisma.user.update({
      where: { id: updated.userId },
      data: { role: "partner" },
    });
  }

  await createNotification({
    userId: updated.userId,
    type: "system",
    title: `Partner Application ${updated.approvalStatus.toUpperCase()}`,
    message: `Your TravelOne partner account "${updated.businessName}" is now ${updated.approvalStatus}.`,
    linkUrl: "/partner",
  });

  await logAudit({
    actorId: user.id,
    action: "PARTNER_REVIEW",
    entityType: "PartnerProfile",
    entityId: updated.id,
    summary: `Set partner "${updated.businessName}" to ${updated.approvalStatus}`,
  });

  return NextResponse.json({ ok: true });
}
