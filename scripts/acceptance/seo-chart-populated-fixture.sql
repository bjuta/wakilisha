BEGIN;
SET LOCAL SESSION AUTHORIZATION postgres;
SET LOCAL session_replication_role = replica;
\if :{?wkseo_mdundo_depth}
SELECT set_config('wkseo.fixture_mdundo_depth', :'wkseo_mdundo_depth', true);
\endif
DO $fixture$
DECLARE
  actor uuid := 'd3300000-0000-4000-8000-000000000001';
  freeze_id uuid := 'd3300000-0000-4000-8000-000000000002';
  artist_id uuid := 'd3300000-0000-4000-8000-000000000003';
  track_id uuid := 'd3300000-0000-4000-8000-000000000004';
  eid text;
  ranking jsonb;
  receipts jsonb;
  receipt_meta jsonb;
  source_meta jsonb;
  weights jsonb;
  manifest jsonb;
  input_hash text;
  ranking_hash text;
  day date := DATE '2026-12-01';
  mdundo_depth int := coalesce(nullif(current_setting('wkseo.fixture_mdundo_depth',true),''),'100')::int;
  method constant text := 'consumption_led_cultural_presence_v1';
  scoring constant text := 'charts2-private-ordinal-determination-v2';
BEGIN
  IF current_database() NOT LIKE 'wkseo_chart_fixture_%' THEN RAISE EXCEPTION 'Fixture is clone-only'; END IF;
  IF mdundo_depth NOT BETWEEN 98 AND 100 THEN RAISE EXCEPTION 'Invalid fixture depth'; END IF;
  IF EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 WHERE status='published') THEN RAISE EXCEPTION 'Fixture clone not empty'; END IF;
  INSERT INTO auth.users(id,is_sso_user,is_anonymous) VALUES(actor,false,false);
  INSERT INTO public.registry_artists(id,slug,display_name,normalized_name,status,artist_type)
    VALUES(artist_id,'wkseo-fixture-artist','WKSEO Fixture Artist','wkseo fixture artist','active','solo');
  INSERT INTO public.registry_tracks(id,slug,title,normalized_title,status,duration_ms)
    VALUES(track_id,'wkseo-fixture-recording','WKSEO Fixture Recording','wkseo fixture recording','active',180000);
  INSERT INTO public.registry_track_artists(track_id,artist_id,artist_slug,artist_name_text,role,is_primary,is_featured,credit_order,source,confidence,status,metadata)
    VALUES(track_id,artist_id,'wkseo-fixture-artist','WKSEO Fixture Artist','primary',true,false,1,'fixture',100,'active','{}');
  IF NOT EXISTS(SELECT 1 FROM public.wk_chart_programs_v2 WHERE id='top100') THEN
    INSERT INTO public.wk_chart_programs_v2(id,series_slug,market_slug,public_slug,public_label,chart_size)
      VALUES('top100','top100','KE','top100','Kenya Top 100',100);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.wk_chart_programs_v2 WHERE id='top100' AND public_slug='top100' AND chart_size=100)
    THEN RAISE EXCEPTION 'Unexpected Chart program'; END IF;
  SELECT jsonb_agg(jsonb_build_object('position',n,'recording_id','wkseo-private-recording-'||n,
    'track_id',CASE WHEN n=1 THEN track_id::text ELSE NULL END,'score_units',20000-n,'source_count',CASE WHEN n>mdundo_depth THEN 4 ELSE 5 END,
    'recording',jsonb_build_object('assertions',jsonb_build_array(
      jsonb_build_object('field','title','value',CASE WHEN n=1 THEN 'WKSEO Fixture Recording' ELSE 'WKSEO Synthetic Recording '||n END),
      jsonb_build_object('field','artist_display','value','WKSEO Fixture Artist')))) ORDER BY n)
    INTO ranking FROM generate_series(1,100) n;
  SELECT jsonb_agg(jsonb_build_object('source_key',s,'receipt_id','wkseo-private-receipt-'||s,'observed_at','2026-12-01T12:00:00Z') ORDER BY s),
    jsonb_agg(jsonb_build_object('id','wkseo-private-receipt-'||s,'expected_depth',CASE WHEN s='shazam_ke' THEN 200 ELSE 100 END,
      'observed_depth',CASE WHEN s='shazam_ke' THEN 200 WHEN s='mdundo_ke' THEN mdundo_depth ELSE 100 END,
      'observed_status',CASE WHEN s='mdundo_ke' AND mdundo_depth<100 THEN 'partial_depth' ELSE 'succeeded' END) ORDER BY s),
    jsonb_agg(jsonb_build_object('source_key',s,'resolved',CASE WHEN s='mdundo_ke' THEN mdundo_depth ELSE 100 END,'excluded',0,'unresolved',CASE WHEN s='shazam_ke' THEN 100 ELSE 0 END) ORDER BY s),
    jsonb_object_agg(s,20)
    INTO receipts,receipt_meta,source_meta,weights
    FROM unnest(ARRAY['apple_ke','audiomack_ke','mdundo_ke','shazam_ke','youtube_ke']) s;
  manifest:=jsonb_build_object('closure_policy_version','charts2-governed-editorial-closure-v1','ranking',ranking,
    'source_receipts',receipts,'receipts',receipt_meta,'disclosure',jsonb_build_object('conflicts',0,'unresolved_appearances',100,'sources',source_meta),
    'methodology',jsonb_build_object('rule_set',jsonb_build_object('weights',weights)),'can_publish',false);
  input_hash:=encode(extensions.digest(manifest::text,'sha256'),'hex');
  ranking_hash:=encode(extensions.digest(ranking::text,'sha256'),'hex');
  INSERT INTO platform_private.charts2_private_freezes_v1(id,methodology_version,scoring_policy_version,input_sha256,ranking_sha256,source_receipts,ranking,unresolved_observations,frozen_by,closure_manifest)
    VALUES(freeze_id,method,scoring,input_hash,ranking_hash,receipts,ranking,100,actor,manifest);
  eid:=platform_private.charts2_public_edition_id_v2(freeze_id);
  INSERT INTO public.wk_chart_editions_v2(id,program_id,edition_slug,edition_label,edition_date,entry_count,status,methodology_version,eligibility_policy_version,scoring_policy_version,chart_size,rule_set_snapshot,published_at,published_by)
    VALUES(eid,'top100',eid,'Kenya Top 100',day,100,'published',method,'charts2-editorial-eligibility-v1',scoring,100,
    jsonb_build_object('contract','charts2-recording-draft/v2','closure_policy_version','charts2-governed-editorial-closure-v1','artist_origin_policy','informational_non_blocking','can_publish',false),now(),actor::text);
  INSERT INTO public.wk_chart_entries_v2(id,edition_id,rank,track_title,artist_name,canonical_track_id,track_slug,source_count,source_score,total_score,methodology_version,scoring_policy_version,eligibility_policy_version)
    SELECT eid||'-'||lpad(r->>'position',3,'0'),eid,(r->>'position')::int,
      r#>>'{recording,assertions,0,value}',r#>>'{recording,assertions,1,value}',r->>'track_id',
      CASE WHEN r->>'track_id' IS NOT NULL THEN 'wkseo-fixture-recording' ELSE NULL END,
      (r->>'source_count')::int,(r->>'score_units')::numeric/200,(r->>'score_units')::numeric/200,method,scoring,'charts2-editorial-eligibility-v1'
      FROM jsonb_array_elements(ranking) x(r);
  INSERT INTO public.wk_chart_source_coverage_v2(id,edition_id,source_name,source_count,coverage_status,coverage_payload)
    SELECT eid||'-'||(r->>'source_key'),eid,r->>'source_key',(o->>'observed_depth')::int,o->>'observed_status',
      jsonb_build_object('weight_points',weights->(r->>'source_key'),'expected_depth',o->'expected_depth','observed_depth',o->'observed_depth','observed_at',r->'observed_at',
      'provider_week_ending_date',o->'provider_week_ending_date','provider_updated_at',o->'provider_updated_at','native_period_authority',o->'native_period_authority',
      'resolved',s->'resolved','excluded',s->'excluded','unresolved',s->'unresolved')
    FROM jsonb_array_elements(receipts) a(r) JOIN LATERAL jsonb_array_elements(receipt_meta) b(o) ON o->>'id'=r->>'receipt_id'
      JOIN LATERAL jsonb_array_elements(source_meta) c(s) ON s->>'source_key'=r->>'source_key';
  INSERT INTO public.admin_audit_events(actor_user_id,event_type,target_table,target_record_id,metadata)
    VALUES(actor,'charts2_recording_published_v2','wk_chart_editions_v2',eid,
      jsonb_build_object('freeze_id',freeze_id,'input_sha256',input_hash,'ranking_sha256',ranking_hash,'edition_date',day::text,
      'approval','I approve publishing this exact Kenya Top 100 edition.'));
  INSERT INTO public.wk_chart_editions_v2(id,program_id,edition_slug,edition_label,edition_date,entry_count,status)
    VALUES('charts2-recording-wkseo-fixture-draft','top100','wkseo-fixture-draft','WKSEO synthetic draft',day+1,0,'draft'),
          ('charts2-recording-wkseo-fixture-withdrawn','top100','wkseo-fixture-withdrawn','WKSEO synthetic withdrawn',day+2,0,'withdrawn');
  RAISE NOTICE 'SYNTHETIC_CHART_EDITION=%',eid;
END $fixture$;
SET LOCAL session_replication_role = origin;
COMMIT;
