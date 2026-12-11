-- DISPOSABLE ONLY. Read-only verification; never execute against Production.
-- Run with psql -X -v ON_ERROR_STOP=1 against the already approved disposable DB.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
DO $check$
DECLARE
  f regprocedure := 'editorial.seo_governed_publication_evidence_v1()'::regprocedure;
  r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    IF has_function_privilege(r,f,'EXECUTE') THEN
      RAISE EXCEPTION 'SEO evidence improperly exposed to %',r;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    WHERE p.oid=f AND a.grantee=0 AND a.privilege_type='EXECUTE') THEN
    RAISE EXCEPTION 'SEO evidence improperly exposed to PUBLIC';
  END IF;
  IF to_regrole('supabase_read_only_user') IS NULL THEN
    RAISE EXCEPTION 'Disposable managed-reader role absent; stop before testing function execution';
  END IF;
  IF NOT has_function_privilege('supabase_read_only_user',f,'EXECUTE') THEN
    RAISE EXCEPTION 'SEO dedicated reader grant absent';
  END IF;
END;
$check$;
SET LOCAL ROLE supabase_read_only_user;
DO $check$
DECLARE
  a jsonb := editorial.seo_governed_publication_evidence_v1();
  b jsonb := editorial.seo_governed_publication_evidence_v1();
  surface text;
BEGIN
  IF a IS DISTINCT FROM b THEN RAISE EXCEPTION 'SEO evidence nondeterministic in one snapshot'; END IF;
  IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(a) k) IS DISTINCT FROM
    ARRAY['observedAt','people','playlists','protocol','publicationActivationAuthority','validUntil']::text[]
    OR a->>'protocol' IS DISTINCT FROM 'wk-seo-publication-evidence-v1'
    OR a->'publicationActivationAuthority' IS DISTINCT FROM 'false'::jsonb
    OR (a->>'validUntil')::timestamptz <= (a->>'observedAt')::timestamptz
    OR (a->>'validUntil')::timestamptz > (a->>'observedAt')::timestamptz + interval '15 minutes' THEN
    RAISE EXCEPTION 'SEO evidence invalid envelope';
  END IF;
  FOREACH surface IN ARRAY ARRAY['people','playlists'] LOOP
    IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(a->surface) k) IS DISTINCT FROM ARRAY['count','digest']::text[]
      OR coalesce(a->surface->>'digest','') !~ '^[a-f0-9]{64}$'
      OR (a->surface->>'count')::integer NOT BETWEEN 0 AND 500 THEN
      RAISE EXCEPTION 'SEO evidence invalid aggregate';
    END IF;
  END LOOP;
END;
$check$;
RESET ROLE;
ROLLBACK;
\echo SEO_EVIDENCE_ACL_AND_REPLAY=PASS
-- Negative transaction-mode test. No writes are made.
BEGIN TRANSACTION ISOLATION LEVEL READ COMMITTED READ ONLY;
SET LOCAL ROLE supabase_read_only_user;
DO $check$
BEGIN
  BEGIN
    PERFORM editorial.seo_governed_publication_evidence_v1();
    RAISE EXCEPTION 'SEO evidence accepted unsafe isolation';
  EXCEPTION WHEN read_only_sql_transaction THEN NULL;
  END;
END;
$check$;
ROLLBACK;
\echo SEO_EVIDENCE_TRANSACTION_FENCE=PASS
-- A writable transaction is forbidden even for the dedicated reader.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ WRITE;
SET LOCAL ROLE supabase_read_only_user;
DO $check$
BEGIN
  BEGIN
    PERFORM editorial.seo_governed_publication_evidence_v1();
    RAISE EXCEPTION 'SEO evidence accepted writable transaction';
  EXCEPTION WHEN read_only_sql_transaction THEN NULL;
  END;
END;
$check$;
ROLLBACK;
\echo SEO_EVIDENCE_READ_ONLY_FENCE=PASS
-- Actual invocation by an application role must be denied.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL ROLE authenticated;
DO $check$
BEGIN
  BEGIN
    PERFORM editorial.seo_governed_publication_evidence_v1();
    RAISE EXCEPTION 'SEO evidence accepted application role';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END;
$check$;
ROLLBACK;
\echo SEO_EVIDENCE_APPLICATION_ROLE_DENIAL=PASS
