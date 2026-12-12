-- Governed SEO public resolver projection. No table writes or public grants.
CREATE FUNCTION editorial.seo_governed_public_rows_v1()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog
SET TimeZone = 'UTC'
AS $function$
DECLARE
  candidate record;
  playlist record;
  person jsonb;
  org jsonb;
  chart jsonb;
  chart_entries jsonb;
  charts jsonb := '[]'::jsonb;
  chart_count integer := 0;
  people jsonb := '[]'::jsonb;
  organizations jsonb := '[]'::jsonb;
  playlists jsonb := '[]'::jsonb;
  person_candidates integer := 0;
  org_candidates integer := 0;
  playlist_count integer := 0;
  page_count integer;
  before_at timestamptz := NULL;
  before_id uuid := NULL;
BEGIN
  IF NOT (current_setting('role', true) = 'supabase_read_only_user'
      OR (current_setting('role', true) = 'none' AND session_user = 'supabase_read_only_user')) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'SEO projection requires the dedicated source reader';
  END IF;
  IF current_setting('transaction_read_only') <> 'on'
      OR current_setting('transaction_isolation') NOT IN ('repeatable read','serializable') THEN
    RAISE EXCEPTION USING ERRCODE = '25006', MESSAGE = 'SEO projection requires a read-only repeatable snapshot';
  END IF;
  FOR candidate IN
    SELECT resource_id, canonical_path, updated_at FROM public.wk_resource_index
    WHERE resource_kind='person' AND visibility='public' AND lifecycle_state='active'
      AND canonical_path ~ '^/people/[^/]+$'
    ORDER BY resource_id, canonical_path LIMIT 501
  LOOP
    person_candidates := person_candidates + 1;
    IF person_candidates>500 THEN RAISE EXCEPTION 'SEO Person projection budget exceeded'; END IF;
    person := public.get_public_person(candidate.canonical_path);
    IF person IS NULL THEN CONTINUE; END IF;
    IF person->>'person_id' IS DISTINCT FROM candidate.resource_id::text
       OR person->>'canonical_path' IS DISTINCT FROM candidate.canonical_path
       OR person ? 'redirect_to' THEN RAISE EXCEPTION 'SEO Person canonical identity divergence'; END IF;
    IF NOT EXISTS (SELECT 1 FROM editorial.list_current_public_person_work(candidate.resource_id) LIMIT 1) THEN CONTINUE; END IF;
    people := people || jsonb_build_array(jsonb_build_object(
      'person_id',candidate.resource_id,'resource_id',candidate.resource_id,
      'canonical_path',candidate.canonical_path,'updated_at',candidate.updated_at,
      'display_name',person->>'display_name','bio',person->>'bio',
      'description',person->>'description','avatar_url',person->>'avatar_url','cover_url',person->>'cover_url'));
  END LOOP;
  FOR candidate IN
    SELECT DISTINCT author_organization_id, author_organization_path
    FROM public.list_public_article_author_organization_paths(NULL)
    WHERE author_organization_id IS NOT NULL AND author_organization_path ~ '^/organizations/[^/]+$'
    ORDER BY author_organization_id, author_organization_path LIMIT 501
  LOOP
    org_candidates := org_candidates + 1;
    IF org_candidates>500 THEN RAISE EXCEPTION 'SEO Organization projection budget exceeded'; END IF;
    org := public.get_public_organization(split_part(candidate.author_organization_path,'/',3));
    IF org IS NULL THEN CONTINUE; END IF;
    IF org->>'organization_id' IS DISTINCT FROM candidate.author_organization_id::text
       OR org ? 'redirect_to' THEN RAISE EXCEPTION 'SEO Organization canonical identity divergence'; END IF;
    IF NOT EXISTS (SELECT 1 FROM public.list_public_organization_work(candidate.author_organization_id,1,NULL,NULL)) THEN CONTINUE; END IF;
    organizations := organizations || jsonb_build_array(jsonb_build_object(
      'organization_id',candidate.author_organization_id,'resource_id',candidate.author_organization_id,
      'canonical_path',candidate.author_organization_path,'display_name',org->>'display_name',
      'description',org->>'description','logo_url',org->>'logo_url','cover_url',org->>'cover_url'));
  END LOOP;
  LOOP
    page_count:=0;
    FOR playlist IN SELECT * FROM public.list_public_playlists(50,before_at,before_id)
      ORDER BY published_at DESC,snapshot_id DESC
    LOOP
      IF playlist.published_at IS NULL OR playlist.snapshot_id IS NULL OR playlist.version_id IS NULL
         OR (before_at IS NOT NULL AND (playlist.published_at,playlist.snapshot_id)>=(before_at,before_id))
         THEN RAISE EXCEPTION 'SEO Playlist pagination divergence'; END IF;
      IF NOT EXISTS (SELECT 1 FROM editorial.resources r WHERE r.id=playlist.resource_id
        AND r.resource_kind='playlist' AND r.visibility='public' AND r.lifecycle_state='published'
        AND r.current_published_version_id=playlist.version_id) THEN RAISE EXCEPTION 'SEO Playlist authority divergence'; END IF;
      page_count:=page_count+1; playlist_count:=playlist_count+1;
      IF playlist_count>500 THEN RAISE EXCEPTION 'SEO Playlist projection budget exceeded'; END IF;
      playlists:=playlists || jsonb_build_array(jsonb_build_object(
        'resource_id',playlist.resource_id,'playlist_id',playlist.playlist_id,
        'snapshot_id',playlist.snapshot_id,'version_id',playlist.version_id,'slug',playlist.slug,
        'title',playlist.title,'description',playlist.description,'curator_label',playlist.curator_label,
        'cover_url',playlist.cover_url,'item_count',playlist.item_count,'published_at',playlist.published_at,
        'first_published_at',playlist.first_published_at));
      before_at:=playlist.published_at; before_id:=playlist.snapshot_id;
    END LOOP;
    EXIT WHEN page_count<50;
  END LOOP;
  FOR candidate IN SELECT id,edition_date,entry_count FROM public.wk_chart_editions_v2
    WHERE program_id='top100' AND status='published' AND id LIKE 'charts2-recording-%'
    ORDER BY id LIMIT 501
  LOOP
    chart_count:=chart_count+1;
    IF chart_count>500 THEN RAISE EXCEPTION 'SEO Chart projection budget exceeded'; END IF;
    chart:=public.charts2_public_recording_projection_v2(candidate.id);
    IF chart IS NULL OR chart#>>'{edition,date}' IS DISTINCT FROM candidate.edition_date::text
      OR jsonb_typeof(chart->'entries') IS DISTINCT FROM 'array'
      OR jsonb_array_length(chart->'entries')<>100 OR candidate.entry_count<>100
      THEN RAISE EXCEPTION 'SEO Chart public projection divergence'; END IF;
    SELECT jsonb_agg(jsonb_build_object('rank',e->'rank','trackTitle',e->'trackTitle',
      'trackSlug',e->'trackSlug','canonicalTrackId',e->'canonicalTrackId',
      'artistNames',e->'artistNames','artistSlugs',e->'artistSlugs','artworkUrl',e->'artworkUrl')
      ORDER BY (e->>'rank')::int) INTO chart_entries FROM jsonb_array_elements(chart->'entries') e;
    IF (SELECT count(DISTINCT (e->>'rank')::int) FROM jsonb_array_elements(chart_entries)e WHERE (e->>'rank')::int BETWEEN 1 AND 100)<>100
      THEN RAISE EXCEPTION 'SEO Chart rank divergence'; END IF;
    charts:=charts||jsonb_build_array(jsonb_build_object('id',candidate.id,'date',candidate.edition_date,'entries',chart_entries));
  END LOOP;
  RETURN jsonb_build_object('protocol','wk-seo-public-rows-v1','people',people,
    'organizations',organizations,'playlists',playlists,'charts',charts,'publicationActivationAuthority',false);
EXCEPTION WHEN insufficient_privilege OR read_only_sql_transaction THEN RAISE;
WHEN OTHERS THEN RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='SEO public projection unavailable; publication hold';
END;
$function$;
ALTER FUNCTION editorial.seo_governed_public_rows_v1() OWNER TO postgres;
REVOKE ALL ON FUNCTION editorial.seo_governed_public_rows_v1() FROM PUBLIC,anon,authenticated,service_role;
DO $grant$ BEGIN
  IF to_regrole('supabase_read_only_user') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION editorial.seo_governed_public_rows_v1() TO supabase_read_only_user;
  END IF;
END $grant$;
