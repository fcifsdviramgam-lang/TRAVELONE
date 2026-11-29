import { INDIAN_HUBS, haversineKm, type CityHub } from "@/lib/providers/hubs";
import { TRANSPORT_MODES, type CompleteJourneyOption, type TransportMode } from "@/lib/providers/types";

export interface GraphEdge {
  fromKey: string;
  toKey: string;
  mode: TransportMode;
  distanceKm: number;
  baseDurationMin: number;
  baseFareInr: number;
  co2Kg: number;
  historicalDelayProb: number; // 0..1
}

export interface GraphPathResult {
  hubPath: string[];
  edges: GraphEdge[];
  totalWeight: number;
  totalDurationMin: number;
  totalFareInr: number;
  totalCarbonKg: number;
}

/**
 * Computes IST time-of-day traffic congestion multiplier for road modes.
 * Peak urban commute windows (08:00-11:00 and 17:30-21:00 IST) add realistic delay.
 */
export function getIstTrafficMultiplier(timeHHMM: string, mode: TransportMode): number {
  const isRoad = [
    "cab",
    "auto",
    "bike_taxi",
    "e_rickshaw",
    "shuttle",
    "govt_bus",
    "private_bus",
    "intercity_bus",
    "carpool",
    "self_drive",
    "private_vehicle",
  ].includes(mode);
  if (!isRoad) return 1.0;

  const [hStr, mStr] = (timeHHMM || "09:00").split(":");
  const mins = (Number(hStr) || 9) * 60 + (Number(mStr) || 0);
  // Morning peak 08:00 - 11:00
  if (mins >= 480 && mins <= 660) return 1.25;
  // Evening peak 17:30 - 21:00
  if (mins >= 1050 && mins <= 1260) return 1.3;
  // Late night 23:00 - 05:30 (clear roads)
  if (mins >= 1380 || mins <= 330) return 0.9;
  return 1.05;
}

/**
 * Builds an intercity multimodal transit graph across Indian hubs.
 */
export function buildIntercityTransitGraph(
  departureTimeHHMM = "08:00",
  avoidModes: TransportMode[] = []
): Map<string, GraphEdge[]> {
  const adj = new Map<string, GraphEdge[]>();
  const addEdge = (e: GraphEdge) => {
    if (avoidModes.includes(e.mode)) return;
    const list = adj.get(e.fromKey) || [];
    list.push(e);
    adj.set(e.fromKey, list);
  };

  for (let i = 0; i < INDIAN_HUBS.length; i++) {
    for (let j = 0; j < INDIAN_HUBS.length; j++) {
      if (i === j) continue;
      const a: CityHub = INDIAN_HUBS[i];
      const b: CityHub = INDIAN_HUBS[j];
      const crowKm = haversineKm(a.lat, a.lng, b.lat, b.lng);

      // Rail edges up to 1600 km
      if (crowKm <= 1600) {
        const railKm = crowKm * 1.12;
        addEdge({
          fromKey: a.key,
          toKey: b.key,
          mode: "train",
          distanceKm: Math.round(railKm * 10) / 10,
          baseDurationMin: Math.max(45, Math.round((railKm / 74) * 60)),
          baseFareInr: Math.round(140 + railKm * 1.35),
          co2Kg: Math.round(railKm * TRANSPORT_MODES.train.co2KgPerKm * 100) / 100,
          historicalDelayProb: 0.14,
        });
      }

      // Direct Flight edges between airport hubs >= 180 km
      if (a.airportCode && b.airportCode && crowKm >= 180) {
        addEdge({
          fromKey: a.key,
          toKey: b.key,
          mode: "flight",
          distanceKm: crowKm,
          baseDurationMin: Math.max(55, Math.round((crowKm / 650) * 60 + 25)),
          baseFareInr: Math.round(2450 + crowKm * 4.4),
          co2Kg: Math.round(crowKm * TRANSPORT_MODES.flight.co2KgPerKm * 100) / 100,
          historicalDelayProb: 0.11,
        });
      }

      // Intercity Bus & Cab edges up to 650 km with IST traffic multiplier
      if (crowKm <= 650) {
        const roadKm = crowKm * 1.18;
        const busMult = getIstTrafficMultiplier(departureTimeHHMM, "private_bus");
        addEdge({
          fromKey: a.key,
          toKey: b.key,
          mode: "private_bus",
          distanceKm: Math.round(roadKm * 10) / 10,
          baseDurationMin: Math.max(40, Math.round(((roadKm / 56) * 60) * busMult)),
          baseFareInr: Math.round(220 + roadKm * 1.85),
          co2Kg: Math.round(roadKm * TRANSPORT_MODES.private_bus.co2KgPerKm * 100) / 100,
          historicalDelayProb: 0.16,
        });

        const cabMult = getIstTrafficMultiplier(departureTimeHHMM, "cab");
        addEdge({
          fromKey: a.key,
          toKey: b.key,
          mode: "cab",
          distanceKm: Math.round(roadKm * 10) / 10,
          baseDurationMin: Math.max(30, Math.round(((roadKm / 58) * 60) * cabMult)),
          baseFareInr: Math.round(450 + roadKm * 16.5),
          co2Kg: Math.round(roadKm * TRANSPORT_MODES.cab.co2KgPerKm * 100) / 100,
          historicalDelayProb: 0.08,
        });
      }
    }
  }

  return adj;
}

