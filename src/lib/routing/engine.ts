import { arrivesBy } from "@/lib/routing/india-time";
import { getIstTrafficMultiplier, scoreJourneyMultiObjective } from "@/lib/routing/graph-router";
import {
  TRANSPORT_MODES,
  type CompleteJourneyOption,
  type JourneySearchRequest,
  type JourneySegment,
  type RecommendationCategory,
  type TransportMode,
} from "@/lib/providers/types";
import {
  airportForEndpoint,
  findNearestHubByCoords,
  haversineKm,
  resolveHub,
  type CityHub,
} from "@/lib/providers/hubs";
import { buildOlaWebLink, buildRapidoWebLink } from "@/lib/format";

export interface PartnerRouteFeed {
  id: string;
  businessName: string;
  mode: string;
  originCity: string;
  destCity: string;
  departureTime: string;
  durationMin: number;
  fareInr: number;
  seatsAvailable: number;
  isAc: boolean;
  refundable: boolean;
  isSponsored: boolean;
}

function addMinutes(iso: string, minutes: number): string {
  return new Date(new Date(iso).getTime() + minutes * 60_000).toISOString();
}

function makeStartIso(dateStr: string, timeStr: string): string {
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? dateStr
    : new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const safeTime = /^\d{2}:\d{2}$/.test(timeStr) ? timeStr : "07:00";
  // Asia/Kolkata (+05:30)
  return new Date(`${safeDate}T${safeTime}:00+05:30`).toISOString();
}

function estimateLocalFare(mode: TransportMode, distKm: number, pax: number): number {
  const vehicles = mode === "bike_taxi" ? pax : Math.max(1, Math.ceil(pax / 3));
  switch (mode) {
    case "walk":
      return 0;
    case "cycle_scooter":
      return Math.round((20 + distKm * 4) * pax);
    case "e_rickshaw":
      return Math.round((25 + distKm * 9) * vehicles);
    case "bike_taxi":
      return Math.round((25 + distKm * 8) * vehicles);
    case "auto":
      return Math.round((35 + distKm * 14) * vehicles);
    case "metro":
    case "suburban_train":
      return Math.round(Math.min(70, 20 + distKm * 2.5) * pax);
    case "shuttle":
      return Math.round((60 + distKm * 5) * pax);
    case "cab":
      return Math.round((95 + distKm * 19) * Math.max(1, Math.ceil(pax / 4)));
    default:
      return Math.round((50 + distKm * 12) * pax);
  }
}

function makeExternalRideUrl(mode: TransportMode): string | undefined {
  if (mode === "cab") return "https://m.uber.com/";
  if (mode === "auto") return buildOlaWebLink();
  if (mode === "bike_taxi") return buildRapidoWebLink();
  if (mode === "train") return "https://www.irctc.co.in/nget/train-search";
  return undefined;
}

function buildSegment(params: {
  id: string;
  order: number;
  role: JourneySegment["role"];
  mode: TransportMode;
  providerName: string;
  serviceCode?: string;
  travelClass?: string;
  isAc: boolean;
  refundable: boolean;
  dataSource: JourneySegment["dataSource"];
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
  departIso: string;
  fareInr: number;
  cancellationPolicy: string;
  platformOrGate?: string;
}): JourneySegment {
  const meta = TRANSPORT_MODES[params.mode];
  const depHHMM = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(params.departIso));
  const trafficMult = getIstTrafficMultiplier(depHHMM, params.mode);
  const adjustedDurationMin = Math.max(5, Math.round(params.durationMin * trafficMult));
  const arriveIso = addMinutes(params.departIso, adjustedDurationMin);
  return {
    id: params.id,
    segmentOrder: params.order,
    role: params.role,
    mode: params.mode,
    providerName: params.providerName,
    serviceCode: params.serviceCode,
    travelClass: params.travelClass,
    isAc: params.isAc,
    refundable: params.refundable,
    dataSource: params.dataSource,
    priceStatus: params.dataSource === "partner_db" ? "confirmed_partner" : "estimated_demo",
    externalBookingUrl:
      params.dataSource === "partner_db"
        ? undefined
        : makeExternalRideUrl(params.mode),
    partnerRouteId: params.partnerRouteId,
    fromName: params.fromName,
    toName: params.toName,
    fromLat: params.fromLat,
    fromLng: params.fromLng,
    toLat: params.toLat,
    toLng: params.toLng,
    distanceKm: Math.round(params.distanceKm * 10) / 10,
    durationMin: adjustedDurationMin,
    transferBufferMin: params.transferBufferMin,
    scheduledDepartAt: params.departIso,
    scheduledArriveAt: arriveIso,
    fareInr: Math.max(0, Math.round(params.fareInr)),
    co2Kg: Math.round(params.distanceKm * meta.co2KgPerKm * 100) / 100,
    availability: "unverified",
    cancellationPolicy: params.cancellationPolicy,
    platformOrGate: params.platformOrGate,
  };
}

