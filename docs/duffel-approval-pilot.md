# Approve, book and cancel: Duffel test flight pilot

The public planner shows when a journey still has to be booked with its
operators. It never submits those legs or charges the traveler. A date or
route estimate is not a reservation.

In **Admin → Duffel test booking and cancellation**, an authorized admin can
test one Duffel Airways flight for one fictional adult. All requests use
server-side `DUFFEL_TEST_TOKEN`; live credentials and live-mode provider
responses are refused. There is no card collection or live checkout.

1. Search for a test route and recheck the selected fare. The screen shows
   the itinerary, currency, total and any cancellation terms returned by Duffel.
2. Approve that exact itinerary and amount. TravelOne rechecks again, records
   approval before sending the order, and verifies the resulting test reference
   and payment status with Duffel. A fare or itinerary change stops the attempt.
3. For cancellation, request a test refund quote. Review and approve the quoted
   amount and destination separately. TravelOne rechecks the quote, sends the
   cancellation once, and verifies it with the provider. Unknown refund
   amounts and airline-credit flows are outside this pilot.

An ambiguous order is never marked as booked, or automatically retried. Check
the Duffel dashboard using the saved attempt ID (also sent as
`travelone_test_attempt` in the order metadata), then use **Verify test order
status** with its provider order ID. The record will only accept an order
matching its test mode, total, currency and attempt metadata. An unresolved
order stops additional attempts by that admin. If Duffel confirms no order was
created but no ID exists, reconcile manually before any administrator clears
the pending guard; do not reset it based on a timeout alone. For an ambiguous
cancellation, refresh the provider status instead of resending confirmation.

## Setup and validation

- The change adds one dedicated `SandboxFlightAttempt` table and indexes;
  there are no changes to existing tables or records. Validate the additive
  schema change before deploying. The application refuses to send an order
  if it cannot write the approval record first.
- A real provider smoke test needs an authorized [Duffel test-mode
  token](https://duffel.com/docs/api/overview/test-mode/duffel-airways). Set
  it through the server's secret settings, not chat or GitHub. Do not enter
  real traveler information or use production keys.
- Run `npm test` for contract checks with provider/database fixtures.
  Live orders, payment capture, real cancellations, and multi-provider
  bookings are not enabled. Those require approved provider access,
  verified connection and payment flows, and explicit traveler approval.

[Create a flight order](https://duffel.com/docs/api/orders/create-order) ·
[Quote a cancellation](https://duffel.com/docs/api/order-cancellations/create-order-cancellation) ·
[Confirm a cancellation](https://duffel.com/docs/api/order-cancellations/confirm-order-cancellation)
