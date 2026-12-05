ALTER TABLE public."User" ADD COLUMN "lastLoginAt" TIMESTAMP(3), ADD COLUMN "lastSeenAt" TIMESTAMP(3);
UPDATE public."User" u SET "lastLoginAt"=s.login,"lastSeenAt"=s.seen FROM (SELECT "userId",max("createdAt") AS login,max("lastUsed") AS seen FROM public."UserSession" GROUP BY "userId") s WHERE u.id=s."userId";
CREATE INDEX "V3Request_user_activity_idx" ON public."V3Request"("userId","createdAt");
CREATE INDEX "V3Document_user_activity_idx" ON public."V3Document"("userId","updatedAt");
CREATE FUNCTION public.genova_admin_user_page(q text, state_filter text, sort_key text, role_filter text, page_size integer, page_offset integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE result jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public."User" WHERE id=nullif(current_setting('app.user_id',true),'') AND role='super_admin' AND "isActive") THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='42501'; END IF;
 IF page_size NOT BETWEEN 1 AND 100 OR page_offset NOT BETWEEN 0 AND 100000 OR state_filter NOT IN ('all','active','disabled') OR role_filter NOT IN ('all','customer') OR sort_key NOT IN ('newest','activity','login','sessions','requests') THEN RAISE EXCEPTION 'INVALID_FILTER' USING ERRCODE='22023'; END IF;
 WITH users AS MATERIALIZED (
 SELECT u.id,u.name,u.email,u.role,u."isActive",u."createdAt" AT TIME ZONE 'UTC' AS "createdAt",u."lastLoginAt" AT TIME ZONE 'UTC' AS "lastLoginAt",u."lastSeenAt" AT TIME ZONE 'UTC' AS "lastSeenAt",
 s.sessions,s.archived,r.requests,r."requests30d",a."activeLogins",
 greatest(s.latest,r.latest,d.latest) AT TIME ZONE 'UTC' AS "lastStudyActivityAt"
 FROM public."User" u
 CROSS JOIN LATERAL (SELECT count(*) FILTER(WHERE "archivedAt" IS NULL)::int AS sessions,count(*) FILTER(WHERE "archivedAt" IS NOT NULL)::int AS archived,max("updatedAt") AS latest FROM public."V3Session" WHERE "userId"=u.id) s
 CROSS JOIN LATERAL (SELECT count(*)::int AS requests,count(*) FILTER(WHERE "createdAt">=now()-interval '30 days')::int AS "requests30d",max("updatedAt") AS latest FROM public."V3Request" WHERE "userId"=u.id) r
 CROSS JOIN LATERAL (SELECT max("updatedAt") AS latest FROM public."V3Document" WHERE "userId"=u.id) d
 CROSS JOIN LATERAL (SELECT count(*)::int AS "activeLogins" FROM public."UserSession" WHERE "userId"=u.id AND "isActive" AND "expiresAt">now()) a
 WHERE (q='' OR position(lower(q) IN lower(u.email))>0 OR position(lower(q) IN lower(coalesce(u.name,'')))>0)
 AND (role_filter='all' OR u.role='customer')
 AND (state_filter='all' OR (state_filter='active' AND u."isActive") OR (state_filter='disabled' AND NOT u."isActive"))
 ), page AS (
 SELECT * FROM users ORDER BY CASE WHEN sort_key='requests' THEN "requests30d" END DESC NULLS LAST,
 CASE WHEN sort_key='sessions' THEN sessions END DESC NULLS LAST,
 CASE WHEN sort_key='activity' THEN "lastStudyActivityAt" END DESC NULLS LAST,
 CASE WHEN sort_key='login' THEN "lastLoginAt" END DESC NULLS LAST,
 "createdAt" DESC,id DESC LIMIT page_size OFFSET page_offset
 ) SELECT jsonb_build_object('users',coalesce((SELECT jsonb_agg(to_jsonb(p)) FROM page p),'[]'::jsonb),'total',(SELECT count(*) FROM users)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.genova_admin_user_page(text,text,text,text,integer,integer) FROM PUBLIC;
CREATE FUNCTION public.genova_delete_customer(target text, confirmation text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE u public."User"%ROWTYPE;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM public."User" WHERE id=nullif(current_setting('app.user_id',true),'') AND role='super_admin' AND "isActive") THEN RAISE EXCEPTION 'FORBIDDEN' USING ERRCODE='42501'; END IF;
 SELECT * INTO u FROM public."User" WHERE id=target FOR UPDATE;
 IF NOT FOUND THEN RETURN 'ACCOUNT_NOT_FOUND'; END IF;
 IF u.role<>'customer' THEN RETURN 'ADMIN_ROLE_PROTECTED'; END IF;
 IF u.email<>confirmation THEN RETURN 'CONFIRMATION_MISMATCH'; END IF;
 IF u."isActive" THEN RETURN 'DISABLE_ACCOUNT_FIRST'; END IF;
 IF u.credits<>0 OR u.balance<>0 OR EXISTS(SELECT 1 FROM public."Payment" WHERE "userId"=target) OR EXISTS(SELECT 1 FROM public."CreditTransaction" WHERE "userId"=target) THEN RETURN 'LEGACY_FINANCIAL_RECORDS'; END IF;
 IF EXISTS(SELECT 1 FROM public."V3Job" WHERE "userId"=target AND state IN ('queued','running')) THEN RETURN 'ACCOUNT_JOBS_PENDING'; END IF;
 DELETE FROM public."User" WHERE id=target;
 RETURN 'DELETED';
END $$;
REVOKE ALL ON FUNCTION public.genova_delete_customer(text,text) FROM PUBLIC;
DO $$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='genova_v3_runtime') THEN
 GRANT EXECUTE ON FUNCTION public.genova_admin_user_page(text,text,text,text,integer,integer),public.genova_delete_customer(text,text) TO genova_v3_runtime;
 END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='genova_v3_worker') THEN GRANT SELECT("role") ON public."User" TO genova_v3_worker; END IF;
END $$;
