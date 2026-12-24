-- Bestehende Daten bleiben vollständig erhalten: Importe, Dokumente und Rollen werden unten auf die
-- neuen Bezeichnungen umgestellt.
-- DropIndex
DROP INDEX "ImportRun_documentId_key";

-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "createdByName" TEXT,
ADD COLUMN     "insurerId" TEXT,
ADD COLUMN     "ocrUsed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "suggestion" JSONB,
ADD COLUMN     "trashId" TEXT;

-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "erasedAt" TIMESTAMP(3),
ADD COLUMN     "trashId" TEXT,
ALTER COLUMN "birthDate" DROP NOT NULL,
ALTER COLUMN "entryDate" DROP NOT NULL;

-- AlterTable
ALTER TABLE "HealthInsurer" ADD COLUMN     "incomplete" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "trashId" TEXT;

-- AlterTable
ALTER TABLE "ImportRun" RENAME COLUMN "draftEnc" TO "rowsEnc";
ALTER TABLE "ImportRun" ADD COLUMN     "error" TEXT,
ADD COLUMN     "ignoredColumns" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "recognizedCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sheet" TEXT,
ADD COLUMN     "trashId" TEXT,
ADD COLUMN     "validFrom" TEXT NOT NULL DEFAULT '',
ALTER COLUMN "status" SET DEFAULT 'EINGELESEN';

-- AlterTable
ALTER TABLE "Payslip" ADD COLUMN     "trashId" TEXT;

-- AlterTable
ALTER TABLE "VacationEntry" ADD COLUMN     "trashId" TEXT;

-- AlterTable
ALTER TABLE "VacationEntitlement" ALTER COLUMN "entitlementDays" DROP NOT NULL;

-- CreateTable
CREATE TABLE "EmployeeDataPeriod" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "block" TEXT NOT NULL,
    "validFrom" DATE NOT NULL,
    "dataEnc" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmployeeDataPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChangeRecord" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "userName" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "employeeId" TEXT,
    "field" TEXT NOT NULL,
    "header" TEXT NOT NULL,
    "valuesEnc" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "importId" TEXT,
    "documentId" TEXT,
    "validFrom" DATE,

    CONSTRAINT "ChangeRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TrashItem" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedByName" TEXT NOT NULL,
    "data" JSONB,

    CONSTRAINT "TrashItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmployeeDataPeriod_employeeId_block_validFrom_key" ON "EmployeeDataPeriod"("employeeId", "block", "validFrom");

-- CreateIndex
CREATE INDEX "ChangeRecord_entity_entityId_at_idx" ON "ChangeRecord"("entity", "entityId", "at");

-- CreateIndex
CREATE INDEX "ChangeRecord_employeeId_at_idx" ON "ChangeRecord"("employeeId", "at");

-- CreateIndex
CREATE INDEX "ChangeRecord_importId_idx" ON "ChangeRecord"("importId");

-- CreateIndex
CREATE INDEX "ChangeRecord_documentId_idx" ON "ChangeRecord"("documentId");

-- CreateIndex
CREATE INDEX "TrashItem_deletedAt_idx" ON "TrashItem"("deletedAt");

-- CreateIndex
CREATE INDEX "Document_insurerId_idx" ON "Document"("insurerId");

-- CreateIndex
CREATE INDEX "Document_sha256_idx" ON "Document"("sha256");

-- CreateIndex
CREATE INDEX "Document_trashId_idx" ON "Document"("trashId");

-- CreateIndex
CREATE INDEX "Employee_trashId_idx" ON "Employee"("trashId");

-- CreateIndex
CREATE INDEX "HealthInsurer_trashId_idx" ON "HealthInsurer"("trashId");

-- CreateIndex
CREATE INDEX "ImportRun_sha256_idx" ON "ImportRun"("sha256");

-- CreateIndex
CREATE INDEX "ImportRun_documentId_idx" ON "ImportRun"("documentId");

-- CreateIndex
CREATE INDEX "ImportRun_trashId_idx" ON "ImportRun"("trashId");

-- CreateIndex
CREATE INDEX "Payslip_trashId_idx" ON "Payslip"("trashId");

-- CreateIndex
CREATE INDEX "VacationEntry_trashId_idx" ON "VacationEntry"("trashId");

-- AddForeignKey
ALTER TABLE "HealthInsurer" ADD CONSTRAINT "HealthInsurer_trashId_fkey" FOREIGN KEY ("trashId") REFERENCES "TrashItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Employee" ADD CONSTRAINT "Employee_trashId_fkey" FOREIGN KEY ("trashId") REFERENCES "TrashItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmployeeDataPeriod" ADD CONSTRAINT "EmployeeDataPeriod_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payslip" ADD CONSTRAINT "Payslip_trashId_fkey" FOREIGN KEY ("trashId") REFERENCES "TrashItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VacationEntry" ADD CONSTRAINT "VacationEntry_trashId_fkey" FOREIGN KEY ("trashId") REFERENCES "TrashItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_insurerId_fkey" FOREIGN KEY ("insurerId") REFERENCES "HealthInsurer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_trashId_fkey" FOREIGN KEY ("trashId") REFERENCES "TrashItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRecord" ADD CONSTRAINT "ChangeRecord_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRecord" ADD CONSTRAINT "ChangeRecord_importId_fkey" FOREIGN KEY ("importId") REFERENCES "ImportRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChangeRecord" ADD CONSTRAINT "ChangeRecord_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRun" ADD CONSTRAINT "ImportRun_trashId_fkey" FOREIGN KEY ("trashId") REFERENCES "TrashItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------------------
-- Bestand überführen
-- ---------------------------------------------------------------------------

UPDATE "ImportRun" SET "status" = CASE "status" WHEN 'PREVIEW' THEN 'IN_PRUEFUNG' WHEN 'APPLIED' THEN 'UEBERNOMMEN' WHEN 'DISCARDED' THEN 'VERWORFEN' ELSE "status" END;
UPDATE "ImportRun" SET "recognizedCount" = "createdCount" + "updatedCount" + "skippedCount" + "errorCount";

-- Eingelesene PDF-Dateien sind jetzt Dokumente der Personalakte bzw. der Krankenkasse
UPDATE "Document" d SET "kind" = CASE r."kind" WHEN 'INSURERS' THEN 'KRANKENKASSE' ELSE 'FRAGEBOGEN' END, "ocrUsed" = r."ocrUsed", "createdByName" = r."createdByName"
  FROM "ImportRun" r WHERE r."documentId" = d."id" AND d."kind" = 'IMPORT_FILE' AND d."mimeType" = 'application/pdf';
UPDATE "Document" SET "kind" = 'SONSTIGES' WHERE "kind" = 'EMPLOYEE_FILE';

-- Neue Rechte (Dokumente) für die Lohnbuchhaltung; Administratoren erhalten beim Start alle Rechte
INSERT INTO "RolePermission" ("roleId", "permission")
  SELECT "id", p FROM "Role" CROSS JOIN (VALUES ('documents.view'), ('documents.edit')) AS v(p) WHERE "key" = 'PAYROLL'
  ON CONFLICT DO NOTHING;
