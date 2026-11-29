import crypto from "crypto";
import { getAuthSecretRaw } from "@/lib/auth";

export interface QuotableSegment {
  segmentOrder: number;
  mode: string;
  providerName: string;
  fromName: string;
  toName: string;
  fareInr: number;
  partnerRouteId?: string | null;
}

function canonicalSegmentsPayload(segments: QuotableSegment[]): string {
  const normalized = [...segments]
    .sort((a, b) => a.segmentOrder - b.segmentOrder)
    .map((s) => ({
      o: s.segmentOrder,
      m: s.mode,
      p: s.providerName,
      f: s.fromName,
      t: s.toName,
      inr: Math.round(Number(s.fareInr) || 0),
      pr: s.partnerRouteId || null,
    }));
  return JSON.stringify(normalized);
}

/**
 * Signs deterministic search quotes with HMAC-SHA256 (30-minute TTL)
 * so checkout cannot tamper with demo or estimated fares.
 */
export function signJourneyQuote(
  segments: QuotableSegment[],
  ttlMinutes = 30
): string {
  const exp = Date.now() + ttlMinutes * 60_000;
  const payload = `${exp}.${canonicalSegmentsPayload(segments)}`;
  const sig = crypto
    .createHmac("sha256", getAuthSecretRaw())
    .update(payload, "utf8")
    .digest("hex");
  return `${exp}.${sig}`;
}

export function verifyJourneyQuote(
  segments: QuotableSegment[],
  quoteToken: string | undefined | null,
  nowMs = Date.now()
): { valid: boolean; reason?: string } {
  if (!quoteToken || !quoteToken.includes(".")) {
    return { valid: false, reason: "Missing fare quote signature. Please re-run your journey search." };
  }
  const [expStr, sigHex] = quoteToken.split(".");
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < nowMs) {
    return { valid: false, reason: "Fare quote has expired. Please refresh your journey search." };
  }
  const expectedPayload = `${exp}.${canonicalSegmentsPayload(segments)}`;
  const expectedSig = crypto
    .createHmac("sha256", getAuthSecretRaw())
    .update(expectedPayload, "utf8")
    .digest("hex");

  try {
    const ok = crypto.timingSafeEqual(
      Buffer.from(expectedSig, "hex"),
      Buffer.from(sigHex, "hex")
    );
    return ok ? { valid: true } : { valid: false, reason: "Fare quote mismatch detected." };
  } catch {
    return { valid: false, reason: "Malformed fare quote signature." };
  }
}
