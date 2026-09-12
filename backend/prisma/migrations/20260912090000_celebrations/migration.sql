-- AlterEnum
ALTER TYPE "WishOccasion" ADD VALUE 'COMPANY';

-- AlterTable
ALTER TABLE "birthday_wishes" ADD COLUMN     "celebrationId" UUID,
ADD COLUMN     "emoji" VARCHAR(16),
ALTER COLUMN "recipientId" DROP NOT NULL;

-- CreateTable
CREATE TABLE "celebrations" (
    "id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "date" DATE NOT NULL,
    "description" TEXT,
    "emoji" VARCHAR(16),
    "isRecurring" BOOLEAN NOT NULL DEFAULT true,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "celebrations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "celebrations_date_idx" ON "celebrations"("date");

-- CreateIndex
CREATE INDEX "birthday_wishes_celebrationId_year_idx" ON "birthday_wishes"("celebrationId", "year");

-- CreateIndex
CREATE UNIQUE INDEX "birthday_wishes_celebrationId_senderId_year_key" ON "birthday_wishes"("celebrationId", "senderId", "year");

-- AddForeignKey
ALTER TABLE "birthday_wishes" ADD CONSTRAINT "birthday_wishes_celebrationId_fkey" FOREIGN KEY ("celebrationId") REFERENCES "celebrations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "celebrations" ADD CONSTRAINT "celebrations_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

