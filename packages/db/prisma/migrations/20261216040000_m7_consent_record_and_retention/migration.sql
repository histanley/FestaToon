-- AlterTable
ALTER TABLE "Job" ADD COLUMN "assetsPurgedAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "Job_assetsPurgedAt_idx" ON "Job"("assetsPurgedAt");

-- CreateTable
CREATE TABLE "ConsentRecord" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "consentVersion" TEXT NOT NULL,
    "privacyPolicyVersion" TEXT NOT NULL DEFAULT 'v1.0',
    "termsVersion" TEXT NOT NULL DEFAULT 'v1.0',
    "accepted" BOOLEAN NOT NULL DEFAULT true,
    "acceptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ipHash" TEXT,
    "userAgent" TEXT,

    CONSTRAINT "ConsentRecord_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ConsentRecord_jobId_key" ON "ConsentRecord"("jobId");

-- CreateIndex
CREATE INDEX "ConsentRecord_ownerId_eventId_idx" ON "ConsentRecord"("ownerId", "eventId");

-- CreateIndex
CREATE INDEX "ConsentRecord_acceptedAt_idx" ON "ConsentRecord"("acceptedAt");

-- AddForeignKey
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "Owner"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConsentRecord" ADD CONSTRAINT "ConsentRecord_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;
