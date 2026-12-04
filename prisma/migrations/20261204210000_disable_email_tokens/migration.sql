-- Email is a login identifier only. Preserve historical verification timestamps,
-- but revoke all previously issued verification and recovery links.
UPDATE "User" SET "emailVerificationToken"=NULL,"emailVerificationExpires"=NULL,
 "resetPasswordToken"=NULL,"resetPasswordExpires"=NULL
WHERE "emailVerificationToken" IS NOT NULL OR "emailVerificationExpires" IS NOT NULL
 OR "resetPasswordToken" IS NOT NULL OR "resetPasswordExpires" IS NOT NULL;
