-- CreateEnum
CREATE TYPE "WorkMode" AS ENUM ('OFFICE', 'FIELD', 'REMOTE');

-- AlterTable
ALTER TABLE "attendance" ADD COLUMN     "workMode" "WorkMode" NOT NULL DEFAULT 'OFFICE';

-- AlterTable
ALTER TABLE "employees" ADD COLUMN     "workMode" "WorkMode" NOT NULL DEFAULT 'OFFICE';
