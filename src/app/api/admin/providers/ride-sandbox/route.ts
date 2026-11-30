import { NextResponse } from "next/server";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { checkRateLimit } from "@/lib/rate-limit";
import { parseJsonBody } from "@/lib/http";
import { checkRideSandbox, rideSandboxStatus, rideTrialInput } from "@/lib/providers/ride-sandbox";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store" };

async function authorize() {
  const user = await getCurrentUser();
  if (!user) return { error: NextResponse.json({ error: "Sign in required" }, { status: 401, headers }) };
  if (!hasPermission(user.role, "settings:manage")) {
    return { error: NextResponse.json({ error: "Admin permission required" }, { status: 403, headers }) };
  }
  return { user };
}

export async function GET() {
  const auth = await authorize();
  if (auth.error) return auth.error;
  return NextResponse.json(rideSandboxStatus(), { headers });
}

export async function POST(req: Request) {
  const auth = await authorize();
  if (auth.error) return auth.error;
  const rate = await checkRateLimit(`ride-sandbox:${auth.user.id}`, 8, 60_000);
  if (!rate.allowed) {
    return NextResponse.json({ error: "Please wait before testing again." }, {
      status: 429, headers: { ...headers, "Retry-After": String(rate.retryAfterSec) },
    });
  }
  const parsed = await parseJsonBody(req, rideTrialInput);
  if (parsed.error) return parsed.error;
  const result = await checkRideSandbox(parsed.data);
  return NextResponse.json(result, { headers, status: result.status === "provider_error" ? 502 : 200 });
}
