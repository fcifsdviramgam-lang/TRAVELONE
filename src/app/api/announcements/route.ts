import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { logAudit } from "@/lib/audit";

const createSchema = z.object({
  title: z.string().min(2).max(120),
  message: z.string().min(2).max(500),
  severity: z.enum(["info", "warning", "urgent"]).default("info"),
  expiresAt: z.string().optional().nullable(),
});

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const includeAll = searchParams.get("all") === "true" && hasPermission(user.role, "settings:manage");

  const now = new Date();
  const announcements = await prisma.announcement.findMany({
    where: includeAll
      ? {}
      : {
          isActive: true,
          OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  return NextResponse.json({ announcements });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "settings:manage")) {
    return NextResponse.json({ error: "Admin role required" }, { status: 403 });
  }

  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid announcement payload" }, { status: 400 });
  }

  const created = await prisma.announcement.create({
    data: {
      title: parsed.data.title.trim(),
      message: parsed.data.message.trim(),
      severity: parsed.data.severity,
      expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
      createdBy: user.fullName,
    },
  });

  await logAudit({
    actorId: user.id,
    action: "ANNOUNCEMENT",
    entityType: "Announcement",
    entityId: created.id,
    summary: `Published system announcement: "${created.title}" (${created.severity})`,
  });

  return NextResponse.json({ announcement: created }, { status: 201 });
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "settings:manage")) {
    return NextResponse.json({ error: "Admin role required" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "ID required" }, { status: 400 });

  await prisma.announcement.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
