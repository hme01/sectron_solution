-- AlterEnum
ALTER TYPE "UserTokenType" ADD VALUE 'MFA_CHALLENGE';

-- AlterTable
ALTER TABLE "EmployeeSocialInsurance" ADD COLUMN     "privateBasisPremium" DECIMAL(10,2),
ADD COLUMN     "privateKvPremium" DECIMAL(10,2),
ADD COLUMN     "privatePvPremium" DECIMAL(10,2);

-- AlterTable
ALTER TABLE "EmployeeTaxData" ADD COLUMN     "shortTermFlatTax" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "recoveryCodes" JSONB,
ADD COLUMN     "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "totpLastStep" INTEGER,
ADD COLUMN     "totpSecretEnc" TEXT;

-- AlterTable
ALTER TABLE "UserToken" ADD COLUMN     "attempts" INTEGER NOT NULL DEFAULT 0;
