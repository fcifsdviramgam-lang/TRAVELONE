import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, hasPermission } from "@/lib/auth";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "users:view")) {
    return NextResponse.json({ error: "Admin role required" }, { status: 403 });
  }

  const logs = await prisma.aiUsageLog.findMany({
    include: { user: { select: { fullName: true, email: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  let totalTokens = 0;
  let totalCostUsd = 0;
  let totalCostInr = 0;
  const byUserMap = new Map<
    string,
    { fullName: string; email: string; requests: number; tokens: number; costInr: number }
  >();

  for (const log of logs) {
    const tokens = log.promptTokens + log.completionTokens;
    const usd = Number(log.estimatedCostUsd);
    const inr = Number(log.estimatedCostInr);
    totalTokens += tokens;
    totalCostUsd += usd;
    totalCostInr += inr;

    const current = byUserMap.get(log.userId) ?? {
      fullName: log.user.fullName,
      email: log.user.email,
      requests: 0,
      tokens: 0,
      costInr: 0,
    };
    current.requests += 1;
    current.tokens += tokens;
    current.costInr += inr;
    byUserMap.set(log.userId, current);
  }

  return NextResponse.json({
    summary: {
      totalRequests: logs.length,
      totalTokens,
      totalCostUsd,
      totalCostInr,
    },
    byUser: Array.from(byUserMap.values()).sort((a, b) => b.tokens - a.tokens),
  });
}
