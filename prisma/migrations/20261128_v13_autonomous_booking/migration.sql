-- TravelOne v13 Autonomous Multi-Modal Booking System Migration
-- Sync Prisma schema cleanly using `npx prisma db push` (dev) or `npx prisma migrate deploy` (prod).

-- Ensure unique constraints for idempotent webhook processing & phone OTP security
CREATE UNIQUE INDEX IF NOT EXISTS "User_phone_key" ON "User"("phone") WHERE "phone" IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "PaymentTransaction_webhookEventId_key" ON "PaymentTransaction"("webhookEventId") WHERE "webhookEventId" IS NOT NULL;
