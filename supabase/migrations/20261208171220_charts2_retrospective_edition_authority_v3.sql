BEGIN;
SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='120s';

CREATE FUNCTION platform_private.charts2_assert_retrospective_release_v3(p_freeze uuid,p_date date,p_now timestamptz)
RETURNS void LANGUAGE plpgsql STABLE SET search_path='' SET timezone='UTC' AS $history$
DECLARE f platform_private.charts2_private_freezes_v1%rowtype;
 capture_at timestamptz; capture_day date; r jsonb; observed timestamptz; updated timestamptz; native_day date; n int:=0; eid text;
BEGIN
 SELECT * INTO STRICT f FROM platform_private.charts2_private_freezes_v1 WHERE id=p_freeze;
 eid:=platform_private.charts2_public_edition_id_v2(f.id);
 IF p_now IS NULL OR p_date IS NULL OR f.frozen_at>p_now OR f.lifecycle IS DISTINCT FROM 'frozen_private' OR f.can_publish IS DISTINCT FROM false
 OR f.scoring_policy_version IS DISTINCT FROM 'charts2-private-ordinal-determination-v2'
 OR f.methodology_version IS DISTINCT FROM 'consumption_led_cultural_presence_v1'
 OR jsonb_array_length(f.source_receipts) IS DISTINCT FROM 5
 OR (SELECT array_agg(v->>'source_key' ORDER BY v->>'source_key') FROM jsonb_array_elements(f.source_receipts) x(v)) IS DISTINCT FROM ARRAY['apple_ke','audiomack_ke','mdundo_ke','shazam_ke','youtube_ke']::text[]
 THEN RAISE EXCEPTION 'charts2_retrospective_freeze_invalid'; END IF;
 SELECT max((v->>'observed_at')::timestamptz) INTO capture_at FROM jsonb_array_elements(f.source_receipts) x(v);
 capture_day:=(capture_at AT TIME ZONE 'Africa/Nairobi')::date;
 -- A retrospective editorial edition date is not a provider period. Bound the
 -- designation to seven days after the evidence capture; no future/backfilled evidence.
 IF capture_at IS NULL OR p_date<capture_day OR p_date>capture_day+7 OR p_date>(p_now AT TIME ZONE 'Africa/Nairobi')::date
 OR NOT EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 e WHERE e.program_id='top100' AND e.status='published' AND e.edition_date>p_date AND e.id<>eid)
 OR EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 e WHERE e.program_id='top100' AND e.edition_date=p_date AND e.id<>eid)
 THEN RAISE EXCEPTION 'charts2_retrospective_date_invalid'; END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(f.source_receipts) LOOP
  observed:=(r->>'observed_at')::timestamptz; updated:=(r->>'provider_updated_at')::timestamptz; native_day:=(r->>'provider_week_ending_date')::date;
  IF observed IS NULL OR observed>f.frozen_at OR observed>p_now OR observed<capture_at-interval '7 days' THEN RAISE EXCEPTION 'charts2_retrospective_capture_invalid'; END IF;
  IF updated IS NOT NULL AND (updated>observed OR updated<capture_at-interval '7 days') THEN RAISE EXCEPTION 'charts2_retrospective_provider_update_invalid'; END IF;
  IF native_day IS NOT NULL AND (native_day>(observed AT TIME ZONE 'UTC')::date OR native_day<(capture_at AT TIME ZONE 'UTC')::date-7) THEN RAISE EXCEPTION 'charts2_retrospective_native_period_invalid'; END IF;
  IF r->>'source_key'='youtube_ke' THEN
   n:=n+1;
   IF native_day IS NULL OR extract(isodow from native_day)<>4 OR observed<((native_day+1)::timestamp AT TIME ZONE 'UTC') THEN RAISE EXCEPTION 'charts2_retrospective_native_period_invalid'; END IF;
  END IF;
 END LOOP;
 IF n<>1 THEN RAISE EXCEPTION 'charts2_retrospective_native_period_invalid'; END IF;
 -- Every other governed release (including withdrawn) must be backed by its freeze.
 IF EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 e LEFT JOIN platform_private.charts2_private_freezes_v1 z ON e.id=platform_private.charts2_public_edition_id_v2(z.id)
 WHERE e.program_id='top100' AND e.id<>eid AND e.status IN ('published','withdrawn') AND e.scoring_policy_version='charts2-private-ordinal-determination-v2' AND z.id IS NULL)
 THEN RAISE EXCEPTION 'charts2_retrospective_history_invalid'; END IF;
 -- Enforce strict chronology on either side. No receipt reuse, even after withdrawal.
 IF EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 e JOIN platform_private.charts2_private_freezes_v1 z ON e.id=platform_private.charts2_public_edition_id_v2(z.id)
 CROSS JOIN LATERAL jsonb_array_elements(z.source_receipts) a(v) CROSS JOIN LATERAL jsonb_array_elements(f.source_receipts) b(w)
 WHERE e.program_id='top100' AND e.id<>eid AND e.status IN ('published','withdrawn') AND e.scoring_policy_version='charts2-private-ordinal-determination-v2'
 AND (v->>'receipt_id'=w->>'receipt_id' OR (v->>'source_key'=w->>'source_key' AND (
   (CASE WHEN e.edition_date<p_date THEN (v->>'observed_at')::timestamptz >= (w->>'observed_at')::timestamptz ELSE (v->>'observed_at')::timestamptz <= (w->>'observed_at')::timestamptz END)
   OR (v->>'provider_updated_at' IS NOT NULL AND w->>'provider_updated_at' IS NOT NULL AND (CASE WHEN e.edition_date<p_date THEN (v->>'provider_updated_at')::timestamptz >= (w->>'provider_updated_at')::timestamptz ELSE (v->>'provider_updated_at')::timestamptz <= (w->>'provider_updated_at')::timestamptz END))
   OR (v->>'provider_week_ending_date' IS NOT NULL AND w->>'provider_week_ending_date' IS NOT NULL AND (CASE WHEN e.edition_date<p_date THEN (v->>'provider_week_ending_date')::date >= (w->>'provider_week_ending_date')::date ELSE (v->>'provider_week_ending_date')::date <= (w->>'provider_week_ending_date')::date END))
 )))) THEN RAISE EXCEPTION 'charts2_retrospective_receipt_chronology_invalid'; END IF;
