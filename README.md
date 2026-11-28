# TravelOne v9 — Security-Hardened Full-Stack Multimodal Platform

## Render deployment

The GitHub repository uses `travel-one-render-source.zip` as the complete web-app source bundle. Render extracts it before installing the locked dependencies, testing, and building. The archive includes `src/`, `prisma/`, `public/`, and project configuration; it excludes dependencies, build output, credentials, uploaded documents, and the separate Android app. For future changes, replace this archive with an updated source bundle and keep the root `render.yaml` in sync. Editing root files alone can be overwritten by extraction.

The Blueprint creates a free Node.js web service and a free PostgreSQL database in Singapore. The database accepts private-network connections only. Startup applies the initial Prisma migration and idempotent seed before serving requests. Use this initial migration only with a new empty database.

Sign in as `admin@travelone.app`. The generated initial password is stored in the web service's `SEED_ADMIN_PASSWORD` environment variable in Render. It is never committed to source. Update the password from the application's profile after first sign-in. Keep `AUTH_SECRET` and `ENCRYPTION_KEY` stable across redeployments.

The app automatically uses `RENDER_EXTERNAL_URL` for authentication callbacks and password reset links. For a custom domain, set `NEXT_PUBLIC_APP_URL` to the public HTTPS origin.

Optional integrations require their own environment values: `GEMINI_API_KEY` for Gemini; `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` for Google sign-in; `RESEND_API_KEY` and a verified `EMAIL_FROM` for password reset email; and `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, and optionally `S3_REGION` for durable uploads. Payment and SMS providers retain the app's existing sandbox/development defaults until configured.

Free Render services sleep after inactivity and have ephemeral local storage. Local document uploads are lost on restart or redeploy; configure S3 before storing important documents. Free Render PostgreSQL expires after 30 days; upgrade or export data before expiry. See https://render.com/docs/free.

**Brand:** TravelOne  
**Tagline:** *One Platform. Every Transport. Door to Door.*

## All 14 QA & Security Audit Findings Resolved in Version 9
1. **Booking Checkout Integrity (`/api/bookings`):** Strict `strictSegmentSchema` (zero `z.any()`), server-side `PartnerRoute` fare & atomic seat reservation, atomic promo redemption + rollback decrement, production lock on fault simulation, and client-side UUID `idempotencyKey`.
2. **IDOR Fixes on All Nested Mutations:** Every child segment, leg, task, and member mutation constrains both child ID and parent `bookingId`/`tripId`.
3. **Zero Production Secret Fallbacks:** Throws `SECURITY FATAL` in production when `AUTH_SECRET` or `ENCRYPTION_KEY` is missing/short, and returns `503` on `/api/payments/webhook` when `RAZORPAY_WEBHOOK_SECRET` is unset.
4. **Unified 2FA Across Password, Google OAuth & Mobile OTP:** Enforces TOTP 2FA on all sign-in methods, plus safe `?next=` return redirects and `sessionStorage` checkout draft recovery.
5. **RBAC & Partner Safety:** Added `"partner"` to Admin role updates, blocked `administrator` escalation to `super_admin`, blocked self-deactivation/last-Super-Admin lockout, and prevented partner approvals from demoting Admins/Managers.
6. **Booking State Machine & Seat Restoration:** Prevents unauthorized refunds/cancelling completed bookings and restores `PartnerRoute.seatsAvailable` on cancellation.
7. **Routing Accuracy & Filter Transparency:** Fixed `adults: 0, seniors: 2` fare overcounting and added an explicit `filtersRelaxed` warning banner on `/plan`.
8. **Exact Dashboard KPIs, Complete Backups & Global Search:** Switched Dashboard to exact Prisma `count`/`aggregate`/`groupBy` + live `Booking` stats, added `Booking` search in `Ctrl+K`, and expanded `/api/admin/backup` to all business models.
9. **E.164 Phone Normalization, Server-Side Module Guards & RFC-4180 CSV Import:** Unified phone normalization (`src/lib/phone.ts`), enforced `assertModuleEnabled` on module APIs, and upgraded CSV import to `XLSX.read`.
10. **Zero Native Browser Dialogs, Accessible Modals, Multi-Language & Android GPS:** Replaced all `alert`/`confirm`/`prompt` calls with `UiFeedbackProvider`, added ARIA dialogs + keyboard `JourneyMap`, translated page headings (`EN/HI/GU`), and added Android GPS permissions + external OAuth handoff.

## Setup & Verification
```bash
cd travel-one-v9
npm install
cp .env.example .env      # Set DATABASE_URL, AUTH_SECRET (32+ chars), ENCRYPTION_KEY (32+ chars), CRON_SECRET, GEMINI_API_KEY
npx prisma db push        # Syncs all 28 PostgreSQL models
npm run db:seed           # Seeds Super Admin, TravelOne defaults & WELCOME10 promo
npm run test              # Runs core.test.ts + security.test.ts
npm run build             # Verifies production Next.js + Prisma build
```
