-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Auftrag" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "auftragNr" TEXT NOT NULL,
    "projektNo" TEXT NOT NULL DEFAULT '',
    "projektort" TEXT NOT NULL DEFAULT '',
    "projektname" TEXT NOT NULL DEFAULT '',
    "adresse" TEXT NOT NULL DEFAULT '',
    "bereichsleitung" TEXT NOT NULL DEFAULT '',
    "prioritaet" TEXT NOT NULL DEFAULT 'normal',
    "projekttyp" TEXT NOT NULL DEFAULT 'Standardprojekt',
    "schwierigkeitsgrad" TEXT NOT NULL DEFAULT 'mittel',
    "messverfahren" TEXT NOT NULL DEFAULT '',
    "cadSystem" TEXT NOT NULL DEFAULT '',
    "aufnahmeVon" DATETIME,
    "aufnahmeBis" DATETIME,
    "datenToAsia" DATETIME,
    "datenFromAsia" DATETIME,
    "datenabgabe" DATETIME,
    "budgetBL" INTEGER NOT NULL DEFAULT 0,
    "budgetPL" INTEGER NOT NULL DEFAULT 0,
    "budgetDS" INTEGER NOT NULL DEFAULT 0,
    "budgetMMU" INTEGER NOT NULL DEFAULT 0,
    "budget3D" INTEGER NOT NULL DEFAULT 0,
    "budget2D" INTEGER NOT NULL DEFAULT 0,
    "coordinator" TEXT NOT NULL DEFAULT '',
    "format" TEXT NOT NULL DEFAULT '',
    "lod" TEXT NOT NULL DEFAULT '',
    "hoursTotal" INTEGER NOT NULL DEFAULT 0,
    "collum" INTEGER NOT NULL DEFAULT 0,
    "timeNeeded" INTEGER NOT NULL DEFAULT 0,
    "kelebihan" INTEGER NOT NULL DEFAULT 0,
    "bemerkungen" TEXT NOT NULL DEFAULT '',
    "fixpunkte" TEXT NOT NULL DEFAULT '',
    "scanning" TEXT NOT NULL DEFAULT '',
    "farbmodus" TEXT NOT NULL DEFAULT '',
    "besprechungMMU" TEXT NOT NULL DEFAULT '',
    "besprechungACS" TEXT NOT NULL DEFAULT '',
    "titelblat" TEXT NOT NULL DEFAULT '',
    "hotlink" TEXT NOT NULL DEFAULT '',
    "video" BOOLEAN NOT NULL DEFAULT false,
    "tanggalMulai" DATETIME,
    "specialistAtap" TEXT NOT NULL DEFAULT '',
    "specialistFenster" TEXT NOT NULL DEFAULT '',
    "specialistUmgebung" TEXT NOT NULL DEFAULT '',
    "specialistTangga" TEXT NOT NULL DEFAULT '',
    "specialistStahl" TEXT NOT NULL DEFAULT '',
    "specialistPipa" TEXT NOT NULL DEFAULT '',
    "specialistLantai" TEXT NOT NULL DEFAULT '',
    "highlightInfo" TEXT NOT NULL DEFAULT '',
    "postScript" TEXT NOT NULL DEFAULT '',
    "overtimeNote" TEXT NOT NULL DEFAULT '',
    "overdateNote" TEXT NOT NULL DEFAULT '',
    "docType" TEXT NOT NULL DEFAULT 'auftrag',
    "sourceFilename" TEXT,
    "rowColor" TEXT,
    "ket" TEXT NOT NULL DEFAULT '',
    "confidenceJson" TEXT NOT NULL DEFAULT '{}',
    "completedAt" DATETIME,
    "auftragPdfPath" TEXT,
    "projectInfoPdfPath" TEXT,
    "piUploadedAt" DATETIME,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "linkedProjectId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Auftrag_linkedProjectId_fkey" FOREIGN KEY ("linkedProjectId") REFERENCES "Project" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Auftrag" ("adresse", "aufnahmeBis", "aufnahmeVon", "auftragNr", "auftragPdfPath", "bemerkungen", "bereichsleitung", "besprechungACS", "besprechungMMU", "budget2D", "budget3D", "budgetBL", "budgetDS", "budgetMMU", "budgetPL", "cadSystem", "collum", "completedAt", "confidenceJson", "coordinator", "createdAt", "datenFromAsia", "datenToAsia", "datenabgabe", "farbmodus", "fixpunkte", "format", "highlightInfo", "hotlink", "hoursTotal", "id", "kelebihan", "linkedProjectId", "lod", "messverfahren", "overdateNote", "overtimeNote", "piUploadedAt", "postScript", "prioritaet", "projectInfoPdfPath", "projektNo", "projektname", "projektort", "projekttyp", "scanning", "schwierigkeitsgrad", "specialistAtap", "specialistFenster", "specialistLantai", "specialistPipa", "specialistStahl", "specialistTangga", "specialistUmgebung", "status", "tanggalMulai", "timeNeeded", "titelblat", "updatedAt", "video") SELECT "adresse", "aufnahmeBis", "aufnahmeVon", "auftragNr", "auftragPdfPath", "bemerkungen", "bereichsleitung", "besprechungACS", "besprechungMMU", "budget2D", "budget3D", "budgetBL", "budgetDS", "budgetMMU", "budgetPL", "cadSystem", "collum", "completedAt", "confidenceJson", "coordinator", "createdAt", "datenFromAsia", "datenToAsia", "datenabgabe", "farbmodus", "fixpunkte", "format", "highlightInfo", "hotlink", "hoursTotal", "id", "kelebihan", "linkedProjectId", "lod", "messverfahren", "overdateNote", "overtimeNote", "piUploadedAt", "postScript", "prioritaet", "projectInfoPdfPath", "projektNo", "projektname", "projektort", "projekttyp", "scanning", "schwierigkeitsgrad", "specialistAtap", "specialistFenster", "specialistLantai", "specialistPipa", "specialistStahl", "specialistTangga", "specialistUmgebung", "status", "tanggalMulai", "timeNeeded", "titelblat", "updatedAt", "video" FROM "Auftrag";
DROP TABLE "Auftrag";
ALTER TABLE "new_Auftrag" RENAME TO "Auftrag";
CREATE UNIQUE INDEX "Auftrag_auftragNr_key" ON "Auftrag"("auftragNr");
CREATE UNIQUE INDEX "Auftrag_linkedProjectId_key" ON "Auftrag"("linkedProjectId");
CREATE INDEX "Auftrag_auftragNr_idx" ON "Auftrag"("auftragNr");
CREATE INDEX "Auftrag_status_idx" ON "Auftrag"("status");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
