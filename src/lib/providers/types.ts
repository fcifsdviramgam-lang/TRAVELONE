import type { DoorPoint } from "@/lib/routing/door-location";

export type TransportMode =
  | "flight"
  | "train"
  | "govt_bus"
  | "private_bus"
  | "intercity_bus"
  | "metro"
  | "suburban_train"
  | "auto"
  | "cab"
  | "bike_taxi"
  | "e_rickshaw"
  | "carpool"
  | "self_drive"
  | "cycle_scooter"
  | "ferry"
  | "shuttle"
  | "private_vehicle"
  | "walk";

export interface ModeMeta {
  mode: TransportMode;
  label: string;
  shortLabel: string;
  color: string;
  co2KgPerKm: number; // Estimated kg CO2 per passenger-km
  minTransferBufferMin: number;
  luggageCapacity: "high" | "medium" | "low";
  wheelchairFriendly: boolean;
  seniorFriendly: boolean;
  avgSpeedKmh: number;
}

export const TRANSPORT_MODES: Record<TransportMode, ModeMeta> = {
  flight: {
    mode: "flight",
    label: "Domestic & International Flight",
    shortLabel: "Flight",
    color: "#2563eb",
    co2KgPerKm: 0.155,
    minTransferBufferMin: 90,
    luggageCapacity: "high",
    wheelchairFriendly: true,
    seniorFriendly: true,
    avgSpeedKmh: 650,
  },
  train: {
    mode: "train",
    label: "Indian Railways / Express Train",
    shortLabel: "Train",
    color: "#0f766e",
    co2KgPerKm: 0.032,
    minTransferBufferMin: 30,
    luggageCapacity: "high",
    wheelchairFriendly: true,
    seniorFriendly: true,
    avgSpeedKmh: 72,
  },
  govt_bus: {
    mode: "govt_bus",
    label: "Government Bus (GSRTC / MSRTC / State)",
    shortLabel: "Govt Bus",
    color: "#047857",
    co2KgPerKm: 0.045,
    minTransferBufferMin: 20,
    luggageCapacity: "medium",
    wheelchairFriendly: false,
    seniorFriendly: true,
    avgSpeedKmh: 52,
  },
  private_bus: {
    mode: "private_bus",
    label: "Private AC Sleeper / Volvo Bus",
    shortLabel: "Private Bus",
    color: "#059669",
    co2KgPerKm: 0.052,
    minTransferBufferMin: 20,
    luggageCapacity: "high",
    wheelchairFriendly: false,
    seniorFriendly: true,
    avgSpeedKmh: 58,
  },
  intercity_bus: {
    mode: "intercity_bus",
    label: "Intercity & Local Bus",
    shortLabel: "Local Bus",
    color: "#10b981",
    co2KgPerKm: 0.048,
    minTransferBufferMin: 15,
    luggageCapacity: "medium",
    wheelchairFriendly: true,
    seniorFriendly: true,
    avgSpeedKmh: 34,
  },
  metro: {
    mode: "metro",
    label: "Metro Rail",
    shortLabel: "Metro",
    color: "#7c3aed",
    co2KgPerKm: 0.025,
    minTransferBufferMin: 12,
    luggageCapacity: "medium",
    wheelchairFriendly: true,
    seniorFriendly: true,
    avgSpeedKmh: 38,
  },
  suburban_train: {
    mode: "suburban_train",
    label: "Local & Suburban Train",
    shortLabel: "Suburban",
    color: "#6d28d9",
    co2KgPerKm: 0.028,
    minTransferBufferMin: 15,
    luggageCapacity: "low",
    wheelchairFriendly: false,
    seniorFriendly: false,
    avgSpeedKmh: 40,
  },
  auto: {
    mode: "auto",
    label: "Auto-Rickshaw",
    shortLabel: "Auto",
    color: "#d97706",
    co2KgPerKm: 0.075,
    minTransferBufferMin: 10,
    luggageCapacity: "medium",
    wheelchairFriendly: false,
    seniorFriendly: true,
    avgSpeedKmh: 26,
  },
  cab: {
    mode: "cab",
    label: "Taxi & Cab (Uber / Ola / Fleet)",
    shortLabel: "Cab",
    color: "#0f172a",
    co2KgPerKm: 0.125,
    minTransferBufferMin: 10,
    luggageCapacity: "high",
    wheelchairFriendly: true,
    seniorFriendly: true,
    avgSpeedKmh: 48,
  },
  bike_taxi: {
    mode: "bike_taxi",
    label: "Bike Taxi (Rapido / Ola Bike)",
    shortLabel: "Bike Taxi",
    color: "#eab308",
    co2KgPerKm: 0.055,
    minTransferBufferMin: 8,
    luggageCapacity: "low",
    wheelchairFriendly: false,
    seniorFriendly: false,
    avgSpeedKmh: 32,
  },
  e_rickshaw: {
    mode: "e_rickshaw",
    label: "Electric Rickshaw",
    shortLabel: "E-Rickshaw",
    color: "#16a34a",
    co2KgPerKm: 0.015,
    minTransferBufferMin: 10,
    luggageCapacity: "medium",
    wheelchairFriendly: false,
    seniorFriendly: true,
    avgSpeedKmh: 20,
  },
  carpool: {
    mode: "carpool",
    label: "Shared Taxi & Carpooling",
    shortLabel: "Carpool",
    color: "#0284c7",
    co2KgPerKm: 0.048,
    minTransferBufferMin: 15,
    luggageCapacity: "medium",
    wheelchairFriendly: false,
    seniorFriendly: true,
    avgSpeedKmh: 56,
  },
  self_drive: {
    mode: "self_drive",
    label: "Self-Drive Car Rental",
    shortLabel: "Self-Drive",
    color: "#334155",
    co2KgPerKm: 0.13,
    minTransferBufferMin: 20,
    luggageCapacity: "high",
    wheelchairFriendly: true,
    seniorFriendly: true,
    avgSpeedKmh: 60,
  },
  cycle_scooter: {
    mode: "cycle_scooter",
    label: "Bicycle & E-Scooter Rental",
    shortLabel: "E-Scooter",
    color: "#22c55e",
    co2KgPerKm: 0.008,
    minTransferBufferMin: 5,
    luggageCapacity: "low",
    wheelchairFriendly: false,
    seniorFriendly: false,
    avgSpeedKmh: 16,
  },
  ferry: {
    mode: "ferry",
    label: "Ferry & Water Transport (Ro-Ro / Coastal)",
    shortLabel: "Ferry",
    color: "#0891b2",
    co2KgPerKm: 0.06,
    minTransferBufferMin: 35,
    luggageCapacity: "high",
    wheelchairFriendly: true,
    seniorFriendly: true,
    avgSpeedKmh: 28,
  },
  shuttle: {
    mode: "shuttle",
    label: "Airport & Railway Station Shuttle",
    shortLabel: "Shuttle",
    color: "#4f46e5",
    co2KgPerKm: 0.042,
    minTransferBufferMin: 15,
    luggageCapacity: "high",
    wheelchairFriendly: true,
    seniorFriendly: true,
    avgSpeedKmh: 36,
  },
  private_vehicle: {
    mode: "private_vehicle",
    label: "Private Vehicle",
    shortLabel: "Own Car",
    color: "#475569",
    co2KgPerKm: 0.135,
    minTransferBufferMin: 5,
    luggageCapacity: "high",
    wheelchairFriendly: true,
    seniorFriendly: true,
    avgSpeedKmh: 58,
  },
  walk: {
    mode: "walk",
    label: "Walking Route",
    shortLabel: "Walk",
    color: "#64748b",
    co2KgPerKm: 0,
    minTransferBufferMin: 0,
    luggageCapacity: "low",
    wheelchairFriendly: true,
    seniorFriendly: false,
    avgSpeedKmh: 4.5,
  },
};

