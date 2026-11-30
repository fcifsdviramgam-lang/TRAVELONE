export type LegStatus = "no_reservation" | "external_check" | "sold_out" |
  "route_inventory_only" | "unavailable" | "check_failed" | "departed";

export const availabilityText: Record<LegStatus, string> = {
  no_reservation: "No reservation needed",
  external_check: "Not verified. Check with the provider",
  sold_out: "Not enough seats listed for this group",
  route_inventory_only: "Seats listed on the partner route. Ask the operator to confirm this date",
  unavailable: "Partner route no longer available",
  check_failed: "Partner inventory could not be checked",
  departed: "Estimated departure time has passed",
};

/** Format the server's availability timestamp in the traveller's expected India time zone. */
export function formatAvailabilityCheckedAt(value: string | Date, locale = "en-IN"): string | null {
  const date = value instanceof Date ? value : new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const formatted = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(date);
  return `${formatted} IST`;
}

/** Stored demo references and partner inventory records are not provider-issued tickets. */
export function trackerLegLabel(leg: { status: string; dataSource: string; providerBookingRef?: string | null }) {
  if (["failed", "cancelled"].includes(leg.status)) return leg.status;
  if (leg.dataSource === "demo_adapter" || /^SBX-/i.test(leg.providerBookingRef || "")) {
    return "Demo only · not a ticket";
  }
  if (leg.dataSource === "partner_db") return "Partner record · verify with operator";
  if (leg.dataSource === "external_deeplink" || leg.status === "external_required") return "Book with provider";
  if (leg.status === "confirmed") return "Confirmation not verified";
  return leg.status.replaceAll("_", " ");
}