/**
 * Time-dependent Dijkstra shortest-path solver supporting multi-objective weights:
 * "fastest" | "cheapest" | "eco" | "balanced"
 */
export function runDijkstraTransitPath(params: {
  originKey: string;
  destKey: string;
  objective: "fastest" | "cheapest" | "eco" | "balanced";
  departureTimeHHMM?: string;
  avoidModes?: TransportMode[];
  maxHops?: number;
}): GraphPathResult | null {
  const adj = buildIntercityTransitGraph(params.departureTimeHHMM || "08:00", params.avoidModes || []);
  if (!adj.has(params.originKey)) return null;

  const maxHops = params.maxHops ?? 2;
  const edgeWeight = (e: GraphEdge, isTransfer: boolean): number => {
    const transferPenaltyMin = isTransfer ? TRANSPORT_MODES[e.mode].minTransferBufferMin : 0;
    const dur = e.baseDurationMin + transferPenaltyMin;
    switch (params.objective) {
      case "fastest":
        return dur;
      case "cheapest":
        return e.baseFareInr + (isTransfer ? 50 : 0);
      case "eco":
        return e.co2Kg * 100 + dur * 0.05;
      case "balanced":
      default:
        return dur * 1.2 + e.baseFareInr * 0.18 + e.co2Kg * 2.5 + (isTransfer ? 35 : 0);
    }
  };

  interface State {
    node: string;
    weight: number;
    hops: number;
    path: string[];
    edges: GraphEdge[];
  }

  const queue: State[] = [{ node: params.originKey, weight: 0, hops: 0, path: [params.originKey], edges: [] }];
  const bestSeen = new Map<string, number>();

  let bestResult: State | null = null;

  while (queue.length > 0) {
    queue.sort((a, b) => a.weight - b.weight);
    const cur = queue.shift()!;
    if (bestResult && cur.weight >= bestResult.weight) break;

    if (cur.node === params.destKey) {
      bestResult = cur;
      break;
    }
    if (cur.hops >= maxHops) continue;

    const visitKey = `${cur.node}:${cur.hops}`;
    const prevBest = bestSeen.get(visitKey);
    if (prevBest !== undefined && prevBest <= cur.weight) continue;
    bestSeen.set(visitKey, cur.weight);

    for (const edge of adj.get(cur.node) || []) {
      if (cur.path.includes(edge.toKey)) continue;
      const w = cur.weight + edgeWeight(edge, cur.hops > 0);
      queue.push({
        node: edge.toKey,
        weight: w,
        hops: cur.hops + 1,
        path: [...cur.path, edge.toKey],
        edges: [...cur.edges, edge],
      });
    }
  }

  if (!bestResult) return null;

  const totalDurationMin = bestResult.edges.reduce((sum, e, idx) => {
    const buf = idx > 0 ? TRANSPORT_MODES[e.mode].minTransferBufferMin : 0;
    return sum + e.baseDurationMin + buf;
  }, 0);
  const totalFareInr = bestResult.edges.reduce((sum, e) => sum + e.baseFareInr, 0);
  const totalCarbonKg = Math.round(bestResult.edges.reduce((sum, e) => sum + e.co2Kg, 0) * 100) / 100;

  return {
    hubPath: bestResult.path,
    edges: bestResult.edges,
    totalWeight: Math.round(bestResult.weight * 10) / 10,
    totalDurationMin,
    totalFareInr,
    totalCarbonKg,
  };
}

