-- TravelOne v18 Master AI Travel Agent — Safe Additive Migration
-- Preserves all existing tables, user accounts, trips, and booking records.

CREATE TABLE IF NOT EXISTS "PriceAlert" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "origin" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "travelDate" TEXT NOT NULL,
    "alertType" TEXT NOT NULL DEFAULT 'fare_drop',
    "preferredMode" TEXT,
    "preferredOperator" TEXT,
    "maxBudgetInr" DECIMAL(12,2) NOT NULL,
    "lastObservedFareInr" DECIMAL(12,2),
    "lastStatus" TEXT NOT NULL DEFAULT 'monitoring',
    "lastCheckedAt" TIMESTAMP(3),
    "triggeredAt" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PriceAlert_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PriceAlert_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "PriceAlert_userId_isActive_idx" ON "PriceAlert"("userId", "isActive");
CREATE INDEX IF NOT EXISTS "PriceAlert_origin_destination_travelDate_idx" ON "PriceAlert"("origin", "destination", "travelDate");

CREATE TABLE IF NOT EXISTS "ProviderConfig" (
    "id" TEXT NOT NULL,
    "providerKey" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "bookingMode" TEXT NOT NULL DEFAULT 'info_only',
    "supportsLiveSearch" BOOLEAN NOT NULL DEFAULT false,
    "supportsAvailability" BOOLEAN NOT NULL DEFAULT false,
    "supportsDirectBooking" BOOLEAN NOT NULL DEFAULT false,
    "supportsAssistedBooking" BOOLEAN NOT NULL DEFAULT false,
    "supportsCancellation" BOOLEAN NOT NULL DEFAULT false,
    "supportsRefundTracking" BOOLEAN NOT NULL DEFAULT false,
    "officialBookingUrl" TEXT,
    "avgResponseMs" INTEGER NOT NULL DEFAULT 0,
    "lastStatus" TEXT NOT NULL DEFAULT 'unconfigured',
    "lastCheckedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProviderConfig_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ProviderConfig_providerKey_key" ON "ProviderConfig"("providerKey");
CREATE INDEX IF NOT EXISTS "ProviderConfig_category_isEnabled_idx" ON "ProviderConfig"("category", "isEnabled");

CREATE TABLE IF NOT EXISTS "ProviderApiLog" (
    "id" TEXT NOT NULL,
    "providerKey" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "mode" TEXT,
    "status" TEXT NOT NULL,
    "httpStatus" INTEGER,
    "latencyMs" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "metadataJson" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ProviderApiLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "ProviderApiLog_providerKey_createdAt_idx" ON "ProviderApiLog"("providerKey", "createdAt");
CREATE INDEX IF NOT EXISTS "ProviderApiLog_status_createdAt_idx" ON "ProviderApiLog"("status", "createdAt");
