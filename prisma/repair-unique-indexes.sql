-- Repair the two missing unique indexes before Prisma checks the remaining schema.
-- This is atomic: a duplicate or lock timeout rolls back both indexes.
-- Missing columns are nullable and existing rows are not overwritten.
-- On a new database, Prisma creates the tables.
DO $travelone$
BEGIN
  PERFORM set_config('lock_timeout', '10s', true);

  IF to_regclass('public."User"') IS NOT NULL THEN
    ALTER TABLE public."User" ADD COLUMN IF NOT EXISTS "phone" TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS "User_phone_key" ON public."User" ("phone");
  END IF;

  IF to_regclass('public."PaymentTransaction"') IS NOT NULL THEN
    ALTER TABLE public."PaymentTransaction" ADD COLUMN IF NOT EXISTS "webhookEventId" TEXT;
    CREATE UNIQUE INDEX IF NOT EXISTS "PaymentTransaction_webhookEventId_key"
      ON public."PaymentTransaction" ("webhookEventId");
  END IF;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'TravelOne uniqueness repair stopped because duplicate values exist. No rows were changed.'
      USING ERRCODE = 'unique_violation';
END;
$travelone$;
