import { assertModuleEnabled } from "@/lib/module-guard";
import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/http";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { generatePackingChecklist } from "@/lib/packing";

const createTaskSchema = z.object({
  title: z.string().min(2).max(180).optional(),
  category: z.enum(["Packing", "Booking", "Documents", "Pre-Trip"]).default("Packing"),
  priority: z.enum(["low", "medium", "high"]).default("medium"),
  autoGenerate: z.boolean().optional(),
});

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const modErr = await assertModuleEnabled("trips");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "trips:edit")) {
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

  const parsed = await parseJsonBody(req, createTaskSchema);
  if (parsed.error) return parsed.error;

  if (parsed.data.autoGenerate) {
    const durationDays = Math.max(
      1,
      Math.ceil((trip.endDate.getTime() - trip.startDate.getTime()) / 86400000) + 1
    );
    const items = generatePackingChecklist(trip.mode, durationDays);
    await prisma.tripTask.createMany({
      data: items.map((item) => ({
        tripId: id,
        title: item.title,
        category: item.category,
        priority: item.priority,
      })),
    });
    return NextResponse.json({ created: items.length }, { status: 201 });
  }

  if (!parsed.data.title) {
    return NextResponse.json({ error: "Task title is required" }, { status: 400 });
  }

  const task = await prisma.tripTask.create({
    data: {
      tripId: id,
      title: parsed.data.title,
      category: parsed.data.category,
      priority: parsed.data.priority,
    },
  });

  return NextResponse.json({ task }, { status: 201 });
}
