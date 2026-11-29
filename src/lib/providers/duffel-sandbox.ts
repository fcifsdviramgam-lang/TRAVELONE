const BASE = "https://api.duffel.com";
const ID = /^off_[A-Za-z0-9]{1,100}$/;
const CODE = /^[A-Z]{3}$/;
type RecordValue = Record<string, unknown>;

function record(value: unknown): RecordValue | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as RecordValue) : null;
}

export function isTestToken(token?: string): token is string {
  return typeof token === "string" && /^duffel_test_[A-Za-z0-9_-]+$/.test(token);
}

export type TestFlight = {
  id: string;
  amount: string;
  currency: string;
  expiresAt: string;
  legs: { from: string; to: string; departure: string; arrival: string; carrier: string }[];
};

function normalize(value: unknown): TestFlight | null {
  const o = record(value);
  if (!o || o.live_mode !== false || record(o.owner)?.iata_code !== "ZZ" ||
      typeof o.id !== "string" || !ID.test(o.id) ||
      typeof o.total_amount !== "string" || !/^\d{1,12}(\.\d{1,3})?$/.test(o.total_amount) ||
      typeof o.total_currency !== "string" || !CODE.test(o.total_currency) ||
      typeof o.expires_at !== "string" || !(Date.parse(o.expires_at) > Date.now()) ||
      !Array.isArray(o.slices) || o.slices.length !== 1) return null;

  const segments = record(o.slices[0])?.segments;
  if (!Array.isArray(segments) || segments.length < 1 || segments.length > 4) return null;
  const legs: TestFlight["legs"] = [];
  for (const item of segments) {
    const s = record(item);
    if (!s) return null;
    const from = record(s.origin)?.iata_code;
    const to = record(s.destination)?.iata_code;
    const carrier = record(s.operating_carrier)?.name;
    if (typeof from !== "string" || !CODE.test(from) || typeof to !== "string" || !CODE.test(to) ||
        typeof s.departing_at !== "string" || !Number.isFinite(Date.parse(s.departing_at)) ||
        typeof s.arriving_at !== "string" || !Number.isFinite(Date.parse(s.arriving_at)) ||
        typeof carrier !== "string" || carrier.length < 1 || carrier.length > 160) return null;
    legs.push({ from, to, carrier, departure: s.departing_at, arrival: s.arriving_at });
  }
  return { id: o.id, amount: o.total_amount, currency: o.total_currency, expiresAt: o.expires_at, legs };
}

export function validSearch(origin: string, destination: string, date: string) {
  return CODE.test(origin) && CODE.test(destination) && origin !== destination &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date &&
    date >= new Date().toISOString().slice(0, 10);
}

export function createDuffelSandbox(token: string, fetcher: typeof fetch = fetch) {
  if (!isTestToken(token)) throw new Error("Test token required.");
  async function request(path: string, data?: RecordValue) {
    const response = await fetcher(BASE + path, {
      method: data ? "POST" : "GET",
      redirect: "error",
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${token}`,
        "Duffel-Version": "v2",
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(20_000),
      ...(data ? { body: JSON.stringify({ data }) } : {}),
    });
    if (!response.ok) throw new Error("Duffel test request failed.");
    const result = record(record(await response.json())?.data);
    if (!result || result.live_mode !== false) throw new Error("Test-mode response required.");
    return result;
  }
  return {
    async search(origin: string, destination: string, date: string) {
      if (!validSearch(origin, destination, date)) throw new Error("Invalid test flight search.");
      const result = await request("/air/offer_requests?return_offers=true&supplier_timeout=7000", {
        slices: [{ origin, destination, departure_date: date }],
        passengers: [{ type: "adult" }],
        cabin_class: "economy",
        max_connections: 1,
      });
      if (!Array.isArray(result.offers)) throw new Error("No test offer list returned.");
      return result.offers.map(normalize).filter((o): o is TestFlight =>
        o !== null && o.legs[0].from === origin && o.legs.at(-1)?.to === destination &&
        o.legs[0].departure.slice(0, 10) === date
      ).slice(0, 6);
    },
    async recheck(id: string) {
      if (!ID.test(id)) throw new Error("Invalid offer ID.");
      const offer = normalize(await request(`/air/offers/${id}`));
      if (!offer || offer.id !== id) throw new Error("Test offer unavailable or expired.");
      return offer;
    },
  };
}
