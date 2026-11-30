const BASE = "https://api.duffel.com";
const OFFER_ID = /^off_[A-Za-z0-9]{1,100}$/;
const AMOUNT = /^\d{1,12}(\.\d{1,3})?$/;
const CURRENCY = /^[A-Z]{3}$/;
const CODE = /^[A-Z]{3}$/;
type Obj = Record<string, unknown>;

const obj = (value: unknown): Obj | null =>
  value !== null && typeof value === "object" && !Array.isArray(value) ? value as Obj : null;
const text = (value: unknown, max = 160) => typeof value === "string" ? value.trim().slice(0, max) : "";

export type DuffelLiveOffer = {
  id: string;
  amount: string;
  currency: string;
  expiresAt: string;
  legs: Array<{
    from: string;
    fromName: string;
    to: string;
    toName: string;
    departure: string;
    arrival: string;
    carrier: string;
    number: string;
  }>;
};

export function isDuffelLiveToken(token?: string): token is string {
  return typeof token === "string" && /^duffel_live_[A-Za-z0-9_-]+$/.test(token);
}

export function validDuffelFlightSearch(origin: string, destination: string, date: string, adults: number) {
  const today = new Date().toISOString().slice(0, 10);
  return CODE.test(origin) && CODE.test(destination) && origin !== destination &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date && date >= today &&
    Number.isInteger(adults) && adults >= 1 && adults <= 9;
}

function normalizeOffer(value: unknown): DuffelLiveOffer | null {
  const offer = obj(value);
  if (!offer || offer.live_mode !== true || typeof offer.id !== "string" || !OFFER_ID.test(offer.id) ||
      typeof offer.total_amount !== "string" || !AMOUNT.test(offer.total_amount) ||
      typeof offer.total_currency !== "string" || !CURRENCY.test(offer.total_currency) ||
      typeof offer.expires_at !== "string" || !(Date.parse(offer.expires_at) > Date.now()) ||
      !Array.isArray(offer.slices) || offer.slices.length !== 1) return null;

  const segments = obj(offer.slices[0])?.segments;
  if (!Array.isArray(segments) || segments.length < 1 || segments.length > 5) return null;
  const legs: DuffelLiveOffer["legs"] = [];
  for (const value of segments) {
    const segment = obj(value);
    const from = text(obj(segment?.origin)?.iata_code, 3).toUpperCase();
    const to = text(obj(segment?.destination)?.iata_code, 3).toUpperCase();
    const carrier = text(obj(segment?.operating_carrier)?.name);
    const number = text(segment?.operating_carrier_flight_number, 12);
    const departure = text(segment?.departing_at, 64);
    const arrival = text(segment?.arriving_at, 64);
    if (!segment || !CODE.test(from) || !CODE.test(to) || !carrier ||
        !/^[A-Za-z0-9]{1,12}$/.test(number) || !Number.isFinite(Date.parse(departure)) ||
        !Number.isFinite(Date.parse(arrival)) || Date.parse(arrival) <= Date.parse(departure)) return null;
    legs.push({
      from,
      fromName: text(obj(segment.origin)?.name) || from,
      to,
      toName: text(obj(segment.destination)?.name) || to,
      departure,
      arrival,
      carrier,
      number,
    });
  }
  return { id: offer.id, amount: offer.total_amount, currency: offer.total_currency, expiresAt: offer.expires_at, legs };
}

export function createDuffelLiveClient(token: string, fetcher: typeof fetch = fetch) {
  if (!isDuffelLiveToken(token)) throw new Error("Duffel live token required.");
  async function request(path: string, data?: Obj) {
    const response = await fetcher(`${BASE}${path}`, {
      method: data ? "POST" : "GET",
      redirect: "error",
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${token}`,
        "Duffel-Version": "v2",
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(15_000),
      ...(data ? { body: JSON.stringify({ data }) } : {}),
    });
    if (!response.ok) throw new Error(`Duffel live request failed (${response.status}).`);
    const result = obj(obj(await response.json())?.data);
    if (!result || result.live_mode !== true) throw new Error("Duffel live-mode response required.");
    return result;
  }

  return {
    async search(origin: string, destination: string, date: string, adults: number, maxConnections = 1) {
      if (!validDuffelFlightSearch(origin, destination, date, adults)) throw new Error("Invalid flight search.");
      if (!Number.isInteger(maxConnections) || maxConnections < 0 || maxConnections > 5) throw new Error("Invalid connection limit.");
      const result = await request("/air/offer_requests?return_offers=true&supplier_timeout=7000", {
        slices: [{ origin, destination, departure_date: date }],
        passengers: Array.from({ length: adults }, () => ({ type: "adult" })),
        cabin_class: "economy",
        max_connections: maxConnections,
      });
      if (!Array.isArray(result.offers)) throw new Error("Duffel did not return an offer list.");
      return result.offers.map(normalizeOffer).filter((offer): offer is DuffelLiveOffer =>
        offer !== null && offer.legs[0].from === origin && offer.legs.at(-1)?.to === destination &&
        offer.legs[0].departure.slice(0, 10) === date
      ).slice(0, 8);
    },
    async recheck(offerId: string) {
      if (!OFFER_ID.test(offerId)) throw new Error("Invalid Duffel offer ID.");
      const offer = normalizeOffer(await request(`/air/offers/${offerId}`));
      if (!offer || offer.id !== offerId) throw new Error("Duffel offer unavailable or expired.");
      return offer;
    },
  };
}
