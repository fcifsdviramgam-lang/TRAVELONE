import { prisma } from "@/lib/prisma";
import { getAllProviderHealth, recordProviderFailure, recordProviderSuccess } from "@/lib/providers/circuit-breaker";
import type { JourneySegment, TransportMode } from "@/lib/providers/types";
import { isDuffelLiveToken } from "@/lib/providers/duffel-live";
import { isTestToken } from "@/lib/providers/duffel-sandbox";

export type ProviderCategory = "flight" | "railway" | "bus" | "taxi_local" | "maps_routing";
export type BookingMode = "automatic" | "assisted" | "info_only";

export type AvailabilityIndicator =
  | "live_verified"
  | "available_at_last_check"
  | "limited_availability"
  | "waitlisted"
  | "sold_out"
  | "estimated_fare"
  | "scheduled_listing"
  | "provider_verification_required";

export interface ProviderDefinition {
  providerKey: string;
  displayName: string;
  category: ProviderCategory;
  modes: TransportMode[];
  requiredEnvVars: string[];
  defaultBookingMode: BookingMode;
  supportsLiveSearch: boolean;
  supportsAvailability: boolean;
  supportsDirectBooking: boolean;
  supportsAssistedBooking: boolean;
  supportsCancellation: boolean;
  supportsRefundTracking: boolean;
  officialBookingUrl: string;
  cacheTtlSec: number;
  commercialNotes: string;
}

export interface ProviderStatusEntry extends ProviderDefinition {
  isEnabled: boolean;
  credentialsConfigured: boolean;
  effectiveBookingMode: BookingMode;
  runtimeStatus: "live" | "sandbox" | "configured" | "unconfigured" | "degraded" | "disabled";
  avgResponseMs: number;
  circuitState: string;
  lastCheckedAt: string | null;
}

