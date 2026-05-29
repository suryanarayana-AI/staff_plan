-- AlterTable: add new fields to Auftrag
ALTER TABLE "Auftrag" ADD COLUMN "titelblat" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Auftrag" ADD COLUMN "hotlink" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Auftrag" ADD COLUMN "video" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Auftrag" ADD COLUMN "tanggalMulai" DATETIME;
ALTER TABLE "Auftrag" ADD COLUMN "specialistAtap" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Auftrag" ADD COLUMN "specialistFenster" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Auftrag" ADD COLUMN "specialistUmgebung" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Auftrag" ADD COLUMN "specialistTangga" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Auftrag" ADD COLUMN "specialistStahl" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Auftrag" ADD COLUMN "specialistPipa" TEXT NOT NULL DEFAULT '';
