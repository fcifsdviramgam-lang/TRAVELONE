# TravelOne v14 — Peak Autonomous Multi-Modal Engineering Edition

**Brand:** TravelOne  
**Tagline:** *One Platform. Every Transport. Door to Door.*

## Engineering Upgrades in Version 14
1. **Time-Dependent Dijkstra Graph Router & Pareto Optimization (`src/lib/routing/graph-router.ts`, `src/lib/routing/engine.ts`):** Computes intercity multimodal shortest paths (`fastest`, `cheapest`, `eco`, `balanced`), applies IST peak-hour road congestion multipliers, enforces `requiredArrivalTime` deadlines, injects live Open-Meteo weather transfer buffers, and scores every route with **Pareto optimality**, **Composite Score (0–100)**, and **Missed-Connection Probability (%)**.
2. **Live Payment Gateway Implementations (`src/lib/payments/gateway.ts`, `/api/payments/create`):** Real server-side REST integrations for **Razorpay Orders + Refunds** and **Stripe PaymentIntents** (with HMAC signature verification and automatic promo rollback on failed payment), falling back cleanly to the clearly labeled `sandbox` adapter when live keys are absent.
3. **Hybrid Multi-Lingual (EN / HI / GU / Hinglish) + LLM Requirement Analyzer (`src/lib/ai/requirement-analyzer.ts`):** Parses English, Hindi, Gujarati, Hinglish, `DD/MM/YYYY`, and weekday prompts deterministically, enhanced with strict Zod-validated Gemini/OpenAI JSON extraction when an API key is configured.
4. **Hardened Saga Orchestrator + Provider Circuit Breaker (`src/lib/providers/circuit-breaker.ts`, `src/lib/booking/orchestrator.ts`):** Atomic `ReservationHold` consumption lock preventing parallel double-booking, per-provider circuit breaker telemetry (`CLOSED` / `HALF_OPEN` / `OPEN`) surfaced in `/api/health` and `/admin`, DB-backed timeout status checks, automatic linked `Trip` + `TripLeg` sync, gateway refund dispatch, and automatic replacement route computation on partial failure.
5. **True Multi-Tick SSE Streaming, Opt-In Offline Boarding Passes & Live Proactive Assistant:** Real 1s-tick SSE on `/api/bookings/[id]/status?stream=true`, user-consented offline QR ticket caching viewable on `/offline`, proactive weather & delay assistant on `/live/[id]`, live user-scoped DB tool calls in `/api/ai/assistant/chat`, and an in-UI Dev Sandbox Scenario tester on `/autonomous`.

## Setup & Verification
```bash
cd travel-one-v14
npm install
cp .env.example .env      # Set DATABASE_URL, AUTH_SECRET (32+ chars), ENCRYPTION_KEY (32+ chars), CRON_SECRET, GEMINI_API_KEY
npx prisma db push        # Syncs all 38 PostgreSQL models
npm run db:seed           # Seeds Super Admin, TravelOne defaults & WELCOME10 promo
npm run typecheck         # Confirms zero TypeScript errors
npm run test              # Runs all 5 Vitest suites (core, security, ai-autobook, autonomous-booking, peak-engineering)
npm run build             # Confirms production Next.js + Prisma build
```