export const PROVIDER_CATALOG: ProviderDefinition[] = [
  {
    providerKey: "travelone_partner_fleet",
    displayName: "TravelOne Verified Partner Fleet (PostgreSQL)",
    category: "taxi_local",
    modes: ["cab", "auto", "shuttle", "private_bus", "intercity_bus"],
    requiredEnvVars: ["DATABASE_URL"],
    defaultBookingMode: "automatic",
    supportsLiveSearch: true,
    supportsAvailability: true,
    supportsDirectBooking: true,
    supportsAssistedBooking: false,
    supportsCancellation: true,
    supportsRefundTracking: true,
    officialBookingUrl: "/partner",
    cacheTtlSec: 30,
    commercialNotes: "Built-in live PostgreSQL inventory managed by verified TravelOne partners.",
  },
  {
    providerKey: "amadeus",
    displayName: "Amadeus Flight Offers API",
    category: "flight",
    modes: ["flight"],
    requiredEnvVars: ["AMADEUS_CLIENT_ID", "AMADEUS_CLIENT_SECRET"],
    defaultBookingMode: "assisted",
    supportsLiveSearch: false,
    supportsAvailability: false,
    supportsDirectBooking: false,
    supportsAssistedBooking: true,
    supportsCancellation: false,
    supportsRefundTracking: false,
    officialBookingUrl: "https://developers.amadeus.com/",
    cacheTtlSec: 60,
    commercialNotes: "The current app adapter searches offers only; booking needs a separate order flow and a production ticketing agreement.",
  },
  {
    providerKey: "duffel",
    displayName: "Duffel Flights API",
    category: "flight",
    modes: ["flight"],
    requiredEnvVars: ["DUFFEL_API_KEY"],
    defaultBookingMode: "assisted",
    supportsLiveSearch: false,
    supportsAvailability: false,
    supportsDirectBooking: false,
    supportsAssistedBooking: true,
    supportsCancellation: false,
    supportsRefundTracking: false,
    officialBookingUrl: "https://duffel.com/",
    cacheTtlSec: 60,
    commercialNotes: "TravelOne has an admin-only test-mode booking pilot. Production traveler booking is not implemented or enabled.",
  },
  {
    providerKey: "irctc_partner",
    displayName: "IRCTC Authorized B2B Rail Partner",
    category: "railway",
    modes: ["train"],
    requiredEnvVars: ["IRCTC_PARTNER_API_KEY"],
    defaultBookingMode: "assisted",
    supportsLiveSearch: false,
    supportsAvailability: false,
    supportsDirectBooking: false,
    supportsAssistedBooking: true,
    supportsCancellation: false,
    supportsRefundTracking: false,
    officialBookingUrl: "https://www.irctc.co.in/nget/train-search",
    cacheTtlSec: 90,
    commercialNotes: "No TravelOne rail search or booking adapter is implemented. Future access requires an authorized partner and tested adapter.",
  },
  {
    providerKey: "rail_enquiry",
    displayName: "Authorized Indian Railways Enquiry & PNR Feed",
    category: "railway",
    modes: ["train", "suburban_train"],
    requiredEnvVars: ["RAIL_ENQUIRY_API_KEY"],
    defaultBookingMode: "info_only",
    supportsLiveSearch: false,
    supportsAvailability: false,
    supportsDirectBooking: false,
    supportsAssistedBooking: true,
    supportsCancellation: false,
    supportsRefundTracking: false,
    officialBookingUrl: "https://www.indianrail.gov.in/enquiry/StaticPages/StaticEnquiry.jsp",
    cacheTtlSec: 90,
    commercialNotes: "No TravelOne rail feed adapter is implemented. Future access requires an authorized feed and tested adapter.",
  },
  {
    providerKey: "redbus",
    displayName: "redBus Partner API",
    category: "bus",
    modes: ["private_bus", "intercity_bus"],
    requiredEnvVars: ["REDBUS_API_KEY"],
    defaultBookingMode: "assisted",
    supportsLiveSearch: false,
    supportsAvailability: false,
    supportsDirectBooking: false,
    supportsAssistedBooking: true,
    supportsCancellation: false,
    supportsRefundTracking: false,
    officialBookingUrl: "https://www.redbus.in/",
    cacheTtlSec: 120,
    commercialNotes: "No TravelOne redBus adapter is implemented. Future access requires approved partner credentials and a tested adapter.",
  },
  {
    providerKey: "abhibus",
    displayName: "AbhiBus Partner API",
    category: "bus",
    modes: ["private_bus", "intercity_bus"],
    requiredEnvVars: ["ABHIBUS_API_KEY"],
    defaultBookingMode: "assisted",
    supportsLiveSearch: false,
    supportsAvailability: false,
    supportsDirectBooking: false,
    supportsAssistedBooking: true,
    supportsCancellation: false,
    supportsRefundTracking: false,
    officialBookingUrl: "https://www.abhibus.com/",
    cacheTtlSec: 120,
    commercialNotes: "No TravelOne AbhiBus adapter is implemented. Future access requires approved partner credentials and a tested adapter.",
  },
  {
    providerKey: "gsrtc",
    displayName: "GSRTC & State Road Transport (SRTC)",
    category: "bus",
    modes: ["govt_bus"],
    requiredEnvVars: ["GSRTC_API_KEY"],
    defaultBookingMode: "assisted",
    supportsLiveSearch: false,
    supportsAvailability: false,
    supportsDirectBooking: false,
    supportsAssistedBooking: true,
    supportsCancellation: false,
    supportsRefundTracking: false,
    officialBookingUrl: "https://gsrtc.in/site/",
    cacheTtlSec: 180,
    commercialNotes: "Official Gujarat State Road Transport portal; Assisted Booking with manual PNR capture.",
  },
  {
    providerKey: "uber",
    displayName: "Uber Ride & Voucher Partner",
    category: "taxi_local",
    modes: ["cab", "auto"],
    requiredEnvVars: ["UBER_CLIENT_ID", "UBER_CLIENT_SECRET"],
    defaultBookingMode: "assisted",
    supportsLiveSearch: false,
    supportsAvailability: false,
    supportsDirectBooking: false,
    supportsAssistedBooking: true,
    supportsCancellation: false,
    supportsRefundTracking: false,
    officialBookingUrl: "https://m.uber.com/ul/",
    cacheTtlSec: 45,
    commercialNotes: "TravelOne has an admin sandbox estimate check and external handoff; public live fares and ride requests are not wired.",
  },
  {
    providerKey: "ola",
    displayName: "Ola Cabs Partner",
    category: "taxi_local",
    modes: ["cab", "auto", "bike_taxi"],
    requiredEnvVars: ["OLA_API_KEY"],
    defaultBookingMode: "info_only",
    supportsLiveSearch: false,
    supportsAvailability: false,
    supportsDirectBooking: false,
    supportsAssistedBooking: true,
    supportsCancellation: false,
    supportsRefundTracking: false,
    officialBookingUrl: "https://book.olacabs.com/",
    cacheTtlSec: 45,
    commercialNotes: "TravelOne has an admin sandbox estimate check and external handoff; public live fares and ride booking are not wired.",
  },
  {
    providerKey: "rapido",
    displayName: "Rapido Bike Taxi & Auto",
    category: "taxi_local",
    modes: ["bike_taxi", "auto"],
    requiredEnvVars: ["RAPIDO_API_KEY"],
    defaultBookingMode: "info_only",
    supportsLiveSearch: false,
    supportsAvailability: false,
    supportsDirectBooking: false,
    supportsAssistedBooking: false,
    supportsCancellation: false,
    supportsRefundTracking: false,
    officialBookingUrl: "https://www.rapido.bike/",
    cacheTtlSec: 45,
    commercialNotes: "No public booking API; displayed as estimated first/last-mile option.",
  },
  {
    providerKey: "google_maps",
    displayName: "Google Maps Platform (Routes & Places)",
    category: "maps_routing",
    modes: ["walk", "metro", "cab", "auto"],
    requiredEnvVars: ["GOOGLE_MAPS_API_KEY"],
    defaultBookingMode: "info_only",
    supportsLiveSearch: false,
    supportsAvailability: false,
    supportsDirectBooking: false,
    supportsAssistedBooking: false,
    supportsCancellation: false,
    supportsRefundTracking: false,
    officialBookingUrl: "https://maps.google.com/",
    cacheTtlSec: 300,
    commercialNotes: "Real-time traffic, distance matrix, and transit routing when GOOGLE_MAPS_API_KEY is set.",
  },
  {
    providerKey: "openrouteservice",
    displayName: "OpenStreetMap / OpenRouteService",
    category: "maps_routing",
    modes: ["walk", "cab", "auto", "cycle_scooter"],
    requiredEnvVars: ["ORS_API_KEY"],
    defaultBookingMode: "info_only",
    supportsLiveSearch: false,
    supportsAvailability: false,
    supportsDirectBooking: false,
    supportsAssistedBooking: false,
    supportsCancellation: false,
    supportsRefundTracking: false,
    officialBookingUrl: "https://openrouteservice.org/",
    cacheTtlSec: 300,
    commercialNotes: "Free-tier open routing and geocoding service.",
  },
];

