# TravelOne v18 — Door-to-Door Journey Planning & Booking Platform

**Brand:** TravelOne  
**Tagline:** *One Platform. Every Transport. Door to Door.*

## Highlights of Version 18
1. **ColorOS 17 Colors & Physics-Based Fluid Animations (`src/app/globals.css`, `tailwind.config.ts`, `CosPaletteSwitcher.tsx`):**
   - **4 Live ColorOS 17 Accent Palettes:** Switch live in the top bar between **Luminous Azure** (`#0066FF`), **Aquamorphic Emerald** (`#059669`), **Sunrise Coral** (`#EF4444`), and **Nebula Violet** (`#6D28D9`)—persisted with zero FOUC via pre-hydration script.
   - **Luminous Motion Engine:** Drifting GPU-composited `.cos-aurora-bg` ambient mesh, spring page/card entrance animations (`.cos-page-enter`, `.cos-stagger`, `.cos-pop-enter`), elastic press physics (`cubic-bezier(0.22, 1, 0.36, 1)`), animated `.cos-progress-shimmer` booking rail, and full `@media (prefers-reduced-motion: reduce)` compliance.
2. **Dedicated Ticket Wallet (`/wallet`):** ColorOS 17 card-stack wallet unifying all confirmed bookings, QR boarding passes, PNRs, one-tap **Save Offline** (`/offline` with `/_next/static/*` Service Worker caching), `.ics` calendar export, GST receipts, navigation links, and official-ticket disclaimers.
3. **Dedicated Cancellation & Refund Dashboard (`/refunds`, `/api/bookings/refunds`):** View active bookings, cancellations, disclosed non-refundable provider fees, and full/partial refund status with one-click cancellation and atomic refund settlement.
4. **Structured OpenAI Function Calling & DPDP Consents (`src/lib/ai/function-caller.ts`, `src/lib/notifications/dispatch.ts`, `/api/profile/consent`):** Safe read-only OpenAI tool-calling loop excluding payment/booking mutations, plus explicit Email/SMS/WhatsApp notification consents and passenger data-retention settings on `/profile`.
5. **Two-Step Live Gateway Checkout Sheet on `/autonomous`:** Handles live Razorpay/Stripe `requiresClientCheckout` orders directly inside Stage 3 via `/api/payments/verify` before triggering the Saga Orchestrator.

## Quick Setup & Deploy
```bash
cd TRAVELONE-main
npm install --include=dev --legacy-peer-deps
Copy `.env.example` to `.env` and set `DATABASE_URL`, `AUTH_SECRET` (32+ chars), `ENCRYPTION_KEY` (32+ chars), `CRON_SECRET`, and an AI provider key if AI features are enabled.

For a new database, review the Prisma schema and run `npx prisma db push` against that database. For an existing production database, take a backup and review the schema diff before applying it. This repository does not contain a complete initial migration baseline, so do not assume `prisma migrate deploy` can bootstrap a fresh database.

To create the first administrator, set `SEED_ADMIN_EMAIL` and a unique `SEED_ADMIN_PASSWORD` of at least 16 characters, then run `npm run db:seed` once in a controlled environment. Public email, phone, and Google registration create employee accounts only. Never commit seed credentials.

Useful local checks: `npm run typecheck`, `npm run test`, and `npm run build`.
```

Ride provider sandbox setup: [Uber, Ola, and Rapido integration notes](docs/ride-provider-apis.md).

Production startup (`npm run start:prod`, also used by Render) only starts Next.js. On the current free Render plan, apply schema changes manually after backup and staging review, then run the seed command once if bootstrapping an administrator. Ordinary application starts and restarts do not change the schema. Configure S3-compatible storage before production document uploads; local disk is not durable on Render. Payment and direct booking execution stay disabled in production until live payment and transport adapters are implemented and verified.
