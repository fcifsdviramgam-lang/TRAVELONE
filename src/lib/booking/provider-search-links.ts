import type { TransportMode } from "@/lib/providers/types";

export const bookingSearch: Partial<Record<TransportMode, { label: string; href: string }>> = {
  flight: { label: "Search current flights", href: "https://www.google.com/travel/flights" },
  train: { label: "Check trains on IRCTC", href: "https://www.irctc.co.in/nget/train-search" },
  govt_bus: { label: "Search Gujarat state buses", href: "https://gsrtc.in/site/" },
  private_bus: { label: "Check buses on redBus", href: "https://www.redbus.in/" },
  intercity_bus: { label: "Check buses on redBus", href: "https://www.redbus.in/" },
};
