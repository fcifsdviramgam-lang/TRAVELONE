import { NextResponse } from "next/server";

/** Fail closed until production transport booking adapters are implemented. */
export function productionBookingDisabledResponse() {
  if (process.env.NODE_ENV !== "production") return null;
  return NextResponse.json(
    { error: "TravelOne booking is disabled until live payment and transport providers are configured. No new payment was taken." },
    { status: 503 }
  );
}
