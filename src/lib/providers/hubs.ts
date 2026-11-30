export interface CityHub {
  key: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
  airportCode?: string;
  airportName?: string;
  airportLat?: number;
  airportLng?: number;
  railwayStation: string;
  railLat: number;
  railLng: number;
  busTerminal: string;
  busLat: number;
  busLng: number;
  hasMetro: boolean;
  hasSuburban: boolean;
  hasFerry: boolean;
  aliases: string[];
}

export const INDIAN_HUBS: CityHub[] = [
  {
    key: "mehsana",
    city: "Mehsana",
    state: "Gujarat",
    lat: 23.588,
    lng: 72.3693,
    railwayStation: "Mehsana Junction (MSH)",
    railLat: 23.5951,
    railLng: 72.3712,
    busTerminal: "Mehsana GSRTC Bus Stand",
    busLat: 23.5924,
    busLng: 72.3741,
    hasMetro: false,
    hasSuburban: false,
    hasFerry: false,
    aliases: ["mahesana", "msh"],
  },
  {
    key: "palanpur",
    city: "Palanpur",
    state: "Gujarat",
    lat: 24.1724,
    lng: 72.4346,
    railwayStation: "Palanpur Junction (PNU)",
    railLat: 24.1755,
    railLng: 72.4292,
    busTerminal: "Palanpur GSRTC Depot",
    busLat: 24.1712,
    busLng: 72.4368,
    hasMetro: false,
    hasSuburban: false,
    hasFerry: false,
    aliases: ["pnu", "banaskantha"],
  },
  {
    key: "viramgam",
    city: "Viramgam",
    state: "Gujarat",
    lat: 23.1276,
    lng: 72.0535,
    railwayStation: "Viramgam Junction (VG)",
    railLat: 23.1276285,
    railLng: 72.053493,
    busTerminal: "Viramgam bus stop",
    busLat: 23.1292655,
    busLng: 72.0492023,
    hasMetro: false,
    hasSuburban: false,
    hasFerry: false,
    aliases: ["विरमगाम", "વિરમગામ"],
  },
  {
    key: "gandhidham",
    city: "Gandhidham",
    state: "Gujarat",
    lat: 23.0753,
    lng: 70.1337,
    airportCode: "IXY",
    airportName: "Kandla Airport (IXY)",
    airportLat: 23.1127,
    airportLng: 70.1003,
    railwayStation: "Gandhidham BG (GIMB)",
    railLat: 23.0715,
    railLng: 70.1286,
    busTerminal: "Gandhidham ST Bus Station",
    busLat: 23.0764,
    busLng: 70.1319,
    hasMetro: false,
    hasSuburban: false,
    hasFerry: false,
    aliases: ["adipur", "kandla", "gimb", "kutch"],
  },
  {
    key: "ahmedabad",
    city: "Ahmedabad",
    state: "Gujarat",
    lat: 23.0225,
    lng: 72.5714,
    airportCode: "AMD",
    airportName: "Sardar Vallabhbhai Patel Intl Airport (AMD)",
    airportLat: 23.0772,
    airportLng: 72.6347,
    railwayStation: "Ahmedabad Kalupur Jn (ADI)",
    railLat: 23.0268,
    railLng: 72.6011,
    busTerminal: "Geeta Mandir GSRTC Hub",
    busLat: 23.0127,
    busLng: 72.5923,
    hasMetro: true,
    hasSuburban: false,
    hasFerry: false,
    aliases: ["amd", "adi", "kalupur", "gandhinagar", "sabarmati"],
  },
  {
    key: "surat",
    city: "Surat",
    state: "Gujarat",
    lat: 21.1702,
    lng: 72.8311,
    airportCode: "STV",
    airportName: "Surat International Airport (STV)",
    airportLat: 21.1141,
    airportLng: 72.7418,
    railwayStation: "Surat Railway Station (ST)",
    railLat: 21.2049,
    railLng: 72.8407,
    busTerminal: "Surat Central GSRTC",
    busLat: 21.2032,
    busLng: 72.8419,
    hasMetro: true,
    hasSuburban: false,
    hasFerry: true,
    aliases: ["stv", "hazira"],
  },
  {
    key: "vadodara",
    city: "Vadodara",
    state: "Gujarat",
    lat: 22.3072,
    lng: 73.1812,
    airportCode: "BDQ",
    airportName: "Vadodara Airport (BDQ)",
    airportLat: 22.3362,
    airportLng: 73.2263,
    railwayStation: "Vadodara Junction (BRC)",
    railLat: 22.3106,
    railLng: 73.1809,
    busTerminal: "Vadodara Central Bus Stand",
    busLat: 22.3118,
    busLng: 73.1825,
    hasMetro: false,
    hasSuburban: false,
    hasFerry: false,
    aliases: ["baroda", "brc", "bdq"],
  },
  {
    key: "mumbai",
    city: "Mumbai",
    state: "Maharashtra",
    lat: 19.076,
    lng: 72.8777,
    airportCode: "BOM",
    airportName: "Chhatrapati Shivaji Maharaj Intl Airport (BOM)",
    airportLat: 19.0896,
    airportLng: 72.8656,
    railwayStation: "Mumbai Central (MMCT)",
    railLat: 18.9696,
    railLng: 72.8193,
    busTerminal: "Borivali / Dadar Intercity Hub",
    busLat: 19.0178,
    busLng: 72.8478,
    hasMetro: true,
    hasSuburban: true,
    hasFerry: true,
    aliases: ["bom", "mmct", "csmt", "mumbai airport", "bandra", "andheri", "navi mumbai"],
  },
  {
    key: "delhi",
    city: "Delhi",
    state: "Delhi NCR",
    lat: 28.6139,
    lng: 77.209,
    airportCode: "DEL",
    airportName: "Indira Gandhi Intl Airport (DEL)",
    airportLat: 28.5562,
    airportLng: 77.1,
    railwayStation: "New Delhi Railway Station (NDLS)",
    railLat: 28.6429,
    railLng: 77.2191,
    busTerminal: "Kashmere Gate ISBT",
    busLat: 28.6675,
    busLng: 77.2282,
    hasMetro: true,
    hasSuburban: true,
    hasFerry: false,
    aliases: ["new delhi", "del", "ndls", "delhi airport", "gurugram", "noida"],
  },
  {
    key: "udaipur",
    city: "Udaipur",
    state: "Rajasthan",
    lat: 24.5854,
    lng: 73.7125,
    airportCode: "UDR",
    airportName: "Maharana Pratap Airport (UDR)",
    airportLat: 24.6177,
    airportLng: 73.8961,
    railwayStation: "Udaipur City Station (UDZ)",
    railLat: 24.5701,
    railLng: 73.7003,
    busTerminal: "Udiapole RSRTC Bus Stand",
    busLat: 24.5764,
    busLng: 73.6967,
    hasMetro: false,
    hasSuburban: false,
    hasFerry: false,
    aliases: ["udr", "udz"],
  },
  {
    key: "jaipur",
    city: "Jaipur",
    state: "Rajasthan",
    lat: 26.9124,
    lng: 75.7873,
    airportCode: "JAI",
    airportName: "Jaipur International Airport (JAI)",
    airportLat: 26.8242,
    airportLng: 75.8122,
    railwayStation: "Jaipur Junction (JP)",
    railLat: 26.9196,
    railLng: 75.7878,
    busTerminal: "Sindhi Camp ISBT",
    busLat: 26.9225,
    busLng: 75.7997,
    hasMetro: true,
    hasSuburban: false,
    hasFerry: false,
    aliases: ["jai", "jp"],
  },
  {
    key: "pune",
    city: "Pune",
    state: "Maharashtra",
    lat: 18.5204,
    lng: 73.8567,
    airportCode: "PNQ",
    airportName: "Pune Airport (PNQ)",
    airportLat: 18.5821,
    airportLng: 73.9197,
    railwayStation: "Pune Junction (PUNE)",
    railLat: 18.5289,
    railLng: 73.8744,
    busTerminal: "Shivajinagar MSRTC Stand",
    busLat: 18.5314,
    busLng: 73.8446,
    hasMetro: true,
    hasSuburban: true,
    hasFerry: false,
    aliases: ["pnq"],
  },
  {
    key: "bengaluru",
    city: "Bengaluru",
    state: "Karnataka",
    lat: 12.9716,
    lng: 77.5946,
    airportCode: "BLR",
    airportName: "Kempegowda Intl Airport (BLR)",
    airportLat: 13.1986,
    airportLng: 77.7066,
    railwayStation: "KSR Bengaluru City (SBC)",
    railLat: 12.9781,
    railLng: 77.5695,
    busTerminal: "Kempegowda Majestic Bus Station",
    busLat: 12.9776,
    busLng: 77.5713,
    hasMetro: true,
    hasSuburban: true,
    hasFerry: false,
    aliases: ["bangalore", "blr", "sbc"],
  },
  {
    key: "goa",
    city: "Goa",
    state: "Goa",
    lat: 15.4909,
    lng: 73.8278,
    airportCode: "GOI",
    airportName: "Goa Dabolim / Mopa Airport (GOI/GOX)",
    airportLat: 15.3808,
    airportLng: 73.8314,
    railwayStation: "Madgaon Junction (MAO)",
    railLat: 15.2683,
    railLng: 73.9693,
    busTerminal: "Panaji Kadamba Bus Stand",
    busLat: 15.4959,
    busLng: 73.8364,
    hasMetro: false,
    hasSuburban: false,
    hasFerry: true,
    aliases: ["panaji", "madgaon", "goi", "gox"],
  },
  {
    key: "hyderabad",
    city: "Hyderabad",
    state: "Telangana",
    lat: 17.385,
    lng: 78.4867,
    airportCode: "HYD",
    airportName: "Rajiv Gandhi Intl Airport (HYD)",
    airportLat: 17.2403,
    airportLng: 78.4294,
    railwayStation: "Secunderabad Junction (SC)",
    railLat: 17.4344,
    railLng: 78.5013,
    busTerminal: "MGBS Imlibun Bus Station",
    busLat: 17.3782,
    busLng: 78.4804,
    hasMetro: true,
    hasSuburban: true,
    hasFerry: false,
    aliases: ["hyd", "secunderabad"],
  },
  {
    key: "chennai",
    city: "Chennai",
    state: "Tamil Nadu",
    lat: 13.0827,
    lng: 80.2707,
    airportCode: "MAA",
    airportName: "Chennai Intl Airport (MAA)",
    airportLat: 12.9941,
    airportLng: 80.1709,
    railwayStation: "MGR Chennai Central (MAS)",
    railLat: 13.0822,
    railLng: 80.2755,
    busTerminal: "Koyambedu / Kilambakkam Bus Terminus",
    busLat: 13.0694,
    busLng: 80.2055,
    hasMetro: true,
    hasSuburban: true,
    hasFerry: false,
    aliases: ["maa", "mas"],
  },
];