function assembleJourney(params: {
  id: string;
  category: RecommendationCategory;
  isSponsored?: boolean;
  originLabel: string;
  destinationLabel: string;
  segments: JourneySegment[];
  luggage: JourneySearchRequest["luggage"];
  explanation: string;
}): CompleteJourneyOption {
  const { segments } = params;
  const departureAt = segments[0].scheduledDepartAt;
  const arrivalAt = segments[segments.length - 1].scheduledArriveAt;
  const totalDurationMin = Math.max(
    10,
    Math.round((new Date(arrivalAt).getTime() - new Date(departureAt).getTime()) / 60_000)
  );
  const activeMoveMin = segments.reduce((s, seg) => s + seg.durationMin, 0);
  const totalTransferMin = Math.max(0, totalDurationMin - activeMoveMin);
  const totalWaitingMin = segments.reduce((s, seg) => s + seg.transferBufferMin, 0);
  const walkingDistanceKm =
    Math.round(
      segments
        .filter((s) => s.mode === "walk")
        .reduce((sum, s) => sum + s.distanceKm, 0) * 10
    ) / 10;

  let confirmedFareInr = 0;
  let estimatedFareInr = 0;
  for (const s of segments) {
    if (s.priceStatus === "confirmed_partner") confirmedFareInr += s.fareInr;
    else estimatedFareInr += s.fareInr;
  }
  const totalFareInr = confirmedFareInr + estimatedFareInr;
  const totalCarbonKg =
    Math.round(segments.reduce((sum, s) => sum + s.co2Kg, 0) * 100) / 100;

  const transfersCount = Math.max(0, segments.filter((s) => s.mode !== "walk").length - 1);
  const modesUsed = Array.from(new Set(segments.map((s) => s.mode)));

  const luggageCompatible =
    params.luggage !== "heavy" ||
    segments.every((s) => TRANSPORT_MODES[s.mode].luggageCapacity !== "low");

  const accessibleFriendly = segments.every((s) => TRANSPORT_MODES[s.mode].wheelchairFriendly);
  const seniorFriendly =
    walkingDistanceKm <= 0.6 &&
    transfersCount <= 2 &&
    segments.every((s) => TRANSPORT_MODES[s.mode].seniorFriendly);

  // Deterministic reliability calculation based on realistic buffers & transfer count
  const reliabilityScore = Math.max(
    72,
    Math.min(98, 96 - transfersCount * 4 + (totalTransferMin >= 25 ? 2 : 0))
  );

  const priceVerificationStatus: CompleteJourneyOption["priceVerificationStatus"] =
    confirmedFareInr > 0 && estimatedFareInr === 0
      ? "partner_verified"
      : confirmedFareInr > 0
      ? "mixed"
      : "demo_estimate";

  return {
    id: params.id,
    category: params.category,
    isSponsored: Boolean(params.isSponsored),
    connectionType: transfersCount === 0 ? "protected" : "self_transfer",
    originLabel: params.originLabel,
    destinationLabel: params.destinationLabel,
    departureAt,
    arrivalAt,
    totalDurationMin,
    totalWaitingMin,
    totalTransferMin,
    walkingDistanceKm,
    transfersCount,
    totalFareInr,
    confirmedFareInr,
    estimatedFareInr,
    totalCarbonKg,
    reliabilityScore,
    luggageCompatible,
    accessibleFriendly,
    seniorFriendly,
    availabilityStatus: "unverified",
    priceVerificationStatus,
    cancellationSummary:
      transfersCount > 0
        ? "Separate provider policies apply per segment (Self-Transfer)."
        : segments[0].cancellationPolicy,
    explanation: params.explanation,
    modesUsed,
    segments,
  };
}

/**
 * Deterministic Multimodal Door-to-Door Journey Planner.
 * Generates physically valid, transfer-buffered options across India without inventing live API claims.
 */
