import assert from "node:assert/strict";
import test from "node:test";
import { createDuffelSandbox, validSearch } from "../src/lib/providers/duffel-sandbox.ts";

const date = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
const offer = {
  id: "off_test1", live_mode: false, owner: { iata_code: "ZZ" },
  total_currency: "INR", total_amount: "8000.50", passengers: [{ name: "Do not return this" }],
  expires_at: new Date(Date.now() + 60_000).toISOString(),
  slices: [{ segments: [{
    origin: { iata_code: "AMD" }, destination: { iata_code: "DEL" },
    departing_at: date + "T08:00:00", arriving_at: date + "T09:30:00",
    operating_carrier: { name: "Duffel Airways" },
  }] }],
};
const reply = data => Response.json({ data });
const client = fn => createDuffelSandbox("duffel_test_sample", fn);

test("search returns only bounded test offers for the chosen itinerary and no passenger data", async () => {
  const api = client(async (url, init) => {
    assert.equal(new URL(url).pathname, "/air/offer_requests");
    assert.equal(init.cache, "no-store");
    assert.equal(init.redirect, "error");
    assert.deepEqual(JSON.parse(init.body).data.slices, [{ origin: "AMD", destination: "DEL", departure_date: date }]);
    return reply({ live_mode: false, offers: [
      { ...offer, live_mode: true }, { ...offer, owner: { iata_code: "XX" } },
      { ...offer, expires_at: "2000-01-01T00:00:00Z" }, offer,
    ] });
  });
  const offers = await api.search("AMD", "DEL", date);
  assert.equal(offers.length, 1);
  assert.equal(offers[0].amount, "8000.50");
  assert.equal(offers[0].passengers, undefined);
  assert.equal((await client(async () => reply({ live_mode: false, offers: [offer] })).search("BOM", "DEL", date)).length, 0);
});

test("refreshes a fare using GET and returns the exact provider total", async () => {
  const api = client(async (url, init) => {
    assert.equal(url, "https://api.duffel.com/air/offers/off_test1");
    assert.equal(init.method, "GET");
    return reply({ ...offer, total_amount: "8275.25" });
  });
  assert.equal((await api.recheck(offer.id)).amount, "8275.25");
});

test("rejects mismatched IDs, live mode, live tokens and invalid dates", async () => {
  assert.throws(() => createDuffelSandbox("duffel_live_sample"), /Test token/);
  assert.equal(validSearch("AMD", "AMD", date), false);
  assert.equal(validSearch("AMD", "DEL", "2030-02-30"), false);
  await assert.rejects(client(async () => reply({ ...offer, id: "off_other" })).recheck(offer.id), /unavailable/);
  await assert.rejects(client(async () => reply({ ...offer, live_mode: true })).recheck(offer.id), /Test-mode/);
  await assert.rejects(client(async () => { throw Error("unexpected network call"); }).recheck("../orders"), /Invalid offer ID/);
});