export type DataSourceType = "demo_adapter" | "partner_db" | "external_deeplink";

export interface JourneySegment {
  id: string;
  segmentOrder: number;
  role: "first_mile" | "main" | "transfer" | "last_mile";
  mode: TransportMode;
  providerName: string;
  serviceCode?: string;
  travelClass?: string;
  isAc: boolean;
  refundable: boolean;
  dataSource: DataSourceType;
  priceStatus: "confirmed_partner" | "estimated_demo";
  externalBookingUrl?: string;
  partnerRouteId?: string;
  fromName: string;
  toName: string;
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  distanceKm: number;
  durationMin: number;
  transferBufferMin: number;
  scheduledDepartAt: string; // ISO
  scheduledArriveAt: string; // ISO
  fareInr: number;
  co2Kg: number;
  availability: "available" | "limited" | "on_demand" | "unverified";
  cancellationPolicy: string;
  platformOrGate?: string;
}

export type RecommendationCategory =
  | "Alternative"
  | "Best Overall"
  | "Cheapest"
  | "Fastest"
  | "Most Comfortable"
  | "Fewest Transfers"
  | "Eco-Friendly"
  | "Family-Friendly"
  | "Senior Citizen-Friendly"
  | "Accessible"
  | "Overnight";

export interface CompleteJourneyOption {
  id: string;
  category: RecommendationCategory;
  isSponsored: boolean;
  connectionType: "self_transfer" | "protected";
  originLabel: string;
  destinationLabel: string;
  departureAt: string;
  arrivalAt: string;
  totalDurationMin: number;
  totalWaitingMin: number;
  totalTransferMin: number;
  walkingDistanceKm: number;
  transfersCount: number;
  totalFareInr: number;
  confirmedFareInr: number;
  estimatedFareInr: number;
  totalCarbonKg: number;
  reliabilityScore: number; // 0-100
  missedConnectionProbPct?: number;
  compositeScore?: number;
  isParetoOptimal?: boolean;
  luggageCompatible: boolean;
  accessibleFriendly: boolean;
  seniorFriendly: boolean;
  availabilityStatus: "available" | "limited" | "unverified";
  priceVerificationStatus: "partner_verified" | "demo_estimate" | "mixed";
  cancellationSummary: string;
  explanation: string;
  modesUsed: TransportMode[];
  quoteToken?: string;
  availabilityToken?: string;
  availabilityPassengers?: number;
  segments: JourneySegment[];
}

export interface JourneySearchRequest {
  origin: string;
  destination: string;
  originPoint?: DoorPoint;
  destinationPoint?: DoorPoint;
  tripType: "one_way" | "round_trip" | "multi_city";
  travelDate: string; // YYYY-MM-DD
  departureTime: string; // HH:MM
  requiredArrivalTime?: string; // HH:MM optional (IST)
  requiredArrivalDate?: string; // defaults to travelDate
  adults: number;
  children: number;
  seniors: number;
  budgetInr?: number;
  luggage: "light" | "medium" | "heavy";
  preferredModes?: TransportMode[];
  avoidModes?: TransportMode[];
  accessibleOnly?: boolean;
  maxTransfers?: number;
  maxWalkKm?: number;
  weatherExtraBufferMin?: number;
  strictFilters?: boolean;
}