export function planMultimodalJourneys(
  req: JourneySearchRequest,
  partnerRoutes: PartnerRouteFeed[] = []
): CompleteJourneyOption[] {
  const rawAdults = req.adults ?? 0;
  const rawChildren = req.children ?? 0;
  const rawSeniors = req.seniors ?? 0;
  const rawTotal = rawAdults + rawChildren + rawSeniors;
  const adults = rawTotal === 0 ? 1 : rawAdults;
  const pax = Math.max(1, adults + rawChildren + rawSeniors);
  const effectivePax = adults + rawSeniors * 0.85 + rawChildren * 0.5;

  const { hub: originHub } = resolveHub(req.origin);
  const { hub: destinationHub, wantsAirport } = resolveHub(req.destination);
  const oHub = req.originPoint ? findNearestHubByCoords(req.originPoint.lat, req.originPoint.lng) : originHub;
  const dHub = req.destinationPoint ? findNearestHubByCoords(req.destinationPoint.lat, req.destinationPoint.lng) : destinationHub;
  const destIsAirport = wantsAirport && !req.destinationPoint;
  const originIsAirport = resolveHub(req.origin).wantsAirport && !req.originPoint;
  const exactDoors = !!(req.originPoint && req.destinationPoint);
  const intercity = !exactDoors || oHub.key !== dHub.key;
  const startIso = makeStartIso(req.travelDate, req.departureTime);

  // A chosen point is exact; unpinned searches use estimated endpoints.
  const oDoorLat = req.originPoint?.lat ?? (originIsAirport ? oHub.airportLat : undefined) ?? oHub.lat - 0.025;
  const oDoorLng = req.originPoint?.lng ?? (originIsAirport ? oHub.airportLng : undefined) ?? oHub.lng - 0.02;
  const dDoorLat = req.destinationPoint?.lat ?? (destIsAirport ? dHub.airportLat : undefined) ?? dHub.lat + 0.024;
  const dDoorLng = req.destinationPoint?.lng ?? (destIsAirport ? dHub.airportLng : undefined) ?? dHub.lng + 0.018;
  const crowKm = Math.max(req.originPoint || req.destinationPoint ? 0.2 : 8,
    haversineKm(oDoorLat, oDoorLng, dDoorLat, dDoorLng));
  const roadKm = Math.round(crowKm * 1.18 * 10) / 10;
  const firstMileKm = Math.max(2.5, haversineKm(oDoorLat, oDoorLng, oHub.railLat, oHub.railLng));
  const lastMileKm = Math.max(2.5, haversineKm(dHub.railLat, dHub.railLng, dDoorLat, dDoorLng));

  const busPickupKm = Math.max(0.2, haversineKm(oDoorLat, oDoorLng, oHub.busLat, oHub.busLng) * 1.25);
  const busDropoffKm = Math.max(0.2, haversineKm(dHub.busLat, dHub.busLng, dDoorLat, dDoorLng) * 1.25);
  const candidates: CompleteJourneyOption[] = [];

  // -------------------------------------------------------------------------
  // OPTION 1: TRAIN MULTIMODAL (Auto/Cab -> Rail Jn -> Express Train -> Cab/Metro)
  // -------------------------------------------------------------------------
  if (intercity) {
    const segs: JourneySegment[] = [];
    const firstMode: TransportMode =
      req.accessibleOnly || req.luggage === "heavy" || req.seniors > 0 || (req.originPoint && firstMileKm > 12) ? "cab" : "auto";
    const s1 = buildSegment({
      id: "trn-1",
      order: 1,
      role: "first_mile",
      mode: firstMode,
      providerName: firstMode === "cab" ? "Uber / Ola Cab (Demo Est.)" : "Local Auto / Ola Auto (Demo Est.)",
      isAc: firstMode === "cab",
      refundable: true,
      dataSource: "demo_adapter",
      fromName: req.origin,
      toName: oHub.railwayStation,
      fromLat: oDoorLat,
      fromLng: oDoorLng,
      toLat: oHub.railLat,
      toLng: oHub.railLng,
      distanceKm: firstMileKm,
      durationMin: Math.max(12, (firstMileKm / 24) * 60),
      transferBufferMin: TRANSPORT_MODES.train.minTransferBufferMin, // 30m realistic boarding buffer
      departIso: startIso,
      fareInr: estimateLocalFare(firstMode, firstMileKm, pax),
      cancellationPolicy: "Free cancellation before driver arrival.",
    });
    segs.push(s1);

    const trainDepart = addMinutes(s1.scheduledArriveAt, s1.transferBufferMin);
    const railKm = Math.round(crowKm * 1.12);
    const trainMin = Math.max(45, Math.round((railKm / 72) * 60));
    const trainFare = Math.round((140 + railKm * 1.35) * effectivePax);
    const s2 = buildSegment({
      id: "trn-2",
      order: 2,
      role: "main",
      mode: "train",
      providerName: "Indian Railways — Superfast Express (Demo Schedule)",
      travelClass: "3A AC Tier",
      isAc: true,
      refundable: true,
      dataSource: "demo_adapter",
      fromName: oHub.railwayStation,
      toName: dHub.railwayStation,
      fromLat: oHub.railLat,
      fromLng: oHub.railLng,
      toLat: dHub.railLat,
      toLng: dHub.railLng,
      distanceKm: railKm,
      durationMin: trainMin,
      transferBufferMin: 15,
      departIso: trainDepart,
      fareInr: trainFare,
      cancellationPolicy: "IRCTC slab rules apply based on hours before chart preparation.",
    });
    segs.push(s2);

    const lastDepart = addMinutes(s2.scheduledArriveAt, s2.transferBufferMin);
    const lastMode: TransportMode = !req.destinationPoint && dHub.hasMetro && !destIsAirport && req.luggage !== "heavy" ? "metro" : "cab";
    const destTransferKm = haversineKm(dHub.railLat, dHub.railLng, dDoorLat, dDoorLng);
    const s3 = buildSegment({
      id: "trn-3",
      order: 3,
      role: "last_mile",
      mode: lastMode,
      providerName:
        lastMode === "metro"
          ? `${dHub.city} Metro Rail (Demo Est.)`
          : "Uber / Ola Cab (Demo Est.)",
      isAc: true,
      refundable: true,
      dataSource: "demo_adapter",
      fromName: dHub.railwayStation,
      toName: req.destination,
      fromLat: dHub.railLat,
      fromLng: dHub.railLng,
      toLat: dDoorLat,
      toLng: dDoorLng,
      distanceKm: Math.max(2, destTransferKm),
      durationMin: Math.max(15, (Math.max(2, destTransferKm) / 28) * 60),
      transferBufferMin: 0,
      departIso: lastDepart,
      fareInr: estimateLocalFare(lastMode, Math.max(2, destTransferKm), pax),
      cancellationPolicy: "Pay-as-you-go / standard ride cancellation.",
    });
    segs.push(s3);

    candidates.push(
      assembleJourney({
        id: `j-train-${oHub.key}-${dHub.key}`,
        category: "Best Overall",
        originLabel: req.origin,
        destinationLabel: req.destination,
        segments: segs,
        luggage: req.luggage,
        explanation:
          "Balances cost, low carbon footprint, high luggage space, and a realistic 30-minute railway boarding buffer.",
      })
    );

    if (req.destinationPoint && dHub.key === "mumbai" && req.luggage !== "heavy" && !req.accessibleOnly) {
      // Mumbai Metro Line 3 connects these stations. All timings and fares below are estimates.
      const entry = { name: "Jagannath Shankar Sheth Metro", lat: 18.9708, lng: 72.8220 };
      const exit = { name: "Bandra–Kurla Complex Metro", lat: 19.0607, lng: 72.8547 };
      const railToExitKm = haversineKm(entry.lat, entry.lng, exit.lat, exit.lng);
      const doorFromExitKm = haversineKm(exit.lat, exit.lng, dDoorLat, dDoorLng);
      const walk = buildSegment({
        id: "m3-walk", order: 3, role: "transfer", mode: "walk", providerName: "Walk to Metro Line 3",
        isAc: false, refundable: false, dataSource: "demo_adapter", fromName: dHub.railwayStation, toName: entry.name,
        fromLat: dHub.railLat, fromLng: dHub.railLng, toLat: entry.lat, toLng: entry.lng,
        distanceKm: 0.5, durationMin: 12, transferBufferMin: 12, departIso: lastDepart,
        fareInr: 0, cancellationPolicy: "No ticket needed for the walk.",
      });
      const metroDeparture = addMinutes(walk.scheduledArriveAt, walk.transferBufferMin);
      const metroHour = new Date(Date.parse(metroDeparture) + 330 * 60_000).getUTCHours();
      if (doorFromExitKm <= 5 && metroHour >= 7 && metroHour < 21) {
        const metro = buildSegment({
          id: "m3-metro", order: 4, role: "transfer", mode: "metro", providerName: "Mumbai Metro Line 3 (planning estimate)",
          isAc: true, refundable: false, dataSource: "demo_adapter", fromName: entry.name, toName: exit.name,
          fromLat: entry.lat, fromLng: entry.lng, toLat: exit.lat, toLng: exit.lng,
          distanceKm: railToExitKm * 1.15, durationMin: 35, transferBufferMin: 10, departIso: metroDeparture,
          fareInr: 50 * pax, cancellationPolicy: "Check Mumbai Metro's ticketing rules.",
        });
        const cab = buildSegment({
          id: "m3-cab", order: 5, role: "last_mile", mode: "cab", providerName: "Local cab (planning estimate)",
          isAc: true, refundable: false, dataSource: "demo_adapter", fromName: exit.name, toName: req.destination,
          fromLat: exit.lat, fromLng: exit.lng, toLat: dDoorLat, toLng: dDoorLng,
          distanceKm: doorFromExitKm * 1.25, durationMin: Math.max(8, doorFromExitKm * 4), transferBufferMin: 0,
          departIso: addMinutes(metro.scheduledArriveAt, metro.transferBufferMin),
          fareInr: estimateLocalFare("cab", doorFromExitKm * 1.25, pax), cancellationPolicy: "Check with the ride provider.",
        });
        candidates.push(assembleJourney({
          id: `j-train-metro-${oHub.key}`, category: "Alternative", originLabel: req.origin, destinationLabel: req.destination,
          segments: [s1, s2, walk, metro, cab], luggage: req.luggage,
          explanation: "Transfer on foot at Mumbai Central, use Metro Line 3 to Bandra–Kurla Complex, then check local cab options for the final leg.",
        }));
      }
    }
  }

  // -------------------------------------------------------------------------
  // OPTION 2: FLIGHT MULTIMODAL (Cab/Shuttle -> Nearest Airport -> Flight -> Airport Cab/Metro)
  // -------------------------------------------------------------------------
  if (intercity && crowKm >= 160) {
    const oAirHub = airportForEndpoint(req.origin, oHub, req.originPoint);
    const dAirHub = airportForEndpoint(req.destination, dHub, req.destinationPoint);
    if (oAirHub.key !== dAirHub.key && oAirHub.airportLat && dAirHub.airportLat) {
      const segs: JourneySegment[] = [];
      const toAirportKm = Math.max(
        6,
        haversineKm(oDoorLat, oDoorLng, oAirHub.airportLat, oAirHub.airportLng!)
      );
      const airportPickupMode = req.originPoint || toAirportKm > 35 ? "cab" : "shuttle";
      const s1 = buildSegment({
        id: "flt-1",
        order: 1,
        role: "first_mile",
        mode: airportPickupMode,
        providerName:
          airportPickupMode === "cab"
            ? "Intercity Airport Cab (Uber/Ola Demo Est.)"
            : "Airport Express Shuttle (Demo Est.)",
        isAc: true,
        refundable: true,
        dataSource: "demo_adapter",
        fromName: req.origin,
        toName: oAirHub.airportName!,
        fromLat: oDoorLat,
        fromLng: oDoorLng,
        toLat: oAirHub.airportLat,
        toLng: oAirHub.airportLng!,
        distanceKm: toAirportKm * 1.15,
        durationMin: Math.max(25, ((toAirportKm * 1.15) / 48) * 60),
        transferBufferMin: TRANSPORT_MODES.flight.minTransferBufferMin, // Mandatory 90-min airport security buffer
        departIso: startIso,
        fareInr: estimateLocalFare(airportPickupMode, toAirportKm * 1.15, pax),
        cancellationPolicy: "Free cancellation up to 1 hour prior to pickup.",
      });
      segs.push(s1);

      const fltDepart = addMinutes(s1.scheduledArriveAt, s1.transferBufferMin);
      const airDistKm = haversineKm(
        oAirHub.airportLat,
        oAirHub.airportLng!,
        dAirHub.airportLat,
        dAirHub.airportLng!
      );
      const flightMin = Math.max(55, Math.round((airDistKm / 650) * 60 + 25));
      const flightFare = Math.round((2450 + airDistKm * 4.4) * effectivePax);
      const s2 = buildSegment({
        id: "flt-2",
        order: 2,
        role: "main",
        mode: "flight",
        providerName: "Domestic Direct Flight (Demo Fare Est.)",
        serviceCode: `${oAirHub.airportCode}-${dAirHub.airportCode}`,
        travelClass: "Economy",
        isAc: true,
        refundable: false,
        dataSource: "demo_adapter",
        fromName: oAirHub.airportName!,
        toName: dAirHub.airportName!,
        fromLat: oAirHub.airportLat,
        fromLng: oAirHub.airportLng!,
        toLat: dAirHub.airportLat,
        toLng: dAirHub.airportLng!,
        distanceKm: airDistKm,
        durationMin: flightMin,
        transferBufferMin: destIsAirport ? 0 : 25, // Baggage claim buffer
        departIso: fltDepart,
        fareInr: flightFare,
        cancellationPolicy: "Airline cancellation fee (₹3,000+) applies unless Flex fare chosen.",
      });
      segs.push(s2);

      if (!destIsAirport) {
        const fromAirportKm = Math.max(
          5,
          haversineKm(dAirHub.airportLat, dAirHub.airportLng!, dDoorLat, dDoorLng)
        );
        const s3 = buildSegment({
          id: "flt-3",
          order: 3,
          role: "last_mile",
          mode: "cab",
          providerName: "Airport Prepaid / Uber Cab (Demo Est.)",
          isAc: true,
          refundable: true,
          dataSource: "demo_adapter",
          fromName: dAirHub.airportName!,
          toName: req.destination,
          fromLat: dAirHub.airportLat,
          fromLng: dAirHub.airportLng!,
          toLat: dDoorLat,
          toLng: dDoorLng,
          distanceKm: fromAirportKm * 1.15,
          durationMin: Math.max(20, ((fromAirportKm * 1.15) / 36) * 60),
          transferBufferMin: 0,
          departIso: addMinutes(s2.scheduledArriveAt, s2.transferBufferMin),
          fareInr: estimateLocalFare("cab", fromAirportKm * 1.15, pax),
          cancellationPolicy: "Standard ride-hailing cancellation rules.",
        });
        segs.push(s3);
      }

      candidates.push(
        assembleJourney({
          id: `j-flight-${oHub.key}-${dHub.key}`,
          category: "Fastest",
          originLabel: req.origin,
          destinationLabel: req.destination,
          segments: segs,
          luggage: req.luggage,
          explanation: `Shortest total door-to-door time via ${oAirHub.airportCode} → ${dAirHub.airportCode} including a 90-minute airport security buffer.`,
        })
      );
    }
  }

  // -------------------------------------------------------------------------
  // OPTION 3: BUDGET STATE BUS + E-RICKSHAW / BIKE TAXI (Cheapest & Eco)
  // -------------------------------------------------------------------------
  if (intercity) {
    const segs: JourneySegment[] = [];
    const firstMode: TransportMode = req.originPoint
      ? (pax > 1 || req.luggage === "heavy" || req.seniors > 0 || busPickupKm > 12 || req.accessibleOnly ? "cab" : "auto")
      : req.luggage === "heavy" || req.seniors > 0 ? "e_rickshaw" : "bike_taxi";
    const s1 = buildSegment({
      id: "bus-1",
      order: 1,
      role: "first_mile",
      mode: firstMode,
      providerName: firstMode === "bike_taxi" ? "Rapido Bike Taxi (Demo Est.)" : firstMode === "cab" ? "Local Cab (Demo Est.)" : firstMode === "auto" ? "Local Auto (Demo Est.)" : "E-Rickshaw Feeder (Demo Est.)",
      isAc: false,
      refundable: true,
      dataSource: "demo_adapter",
      fromName: req.origin,
      toName: oHub.busTerminal,
      fromLat: oDoorLat,
      fromLng: oDoorLng,
      toLat: oHub.busLat,
      toLng: oHub.busLng,
      distanceKm: busPickupKm,
      durationMin: Math.max(10, (busPickupKm / 26) * 60),
      transferBufferMin: TRANSPORT_MODES.govt_bus.minTransferBufferMin,
      departIso: startIso,
      fareInr: estimateLocalFare(firstMode, busPickupKm, pax),
      cancellationPolicy: "Instant free cancellation before pickup.",
    });
    segs.push(s1);

    const busDepart = addMinutes(s1.scheduledArriveAt, s1.transferBufferMin);
    const busMin = Math.max(40, Math.round((roadKm / 50) * 60));
    const busFare = Math.round((85 + roadKm * 1.05) * effectivePax);
    const s2 = buildSegment({
      id: "bus-2",
      order: 2,
      role: "main",
      mode: "govt_bus",
      providerName: `${oHub.state} State Transport (GSRTC/State Express Demo)`,
      travelClass: "Express Non-AC",
      isAc: false,
      refundable: true,
      dataSource: "demo_adapter",
      fromName: oHub.busTerminal,
      toName: dHub.busTerminal,
      fromLat: oHub.busLat,
      fromLng: oHub.busLng,
      toLat: dHub.busLat,
      toLng: dHub.busLng,
      distanceKm: roadKm,
      durationMin: busMin,
      transferBufferMin: 15,
      departIso: busDepart,
      fareInr: busFare,
      cancellationPolicy: "State bus cancellation slab (10–25% fee up to 2 hrs prior).",
      platformOrGate: "Bay 5 (Est.)",
    });
    segs.push(s2);

    const lastMode: TransportMode = req.destinationPoint ? "cab" : req.luggage === "heavy" ? "auto" : "e_rickshaw";
    const s3 = buildSegment({
      id: "bus-3",
      order: 3,
      role: "last_mile",
      mode: lastMode,
      providerName: lastMode === "cab" ? "Local Cab (Demo Est.)" : lastMode === "auto" ? "Local Auto-Rickshaw (Demo Est.)" : "Electric Rickshaw (Demo Est.)",
      isAc: false,
      refundable: true,
      dataSource: "demo_adapter",
      fromName: dHub.busTerminal,
      toName: req.destination,
      fromLat: dHub.busLat,
      fromLng: dHub.busLng,
      toLat: dDoorLat,
      toLng: dDoorLng,
      distanceKm: busDropoffKm,
      durationMin: Math.max(12, (busDropoffKm / 20) * 60),
      transferBufferMin: 0,
      departIso: addMinutes(s2.scheduledArriveAt, s2.transferBufferMin),
      fareInr: estimateLocalFare(lastMode, busDropoffKm, pax),
      cancellationPolicy: "Pay locally / free cancel.",
    });
    segs.push(s3);

    candidates.push(
      assembleJourney({
        id: `j-govtbus-${oHub.key}-${dHub.key}`,
        category: "Cheapest",
        originLabel: req.origin,
        destinationLabel: req.destination,
        segments: segs,
        luggage: req.luggage,
        explanation:
          "Lowest estimated door-to-door fare using state transport + affordable first/last-mile feeders.",
      })
    );
  }

  // -------------------------------------------------------------------------
  // OPTION 4: DIRECT DOOR-TO-DOOR CAB (Zero Transfers, Family / Senior / Accessible)
  // -------------------------------------------------------------------------
  if (roadKm <= 750) {
    const localRide = !intercity;
    const cabMin = Math.max(localRide ? 8 : 25, Math.round((roadKm / (localRide ? 24 : 56)) * 60));
    const cabFare = localRide ? estimateLocalFare("cab", roadKm, pax) : Math.round((450 + roadKm * 16.5) * Math.max(1, Math.ceil(pax / 4)));
    const s1 = buildSegment({
      id: "cab-direct-1",
      order: 1,
      role: "main",
      mode: "cab",
      providerName: localRide ? "Direct Local Cab (Demo Est.)" : "Direct Intercity AC Cab (Sedan/SUV Demo Est.)",
      travelClass: pax > 4 ? "AC SUV (6-Seater)" : "AC Sedan",
      isAc: true,
      refundable: true,
      dataSource: "demo_adapter",
      fromName: req.origin,
      toName: req.destination,
      fromLat: oDoorLat,
      fromLng: oDoorLng,
      toLat: dDoorLat,
      toLng: dDoorLng,
      distanceKm: roadKm,
      durationMin: cabMin,
      transferBufferMin: 0,
      departIso: startIso,
      fareInr: cabFare,
      cancellationPolicy: "Free cancellation up to 2 hours before scheduled pickup.",
    });

    candidates.push(
      assembleJourney({
        id: `j-directcab-${oHub.key}-${dHub.key}`,
        category: "Fewest Transfers",
        originLabel: req.origin,
        destinationLabel: req.destination,
        segments: [s1],
        luggage: req.luggage,
        explanation:
          "Zero transfers and zero walking—doorstep pickup straight to your destination. Ideal for families, heavy luggage, and senior citizens.",
      })
    );
  }

  if (!intercity && roadKm <= 15 && pax <= 3 && !req.accessibleOnly && req.luggage !== "heavy") {
    candidates.push(assembleJourney({
      id: `j-directauto-${oHub.key}`, category: "Cheapest", originLabel: req.origin, destinationLabel: req.destination,
      luggage: req.luggage, explanation: "An estimated local auto ride without transfers. Check your area and pickup point with the provider.",
      segments: [buildSegment({
        id: "auto-direct-1", order: 1, role: "main", mode: "auto",
        providerName: "Direct Local Auto (Demo Est.)", isAc: false, refundable: false, dataSource: "demo_adapter",
        fromName: req.origin, toName: req.destination, fromLat: oDoorLat, fromLng: oDoorLng,
        toLat: dDoorLat, toLng: dDoorLng, distanceKm: roadKm, durationMin: Math.max(8, roadKm * 3),
        transferBufferMin: 0, departIso: startIso, fareInr: estimateLocalFare("auto", roadKm, pax),
        cancellationPolicy: "Check with the ride provider.",
      })],
    }));
  }

  // -------------------------------------------------------------------------
  // OPTION 5: OVERNIGHT PRIVATE AC SLEEPER BUS
  // -------------------------------------------------------------------------
  const overnightStart = makeStartIso(req.travelDate, "21:30");
  if (intercity && roadKm >= 180 && (!exactDoors || overnightStart >= startIso)) {
    const s1 = buildSegment({
      id: "ov-1",
      order: 1,
      role: "first_mile",
      mode: req.originPoint ? "cab" : "auto",
      providerName: req.originPoint ? "Evening Cab (Demo Est.)" : "Evening Auto (Demo Est.)",
      isAc: false,
      refundable: true,
      dataSource: "demo_adapter",
      fromName: req.origin,
      toName: oHub.busTerminal,
      fromLat: oDoorLat,
      fromLng: oDoorLng,
      toLat: oHub.busLat,
      toLng: oHub.busLng,
      distanceKm: busPickupKm,
      durationMin: Math.max(12, (busPickupKm / 24) * 60),
      transferBufferMin: 20,
      departIso: overnightStart,
      fareInr: estimateLocalFare(req.originPoint ? "cab" : "auto", busPickupKm, pax),
      cancellationPolicy: "Free cancellation before pickup.",
    });

    const busMin = Math.max(180, Math.round((roadKm / 58) * 60));
    const s2 = buildSegment({
      id: "ov-2",
      order: 2,
      role: "main",
      mode: "private_bus",
      providerName: "Private Volvo AC Sleeper Coach (Demo Est.)",
      travelClass: "2+1 AC Sleeper",
      isAc: true,
      refundable: true,
      dataSource: "demo_adapter",
      fromName: oHub.busTerminal,
      toName: dHub.busTerminal,
      fromLat: oHub.busLat,
      fromLng: oHub.busLng,
      toLat: dHub.busLat,
      toLng: dHub.busLng,
      distanceKm: roadKm,
      durationMin: busMin,
      transferBufferMin: 15,
      departIso: addMinutes(s1.scheduledArriveAt, s1.transferBufferMin),
      fareInr: Math.round((380 + roadKm * 2.15) * effectivePax),
      cancellationPolicy: "80% refund up to 12 hours prior to departure.",
    });

    const s3 = buildSegment({
      id: "ov-3",
      order: 3,
      role: "last_mile",
      mode: "cab",
      providerName: "Morning Cab Transfer (Demo Est.)",
      isAc: true,
      refundable: true,
      dataSource: "demo_adapter",
      fromName: dHub.busTerminal,
      toName: req.destination,
      fromLat: dHub.busLat,
      fromLng: dHub.busLng,
      toLat: dDoorLat,
      toLng: dDoorLng,
      distanceKm: busDropoffKm,
      durationMin: Math.max(12, (busDropoffKm / 28) * 60),
      transferBufferMin: 0,
      departIso: addMinutes(s2.scheduledArriveAt, s2.transferBufferMin),
      fareInr: estimateLocalFare("cab", busDropoffKm, pax),
      cancellationPolicy: "Standard ride cancellation.",
    });

    candidates.push(
      assembleJourney({
        id: `j-overnight-${oHub.key}-${dHub.key}`,
        category: "Overnight",
        originLabel: req.origin,
        destinationLabel: req.destination,
        segments: [s1, s2, s3],
        luggage: req.luggage,
        explanation:
          "Departs 21:30 IST in an AC Sleeper coach so you travel overnight and save a hotel night.",
      })
    );
  }

  // -------------------------------------------------------------------------
  // OPTION 6: ECO-FRIENDLY WALK + TRAIN / METRO / FERRY
  // -------------------------------------------------------------------------
  if (!req.originPoint && !req.destinationPoint) {
    const walkKm = 0.5;
    const s1 = buildSegment({
      id: "eco-1",
      order: 1,
      role: "first_mile",
      mode: "walk",
      providerName: "Walking Access",
      isAc: false,
      refundable: true,
      dataSource: "demo_adapter",
      fromName: req.origin,
      toName: `${oHub.city} Transit Feeder Stop`,
      fromLat: oDoorLat,
      fromLng: oDoorLng,
      toLat: oHub.lat - 0.01,
      toLng: oHub.lng - 0.01,
      distanceKm: walkKm,
      durationMin: 8,
      transferBufferMin: 10,
      departIso: startIso,
      fareInr: 0,
      cancellationPolicy: "N/A",
    });

    const mainMode: TransportMode = oHub.hasFerry && dHub.hasFerry ? "ferry" : "train";
    const s2 = buildSegment({
      id: "eco-2",
      order: 2,
      role: "main",
      mode: mainMode,
      providerName:
        mainMode === "ferry"
          ? "Coastal Ro-Ro Ferry Service (Demo Est.)"
          : "Electric Intercity Express Train (Demo Est.)",
      travelClass: mainMode === "ferry" ? "Deck Class" : "AC Chair Car",
      isAc: true,
      refundable: true,
      dataSource: "demo_adapter",
      fromName: mainMode === "ferry" ? `${oHub.city} Ferry Terminal` : oHub.railwayStation,
      toName: mainMode === "ferry" ? `${dHub.city} Ferry Terminal` : dHub.railwayStation,
      fromLat: oHub.railLat,
      fromLng: oHub.railLng,
      toLat: dHub.railLat,
      toLng: dHub.railLng,
      distanceKm: crowKm * 1.1,
      durationMin: Math.max(50, Math.round(((crowKm * 1.1) / (mainMode === "ferry" ? 30 : 75)) * 60)),
      transferBufferMin: 15,
      departIso: addMinutes(s1.scheduledArriveAt, s1.transferBufferMin + 20),
      fareInr: Math.round((120 + crowKm * 1.15) * effectivePax),
      cancellationPolicy: "Standard rail/ferry refund schedule.",
    });

    const lastEcoMode: TransportMode = dHub.hasMetro ? "metro" : "e_rickshaw";
    const s3 = buildSegment({
      id: "eco-3",
      order: 3,
      role: "last_mile",
      mode: lastEcoMode,
      providerName: lastEcoMode === "metro" ? `${dHub.city} Metro (Electric)` : "Electric Rickshaw (Zero-Tailpipe)",
      isAc: lastEcoMode === "metro",
      refundable: true,
      dataSource: "demo_adapter",
      fromName: s2.toName,
      toName: req.destination,
      fromLat: dHub.railLat,
      fromLng: dHub.railLng,
      toLat: dDoorLat,
      toLng: dDoorLng,
      distanceKm: lastMileKm,
      durationMin: 18,
      transferBufferMin: 0,
      departIso: addMinutes(s2.scheduledArriveAt, s2.transferBufferMin),
      fareInr: estimateLocalFare(lastEcoMode, lastMileKm, pax),
      cancellationPolicy: "Standard transit ticket.",
    });

    candidates.push(
      assembleJourney({
        id: `j-eco-${oHub.key}-${dHub.key}`,
        category: "Eco-Friendly",
        originLabel: req.origin,
        destinationLabel: req.destination,
        segments: [s1, s2, s3],
        luggage: req.luggage,
        explanation:
          "Lowest estimated CO₂ emissions by pairing electric rail/ferry with zero-tailpipe local transit.",
      })
    );
  }

  // -------------------------------------------------------------------------
  // LIVE APPROVED PARTNER DATABASE ROUTES (Partner Portal integration!)
  // -------------------------------------------------------------------------
  for (const pr of intercity ? partnerRoutes : []) {
    const oMatch =
      pr.originCity.toLowerCase().includes(oHub.city.toLowerCase()) ||
      oHub.city.toLowerCase().includes(pr.originCity.toLowerCase());
    const dMatch =
      pr.destCity.toLowerCase().includes(dHub.city.toLowerCase()) ||
      dHub.city.toLowerCase().includes(pr.destCity.toLowerCase());
    if (!oMatch || !dMatch || pr.seatsAvailable < pax) continue;

    const pMode: TransportMode = (
      TRANSPORT_MODES[pr.mode as TransportMode] ? pr.mode : "private_bus"
    ) as TransportMode;

    const pStart = makeStartIso(req.travelDate, pr.departureTime || req.departureTime);
    const partnerSegments: JourneySegment[] = [];
    const connector = (first: boolean, departIso: string) => {
      const hub = first ? oHub : dHub;
      const door = first ? req.originPoint! : req.destinationPoint!;
      const km = Math.max(0.2, haversineKm(door.lat, door.lng, hub.lat, hub.lng) * 1.25);
      return buildSegment({
        id: `partner-${pr.id}-${first ? "pickup" : "dropoff"}`,
        order: first ? 1 : partnerSegments.length + 1,
        role: first ? "first_mile" : "last_mile",
        mode: "cab", providerName: "Local cab (estimated; confirm operator stop)",
        isAc: true, refundable: false, dataSource: "demo_adapter",
        fromName: first ? req.origin : pr.destCity,
        toName: first ? pr.originCity : req.destination,
        fromLat: first ? door.lat : hub.lat, fromLng: first ? door.lng : hub.lng,
        toLat: first ? hub.lat : door.lat, toLng: first ? hub.lng : door.lng,
        distanceKm: km, durationMin: Math.max(10, Math.round(km * 3)),
        transferBufferMin: first ? 20 : 0,
        departIso, fareInr: Math.round(Math.max(150, km * 24) * Math.max(1, Math.ceil(pax / 4))),
        cancellationPolicy: "Check with the ride provider.",
      });
    };
    if (req.originPoint) {
      const sample = connector(true, pStart);
      let pickup = connector(true, addMinutes(pStart, -(sample.durationMin + 20)));
      // A traffic bucket change can make the connector take longer at its actual departure time.
      for (let tries = 0; tries < 4 && Date.parse(pickup.scheduledArriveAt) + 20 * 60_000 > Date.parse(pStart); tries++) {
        pickup = connector(true, addMinutes(pickup.scheduledDepartAt, -(pickup.durationMin + 20)));
      }
      if (Date.parse(pickup.scheduledArriveAt) + 20 * 60_000 > Date.parse(pStart) ||
          Date.parse(pickup.scheduledDepartAt) < Date.parse(startIso)) continue;
      partnerSegments.push(pickup);
    } else if (Date.parse(pStart) < Date.parse(startIso)) continue;

    const seg = buildSegment({
      id: `partner-${pr.id}`,
      order: partnerSegments.length + 1,
      role: "main",
      mode: pMode,
      providerName: `${pr.businessName} (Verified Partner)`,
      isAc: pr.isAc,
      refundable: pr.refundable,
      dataSource: "partner_db",
      partnerRouteId: pr.id,
      fromName: pr.originCity,
      toName: pr.destCity,
      fromLat: oHub.lat,
      fromLng: oHub.lng,
      toLat: dHub.lat,
      toLng: dHub.lng,
      distanceKm: roadKm,
      durationMin: pr.durationMin,
      transferBufferMin: 0,
      departIso: pStart,
      fareInr: Math.round(pr.fareInr * pax),
      cancellationPolicy: pr.refundable
        ? "Partner refundable up to 6 hours before departure."
        : "Non-refundable partner fare.",
    });

    partnerSegments.push(seg);
    if (req.destinationPoint) partnerSegments.push(connector(false, addMinutes(seg.scheduledArriveAt, 15)));

    candidates.push(
      assembleJourney({
        id: `j-partner-${pr.id}`,
        category: pr.isAc ? "Most Comfortable" : "Best Overall",
        isSponsored: pr.isSponsored,
        originLabel: req.origin,
        destinationLabel: req.destination,
        segments: partnerSegments,
        luggage: req.luggage,
        explanation: `TravelOne Partner route operated by ${pr.businessName}${
          pr.isSponsored ? " (Sponsored Listing — ranked transparently alongside organic options)." : "."
        }${partnerSegments.length > 1 ? " Local cab connections use estimated city stops. Ask the operator for the exact meeting points." : ""}`,
      })
    );
  }

  // -------------------------------------------------------------------------
  // APPLY USER PREFERENCES, CONSTRAINTS & ASSIGN ALL SPECIALTY LABELS
  // -------------------------------------------------------------------------
  let filtered = candidates.filter((j) => {
    if (!j.luggageCompatible) return false;
    if (req.budgetInr && req.budgetInr > 0 && j.totalFareInr > req.budgetInr) return false;
    if (req.maxTransfers !== undefined && j.transfersCount > req.maxTransfers) return false;
    if (req.maxWalkKm !== undefined && j.walkingDistanceKm > req.maxWalkKm) return false;
    if (req.accessibleOnly && !j.accessibleFriendly) return false;
    if (req.avoidModes && req.avoidModes.length > 0) {
      if (j.modesUsed.some((m) => req.avoidModes!.includes(m))) return false;
    }
    if (req.preferredModes && req.preferredModes.length > 0) {
      if (!j.modesUsed.some((m) => req.preferredModes!.includes(m))) return false;
    }
    if (req.requiredArrivalTime && !arrivesBy(j.arrivalAt, req.requiredArrivalDate ?? req.travelDate, req.requiredArrivalTime)) return false;
    return true;
  });

  // Track whether strict filters had zero exact matches so callers can warn the user transparently
  const filtersRelaxed = filtered.length === 0;
  if (filtersRelaxed && !req.strictFilters && !req.requiredArrivalTime) filtered = candidates;

  // Deterministic multi-objective tagging (organic winners never hijacked by sponsored listings)
  const organic = filtered.filter((j) => !j.isSponsored);
  if (organic.length > 0) {
    const bestOverall = organic.find((j) => j.category === "Best Overall");
    organic.forEach((j) => { j.category = "Alternative"; });
    const assigned = new Set<string>();
    if (bestOverall) {
      bestOverall.category = "Best Overall";
      assigned.add(bestOverall.id);
    }
    const choose = (sorted: typeof organic) => {
      const winner = sorted.find((j) => !assigned.has(j.id));
      if (winner) assigned.add(winner.id);
      return winner;
    };
    const cheapest = choose([...organic].sort((a, b) => a.totalFareInr - b.totalFareInr));
    const fastest = choose([...organic].sort((a, b) => a.totalDurationMin - b.totalDurationMin));
    const eco = choose([...organic].sort((a, b) => a.totalCarbonKg - b.totalCarbonKg));
    const comfortable = choose([...organic].sort((a, b) => {
      const scoreA = (a.accessibleFriendly ? 2 : 0) + (a.seniorFriendly ? 2 : 0) - a.transfersCount;
      const scoreB = (b.accessibleFriendly ? 2 : 0) + (b.seniorFriendly ? 2 : 0) - b.transfersCount;
      return scoreB - scoreA;
    }));

    if (cheapest) cheapest.category = "Cheapest";
    if (fastest) fastest.category = "Fastest";
    if (eco) eco.category = "Eco-Friendly";
    if (comfortable) {
      if (req.seniors > 0 && comfortable.seniorFriendly) comfortable.category = "Senior Citizen-Friendly";
      else if (req.accessibleOnly && comfortable.accessibleFriendly) comfortable.category = "Accessible";
      else if (req.children > 0 && comfortable.transfersCount === 0) comfortable.category = "Family-Friendly";
      else comfortable.category = "Most Comfortable";
    }

    // Categories are assigned after the individual route templates are built.
    // Regenerate the rationale here so it describes the final ranked option.
    for (const journey of organic) {
      const priceQualifier = journey.priceVerificationStatus === "partner_verified" ? "listed" : "estimated";
      switch (journey.category) {
        case "Best Overall":
          journey.explanation = "A balanced option across planner-estimated fare, travel time, transfers and walking. Verify every leg with its operator.";
          break;
        case "Cheapest":
          journey.explanation = `Lowest ${priceQualifier} total among the routes shown. Verify the final fare and fees with each operator.`;
          break;
        case "Fastest":
          journey.explanation = "Shortest planner-estimated door-to-door time among the routes shown. Operator schedules and transfer times are not confirmed.";
          break;
        case "Eco-Friendly":
          journey.explanation = "Lowest modeled emissions among the routes shown, based on the transport modes in this itinerary; emissions are estimates.";
          break;
        case "Most Comfortable":
        case "Family-Friendly":
        case "Senior Citizen-Friendly":
        case "Accessible":
          journey.explanation = `Selected using the planner's transfer, walking and accessibility rules. Confirm vehicle and station facilities with operators.`;
          break;
        case "Alternative":
          journey.explanation = "Alternative route. Compare its estimated time, price and transfer details before choosing.";
          break;
      }
    }
  }

  // Sort: Best Overall -> Fastest -> Cheapest -> Others -> Sponsored clearly last
  const priorityOrder: Record<string, number> = {
    "Best Overall": 1,
    Alternative: 11,
    Fastest: 2,
    Cheapest: 3,
    "Most Comfortable": 4,
    "Family-Friendly": 5,
    "Senior Citizen-Friendly": 6,
    Accessible: 7,
    "Fewest Transfers": 8,
    "Eco-Friendly": 9,
    Overnight: 10,
  };

  const weatherBuf = req.weatherExtraBufferMin || 0;
  const scored = filtered.map((j) => {
    const metrics = scoreJourneyMultiObjective(j, filtered, weatherBuf);
    return {
      ...j,
      compositeScore: metrics.compositeScore,
      missedConnectionProbPct: metrics.missedConnectionProbPct,
      isParetoOptimal: metrics.isParetoOptimal,
      reliabilityScore: Math.max(50, Math.min(99, 100 - metrics.missedConnectionProbPct)),
    };
  });

  return scored.sort((a, b) => {
    if (a.isSponsored !== b.isSponsored) return a.isSponsored ? 1 : -1;
    const pDiff = (priorityOrder[a.category] || 99) - (priorityOrder[b.category] || 99);
    if (pDiff !== 0) return pDiff;
    return (b.compositeScore || 0) - (a.compositeScore || 0);
  });
}


