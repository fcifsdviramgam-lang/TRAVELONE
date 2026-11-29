const BASE = "https://api.duffel.com";
const ID = /^off_[A-Za-z0-9]{1,100}$/;
const ORDER = /^ord_[A-Za-z0-9]{1,100}$/;
const CANCEL = /^ore_[A-Za-z0-9]{1,100}$/;
const PASSENGER = /^pas_[A-Za-z0-9]{1,100}$/;
const AMOUNT = /^\d{1,12}(\.\d{1,3})?$/;
const CODE = /^[A-Z]{3}$/;
type RecordValue = Record<string, unknown>;

export function record(value: unknown): RecordValue | null {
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
  legs: { from: string; to: string; departure: string; arrival: string; carrier: string; number: string }[];
  refundBeforeDeparture: string | null;
};

export type RecheckedFlight = TestFlight & { passengerId: string | null };
export type CancellationQuote = { id: string; orderId: string; amount: string; currency: string; destination: string; expiresAt: string | null; confirmed: boolean };
function normalize(value: unknown): RecheckedFlight | null {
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
    const number = s.operating_carrier_flight_number;
    if (typeof number !== "string" || !/^[A-Za-z0-9]{1,12}$/.test(number)) return null;
    legs.push({ from, to, carrier, number, departure: s.departing_at, arrival: s.arriving_at });
  }
  const p = Array.isArray(o.passengers) && o.passengers.length === 1 ? record(o.passengers[0])?.id : null;
  const refund = record(record(o.conditions)?.refund_before_departure);
  const fee = refund?.penalty_amount;
  const currency = refund?.penalty_currency;
  const refundBeforeDeparture = refund?.allowed === false ? "Not refundable before departure" :
    refund?.allowed === true
      ? (typeof fee === "string" && AMOUNT.test(fee) && typeof currency === "string" && CODE.test(currency)
        ? `Refundable before departure. Listed penalty: ${currency} ${fee}` : "Refund allowed before departure; penalty not supplied")
      : null;
  return { id: o.id, amount: o.total_amount, currency: o.total_currency, expiresAt: o.expires_at, legs,
    passengerId: typeof p === "string" && PASSENGER.test(p) ? p : null, refundBeforeDeparture };
}

export function validSearch(origin: string, destination: string, date: string) {
  return CODE.test(origin) && CODE.test(destination) && origin !== destination &&
    /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().slice(0, 10) === date &&
    date >= new Date().toISOString().slice(0, 10);
}

export function createDuffelSandbox(token: string, fetcher: typeof fetch = fetch) {
  if (!isTestToken(token)) throw new Error("Test token required.");
  async function request(path: string, data?: RecordValue, postWithoutBody = false) {
    const response = await fetcher(BASE + path, {
      method: data || postWithoutBody ? "POST" : "GET",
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
      return result.offers.map(normalize).filter((o): o is RecheckedFlight =>
        o !== null && o.legs[0].from === origin && o.legs.at(-1)?.to === destination &&
        o.legs[0].departure.slice(0, 10) === date
      ).slice(0, 6).map(publicFlight);
    },
    async recheck(id: string) {
      if (!ID.test(id)) throw new Error("Invalid offer ID.");
      const offer = normalize(await request(`/air/offers/${id}`));
      if (!offer || offer.id !== id) throw new Error("Test offer unavailable or expired.");
      return offer;
    },
    async order(offer: RecheckedFlight, attemptId: string) {
      if (!offer.passengerId || !PASSENGER.test(offer.passengerId) || !ID.test(offer.id) ||
          !(Date.parse(offer.expiresAt) > Date.now())) throw new Error("Invalid test offer.");
      const result = await request("/air/orders", {
        type: "instant",
        selected_offers: [offer.id],
        metadata: { travelone_test_attempt: attemptId },
        payments: [{ type: "balance", currency: offer.currency, amount: offer.amount }],
        passengers: [{
          id: offer.passengerId, title: "mr", gender: "m", given_name: "Alex", family_name: "Example",
          born_on: "1990-01-01", email: "alex@example.com", phone_number: "+12025550123",
        }],
      });
      if (typeof result.id !== "string" || !ORDER.test(result.id)) throw new Error("No order verified.");
      return result.id;
    },
    async orderStatus(id: string, amount: string, currency: string, attemptId: string) {
      if (!ORDER.test(id)) throw new Error("Invalid order ID.");
      const result = await request(`/air/orders/${id}`);
      if (result.id !== id || result.total_amount !== amount || result.total_currency !== currency ||
          record(result.metadata)?.travelone_test_attempt !== attemptId ||
          record(result.payment_status)?.awaiting_payment !== false ||
          typeof result.booking_reference !== "string" || !/^[A-Z0-9-]{3,30}$/i.test(result.booking_reference)) {
        throw new Error("Provider order not verified.");
      }
      return { reference: result.booking_reference, cancelled: typeof result.cancelled_at === "string" &&
        Number.isFinite(Date.parse(result.cancelled_at)) };
    },
    async startCancellation(id: string) {
      if (!ORDER.test(id)) throw new Error("Invalid order ID.");
      return normalizeCancellation(await request("/air/order_cancellations", { order_id: id }), id);
    },
    async readCancellation(order: string, id: string) {
      if (!CANCEL.test(id) || !ORDER.test(order)) throw new Error("Invalid cancellation ID.");
      const result = normalizeCancellation(await request(`/air/order_cancellations/${id}`), order);
      if (result.id !== id) throw new Error("Cancellation mismatch.");
      return result;
    },
    async confirmCancellation(id: string) {
      if (!CANCEL.test(id)) throw new Error("Invalid cancellation ID.");
      await request(`/air/order_cancellations/${id}/actions/confirm`, undefined, true);
    },
  };
}


export function publicFlight({ passengerId: _passengerId, ...view }: RecheckedFlight): TestFlight {
  return view;
}

function normalizeCancellation(value: RecordValue, orderId: string): CancellationQuote {
  if (value.order_id !== orderId || typeof value.id !== "string" || !CANCEL.test(value.id) ||
      typeof value.refund_amount !== "string" || !AMOUNT.test(value.refund_amount) ||
      typeof value.refund_currency !== "string" || !CODE.test(value.refund_currency) ||
      !["balance", "original_form_of_payment", "arc_bsp_cash"].includes(String(value.refund_to)) ||
      (value.expires_at !== null && (typeof value.expires_at !== "string" || !Number.isFinite(Date.parse(value.expires_at))))) {
    throw new Error("Cancellation terms not verified.");
  }
  // The pilot verifies the listed cash refund only. Credit cases require a separate workflow.
  if (Array.isArray(value.airline_credits) && value.airline_credits.length) throw new Error("Requires a credit review.");
  return { id: value.id, orderId, amount: value.refund_amount, currency: value.refund_currency,
    destination: String(value.refund_to), expiresAt: value.expires_at,
    confirmed: typeof value.confirmed_at === "string" && Number.isFinite(Date.parse(value.confirmed_at)) };
}
