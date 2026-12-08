-- Exact rollback-proven recording draft authority; no runtime grants.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
SET LOCAL timezone='UTC';
-- Candidate only. No execution grants. All historical rehearsal writes roll back.
CREATE FUNCTION platform_private.charts2_stage_recording_draft_v2(p_freeze_id uuid,p_input_sha256 text,p_ranking_sha256 text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC'
AS $stage$
DECLARE f platform_private.charts2_private_freezes_v1%rowtype; m jsonb; v_id text; v_date date; v_rows integer; v_marker text; v_actor uuid:=auth.uid();
BEGIN
 IF v_actor IS NULL OR NOT coalesce(public.current_user_has_capability('manage_charts'),false) THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_stage_actor_denied';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('charts2-recording-stage-v2',0));
 LOCK TABLE public.registry_tracks IN SHARE MODE;
 SELECT * INTO f FROM platform_private.charts2_private_freezes_v1 WHERE id=p_freeze_id;
 IF NOT FOUND OR f.lifecycle IS DISTINCT FROM 'frozen_private' OR f.can_publish IS DISTINCT FROM false
 OR f.methodology_version IS DISTINCT FROM 'consumption_led_cultural_presence_v1'
 OR f.scoring_policy_version IS DISTINCT FROM 'charts2-private-ordinal-determination-v2'
 OR f.input_sha256 IS DISTINCT FROM p_input_sha256 OR f.ranking_sha256 IS DISTINCT FROM p_ranking_sha256
 OR encode(extensions.digest(f.closure_manifest::text,'sha256'),'hex') IS DISTINCT FROM p_input_sha256
 OR encode(extensions.digest(f.ranking::text,'sha256'),'hex') IS DISTINCT FROM p_ranking_sha256
 THEN RAISE EXCEPTION 'charts2_stage_freeze_invalid'; END IF;
 m:=f.closure_manifest;
 IF m->>'closure_policy_version' IS DISTINCT FROM 'charts2-governed-editorial-closure-v1'
 OR m->'ranking' IS DISTINCT FROM f.ranking OR m->'source_receipts' IS DISTINCT FROM f.source_receipts
 OR jsonb_array_length(f.ranking) IS DISTINCT FROM 100 OR jsonb_array_length(f.source_receipts) IS DISTINCT FROM 5
 OR m#>'{disclosure,conflicts}' IS DISTINCT FROM '0'::jsonb OR m->'can_publish' IS DISTINCT FROM 'false'::jsonb
 THEN RAISE EXCEPTION 'charts2_stage_manifest_invalid'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.wk_chart_programs_v2 WHERE id='top100' AND public_slug='top100' AND series_slug='top100' AND market_slug='KE' AND chart_size=100)
 THEN RAISE EXCEPTION 'charts2_stage_programme_invalid'; END IF;
 SELECT max(((r->>'observed_at')::timestamptz AT TIME ZONE 'Africa/Nairobi')::date) INTO v_date FROM jsonb_array_elements(f.source_receipts) x(r);
 IF v_date IS NULL THEN RAISE EXCEPTION 'charts2_stage_dates_invalid'; END IF;
 v_id:='charts2-recording-'||f.id::text;
 -- Lock actual target relations so legacy writers cannot race the draft proof.
 LOCK TABLE public.wk_chart_editions_v2,public.wk_chart_entries_v2,public.wk_chart_source_coverage_v2 IN SHARE ROW EXCLUSIVE MODE;
 IF EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 WHERE id=v_id) THEN
   PERFORM platform_private.charts2_assert_recording_draft_v2(v_id);
   RETURN v_id;
 END IF;
 IF EXISTS(SELECT 1 FROM public.wk_chart_entries_v2 WHERE edition_id=v_id) OR EXISTS(SELECT 1 FROM public.wk_chart_source_coverage_v2 WHERE edition_id=v_id)
 OR EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 WHERE program_id='top100' AND (edition_date=v_date OR edition_slug=v_id)) THEN RAISE EXCEPTION 'charts2_stage_target_conflict'; END IF;
 v_marker:=current_setting('wakilisha.charts2_stage_id',true);
 PERFORM set_config('wakilisha.charts2_stage_id',v_id,true);
 INSERT INTO public.wk_chart_editions_v2(id,program_id,edition_slug,edition_label,edition_date,entry_count,status,methodology_version,eligibility_policy_version,scoring_policy_version,chart_size,rule_set_snapshot)
 VALUES(v_id,'top100',v_id,'Kenya Top 100 private rehearsal',v_date,100,'draft',f.methodology_version,'charts2-editorial-eligibility-v1',f.scoring_policy_version,100,
 jsonb_build_object('contract','charts2-recording-draft/v2','freeze_id',f.id,'input_sha256',f.input_sha256,'ranking_sha256',f.ranking_sha256,'closure_policy_version',m->>'closure_policy_version','artist_origin_policy','informational_non_blocking','can_publish',false));
 INSERT INTO public.wk_chart_entries_v2(id,edition_id,rank,track_title,artist_name,canonical_track_id,track_slug,source_count,source_score,total_score,methodology_version,scoring_policy_version,eligibility_policy_version)
 SELECT v_id||'-'||lpad((r->>'position'),3,'0'),v_id,(r->>'position')::int,
  (SELECT a->>'value' FROM jsonb_array_elements(r#>'{recording,assertions}') x(a) WHERE a->>'field'='title'),
  (SELECT a->>'value' FROM jsonb_array_elements(r#>'{recording,assertions}') x(a) WHERE a->>'field'='artist_display'),
  r->>'track_id',t.slug,(r->>'source_count')::int,(r->>'score_units')::numeric/200,(r->>'score_units')::numeric/200,
  f.methodology_version,f.scoring_policy_version,'charts2-editorial-eligibility-v1'
 FROM jsonb_array_elements(f.ranking) x(r) LEFT JOIN public.registry_tracks t ON t.id::text=r->>'track_id' AND t.status='active';
 GET DIAGNOSTICS v_rows=ROW_COUNT;
 IF v_rows<>100 THEN RAISE EXCEPTION 'charts2_stage_entry_count_invalid'; END IF;
 INSERT INTO public.wk_chart_source_coverage_v2(id,edition_id,source_name,source_count,coverage_status,coverage_payload)
 SELECT v_id||'-'||(r->>'source_key'),v_id,r->>'source_key',(o->>'observed_depth')::int,'succeeded',
 jsonb_build_object('weight_points',m#>'{methodology,rule_set,weights}'->(r->>'source_key'),'expected_depth',o->'expected_depth','observed_depth',o->'observed_depth','observed_at',r->'observed_at','provider_week_ending_date',r->'provider_week_ending_date','provider_updated_at',r->'provider_updated_at','native_period_authority',r->'native_period_authority','resolved',s->'resolved','excluded',s->'excluded','unresolved',s->'unresolved')
 FROM jsonb_array_elements(f.source_receipts) a(r) JOIN LATERAL jsonb_array_elements(m->'receipts') b(o) ON o->>'id'=r->>'receipt_id' JOIN LATERAL jsonb_array_elements(m#>'{disclosure,sources}') c(s) ON s->>'source_key'=r->>'source_key';
 GET DIAGNOSTICS v_rows=ROW_COUNT;
 IF v_rows<>5 THEN RAISE EXCEPTION 'charts2_stage_coverage_count_invalid'; END IF;
 PERFORM platform_private.charts2_assert_recording_draft_v2(v_id);
 PERFORM set_config('wakilisha.charts2_stage_id',coalesce(v_marker,''),true);
 RETURN v_id;
END $stage$;
REVOKE ALL ON FUNCTION platform_private.charts2_stage_recording_draft_v2(uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION platform_private.charts2_assert_recording_draft_v2(p_id text)
RETURNS void LANGUAGE plpgsql STABLE SET search_path='' SET timezone='UTC'
AS $assert$
DECLARE e public.wk_chart_editions_v2%rowtype; f platform_private.charts2_private_freezes_v1%rowtype; m jsonb;
BEGIN
 SELECT * INTO STRICT e FROM public.wk_chart_editions_v2 WHERE id=p_id;
 SELECT * INTO STRICT f FROM platform_private.charts2_private_freezes_v1 WHERE id=(e.rule_set_snapshot->>'freeze_id')::uuid;
 m:=f.closure_manifest;
 IF p_id IS DISTINCT FROM 'charts2-recording-'||f.id::text OR e.program_id IS DISTINCT FROM 'top100' OR e.status IS DISTINCT FROM 'draft'
 OR e.entry_count IS DISTINCT FROM 100 OR e.chart_size IS DISTINCT FROM 100 OR e.methodology_version IS DISTINCT FROM f.methodology_version OR e.scoring_policy_version IS DISTINCT FROM f.scoring_policy_version
 OR e.edition_slug IS DISTINCT FROM p_id OR e.edition_label IS DISTINCT FROM 'Kenya Top 100 private rehearsal' OR e.eligibility_policy_version IS DISTINCT FROM 'charts2-editorial-eligibility-v1'
 OR e.edition_date IS DISTINCT FROM (SELECT max(((r->>'observed_at')::timestamptz AT TIME ZONE 'Africa/Nairobi')::date) FROM jsonb_array_elements(f.source_receipts) x(r))
 OR e.period_start IS NOT NULL OR e.period_end IS NOT NULL OR e.published_at IS NOT NULL OR e.published_by IS NOT NULL
 OR e.rule_set_snapshot IS DISTINCT FROM jsonb_build_object('contract','charts2-recording-draft/v2','freeze_id',f.id,'input_sha256',f.input_sha256,'ranking_sha256',f.ranking_sha256,'closure_policy_version',m->>'closure_policy_version','artist_origin_policy','informational_non_blocking','can_publish',false)
 OR (SELECT count(*) FROM public.wk_chart_entries_v2 WHERE edition_id=p_id)<>100
 OR (SELECT count(*) FROM public.wk_chart_source_coverage_v2 WHERE edition_id=p_id)<>5
 THEN RAISE EXCEPTION 'charts2_draft_header_invalid'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(f.ranking) x(r)
 LEFT JOIN public.wk_chart_entries_v2 t ON t.edition_id=p_id AND t.rank=(r->>'position')::int
 LEFT JOIN public.registry_tracks rt ON rt.id::text=r->>'track_id' AND rt.status='active'
 WHERE t.id IS DISTINCT FROM p_id||'-'||lpad(r->>'position',3,'0')
 OR t.track_title IS DISTINCT FROM (SELECT a->>'value' FROM jsonb_array_elements(r#>'{recording,assertions}') x(a) WHERE a->>'field'='title')
 OR t.artist_name IS DISTINCT FROM (SELECT a->>'value' FROM jsonb_array_elements(r#>'{recording,assertions}') x(a) WHERE a->>'field'='artist_display')
 OR nullif(btrim(t.track_title),'') IS NULL OR nullif(btrim(t.artist_name),'') IS NULL
 OR t.canonical_track_id IS DISTINCT FROM r->>'track_id' OR (r->>'track_id' IS NOT NULL AND rt.id IS NULL)
 OR t.track_slug IS DISTINCT FROM rt.slug OR t.artist_slug IS NOT NULL OR t.canonical_artist_id IS NOT NULL OR t.canonical_release_id IS NOT NULL
 OR t.total_score IS DISTINCT FROM (r->>'score_units')::numeric/200 OR t.source_score IS DISTINCT FROM t.total_score OR t.source_count IS DISTINCT FROM (r->>'source_count')::int
 OR t.previous_rank IS NOT NULL OR t.movement IS NOT NULL OR t.source_payload IS DISTINCT FROM '{}'::jsonb OR t.source_urls_seen IS DISTINCT FROM '[]'::jsonb
 OR t.methodology_version IS DISTINCT FROM f.methodology_version OR t.scoring_policy_version IS DISTINCT FROM f.scoring_policy_version OR t.eligibility_policy_version IS DISTINCT FROM 'charts2-editorial-eligibility-v1')
 OR (SELECT count(DISTINCT rank) FROM public.wk_chart_entries_v2 WHERE edition_id=p_id)<>100
 THEN RAISE EXCEPTION 'charts2_draft_rank_projection_invalid'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements(f.source_receipts) a(r)
 JOIN LATERAL jsonb_array_elements(m->'receipts') b(o) ON o->>'id'=r->>'receipt_id'
 JOIN LATERAL jsonb_array_elements(m#>'{disclosure,sources}') c(s) ON s->>'source_key'=r->>'source_key'
 LEFT JOIN public.wk_chart_source_coverage_v2 t ON t.edition_id=p_id AND t.source_name=r->>'source_key'
 WHERE t.id IS DISTINCT FROM p_id||'-'||(r->>'source_key') OR t.coverage_status IS DISTINCT FROM 'succeeded' OR t.source_count IS DISTINCT FROM (o->>'observed_depth')::int
 OR t.coverage_payload IS DISTINCT FROM jsonb_build_object('weight_points',m#>'{methodology,rule_set,weights}'->(r->>'source_key'),'expected_depth',o->'expected_depth','observed_depth',o->'observed_depth','observed_at',r->'observed_at','provider_week_ending_date',r->'provider_week_ending_date','provider_updated_at',r->'provider_updated_at','native_period_authority',r->'native_period_authority','resolved',s->'resolved','excluded',s->'excluded','unresolved',s->'unresolved'))
 OR (SELECT count(DISTINCT source_name) FROM public.wk_chart_source_coverage_v2 WHERE edition_id=p_id)<>5
 THEN RAISE EXCEPTION 'charts2_draft_coverage_invalid'; END IF;
END $assert$;
REVOKE ALL ON FUNCTION platform_private.charts2_assert_recording_draft_v2(text) FROM PUBLIC,anon,authenticated,service_role;

-- Invoker trigger: an ordinary API role cannot self-authorize even by setting a GUC.
-- All prospective top100 inserts and status transitions stay closed in this slice.
CREATE FUNCTION platform_private.charts2_recording_draft_guard_v2()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $guard$
DECLARE v_old text; v_new text; v_governed boolean; v_top boolean; v_id text;
BEGIN
 IF TG_TABLE_NAME='wk_chart_editions_v2' THEN
  IF TG_OP<>'INSERT' THEN v_old:=OLD.id; END IF;
  IF TG_OP<>'DELETE' THEN v_new:=NEW.id; END IF;
  IF TG_OP='INSERT' THEN
   IF NEW.program_id='top100' OR coalesce(v_new LIKE 'charts2-recording-%',false) THEN
    IF current_user<>'postgres' OR NEW.status IS DISTINCT FROM 'draft' OR NEW.program_id IS DISTINCT FROM 'top100' OR coalesce(v_new LIKE 'charts2-recording-%',false) IS NOT TRUE OR current_setting('wakilisha.charts2_stage_id',true) IS DISTINCT FROM v_new
    THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_draft_direct_write_denied'; END IF;
   END IF;
  ELSIF TG_OP='UPDATE' THEN
   IF coalesce(v_old LIKE 'charts2-recording-%',false) OR coalesce(v_new LIKE 'charts2-recording-%',false)
    OR ((OLD.program_id='top100' OR NEW.program_id='top100') AND (NEW.program_id IS DISTINCT FROM OLD.program_id OR NEW.status IS DISTINCT FROM OLD.status AND NEW.status='published'))
    THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_draft_direct_write_denied'; END IF;
  ELSIF coalesce(v_old LIKE 'charts2-recording-%',false) THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_draft_direct_write_denied';
  END IF;
 ELSE
  IF TG_OP<>'INSERT' THEN v_old:=OLD.edition_id; END IF;
  IF TG_OP<>'DELETE' THEN v_new:=NEW.edition_id; END IF;
  v_governed:=coalesce(v_old LIKE 'charts2-recording-%',false) OR coalesce(v_new LIKE 'charts2-recording-%',false);
  IF v_governed THEN
   IF TG_OP<>'INSERT' OR current_user<>'postgres' OR current_setting('wakilisha.charts2_stage_id',true) IS DISTINCT FROM v_new
     OR NOT EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 WHERE id=v_new AND program_id='top100' AND status='draft' AND scoring_policy_version='charts2-private-ordinal-determination-v2')
   THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_draft_direct_write_denied'; END IF;
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION platform_private.charts2_recording_draft_guard_v2() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER charts2_recording_draft_guard_v2 BEFORE INSERT OR UPDATE OR DELETE ON public.wk_chart_editions_v2 FOR EACH ROW EXECUTE FUNCTION platform_private.charts2_recording_draft_guard_v2();
CREATE TRIGGER charts2_recording_draft_guard_v2 BEFORE INSERT OR UPDATE OR DELETE ON public.wk_chart_entries_v2 FOR EACH ROW EXECUTE FUNCTION platform_private.charts2_recording_draft_guard_v2();
CREATE TRIGGER charts2_recording_draft_guard_v2 BEFORE INSERT OR UPDATE OR DELETE ON public.wk_chart_source_coverage_v2 FOR EACH ROW EXECUTE FUNCTION platform_private.charts2_recording_draft_guard_v2();

CREATE OR REPLACE FUNCTION public.wk_chart_entries_apply_artist_alias()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_source_slug text;
  v_resolved record;
begin
  -- Recording-aware drafts retain their exact frozen artist display.
  if exists (select 1 from public.wk_chart_editions_v2 e where e.id=new.edition_id and e.program_id='top100' and e.scoring_policy_version='charts2-private-ordinal-determination-v2') then
    new.artist_slug := null;
    return new;
  end if;
  v_source_slug := public.wk_slugify_text(
    coalesce(
      nullif(new.artist_slug, ''),
      split_part(coalesce(new.artist_name, ''), ',', 1)
    )
  );

  if v_source_slug = '' then
    return new;
  end if;

  new.artist_slug := v_source_slug;

  select *
  into v_resolved
  from public.registry_resolve_artist_slug_for_public(v_source_slug)
  limit 1;

  if v_resolved.canonical_slug is not null then
    new.artist_slug := v_resolved.canonical_slug;
  end if;

  return new;
end;
$function$;

COMMIT;
