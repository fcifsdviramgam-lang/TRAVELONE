import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { compareItineraries, enrichItinerary } from "@/lib/ai/orchestrator";
import type { CompleteJourneyOption } from "@/lib/providers/types";

const compareSchema = z.object({
  tripRequestId: z.string().uuid(),
  optionIds: z.array(z.string().min(1)).min(2).max(6).optional(),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = await parseJsonBody(req, compareSchema);
  if (parsed.error) return parsed.error;
  const { tripRequestId, optionIds } = parsed.data;

  const reqRecord = await prisma.tripRequest.findUnique({ where: { id: tripRequestId } });
  if (!reqRecord) {
    return NextResponse.json({ error: "Trip search request not found" }, { status: 404 });
  }
  if (!isElevatedRole(user.role) && reqRecord.userId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rawOptions = Array.isArray(reqRecord.optionsJson)
    ? (reqRecord.optionsJson as unknown as CompleteJourneyOption[])
    : [];

  const filtered =
    optionIds && optionIds.length > 0
      ? rawOptions.filter((o) => optionIds.includes(o.id))
      : rawOptions.slice(0, 4);

  if (filtered.length < 2) {
    return NextResponse.json(
      { error: "At least 2 itineraries are required for side-by-side comparison." },
      { status: 400 }
    );
  }

  const enriched = filtered.map((o) => enrichItinerary(o));
  const comparison = compareItineraries(enriched);

  return NextResponse.json({
    tripRequestId: reqRecord.id,
    requestCode: reqRecord.requestCode,
    ...comparison,
  });
}
