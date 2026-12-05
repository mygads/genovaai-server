-- Administrative metadata only. Never return source names, prompts, answers or credentials.
CREATE FUNCTION public.genova_admin_monitor(target_id text, state_filter text, page_size integer, page_offset integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public."User" WHERE id=nullif(current_setting('app.user_id',true),'') AND role='super_admin' AND "isActive") THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='42501'; END IF;
 IF page_size NOT BETWEEN 1 AND 100 OR page_offset NOT BETWEEN 0 AND 100000 OR state_filter NOT IN ('all','open','archived','processing') THEN RAISE EXCEPTION 'INVALID_FILTER' USING ERRCODE='22023'; END IF;
 IF target_id<>'' AND NOT EXISTS(SELECT 1 FROM public."User" WHERE id=target_id AND role='customer') THEN RETURN NULL; END IF;
 WITH members AS MATERIALIZED (
 SELECT id,email,"isActive","lastSeenAt" FROM public."User" WHERE role='customer' AND (target_id='' OR id=target_id)
 ), req AS (
 SELECT r."userId",r."sessionId",count(*) AS requests,count(*) FILTER(WHERE r."createdAt">=now()-interval '30 days') AS requests30d,
 count(*) FILTER(WHERE r.status IN ('queued','running')) AS processing,
 coalesce(sum(r."llmAttempts"),0) AS "modelCalls",coalesce(sum(r."usageReports"),0) AS "usageReports",
 coalesce(sum(r."totalTokens"),0) AS "reportedTokens",max(r."updatedAt") AS latest
 FROM public."V3Request" r JOIN members m ON m.id=r."userId" GROUP BY r."userId",r."sessionId"
 ), docs AS (
 SELECT d."userId",d."sessionId",count(*) AS documents,coalesce(sum(d.size),0) AS bytes,
 count(*) FILTER(WHERE d.status IN ('queued','processing')) AS processing,max(d."updatedAt") AS latest
 FROM public."V3Document" d JOIN members m ON m.id=d."userId" GROUP BY d."userId",d."sessionId"
 ), sessions AS MATERIALIZED (
 SELECT s.id,s."userId",m.email,m."isActive",s."createdAt" AT TIME ZONE 'UTC' AS "createdAt",
 s."archivedAt" AT TIME ZONE 'UTC' AS "archivedAt",greatest(s."updatedAt",r.latest,d.latest) AT TIME ZONE 'UTC' AS "lastActivityAt",
 coalesce(d.documents,0) AS documents,coalesce(d.bytes,0) AS bytes,coalesce(r.requests,0) AS requests,
 coalesce(r.requests30d,0) AS "requests30d",coalesce(r."modelCalls",0) AS "modelCalls",
 coalesce(r."usageReports",0) AS "usageReports",coalesce(r."reportedTokens",0) AS "reportedTokens",
 coalesce(r.processing,0)+coalesce(d.processing,0) AS processing
 FROM public."V3Session" s JOIN members m ON m.id=s."userId"
 LEFT JOIN req r ON r."userId"=s."userId" AND r."sessionId"=s.id
 LEFT JOIN docs d ON d."userId"=s."userId" AND d."sessionId"=s.id
 ), filtered AS MATERIALIZED (
 SELECT * FROM sessions WHERE state_filter='all' OR (state_filter='open' AND "archivedAt" IS NULL) OR (state_filter='archived' AND "archivedAt" IS NOT NULL) OR (state_filter='processing' AND processing>0)
 ), page AS (
 SELECT * FROM filtered ORDER BY "lastActivityAt" DESC,id DESC LIMIT page_size OFFSET page_offset
 ), totals AS (
 SELECT count(*) FILTER(WHERE "archivedAt" IS NULL) AS "openSessions",
 count(*) FILTER(WHERE "archivedAt" IS NOT NULL) AS "archivedSessions",
 count(*) FILTER(WHERE processing>0) AS "processingSessions",coalesce(sum(documents),0) AS documents,
 coalesce(sum(bytes),0) AS bytes,coalesce(sum(requests),0) AS requests,
 coalesce(sum("requests30d"),0) AS "requests30d",coalesce(sum("modelCalls"),0) AS "modelCalls",
 coalesce(sum("usageReports"),0) AS "usageReports",coalesce(sum("reportedTokens"),0) AS "reportedTokens"
 FROM sessions
 )
 SELECT jsonb_build_object('summary',(SELECT to_jsonb(t) FROM totals t) ||
 jsonb_build_object('recentUsers',(SELECT count(*) FROM members WHERE "isActive" AND "lastSeenAt">=now()-interval '15 minutes'),
 'validLogins',(SELECT count(*) FROM public."UserSession" l JOIN members m ON m.id=l."userId" WHERE m."isActive" AND l."isActive" AND l."expiresAt">now())),
 'sessions',coalesce((SELECT jsonb_agg(to_jsonb(p) ORDER BY p."lastActivityAt" DESC,p.id DESC) FROM page p),'[]'::jsonb),
 'total',(SELECT count(*) FROM filtered)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.genova_admin_monitor(text,text,integer,integer) FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='genova_v3_runtime') THEN
 GRANT EXECUTE ON FUNCTION public.genova_admin_monitor(text,text,integer,integer) TO genova_v3_runtime;
 END IF;
