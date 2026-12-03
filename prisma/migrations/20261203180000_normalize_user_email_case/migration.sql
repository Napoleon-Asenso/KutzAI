-- Account emails must be stored in lowercase so the case-sensitive unique
-- index cannot be bypassed by creating the same address with different casing.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "User"
    GROUP BY LOWER(TRIM("email"))
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot normalize User.email: duplicate addresses differ only by case.';
  END IF;
END $$;

UPDATE "User"
SET "email" = LOWER(TRIM("email"))
WHERE "email" <> LOWER(TRIM("email"));

ALTER TABLE "User"
ADD CONSTRAINT "User_email_lowercase_check"
CHECK ("email" = LOWER(TRIM("email")));
