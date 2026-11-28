-- AlterTable
ALTER TABLE "Employee" ADD COLUMN     "costCenter" TEXT;

-- AlterTable
ALTER TABLE "EmployeeSocialInsurance" ADD COLUMN     "multipleEmployment" BOOLEAN NOT NULL DEFAULT false;
