-- AlterTable
ALTER TABLE "location_pings" ADD COLUMN     "address" TEXT;

-- CreateTable
CREATE TABLE "geocode_cache" (
    "id" VARCHAR(32) NOT NULL,
    "latitude" DECIMAL(10,7) NOT NULL,
    "longitude" DECIMAL(10,7) NOT NULL,
    "address" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "geocode_cache_pkey" PRIMARY KEY ("id")
);
