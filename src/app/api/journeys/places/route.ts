import { NextResponse } from "next/server";
import { z } from "zod";
import { parseJsonBody } from "@/lib/http";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { explicitMumbaiAirport } from "@/lib/providers/hubs";
import { photonPlaces } from "@/lib/routing/door-location";

const input = z.object({ query: z.string().trim().min(3).max(180) }).strict();
const headers = { "Cache-Control": "private, no-store" };

export async function POST(req: Request) {
  const parsed = await parseJsonBody(req, input);
  if (parsed.error) return parsed.error;
  const airport = explicitMumbaiAirport(parsed.data.query);
  if (airport && !/\b(?:t\s*\d|terminal\s*\d)\b/i.test(parsed.data.query)) {
    return NextResponse.json({ places: [{ label: airport.airportName, lat: airport.airportLat,
      lng: airport.airportLng, areaOnly: true }] }, { headers });
  }
  const ip = await checkRateLimit(`place-ip:${getClientIp(req)}`, 10, 60_000);
  const global = ip.allowed ? await checkRateLimit("photon-global", 1, 1000) : ip;
  if (!global.allowed) return NextResponse.json({ error: "Please wait a moment before searching again." }, {
    status: 429, headers: { ...headers, "Retry-After": String(global.retryAfterSec) },
  });
  const url = new URL("https://photon.komoot.io/api/");
  url.search = new URLSearchParams({ q: parsed.data.query, limit: "6", countrycode: "IN" }).toString();
  try {
    const res = await fetch(url, { headers: { "User-Agent": "TravelOne Planner (travel-one-c0u1.onrender.com)" },
      signal: AbortSignal.timeout(5000), cache: "no-store", redirect: "error" });
    if (!res.ok) throw new Error("Unavailable");
    return NextResponse.json({ places: photonPlaces(await res.json()) }, { headers });
  } catch {
    return NextResponse.json({ error: "Address search is unavailable. You can still select a map pin." },
      { status: 503, headers });
  }
}
