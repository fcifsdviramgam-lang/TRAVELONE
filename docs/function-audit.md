# TravelOne function audit

Run the automated suite and type check before releasing:

```sh
npm ci
npm run db:generate
npm test
npm run typecheck
npm run build
```

## Local integration check

Use a fresh **disposable PostgreSQL database on loopback**, an unrelated fixture auth/encryption key, and no provider, SMS, email, payment, or object storage credentials. Run `npm run db:push` against **that disposable database only**. Start the production build on loopback: `npm start -- -H 127.0.0.1 -p 3108`. Set `NEXT_PUBLIC_APP_URL=http://127.0.0.1:3108` before building. Then run, with the same local `DATABASE_URL`:

```sh
AUDIT_DISPOSABLE_DB=1 node scripts/smoke-local.mjs
```

This script creates synthetic travelers and a synthetic administrator, checks authorization and database writes, and intentionally leaves fixture records behind in the disposable database. It does not test on Render or require provider credentials.

- Public and signed-in pages, account continuation, password sessions, authenticator setup/login/disable, unconfigured SMS, and user isolation.
- One-way, round-trip, multi-city and exact-pin route search, airport disambiguation, availability and AI recommendation fallback.
- Trips, tasks, members, notes, journey legs, document export, expenses, approvals, alerts, support, partner onboarding, saved profile data, and AI conversations.
- Administrator controls and disabled production checkout; no real payments, rides, orders, tickets, email, or SMS.

## Before calling an integration live

Provider adapters are checked using simulated responses. Independently verify approved live credentials, geographic coverage, and contractual booking rights in each provider's authorized test setup. Google OAuth, outbound email and SMS delivery, S3 object storage, AI provider responses, live transport inventory, real payments, and native Android behavior are not proven by the local smoke run. No full-journey live booking should be enabled based on this audit.
