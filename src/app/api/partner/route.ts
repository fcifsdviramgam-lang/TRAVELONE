import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { logAudit } from "@/lib/audit";

const onboardSchema = z.object({
  action: z.literal("register_partner"),
  businessName: z.string().min(2).max(120),
  operatorType: z.enum(["bus_operator", "cab_fleet", "shuttle", "rental", "ferry", "regional"]),
  gstNumber: z.string().max(30).optional(),
  licenseNumber: z.string().max(50).optional(),
  contactPhone: z.string().min(8).max(20),
  city: z.string().min(2).max(80),
});

const vehicleSchema = z.object({
  action: z.literal("add_vehicle"),
  vehicleNumber: z.string().min(4).max(30),
  vehicleType: z.string().min(2).max(60),
  capacity: z.coerce.number().int().min(1).max(80),
  driverName: z.string().min(2).max(80),
  driverPhone: z.string().min(8).max(20),
  isAc: z.boolean().default(true),
  accessible: z.boolean().default(false),
});

const routeSchema = z.object({
  action: z.literal("add_route"),
  mode: z.enum(["private_bus", "cab", "shuttle", "carpool", "self_drive", "ferry", "auto"]),
  originCity: z.string().min(2).max(80),
  destCity: z.string().min(2).max(80),
  departureTime: z.string().regex(/^\d{2}:\d{2}$/),
  durationMin: z.coerce.number().int().min(10).max(2880),
  fareInr: z.coerce.number().positive(),
  seatsAvailable: z.coerce.number().int().min(1).max(100),
  isAc: z.boolean().default(true),
  refundable: z.boolean().default(true),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const partner = await prisma.partnerProfile.findUnique({
    where: { userId: user.id },
    include: {
      vehicles: { orderBy: { createdAt: "desc" } },
      routes: { orderBy: { createdAt: "desc" } },
    },
  });

  if (!partner) {
    return NextResponse.json({ partner: null, incomingSegments: [], earningsInr: 0 });
  }

  const routeIds = partner.routes.map((r) => r.id);
  const incomingSegments = routeIds.length
    ? await prisma.bookingSegment.findMany({
        where: { partnerRouteId: { in: routeIds } },
        include: { booking: { select: { bookingCode: true, passengerCount: true, status: true } } },
        orderBy: { createdAt: "desc" },
        take: 40,
      })
    : [];

  const grossInr = incomingSegments
    .filter((s) => s.status === "confirmed" || s.status === "completed")
    .reduce((sum, s) => sum + Number(s.fareInr), 0);
  const netEarningsInr = Math.round(grossInr * (1 - Number(partner.commissionPct) / 100));

  return NextResponse.json({
    partner: {
      ...partner,
      commissionPct: Number(partner.commissionPct),
      routes: partner.routes.map((r) => ({ ...r, fareInr: Number(r.fareInr) })),
    },
    incomingSegments: incomingSegments.map((s) => ({ ...s, fareInr: Number(s.fareInr) })),
    grossInr,
    netEarningsInr,
  });
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = await req.json();

  if (body.action === "register_partner") {
    const parsed = onboardSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid business details" }, { status: 400 });
    }
    const { action: _, ...fields } = parsed.data;
    const partner = await prisma.partnerProfile.upsert({
      where: { userId: user.id },
      update: fields,
      create: { userId: user.id, ...fields, approvalStatus: "pending" },
    });
    await logAudit({
      actorId: user.id,
      action: "PARTNER_APPLY",
      entityType: "PartnerProfile",
      entityId: partner.id,
      summary: `Submitted Partner application for "${partner.businessName}" (${partner.city})`,
    });
    return NextResponse.json({ partner }, { status: 201 });
  }

  const partner = await prisma.partnerProfile.findUnique({ where: { userId: user.id } });
  if (!partner) {
    return NextResponse.json({ error: "Register your partner business first." }, { status: 400 });
  }

  if (body.action === "add_vehicle") {
    const parsed = vehicleSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Invalid vehicle details" }, { status: 400 });
    const { action: _, ...fields } = parsed.data;
    const vehicle = await prisma.partnerVehicle.create({
      data: { partnerId: partner.id, ...fields },
    });
    return NextResponse.json({ vehicle }, { status: 201 });
  }

  if (body.action === "add_route") {
    const parsed = routeSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Invalid route details" }, { status: 400 });
    const { action: _, ...fields } = parsed.data;
    const route = await prisma.partnerRoute.create({
      data: { partnerId: partner.id, ...fields },
    });
    return NextResponse.json({ route: { ...route, fareInr: Number(route.fareInr) } }, { status: 201 });
  }

  return NextResponse.json({ error: "Unknown partner action" }, { status: 400 });
}
