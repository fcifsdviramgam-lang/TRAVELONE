import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";
import { generateRecordCode } from "@/lib/format";
import { createNotification } from "@/lib/notifications";
import { logAudit } from "@/lib/audit";

const createTicketSchema = z.object({
  subject: z.string().min(3).max(160),
  category: z.enum(["General", "Booking", "Expense", "Technical", "Access"]).default("General"),
  priority: z.enum(["low", "medium", "high"]).default("medium"),
  message: z.string().min(5).max(2000),
});

const patchTicketSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["open", "in_progress", "resolved", "closed"]),
  adminReply: z.string().max(1500).optional(),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const elevated = isElevatedRole(user.role);
  const tickets = await prisma.supportTicket.findMany({
    where: elevated ? {} : { userId: user.id },
    include: { user: { select: { fullName: true, email: true } } },
    orderBy: { createdAt: "desc" },
    take: 60,
  });

  return NextResponse.json({ tickets, canManage: elevated });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();
  const parsed = createTicketSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid support ticket" },
      { status: 400 }
    );
  }

  const ticket = await prisma.supportTicket.create({
    data: {
      ticketCode: generateRecordCode("SUP"),
      userId: user.id,
      subject: parsed.data.subject.trim(),
      category: parsed.data.category,
      priority: parsed.data.priority,
      message: parsed.data.message.trim(),
    },
  });

  await logAudit({
    actorId: user.id,
    action: "SUPPORT_OPEN",
    entityType: "SupportTicket",
    entityId: ticket.id,
    summary: `Opened support ticket ${ticket.ticketCode}: ${ticket.subject}`,
  });

  return NextResponse.json({ ticket }, { status: 201 });
}

export async function PATCH(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!isElevatedRole(user.role)) {
    return NextResponse.json({ error: "Manager or Admin role required" }, { status: 403 });
  }

  const body = await req.json();
  const parsed = patchTicketSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });
  }

  const updated = await prisma.supportTicket.update({
    where: { id: parsed.data.id },
    data: {
      status: parsed.data.status,
      ...(parsed.data.adminReply !== undefined ? { adminReply: parsed.data.adminReply } : {}),
    },
  });

  await createNotification({
    userId: updated.userId,
    type: "support",
    title: `Support Ticket ${updated.ticketCode} (${updated.status})`,
    message: parsed.data.adminReply
      ? `${user.fullName} replied: ${parsed.data.adminReply.slice(0, 120)}`
      : `Ticket status changed to ${updated.status}.`,
    linkUrl: "/support",
  });

  return NextResponse.json({ ticket: updated });
}