// Short-TTL in-memory cache (NEVER used as final booking confirmation)
interface CacheItem<T> {
  value: T;
  expiresAt: number;
  cachedAt: string;
}
const providerCache = new Map<string, CacheItem<unknown>>();

export function getCachedProviderData<T>(key: string): { data: T; cachedAt: string } | null {
  const hit = providerCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    providerCache.delete(key);
    return null;
  }
  return { data: hit.value as T, cachedAt: hit.cachedAt };
}

export function setCachedProviderData<T>(key: string, value: T, ttlSec: number): void {
  if (providerCache.size > 500) {
    const firstKey = providerCache.keys().next().value;
    if (firstKey) providerCache.delete(firstKey);
  }
  providerCache.set(key, {
    value,
    expiresAt: Date.now() + ttlSec * 1000,
    cachedAt: new Date().toISOString(),
  });
}

export function clearProviderCache(): void {
  providerCache.clear();
}

export function areCredentialsConfigured(envVars: string[]): boolean {
  if (envVars.length === 0) return true;
  return envVars.every((key) => Boolean(process.env[key]?.trim()));
}

export function resolveSegmentBookingMode(segment: JourneySegment): {
  bookingMode: BookingMode;
  officialBookingUrl: string;
  guidance: string;
  travelOneBooksDirectly: boolean;
} {
  if (segment.mode === "walk") {
    return {
      bookingMode: "info_only",
      officialBookingUrl: "https://maps.google.com/",
      guidance: "Walking transfer — no ticket booking required.",
      travelOneBooksDirectly: false,
    };
  }

  if (segment.dataSource === "partner_db") {
    return process.env.NODE_ENV === "production"
      ? {
        bookingMode: "info_only",
        officialBookingUrl: "",
        guidance: "Operator listing. Confirm the date, fare and seats directly with the operator.",
        travelOneBooksDirectly: false,
      }
      : {
      bookingMode: "automatic",
      officialBookingUrl: "/partner",
      guidance: "Directly bookable via TravelOne Verified Partner Inventory after your approval.",
      travelOneBooksDirectly: true,
    };
  }

  if (segment.mode === "flight") {
    return {
      bookingMode: "assisted",
      officialBookingUrl: `https://www.google.com/travel/flights?q=${encodeURIComponent(`${segment.fromName} to ${segment.toName}`)}`,
      guidance: "Complete flight booking on the official airline/partner portal, then paste your PNR in TravelOne My Trips.",
      travelOneBooksDirectly: false,
    };
  }

  if (segment.mode === "train" || segment.mode === "suburban_train") {
    return {
      bookingMode: "assisted",
      officialBookingUrl: "https://www.irctc.co.in/nget/train-search",
      guidance: "TravelOne has no rail booking adapter. Book on the official IRCTC portal and save your 10-digit PNR in TravelOne.",
      travelOneBooksDirectly: false,
    };
  }

  if (segment.mode === "govt_bus") {
    return {
      bookingMode: "assisted",
      officialBookingUrl: "https://gsrtc.in/site/",
      guidance: "Book on the official state RTC portal (e.g., GSRTC) and save your ticket reference in TravelOne.",
      travelOneBooksDirectly: false,
    };
  }

  if (segment.mode === "private_bus" || segment.mode === "intercity_bus") {
    return {
      bookingMode: "assisted",
      officialBookingUrl: "https://www.redbus.in/",
      guidance: "TravelOne has no bus booking adapter. Use the provider portal to select seats and return to save your booking reference.",
      travelOneBooksDirectly: false,
    };
  }

  if (segment.mode === "cab" || segment.mode === "auto" || segment.mode === "bike_taxi") {
    return {
      bookingMode: "assisted",
      officialBookingUrl: "https://m.uber.com/ul/",
      guidance:
        "Local first/last-mile fare is estimated. Confirm ride on Uber/Ola/local operator at departure time; TravelOne has not booked this leg.",
      travelOneBooksDirectly: false,
    };
  }

  return {
    bookingMode: "info_only",
    officialBookingUrl: "https://maps.google.com/",
    guidance: "Informational schedule and fare estimate only — TravelOne has not booked this ticket.",
    travelOneBooksDirectly: false,
  };
}

