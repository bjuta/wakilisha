-- First restricted SEO evidence slice: public Person/work and Playlist cover.
-- Not a publication receipt, route inventory, or activation authority.
-- No new tables, public API grants, data mutation, or resolver changes.
CREATE FUNCTION editorial.seo_governed_publication_evidence_v1()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
SET TimeZone = 'UTC'
AS $function$
DECLARE
  candidate record;
  playlist record;
  person jsonb;
  work jsonb;
  work_count integer;
  person_candidates integer := 0;
  person_count integer := 0;
  total_work integer := 0;
  playlist_count integer := 0;
  page_count integer;
  before_at timestamptz := NULL;
  before_id uuid := NULL;
  person_material text := '';
  playlist_material text := '';
  version_ids uuid[] := ARRAY[]::uuid[];
  observed_at timestamptz := transaction_timestamp();
  valid_until timestamptz;
  next_embargo timestamptz;
BEGIN
  -- current_user inside a SECURITY DEFINER function is its owner, not caller.
  -- Require the explicitly selected reader role or its direct login.
  IF NOT (current_setting('role', true) = 'supabase_read_only_user'
      OR (current_setting('role', true) = 'none' AND session_user = 'supabase_read_only_user')) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'SEO evidence requires the dedicated source reader';
  END IF;
  IF current_setting('transaction_read_only') <> 'on'
      OR current_setting('transaction_isolation') NOT IN ('repeatable read','serializable') THEN
    RAISE EXCEPTION USING ERRCODE = '25006', MESSAGE = 'SEO evidence requires a read-only repeatable snapshot';
  END IF;

  -- Follow the same public resource index and canonical path authority as SEO.
  FOR candidate IN
    SELECT resource_id, canonical_path
    FROM public.wk_resource_index
    WHERE resource_kind = 'person' AND visibility = 'public'
      AND lifecycle_state = 'active' AND canonical_path ~ '^/people/[^/]+$'
    ORDER BY resource_id, canonical_path
    LIMIT 501
  LOOP
    person_candidates := person_candidates + 1;
    IF person_candidates > 500 THEN RAISE EXCEPTION 'SEO Person evidence budget exceeded'; END IF;
    person := public.get_public_person(candidate.canonical_path);
    IF person IS NULL THEN CONTINUE; END IF;
    IF person->>'person_id' IS DISTINCT FROM candidate.resource_id::text
        OR person->>'canonical_path' IS DISTINCT FROM candidate.canonical_path
        OR person ? 'redirect_to' THEN
      RAISE EXCEPTION 'SEO Person canonical authority divergence';
    END IF;
    -- Use current public work authority, without the public API page-size cap.
    SELECT count(*)::integer,
      coalesce(jsonb_agg(to_jsonb(w) ORDER BY w.resource_kind, w.resource_id, to_jsonb(w)::text), '[]'::jsonb)
      INTO work_count, work
    FROM (SELECT * FROM editorial.list_current_public_person_work(candidate.resource_id)
          ORDER BY resource_kind, resource_id LIMIT 501) w;
    IF work_count > 500 OR total_work + work_count > 10000 THEN
      RAISE EXCEPTION 'SEO public work evidence budget exceeded';
    END IF;
    IF work_count = 0 THEN CONTINUE; END IF;
    total_work := total_work + work_count;
    person_count := person_count + 1;
    -- Only an aggregate digest leaves this function. No per-person digest.
    person_material := person_material || encode(extensions.digest(
      convert_to(jsonb_build_object('person',person,'work',work)::text,'UTF8'),'sha256'),'hex') || E'\n';
  END LOOP;

  -- Reuse the deployed public Playlist reader (which applies governed Media
  -- delivery and Safety containment). Its maximum page size is 50.
  LOOP
    page_count := 0;
    FOR playlist IN
      SELECT * FROM public.list_public_playlists(50,before_at,before_id)
      ORDER BY published_at DESC, snapshot_id DESC
    LOOP
      IF playlist.published_at IS NULL OR playlist.snapshot_id IS NULL
          OR playlist.version_id IS NULL
          OR (before_at IS NOT NULL AND (playlist.published_at,playlist.snapshot_id) >= (before_at,before_id)) THEN
        RAISE EXCEPTION 'SEO Playlist pagination authority divergence';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM editorial.resources r
        WHERE r.id = playlist.resource_id AND r.resource_kind = 'playlist'
          AND r.visibility = 'public' AND r.lifecycle_state = 'published'
          AND r.current_published_version_id = playlist.version_id) THEN
        RAISE EXCEPTION 'SEO Playlist public eligibility divergence';
      END IF;
      page_count := page_count + 1;
      playlist_count := playlist_count + 1;
      IF playlist_count > 500 THEN RAISE EXCEPTION 'SEO Playlist evidence budget exceeded'; END IF;
      version_ids := array_append(version_ids,playlist.version_id);
      playlist_material := playlist_material || encode(extensions.digest(
        convert_to(to_jsonb(playlist)::text,'UTF8'),'sha256'),'hex') || E'\n';
      before_at := playlist.published_at;
      before_id := playlist.snapshot_id;
    END LOOP;
    EXIT WHEN page_count < 50;
  END LOOP;

  -- The Media resolver uses now(), not a row mutation, to evaluate a scheduled
  -- embargo. This deadline is conservative; unrelated assets are excluded.
  SELECT min(g.embargo_until) INTO next_embargo
  FROM editorial.playlist_versions v
  JOIN media.assets a ON a.id = v.cover_asset_id
  JOIN media.asset_governance_versions g ON g.id = a.current_governance_version_id
  WHERE v.id = ANY(version_ids) AND g.embargo_state = 'scheduled'
    AND g.embargo_until > observed_at;
  valid_until := least(observed_at + interval '15 minutes',
                       coalesce(next_embargo,observed_at + interval '15 minutes'));
  IF clock_timestamp() >= valid_until THEN
    RAISE EXCEPTION 'SEO evidence validity window expired during capture';
  END IF;
  RETURN jsonb_build_object(
    'protocol','wk-seo-publication-evidence-v1',
    'observedAt',to_char(observed_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'validUntil',to_char(valid_until AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'people',jsonb_build_object('count',person_count,'digest',encode(extensions.digest(convert_to(person_material,'UTF8'),'sha256'),'hex')),
    'playlists',jsonb_build_object('count',playlist_count,'digest',encode(extensions.digest(convert_to(playlist_material,'UTF8'),'sha256'),'hex')),
    'publicationActivationAuthority',false);
EXCEPTION WHEN insufficient_privilege OR read_only_sql_transaction THEN
  RAISE;
WHEN OTHERS THEN
  -- Do not leak resolver details, record IDs, URLs, or private values on failure.
  RAISE EXCEPTION USING ERRCODE = '55000', MESSAGE = 'SEO governed evidence unavailable; publication hold';
END;
$function$;
ALTER FUNCTION editorial.seo_governed_publication_evidence_v1() OWNER TO postgres;
REVOKE ALL ON FUNCTION editorial.seo_governed_publication_evidence_v1() FROM PUBLIC, anon, authenticated, service_role;
-- Local/disposable replay may not have the managed Production-only role.
-- Missing role means no execution grant, never a fallback to a broader role.
DO $grant$
BEGIN
  IF to_regrole('supabase_read_only_user') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION editorial.seo_governed_publication_evidence_v1() TO supabase_read_only_user;
  END IF;
END;
$grant$;
