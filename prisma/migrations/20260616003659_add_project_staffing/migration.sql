-- CreateTable
CREATE TABLE "ProjectStaffing" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "auftragId" TEXT NOT NULL,
    "anchorDate" DATETIME,
    "collumBudget" INTEGER NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ProjectStaffing_auftragId_fkey" FOREIGN KEY ("auftragId") REFERENCES "Auftrag" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "StaffingMember" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "staffingId" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "roleName" TEXT NOT NULL DEFAULT 'SPECIALIST',
    "specialistType" TEXT NOT NULL DEFAULT '',
    "allocatedColumns" INTEGER NOT NULL DEFAULT 0,
    "isCoordinator" BOOLEAN NOT NULL DEFAULT false,
    "order" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "StaffingMember_staffingId_fkey" FOREIGN KEY ("staffingId") REFERENCES "ProjectStaffing" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "StaffingMember_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Assignment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "employeeId" TEXT NOT NULL,
    "projectId" TEXT,
    "type" TEXT NOT NULL DEFAULT 'PROJECT',
    "startDate" DATETIME NOT NULL,
    "endDate" DATETIME NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "deadlineMark" TEXT NOT NULL DEFAULT '',
    "splitGroupId" TEXT,
    "staffingMemberId" TEXT,
    "createdById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Assignment_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Assignment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Assignment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Assignment_staffingMemberId_fkey" FOREIGN KEY ("staffingMemberId") REFERENCES "StaffingMember" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Assignment" ("createdAt", "createdById", "deadlineMark", "employeeId", "endDate", "id", "notes", "projectId", "splitGroupId", "startDate", "type", "updatedAt") SELECT "createdAt", "createdById", "deadlineMark", "employeeId", "endDate", "id", "notes", "projectId", "splitGroupId", "startDate", "type", "updatedAt" FROM "Assignment";
DROP TABLE "Assignment";
ALTER TABLE "new_Assignment" RENAME TO "Assignment";
CREATE INDEX "Assignment_employeeId_idx" ON "Assignment"("employeeId");
CREATE INDEX "Assignment_projectId_idx" ON "Assignment"("projectId");
CREATE INDEX "Assignment_startDate_endDate_idx" ON "Assignment"("startDate", "endDate");
CREATE INDEX "Assignment_splitGroupId_idx" ON "Assignment"("splitGroupId");
CREATE INDEX "Assignment_staffingMemberId_idx" ON "Assignment"("staffingMemberId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "ProjectStaffing_auftragId_key" ON "ProjectStaffing"("auftragId");

-- CreateIndex
CREATE INDEX "StaffingMember_staffingId_idx" ON "StaffingMember"("staffingId");

-- CreateIndex
CREATE INDEX "StaffingMember_employeeId_idx" ON "StaffingMember"("employeeId");