/**
 * Estimates missed-connection probability (0..100%) from transfer count,
 * tightest transfer buffer vs mode minimum, and weather delay risk.
 */
export function computeMissedConnectionProbability(
  journey: CompleteJourneyOption,
  weatherExtraBufferMin = 0
): number {
  if (journey.transfersCount === 0) return 1; // Direct door-to-door

  let riskPct = 4 + journey.transfersCount * 4;
  for (let i = 0; i < journey.segments.length - 1; i++) {
    const cur = journey.segments[i];
    const next = journey.segments[i + 1];
    const reqBuf = TRANSPORT_MODES[next.mode]?.minTransferBufferMin ?? 15;
    const actualBuf = Math.round(
      (Date.parse(next.scheduledDepartAt) - Date.parse(cur.scheduledArriveAt)) / 60_000
    );
    const margin = actualBuf - (reqBuf + weatherExtraBufferMin);
    if (margin < 0) riskPct += Math.min(35, Math.abs(margin) * 1.2);
    else if (margin < 10) riskPct += 6;
  }

  return Math.max(1, Math.min(85, Math.round(riskPct)));
}

/**
 * Multi-objective Pareto & utility scoring (0..100) balancing cost, speed,
 * reliability, comfort, and carbon footprint.
 */
export function scoreJourneyMultiObjective(
  journey: CompleteJourneyOption,
  allOptions: CompleteJourneyOption[],
  weatherExtraBufferMin = 0
): {
  compositeScore: number;
  missedConnectionProbPct: number;
  isParetoOptimal: boolean;
} {
  const minFare = Math.min(...allOptions.map((o) => o.totalFareInr), 1);
  const maxFare = Math.max(...allOptions.map((o) => o.totalFareInr), minFare + 1);
  const minDur = Math.min(...allOptions.map((o) => o.totalDurationMin), 1);
  const maxDur = Math.max(...allOptions.map((o) => o.totalDurationMin), minDur + 1);
  const minCo2 = Math.min(...allOptions.map((o) => o.totalCarbonKg), 0);
  const maxCo2 = Math.max(...allOptions.map((o) => o.totalCarbonKg), minCo2 + 1);

  const normFare = 1 - (journey.totalFareInr - minFare) / Math.max(1, maxFare - minFare);
  const normSpeed = 1 - (journey.totalDurationMin - minDur) / Math.max(1, maxDur - minDur);
  const normEco = 1 - (journey.totalCarbonKg - minCo2) / Math.max(1, maxCo2 - minCo2);
  const comfort =
    (journey.accessibleFriendly ? 0.4 : 0.15) +
    (journey.seniorFriendly ? 0.35 : 0.1) +
    Math.max(0, 0.25 - journey.transfersCount * 0.08);

  const missedConnectionProbPct = computeMissedConnectionProbability(journey, weatherExtraBufferMin);
  const reliabilityFactor = Math.max(0, 1 - missedConnectionProbPct / 100);

  const compositeScore = Math.round(
    (normFare * 0.32 + normSpeed * 0.3 + reliabilityFactor * 0.18 + comfort * 0.12 + normEco * 0.08) *
      100
  );

  // Pareto dominance check on (fare, duration, carbon)
  const dominated = allOptions.some(
    (other) =>
      other.id !== journey.id &&
      other.totalFareInr <= journey.totalFareInr &&
      other.totalDurationMin <= journey.totalDurationMin &&
      other.totalCarbonKg <= journey.totalCarbonKg &&
      (other.totalFareInr < journey.totalFareInr ||
        other.totalDurationMin < journey.totalDurationMin ||
        other.totalCarbonKg < journey.totalCarbonKg)
  );

  return {
    compositeScore: Math.max(1, Math.min(100, compositeScore)),
    missedConnectionProbPct,
    isParetoOptimal: !dominated,
  };
}
