# TravelOne v18 — Production Deployment & Provider Readiness

## 1. Deploying on Render (Blueprint)
1. Push this project to a private GitHub repository.
2. Open **Render Dashboard → New + → Blueprint** and select the repo (`render.yaml` is preconfigured for Singapore region + `/api/health`).
3. Set required Environment Variables:
   - `DATABASE_URL` (auto-linked from Render PostgreSQL or external Supabase/Neon Postgres)
   - `AUTH_SECRET` (minimum 32 random chars — required in production)
   - `ENCRYPTION_KEY` (minimum 32 random chars — required for AES-256-GCM 2FA & passenger ID encryption)
   - `CRON_SECRET` (for daily GitHub Actions reminders)
   - `NEXT_PUBLIC_APP_URL` (your live `https://...onrender.com` URL)
   - `GEMINI_API_KEY` or `OPENAI_API_KEY`
   - MSG91 mobile OTP: `MSG91_AUTH_KEY` and `MSG91_OTP_TEMPLATE_ID` (requires an approved OTP template; Indian SMS delivery also requires applicable DLT entity, sender/header, and template approvals)
   - `PAYMENT_PROVIDER=sandbox` (production checkout deliberately returns an unavailable response while only the sandbox adapter is present)
   - S3-compatible storage: `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (required for document upload/download in production; local Render disk is ephemeral)
   - `SEED_ADMIN_EMAIL` and `SEED_ADMIN_PASSWORD` (at least 16 characters) only for the controlled one-time administrator seed

### Database setup and schema changes
The repository currently lacks a complete initial Prisma migration baseline. Render's free web service plan does not support a pre-deploy command, so the Blueprint intentionally does not run schema mutation during deploy. For a fresh database, review the schema and apply `npx prisma db push` manually before enabling traffic. For an existing database, take a backup, review the proposed Prisma diff in staging, and apply the reviewed change manually. Run `npm run db:seed` once from a controlled environment to create the first administrator. Application registration never grants administrator privileges.

## 2. Activating Live Commercial Booking Providers
Non-partner segments currently execute through the `SandboxTransportAdapter` (`src/lib/providers/adapter.ts`). Production payment creation and booking execution are guarded and return an unavailable response; do not collect payment or represent a sandbox result as a confirmed reservation. To activate real commercial bookings, implement and verify live adapters first:
- **Payments (Razorpay / Cashfree / Stripe):** Implement the provider-specific production flow, signature verification, webhook idempotency, and reconciliation before setting `PAYMENT_PROVIDER` to a live provider. Point its webhook to `https://<your-domain>/api/payments/webhook`.
- **Flights (Amadeus / TBO / Akbar GDS):** Implement the `TransportProviderAdapter` interface using your authorized GDS credentials.
- **Indian Railways:** Obtain an authorized IRCTC B2B Principal Service Provider (PSP) agreement before enabling live rail ticketing.
- **Last-Mile Mobility & Transit (India):** Onboard as an **ONDC Mobility Buyer App** or register commercial partner credentials with Uber 3P Demand API / Ola Affiliate API.
- **Verified Local Operators:** Partner onboarding and approval are available, but production booking execution remains guarded until the live transport and payment paths are implemented.
