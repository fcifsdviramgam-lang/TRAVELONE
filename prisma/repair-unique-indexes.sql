-- Repair the two missing unique indexes before Prisma checks the remaining schema.
-- This is atomic: a duplicate or lock timeout rolls back both indexes.
-- No data is deleted or rewritten. On a new database, Prisma creates the tables.
DO $travelone$
BEGIN
  PERFORM set_config('lock_timeout', '10s', true);

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'User' AND column_name = 'phone'
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS "User_phone_key" ON public."User" ("phone");
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'PaymentTransaction' AND column_name = 'webhookEventId'
  ) THEN
    CREATE UNIQUE INDEX IF NOT EXISTS "PaymentTransaction_webhookEventId_key"
      ON public."PaymentTransaction" ("webhookEventId");
  END IF;
EXCEPTION
  WHEN unique_violation THEN
    RAISE EXCEPTION 'TravelOne uniqueness repair stopped because duplicate values exist. No rows were changed.'
      USING ERRCODE = 'unique_violation';
END;
$travelone$;
