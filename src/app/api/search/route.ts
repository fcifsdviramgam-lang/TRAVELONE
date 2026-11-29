import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const q = searchParams.get("q")?.trim() || "";
  if (q.length < 2) {
    return NextResponse.json({ bookings: [], trips: [], expenses: [], documents: [] });
  }

  const elevated = isElevatedRole(user.role);

  const [bookings, trips, expenses, documents] = await Promise.all([
    prisma.booking.findMany({
      where: {
        ...(elevated ? {} : { userId: user.id }),
        OR: [
          { bookingCode: { contains: q, mode: "insensitive" } },
          { originAddress: { contains: q, mode: "insensitive" } },
          { destinationAddress: { contains: q, mode: "insensitive" } },
          { journeyCategory: { contains: q, mode: "insensitive" } },
        ],
      },
      select: {
        id: true,
        bookingCode: true,
        originAddress: true,
        destinationAddress: true,
        status: true,
        totalPayableInr: true,
      },
      take: 6,
    }),
    prisma.trip.findMany({
      where: {
        deletedAt: null,
        ...(elevated ? {} : { ownerId: user.id }),
        OR: [
          { title: { contains: q, mode: "insensitive" } },
          { origin: { contains: q, mode: "insensitive" } },
          { destination: { contains: q, mode: "insensitive" } },
          { recordCode: { contains: q, mode: "insensitive" } },
        ],
      },
      select: { id: true, recordCode: true, title: true, origin: true, destination: true, status: true },
      take: 6,
    }),
    prisma.expense.findMany({
      where: {
        deletedAt: null,
        ...(elevated ? {} : { userId: user.id }),
        OR: [
          { category: { contains: q, mode: "insensitive" } },
          { vendorName: { contains: q, mode: "insensitive" } },
          { recordCode: { contains: q, mode: "insensitive" } },
        ],
      },
      select: { id: true, recordCode: true, category: true, vendorName: true, amountInr: true },
      take: 6,
    }),
    prisma.document.findMany({
      where: {
        deletedAt: null,
        AND: [
          elevated
            ? {}
            : {
                OR: [
                  { ownerId: user.id },
                  { accessScope: "organization" },
                  { accessScope: "department", department: user.department },
                ],
              },
          {
            OR: [
              { title: { contains: q, mode: "insensitive" } },
              { fileName: { contains: q, mode: "insensitive" } },
              { extractedText: { contains: q, mode: "insensitive" } },
            ],
          },
        ],
      },
      select: { id: true, title: true, fileName: true, category: true },
      take: 6,
    }),
  ]);

  return NextResponse.json({
    bookings: bookings.map((b) => ({ ...b, totalPayableInr: Number(b.totalPayableInr) })),
    trips,
    expenses: expenses.map((e) => ({ ...e, amountInr: Number(e.amountInr) })),
    documents,
  });
}
