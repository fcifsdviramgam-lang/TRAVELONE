# TravelOne v17 — ColorOS 17 Motion & Complete Autonomous AI Travel Platform

**Brand:** TravelOne  
**Tagline:** *One Platform. Every Transport. Door to Door.*

## Highlights of Version 17
1. **ColorOS 17 Colors & Physics-Based Fluid Animations (`src/app/globals.css`, `tailwind.config.ts`, `CosPaletteSwitcher.tsx`):**
   - **4 Live ColorOS 17 Accent Palettes:** Switch live in the top bar between **Luminous Azure** (`#0066FF`), **Aquamorphic Emerald** (`#059669`), **Sunrise Coral** (`#EF4444`), and **Nebula Violet** (`#6D28D9`)—persisted with zero FOUC via pre-hydration script.
   - **Luminous Motion Engine:** Drifting GPU-composited `.cos-aurora-bg` ambient mesh, spring page/card entrance animations (`.cos-page-enter`, `.cos-stagger`, `.cos-pop-enter`), elastic press physics (`cubic-bezier(0.22, 1, 0.36, 1)`), animated `.cos-progress-shimmer` booking rail, and full `@media (prefers-reduced-motion: reduce)` compliance.
2. **Dedicated Ticket Wallet (`/wallet`):** ColorOS 17 card-stack wallet unifying all confirmed bookings, QR boarding passes, PNRs, one-tap **Save Offline** (`/offline` with `/_next/static/*` Service Worker caching), `.ics` calendar export, GST receipts, navigation links, and official-ticket disclaimers.
3. **Dedicated Cancellation & Refund Dashboard (`/refunds`, `/api/bookings/refunds`):** View active bookings, cancellations, disclosed non-refundable provider fees, and full/partial refund status with one-click cancellation and atomic refund settlement.
4. **Structured OpenAI Function Calling & DPDP Consents (`src/lib/ai/function-caller.ts`, `src/lib/notifications/dispatch.ts`, `/api/profile/consent`):** Safe read-only OpenAI tool-calling loop excluding payment/booking mutations, plus explicit Email/SMS/WhatsApp notification consents and passenger data-retention settings on `/profile`.
5. **Two-Step Live Gateway Checkout Sheet on `/autonomous`:** Handles live Razorpay/Stripe `requiresClientCheckout` orders directly inside Stage 3 via `/api/payments/verify` before triggering the Saga Orchestrator.

## Quick Setup & Deploy
```bash
cd travel-one-v17
npm install --include=dev --legacy-peer-deps
cp .env.example .env      # Set DATABASE_URL, AUTH_SECRET (32+ chars), ENCRYPTION_KEY (32+ chars), CRON_SECRET, GEMINI_API_KEY / OPENAI_API_KEY
npx prisma db push        # Syncs all 39 PostgreSQL models (adds User.consentJson)
npm run db:seed           # Seeds Super Admin, TravelOne defaults & WELCOME10 promo
npm run typecheck         # Confirms zero TypeScript errors
npm run test              # Runs all 7 Vitest suites
npm run build             # Confirms production Next.js + Prisma build
```

Ride provider sandbox setup: [Uber, Ola, and Rapido integration notes](docs/ride-provider-apis.md).

Production startup (`npm run start:prod`, also used by Render) only starts Next.js. For a new empty database, run the setup schema step above before the first deploy. For a planned schema change to an existing database, review and apply the change separately after taking a backup; ordinary application starts and restarts must not change the schema.
