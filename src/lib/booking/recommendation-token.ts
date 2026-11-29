import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { getAuthSecretRaw } from "@/lib/auth";
import { summarySchema, routeFacts, type RouteFacts } from "@/lib/routing/route-recommendation";
import type { CompleteJourneyOption } from "@/lib/providers/types";

const payloadSchema = z.object({ exp: z.number().int(), options: z.array(summarySchema).min(1).max(128) }).strict();

function digest(payload: string) {
  return createHmac("sha256", getAuthSecretRaw()).update("plan-advice-v1:" + payload).digest("hex");
}

export function signRecommendation(options: CompleteJourneyOption[], now = Date.now()): string | null {
  const snapshot = payloadSchema.safeParse({ exp: now + 30 * 60_000, options: options.map(routeFacts) });
  if (!snapshot.success) return null;
  const payload = Buffer.from(JSON.stringify(snapshot.data)).toString("base64url");
  return payload + "." + digest(payload);
}

export function readRecommendation(token: string, now = Date.now()): RouteFacts[] | null {
  if (token.length > 25000 || !/^[\w-]+\.[a-f0-9]{64}$/.test(token)) return null;
  const [payload, sig] = token.split(".");
  if (!timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(digest(payload), "hex"))) return null;
  try {
    const parsed = payloadSchema.safeParse(JSON.parse(Buffer.from(payload, "base64url").toString("utf8")));
    return parsed.success && parsed.data.exp > now ? parsed.data.options : null;
  } catch {
    return null;
  }
}
