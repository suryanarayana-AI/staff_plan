ALTER TABLE "EmployeeSkill" ADD COLUMN "year" INTEGER NOT NULL DEFAULT 2026;

DROP INDEX "EmployeeSkill_employeeId_skillId_key";

CREATE INDEX "EmployeeSkill_year_idx" ON "EmployeeSkill"("year");

CREATE UNIQUE INDEX "EmployeeSkill_employeeId_skillId_year_key" ON "EmployeeSkill"("employeeId", "skillId", "year");
