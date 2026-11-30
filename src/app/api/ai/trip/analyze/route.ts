import { NextResponse } from "next/server";
import { z } from "zod";
import { parseJsonBody } from "@/lib/http";
import { analyzeNaturalLanguageTripRequest, analyzeTripRequestHybrid, tripContextSchema } from "@/lib/ai/requirement-analyzer";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { getCurrentUser, hasPermission } from "@/lib/auth";

const analyzeSchema = z.object({
  prompt: z.string().min(3, "Describe your travel request in a few words.").max(2000),
  previous: tripContextSchema.optional(),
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

  const { prompt, previous } = parsed.data;
  let requirements = analyzeNaturalLanguageTripRequest(prompt, previous);
  if (!previous && (!requirements.pickupAddress || !requirements.destinationAddress) &&
      process.env.TRIP_GEMINI_EXTRACTION_ENABLED === "true" && process.env.GEMINI_API_KEY?.trim()) {
    const user = await getCurrentUser();
    if (user && hasPermission(user.role, "ai:use")) {
      const account = await checkRateLimit(`trip-gemini:${user.id}`, 3, 60 * 60_000);
      const global = account.allowed && await checkRateLimit("trip-gemini-global", 12, 60 * 60_000);
      if (global && global.allowed) requirements = await analyzeTripRequestHybrid(prompt, true);
    }
  }
  return NextResponse.json({
    requirements,
    readyToSearch: requirements.missingEssentialFields.length === 0,
  });
}
