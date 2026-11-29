"use client";

import React, { useEffect, useState } from "react";

interface Suggestion {
  label: string;
  type: string;
}

export default function LocationAutocompleteInput({
  value,
  onChange,
  placeholder,
  required,
  className,
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  required?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Suggestion[]>([]);

  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/journeys/search?q=${encodeURIComponent(value.trim())}`);
        if (res.ok) {
          const data = await res.json();
          setItems(data.suggestions || []);
        }
      } catch {
        // Ignore network errors during typing
      }
    }, 180);
    return () => clearTimeout(timer);
  }, [value, open]);

  return (
    <div className="relative w-full">
      <input
        required={required}
        value={value}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 180)}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        placeholder={placeholder}
        className={
          className ||
          "w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm"
        }
      />
      {open && items.length > 0 && (
        <div className="absolute left-0 right-0 mt-1 z-40 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-lg max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {items.map((item) => (
            <button
              key={`${item.type}-${item.label}`}
              type="button"
              onMouseDown={() => {
                onChange(item.label);
                setOpen(false);
              }}
              className="w-full px-3 py-2 text-left text-xs hover:bg-blue-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2"
            >
              <span className="truncate font-medium">{item.label}</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">
                {item.type}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
