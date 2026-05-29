-- AlterTable: add separate PDF path columns to Auftrag
ALTER TABLE "Auftrag" ADD COLUMN "auftragPdfPath" TEXT;
ALTER TABLE "Auftrag" ADD COLUMN "projectInfoPdfPath" TEXT;
