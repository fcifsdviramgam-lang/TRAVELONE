import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { assertModuleEnabled } from "@/lib/module-guard";
import { parseJsonBody } from "@/lib/http";
import {
  TRAVELONE_AI_TOOLS,
  executeReadOnlyAiTool,
  sanitizeUntrustedExternalText,
} from "@/lib/ai/tools";
import { analyzeTripRequestHybrid } from "@/lib/ai/requirement-analyzer";
import { runStructuredToolCallingTurn } from "@/lib/ai/function-caller";
import { evaluateConnectionDisruption } from "@/lib/disruption/engine";

const assistantChatSchema = z.object({
  message: z.string().min(1).max(2000),
  bookingId: z.string().uuid().optional(),
  invokeTool: z
    .object({
      name: z.string().min(1),
      args: z.record(z.string(), z.unknown()),
    })
    .optional(),
});

export async function POST(req: Request) {
  const modErr = await assertModuleEnabled("ai");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "ai:use")) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const parsed = await parseJsonBody(req, assistantChatSchema);
  if (parsed.error) return parsed.error;

  const safeMessage = sanitizeUntrustedExternalText(parsed.data.message);

  // 1. Live User-Scoped DB Tool: checkBookingStatus / monitorTripStatus
  if (parsed.data.invokeTool) {
    const { name, args } = parsed.data.invokeTool;
    if (name === "checkBookingStatus" || name === "monitorTripStatus") {
      const targetId = String(args.bookingId || parsed.data.bookingId || "");
      const booking = await prisma.booking.findFirst({
        where: { id: targetId, userId: user.id },
        include: { segments: { orderBy: { segmentOrder: "asc" } } },
      });
      if (!booking) {
        return NextResponse.json({ error: "Authorized booking not found." }, { status: 404 });
      }
      const delayMin = Number(args.delayMinutes || 0);
      const disruption =
        delayMin > 0 && booking.segments.length > 0
          ? evaluateConnectionDisruption({
              segments: booking.segments.map((s) => ({
                id: s.id,
                segmentOrder: s.segmentOrder,
                mode: s.mode,
                providerName: s.providerName,
                fromName: s.fromName,
                toName: s.toName,
                scheduledDepartAt: s.scheduledDepartAt.toISOString(),
                scheduledArriveAt: s.scheduledArriveAt.toISOString(),
                delayMinutes: s.segmentOrder === 1 ? delayMin : s.delayMinutes,
                fareInr: Number(s.fareInr),
                cancellationPolicy: s.cancellationPolicy,
              })),
              delayedSegmentOrder: 1,
              delayMinutes: delayMin,
              finalDestination: booking.destinationAddress,
            })
          : null;
      return NextResponse.json({
        toolExecuted: name,
        result: {
          bookingCode: booking.bookingCode,
          lifecycleState: booking.lifecycleState,
          segments: booking.segments.length,
          disruption,
        },
      });
    }

    const toolRes = executeReadOnlyAiTool(name, args);
    if (!toolRes.ok) {
      return NextResponse.json({ error: toolRes.error }, { status: 400 });
    }
    return NextResponse.json({ toolExecuted: name, result: toolRes.data });
  }

  // 2. Natural-language delay detection on user's active booking
  const delayMatch = safeMessage.match(/delay(?:ed)?\s*(?:by\s*)?(\d{1,3})\s*min/i);
  if (delayMatch) {
    const delayMinutes = Number(delayMatch[1]);
    const activeBooking = await prisma.booking.findFirst({
      where: {
        userId: user.id,
        ...(parsed.data.bookingId ? { id: parsed.data.bookingId } : {}),
        status: { in: ["confirmed", "active"] },
      },
      include: { segments: { orderBy: { segmentOrder: "asc" } } },
      orderBy: { createdAt: "desc" },
    });

    if (activeBooking && activeBooking.segments.length > 0) {
      const risk = evaluateConnectionDisruption({
        segments: activeBooking.segments.map((s) => ({
          id: s.id,
          segmentOrder: s.segmentOrder,
          mode: s.mode,
          providerName: s.providerName,
          fromName: s.fromName,
          toName: s.toName,
          scheduledDepartAt: s.scheduledDepartAt.toISOString(),
          scheduledArriveAt: s.scheduledArriveAt.toISOString(),
          delayMinutes: s.segmentOrder === 1 ? delayMinutes : s.delayMinutes,
          fareInr: Number(s.fareInr),
          cancellationPolicy: s.cancellationPolicy,
        })),
        delayedSegmentOrder: 1,
        delayMinutes,
        finalDestination: activeBooking.destinationAddress,
      });

      return NextResponse.json({
        toolExecuted: "monitorTripStatus",
        bookingCode: activeBooking.bookingCode,
        disruption: risk,
        assistantMessage: `Checked active booking ${activeBooking.bookingCode} for a +${delayMinutes} min delay: ${risk.explanation}`,
      });
    }
  }

  // 2b. Optional Live OpenAI Structured Function Calling Turn (when OPENAI_API_KEY is configured)
  const structuredTurn = await runStructuredToolCallingTurn(
    safeMessage,
    `User: ${user.fullName}, Role: ${user.role}, Current date: ${new Date().toISOString().slice(0, 10)}`
  );
  if (structuredTurn && structuredTurn.toolsInvoked.length > 0) {
    return NextResponse.json({
      provider: structuredTurn.provider,
      toolsInvoked: structuredTurn.toolsInvoked,
      toolOutputs: structuredTurn.toolOutputs,
      assistantMessage: structuredTurn.assistantMessage,
      availableTools: Object.keys(TRAVELONE_AI_TOOLS),
    });
  }

  // 3. Hybrid Requirement Analysis + Multi-Modal Route Preview
  const reqs = await analyzeTripRequestHybrid(safeMessage);
  let routePreview = null;
  if (reqs.pickupAddress && reqs.destinationAddress) {
    const toolRes = executeReadOnlyAiTool("calculateDoorToDoorRoute", {
      origin: reqs.pickupAddress,
      destination: reqs.destinationAddress,
      travelDate: reqs.departureDate,
      departureTime: reqs.departureTime,
      adults: reqs.adults,
      children: reqs.children,
      seniors: reqs.seniors,
      budgetInr: reqs.maxBudgetInr ?? undefined,
      luggage: reqs.luggage,
    });
    if (toolRes.ok) routePreview = toolRes.data;
  }

  return NextResponse.json({
    availableTools: Object.keys(TRAVELONE_AI_TOOLS),
    analyzedRequirements: reqs,
    routePreview,
    assistantMessage:
      reqs.missingEssentialFields.length > 0
        ? `${reqs.summary} ${reqs.followUpQuestions.join(" ")}`
        : `${reqs.summary} Review the verified options and explicitly approve before any payment or booking executes.`,
  });
}
