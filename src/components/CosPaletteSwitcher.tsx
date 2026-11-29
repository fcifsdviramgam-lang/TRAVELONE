"use client";

import React, { useEffect, useState } from "react";

export type CosPalette = "azure" | "emerald" | "coral" | "violet";

const PALETTES: { id: CosPalette; label: string; dot: string }[] = [
  { id: "azure", label: "Luminous Azure", dot: "#0066FF" },
  { id: "emerald", label: "Aquamorphic Emerald", dot: "#059669" },
  { id: "coral", label: "Sunrise Coral", dot: "#EF4444" },
  { id: "violet", label: "Nebula Violet", dot: "#6D28D9" },
];

export default function CosPaletteSwitcher() {
  const [palette, setPalette] = useState<CosPalette>("azure");

  useEffect(() => {
    const saved = localStorage.getItem("t1_cos_palette") as CosPalette | null;
    if (saved && PALETTES.some((p) => p.id === saved)) {
      setPalette(saved);
      document.documentElement.setAttribute("data-cos-palette", saved);
    }
  }, []);

  const selectPalette = (next: CosPalette) => {
    setPalette(next);
    localStorage.setItem("t1_cos_palette", next);
    document.documentElement.setAttribute("data-cos-palette", next);
  };

  return (
    <div
      className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-full bg-slate-200/70 dark:bg-slate-800/80"
      role="group"
      aria-label="ColorOS 17 Accent Palette"
    >
      {PALETTES.map((p) => {
        const active = palette === p.id;
        return (
          <button
            key={p.id}
            type="button"
            onClick={() => selectPalette(p.id)}
            title={p.label}
            aria-label={p.label}
            aria-pressed={active}
            className={`w-4 h-4 rounded-full transition-transform duration-200 ease-bounce ${
              active ? "scale-125 ring-2 ring-white dark:ring-slate-900 shadow-sm" : "opacity-65 hover:opacity-100 hover:scale-110"
            }`}
            style={{ backgroundColor: p.dot }}
          />
        );
      })}
    </div>
  );
}
