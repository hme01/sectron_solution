-- AlterTable
ALTER TABLE "HealthInsurer" ADD COLUMN     "generalRate" DECIMAL(5,2),
ADD COLUMN     "ikNumber" TEXT,
ADD COLUMN     "insolvencyRate" DECIMAL(5,2),
ADD COLUMN     "note" TEXT,
ADD COLUMN     "u1Reimbursement" DECIMAL(5,2);

-- CreateTable
CREATE TABLE "HealthInsurerRate" (
    "id" TEXT NOT NULL,
    "healthInsurerId" TEXT NOT NULL,
    "validFrom" DATE NOT NULL,
    "validTo" DATE,
    "additionalRate" DECIMAL(5,2) NOT NULL,
    "u1Rate" DECIMAL(5,2) NOT NULL,
    "u2Rate" DECIMAL(5,2) NOT NULL,
    "generalRate" DECIMAL(5,2),
    "insolvencyRate" DECIMAL(5,2),
    "u1Reimbursement" DECIMAL(5,2),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "HealthInsurerRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportRun" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "format" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "ocrUsed" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'PREVIEW',
    "documentId" TEXT,
    "draftEnc" TEXT,
    "employeeIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notes" JSONB,
    "createdCount" INTEGER NOT NULL DEFAULT 0,
    "updatedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "errorCount" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdByName" TEXT NOT NULL,
    "approvedById" TEXT,
    "approvedByName" TEXT,
    "approvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ImportRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportRunItem" (
    "id" TEXT NOT NULL,
    "importRunId" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT,
    "line" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "changes" JSONB,
    "messages" JSONB,

    CONSTRAINT "ImportRunItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ArchiveExport" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,
    "createdByName" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "employeeIds" TEXT[],
    "payslipCount" INTEGER NOT NULL,

    CONSTRAINT "ArchiveExport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "HealthInsurerRate_healthInsurerId_validFrom_key" ON "HealthInsurerRate"("healthInsurerId", "validFrom");

-- CreateIndex
CREATE UNIQUE INDEX "ImportRun_documentId_key" ON "ImportRun"("documentId");

-- CreateIndex
CREATE INDEX "ImportRun_createdAt_idx" ON "ImportRun"("createdAt");

-- CreateIndex
CREATE INDEX "ImportRunItem_importRunId_idx" ON "ImportRunItem"("importRunId");

-- CreateIndex
CREATE INDEX "ImportRunItem_entityType_entityId_idx" ON "ImportRunItem"("entityType", "entityId");

-- AddForeignKey
ALTER TABLE "HealthInsurerRate" ADD CONSTRAINT "HealthInsurerRate_healthInsurerId_fkey" FOREIGN KEY ("healthInsurerId") REFERENCES "HealthInsurer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRun" ADD CONSTRAINT "ImportRun_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRun" ADD CONSTRAINT "ImportRun_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRun" ADD CONSTRAINT "ImportRun_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportRunItem" ADD CONSTRAINT "ImportRunItem_importRunId_fkey" FOREIGN KEY ("importRunId") REFERENCES "ImportRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
