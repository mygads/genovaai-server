-- Repair baseline drift without deleting historical data or changing applied migrations.
CREATE TABLE IF NOT EXISTS "SystemConfig" (
 "id" TEXT PRIMARY KEY, "key" TEXT NOT NULL, "value" TEXT NOT NULL,
 "type" TEXT NOT NULL DEFAULT 'number', "category" TEXT NOT NULL DEFAULT 'general',
 "label" TEXT NOT NULL, "description" TEXT, "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "SystemConfig_key_key" ON "SystemConfig"("key");
CREATE INDEX IF NOT EXISTS "SystemConfig_category_idx" ON "SystemConfig"("category");
CREATE INDEX IF NOT EXISTS "SystemConfig_key_idx" ON "SystemConfig"("key");
CREATE TABLE IF NOT EXISTS "ErrorLog" (
 "id" TEXT PRIMARY KEY,"userId" TEXT,"errorType" TEXT NOT NULL,"errorCode" TEXT,
 "errorMessage" TEXT NOT NULL,"stackTrace" TEXT,"requestPath" TEXT,"requestMethod" TEXT,
 "requestBody" TEXT,"userAgent" TEXT,"ipAddress" TEXT,"isNew" BOOLEAN NOT NULL DEFAULT true,
 "isViewed" BOOLEAN NOT NULL DEFAULT false,"isHandled" BOOLEAN NOT NULL DEFAULT false,
 "viewedAt" TIMESTAMP(3),"viewedBy" TEXT,"handledAt" TIMESTAMP(3),"handledBy" TEXT,"handlingNote" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL
);
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conname='ErrorLog_userId_fkey' AND conrelid='"ErrorLog"'::regclass) THEN
  ALTER TABLE "ErrorLog" ADD CONSTRAINT "ErrorLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
 END IF;
END $$;
CREATE INDEX IF NOT EXISTS "ErrorLog_userId_idx" ON "ErrorLog"("userId");
CREATE INDEX IF NOT EXISTS "ErrorLog_errorType_idx" ON "ErrorLog"("errorType");
CREATE INDEX IF NOT EXISTS "ErrorLog_errorCode_idx" ON "ErrorLog"("errorCode");
CREATE INDEX IF NOT EXISTS "ErrorLog_isNew_idx" ON "ErrorLog"("isNew");
CREATE INDEX IF NOT EXISTS "ErrorLog_isViewed_idx" ON "ErrorLog"("isViewed");
CREATE INDEX IF NOT EXISTS "ErrorLog_isHandled_idx" ON "ErrorLog"("isHandled");
CREATE INDEX IF NOT EXISTS "ErrorLog_createdAt_idx" ON "ErrorLog"("createdAt");
ALTER TABLE "ChatHistory" ADD COLUMN IF NOT EXISTS "knowledgeContext" TEXT,
 ADD COLUMN IF NOT EXISTS "systemPrompt" TEXT, ADD COLUMN IF NOT EXISTS "userPrompt" TEXT;
ALTER TABLE "ExtensionSession" ADD COLUMN IF NOT EXISTS "customSystemPrompt" TEXT,
 ADD COLUMN IF NOT EXISTS "useCustomPrompt" BOOLEAN NOT NULL DEFAULT false,
 ALTER COLUMN "requestMode" SET DEFAULT 'paid_balance';
ALTER TABLE "KnowledgeFile" ADD COLUMN IF NOT EXISTS "extractedText" TEXT,
 ADD COLUMN IF NOT EXISTS "filePath" TEXT, ADD COLUMN IF NOT EXISTS "sessionId" TEXT;
-- Old source material is preserved. A blank path means legacy material requires explicit migration.
UPDATE "KnowledgeFile" SET "filePath"='' WHERE "filePath" IS NULL;
ALTER TABLE "KnowledgeFile" ALTER COLUMN "filePath" SET NOT NULL;
CREATE INDEX IF NOT EXISTS "KnowledgeFile_sessionId_idx" ON "KnowledgeFile"("sessionId");
DO $$ DECLARE c text; BEGIN
 FOREACH c IN ARRAY ARRAY['expiresAt','fileContent','geminiFileUri','storageUrl'] LOOP
  IF EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='KnowledgeFile' AND column_name=c) THEN
   EXECUTE format('ALTER TABLE "KnowledgeFile" ALTER COLUMN %I DROP NOT NULL',c);
  END IF;
 END LOOP;
END $$;
