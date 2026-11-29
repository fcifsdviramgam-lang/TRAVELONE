// Official entry points only. No booking action, trip details or payment data
// are sent from TravelOne. The rider confirms in the provider's own app/site.
const PROVIDERS = {
  uber: {
    name: "Uber",
    href: "https://m.uber.com/",
    reserveHref: "https://www.uber.com/in/en/ride/how-it-works/reserve/",
    guidance: "Choose Reserve if it’s available for this city and ride type.",
  },
  ola: {
    name: "Ola",
    href: "https://book.olacabs.com/",
    guidance: "Choose Ride Later in Ola if it’s offered for your booking. Intercity riders can also use Ola Outstation.",
    outstationHref: "https://outstation.olacabs.com/",
  },
  rapido: {
    name: "Rapido",
    href: "https://www.rapido.bike/",
    guidance: "Open Rapido to check your ride options. Advance scheduling isn’t verified.",
  },
} as const;

export function rideProvidersFor(mode: string) {
  if (mode === "cab") return [PROVIDERS.uber, PROVIDERS.ola, PROVIDERS.rapido];
  if (mode === "auto") return [PROVIDERS.ola, PROVIDERS.rapido, PROVIDERS.uber];
  if (mode === "bike_taxi") return [PROVIDERS.rapido, PROVIDERS.ola, PROVIDERS.uber];
  return [];
}

export function showTrackedRideHandoff(segment: {
  mode: string; status: string; dataSource: string; providerBookingRef?: string | null;
}) {
  if (!rideProvidersFor(segment.mode).length) return false;
  if (["pending", "external_required", "pending_provider_confirmation", "planned"].includes(segment.status)) return true;
  return segment.status === "confirmed" &&
    (segment.dataSource === "demo_adapter" || /^SBX-/i.test(segment.providerBookingRef || ""));
}

export function formatProposedPickupIST(value?: string) {
  if (!value || !/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true,
  }).format(date) + " IST";
}
