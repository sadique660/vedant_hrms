-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ON_HOLD', 'CLOSED');

-- CreateEnum
CREATE TYPE "ApplicationStatus" AS ENUM ('APPLIED', 'SHORTLISTED', 'INTERVIEW_SCHEDULED', 'INTERVIEWED', 'OFFERED', 'HIRED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "ApplicationSource" AS ENUM ('CAREERS_PAGE', 'REFERRAL', 'AGENCY', 'WALK_IN', 'LINKEDIN', 'OTHER');

-- CreateEnum
CREATE TYPE "InterviewMode" AS ENUM ('IN_PERSON', 'PHONE', 'VIDEO');

-- CreateEnum
CREATE TYPE "InterviewOutcome" AS ENUM ('PENDING', 'PASSED', 'FAILED', 'NO_SHOW');

-- CreateTable
CREATE TABLE "job_postings" (
    "id" UUID NOT NULL,
    "title" VARCHAR(180) NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "description" TEXT NOT NULL,
    "requirements" TEXT,
    "summary" VARCHAR(300),
    "departmentId" UUID,
    "designationId" UUID,
    "officeLocationId" UUID,
    "employmentType" "EmploymentType" NOT NULL DEFAULT 'FULL_TIME',
    "isRemote" BOOLEAN NOT NULL DEFAULT false,
    "openings" INTEGER NOT NULL DEFAULT 1,
    "filledCount" INTEGER NOT NULL DEFAULT 0,
    "minExperienceYears" INTEGER,
    "maxExperienceYears" INTEGER,
    "minSalary" DECIMAL(14,2),
    "maxSalary" DECIMAL(14,2),
    "showSalary" BOOLEAN NOT NULL DEFAULT false,
    "status" "JobStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "closingDate" DATE,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "job_postings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "job_applications" (
    "id" UUID NOT NULL,
    "jobPostingId" UUID NOT NULL,
    "applicationCode" VARCHAR(32) NOT NULL,
    "firstName" VARCHAR(80) NOT NULL,
    "lastName" VARCHAR(80) NOT NULL,
    "email" VARCHAR(191) NOT NULL,
    "phone" VARCHAR(24) NOT NULL,
    "resumeUrl" VARCHAR(512),
    "coverLetter" TEXT,
    "linkedinUrl" VARCHAR(512),
    "portfolioUrl" VARCHAR(512),
    "currentCompany" VARCHAR(160),
    "currentCtc" DECIMAL(14,2),
    "expectedCtc" DECIMAL(14,2),
    "noticePeriodDays" INTEGER,
    "totalExperienceYears" DECIMAL(4,1),
    "source" "ApplicationSource" NOT NULL DEFAULT 'CAREERS_PAGE',
    "status" "ApplicationStatus" NOT NULL DEFAULT 'APPLIED',
    "rating" INTEGER,
    "reviewNote" TEXT,
    "rejectionReason" TEXT,
    "hiredEmployeeId" UUID,
    "reviewedById" UUID,
    "appliedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewedAt" TIMESTAMP(3),
    "submittedIp" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "job_applications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "interviews" (
    "id" UUID NOT NULL,
    "applicationId" UUID NOT NULL,
    "round" INTEGER NOT NULL DEFAULT 1,
    "title" VARCHAR(160),
    "scheduledAt" TIMESTAMP(3) NOT NULL,
    "durationMinutes" INTEGER NOT NULL DEFAULT 45,
    "mode" "InterviewMode" NOT NULL DEFAULT 'IN_PERSON',
    "location" VARCHAR(255),
    "meetingLink" VARCHAR(512),
    "interviewers" VARCHAR(500),
    "outcome" "InterviewOutcome" NOT NULL DEFAULT 'PENDING',
    "feedback" TEXT,
    "rating" INTEGER,
    "invitationSentAt" TIMESTAMP(3),
    "scheduledById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "interviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "job_postings_code_key" ON "job_postings"("code");

-- CreateIndex
CREATE INDEX "job_postings_status_publishedAt_idx" ON "job_postings"("status", "publishedAt");

-- CreateIndex
CREATE INDEX "job_postings_departmentId_idx" ON "job_postings"("departmentId");

-- CreateIndex
CREATE UNIQUE INDEX "job_applications_applicationCode_key" ON "job_applications"("applicationCode");

-- CreateIndex
CREATE UNIQUE INDEX "job_applications_hiredEmployeeId_key" ON "job_applications"("hiredEmployeeId");

-- CreateIndex
CREATE INDEX "job_applications_status_appliedAt_idx" ON "job_applications"("status", "appliedAt");

-- CreateIndex
CREATE INDEX "job_applications_jobPostingId_status_idx" ON "job_applications"("jobPostingId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "job_applications_jobPostingId_email_key" ON "job_applications"("jobPostingId", "email");

-- CreateIndex
CREATE INDEX "interviews_applicationId_round_idx" ON "interviews"("applicationId", "round");

-- CreateIndex
CREATE INDEX "interviews_scheduledAt_outcome_idx" ON "interviews"("scheduledAt", "outcome");

-- AddForeignKey
ALTER TABLE "job_postings" ADD CONSTRAINT "job_postings_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_postings" ADD CONSTRAINT "job_postings_designationId_fkey" FOREIGN KEY ("designationId") REFERENCES "designations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_postings" ADD CONSTRAINT "job_postings_officeLocationId_fkey" FOREIGN KEY ("officeLocationId") REFERENCES "office_locations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_postings" ADD CONSTRAINT "job_postings_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_jobPostingId_fkey" FOREIGN KEY ("jobPostingId") REFERENCES "job_postings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_hiredEmployeeId_fkey" FOREIGN KEY ("hiredEmployeeId") REFERENCES "employees"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "job_applications" ADD CONSTRAINT "job_applications_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interviews" ADD CONSTRAINT "interviews_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "job_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "interviews" ADD CONSTRAINT "interviews_scheduledById_fkey" FOREIGN KEY ("scheduledById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