export function resolveAvailabilityIndicator(params: {
  dataSource: string;
  seatsAvailable?: number;
  isLiveApi?: boolean;
  isCached?: boolean;
}): {
  indicator: AvailabilityIndicator;
  label: string;
  isLiveVerified: boolean;
} {
  if (params.seatsAvailable !== undefined && params.seatsAvailable <= 0) {
    return { indicator: "sold_out", label: "Sold out", isLiveVerified: Boolean(params.isLiveApi) };
  }
  if (params.isLiveApi && !params.isCached) {
    if (params.seatsAvailable !== undefined && params.seatsAvailable <= 4) {
      return {
        indicator: "limited_availability",
        label: `Limited availability (${params.seatsAvailable} left)`,
        isLiveVerified: true,
      };
    }
    return { indicator: "live_verified", label: "Live verified", isLiveVerified: true };
  }
  if (params.dataSource === "partner_db") {
    return {
      indicator: "scheduled_listing",
      label: "Partner listing • confirm with operator",
      isLiveVerified: false,
    };
  }
  if (params.dataSource === "external_deeplink") {
    return {
      indicator: "provider_verification_required",
      label: "Provider verification required",
      isLiveVerified: false,
    };
  }
  return {
    indicator: "estimated_fare",
    label: "Estimated fare (verify with provider)",
    isLiveVerified: false,
  };
}

