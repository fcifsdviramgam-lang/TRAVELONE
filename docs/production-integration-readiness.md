# TravelOne production integration readiness

This document separates provider capability from credentials. A configured key
does not prove that an API is reachable, approved for production, or wired into
the public traveller journey.

## Current implementation

| Capability | Current code | What is needed to go live |
| --- | --- | --- |
| TravelOne partner-fleet search and booking | Implemented against the existing PostgreSQL partner inventory. | Maintain verified partner inventory and test operational fulfilment, cancellation, and refunds. |
| Duffel flight offers | A read-only live Duffel search and price recheck now appears beside planner results when a live token is configured. It is airport-to-airport only, in Duffel account currency, separate from door-to-door route ranking, and never books. | Set `DUFFEL_API_KEY` to an approved live token and verify India route coverage. The UI fails closed for budgets (currency/ground legs unknown), accessibility, children (age unknown), round trips, or unsupported passenger counts. |
| Mobile OTP delivery | MSG91 generates, sends, and verifies the OTP server-to-server. TravelOne stores only a random, expiring challenge marker and atomically consumes it after provider verification. Without complete credentials the production flow fails closed; local development retains its non-production preview code. | Set `MSG91_AUTH_KEY` and `MSG91_OTP_TEMPLATE_ID` in Render. Confirm the template sends a six-digit code with a ten-minute expiry; complete MSG91 account, sender/header, and applicable Indian DLT approvals before testing with real travelers. |
| Amadeus flight search | The Amadeus offer-query helper exists, but it is not called by the public journey search flow. | Wire it into a future search pilot, add offer repricing/status handling, and validate account access. Amadeus says production Self-Service ticketing requires a consolidator arrangement. |
| Duffel flight order | Admin-only test-mode approval, order, status, and cancellation pilot exists. The public live search does not submit orders. | Finish passenger data/consent, price-bound approval, funded payment method, production order reconciliation, cancellation/refund ownership, and failure recovery before enabling orders. Duffel live tokens access live-mode resources; test tokens do not provide realistic schedules/prices. |
| Rail search and booking | No live rail API adapter is wired. The current planner uses estimates and official handoff links. | Authorized data access plus a tested schedule/availability adapter; booking requires a separately authorized commercial path. |
| Bus search and booking | No redBus, AbhiBus, or GSRTC API adapter is wired. | Partner agreement/API documentation and an adapter covering repricing, booking state, cancellation, and refunds. |
| Uber and Ola | Admin sandbox checks use fixed sample routes; public pages provide handoffs, not live rider quotes or ride creation. Rapido remains a handoff. | Approved production access, city capability validation, consented exact pickup/drop-off sharing, passenger billing terms, and provider reconciliation. Ola developer access is invite-only and certification-gated. |
| Document storage | S3-compatible signed PUT/GET/DELETE is implemented. Production uploads fail closed without all required S3 settings. | Create a private bucket with a least-privilege access key, then set `S3_ENDPOINT`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY` in Render. Validate with a real upload, download, and delete before telling users cloud storage is ready. |

## Safe configuration and rollout

1. Keep all access keys in Render's private environment settings. Do not commit
   them, send them in chat, or place them in `NEXT_PUBLIC_*` variables.
2. Keep the S3 bucket private. The web service signs object requests server-side;
   browser CORS access is not required for uploads or downloads through TravelOne.
3. Start with an authorized test provider and fictional travelers. Confirm the
   provider's city/route coverage and sandbox/live mode in its own dashboard.
4. Do not enable live booking for a provider based only on a non-empty key. The
   TravelOne adapter must implement the full relevant capability and return a
   verified provider status before that capability is advertised.
5. Do not turn on traveler payments until the merchant, refund, chargeback, and
   partial-booking recovery responsibilities are explicitly agreed and tested.

Official references: [Amadeus booking FAQ](https://admin.developers.amadeus.com/self-service/apis-docs/guides/developer-guides/faq/),
[Duffel test mode](https://duffel.com/docs/api/overview/test-mode/test-card-numbers),
[Duffel create order](https://duffel.com/docs/api/v2/orders/create-order),
[Uber Guest Trips](https://developer.uber.com/docs/guest-rides/references/api/v1/guest-trips-post),
[Ola Developer Platform access](https://developers.olacabs.com/docs/overview).
