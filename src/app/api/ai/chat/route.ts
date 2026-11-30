import { assertModuleEnabled } from "@/lib/module-guard";
import { NextResponse } from "next/server";
import { parseJsonBody } from "@/lib/http";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission, isElevatedRole } from "@/lib/auth";
import { runAiTravelAgent } from "@/lib/ai";
import { getAppSettings } from "@/lib/settings";
import { logAudit } from "@/lib/audit";
import { checkRateLimit } from "@/lib/rate-limit";

const chatSchema = z.object({
  message: z.string().min(1).max(2000),
  conversationId: z.string().uuid().optional().nullable(),
  contextRoute: z.string().max(120).optional(),
  includeDocuments: z.boolean().default(false),
});

export async function GET(req: Request) {
  const modErr = await assertModuleEnabled("ai");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const conversationId = searchParams.get("conversationId");

  const messages = await prisma.aiMessage.findMany({
    where: {
      userId: user.id,
      ...(conversationId ? { conversationId } : {}),
    },
    orderBy: { createdAt: "asc" },
    take: 80,
  });
  return NextResponse.json({ messages });
}

export async function POST(req: Request) {
  const modErr = await assertModuleEnabled("ai");
  if (modErr) return modErr;

  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "ai:use")) {
    return NextResponse.json({ error: "AI access not allowed for your role" }, { status: 403 });
  }

  const rl = await checkRateLimit(`ai:${user.id}`, 30, 10 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `AI rate limit reached. Please wait ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const parsed = await parseJsonBody(req, chatSchema);
  if (parsed.error) return parsed.error;

  const settings = await getAppSettings();
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const usageAgg = await prisma.aiUsageLog.aggregate({
    where: { userId: user.id, createdAt: { gte: monthStart } },
    _sum: { promptTokens: true, completionTokens: true },
  });
  const usedThisMonth =
    (usageAgg._sum.promptTokens || 0) + (usageAgg._sum.completionTokens || 0);
  const limit = settings.ai_config.monthlyTokenLimitPerUser || 250000;
  if (usedThisMonth >= limit) {
    return NextResponse.json(
      { error: `Monthly AI token quota (${limit.toLocaleString()} tokens) exceeded. Contact Admin.` },
      { status: 429 }
    );
  }

  let convId = parsed.data.conversationId || null;
  if (convId) {
    const owned = await prisma.aiConversation.findFirst({
      where: { id: convId, userId: user.id },
      select: { id: true },
    });
    if (!owned) convId = null;
  }
  if (!convId) {
    const createdConv = await prisma.aiConversation.create({
      data: {
        userId: user.id,
        title: parsed.data.message.trim().slice(0, 48),
      },
    });
    convId = createdConv.id;
  } else {
    await prisma.aiConversation.update({
      where: { id: convId },
      data: { updatedAt: new Date() },
    });
  }

  const elevated = isElevatedRole(user.role);
  const [trips, bookings, expenses, docs] = await Promise.all([
    prisma.trip.findMany({
      where: elevated ? { deletedAt: null } : { ownerId: user.id, deletedAt: null },
      orderBy: { startDate: "desc" },
      take: 10,
    }),
    prisma.booking.findMany({
      where: elevated ? {} : { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    prisma.expense.findMany({
      where: elevated ? { deletedAt: null } : { userId: user.id, deletedAt: null },
      orderBy: { expenseDate: "desc" },
      take: 15,
    }),
    parsed.data.includeDocuments ? prisma.document.findMany({
      where: {
        deletedAt: null,
        extractedText: { not: null },
        ...(elevated
          ? {}
          : {
              OR: [
                { ownerId: user.id },
                { accessScope: "organization" },
                { accessScope: "department", department: user.department },
              ],
            }),
      },
      select: { title: true, category: true, extractedText: true },
      orderBy: { createdAt: "desc" },
      take: 8,
    }) : Promise.resolve([]),
  ]);

  const contextSummary = [
    `User: ${user.fullName} (Role: ${user.role})`,
    `Active Bookings (${bookings.length}): ` +
      (bookings.length
        ? bookings
            .map(
              (b) =>
                `[${b.bookingCode}] ${b.originAddress}->${b.destinationAddress} (${b.status}, ₹${Number(
                  b.totalPayableInr
                )})`
            )
            .join("; ")
        : "None"),
    `Trips (${trips.length}): ` +
      (trips.length
        ? trips
            .map(
              (t) =>
                `[${t.recordCode}] ${t.origin}->${t.destination} (${t.status}, Budget ₹${Number(
                  t.budgetInr
                )})`
            )
            .join("; ")
        : "None"),
    `Recent Expenses (${expenses.length}): ` +
      (expenses.length
        ? expenses
            .map((e) => `[${e.recordCode}] ${e.category} ₹${Number(e.amountInr)}`)
            .join("; ")
        : "None"),
  ].join("\n");

  const queryTerms = parsed.data.message
    .toLowerCase()
    .split(/\W+/)
    .filter((w) => w.length > 2);

  const scoredDocs = docs
    .map((d) => {
      const hay = `${d.title} ${d.category} ${d.extractedText || ""}`.toLowerCase();
      const score = queryTerms.reduce((acc, term) => acc + (hay.includes(term) ? 1 : 0), 0);
      return { doc: d, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const documentContext = scoredDocs
    .map(
      ({ doc }) =>
        `Document: "${doc.title}" (${doc.category})\n${(doc.extractedText || "").slice(0, 1800)}`
    )
    .join("\n---\n");

  await prisma.aiMessage.create({
    data: {
      userId: user.id,
      conversationId: convId,
      role: "user",
      content: parsed.data.message,
    },
  });

  const result = await runAiTravelAgent({
    prompt: parsed.data.message,
    contextSummary,
    documentContext,
    contextRoute: parsed.data.contextRoute,
    providerOverride: settings.ai_config.provider,
    modelOverride: settings.ai_config.model,
    usdToInrRate: settings.ai_config.usdToInrRate,
  });

  const [savedReply] = await prisma.$transaction([
    prisma.aiMessage.create({
      data: {
        userId: user.id,
        conversationId: convId,
        role: "assistant",
        content: result.reply,
        provider: `${result.provider}:${result.model}`,
        tokens: result.totalTokens,
      },
    }),
    prisma.aiUsageLog.create({
      data: {
        userId: user.id,
        provider: result.provider,
        model: result.model,
        promptTokens: result.promptTokens,
        completionTokens: result.completionTokens,
        estimatedCostUsd: result.estimatedCostUsd,
        estimatedCostInr: result.estimatedCostInr,
      },
    }),
  ]);

  await logAudit({
    actorId: user.id,
    action: "AI_CHAT",
    entityType: "AiMessage",
    entityId: savedReply.id,
    summary: `TravelOne AI query via ${result.provider}:${result.model} (${result.totalTokens} tokens)`,
  });

  return NextResponse.json({
    conversationId: convId,
    reply: savedReply,
    suggestedTrip: result.suggestedTrip,
    computedJourneys: result.computedJourneys,
  });
}
