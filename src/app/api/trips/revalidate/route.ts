import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, isElevatedRole } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { runAvailabilityVerificationAgent } from "@/lib/ai/orchestrator";
import type { CompleteJourneyOption } from "@/lib/providers/types";

const revalidateSchema = z.object({
  tripRequestId: z.string().uuid(),
  optionId: z.string().min(1),
  simulateUnavailableSegmentOrder: z.number().int().min(1).optional(),
  simulateFareDeltaInr: z.number().min(-5000).max(20000).optional(),
});

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const parsed = await parseJsonBody(req, revalidateSchema);
  if (parsed.error) return parsed.error;
  const d = parsed.data;

  const reqRecord = await prisma.tripRequest.findUnique({ where: { id: d.tripRequestId } });
  if (!reqRecord) {
    return NextResponse.json({ error: "Trip request not found" }, { status: 404 });
  }
  if (!isElevatedRole(user.role) && reqRecord.userId !== user.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const rawOptions = Array.isArray(reqRecord.optionsJson)
    ? (reqRecord.optionsJson as unknown as CompleteJourneyOption[])
    : [];
  const selected = rawOptions.find((o) => o.id === d.optionId);
  if (!selected) {
    return NextResponse.json({ error: "Selected itinerary option not found." }, { status: 404 });
  }

  const allowSim = process.env.NODE_ENV !== "production";
  const paxCount = Math.max(1, reqRecord.adults + reqRecord.children + reqRecord.seniors);
  const verification = await runAvailabilityVerificationAgent(
    selected,
    paxCount,
    allowSim
      ? {
          unavailableOrder: d.simulateUnavailableSegmentOrder,
          fareDeltaInr: d.simulateFareDeltaInr,
        }
      : undefined
  );

  await prisma.availabilityCheck.create({
    data: {
      tripRequestId: reqRecord.id,
      selectedOptionId: selected.id,
      allAvailable: verification.allAvailable,
      priceChanged: verification.fareChanged,
      previousSubtotalInr: verification.previousTotalInr,
      verifiedSubtotalInr: verification.verifiedTotalInr,
      segmentResultsJson: verification.segments as unknown as object,
    },
  });

  return NextResponse.json({
    tripRequestId: reqRecord.id,
    optionId: selected.id,
    ...verification,
  });
}