END $$;

CREATE OR REPLACE FUNCTION public.genova_admin_user_page(q text, state_filter text, sort_key text, role_filter text, page_size integer, page_offset integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public."User" WHERE id=nullif(current_setting('app.user_id',true),'') AND role='super_admin' AND "isActive") THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='42501'; END IF;
 IF page_size NOT BETWEEN 1 AND 100 OR page_offset NOT BETWEEN 0 AND 100000 OR state_filter NOT IN ('all','active','disabled') OR role_filter NOT IN ('all','customer') OR sort_key NOT IN ('newest','activity','login','sessions','requests','storage','tokens') THEN RAISE EXCEPTION 'INVALID_FILTER' USING ERRCODE='22023'; END IF;
 WITH users AS MATERIALIZED (
 SELECT u.id,u.name,u.email,u.role,u."isActive",u."createdAt" AT TIME ZONE 'UTC' AS "createdAt",u."lastLoginAt" AT TIME ZONE 'UTC' AS "lastLoginAt",u."lastSeenAt" AT TIME ZONE 'UTC' AS "lastSeenAt",
 s.sessions,s.archived,r.requests,r."requests30d",a."activeLogins",d.documents,d.bytes,r."modelCalls",r."usageReports",r."reportedTokens",
 greatest(s.latest,r.latest,d.latest) AT TIME ZONE 'UTC' AS "lastStudyActivityAt"
 FROM public."User" u
 CROSS JOIN LATERAL (SELECT count(*) FILTER(WHERE "archivedAt" IS NULL)::int AS sessions,count(*) FILTER(WHERE "archivedAt" IS NOT NULL)::int AS archived,max("updatedAt") AS latest FROM public."V3Session" WHERE "userId"=u.id) s
 CROSS JOIN LATERAL (SELECT count(*)::int AS requests,count(*) FILTER(WHERE "createdAt">=now()-interval '30 days')::int AS "requests30d",coalesce(sum("llmAttempts"),0) AS "modelCalls",coalesce(sum("usageReports"),0) AS "usageReports",coalesce(sum("totalTokens"),0) AS "reportedTokens",max("updatedAt") AS latest FROM public."V3Request" WHERE "userId"=u.id) r
 CROSS JOIN LATERAL (SELECT count(*) AS documents,coalesce(sum(size),0) AS bytes,max("updatedAt") AS latest FROM public."V3Document" WHERE "userId"=u.id) d
 CROSS JOIN LATERAL (SELECT count(*)::int AS "activeLogins" FROM public."UserSession" WHERE "userId"=u.id AND "isActive" AND "expiresAt">now()) a
 WHERE (q='' OR position(lower(q) IN lower(u.email))>0 OR position(lower(q) IN lower(coalesce(u.name,'')))>0)
 AND (role_filter='all' OR u.role='customer')
 AND (state_filter='all' OR (state_filter='active' AND u."isActive") OR (state_filter='disabled' AND NOT u."isActive"))
 ), page AS (
 SELECT * FROM users ORDER BY CASE WHEN sort_key='requests' THEN "requests30d" END DESC NULLS LAST,
 CASE WHEN sort_key='sessions' THEN sessions END DESC NULLS LAST,
 CASE WHEN sort_key='storage' THEN bytes END DESC NULLS LAST,
 CASE WHEN sort_key='tokens' THEN "reportedTokens" END DESC NULLS LAST,
 CASE WHEN sort_key='activity' THEN "lastStudyActivityAt" END DESC NULLS LAST,
 CASE WHEN sort_key='login' THEN "lastLoginAt" END DESC NULLS LAST,
 "createdAt" DESC,id DESC LIMIT page_size OFFSET page_offset
 ) SELECT jsonb_build_object('users',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM page p),'[]'::jsonb),'total',(SELECT count(*) FROM users)) INTO result;
 RETURN result;
END $$;
