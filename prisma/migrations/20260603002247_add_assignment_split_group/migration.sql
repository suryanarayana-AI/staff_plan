-- AlterTable
ALTER TABLE "Assignment" ADD COLUMN "splitGroupId" TEXT;

-- CreateIndex
CREATE INDEX "Assignment_splitGroupId_idx" ON "Assignment"("splitGroupId");
