import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { createNotification } from "@/lib/notifications";

const commentSchema = z.object({
  body: z.string().min(1, "Comment cannot be empty").max(1000),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "trips:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const trip = await prisma.trip.findUnique({ where: { id } });
  if (!trip || trip.deletedAt) {
    return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  }
  if (!isElevatedRole(user.role) && trip.ownerId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const raw = await req.json();
  const parsed = commentSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message }, { status: 400 });
  }

  const comment = await prisma.recordComment.create({
    data: {
      tripId: id,
      authorId: user.id,
      body: parsed.data.body.trim(),
    },
    include: { author: { select: { fullName: true, role: true } } },
  });

  if (trip.ownerId !== user.id) {
    await createNotification({
      userId: trip.ownerId,
      type: "trip",
      title: `New remark on ${trip.recordCode}`,
      message: `${user.fullName}: "${parsed.data.body.trim().slice(0, 90)}"`,
      linkUrl: `/trips/${trip.id}`,
    });
  }

  return NextResponse.json({ comment }, { status: 201 });
}
