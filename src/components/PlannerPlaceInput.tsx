"use client";

import { useEffect, useState } from "react";
import { MapPin, Search } from "lucide-react";
import { useLanguage } from "@/components/LanguageContext";
import { resolveHub, INDIAN_HUBS, explicitMumbaiAirport } from "@/lib/providers/hubs";
import { fromPixels, pinLabel, toPixels, type DoorPoint, type Place } from "@/lib/routing/door-location";


export default function PlannerPlaceInput({ name, value, point, onChange }: {
  name: string; value: string; point: DoorPoint | null;
  onChange: (label: string, point?: DoorPoint) => void;
}) {
  const { t } = useLanguage();
  const [panel, setPanel] = useState<"search" | "map" | null>(null);
  const [places, setPlaces] = useState<Place[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [controller, setController] = useState<AbortController | null>(null);
  useEffect(() => () => controller?.abort(), [controller]);
  const [center, setCenter] = useState<DoorPoint>({ lat: 22.8, lng: 73.1 });
  const [zoom, setZoom] = useState(13);
  const [draft, setDraft] = useState<DoorPoint>(center);
  const [tileError, setTileError] = useState(false);
  const [pinName, setPinName] = useState("");

  function showMap(place?: Place) {
    controller?.abort(); setBusy(false); setMessage(""); setPlaces([]);
    const hub = resolveHub(value).hub;
    const known = INDIAN_HUBS.includes(hub);
    const airport = explicitMumbaiAirport(value);
    const airportCenter = airport ? { lat: airport.airportLat!, lng: airport.airportLng! } : null;
    const starting = place || point || airportCenter || (known ? { lat: hub.lat, lng: hub.lng } : { lat: 22.8, lng: 73.1 });
    setCenter(starting); setDraft(starting); setZoom(place || point || airportCenter ? 17 : known ? 13 : 7);
    setPinName(place && !place.areaOnly ? place.label : (point || airport) && !value.startsWith("Map pin (") ? value : "");
    setTileError(false); setPanel("map");
  }

  async function lookup() {
    if (busy) return;
    setPanel("search"); setPlaces([]); setMessage("");
    if (value.trim().length < 3 || value.length > 180) {
      setMessage(t("enterPlacePin")); return;
    }
    const request = new AbortController();
    setController(request); setBusy(true);
    try {
      const res = await fetch("/api/journeys/places", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: value }), signal: request.signal,
      });
      const data = await res.json();
      if (request.signal.aborted) return;
      setPlaces(res.ok ? data.places : []);
      setMessage(res.ok ? (data.places.length ? t("chooseMatchingAddress") :
        t("noAddressMatches")) : data.error);
    } catch {
      if (!request.signal.aborted) setMessage(t("addressUnavailable"));
    } finally {
      if (!request.signal.aborted) setBusy(false);
    }
  }

  const pixel = toPixels(center, zoom);
  const dot = toPixels(draft, zoom);
  const tiles = [-1, 0, 1].flatMap(dx => [-1, 0, 1].map(dy => ({
    x: Math.floor(pixel.x / 256) + dx, y: Math.floor(pixel.y / 256) + dy,
  })));
  function move(dx: number, dy: number) {
    const next = fromPixels(pixel.x + dx, pixel.y + dy, zoom);
    setCenter(next); setDraft(next);
  }

  return (
    <div role="group" aria-label={`${name} selection`} className="space-y-1">
      <input required value={value} aria-label={name} maxLength={240}
        placeholder={`${name}: ${t("addressPlaceholder")}`} className="w-full px-3 py-2 cos-input text-xs"
        onChange={(event) => {
          controller?.abort(); setBusy(false); setPanel(null); setPlaces([]); setMessage("");
          onChange(event.target.value);
        }} />
      <div className="flex flex-wrap gap-x-2 gap-y-1 text-[11px]">
        <button type="button" className="text-blue-600 dark:text-blue-300 underline" onClick={lookup} disabled={busy}>
          <Search className="inline h-3 w-3 mr-0.5" />{busy ? t("findingAddress") : t("findAddress")}
        </button>
        <button type="button" className="text-blue-600 dark:text-blue-300 underline" onClick={() => showMap()}>
          <MapPin className="inline h-3 w-3 mr-0.5" />{t("chooseOnMap")}
        </button>
        {point && <span className="text-emerald-700 dark:text-emerald-300">{t("pinConfirmed")}</span>}
      </div>
      <p className="text-[10px] text-slate-500">{t("photonNotice")}</p>
      {panel === "search" && <div className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs">
        <p role="status">{message}</p>
        <ul className="divide-y divide-slate-200 dark:divide-slate-700">
          {places.map(place => <li key={pinLabel(place)} className="py-1 flex justify-between gap-2">
            <button type="button" className="text-left underline" onClick={() => {
              if (place.areaOnly) showMap(place);
              else { onChange(place.label, { lat: place.lat, lng: place.lng }); setPanel(null); }
            }}>{place.label}{place.areaOnly && ` ${t("areaPlacePin")}`}</button>
            {!place.areaOnly && <button type="button" className="shrink-0 underline" onClick={() => showMap(place)}>{t("adjustPin")}</button>}
          </li>)}
        </ul>
        <button type="button" className="underline" onClick={() => {
          controller?.abort(); setBusy(false); setPanel(null);
        }}>{t("close")}</button>
      </div>}
      {panel === "map" && <div className="p-2 space-y-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs">
        <p>{t("movePinInstruction")}</p>
        <div className="relative w-full max-w-[480px] h-48 overflow-hidden rounded-md bg-slate-200 dark:bg-slate-800">
          <button type="button" aria-label={t("selectPinKeyboard")}
            className="absolute inset-0 w-full cursor-crosshair"
            onKeyDown={e => {
              const directions: Record<string, [number, number]> = { ArrowUp: [0,-45], ArrowDown: [0,45], ArrowLeft: [-45,0], ArrowRight: [45,0] };
              const dir = directions[e.key];
              if (dir) { e.preventDefault(); move(...dir); }
            }}
            onClick={e => {
              if (e.detail === 0) return;
              const box = e.currentTarget.getBoundingClientRect();
              setDraft(fromPixels(pixel.x + e.clientX - box.left - box.width / 2,
                pixel.y + e.clientY - box.top - box.height / 2, zoom));
            }}>
            {tiles.map(tile => <img key={`${zoom}/${tile.x}/${tile.y}`}
              alt="" draggable={false} width={256} height={256}
              onError={() => setTileError(true)}
              src={`https://tile.openstreetmap.org/${zoom}/${tile.x}/${tile.y}.png`}
              className="absolute max-w-none pointer-events-none" style={{
                left: `calc(50% + ${tile.x * 256 - pixel.x}px)`,
                top: `calc(50% + ${tile.y * 256 - pixel.y}px)`,
              }} />)}
            <MapPin className="absolute w-6 h-6 text-red-700 fill-red-100 pointer-events-none"
              style={{ left: `calc(50% + ${dot.x - pixel.x - 12}px)`, top: `calc(50% + ${dot.y - pixel.y - 22}px)` }} />
          </button>
          <a className="absolute bottom-0 right-0 bg-white text-slate-800 px-1 text-[10px] underline"
            href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>
        </div>
        {tileError && <p role="status">{t("mapTilesFailed")}</p>}
        <div className="flex gap-2 flex-wrap">
          {([["↑", "North", 0, -80], ["↓", "South", 0, 80], ["←", "West", -80, 0], ["→", "East", 80, 0]] as const)
            .map(([icon, label, x, y]) => <button key={label} aria-label={`Move ${label.toLowerCase()}`} type="button"
              className="px-2 py-1 rounded border" onClick={() => move(x, y)}>{icon}</button>)}
          {([-1, 1] as const).map(z => <button key={z} type="button" aria-label={z === 1 ? "Zoom in" : "Zoom out"}
            className="px-2 py-1 rounded border" onClick={() => {
              setCenter(draft); setTileError(false);
              setZoom(Math.max(6, Math.min(19, zoom + z)));
            }}>{z === 1 ? "+" : "−"}</button>)}
        </div>
        <p aria-live="polite">{pinLabel(draft)}</p>
        <label className="block">
          Optional address or landmark for this pin
          <input value={pinName} onChange={event => setPinName(event.target.value)}
            onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }}
            maxLength={240} className="cos-input mt-1 w-full px-2 py-1" />
        </label>
        <button type="button" className="cos-btn-primary text-xs px-2 py-1" onClick={() => {
          const label = pinName.trim();
          onChange(label.length >= 2 ? label : pinLabel(draft), draft); setPanel(null);
        }}>Use this pin</button>
        <button type="button" className="ml-2 underline" onClick={() => setPanel(null)}>Cancel</button>
      </div>}
    </div>
  );
}
