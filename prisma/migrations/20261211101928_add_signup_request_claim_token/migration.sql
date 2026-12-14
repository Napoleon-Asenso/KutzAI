-- Backfill is safe even if a signup was created between the two migrations.
ALTER TABLE "SignupRequest" ADD COLUMN "claimToken" TEXT;

UPDATE "SignupRequest"
SET "claimToken" = gen_random_uuid()::text
WHERE "claimToken" IS NULL;

ALTER TABLE "SignupRequest" ALTER COLUMN "claimToken" SET NOT NULL;
