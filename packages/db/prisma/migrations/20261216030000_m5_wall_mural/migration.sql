-- AlterTable
ALTER TABLE "Job" ADD COLUMN     "wallPosition" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "wallVisible" BOOLEAN NOT NULL DEFAULT true;

-- CreateIndex
CREATE INDEX "Job_eventId_wallVisible_wallPosition_idx" ON "Job"("eventId", "wallVisible", "wallPosition");

