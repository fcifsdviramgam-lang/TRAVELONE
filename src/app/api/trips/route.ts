import { assertModuleEnabled } from "@/lib/module-guard";
import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { generateRecordCode } from "@/lib/format";
import { parseJsonBody } from "@/lib/http";
import { indiaTimeMs } from "@/lib/routing/india-time";
import { logAudit } from "@/lib/audit";

const createTripSchema = z.object({
  title: z.string().min(2).max(180),
  origin: z.string().min(2).max(120),
  destination: z.string().min(2).max(120),
  startDate: z.string().refine(value => Number.isFinite(indiaTimeMs(value, "00:00")), "Choose a valid date (YYYY-MM-DD)."),
  endDate: z.string().refine(value => Number.isFinite(indiaTimeMs(value, "00:00")), "Choose a valid date (YYYY-MM-DD)."),
  mode: z.enum(["flight", "train", "bus", "car", "mixed"]).default("train"),
  budgetInr: z.coerce.number().min(0).default(0),
  notes: z.string().max(1000).optional(),
}).refine(value => value.startDate <= value.endDate, "End date must be on or after the start date.");

export async function GET(req: Request) {
  const modErr = await assertModuleEnabled("trips");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "trips:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim() || "";
  const status = searchParams.get("status")?.trim() || "";

  const where: Record<string, unknown> = {
    deletedAt: null,
    ...(isElevatedRole(user.role) ? {} : { ownerId: user.id }),
    ...(status ? { status } : {}),
    ...(q
      ? {
          OR: [
            { title: { contains: q, mode: "insensitive" } },
            { origin: { contains: q, mode: "insensitive" } },
            { destination: { contains: q, mode: "insensitive" } },
            { recordCode: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };

  const page = Math.max(1, Number(searchParams.get("page") || 1));
  const limit = Math.min(200, Math.max(1, Number(searchParams.get("limit") || 100)));

  const [total, trips] = await Promise.all([
    prisma.trip.count({ where }),
    prisma.trip.findMany({
      where,
      include: { owner: { select: { fullName: true } } },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ]);

  return NextResponse.json({
    trips: trips.map((t) => ({
      ...t,
      budgetInr: Number(t.budgetInr),
      actualSpendInr: Number(t.actualSpendInr),
    })),
    pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
  });
}

export async function POST(req: Request) {
  const modErr = await assertModuleEnabled("trips");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "trips:create")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  try {
    const parsed = await parseJsonBody(req, createTripSchema);
    if (parsed.error) return parsed.error;

    const d = parsed.data;
    const trip = await prisma.trip.create({
      data: {
        recordCode: generateRecordCode("TRV"),
        title: d.title,
        origin: d.origin,
        destination: d.destination,
        startDate: new Date(d.startDate),
        endDate: new Date(d.endDate),
        mode: d.mode,
        budgetInr: d.budgetInr,
        notes: d.notes || null,
        ownerId: user.id,
      },
    });

    await logAudit({
      actorId: user.id,
      action: "CREATE",
      entityType: "Trip",
      entityId: trip.id,
      summary: `Created trip ${trip.recordCode}: ${trip.origin} → ${trip.destination}`,
    });

    return NextResponse.json(
      {
        trip: {
          ...trip,
          budgetInr: Number(trip.budgetInr),
          actualSpendInr: Number(trip.actualSpendInr),
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("Create trip error:", err);
    return NextResponse.json({ error: "Failed to create trip" }, { status: 500 });
  }
}
