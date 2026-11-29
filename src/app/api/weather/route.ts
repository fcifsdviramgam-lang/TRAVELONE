import { NextResponse } from "next/server";
import { resolveHub } from "@/lib/providers/hubs";
import { fetchDestinationWeather } from "@/lib/weather";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const destination = searchParams.get("destination")?.trim();
  if (!destination) {
    return NextResponse.json({ error: "destination query parameter is required" }, { status: 400 });
  }
  const { hub } = resolveHub(destination);
  const weather = await fetchDestinationWeather(hub.city, hub.lat, hub.lng);
  return NextResponse.json({ weather });
}
