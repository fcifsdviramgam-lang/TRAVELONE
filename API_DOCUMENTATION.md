# TravelOne v13 — Autonomous Multi-Modal Booking API Reference

All protected endpoints require an authenticated `travel_one_session` HTTP-only cookie and enforce strict per-user ownership and RBAC permissions.

| Endpoint | Method | Purpose |
| :--- | :--- | :--- |
| `/api/ai/trip/analyze` | `POST` | Converts natural-language travel requests into structured parameters + follow-up questions. |
| `/api/trips/search` | `POST` | Creates a `TripRequest`, queries Partner DB + Sandbox adapters concurrently, and returns HMAC-signed options. |
| `/api/trips/[id]/options` | `GET` / `PATCH` | Lists journey options or customizes an individual first/last-mile segment with automatic recalculation. |
| `/api/trips/[id]/verify` | `POST` | Runs second live availability & fare verification, creating an `AvailabilityCheck` and 15-min `ReservationHold`. |
| `/api/trips/[id]/approve` | `POST` | Records explicit `UserApproval` (approved hash, price, timestamp, terms, passengers) -> `AWAITING_PAYMENT`. |
| `/api/payments/create` | `POST` | Creates server-verified `PaymentOrder` (UPI/Card/NetBanking/Wallet), applies promo, prevents duplicates. |
| `/api/payments/webhook` | `POST` | Verifies HMAC gateway webhook signature and deduplicates via `webhookEventId`. |
| `/api/bookings/execute` | `POST` | Runs the 10-step deterministic Booking Orchestrator Saga with timeout status check and partial-failure rollback. |
| `/api/bookings/[id]/status` | `GET` | Real-time lifecycle state, segment statuses, `BookingAttempt` & `BookingEvent` feed (supports SSE `?stream=true`). |
| `/api/bookings/[id]/tickets` | `GET` | TravelOne Master Itinerary + QR data URLs + navigation links (`?format=ics` downloads calendar file). |
| `/api/bookings/[id]/cancel` | `POST` | Full or segment cancellation with disclosed non-refundable fees and Partner seat restoration. |
| `/api/bookings/[id]/refund` | `POST` | Processes full or partial `RefundRecord` and transitions lifecycle to `PARTIALLY_REFUNDED` / `REFUNDED`. |
| `/api/trips/[id]/live-status` | `GET` | Live weather, delay risk, and proactive missed-connection assistant prompts. |
| `/api/ai/assistant/chat` | `POST` | Structured tool-calling AI assistant endpoint backed by 23 Zod-validated backend tools. |
| `/api/admin/recovery` | `GET` / `POST` | Admin panel endpoint for partial/failed bookings, payment reconciliation, fraud alerts & manual recovery. |
