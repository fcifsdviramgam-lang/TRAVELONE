import { z } from "zod";

export const doorPointSchema = z.object({
  lat: z.number().min(6).max(38),
  lng: z.number().min(67).max(98),
});
export type DoorPoint = z.infer<typeof doorPointSchema>;
export type Place = DoorPoint & { label: string; areaOnly?: boolean };

export function photonPlaces(body: unknown): Place[] {
  if (!body || typeof body !== "object" || !("features" in body) || !Array.isArray(body.features)) return [];
  const found = new Map<string, Place>();
  for (const item of body.features.slice(0, 8)) {
    if (!item || item.properties?.countrycode?.toString().toUpperCase() !== "IN") continue;
    const [lng, lat] = Array.isArray(item.geometry?.coordinates) ? item.geometry.coordinates : [];
    const point = doorPointSchema.safeParse({ lat, lng });
    if (!point.success) continue;
    const p = item.properties;
    const street = [p.housenumber, p.street].filter(v => typeof v === "string").join(" ");
    const parts = [p.name, street, p.district, p.city, p.county, p.state, p.postcode]
      .filter((v): v is string => typeof v === "string" && !!v.trim()).map(v => v.trim());
    const label = [...new Set(parts)].join(", ").slice(0, 240);
    const areaOnly = p.type !== "house" && !(typeof p.housenumber === "string" && p.housenumber.trim());
    if (label) found.set(`${lat},${lng}`, { ...point.data, label, ...(areaOnly ? { areaOnly: true } : {}) });
  }
  return [...found.values()];
}

export function toPixels(point: DoorPoint, zoom: number) {
  const world = 256 * 2 ** zoom;
  const rad = point.lat * Math.PI / 180;
  return { x: (point.lng + 180) / 360 * world,
    y: (1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2 * world };
}

export function fromPixels(x: number, y: number, zoom: number): DoorPoint {
  const world = 256 * 2 ** zoom;
  return {
    lng: Math.max(67, Math.min(98, x / world * 360 - 180)),
    lat: Math.max(6, Math.min(38, Math.atan(Math.sinh(Math.PI * (1 - 2 * y / world))) * 180 / Math.PI)),
  };
}

export function pinLabel(point: DoorPoint) {
  return `Map pin (${point.lat.toFixed(5)}, ${point.lng.toFixed(5)})`;
}

export function doorSelectionIssue(origin?: DoorPoint | null, destination?: DoorPoint | null): string | null {
  if (!origin || !destination) return "Select both doors using an address result, a map pin, or your current pickup location.";
  if (Math.abs(origin.lat - destination.lat) < 0.00005 && Math.abs(origin.lng - destination.lng) < 0.00005) {
    return "Select different pickup and drop-off locations.";
  }
  return null;
}
