import { NextResponse } from "next/server";
import { explicitMumbaiAirport, INDIAN_HUBS, resolveHub } from "@/lib/providers/hubs";
import { fetchDestinationWeather } from "@/lib/weather";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const destination = searchParams.get("destination")?.trim();
  if (!destination || destination.length > 180) {
    return NextResponse.json({ error: "destination query parameter is required" }, { status: 400 });
  }
  const { hub } = resolveHub(destination);
  if (!INDIAN_HUBS.includes(hub) && !explicitMumbaiAirport(destination)) {
    return NextResponse.json({ error: "Choose a supported city." }, { status: 422 });
  }
  const weather = await fetchDestinationWeather(hub.city, hub.lat, hub.lng);
  return NextResponse.json({ weather });
}