export interface DetailedJourneyPlanResult {
  journeys: CompleteJourneyOption[];
  filtersRelaxed: boolean;
  relaxedNotice: string | null;
}

export function planMultimodalJourneysDetailed(
  req: JourneySearchRequest,
  partnerRoutes: PartnerRouteFeed[] = []
): DetailedJourneyPlanResult {
  const all = planMultimodalJourneys(req, partnerRoutes);
  const strictlyMatches = all.some((j) => {
    if (!j.luggageCompatible) return false;
    if (req.budgetInr && req.budgetInr > 0 && j.totalFareInr > req.budgetInr) return false;
    if (req.maxTransfers !== undefined && j.transfersCount > req.maxTransfers) return false;
    if (req.maxWalkKm !== undefined && j.walkingDistanceKm > req.maxWalkKm) return false;
    if (req.accessibleOnly && !j.accessibleFriendly) return false;
    if (req.avoidModes && req.avoidModes.length > 0 && j.modesUsed.some((m) => req.avoidModes!.includes(m))) {
      return false;
    }
    if (req.preferredModes && req.preferredModes.length > 0 && !j.modesUsed.some((m) => req.preferredModes!.includes(m))) {
      return false;
    }
    if (req.requiredArrivalTime && !arrivesBy(j.arrivalAt, req.requiredArrivalDate ?? req.travelDate, req.requiredArrivalTime)) return false;
    return true;
  });

  return {
    journeys: all,
    filtersRelaxed: !strictlyMatches,
    relaxedNotice: !strictlyMatches
      ? (req.requiredArrivalTime
        ? `No routes were found meeting all selected filters, including arrival by ${req.requiredArrivalDate ?? req.travelDate} at ${req.requiredArrivalTime} IST. No filters were relaxed.`
        : req.strictFilters
          ? "No routes match your filters. Edit your preferences and search again; no filters were relaxed."
          : "No routes matched all strict filter criteria (budget, accessibility, transfer cap, or excluded modes). Showing closest available alternatives instead.")
      : null,
  };
}
