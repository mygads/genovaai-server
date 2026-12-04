ALTER TABLE "V3Request"
 ADD COLUMN "promptTokens" INTEGER NOT NULL DEFAULT 0,
 ADD COLUMN "completionTokens" INTEGER NOT NULL DEFAULT 0,
 ADD COLUMN "totalTokens" INTEGER NOT NULL DEFAULT 0,
 ADD COLUMN "usageReports" INTEGER NOT NULL DEFAULT 0,
 ADD COLUMN "usageByCall" JSONB NOT NULL DEFAULT '{}',
 ADD COLUMN "stageDurations" JSONB NOT NULL DEFAULT '{}',
 ADD COLUMN "stageStartedAt" TIMESTAMP(3),
 ADD COLUMN "startedAt" TIMESTAMP(3),
 ADD COLUMN "finishedAt" TIMESTAMP(3);
CREATE INDEX "V3Request_finishedAt_idx" ON "V3Request"("finishedAt");
CREATE INDEX "V3RateLimit_windowStart_idx" ON "V3RateLimit"("windowStart");
CREATE FUNCTION public.genova_request_timing() RETURNS trigger
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE ts timestamp(3) := clock_timestamp() AT TIME ZONE 'UTC';
elapsed bigint;
BEGIN
 IF TG_OP='INSERT' THEN
  NEW."stageStartedAt":=ts;
  IF NEW.status='running' THEN NEW."startedAt":=ts; END IF;
 ELSIF OLD.stage IS DISTINCT FROM NEW.stage THEN
  IF OLD."stageStartedAt" IS NOT NULL AND OLD.stage IN ('queued','retrieving','ocr','understanding','solving','verifying','retrying','running') THEN
   elapsed:=greatest(0,round(extract(epoch FROM (ts-OLD."stageStartedAt"))*1000)::bigint);
   NEW."stageDurations":=jsonb_set(OLD."stageDurations",ARRAY[OLD.stage],to_jsonb(COALESCE((OLD."stageDurations"->>OLD.stage)::bigint,0)+elapsed),true);
  END IF;
  NEW."stageStartedAt":=ts;
 END IF;
 IF NEW.status='running' AND NEW."startedAt" IS NULL THEN NEW."startedAt":=ts; END IF;
 IF NEW.status IN ('completed','failed','cancelled') AND (TG_OP='INSERT' OR OLD.status NOT IN ('completed','failed','cancelled')) THEN
  NEW."finishedAt":=ts; NEW."stageStartedAt":=NULL;
 END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER v3_request_timing BEFORE INSERT OR UPDATE ON "V3Request"
 FOR EACH ROW EXECUTE FUNCTION public.genova_request_timing();
CREATE FUNCTION public.genova_execution_summary() RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE data jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public."User" u WHERE u.id=nullif(current_setting('app.user_id',true),'') AND u.role IN ('admin','super_admin') AND u."isActive") THEN
  RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='42501';
 END IF;
 SELECT jsonb_build_object(
  'completed',count(*) FILTER (WHERE status='completed'),
  'failed',count(*) FILTER (WHERE status='failed'),
  'cancelled',count(*) FILTER (WHERE status='cancelled'),
  'modelCalls',coalesce(sum("llmAttempts"),0),
  'usageReports',coalesce(sum("usageReports"),0),
  'reportedTokens',coalesce(sum("totalTokens"),0),
  'p95ExecutionMs',round(percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM ("finishedAt"-"startedAt"))*1000) FILTER (WHERE "startedAt" IS NOT NULL))::bigint
 ) INTO data FROM public."V3Request" WHERE "finishedAt">=(clock_timestamp() AT TIME ZONE 'UTC')-interval '24 hours';
 RETURN data;
END; $$;
REVOKE ALL ON FUNCTION public.genova_execution_summary() FROM PUBLIC;
CREATE FUNCTION public.genova_cleanup_operational() RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE rates integer; sessions integer; images integer;
BEGIN
 IF session_user<>'genova_v3_worker' THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='42501'; END IF;
 IF NOT pg_try_advisory_xact_lock(hashtext('genova-operational-cleanup')) THEN RETURN '{"skipped":true}'::jsonb; END IF;
 DELETE FROM public."V3RateLimit" WHERE ctid IN (SELECT ctid FROM public."V3RateLimit" WHERE "windowStart"<(clock_timestamp() AT TIME ZONE 'UTC')-interval '2 days' LIMIT 2000);
 GET DIAGNOSTICS rates=ROW_COUNT;
 DELETE FROM public."UserSession" WHERE ctid IN (SELECT ctid FROM public."UserSession" WHERE "expiresAt"<(clock_timestamp() AT TIME ZONE 'UTC')-interval '30 days' LIMIT 1000);
 GET DIAGNOSTICS sessions=ROW_COUNT;
 UPDATE public."V3Request" SET "imageData"=NULL WHERE ctid IN (SELECT ctid FROM public."V3Request" WHERE status IN ('completed','failed','cancelled') AND "imageData" IS NOT NULL AND "updatedAt"<(clock_timestamp() AT TIME ZONE 'UTC')-interval '5 minutes' LIMIT 100);
 GET DIAGNOSTICS images=ROW_COUNT;
 RETURN jsonb_build_object('expiredRateWindows',rates,'expiredAuthSessions',sessions,'terminalImages',images);
END; $$;
REVOKE ALL ON FUNCTION public.genova_cleanup_operational() FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='genova_v3_runtime') THEN GRANT EXECUTE ON FUNCTION public.genova_execution_summary() TO genova_v3_runtime; END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='genova_v3_worker') THEN GRANT EXECUTE ON FUNCTION public.genova_cleanup_operational() TO genova_v3_worker; END IF;
END $$;
