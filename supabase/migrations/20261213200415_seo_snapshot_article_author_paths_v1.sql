-- Versioned extension of the established private managed reader.
-- Preserve v1 for the already deployed Generation 2 scheduler.
BEGIN;
DO $preflight$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p
    WHERE p.oid=pg_catalog.to_regprocedure('public.list_public_article_author_paths(text)')
      AND p.provolatile='s' AND p.prosecdef
      AND pg_catalog.pg_get_userbyid(p.proowner)='postgres'
      AND pg_catalog.encode(extensions.digest(p.prosrc,'sha256'),'hex')='a9c5a278318ca613fe2681e5c4e37769826237c9b424c963a4b1fc0a5ca65911') THEN
    RAISE EXCEPTION 'Canonical Article Person resolver drift';
  END IF;
END $preflight$;
CREATE FUNCTION platform_private.seo_snapshot_resolver_bundle_v2()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $bundle$
DECLARE base jsonb; authors jsonb; expected integer; observed integer; unique_ids integer; invalid integer;
BEGIN
  -- Existing role, READ ONLY and resolver-dependency fence. Same statement snapshot.
  base := platform_private.seo_snapshot_resolver_bundle_v1();
  IF NOT EXISTS (SELECT 1 FROM pg_proc p
    WHERE p.oid=to_regprocedure('public.list_public_article_author_paths(text)')
      AND p.provolatile='s' AND p.prosecdef AND pg_get_userbyid(p.proowner)='postgres'
      AND encode(extensions.digest(p.prosrc,'sha256'),'hex')='a9c5a278318ca613fe2681e5c4e37769826237c9b424c963a4b1fc0a5ca65911') THEN
    RAISE EXCEPTION 'Canonical Article Person resolver drift';
  END IF;
  SELECT count(*) INTO expected FROM public.wk_article_publication_snapshots WHERE is_active AND wp_status='publish';
  IF expected<1 OR expected>500 THEN RAISE EXCEPTION 'Article author projection budget exceeded'; END IF;
  WITH published AS MATERIALIZED (
    SELECT id,article_id,resource_id,version_id,slug FROM public.wk_article_publication_snapshots
    WHERE is_active AND wp_status='publish'
  ), persons AS MATERIALIZED (SELECT * FROM public.list_public_article_author_paths(NULL)),
  organizations AS MATERIALIZED (SELECT * FROM public.list_public_article_author_organization_paths(NULL)),
  resolved AS (
    SELECT s.id,s.article_id,s.version_id,s.slug,p.author_person_id AS person_id,p.author_person_path AS person_path,o.author_organization_id AS organization_id,o.author_organization_path AS organization_path
    FROM published s
    JOIN editorial.article_resources b ON b.article_id=s.article_id AND b.resource_id=s.resource_id
    JOIN editorial.resources r ON r.id=s.resource_id AND r.resource_kind='article' AND r.visibility='public'
      AND r.lifecycle_state='published' AND r.current_published_version_id=s.version_id
    LEFT JOIN persons p ON p.article_id=s.article_id AND p.article_slug=s.slug
    LEFT JOIN organizations o ON o.article_id=s.article_id AND o.article_slug=s.slug
  )
  SELECT count(*),count(DISTINCT id),count(*) FILTER (WHERE
      ((person_id IS NULL) <> (person_path IS NULL)) OR ((organization_id IS NULL) <> (organization_path IS NULL)) OR
      (person_path IS NOT NULL AND (person_path !~ '^/people/[a-z0-9][a-z0-9_-]*$' OR organization_path IS NOT NULL))
      OR (organization_path IS NOT NULL AND organization_path !~ '^/organizations/[a-z0-9][a-z0-9_-]*$')),
    coalesce(jsonb_agg(jsonb_build_object('snapshotId',id,'articleId',article_id,'versionId',version_id,
      'slug',slug,'personId',person_id,'personPath',person_path,'organizationId',organization_id,'organizationPath',organization_path) ORDER BY slug,id),'[]'::jsonb)
  INTO observed,unique_ids,invalid,authors FROM resolved;
  IF observed<>expected OR unique_ids<>expected OR invalid<>0 THEN
    RAISE EXCEPTION 'Article author snapshot identity divergence';
  END IF;
  RETURN base || jsonb_build_object('articleAuthors',authors);
END $bundle$;
ALTER FUNCTION platform_private.seo_snapshot_resolver_bundle_v2() OWNER TO postgres;
REVOKE ALL ON FUNCTION platform_private.seo_snapshot_resolver_bundle_v2() FROM PUBLIC,anon,authenticated,service_role,supabase_read_only_user;
GRANT EXECUTE ON FUNCTION platform_private.seo_snapshot_resolver_bundle_v2() TO supabase_read_only_user;
COMMIT;
