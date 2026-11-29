"use client";

import React from "react";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-slate-50 dark:bg-slate-950">
      <div className="max-w-md text-center space-y-4">
        <p className="text-5xl font-bold text-red-600">500</p>
        <h1 className="text-xl font-bold">Something went wrong</h1>
        <p className="text-sm text-slate-500">
          An unexpected error occurred while processing your request. No internal details were exposed.
        </p>
        <button
          onClick={() => reset()}
          className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium"
        >
          Try Again
        </button>
      </div>
    </div>
  );
}
