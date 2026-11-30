import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { getAppSettings } from "@/lib/settings";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { parseJsonBody } from "@/lib/http";
import { readRecommendation } from "@/lib/booking/recommendation-token";
import { prioritySchema, eligibleOptions, rulesPick } from "@/lib/routing/route-recommendation";
import { modelRouteChoice } from "@/lib/booking/route-model";
import { estimateAiCostUsd } from "@/lib/ai";
import { prisma } from "@/lib/prisma";

const input = z.object({ token: z.string().max(25000), priority: prioritySchema }).strict();
const headers = { "Cache-Control": "private, no-store" };

export async function POST(req: Request) {
  const gate = await checkRateLimit(`route-advice:${getClientIp(req)}`, 30, 60_000);
  if (!gate.allowed) return NextResponse.json({ error: "Wait a moment before asking again." },
    { status: 429, headers: { ...headers, "Retry-After": String(gate.retryAfterSec) } });
  const parsed = await parseJsonBody(req, input);
  if (parsed.error) return parsed.error;
  const { token, priority } = parsed.data;
  const options = readRecommendation(token);
  if (!options) return NextResponse.json({ error: "These results expired. Search again to get a recommendation." },
    { status: 409, headers });

  const index = rulesPick(options, priority);
  const fallback = () => NextResponse.json({ index, source: "rules" }, { headers });
  const eligible = eligibleOptions(options, priority);
  // Exact numerical priorities are better answered directly; only balanced trade-offs need a model.
  if (priority !== "balanced" || eligible.length < 2 || options.length > 16 || process.env.PLANNER_MODEL_ENABLED !== "true") return fallback();

  try {
    const user = await getCurrentUser();
    if (!user || !hasPermission(user.role, "ai:use")) return fallback();
    const settings = await getAppSettings();
    const { provider, model, monthlyTokenLimitPerUser, usdToInrRate } = settings.ai_config;
    if (!settings.enabled_modules.ai || (provider !== "openai" && provider !== "gemini")) return fallback();
    const key = (provider === "gemini" ? process.env.GEMINI_API_KEY : process.env.OPENAI_API_KEY)?.trim();
    const userModelLimit = await checkRateLimit(`planner-model:${user.id}`, 4, 60 * 60_000);
    if (!key || !userModelLimit.allowed) return fallback();
    const globalModelLimit = await checkRateLimit("planner-model-global", 12, 60 * 60_000);
    if (!globalModelLimit.allowed) return fallback();

    const month = new Date();
    month.setUTCDate(1);
    month.setUTCHours(0, 0, 0, 0);
    const agg = await prisma.aiUsageLog.aggregate({
      where: { userId: user.id, createdAt: { gte: month } },
      _sum: { promptTokens: true, completionTokens: true },
    });
    const used = (agg._sum.promptTokens || 0) + (agg._sum.completionTokens || 0);
    if (used + 3000 > (monthlyTokenLimitPerUser || 250000)) return fallback();
    const result = await modelRouteChoice({ options, eligible, provider, model, key });
    if (!result) return fallback();
    const cost = estimateAiCostUsd(provider, result.promptTokens, result.completionTokens);
    await prisma.aiUsageLog.create({ data: {
      userId: user.id, provider, model, promptTokens: result.promptTokens,
      completionTokens: result.completionTokens, estimatedCostUsd: cost, estimatedCostInr: cost * usdToInrRate,
    } });
    return result.index === null ? fallback() : NextResponse.json({ index: result.index, source: "ai" }, { headers });
  } catch {
    return fallback();
  }
}
