import { createHmac, timingSafeEqual } from "node:crypto";
import type { RecheckedFlight, CancellationQuote } from "@/lib/providers/duffel-sandbox";

export function flightApprovalFacts(o: RecheckedFlight) {
  return [o.id, o.amount, o.currency, o.passengerId, o.legs, o.refundBeforeDeparture] as const;
}
export function cancellationApprovalFacts(c: CancellationQuote) {
  return [c.id, c.orderId, c.amount, c.currency, c.destination, c.expiresAt] as const;
}

function sign(key: string, actor: string, step: "book" | "cancel", facts: readonly unknown[], expires: number) {
  return createHmac("sha256", key).update(JSON.stringify(["duffel-test-v1", actor, step, expires, facts])).digest("hex");
}

export function approveToken(key: string, actor: string, step: "book" | "cancel", facts: readonly unknown[],
  deadline: string | null, now = Date.now()) {
  const expires = Math.min(now + 10 * 60_000, deadline ? Date.parse(deadline) : Infinity);
  return `${expires}.${sign(key, actor, step, facts, expires)}`;
}
export function matchesApproval(token: string, key: string, actor: string, step: "book" | "cancel",
  facts: readonly unknown[], now = Date.now()) {
  if (!/^\d{13}\.[a-f0-9]{64}$/.test(token)) return false;
  const [expires, signature] = token.split(".");
  if (Number(expires) <= now) return false;
  return timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(sign(key, actor, step, facts, Number(expires)), "hex"));
}
