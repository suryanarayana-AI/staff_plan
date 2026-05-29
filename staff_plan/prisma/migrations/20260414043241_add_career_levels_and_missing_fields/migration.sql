-- CreateTable
CREATE TABLE "CareerLevel" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "level" INTEGER NOT NULL,
    "jabatan" TEXT NOT NULL,
    "code" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT '',
    "minProjects" INTEGER NOT NULL DEFAULT 0,
    "minMonths" INTEGER NOT NULL DEFAULT 0,
    "projectUsage" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "order" INTEGER NOT NULL DEFAULT 0
);

-- CreateTable
CREATE TABLE "ProjectTypeRequirement" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jenisProject" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "specialist" TEXT NOT NULL,
    "minRating" INTEGER NOT NULL DEFAULT 2,
    "maxRating" INTEGER NOT NULL DEFAULT 5,
    "order" INTEGER NOT NULL DEFAULT 0
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Auftrag" (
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
    "fixpunkte" TEXT NOT NULL DEFAULT '',
    "scanning" TEXT NOT NULL DEFAULT '',
    "farbmodus" TEXT NOT NULL DEFAULT '',
    "besprechungMMU" TEXT NOT NULL DEFAULT '',
    "besprechungACS" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "linkedProjectId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Auftrag_linkedProjectId_fkey" FOREIGN KEY ("linkedProjectId") REFERENCES "Project" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Auftrag" ("adresse", "aufnahmeBis", "aufnahmeVon", "auftragNr", "bemerkungen", "bereichsleitung", "budget2D", "budget3D", "budgetBL", "budgetDS", "budgetMMU", "budgetPL", "cadSystem", "coordinator", "createdAt", "datenFromAsia", "datenToAsia", "datenabgabe", "format", "hoursTotal", "id", "kelebihan", "linkedProjectId", "lod", "messverfahren", "prioritaet", "projektId", "projektleitung", "projektname", "projektort", "projekttyp", "schwierigkeitsgrad", "status", "timeNeeded", "updatedAt") SELECT "adresse", "aufnahmeBis", "aufnahmeVon", "auftragNr", "bemerkungen", "bereichsleitung", "budget2D", "budget3D", "budgetBL", "budgetDS", "budgetMMU", "budgetPL", "cadSystem", "coordinator", "createdAt", "datenFromAsia", "datenToAsia", "datenabgabe", "format", "hoursTotal", "id", "kelebihan", "linkedProjectId", "lod", "messverfahren", "prioritaet", "projektId", "projektleitung", "projektname", "projektort", "projekttyp", "schwierigkeitsgrad", "status", "timeNeeded", "updatedAt" FROM "Auftrag";
DROP TABLE "Auftrag";
ALTER TABLE "new_Auftrag" RENAME TO "Auftrag";
CREATE UNIQUE INDEX "Auftrag_auftragNr_key" ON "Auftrag"("auftragNr");
CREATE UNIQUE INDEX "Auftrag_linkedProjectId_key" ON "Auftrag"("linkedProjectId");
CREATE INDEX "Auftrag_auftragNr_idx" ON "Auftrag"("auftragNr");
CREATE INDEX "Auftrag_status_idx" ON "Auftrag"("status");
CREATE TABLE "new_Employee" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "position" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "order" INTEGER NOT NULL DEFAULT 0,
    "startDate" DATETIME,
    "careerLevel" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Employee" ("createdAt", "id", "name", "order", "position", "status", "updatedAt") SELECT "createdAt", "id", "name", "order", "position", "status", "updatedAt" FROM "Employee";
DROP TABLE "Employee";
ALTER TABLE "new_Employee" RENAME TO "Employee";
CREATE TABLE "new_Skill" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "difficulty" INTEGER NOT NULL DEFAULT 0,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_Skill" ("category", "createdAt", "description", "id", "name", "order", "updatedAt") SELECT "category", "createdAt", "description", "id", "name", "order", "updatedAt" FROM "Skill";
DROP TABLE "Skill";
ALTER TABLE "new_Skill" RENAME TO "Skill";
CREATE UNIQUE INDEX "Skill_name_key" ON "Skill"("name");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "CareerLevel_level_key" ON "CareerLevel"("level");