// Reference point is for area estimates, not a passenger entrance (AAI AIP, VANM).
const naviMumbaiAirport: CityHub = {
  ...INDIAN_HUBS.find(hub => hub.airportCode === "BOM")!,
  key: "navi_mumbai_airport",
  airportCode: "NMI",
  airportName: "Navi Mumbai International Airport (NMI)",
  airportLat: 18.9944,
  airportLng: 73.0703,
  aliases: [],
};

const airportPinRadiusKm = 8;
const mumbaiAirport = INDIAN_HUBS.find(hub => hub.airportCode === "BOM")!;

function mumbaiAirportNames(query: string) {
  const nmi = /\b(?:nmi|nmia|vanm)\b|\bnavi[ -]+mumbai\b.*\bairport\b/i.test(query);
  const bom = /\b(?:bom|vabb|csmia)\b|\bchhatrapati\s+shivaji\b.*\bairport\b/i.test(query);
  return { bom, nmi };
}

export function explicitMumbaiAirport(query: string): CityHub | undefined {
  const { nmi, bom } = mumbaiAirportNames(query);
  if (nmi && !bom) return naviMumbaiAirport;
  if (bom && !nmi) return mumbaiAirport;
}

export function ambiguousMumbaiAirport(query: string): boolean {
  const { nmi, bom } = mumbaiAirportNames(query);
  return (nmi && bom) || (!nmi && !bom && /\bmumbai\s+(?:international\s+)?airport\b/i.test(query));
}

