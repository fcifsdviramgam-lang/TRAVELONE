import { NextResponse } from "next/server";
import { getCurrentUser, hasPermission } from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { getS3Config, verifyS3Connection } from "@/lib/s3";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(user.role, "settings:manage")) {
    return NextResponse.json({ error: "Admin permission required." }, { status: 403 });
  }

  const rate = await checkRateLimit(`storage-check:${getClientIp(req)}`, 3, 60_000);
  if (!rate.allowed) return NextResponse.json({ error: "Please wait before checking storage again." }, { status: 429 });

  const config = getS3Config();
  if (!config) {
    return NextResponse.json({ status: "unconfigured", error: "S3-compatible storage is not configured." }, { status: 503 });
  }

  const startedAt = Date.now();
  try {
    await verifyS3Connection(config);
    return NextResponse.json({ status: "ready", checkedAt: new Date().toISOString(), durationMs: Date.now() - startedAt }, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return NextResponse.json({ status: "failed", checkedAt: new Date().toISOString(), error: "S3 storage check failed. Verify the endpoint, bucket, region, and object access permissions." }, {
      status: 502,
      headers: { "Cache-Control": "private, no-store" },
    });
  }
}
