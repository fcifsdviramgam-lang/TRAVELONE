import { createInterface } from "node:readline/promises";
import { pathToFileURL } from "node:url";

const BASE = "https://api.duffel.com";
const offerId = /^off_[A-Za-z0-9]+$/;
const orderId = /^ord_[A-Za-z0-9]+$/;
const testToken = /^duffel_test_[A-Za-z0-9_-]+$/;

function fail(message) {
  throw new Error(message);
}

function itinerary(offer) {
  if (offer?.live_mode !== false || offer?.owner?.iata_code !== "ZZ" ||
      !offerId.test(offer?.id ?? "") || !/^[A-Z]{3}$/.test(offer?.total_currency ?? "") ||
      !/^\d+(\.\d{1,3})?$/.test(offer?.total_amount ?? "") ||
      !(Date.parse(offer?.expires_at) > Date.now()) ||
      !Array.isArray(offer?.slices) || offer.slices.length !== 1 ||
      !Array.isArray(offer.slices[0]?.segments) || !offer.slices[0].segments.length ||
      !Array.isArray(offer.passengers) || offer.passengers.length !== 1 ||
      !/^pas_[A-Za-z0-9]+$/.test(offer.passengers[0]?.id ?? "")) {
    fail("Offer is expired or is not a valid Duffel Airways test offer.");
  }
  const legs = offer.slices[0].segments.map(s => [
    s.origin?.iata_code, s.destination?.iata_code, s.departing_at, s.arriving_at,
    s.operating_carrier?.name, s.operating_carrier_flight_number,
  ]);
  if (legs.some(l => l.slice(0, 5).some(v => typeof v !== "string" || !v))) {
    fail("Provider response is missing itinerary details.");
  }
  return {
    identity: JSON.stringify([offer.id, offer.passengers[0].id, offer.total_currency, offer.total_amount, legs]),
    total: `${offer.total_currency} ${offer.total_amount}`,
    legs,
    id: offer.id,
    expiresAt: offer.expires_at,
  };
}

export async function runPilot({
  token, origin, destination, date, ask, report = console.log, fetcher = fetch,
}) {
  if (!testToken.test(token ?? "")) fail("Set DUFFEL_TEST_TOKEN to a Duffel test-mode token. Live tokens are rejected.");
  if (!/^[A-Z]{3}$/.test(origin ?? "") || !/^[A-Z]{3}$/.test(destination ?? "") || origin === destination ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date ?? "") ||
      !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date ||
      date < new Date().toISOString().slice(0, 10)) {
    fail("Supply two different IATA airport codes and a valid future date (YYYY-MM-DD).");
  }

  async function api(path, payload) {
    const response = await fetcher(BASE + path, {
      method: payload === undefined ? "GET" : "POST",
      redirect: "error",
      headers: {
        Authorization: `Bearer ${token}`,
        "Duffel-Version": "v2",
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(32_000),
      ...(payload === undefined ? {} : { body: JSON.stringify({ data: payload }) }),
    });
    if (!response.ok) fail(`Duffel returned HTTP ${response.status}.`);
    const result = await response.json();
    if (!result?.data) fail("Duffel returned no data.");
    return result.data;
  }

  const search = await api("/air/offer_requests?return_offers=true&supplier_timeout=10000", {
    slices: [{ origin, destination, departure_date: date }],
    passengers: [{ type: "adult" }],
    cabin_class: "economy",
  });
  if (search.live_mode !== false) fail("Search was not confirmed as test mode.");
  const options = (Array.isArray(search.offers) ? search.offers : []).flatMap(offer => {
    try { return [itinerary(offer)]; } catch { return []; }
  }).slice(0, 5);
  if (!options.length) fail("Duffel returned no usable Duffel Airways test fares.");
  for (const [index, option] of options.entries()) report({ testOption: index + 1, ...option, identity: undefined });
  const selection = String(await ask("Choose a test fare number, or press Enter to stop: ")).trim();
  if (!selection) return { status: "not_booked" };
  if (!/^[1-5]$/.test(selection) || !options[Number(selection) - 1]) fail("Invalid option number.");

  const id = options[Number(selection) - 1].id;
  const loadOffer = async () => {
    const offer = await api(`/air/offers/${id}`);
    const details = itinerary(offer);
    if (details.id !== id) fail("Duffel returned a different offer.");
    return { offer, details };
  };
  const current = await loadOffer();
  report({ refreshedTestOffer: { ...current.details, identity: undefined }, samplePassenger: "Alex Example" });
  const phrase = `BOOK TEST ${current.details.total}`;
  if (String(await ask(`Type "${phrase}" to approve this test order, or press Enter to stop: `)).trim() !== phrase) {
    return { status: "not_booked" };
  }

  const latest = await loadOffer();
  if (latest.details.identity !== current.details.identity) fail("Fare or itinerary changed. No order sent. Rerun and approve the update.");
  let created;
  // Never retry an order POST automatically: the provider might have created it before timing out.
  try {
    created = await api("/air/orders", {
      type: "instant",
      selected_offers: [id],
      payments: [{ type: "balance", currency: latest.offer.total_currency, amount: latest.offer.total_amount }],
      passengers: [{
        id: latest.offer.passengers[0].id,
        title: "mr", gender: "m", given_name: "Alex", family_name: "Example",
        born_on: "1990-01-01", email: "alex@example.com", phone_number: "+12025550123",
      }],
    });
  } catch {
    fail("Order outcome not verified. Check Duffel's test Orders dashboard before rerunning.");
  }
  if (created.live_mode !== false || !orderId.test(created.id ?? "")) {
    fail("Unexpected order response. Check Duffel's test Orders dashboard; do not resubmit.");
  }
  let order;
  try { order = await api(`/air/orders/${created.id}`); }
  catch { fail(`Test order lookup failed for ${created.id}. Check the Duffel test dashboard; do not resubmit.`); }
  if (order.live_mode !== false || order.id !== created.id ||
      typeof order.booking_reference !== "string" || !order.booking_reference.trim()) {
    fail(`Test order ${created.id} has no verified booking reference yet. Check the Duffel test dashboard.`);
  }
  if (order.payment_status?.awaiting_payment !== false) {
    fail(`Test order ${order.id} still has unverified payment status. Check the Duffel test dashboard.`);
  }
  return { status: "verified_test_order", orderId: order.id, bookingReference: order.booking_reference };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [origin, destination, date] = process.argv.slice(2);
  const ui = createInterface({ input: process.stdin, output: process.stdout });
  try {
    if (!process.stdin.isTTY) fail("Use an interactive terminal. Scripted approval is disabled.");
    const result = await runPilot({
      token: process.env.DUFFEL_TEST_TOKEN, origin, destination, date,
      ask: prompt => ui.question(prompt),
    });
    console.log(result);
  } catch (err) {
    console.error(err instanceof Error ? err.message : "Pilot stopped.");
    process.exitCode = 1;
  } finally {
    ui.close();
  }
}
