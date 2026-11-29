# TravelOne flight provider pilot (test only)

This command-line acceptance harness is separate from the deployed planner. It
does not change the public site, use a TravelOne database or take a real payment.
It requests Duffel Airways test inventory for one adult and a one-way route,
re-fetches the selected fare, requires explicit approval of the displayed total,
rechecks after approval, submits one test-balance order, and looks up the provider
reference. It refuses live tokens or live-mode responses and uses fictional passenger
details. A successful test reference is not an airline ticket or proof of live coverage.

## Run the checks

- Node.js 20 or later.
- Offline contract tests: `node --test scripts/duffel-test-pilot.test.mjs`.
- For a provider smoke test, use an authorized token from the [Duffel test
  dashboard](https://app.duffel.com/). Set `DUFFEL_TEST_TOKEN` in your local
  session using your secret manager. Do not paste it in chat, pass it on the
  command line, commit it or save it in a public environment variable.
- Run `node scripts/duffel-test-pilot.mjs AMD DEL YYYY-MM-DD` in an interactive
  terminal, replacing the date with a valid future departure. If no test fares
  are returned, try the provider's documented example route, LHR–JFK.
- Review the refreshed itinerary and total before approving. Compare the result
  to the order in the provider's test dashboard. If the order response is
  ambiguous, check the dashboard before any new attempt.
- [Test mode](https://duffel.com/docs/api/overview/test-mode/duffel-airways) ·
  [Search and recheck](https://duffel.com/docs/guides/getting-started-with-flights) ·
  [Order API](https://duffel.com/docs/api/v2/orders/create-order)

## Before enabling any real booking in TravelOne

Verify account approval, domestic routes and airlines, settlement currency and
supplier terms. Use the existing planner and checkout UI. Label only verified
supplier results as live. Bind the authenticated traveler's approval to the
rechecked itinerary, passenger count, exact total and currency, and require
new approval if the quote changes. Keep a durable order attempt record,
handle unknown outcomes by reconciling before retrying, and verify the
provider-issued reference before calling any segment confirmed. Keep
unsupported modes limited to clearly labeled estimates or provider links.
Do not pass production credentials to this harness.

## Admin flight search preview

Go to Admin → Test Duffel flight search on this branch. The preview accepts only
a server-side `DUFFEL_TEST_TOKEN` and is limited to authorized administrators.
Search/recheck sends an airport pair, date and one generic adult, not traveler
personal data. The preview has no order or payment route. If the token is absent,
it shows setup instructions rather than sample offers.
Run its adapter checks with Node.js 22+:
`node --experimental-strip-types --test scripts/duffel-sandbox.test.mjs`.