export async function logProviderApiCall(params: {
  providerKey: string;
  operation: "search" | "verify" | "book" | "cancel" | "status" | "route";
  mode?: string;
  status: "ok" | "error" | "timeout" | "skipped_unconfigured" | "cached";
  httpStatus?: number;
  latencyMs: number;
  errorMessage?: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  if (!process.env.DATABASE_URL) return;
  try {
    await prisma.providerApiLog.create({
      data: {
        providerKey: params.providerKey,
        operation: params.operation,
        mode: params.mode || null,
        status: params.status,
        httpStatus: params.httpStatus ?? null,
        latencyMs: Math.max(0, Math.round(params.latencyMs)),
        errorMessage: params.errorMessage?.slice(0, 400) || null,
        metadataJson: (params.metadata || {}) as object,
      },
    });
  } catch {
    // Non-fatal in offline/unit-test environments
  }
}

export async function getMergedProviderCatalog(): Promise<ProviderStatusEntry[]> {
  let dbRows: {
    providerKey: string;
    isEnabled: boolean;
    bookingMode: string;
    avgResponseMs: number;
    lastCheckedAt: Date | null;
  }[] = [];

  if (process.env.DATABASE_URL) {
  try {
    dbRows = await prisma.providerConfig.findMany({
      select: {
        providerKey: true,
        isEnabled: true,
        bookingMode: true,
        avgResponseMs: true,
        lastCheckedAt: true,
      },
    });
  } catch {
    // Fallback cleanly if DB is unavailable
  }
  }

  const byKey = new Map(dbRows.map((r) => [r.providerKey, r]));
  const healthMap = new Map(getAllProviderHealth().map((h) => [h.provider.toLowerCase(), h]));

  return PROVIDER_CATALOG.map((def) => {
    const db = byKey.get(def.providerKey);
    const isEnabled = db ? db.isEnabled : true;
    const credentialsConfigured = def.providerKey === "duffel"
      ? isDuffelLiveToken(process.env.DUFFEL_API_KEY?.trim()) || isTestToken(process.env.DUFFEL_TEST_TOKEN?.trim())
      : areCredentialsConfigured(def.requiredEnvVars);
    const breaker = healthMap.get(def.providerKey.toLowerCase());
    const circuitState = breaker?.state || "CLOSED";

    let runtimeStatus: ProviderStatusEntry["runtimeStatus"] = "unconfigured";
    if (!isEnabled) {
      runtimeStatus = "disabled";
    } else if (circuitState === "OPEN") {
      runtimeStatus = "degraded";
    } else if (credentialsConfigured) {
      // A secret proves configuration only, not API health, live approval, or
      // that this app implements the provider capability.
      runtimeStatus = def.providerKey === "duffel" && !isDuffelLiveToken(process.env.DUFFEL_API_KEY?.trim()) &&
        isTestToken(process.env.DUFFEL_TEST_TOKEN?.trim()) ? "sandbox" : "configured";
    } else {
      runtimeStatus = "unconfigured";
    }

    const requestedBookingMode = (db?.bookingMode as BookingMode) || def.defaultBookingMode;
    const effectiveBookingMode: BookingMode = !isEnabled
      ? "info_only"
      : requestedBookingMode === "automatic" && (!def.supportsDirectBooking || process.env.NODE_ENV === "production")
      ? def.supportsAssistedBooking ? "assisted" : "info_only"
      : !credentialsConfigured && def.providerKey !== "travelone_partner_fleet"
      ? def.supportsAssistedBooking ? "assisted" : "info_only"
      : requestedBookingMode;

    return {
      ...def,
      supportsDirectBooking: def.supportsDirectBooking && process.env.NODE_ENV !== "production",
      isEnabled,
      credentialsConfigured,
      effectiveBookingMode,
      runtimeStatus,
      avgResponseMs: db?.avgResponseMs ?? 0,
      circuitState,
      lastCheckedAt: db?.lastCheckedAt ? db.lastCheckedAt.toISOString() : null,
    };
  });
}

/**
 * Live Amadeus Flight Offers enquiry (executes ONLY when AMADEUS_CLIENT_ID & AMADEUS_CLIENT_SECRET are configured).
 */
export async function queryAmadeusFlightOffers(params: {
  originIata: string;
  destIata: string;
  departureDate: string;
  adults: number;
}): Promise<{
  connected: boolean;
  offers: { carrier: string; priceInr: number; duration: string; seatsAvailable: number }[];
  error?: string;
}> {
  if (!areCredentialsConfigured(["AMADEUS_CLIENT_ID", "AMADEUS_CLIENT_SECRET"])) {
    await logProviderApiCall({
      providerKey: "amadeus",
      operation: "search",
      mode: "flight",
      status: "skipped_unconfigured",
      latencyMs: 0,
    });
    return { connected: false, offers: [] };
  }

  const cacheKey = `amadeus:${params.originIata}:${params.destIata}:${params.departureDate}:${params.adults}`;
  const cached = getCachedProviderData<{ carrier: string; priceInr: number; duration: string; seatsAvailable: number }[]>(cacheKey);
  if (cached) {
    return { connected: true, offers: cached.data };
  }

  const t0 = Date.now();
  const baseUrl = process.env.AMADEUS_ENV === "production"
    ? "https://api.amadeus.com"
    : "https://test.api.amadeus.com";

  try {
    const tokenRes = await fetch(`${baseUrl}/v1/security/oauth2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: process.env.AMADEUS_CLIENT_ID!,
        client_secret: process.env.AMADEUS_CLIENT_SECRET!,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!tokenRes.ok) {
      throw new Error(`Amadeus OAuth HTTP ${tokenRes.status}`);
    }
    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    const offerUrl = `${baseUrl}/v2/shopping/flight-offers?originLocationCode=${encodeURIComponent(
      params.originIata
    )}&destinationLocationCode=${encodeURIComponent(params.destIata)}&departureDate=${encodeURIComponent(
      params.departureDate
    )}&adults=${params.adults}&currencyCode=INR&max=5`;

    const offerRes = await fetch(offerUrl, {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      signal: AbortSignal.timeout(10000),
    });
    if (!offerRes.ok) {
      throw new Error(`Amadeus Flight Offers HTTP ${offerRes.status}`);
    }
    const json = (await offerRes.json()) as {
      data?: {
        numberOfBookableSeats?: number;
        price?: { grandTotal?: string };
        itineraries?: { duration?: string; segments?: { carrierCode?: string }[] }[];
      }[];
    };
    const offers = (json.data || []).map((o) => ({
      carrier: o.itineraries?.[0]?.segments?.[0]?.carrierCode || "FLIGHT",
      priceInr: Math.round(Number(o.price?.grandTotal || 0)),
      duration: o.itineraries?.[0]?.duration || "PT2H",
      seatsAvailable: o.numberOfBookableSeats ?? 4,
    }));

    setCachedProviderData(cacheKey, offers, 60);
    recordProviderSuccess("amadeus", Date.now() - t0);
    await logProviderApiCall({
      providerKey: "amadeus",
      operation: "search",
      mode: "flight",
      status: "ok",
      httpStatus: offerRes.status,
      latencyMs: Date.now() - t0,
      metadata: { offerCount: offers.length },
    });
    return { connected: true, offers };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Amadeus request failed";
    recordProviderFailure("amadeus", msg, Date.now() - t0);
    await logProviderApiCall({
      providerKey: "amadeus",
      operation: "search",
      mode: "flight",
      status: "error",
      latencyMs: Date.now() - t0,
      errorMessage: msg,
    });
    return { connected: true, offers: [], error: msg };
  }
}
