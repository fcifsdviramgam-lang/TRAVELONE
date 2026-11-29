import test from "node:test";
import assert from "node:assert/strict";
import { runPilot } from "./duffel-test-pilot.mjs";

const date = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
const offer = {
  id: "off_test1", live_mode: false, owner: { iata_code: "ZZ" },
  total_currency: "INR", total_amount: "8000.50",
  passengers: [{ id: "pas_test1" }],
  expires_at: new Date(Date.now() + 60_000).toISOString(),
  slices: [{ segments: [{
    origin: { iata_code: "AMD" }, destination: { iata_code: "DEL" },
    departing_at: date + "T08:00:00", arriving_at: date + "T09:30:00",
    operating_carrier: { name: "Duffel Airways" }, operating_carrier_flight_number: "123",
  }] }],
};
const wrapped = data => Response.json({ data });
function scenario({ answers = ["1", "BOOK TEST INR 8000.50"], reprice = offer,
                    data = { live_mode: false, offers: [offer] }, timeout = false,
                    lookup = { id: "ord_test1", live_mode: false, booking_reference: "DEMO42", payment_status: { awaiting_payment: false } } } = {}) {
  const calls = [];
  let refreshes = 0;
  const opts = {
    token: "duffel_test_sample", origin: "AMD", destination: "DEL", date,
    ask: async () => answers.shift(), report: () => {},
    fetcher: async (url, init) => {
      const path = new URL(url).pathname;
      assert.equal(new URL(url).origin, "https://api.duffel.com");
      assert.equal(init.redirect, "error");
      assert.equal(init.headers["Duffel-Version"], "v2");
      calls.push({ path, method: init.method, payload: init.body ? JSON.parse(init.body).data : undefined });
      if (path === "/air/offer_requests") return wrapped(data);
      if (path === "/air/offers/off_test1") return wrapped(++refreshes === 1 ? offer : reprice);
      if (path === "/air/orders") {
        if (timeout) throw Error("Simulated timeout");
        return wrapped({ id: "ord_test1", live_mode: false });
      }
      if (path === "/air/orders/ord_test1") return wrapped(lookup);
      throw Error("Unexpected path");
    },
  };
  return { calls, opts };
}

test("searches, rechecks, confirms exact amount, books once, and verifies reference by lookup", async () => {
  const { calls, opts } = scenario();
  assert.deepEqual(await runPilot(opts), { status: "verified_test_order", orderId: "ord_test1", bookingReference: "DEMO42" });
  assert.deepEqual(calls.map(c => [c.method, c.path]), [
    ["POST", "/air/offer_requests"], ["GET", "/air/offers/off_test1"],
    ["GET", "/air/offers/off_test1"], ["POST", "/air/orders"], ["GET", "/air/orders/ord_test1"],
  ]);
  assert.deepEqual(calls[3].payload.payments, [{ type: "balance", amount: "8000.50", currency: "INR" }]);
  assert.equal(calls[3].payload.passengers[0].id, "pas_test1");
});

test("rejects a live token without calling the provider", async () => {
  const { calls, opts } = scenario();
  await assert.rejects(runPilot({ ...opts, token: "duffel_live_sample" }), /Live tokens are rejected/);
  assert.equal(calls.length, 0);
});

test("rejects a mismatched environment", async () => {
  const { calls, opts } = scenario({ data: { live_mode: true, offers: [offer] } });
  await assert.rejects(runPilot(opts), /not confirmed as test mode/);
  assert.equal(calls.length, 1);
});

test("requires explicit approval containing the displayed currency and amount", async () => {
  const { calls, opts } = scenario({ answers: ["1", "yes"] });
  assert.deepEqual(await runPilot(opts), { status: "not_booked" });
  assert.equal(calls.length, 2);
});

test("does not order if the price changed after approval", async () => {
  const { calls, opts } = scenario({ reprice: { ...offer, total_amount: "8001.50" } });
  await assert.rejects(runPilot(opts), /No order sent/);
  assert.equal(calls.length, 3);
});

test("does not retry an ambiguous order POST", async () => {
  const { calls, opts } = scenario({ timeout: true });
  await assert.rejects(runPilot(opts), /Check Duffel's test Orders dashboard/);
  assert.equal(calls.filter(c => c.path === "/air/orders").length, 1);
});

test("does not claim a confirmation without a provider reference", async () => {
  const { opts } = scenario({ lookup: { id: "ord_test1", live_mode: false } });
  await assert.rejects(runPilot(opts), /no verified booking reference/);
});

test("does not verify a reference while the provider awaits payment", async () => {
  const { opts } = scenario({ lookup: { id: "ord_test1", live_mode: false, booking_reference: "DEMO42", payment_status: { awaiting_payment: true } } });
  await assert.rejects(runPilot(opts), /unverified payment status/);
});
