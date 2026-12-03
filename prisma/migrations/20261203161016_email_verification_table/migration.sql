-- CreateTable
CREATE TABLE "EmailVerification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "sentAt" TIMESTAMP(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailVerification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailVerification_userId_key" ON "EmailVerification"("userId");

-- CreateIndex
CREATE INDEX "EmailVerification_expiresAt_idx" ON "EmailVerification"("expiresAt");

-- AddForeignKey
ALTER TABLE "EmailVerification" ADD CONSTRAINT "EmailVerification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill pending verification codes from the previous inline User columns.
INSERT INTO "EmailVerification" ("id", "userId", "codeHash", "expiresAt", "sentAt", "attempts", "createdAt", "updatedAt")
SELECT
    'ev_' || "id",
    "id",
    "emailVerificationCodeHash",
    "emailVerificationCodeExpiresAt",
    "emailVerificationCodeSentAt",
    "emailVerificationAttempts",
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "User"
WHERE "emailVerificationCodeHash" IS NOT NULL
  AND "emailVerificationCodeExpiresAt" IS NOT NULL;

-- AlterTable
ALTER TABLE "User" DROP COLUMN "emailVerificationAttempts",
DROP COLUMN "emailVerificationCodeExpiresAt",
DROP COLUMN "emailVerificationCodeHash",
DROP COLUMN "emailVerificationCodeSentAt";