END $history$;
REVOKE ALL ON FUNCTION platform_private.charts2_assert_retrospective_release_v3(uuid,date,timestamptz) FROM PUBLIC,anon,authenticated,service_role;


CREATE FUNCTION platform_private.charts2_stage_recording_draft_core_v3(p_freeze_id uuid,p_input_sha256 text,p_ranking_sha256 text,p_historical_date date)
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
 IF p_historical_date IS NOT NULL THEN
   PERFORM platform_private.charts2_assert_retrospective_release_v3(f.id,p_historical_date,clock_timestamp());
   v_date:=p_historical_date;
 END IF;
 v_id:=platform_private.charts2_public_edition_id_v2(f.id);
 -- Lock actual target relations so legacy writers cannot race the draft proof.
 LOCK TABLE public.wk_chart_editions_v2,public.wk_chart_entries_v2,public.wk_chart_source_coverage_v2 IN SHARE ROW EXCLUSIVE MODE;
 IF EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 WHERE id=v_id) THEN
   PERFORM platform_private.charts2_assert_recording_draft_v2(v_id);
   IF NOT EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 e WHERE e.id=v_id AND e.edition_date=v_date AND coalesce(e.rule_set_snapshot->>'historical_snapshot'='true',false)=(p_historical_date IS NOT NULL)) THEN RAISE EXCEPTION 'charts2_stage_target_conflict'; END IF;
   RETURN v_id;
 END IF;
 IF EXISTS(SELECT 1 FROM public.wk_chart_entries_v2 WHERE edition_id=v_id) OR EXISTS(SELECT 1 FROM public.wk_chart_source_coverage_v2 WHERE edition_id=v_id)
 OR EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 WHERE program_id='top100' AND (edition_date=v_date OR edition_slug=v_id)) THEN RAISE EXCEPTION 'charts2_stage_target_conflict'; END IF;
 v_marker:=current_setting('wakilisha.charts2_stage_id',true);
 PERFORM set_config('wakilisha.charts2_stage_id',v_id,true);
 INSERT INTO public.wk_chart_editions_v2(id,program_id,edition_slug,edition_label,edition_date,entry_count,status,methodology_version,eligibility_policy_version,scoring_policy_version,chart_size,rule_set_snapshot)
 VALUES(v_id,'top100',v_id,'Kenya Top 100 private rehearsal',v_date,100,'draft',f.methodology_version,'charts2-editorial-eligibility-v1',f.scoring_policy_version,100,
 jsonb_build_object('contract','charts2-recording-draft/v2','closure_policy_version',m->>'closure_policy_version','artist_origin_policy','informational_non_blocking','can_publish',false) || CASE WHEN p_historical_date IS NOT NULL THEN jsonb_build_object('historical_snapshot',true) ELSE '{}'::jsonb END);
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

CREATE OR REPLACE FUNCTION platform_private.charts2_stage_recording_draft_v2(p_freeze_id uuid,p_input_sha256 text,p_ranking_sha256 text)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path='' SET timezone='UTC' AS $wrapper$
 SELECT platform_private.charts2_stage_recording_draft_core_v3(p_freeze_id,p_input_sha256,p_ranking_sha256,NULL::date);
$wrapper$;
REVOKE ALL ON FUNCTION platform_private.charts2_stage_recording_draft_core_v3(uuid,text,text,date) FROM PUBLIC,anon,authenticated,service_role;


CREATE OR REPLACE FUNCTION platform_private.charts2_assert_recording_draft_v2(p_id text)
RETURNS void LANGUAGE plpgsql STABLE SET search_path='' SET timezone='UTC'
AS $assert$
DECLARE e public.wk_chart_editions_v2%rowtype; f platform_private.charts2_private_freezes_v1%rowtype; m jsonb;
BEGIN
 SELECT * INTO STRICT e FROM public.wk_chart_editions_v2 WHERE id=p_id;
 SELECT * INTO STRICT f FROM platform_private.charts2_private_freezes_v1 WHERE platform_private.charts2_public_edition_id_v2(id)=p_id;
 m:=f.closure_manifest;
 IF encode(extensions.digest(m::text,'sha256'),'hex') IS DISTINCT FROM f.input_sha256 OR encode(extensions.digest(f.ranking::text,'sha256'),'hex') IS DISTINCT FROM f.ranking_sha256 THEN RAISE EXCEPTION 'charts2_draft_freeze_digest_invalid'; END IF;
 IF p_id IS DISTINCT FROM platform_private.charts2_public_edition_id_v2(f.id) OR e.program_id IS DISTINCT FROM 'top100' OR e.status IS DISTINCT FROM 'draft'
 OR e.entry_count IS DISTINCT FROM 100 OR e.chart_size IS DISTINCT FROM 100 OR e.methodology_version IS DISTINCT FROM f.methodology_version OR e.scoring_policy_version IS DISTINCT FROM f.scoring_policy_version
 OR e.edition_slug IS DISTINCT FROM p_id OR e.edition_label IS DISTINCT FROM 'Kenya Top 100 private rehearsal' OR e.eligibility_policy_version IS DISTINCT FROM 'charts2-editorial-eligibility-v1'
 OR (NOT coalesce(e.rule_set_snapshot->>'historical_snapshot'='true',false) AND e.edition_date IS DISTINCT FROM (SELECT max(((r->>'observed_at')::timestamptz AT TIME ZONE 'Africa/Nairobi')::date) FROM jsonb_array_elements(f.source_receipts) x(r)))
 OR e.period_start IS NOT NULL OR e.period_end IS NOT NULL OR e.published_at IS NOT NULL OR e.published_by IS NOT NULL
 OR e.rule_set_snapshot IS DISTINCT FROM (jsonb_build_object('contract','charts2-recording-draft/v2','closure_policy_version',m->>'closure_policy_version','artist_origin_policy','informational_non_blocking','can_publish',false) || CASE WHEN coalesce(e.rule_set_snapshot->>'historical_snapshot'='true',false) THEN jsonb_build_object('historical_snapshot',true) ELSE '{}'::jsonb END)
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

