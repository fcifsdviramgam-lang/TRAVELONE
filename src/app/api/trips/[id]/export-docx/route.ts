import { assertModuleEnabled } from "@/lib/module-guard";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { getAppSettings } from "@/lib/settings";
import { calculateGroupSplit } from "@/lib/split";
import { generateTripDossierDocx } from "@/lib/docx-export";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const modErr = await assertModuleEnabled("trips");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "trips:view")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const { id } = await params;
  const trip = await prisma.trip.findUnique({
    where: { id },
    include: {
      owner: { select: { fullName: true } },
      legs: { orderBy: { legOrder: "asc" } },
      members: { orderBy: { createdAt: "asc" } },
      tasks: { orderBy: { createdAt: "asc" } },
      expenses: { where: { deletedAt: null }, orderBy: { expenseDate: "asc" } },
    },
  });

  if (!trip || trip.deletedAt) {
    return NextResponse.json({ error: "Trip not found" }, { status: 404 });
  }
  if (!isElevatedRole(user.role) && trip.ownerId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const settings = await getAppSettings();
  const participants =
    trip.members.length > 0
      ? trip.members.map((m) => ({ name: m.name }))
      : [{ name: trip.owner.fullName }];

  const split = calculateGroupSplit(
    participants,
    trip.expenses.map((e) => ({
      paidByName: e.paidByName || trip.owner.fullName,
      amountInr: Number(e.amountInr),
    })),
    trip.owner.fullName
  );

  const buffer = await generateTripDossierDocx({
    orgHeader: settings.organization.reportHeader,
    orgFooter: settings.organization.reportFooter,
    trip: {
      recordCode: trip.recordCode,
      title: trip.title,
      origin: trip.origin,
      destination: trip.destination,
      startDate: trip.startDate,
      endDate: trip.endDate,
      mode: trip.mode,
      status: trip.status,
      budgetInr: Number(trip.budgetInr),
      actualSpendInr: Number(trip.actualSpendInr),
      ownerName: trip.owner.fullName,
      notes: trip.notes,
    },
    legs: trip.legs.map((l) => ({ ...l, fareInr: Number(l.fareInr) })),
    expenses: trip.expenses.map((e) => ({ ...e, amountInr: Number(e.amountInr) })),
    tasks: trip.tasks,
    split,
  });

  return new NextResponse(new Uint8Array(buffer), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${trip.recordCode}-dossier.docx"`,
    },
  });
}