function nearbyMumbaiAirport(point: { lat: number; lng: number }) {
  const distance = (hub: CityHub) => haversineKm(point.lat, point.lng, hub.airportLat!, hub.airportLng!);
  const nearest = distance(mumbaiAirport) <= distance(naviMumbaiAirport) ? mumbaiAirport : naviMumbaiAirport;
  return distance(nearest) <= airportPinRadiusKm ? nearest : undefined;
}

export function airportSelectionIssue(query: string, point?: { lat: number; lng: number }): string | undefined {
  const explicit = explicitMumbaiAirport(query);
  if (explicit) {
    if (!point && /\b(?:t\s*\d|terminal\s*\d)\b/i.test(query)) {
      return "Select the terminal entrance on the map. An airport estimate cannot confirm a terminal pickup or drop-off.";
    }
    if (point && haversineKm(point.lat, point.lng, explicit.airportLat!, explicit.airportLng!) > airportPinRadiusKm) {
      return `The map pin does not match ${explicit.airportCode}. Check the airport and select its correct entrance.`;
    }
    return;
  }
  if (ambiguousMumbaiAirport(query) && (!point || !nearbyMumbaiAirport(point))) {
    return "Choose Mumbai Airport (BOM) or Navi Mumbai International Airport (NMI), or confirm the exact airport entrance with a map pin.";
  }
}

