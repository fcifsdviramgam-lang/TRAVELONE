import { prisma } from "@/lib/prisma";

interface Bucket {
  timestamps: number[];
  lastSeen: number;
}

const MAX_TEST_BUCKETS = 5000;
const testBuckets = new Map<string, Bucket>();
let checksSincePrune = 0;

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
}

function checkInMemory(key: string, maxRequests: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  for (const [bucketKey, bucket] of testBuckets) {
    if (now - bucket.lastSeen > Math.max(windowMs, 15 * 60 * 1000)) testBuckets.delete(bucketKey);
  }
  while (testBuckets.size >= MAX_TEST_BUCKETS) {
    const oldest = testBuckets.keys().next().value;
    if (!oldest) break;
    testBuckets.delete(oldest);
  }

  const cutoff = now - windowMs;
  const bucket = testBuckets.get(key) ?? { timestamps: [], lastSeen: now };
  bucket.timestamps = bucket.timestamps.filter((timestamp) => timestamp > cutoff);
  bucket.lastSeen = now;
  if (bucket.timestamps.length >= maxRequests) {
    const first = bucket.timestamps[0] ?? now;
    testBuckets.set(key, bucket);
    return {
      allowed: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((first + windowMs - now) / 1000)),
    };
  }
  bucket.timestamps.push(now);
  testBuckets.set(key, bucket);
  return { allowed: true, remaining: Math.max(0, maxRequests - bucket.timestamps.length), retryAfterSec: 0 };
}

/**
 * Uses PostgreSQL in production so limits are shared across Render instances
 * and process restarts. The in-memory branch is only for deterministic tests.
 * Rate-limit counters use namespaced AppSetting rows to avoid a deploy-time
 * schema migration for this ephemeral application state.
 */
export async function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): Promise<RateLimitResult> {
  if (process.env.NODE_ENV === "test") return checkInMemory(key, maxRequests, windowMs);

  const now = new Date();
  const storageKey = `rate-limit:${key}`;
  const expiresAt = new Date(now.getTime() + windowMs);
  const rows = await prisma.$queryRaw<Array<{ count: number; window_start: Date }>>`
    INSERT INTO "AppSetting" ("key", "value", "updatedAt")
    VALUES (
      ${storageKey},
      jsonb_build_object('windowStart', ${now}::timestamptz, 'count', 1, 'expiresAt', ${expiresAt}::timestamptz),
      ${now}
    )
    ON CONFLICT ("key") DO UPDATE SET
      "value" = CASE
        WHEN ("AppSetting"."value"->>'windowStart')::timestamptz + (${windowMs} * INTERVAL '1 millisecond') <= ${now}
        THEN jsonb_build_object('windowStart', ${now}::timestamptz, 'count', 1, 'expiresAt', ${expiresAt}::timestamptz)
        ELSE jsonb_set("AppSetting"."value", '{count}', to_jsonb(("AppSetting"."value"->>'count')::integer + 1), true)
      END,
      "updatedAt" = ${now}
    RETURNING ("value"->>'count')::integer AS count, ("value"->>'windowStart')::timestamptz AS window_start
  `;

  const row = rows[0];
  if (!row) throw new Error("Rate limit counter could not be persisted.");

  if (++checksSincePrune % 256 === 0) {
    void prisma.$executeRaw`DELETE FROM "AppSetting" WHERE "key" LIKE 'rate-limit:%' AND ("value"->>'expiresAt')::timestamptz < NOW()`.catch(() => undefined);
  }

  const retryAfterSec = Math.max(
    1,
    Math.ceil((row.window_start.getTime() + windowMs - Date.now()) / 1000)
  );
  return {
    allowed: row.count <= maxRequests,
    remaining: Math.max(0, maxRequests - row.count),
    retryAfterSec: row.count > maxRequests ? retryAfterSec : 0,
  };
}

export function getRateLimitBucketCount(): number {
  return testBuckets.size;
}

export function getClientIp(req: Request): string {
  // Prefer single-hop proxy headers (Render/Cloudflare/Vercel) before XFF.
  const cfIp = req.headers.get("cf-connecting-ip");
  if (cfIp) return cfIp.trim();
  const realIp = req.headers.get("x-real-ip");
  if (realIp) return realIp.trim();
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const parts = xff.split(",").map((s) => s.trim()).filter(Boolean);
    return parts[parts.length - 1] || "unknown";
  }
  return "unknown";
}