CREATE OR REPLACE FUNCTION platform_private.charts2_release_recording_edition_v2(p_id text,p_input text,p_ranking text,p_date date,p_action text,p_ack text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC'
AS $release$
DECLARE actor uuid:=auth.uid(); e public.wk_chart_editions_v2%rowtype; f platform_private.charts2_private_freezes_v1%rowtype; prior_marker text; changed int; expected_ack text; target text;
BEGIN
 IF actor IS NULL OR NOT coalesce(public.current_user_has_capability('publish_charts'),false) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_release_actor_denied'; END IF;
 CASE p_action WHEN 'publish' THEN expected_ack:='I approve publishing this exact Kenya Top 100 edition.'; target:='published';
 WHEN 'publish_history' THEN expected_ack:='I approve publishing this exact retrospective Kenya Top 100 edition using the disclosed historical evidence dates.'; target:='published';
 WHEN 'withdraw' THEN expected_ack:='I approve withdrawing this exact Kenya Top 100 edition.'; target:='withdrawn';
 ELSE RAISE EXCEPTION 'charts2_release_action_invalid'; END CASE;
 IF p_ack IS DISTINCT FROM expected_ack THEN RAISE EXCEPTION 'charts2_release_approval_required'; END IF;
 IF p_id IS NULL OR p_id NOT LIKE 'charts2-recording-%' OR p_date IS NULL OR NOT coalesce(p_input ~ '^[a-f0-9]{64}$',false) OR NOT coalesce(p_ranking ~ '^[a-f0-9]{64}$',false) THEN RAISE EXCEPTION 'charts2_release_request_invalid'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('charts2-recording-stage-v2',0));
 LOCK TABLE public.registry_tracks IN SHARE MODE;
 LOCK TABLE public.wk_chart_editions_v2,public.wk_chart_entries_v2,public.wk_chart_source_coverage_v2 IN SHARE ROW EXCLUSIVE MODE;
 SELECT * INTO STRICT e FROM public.wk_chart_editions_v2 WHERE id=p_id;
 SELECT * INTO STRICT f FROM platform_private.charts2_private_freezes_v1 WHERE platform_private.charts2_public_edition_id_v2(id)=p_id;
 IF e.program_id IS DISTINCT FROM 'top100' OR p_id IS DISTINCT FROM platform_private.charts2_public_edition_id_v2(f.id) OR e.edition_date IS DISTINCT FROM p_date
 OR e.scoring_policy_version IS DISTINCT FROM 'charts2-private-ordinal-determination-v2' OR e.methodology_version IS DISTINCT FROM 'consumption_led_cultural_presence_v1'
 OR f.input_sha256 IS DISTINCT FROM p_input OR f.ranking_sha256 IS DISTINCT FROM p_ranking

 OR encode(extensions.digest(f.closure_manifest::text,'sha256'),'hex') IS DISTINCT FROM p_input OR encode(extensions.digest(f.ranking::text,'sha256'),'hex') IS DISTINCT FROM p_ranking
 THEN RAISE EXCEPTION 'charts2_release_exact_candidate_required'; END IF;
 IF p_action IN ('publish','publish_history') AND coalesce(e.rule_set_snapshot->>'historical_snapshot'='true',false) IS DISTINCT FROM (p_action='publish_history') THEN RAISE EXCEPTION 'charts2_retrospective_action_required'; END IF;
 IF e.status=target THEN
   IF p_action IN ('publish','publish_history') AND e.published_by IS DISTINCT FROM actor::text THEN RAISE EXCEPTION 'charts2_release_replay_actor_conflict'; END IF;
   RETURN jsonb_build_object('id',p_id,'status',target,'idempotent',true);
 END IF;
 IF p_action IN ('publish','publish_history') THEN
   IF e.status IS DISTINCT FROM 'draft' THEN RAISE EXCEPTION 'charts2_release_transition_invalid'; END IF;
   -- First release requires the same accountable reviewer and existing Super Admin authority.
   -- A Super Admin role is not itself proof of the founder's identity or approval.
   IF NOT EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 z WHERE z.program_id='top100' AND z.id LIKE 'charts2-recording-%' AND z.status IN ('published','withdrawn'))
     AND (actor IS DISTINCT FROM f.frozen_by OR NOT EXISTS(SELECT 1 FROM public.user_role_assignments u WHERE u.user_id=actor AND u.role_key='super_admin' AND u.status='active' AND (u.expires_at IS NULL OR u.expires_at>clock_timestamp())))
   THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_inaugural_accountable_approval_required'; END IF;
   PERFORM platform_private.charts2_assert_recording_draft_v2(p_id);
   IF p_action='publish_history' THEN
    PERFORM platform_private.charts2_assert_retrospective_release_v3(f.id,p_date,clock_timestamp());
   ELSE
    PERFORM platform_private.charts2_assert_release_fresh_v2(f.id,clock_timestamp());
    IF EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 z WHERE z.program_id='top100' AND z.id<>p_id AND z.status IN ('published','withdrawn') AND z.edition_date>=p_date) THEN RAISE EXCEPTION 'charts2_release_date_conflict'; END IF;
   END IF;
 ELSE
   IF e.status IS DISTINCT FROM 'published' THEN RAISE EXCEPTION 'charts2_release_transition_invalid'; END IF;
 END IF;
 prior_marker:=current_setting('wakilisha.charts2_release_id',true);
 PERFORM set_config('wakilisha.charts2_release_id',p_id,true);
 IF p_action IN ('publish','publish_history') THEN
  UPDATE public.wk_chart_editions_v2 SET status='published',edition_label=CASE WHEN p_action='publish_history' THEN 'Kenya Top 100 — retrospective edition' ELSE 'Kenya Top 100' END,published_at=clock_timestamp(),published_by=actor::text,updated_at=clock_timestamp() WHERE id=p_id AND status='draft';
 ELSE
  UPDATE public.wk_chart_editions_v2 SET status='withdrawn',updated_at=clock_timestamp() WHERE id=p_id AND status='published';
 END IF;
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>1 THEN RAISE EXCEPTION 'charts2_release_write_conflict'; END IF;
 PERFORM set_config('wakilisha.charts2_release_id',coalesce(prior_marker,''),true);
 RETURN jsonb_build_object('id',p_id,'status',target,'idempotent',false);
