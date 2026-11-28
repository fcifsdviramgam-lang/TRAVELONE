# TravelOne v13 — Production Deployment & Live Provider Activation Guide

## 1. Deploying on Render (Blueprint)
1. Push `travel-one-v13` to a private GitHub repository.
2. Open **Render Dashboard → New + → Blueprint** and select the repo (`render.yaml` is preconfigured for Singapore region + `/api/health`).
3. Set required Environment Variables:
   - `DATABASE_URL` (auto-linked from Render PostgreSQL or external Supabase/Neon Postgres)
   - `AUTH_SECRET` (minimum 32 random chars — required in production)
   - `ENCRYPTION_KEY` (minimum 32 random chars — required for AES-256-GCM 2FA & passenger ID encryption)
   - `CRON_SECRET` (for daily GitHub Actions reminders)
   - `NEXT_PUBLIC_APP_URL` (your live `https://...onrender.com` URL)
   - `GEMINI_API_KEY` or `OPENAI_API_KEY`
   - Optional: `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` (Cloudflare R2 / Supabase S3 for persistent Ticket Vault storage)

## 2. Activating Live Commercial Booking Providers
Non-partner segments currently execute through the clearly labeled `SandboxTransportAdapter` (`src/lib/providers/adapter.ts`). To activate real commercial bookings:
- **Payments (Razorpay / Cashfree / Stripe):** Set `PAYMENT_PROVIDER`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`, and point your gateway webhook to `https://<your-domain>/api/payments/webhook`.
- **Flights (Amadeus / TBO / Akbar GDS):** Implement the `TransportProviderAdapter` interface using your authorized GDS credentials.
- **Indian Railways:** Obtain an authorized IRCTC B2B Principal Service Provider (PSP) agreement before enabling live rail ticketing.
- **Last-Mile Mobility & Transit (India):** Onboard as an **ONDC Mobility Buyer App** or register commercial partner credentials with Uber 3P Demand API / Ola Affiliate API.
- **Verified Local Operators (Live Today):** Bus, cab, shuttle, and ferry operators can register directly at `/partner`, get approved in `/admin`, and accept live database-backed bookings immediately.
