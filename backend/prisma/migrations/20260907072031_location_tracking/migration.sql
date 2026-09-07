-- CreateTable
CREATE TABLE "location_pings" (
    "id" UUID NOT NULL,
    "employeeId" UUID NOT NULL,
    "attendanceId" UUID NOT NULL,
    "latitude" DECIMAL(10,7) NOT NULL,
    "longitude" DECIMAL(10,7) NOT NULL,
    "accuracy" DECIMAL(8,2),
    "speed" DECIMAL(8,2),
    "heading" DECIMAL(6,2),
    "batteryPercent" INTEGER,
    "isMockLocation" BOOLEAN NOT NULL DEFAULT false,
    "recordedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "location_pings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "location_pings_employeeId_recordedAt_idx" ON "location_pings"("employeeId", "recordedAt");

-- CreateIndex
CREATE INDEX "location_pings_attendanceId_recordedAt_idx" ON "location_pings"("attendanceId", "recordedAt");

-- AddForeignKey
ALTER TABLE "location_pings" ADD CONSTRAINT "location_pings_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "location_pings" ADD CONSTRAINT "location_pings_attendanceId_fkey" FOREIGN KEY ("attendanceId") REFERENCES "attendance"("id") ON DELETE CASCADE ON UPDATE CASCADE;
