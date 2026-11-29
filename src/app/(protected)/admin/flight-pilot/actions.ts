"use server";

import { getCurrentUser, hasPermission } from "@/lib/auth";
import { createDuffelSandbox, isTestToken, validSearch, type TestFlight } from "@/lib/providers/duffel-sandbox";

export type PilotState = { error?: string; offers?: TestFlight[]; rechecked?: TestFlight };
const nextRequestAt = new Map<string, number>();

export async function runFlightPilot(_previous: PilotState, data: FormData): Promise<PilotState> {
  const user = await getCurrentUser();
  if (!user || !hasPermission(user.role, "settings:manage")) return { error: "Admin permission required." };
  const token = process.env.DUFFEL_TEST_TOKEN;
  if (!isTestToken(token)) return { error: "A server-side Duffel test token is required." };

  const now = Date.now();
  for (const [id, until] of nextRequestAt) {
    if (until <= now) nextRequestAt.delete(id);
  }
  if (nextRequestAt.has(user.id)) return { error: "Please wait a few seconds before retrying." };

  const api = createDuffelSandbox(token);
  try {
    const recheck = data.get("recheck");
    if (typeof recheck === "string") {
      nextRequestAt.set(user.id, now + 2500);
      return { rechecked: await api.recheck(recheck) };
    }
    const origin = String(data.get("origin") ?? "").trim().toUpperCase();
    const destination = String(data.get("destination") ?? "").trim().toUpperCase();
    const date = String(data.get("date") ?? "");
    if (!validSearch(origin, destination, date)) {
      return { error: "Enter two different three-letter airport codes and a valid departure date." };
    }
    nextRequestAt.set(user.id, now + 2500);
    return { offers: await api.search(origin, destination, date) };
  } catch {
    return { error: "Duffel could not verify this test request. Try another search or check the test configuration." };
  }
}
