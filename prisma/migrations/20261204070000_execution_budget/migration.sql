ALTER TABLE "V3Request" ADD COLUMN "deadlineAt" TIMESTAMP(3), ADD COLUMN "llmAttempts" INTEGER NOT NULL DEFAULT 0;
CREATE INDEX "V3Session_archive_idx" ON "V3Session" ("userId","archivedAt","updatedAt");
