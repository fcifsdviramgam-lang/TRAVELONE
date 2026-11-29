# Ride provider APIs: sandbox and go-live checklist

TravelOne's public trip planner keeps its existing official Uber, Ola, and Rapido
links. Admin → **Ride provider API checks** tests only fares and scheduling
eligibility using fixed sample routes. It never creates, changes, or charges for a ride.
It sends no traveler data and does not affect public search results.

## Configure the admin sandbox

Set credentials as private environment variables in the existing Render web
service (or an ignored local .env file). Never paste secrets into GitHub,
public environment variables, logs, or support messages. No database migration,
paid resource, or payment gateway setting is required.

| Provider | Server-side variables | What they enable |
| --- | --- | --- |
| Uber Guest Rides | `UBER_GUEST_SANDBOX_CLIENT_ID`, `UBER_GUEST_SANDBOX_CLIENT_SECRET`, `UBER_GUEST_SANDBOX_ORG_UUID`, `UBER_GUEST_SANDBOX_RUN_ID` | Immediate and scheduled fare estimates for the sample San Francisco route. Use an approved application with `guests.trips` scope. Create the matching sandbox run via Uber's developer tools; the run expires after eight hours. |
| Ola | `OLA_SANDBOX_APP_TOKEN` | Point-to-point fare ranges for a sample Bengaluru route and category-level Ride Later eligibility. No Ola user token is needed for these non-upfront estimates. The pilot does not verify availability at a specific future time. |
| Rapido | None | Keep the official handoff until Rapido provides an authorized API, documentation, and test access. |

Uber: [authentication](https://developer.uber.com/docs/guest-rides/guides/authentication),
[sandbox run and test coordinates](https://developer.uber.com/docs/guest-rides/references/api/v1/guest-sandbox-run-post),
[fare estimates](https://developer.uber.com/docs/guest-rides/references/api/v1/guest-trips-estimates-post).
Ola: [partner access](https://developers.olacabs.com/docs/overview),
[sandbox](https://developers.olacabs.com/docs/sandbox),
[fare estimates](https://developers.olacabs.com/docs/ride-estimate),
[Ride Later](https://developers.olacabs.com/docs/ride-later).

If a provider returns no eligible products or fares, the page does not substitute
demo fares. A configured credential is not proof of provider access. Uber sandbox
does not fully simulate Reserve; the sandbox is not evidence of live service coverage in India.

## Before public booking

1. Obtain approval for TravelOne's proposed passenger booking and billing model.
   Uber Guest Rides uses an Uber for Business organization; do not assume its
   partner billing is the same as a passenger paying in the Uber app. Ola requires
   its partner onboarding, certification, and a rider-authorized Ola account for booking.
2. Implement user-selected exact pickup and drop-off coordinates, explain which
   provider receives them, and verify service areas and scheduling in the approved environment.
3. Recheck the exact fare, time, and cancellation terms before explicit traveler
   confirmation. Use duplicate-booking protection and reconcile uncertain requests
   using provider status before retrying. Implement booking status, cancellation,
   receipts, and provider webhook verification before any public rollout.
4. Add production secrets separately only after authorized end-to-end testing.
   Until then the customer completes booking and payment with the provider.