// Choose the named airport when supplied; use a pin only for an ambiguous Mumbai airport label.
export function airportForEndpoint(query: string, fallback: CityHub, point?: { lat: number; lng: number }): CityHub {
  return explicitMumbaiAirport(query)
    ?? (point && ambiguousMumbaiAirport(query) ? nearbyMumbaiAirport(point) : undefined)
    ?? findNearestAirportHub(fallback);
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)) * 10) / 10;
}

export function resolveHub(query: string): { hub: CityHub; wantsAirport: boolean } {
  const clean = query.toLowerCase().trim();
  const explicit = explicitMumbaiAirport(clean);
  if (explicit) return { hub: explicit, wantsAirport: true };
  const wantsAirport = clean.includes("airport") || /\b(bom|del|amd|blr|hyd|maa|stv|goi|jai|udr|pnq)\b/.test(clean);

  for (const hub of INDIAN_HUBS) {
    if (
      clean.includes(hub.city.toLowerCase()) ||
      clean.includes(hub.key) ||
      hub.aliases.some((a) => clean.includes(a))
    ) {
      return { hub, wantsAirport };
    }
  }

  // Fallback synthetic hub (deterministic hash coordinates inside India so unknown towns still route cleanly)
  let hash = 0;
  for (let i = 0; i < clean.length; i++) hash = (hash * 31 + clean.charCodeAt(i)) % 10000;
  const lat = 19.5 + (hash % 800) / 100;
  const lng = 72.5 + ((hash >> 3) % 700) / 100;
  const label = query.trim() || "Origin";
  return {
    hub: {
      key: clean.replace(/[^a-z0-9]/g, "_") || "custom",
      city: label,
      state: "India",
      lat,
      lng,
      railwayStation: `${label} Railway Station`,
      railLat: lat + 0.015,
      railLng: lng + 0.015,
      busTerminal: `${label} Bus Stand`,
      busLat: lat - 0.012,
      busLng: lng + 0.01,
      hasMetro: false,
      hasSuburban: false,
      hasFerry: false,
      aliases: [],
    },
    wantsAirport,
  };
}

export function findNearestAirportHub(hub: CityHub): CityHub {
  if (hub.airportCode) return hub;
  let nearest = INDIAN_HUBS.find((h) => h.key === "ahmedabad")!;
  let minDist = Infinity;
  for (const candidate of INDIAN_HUBS) {
    if (!candidate.airportCode) continue;
    const d = haversineKm(hub.lat, hub.lng, candidate.lat, candidate.lng);
    if (d < minDist) {
      minDist = d;
      nearest = candidate;
    }
  }
  return nearest;
}

export function findNearestHubByCoords(lat: number, lng: number): CityHub {
  let best = INDIAN_HUBS[0];
  let minD = Infinity;
  for (const h of INDIAN_HUBS) {
    const d = haversineKm(lat, lng, h.lat, h.lng);
    if (d < minD) {
      minD = d;
      best = h;
    }
  }
  return best;
}
