import { NextResponse } from "next/server";
import { z } from "zod";
import { parseJsonBody } from "@/lib/http";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { createDuffelLiveClient, isDuffelLiveToken } from "@/lib/providers/duffel-live";

export const dynamic = "force-dynamic";

const schema = z.object({ offerId: z.string().regex(/^off_[A-Za-z0-9]{1,100}$/) });

export async function POST(req: Request) {
  const rate = await checkRateLimit(`duffel-live-recheck:${getClientIp(req)}`, 10, 60_000);
  if (!rate.allowed) return NextResponse.json({ error: "Please wait before checking this offer again." }, { status: 429 });
  const parsed = await parseJsonBody(req, schema);
  if (parsed.error) return parsed.error;
  const token = process.env.DUFFEL_API_KEY?.trim();
  if (!isDuffelLiveToken(token)) return NextResponse.json({ error: "A Duffel live-mode token is required." }, { status: 503 });

  try {
    const offer = await createDuffelLiveClient(token).recheck(parsed.data.offerId);
    return NextResponse.json({ offer, checkedAt: new Date().toISOString() }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return NextResponse.json({ error: "This offer expired or could not be rechecked. Search again before booking." }, {
      status: 502,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
}