END $release$;

CREATE OR REPLACE FUNCTION platform_private.charts2_recording_draft_guard_v2()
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
   IF OLD.id LIKE 'charts2-recording-%' AND NEW.id=OLD.id AND OLD.program_id='top100' AND NEW.program_id='top100'
      AND current_user='postgres' AND current_setting('wakilisha.charts2_release_id',true)=OLD.id
      AND ((OLD.status='draft' AND NEW.status='published' AND NEW.published_by=auth.uid()::text AND NEW.published_at IS NOT NULL AND NEW.edition_label=CASE WHEN OLD.rule_set_snapshot->>'historical_snapshot'='true' THEN 'Kenya Top 100 — retrospective edition' ELSE 'Kenya Top 100' END)
        OR (OLD.status='published' AND NEW.status='withdrawn' AND NEW.published_by IS NOT DISTINCT FROM OLD.published_by AND NEW.published_at IS NOT DISTINCT FROM OLD.published_at AND NEW.edition_label=OLD.edition_label))
      AND (to_jsonb(NEW)-ARRAY['status','published_at','published_by','edition_label','updated_at'])=(to_jsonb(OLD)-ARRAY['status','published_at','published_by','edition_label','updated_at'])
   THEN RETURN NEW; END IF;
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

CREATE OR REPLACE FUNCTION public.wk_chart_editions_publish_integrity_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.status = 'published'
     and old.status is distinct from new.status then
    if old.program_id='top100' and old.id like 'charts2-recording-%' and old.scoring_policy_version='charts2-private-ordinal-determination-v2' then
      if current_setting('wakilisha.charts2_release_id',true) is distinct from old.id
        or not coalesce(public.current_user_has_capability('publish_charts'),false) then
        raise exception using errcode='42501',message='charts2_release_guard_denied';
      end if;
      perform platform_private.charts2_assert_recording_draft_v2(old.id);
      if old.rule_set_snapshot->>'historical_snapshot'='true' then
        perform platform_private.charts2_assert_retrospective_release_v3((SELECT f.id FROM platform_private.charts2_private_freezes_v1 f WHERE platform_private.charts2_public_edition_id_v2(f.id)=old.id),old.edition_date,clock_timestamp());
      else
      perform platform_private.charts2_assert_release_fresh_v2((SELECT f.id FROM platform_private.charts2_private_freezes_v1 f WHERE platform_private.charts2_public_edition_id_v2(f.id)=old.id),clock_timestamp());
      end if;
    else
      perform public.chart_assert_publishable_edition(new.id);
    end if;
  end if;

  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.charts2_recording_workflow_v2(p_actor uuid,p_session uuid,p_action text,p_freeze_id uuid,p_input text,p_ranking text,p_previous uuid,p_date date,p_ack text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC'
AS $workflow$
DECLARE f platform_private.charts2_private_freezes_v1%rowtype; e public.wk_chart_editions_v2%rowtype; result jsonb; old_claims text; old_sub text; fresh boolean:=false; hold text; v_id text; audit_type text; audit_meta jsonb; audit_count integer; audit_actor uuid; old_audit text; historical_ready boolean:=false; historical_hold text; historical_day date; historical_snapshot boolean:=false;
BEGIN
 IF auth.jwt()->>'role' IS DISTINCT FROM 'service_role' OR p_actor IS NULL OR p_session IS NULL
 OR NOT EXISTS(SELECT 1 FROM auth.sessions s WHERE s.id=p_session AND s.user_id=p_actor AND (nullif(to_jsonb(s)->>'not_after','') IS NULL OR (to_jsonb(s)->>'not_after')::timestamptz>clock_timestamp()))
 THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_workflow_session_denied'; END IF;
 old_claims:=current_setting('request.jwt.claims',true); old_sub:=current_setting('request.jwt.claim.sub',true);
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',p_actor,'role','authenticated','session_id',p_session)::text,true);
 PERFORM set_config('request.jwt.claim.sub',p_actor::text,true);
 IF NOT coalesce(public.current_user_has_capability('manage_charts'),false) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_workflow_actor_denied'; END IF;
 IF p_action='read' THEN
  IF p_input IS NOT NULL OR p_ranking IS NOT NULL OR p_previous IS NOT NULL OR p_date IS NOT NULL OR p_ack IS NOT NULL THEN RAISE EXCEPTION 'charts2_workflow_request_invalid'; END IF;
  SELECT * INTO f FROM platform_private.charts2_private_freezes_v1 WHERE scoring_policy_version='charts2-private-ordinal-determination-v2' AND (p_freeze_id IS NULL OR id=p_freeze_id) ORDER BY frozen_at DESC,id DESC LIMIT 1;
  IF NOT FOUND THEN result:=jsonb_build_object('freeze',NULL,'can_publish',false);
  ELSE
   IF encode(extensions.digest(f.closure_manifest::text,'sha256'),'hex') IS DISTINCT FROM f.input_sha256 OR encode(extensions.digest(f.ranking::text,'sha256'),'hex') IS DISTINCT FROM f.ranking_sha256 THEN RAISE EXCEPTION 'charts2_workflow_digest_invalid'; END IF;
   SELECT * INTO e FROM public.wk_chart_editions_v2 WHERE id=platform_private.charts2_public_edition_id_v2(f.id);
   BEGIN PERFORM platform_private.charts2_assert_release_fresh_v2(f.id,clock_timestamp()); fresh:=true;
   EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT IN ('charts2_release_stale_receipt','charts2_release_stale_native_period','charts2_release_youtube_period_invalid','charts2_release_receipt_reused','charts2_release_provider_update_stale') THEN RAISE; END IF;
    hold:=SQLERRM;
   END;
   historical_snapshot:=coalesce(e.rule_set_snapshot->>'historical_snapshot'='true',false);
   SELECT max(((r->>'observed_at')::timestamptz AT TIME ZONE 'Africa/Nairobi')::date) INTO historical_day FROM jsonb_array_elements(f.source_receipts) x(r);
   IF e.id IS NULL OR (historical_snapshot AND e.status='draft') THEN
    BEGIN
     PERFORM platform_private.charts2_assert_retrospective_release_v3(f.id,coalesce(e.edition_date,historical_day),clock_timestamp()); historical_ready:=true;
    EXCEPTION WHEN raise_exception THEN
     IF SQLERRM NOT LIKE 'charts2_retrospective_%' THEN RAISE; END IF; historical_hold:=SQLERRM;
    END;
   END IF;
   result:=jsonb_build_object('historical_ready',historical_ready,'historical_hold',historical_hold,'historical_snapshot',historical_snapshot,'historical_date_min',historical_day,'historical_date_max',historical_day+7,'freeze',jsonb_build_object('id',f.id,'public_edition_id',platform_private.charts2_public_edition_id_v2(f.id),'input_sha256',f.input_sha256,'ranking_sha256',f.ranking_sha256,'previous_freeze_id',f.previous_freeze_id,'frozen_at',f.frozen_at,'ranking',f.ranking,'disclosure',f.closure_manifest->'disclosure','source_receipts',f.source_receipts),'edition',CASE WHEN e.id IS NULL THEN NULL ELSE jsonb_build_object('id',e.id,'date',e.edition_date,'status',e.status) END,'fresh',fresh,'hold',hold,'can_publish',false);
  END IF;
 ELSIF p_action='freeze' THEN
  IF p_freeze_id IS NOT NULL OR p_date IS NOT NULL THEN RAISE EXCEPTION 'charts2_workflow_request_invalid'; END IF;
  -- The Edge worker has just rehashed originals and checked independent ranking parity.
  result:=public.charts2_freeze_recording_candidate_v2(p_input,p_ranking,p_previous,p_ack);
 ELSIF p_action='stage' THEN
  IF p_freeze_id IS NULL OR p_date IS NOT NULL OR p_previous IS NOT NULL OR p_ack IS NOT NULL THEN RAISE EXCEPTION 'charts2_workflow_request_invalid'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('charts2-recording-stage-v2',0));
  PERFORM platform_private.charts2_assert_release_fresh_v2(p_freeze_id,clock_timestamp());
  v_id:=platform_private.charts2_stage_recording_draft_v2(p_freeze_id,p_input,p_ranking);
  SELECT * INTO STRICT e FROM public.wk_chart_editions_v2 WHERE id=v_id;
  result:=jsonb_build_object('id',e.id,'date',e.edition_date,'status',e.status,'can_publish',false);
 ELSIF p_action='stage_history' THEN
  IF p_freeze_id IS NULL OR p_date IS NULL OR p_previous IS NOT NULL OR p_ack IS NOT NULL THEN RAISE EXCEPTION 'charts2_workflow_request_invalid'; END IF;
  IF NOT coalesce(public.current_user_has_capability('publish_charts'),false) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_release_actor_denied'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('charts2-recording-stage-v2',0));
  v_id:=platform_private.charts2_stage_recording_draft_core_v3(p_freeze_id,p_input,p_ranking,p_date);
  SELECT * INTO STRICT e FROM public.wk_chart_editions_v2 WHERE id=v_id;
  result:=jsonb_build_object('id',e.id,'date',e.edition_date,'status',e.status,'can_publish',false);
 ELSIF p_action IN ('publish','publish_history','withdraw') THEN
  IF p_freeze_id IS NULL OR p_date IS NULL OR p_previous IS NOT NULL OR NOT coalesce(p_input ~ '^[a-f0-9]{64}$',false) OR NOT coalesce(p_ranking ~ '^[a-f0-9]{64}$',false) THEN RAISE EXCEPTION 'charts2_workflow_request_invalid'; END IF;
  IF NOT coalesce(public.current_user_has_capability('publish_charts'),false) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_release_actor_denied'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('charts2-recording-stage-v2',0));
  v_id:=platform_private.charts2_public_edition_id_v2(p_freeze_id);
  -- Reject historical evidence even before a draft lookup on a publish attempt.
  IF p_action='publish' AND NOT EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 WHERE id=v_id AND status='published') THEN
   PERFORM platform_private.charts2_assert_release_fresh_v2(p_freeze_id,clock_timestamp());
  END IF;
  result:=platform_private.charts2_release_recording_edition_v2(v_id,p_input,p_ranking,p_date,p_action,p_ack);
  audit_type:=CASE WHEN p_action IN ('publish','publish_history') THEN 'charts2_recording_published_v2' ELSE 'charts2_recording_withdrawn_v2' END;
  audit_meta:=jsonb_build_object('freeze_id',p_freeze_id,'input_sha256',p_input,'ranking_sha256',p_ranking,'edition_date',p_date,'approval',p_ack);
  SELECT count(*) INTO audit_count FROM public.admin_audit_events a WHERE a.event_type=audit_type AND a.target_table='wk_chart_editions_v2' AND a.target_record_id=v_id;
  IF result->'idempotent'='true'::jsonb THEN
   IF audit_count<>1 OR NOT EXISTS(SELECT 1 FROM public.admin_audit_events a WHERE a.event_type=audit_type AND a.target_table='wk_chart_editions_v2' AND a.target_record_id=v_id AND a.actor_user_id=p_actor AND a.metadata=audit_meta) THEN RAISE EXCEPTION 'charts2_release_audit_replay_conflict'; END IF;
  ELSE
   IF audit_count<>0 THEN RAISE EXCEPTION 'charts2_release_audit_conflict'; END IF;
   old_audit:=current_setting('wakilisha.charts2_release_audit_id',true);
   PERFORM set_config('wakilisha.charts2_release_audit_id',v_id,true);
   INSERT INTO public.admin_audit_events(actor_user_id,event_type,target_table,target_record_id,message,metadata)
   VALUES(p_actor,audit_type,'wk_chart_editions_v2',v_id,CASE p_action WHEN 'publish' THEN 'Exact Kenya Top 100 edition approved and published.' WHEN 'publish_history' THEN 'Exact retrospective Kenya Top 100 edition approved and published.' ELSE 'Exact Kenya Top 100 edition approved and withdrawn.' END,audit_meta);
   PERFORM set_config('wakilisha.charts2_release_audit_id',coalesce(old_audit,''),true);
  END IF;
 ELSE RAISE EXCEPTION 'charts2_workflow_request_invalid'; END IF;
 IF p_action='read' THEN result:=result||jsonb_build_object('release_controls_enabled',true,'publisher_authorized',coalesce(public.current_user_has_capability('publish_charts'),false) AND (EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 z WHERE z.program_id='top100' AND z.id LIKE 'charts2-recording-%' AND z.status IN ('published','withdrawn')) OR (f.frozen_by=p_actor AND EXISTS(SELECT 1 FROM public.user_role_assignments u WHERE u.user_id=p_actor AND u.role_key='super_admin' AND u.status='active' AND (u.expires_at IS NULL OR u.expires_at>clock_timestamp())))) IS TRUE,
  'recent_freezes',(SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.frozen_at DESC,q.id DESC),'[]'::jsonb) FROM (SELECT z.id,z.frozen_at,ed.edition_date AS date,ed.status FROM platform_private.charts2_private_freezes_v1 z LEFT JOIN public.wk_chart_editions_v2 ed ON ed.id=platform_private.charts2_public_edition_id_v2(z.id) WHERE z.scoring_policy_version='charts2-private-ordinal-determination-v2' ORDER BY z.frozen_at DESC,z.id DESC LIMIT 50) q)); END IF;
 PERFORM set_config('request.jwt.claims',coalesce(old_claims,''),true);
 PERFORM set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 RETURN result;
