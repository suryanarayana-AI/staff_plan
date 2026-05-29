-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_LeaveRecord" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "employeeId" TEXT NOT NULL,
    "date" DATETIME NOT NULL,
    "startMinute" INTEGER NOT NULL DEFAULT 480,
    "endMinute" INTEGER NOT NULL DEFAULT 1020,
    "leaveType" TEXT NOT NULL DEFAULT 'IZIN_PRIBADI',
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "reason" TEXT NOT NULL DEFAULT '',
    "decidedById" TEXT,
    "decidedAt" DATETIME,
    "createdById" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "LeaveRecord_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "LeaveRecord_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_LeaveRecord" ("createdAt", "createdById", "date", "employeeId", "endMinute", "id", "leaveType", "reason", "startMinute", "updatedAt") SELECT "createdAt", "createdById", "date", "employeeId", "endMinute", "id", "leaveType", "reason", "startMinute", "updatedAt" FROM "LeaveRecord";
DROP TABLE "LeaveRecord";
ALTER TABLE "new_LeaveRecord" RENAME TO "LeaveRecord";
CREATE INDEX "LeaveRecord_employeeId_idx" ON "LeaveRecord"("employeeId");
CREATE INDEX "LeaveRecord_date_idx" ON "LeaveRecord"("date");
CREATE INDEX "LeaveRecord_employeeId_date_idx" ON "LeaveRecord"("employeeId", "date");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
