CREATE TABLE "V3AdminEvent" (
 "id" TEXT PRIMARY KEY, "actorId" TEXT NOT NULL, "targetId" TEXT NOT NULL, "action" TEXT NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "V3AdminEvent_createdAt_idx" ON "V3AdminEvent"("createdAt");
ALTER TABLE "V3AdminEvent" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "V3AdminEvent" FORCE ROW LEVEL SECURITY;
CREATE POLICY admin_events_read ON "V3AdminEvent" FOR SELECT USING (
 EXISTS(SELECT 1 FROM "User" u WHERE u.id=nullif(current_setting('app.user_id',true),'') AND u.role='super_admin' AND u."isActive")
);
CREATE POLICY admin_events_insert ON "V3AdminEvent" FOR INSERT WITH CHECK (
 "actorId"=nullif(current_setting('app.user_id',true),'') AND EXISTS(SELECT 1 FROM "User" u WHERE u.id="actorId" AND u.role='super_admin' AND u."isActive")
);
CREATE FUNCTION public.genova_queue_summary() RETURNS TABLE(kind text,state text,count integer,"oldestSeconds" integer)
 LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 BEGIN
  IF NOT EXISTS(SELECT 1 FROM public."User" u WHERE u.id=nullif(current_setting('app.user_id',true),'') AND u.role IN ('admin','super_admin') AND u."isActive") THEN
   RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT j.kind,j.state,count(*)::integer,
   greatest(0,extract(epoch FROM now()-min(j."createdAt"))::integer)
   FROM public."V3Job" j WHERE j.state IN ('queued','running','failed') GROUP BY j.kind,j.state;
 END; $$;
REVOKE ALL ON FUNCTION public.genova_queue_summary() FROM PUBLIC;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='genova_v3_runtime') THEN
 GRANT SELECT,INSERT ON "V3AdminEvent" TO genova_v3_runtime;
 GRANT EXECUTE ON FUNCTION public.genova_queue_summary() TO genova_v3_runtime;
END IF; END $$;
