export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

export interface ProviderHealthMetrics {
  provider: string;
  state: CircuitState;
  totalCalls: number;
  successCount: number;
  failureCount: number;
  consecutiveFailures: number;
  avgLatencyMs: number;
  failureRatePct: number;
  lastError: string | null;
  lastCheckedAt: string | null;
  openedUntil: string | null;
}

interface InternalStats {
  state: CircuitState;
  totalCalls: number;
  successCount: number;
  failureCount: number;
  consecutiveFailures: number;
  totalLatencyMs: number;
  lastError: string | null;
  lastCheckedAt: number | null;
  openedUntilMs: number | null;
}

const FAILURE_THRESHOLD = 4;
const COOLDOWN_MS = 60_000;
const registry = new Map<string, InternalStats>();

function getOrCreate(provider: string): InternalStats {
  let entry = registry.get(provider);
  if (!entry) {
    entry = {
      state: "CLOSED",
      totalCalls: 0,
      successCount: 0,
      failureCount: 0,
      consecutiveFailures: 0,
      totalLatencyMs: 0,
      lastError: null,
      lastCheckedAt: null,
      openedUntilMs: null,
    };
    registry.set(provider, entry);
  }
  return entry;
}

export function canCallProvider(provider: string, nowMs = Date.now()): boolean {
  const entry = getOrCreate(provider);
  if (entry.state === "CLOSED") return true;
  if (entry.state === "OPEN") {
    if (entry.openedUntilMs && nowMs >= entry.openedUntilMs) {
      entry.state = "HALF_OPEN";
      return true;
    }
    return false;
  }
  return true; // HALF_OPEN allows probe call
}

export function recordProviderSuccess(provider: string, latencyMs: number, nowMs = Date.now()) {
  const entry = getOrCreate(provider);
  entry.totalCalls += 1;
  entry.successCount += 1;
  entry.consecutiveFailures = 0;
  entry.totalLatencyMs += Math.max(0, latencyMs);
  entry.lastCheckedAt = nowMs;
  entry.state = "CLOSED";
  entry.openedUntilMs = null;
}

export function recordProviderFailure(
  provider: string,
  errorMessage: string,
  latencyMs: number,
  nowMs = Date.now()
) {
  const entry = getOrCreate(provider);
  entry.totalCalls += 1;
  entry.failureCount += 1;
  entry.consecutiveFailures += 1;
  entry.totalLatencyMs += Math.max(0, latencyMs);
  entry.lastError = errorMessage.slice(0, 200);
  entry.lastCheckedAt = nowMs;

  if (entry.consecutiveFailures >= FAILURE_THRESHOLD) {
    entry.state = "OPEN";
    entry.openedUntilMs = nowMs + COOLDOWN_MS;
  }
}

export function resetCircuitBreaker(provider?: string) {
  if (provider) registry.delete(provider);
  else registry.clear();
}

export function getAllProviderHealth(): ProviderHealthMetrics[] {
  const defaults = [
    "TravelOne-PartnerDB",
    "TravelOne-Sandbox-Rail",
    "TravelOne-Sandbox-Flight",
    "TravelOne-Sandbox-Bus",
    "TravelOne-Sandbox-Mobility",
    "OpenMeteo-Weather",
  ];
  for (const d of defaults) getOrCreate(d);

  return Array.from(registry.entries()).map(([provider, s]) => ({
    provider,
    state: s.state,
    totalCalls: s.totalCalls,
    successCount: s.successCount,
    failureCount: s.failureCount,
    consecutiveFailures: s.consecutiveFailures,
    avgLatencyMs: s.totalCalls > 0 ? Math.round(s.totalLatencyMs / s.totalCalls) : 0,
    failureRatePct:
      s.totalCalls > 0 ? Math.round((s.failureCount / s.totalCalls) * 1000) / 10 : 0,
    lastError: s.lastError,
    lastCheckedAt: s.lastCheckedAt ? new Date(s.lastCheckedAt).toISOString() : null,
    openedUntil: s.openedUntilMs ? new Date(s.openedUntilMs).toISOString() : null,
  }));
}
