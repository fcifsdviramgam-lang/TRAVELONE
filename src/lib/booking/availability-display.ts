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
