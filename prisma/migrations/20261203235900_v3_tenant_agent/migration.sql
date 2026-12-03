-- CreateTable
CREATE TABLE "V3Provider" (
    "userId" TEXT NOT NULL,
    "baseUrl" TEXT NOT NULL,
    "apiKeyCipher" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "vision" BOOLEAN NOT NULL DEFAULT false,
    "testedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "V3Provider_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "V3Session" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "knowledgeMode" TEXT NOT NULL DEFAULT 'knowledge_first',
    "knowledgeRevision" INTEGER NOT NULL DEFAULT 1,
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "V3Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "V3Document" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "original" BYTEA NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "V3Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "V3Section" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "locator" TEXT NOT NULL,
    "ordinal" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "text" TEXT NOT NULL,

    CONSTRAINT "V3Section_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "V3Skill" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "sectionId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "markdown" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "V3Skill_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "V3Request" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "idempotencyKey" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "imageData" TEXT,
    "mode" TEXT NOT NULL DEFAULT 'auto',
    "knowledgeMode" TEXT NOT NULL,
    "knowledgeRevision" INTEGER NOT NULL,
    "providerRevision" INTEGER NOT NULL,
    "model" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "stage" TEXT NOT NULL DEFAULT 'queued',
    "answer" JSONB,
    "errorCode" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "V3Request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "V3Job" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "state" TEXT NOT NULL DEFAULT 'queued',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "runAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "leaseUntil" TIMESTAMP(3),
    "leaseToken" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "V3Job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "V3RateLimit" (
    "userId" TEXT NOT NULL,
    "operation" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "V3RateLimit_pkey" PRIMARY KEY ("userId","operation","windowStart")
);

-- CreateIndex
CREATE INDEX "V3Session_userId_updatedAt_idx" ON "V3Session"("userId", "updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "V3Session_userId_id_key" ON "V3Session"("userId", "id");

-- CreateIndex
CREATE INDEX "V3Document_userId_sessionId_status_idx" ON "V3Document"("userId", "sessionId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "V3Document_userId_sessionId_id_key" ON "V3Document"("userId", "sessionId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "V3Document_userId_sessionId_sha256_key" ON "V3Document"("userId", "sessionId", "sha256");

-- CreateIndex
CREATE INDEX "V3Section_userId_sessionId_documentId_idx" ON "V3Section"("userId", "sessionId", "documentId");

-- CreateIndex
CREATE UNIQUE INDEX "V3Section_userId_sessionId_id_key" ON "V3Section"("userId", "sessionId", "id");

-- CreateIndex
CREATE INDEX "V3Skill_userId_sessionId_idx" ON "V3Skill"("userId", "sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "V3Skill_userId_sessionId_sectionId_key" ON "V3Skill"("userId", "sessionId", "sectionId");

-- CreateIndex
CREATE INDEX "V3Request_userId_sessionId_createdAt_idx" ON "V3Request"("userId", "sessionId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "V3Request_userId_idempotencyKey_key" ON "V3Request"("userId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "V3Job_kind_state_runAt_idx" ON "V3Job"("kind", "state", "runAt");

-- CreateIndex
CREATE INDEX "V3Job_userId_state_idx" ON "V3Job"("userId", "state");

-- CreateIndex
CREATE UNIQUE INDEX "V3Job_kind_resourceId_key" ON "V3Job"("kind", "resourceId");

-- AddForeignKey
ALTER TABLE "V3Document" ADD CONSTRAINT "V3Document_userId_sessionId_fkey" FOREIGN KEY ("userId", "sessionId") REFERENCES "V3Session"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "V3Section" ADD CONSTRAINT "V3Section_userId_sessionId_documentId_fkey" FOREIGN KEY ("userId", "sessionId", "documentId") REFERENCES "V3Document"("userId", "sessionId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "V3Skill" ADD CONSTRAINT "V3Skill_userId_sessionId_sectionId_fkey" FOREIGN KEY ("userId", "sessionId", "sectionId") REFERENCES "V3Section"("userId", "sessionId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "V3Request" ADD CONSTRAINT "V3Request_userId_sessionId_fkey" FOREIGN KEY ("userId", "sessionId") REFERENCES "V3Session"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "V3Job" ADD CONSTRAINT "V3Job_userId_sessionId_fkey" FOREIGN KEY ("userId", "sessionId") REFERENCES "V3Session"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- V3 isolation. Run migrations as owner, NOT the runtime role.
-- genova_v3_worker is a separately provisioned non-owner login.
CREATE INDEX "V3Section_search_idx" ON "V3Section" USING GIN (to_tsvector('simple', "title" || ' ' || "text"));
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['V3Provider','V3Session','V3Document','V3Section','V3Skill','V3Request','V3Job','V3RateLimit'] LOOP
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE',t,t||'_user_fk');
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING ("userId" = nullif(current_setting(''app.user_id'',true),'''')) WITH CHECK ("userId" = nullif(current_setting(''app.user_id'',true),''''))',t);
  END LOOP;
END $$;
CREATE POLICY worker_queue_access ON "V3Job" USING (current_user = 'genova_v3_worker') WITH CHECK (current_user = 'genova_v3_worker');
-- Existing raw refresh tokens must not continue to be accepted.
UPDATE "UserSession" SET "isActive" = false WHERE length("token") <> 64;
