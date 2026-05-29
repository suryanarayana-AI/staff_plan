-- CreateTable
CREATE TABLE "Auftrag" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "auftragNr" TEXT NOT NULL,
    "projektId" TEXT NOT NULL DEFAULT '',
    "projektort" TEXT NOT NULL DEFAULT '',
    "projektname" TEXT NOT NULL DEFAULT '',
    "adresse" TEXT NOT NULL DEFAULT '',
    "bereichsleitung" TEXT NOT NULL DEFAULT '',
    "projektleitung" TEXT NOT NULL DEFAULT '',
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
    "timeNeeded" INTEGER NOT NULL DEFAULT 0,
    "kelebihan" INTEGER NOT NULL DEFAULT 0,
    "bemerkungen" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "linkedProjectId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Auftrag_linkedProjectId_fkey" FOREIGN KEY ("linkedProjectId") REFERENCES "Project" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "Auftrag_auftragNr_key" ON "Auftrag"("auftragNr");

-- CreateIndex
CREATE UNIQUE INDEX "Auftrag_linkedProjectId_key" ON "Auftrag"("linkedProjectId");

-- CreateIndex
CREATE INDEX "Auftrag_auftragNr_idx" ON "Auftrag"("auftragNr");

-- CreateIndex
CREATE INDEX "Auftrag_status_idx" ON "Auftrag"("status");
