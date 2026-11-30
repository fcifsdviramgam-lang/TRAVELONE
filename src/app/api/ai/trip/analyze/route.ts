import { NextResponse } from "next/server";
import { z } from "zod";
import { parseJsonBody } from "@/lib/http";
import { analyzeTripRequestHybrid } from "@/lib/ai/requirement-analyzer";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const analyzeSchema = z.object({
  prompt: z.string().min(3, "Describe your travel request in a few words.").max(2000),
});

export async function POST(req: Request) {
  const rl = await checkRateLimit(`ai-analyze:${getClientIp(req)}`, 40, 10 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: `Rate limit reached. Wait ${rl.retryAfterSec}s.` },
      { status: 429 }
    );
  }

  const parsed = await parseJsonBody(req, analyzeSchema);
  if (parsed.error) return parsed.error;

  const requirements = await analyzeTripRequestHybrid(parsed.data.prompt);
  return NextResponse.json({
    requirements,
    readyToSearch: requirements.missingEssentialFields.length === 0,
  });
}
