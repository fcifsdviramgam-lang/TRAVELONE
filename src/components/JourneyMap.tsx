"use client";

import React, { useMemo, useState } from "react";
import { TRANSPORT_MODES, type JourneySegment } from "@/lib/providers/types";
import { ZoomIn, ZoomOut, RotateCcw, MapPin } from "lucide-react";

export default function JourneyMap({
  segments,
  title,
}: {
  segments: JourneySegment[];
  title?: string;
}) {
  const [zoom, setZoom] = useState(1);
  const [activeSegIdx, setActiveSegIdx] = useState<number | null>(null);

  const projected = useMemo(() => {
    if (!segments.length) return null;
    const pts: { lat: number; lng: number; label: string; kind: string }[] = [];
    segments.forEach((s, idx) => {
      if (idx === 0) {
        pts.push({ lat: s.fromLat, lng: s.fromLng, label: s.fromName, kind: "origin" });
      }
      pts.push({
        lat: s.toLat,
        lng: s.toLng,
        label: s.toName,
        kind: idx === segments.length - 1 ? "destination" : "transfer",
      });
    });

    const lats = pts.map((p) => p.lat);
    const lngs = pts.map((p) => p.lng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const spanLat = Math.max(0.08, maxLat - minLat);
    const spanLng = Math.max(0.08, maxLng - minLng);

    const W = 640;
    const H = 300;
    const pad = 48;

    const toXY = (lat: number, lng: number) => ({
      x: pad + ((lng - minLng) / spanLng) * (W - pad * 2),
      y: H - pad - ((lat - minLat) / spanLat) * (H - pad * 2),
    });

    const segLines = segments.map((s) => {
      const a = toXY(s.fromLat, s.fromLng);
      const b = toXY(s.toLat, s.toLng);
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2 - (s.mode === "flight" ? 28 : 8);
      return {
        seg: s,
        color: TRANSPORT_MODES[s.mode]?.color || "#2563eb",
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        midX,
        midY,
        dashed: s.mode === "walk" || s.mode === "flight",
      };
    });

    const markers = pts.map((p) => ({
      ...p,
      ...toXY(p.lat, p.lng),
    }));

    return { W, H, segLines, markers };
  }, [segments]);

  if (!projected) {
    return (
      <div className="h-64 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex items-center justify-center text-xs text-slate-500">
        Select a journey to inspect the door-to-door multimodal route map.
      </div>
    );
  }

  const activeSeg = activeSegIdx !== null ? segments[activeSegIdx] : null;
  const usedModes = Array.from(new Set(segments.map((s) => s.mode)));

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-semibold flex items-center gap-1.5">
          <MapPin className="w-3.5 h-3.5 text-blue-600" />
          {title || "Door-to-Door Multimodal Map"}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2, +(z + 0.25).toFixed(2)))}
            className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.75, +(z - 0.25).toFixed(2)))}
            className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setActiveSegIdx(null);
            }}
            className="p-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Reset map"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="relative bg-slate-50 dark:bg-slate-950 overflow-hidden">
        <svg
          viewBox={`0 0 ${projected.W} ${projected.H}`}
          className="w-full h-64 sm:h-72 transition-transform duration-200"
          style={{ transform: `scale(${zoom})`, transformOrigin: "center center" }}
        >
          {/* Subtle geographic coordinate grid */}
          <defs>
            <pattern id="mapGrid" width="40" height="40" patternUnits="userSpaceOnUse">
              <path
                d="M 40 0 L 0 0 0 40"
                fill="none"
                stroke="currentColor"
                strokeOpacity="0.08"
                strokeWidth="1"
              />
            </pattern>
          </defs>
          <rect width={projected.W} height={projected.H} fill="url(#mapGrid)" />

          {/* Color-coded multimodal segments */}
          {projected.segLines.map((line, idx) => (
            <g
              key={line.seg.id}
              role="button"
              tabIndex={0}
              aria-label={`Segment ${line.seg.segmentOrder}: ${line.seg.fromName} to ${line.seg.toName} via ${line.seg.mode}`}
              onClick={() => setActiveSegIdx(idx)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setActiveSegIdx(idx);
                }
              }}
              className="cursor-pointer focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-blue-600"
            >
              <path
                d={`M ${line.x1} ${line.y1} Q ${line.midX} ${line.midY} ${line.x2} ${line.y2}`}
                fill="none"
                stroke={line.color}
                strokeWidth={activeSegIdx === idx ? 5.5 : 3.5}
                strokeDasharray={line.dashed ? "6 4" : undefined}
                strokeLinecap="round"
              />
              <rect
                x={line.midX - 28}
                y={line.midY - 10}
                width="56"
                height="18"
                rx="9"
                fill={line.color}
              />
              <text
                x={line.midX}
                y={line.midY + 2}
                textAnchor="middle"
                fill="#ffffff"
                fontSize="9"
                fontWeight="700"
              >
                {TRANSPORT_MODES[line.seg.mode]?.shortLabel || line.seg.mode}
              </text>
            </g>
          ))}

          {/* Origin, Transfer, Destination pins */}
          {projected.markers.map((m, idx) => (
            <g key={idx}>
              <circle
                cx={m.x}
                cy={m.y}
                r={m.kind === "transfer" ? 6 : 8}
                fill={
                  m.kind === "origin"
                    ? "#16a34a"
                    : m.kind === "destination"
                    ? "#dc2626"
                    : "#ffffff"
                }
                stroke="#0f172a"
                strokeWidth="2"
              />
              <text
                x={m.x}
                y={m.y + (idx % 2 === 0 ? 20 : -14)}
                textAnchor="middle"
                className="fill-slate-800 dark:fill-slate-200"
                fontSize="10"
                fontWeight="600"
              >
                {m.label.length > 26 ? `${m.label.slice(0, 24)}…` : m.label}
              </text>
            </g>
          ))}
        </svg>
      </div>

      {/* Mode Legend & Clicked Segment Info */}
      <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap gap-2">
          {usedModes.map((mode) => (
            <span key={mode} className="inline-flex items-center gap-1 font-medium">
              <span
                className="w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: TRANSPORT_MODES[mode]?.color || "#2563eb" }}
              />
              {TRANSPORT_MODES[mode]?.shortLabel || mode}
            </span>
          ))}
        </div>
        {activeSeg ? (
          <span className="text-blue-600 dark:text-blue-400 font-medium">
            Seg #{activeSeg.segmentOrder}: {activeSeg.fromName} → {activeSeg.toName} ({activeSeg.distanceKm} km • {activeSeg.durationMin} min • ₹{activeSeg.fareInr})
          </span>
        ) : (
          <span className="text-slate-500">Click any colored leg to inspect segment details</span>
        )}
      </div>
    </div>
  );
}