END $workflow$;

CREATE OR REPLACE FUNCTION public.charts2_public_recording_projection_v2(p_edition_id text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' SET timezone='UTC'
AS $projection$
DECLARE ed public.wk_chart_editions_v2%rowtype;
  fr platform_private.charts2_private_freezes_v1%rowtype;
  prior public.wk_chart_editions_v2%rowtype;
  previous_fr platform_private.charts2_private_freezes_v1%rowtype;
  comparable boolean:=false;
  entries_json jsonb;
  coverage_json jsonb;
  new_count integer;
  dropped_count integer;
BEGIN
  IF auth.jwt()->>'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_public_projection_transport_denied';
  END IF;
  SELECT e.* INTO ed FROM public.wk_chart_editions_v2 e
  WHERE e.id=p_edition_id AND e.status='published' AND e.program_id='top100'
    AND e.id LIKE 'charts2-recording-%'
    AND e.methodology_version='consumption_led_cultural_presence_v1'
    AND e.scoring_policy_version='charts2-private-ordinal-determination-v2'
    AND e.rule_set_snapshot->>'contract'='charts2-recording-draft/v2';
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT f.* INTO STRICT fr FROM platform_private.charts2_private_freezes_v1 f
  WHERE platform_private.charts2_public_edition_id_v2(f.id)=ed.id;
  IF (SELECT count(*) FROM public.admin_audit_events a WHERE a.event_type='charts2_recording_published_v2' AND a.target_table='wk_chart_editions_v2' AND a.target_record_id=ed.id AND (a.actor_user_id IS NULL OR a.actor_user_id::text=ed.published_by) AND a.metadata->>'freeze_id'=fr.id::text AND a.metadata->>'input_sha256'=fr.input_sha256 AND a.metadata->>'ranking_sha256'=fr.ranking_sha256 AND a.metadata->>'edition_date'=ed.edition_date::text AND a.metadata->>'approval'=CASE WHEN ed.rule_set_snapshot->>'historical_snapshot'='true' THEN 'I approve publishing this exact retrospective Kenya Top 100 edition using the disclosed historical evidence dates.' ELSE 'I approve publishing this exact Kenya Top 100 edition.' END)<>1 THEN RAISE EXCEPTION 'charts2_public_projection_missing_release_audit'; END IF;
  IF ed.entry_count IS DISTINCT FROM 100 OR ed.chart_size IS DISTINCT FROM 100
    OR ed.rule_set_snapshot IS DISTINCT FROM (jsonb_build_object('contract','charts2-recording-draft/v2','closure_policy_version',fr.closure_manifest->>'closure_policy_version','artist_origin_policy','informational_non_blocking','can_publish',false) || CASE WHEN ed.rule_set_snapshot->>'historical_snapshot'='true' THEN jsonb_build_object('historical_snapshot',true) ELSE '{}'::jsonb END)
    OR fr.methodology_version IS DISTINCT FROM ed.methodology_version
    OR fr.scoring_policy_version IS DISTINCT FROM ed.scoring_policy_version
    OR encode(extensions.digest(fr.ranking::text,'sha256'),'hex') IS DISTINCT FROM fr.ranking_sha256
    OR encode(extensions.digest(fr.closure_manifest::text,'sha256'),'hex') IS DISTINCT FROM fr.input_sha256
    OR fr.closure_manifest->'ranking' IS DISTINCT FROM fr.ranking
    OR fr.closure_manifest->'source_receipts' IS DISTINCT FROM fr.source_receipts
    OR jsonb_array_length(fr.ranking) IS DISTINCT FROM 100
    OR (SELECT count(DISTINCT r->>'recording_id') FROM jsonb_array_elements(fr.ranking) x(r))<>100
    OR (SELECT count(*) FROM public.wk_chart_entries_v2 ce WHERE ce.edition_id=ed.id)<>100
    OR EXISTS(SELECT 1 FROM generate_series(1,100) n(position)
      WHERE (SELECT count(*) FROM jsonb_array_elements(fr.ranking) x(r) WHERE (r->>'position')::int=n.position)<>1
      OR (SELECT count(*) FROM public.wk_chart_entries_v2 ce WHERE ce.edition_id=ed.id AND ce.rank=n.position)<>1)
    OR EXISTS(SELECT 1 FROM jsonb_array_elements(fr.ranking) x(r)
      JOIN public.wk_chart_entries_v2 ce ON ce.edition_id=ed.id AND ce.rank=(r->>'position')::int
      WHERE ce.id IS DISTINCT FROM ed.id||'-'||lpad((r->>'position'),3,'0')
      OR ce.track_title IS DISTINCT FROM (SELECT a->>'value' FROM jsonb_array_elements(r#>'{recording,assertions}') x(a) WHERE a->>'field'='title')
      OR ce.artist_name IS DISTINCT FROM (SELECT a->>'value' FROM jsonb_array_elements(r#>'{recording,assertions}') x(a) WHERE a->>'field'='artist_display')
      OR ce.total_score IS DISTINCT FROM (r->>'score_units')::numeric/200
      OR ce.source_count IS DISTINCT FROM (r->>'source_count')::int
      OR ce.canonical_track_id IS DISTINCT FROM r->>'track_id')
  THEN RAISE EXCEPTION 'charts2_public_projection_integrity_invalid'; END IF;

  -- Only the immediately preceding currently published edition is comparable.
  -- Do not jump across a legacy scoring boundary, or compare to a withdrawn edition.
  SELECT e.* INTO prior FROM public.wk_chart_editions_v2 e
  WHERE e.program_id=ed.program_id AND e.status='published' AND e.edition_date<ed.edition_date
  ORDER BY e.edition_date DESC,e.id DESC LIMIT 1;
  IF FOUND AND prior.id LIKE 'charts2-recording-%'
    AND prior.methodology_version=ed.methodology_version
    AND prior.scoring_policy_version=ed.scoring_policy_version
    AND prior.rule_set_snapshot->>'contract'='charts2-recording-draft/v2' THEN
    SELECT f.* INTO STRICT previous_fr FROM platform_private.charts2_private_freezes_v1 f
    WHERE platform_private.charts2_public_edition_id_v2(f.id)=prior.id;
    IF prior.rule_set_snapshot IS DISTINCT FROM (jsonb_build_object('contract','charts2-recording-draft/v2','closure_policy_version',previous_fr.closure_manifest->>'closure_policy_version','artist_origin_policy','informational_non_blocking','can_publish',false) || CASE WHEN prior.rule_set_snapshot->>'historical_snapshot'='true' THEN jsonb_build_object('historical_snapshot',true) ELSE '{}'::jsonb END)
      OR encode(extensions.digest(previous_fr.closure_manifest::text,'sha256'),'hex') IS DISTINCT FROM previous_fr.input_sha256
      OR encode(extensions.digest(previous_fr.ranking::text,'sha256'),'hex') IS DISTINCT FROM previous_fr.ranking_sha256
      OR jsonb_array_length(previous_fr.ranking) IS DISTINCT FROM 100
      OR (SELECT count(DISTINCT r->>'recording_id') FROM jsonb_array_elements(previous_fr.ranking) x(r))<>100
      OR EXISTS(SELECT 1 FROM generate_series(1,100) n(position)
        WHERE (SELECT count(*) FROM jsonb_array_elements(previous_fr.ranking) x(r) WHERE (r->>'position')::int=n.position)<>1)
    THEN RAISE EXCEPTION 'charts2_public_projection_prior_invalid'; END IF;
    comparable:=true;
  END IF;

  IF EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 e
    LEFT JOIN platform_private.charts2_private_freezes_v1 f ON platform_private.charts2_public_edition_id_v2(f.id)=e.id
    WHERE e.program_id=ed.program_id AND e.status='published' AND e.edition_date<=ed.edition_date
      AND e.id LIKE 'charts2-recording-%' AND e.methodology_version=ed.methodology_version AND e.scoring_policy_version=ed.scoring_policy_version
      AND (f.id IS NULL OR encode(extensions.digest(f.ranking::text,'sha256'),'hex') IS DISTINCT FROM f.ranking_sha256
        OR encode(extensions.digest(f.closure_manifest::text,'sha256'),'hex') IS DISTINCT FROM f.input_sha256
        OR NOT EXISTS(SELECT 1 FROM public.admin_audit_events a WHERE a.event_type='charts2_recording_published_v2' AND a.target_table='wk_chart_editions_v2' AND a.target_record_id=e.id)))
  THEN RAISE EXCEPTION 'charts2_public_projection_history_invalid'; END IF;

  -- An exact frozen recording ID is used solely inside this private join.
  -- The public row includes a canonical link only when its actual Registry target is active.
  WITH current_ranks AS (
    SELECT r->>'recording_id' AS rid,(r->>'position')::int AS pos
    FROM jsonb_array_elements(fr.ranking) x(r)
  ), prior_ranks AS (
    SELECT r->>'recording_id' AS rid,(r->>'position')::int AS pos
    FROM jsonb_array_elements(CASE WHEN comparable THEN previous_fr.ranking ELSE '[]'::jsonb END) x(r)
  ), history AS (
    SELECT h->>'recording_id' AS rid,min((h->>'position')::int) AS peak,count(*)::int AS appearances
    FROM public.wk_chart_editions_v2 e
    JOIN platform_private.charts2_private_freezes_v1 f ON platform_private.charts2_public_edition_id_v2(f.id)=e.id
    CROSS JOIN LATERAL jsonb_array_elements(f.ranking) x(h)
    WHERE e.program_id=ed.program_id AND e.status='published' AND e.edition_date<=ed.edition_date
      AND e.methodology_version=ed.methodology_version AND e.scoring_policy_version=ed.scoring_policy_version
      AND e.rule_set_snapshot->>'contract'='charts2-recording-draft/v2'
      AND encode(extensions.digest(f.ranking::text,'sha256'),'hex')=f.ranking_sha256
      AND encode(extensions.digest(f.closure_manifest::text,'sha256'),'hex')=f.input_sha256
    GROUP BY h->>'recording_id'
  )
  SELECT jsonb_agg(jsonb_build_object(
    'id',ce.id,'rank',ce.rank,'previousRank',p.pos,
    'movement',CASE WHEN NOT comparable THEN 'same' WHEN p.pos IS NULL THEN CASE WHEN h.appearances>1 THEN 're_entry' ELSE 'new' END
      WHEN p.pos>ce.rank THEN 'up' WHEN p.pos<ce.rank THEN 'down' ELSE 'same' END,
    'comparisonAvailable',comparable,
    'recordingGoverned',true,
    'peakPosition',coalesce(h.peak,ce.rank),'editionAppearances',coalesce(h.appearances,1),
    'trackSlug',coalesce(t.slug,''),'trackTitle',ce.track_title,'canonicalTrackId',t.id,
    'artistNames',jsonb_build_array(ce.artist_name),'artistSlugs','[]'::jsonb,
    'artworkUrl',ce.artwork_url,'score',ce.total_score,'sourceCount',ce.source_count,'sourceEntryId',ce.id
  ) ORDER BY ce.rank) INTO entries_json
  FROM current_ranks c JOIN public.wk_chart_entries_v2 ce ON ce.edition_id=ed.id AND ce.rank=c.pos
  LEFT JOIN prior_ranks p ON p.rid=c.rid LEFT JOIN history h ON h.rid=c.rid
  LEFT JOIN public.registry_tracks t ON t.id::text=ce.canonical_track_id AND t.status='active' AND nullif(t.slug,'') IS NOT NULL;
  IF jsonb_array_length(entries_json) IS DISTINCT FROM 100 THEN RAISE EXCEPTION 'charts2_public_projection_entries_invalid'; END IF;
  IF comparable THEN
    SELECT count(*)::int INTO new_count FROM jsonb_array_elements(fr.ranking) x(r)
      WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(previous_fr.ranking) y(p) WHERE p->>'recording_id'=r->>'recording_id');
    SELECT count(*)::int INTO dropped_count FROM jsonb_array_elements(previous_fr.ranking) x(r)
      WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(fr.ranking) y(p) WHERE p->>'recording_id'=r->>'recording_id');
  END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(fr.source_receipts) a(r)
    JOIN LATERAL jsonb_array_elements(fr.closure_manifest->'receipts') b(o) ON o->>'id'=r->>'receipt_id'
    JOIN LATERAL jsonb_array_elements(fr.closure_manifest#>'{disclosure,sources}') c(s) ON s->>'source_key'=r->>'source_key'
    LEFT JOIN public.wk_chart_source_coverage_v2 t ON t.edition_id=ed.id AND t.source_name=r->>'source_key'
    WHERE t.coverage_payload IS DISTINCT FROM jsonb_build_object('weight_points',fr.closure_manifest#>'{methodology,rule_set,weights}'->(r->>'source_key'),'expected_depth',o->'expected_depth','observed_depth',o->'observed_depth','observed_at',r->'observed_at','provider_week_ending_date',r->'provider_week_ending_date','provider_updated_at',r->'provider_updated_at','native_period_authority',r->'native_period_authority','resolved',s->'resolved','excluded',s->'excluded','unresolved',s->'unresolved'))
  THEN RAISE EXCEPTION 'charts2_public_projection_coverage_integrity_invalid'; END IF;
  SELECT jsonb_agg(jsonb_build_object(
    'sourceKey',c.source_name,'weightPoints',c.coverage_payload->'weight_points',
    'expectedDepth',c.coverage_payload->'expected_depth','observedDepth',c.coverage_payload->'observed_depth',
    'observedAt',c.coverage_payload->'observed_at','providerWeekEndingDate',c.coverage_payload->'provider_week_ending_date',
    'providerUpdatedAt',c.coverage_payload->'provider_updated_at','nativePeriodAuthority',c.coverage_payload->'native_period_authority',
    'resolved',c.coverage_payload->'resolved','excluded',c.coverage_payload->'excluded','unresolved',c.coverage_payload->'unresolved'
  ) ORDER BY c.source_name) INTO coverage_json
  FROM public.wk_chart_source_coverage_v2 c WHERE c.edition_id=ed.id AND c.coverage_status='succeeded';
  IF jsonb_array_length(coverage_json) IS DISTINCT FROM 5
    OR (SELECT array_agg(c.source_name ORDER BY c.source_name) FROM public.wk_chart_source_coverage_v2 c WHERE c.edition_id=ed.id)
      IS DISTINCT FROM ARRAY['apple_ke','audiomack_ke','mdundo_ke','shazam_ke','youtube_ke']::text[]
  THEN RAISE EXCEPTION 'charts2_public_projection_coverage_invalid'; END IF;
  RETURN jsonb_build_object('edition',jsonb_build_object(
    'id',ed.edition_slug,'slug',ed.edition_slug,'label',ed.edition_label,'date',ed.edition_date,
    'periodStart',ed.period_start,'periodEnd',ed.period_end,'entryCount',ed.entry_count,
    'historicalSnapshot',coalesce(ed.rule_set_snapshot->>'historical_snapshot'='true',false),'publishedAt',ed.published_at,
    'methodologyVersion',ed.methodology_version,'scoringPolicyVersion',ed.scoring_policy_version,
    'eligibilityRulesVersion',ed.eligibility_policy_version,'comparisonAvailable',comparable,
    'newCount',new_count,'droppedCount',dropped_count,'sourceCoverage',coverage_json
  ),'entries',entries_json);
END $projection$;
COMMIT;
