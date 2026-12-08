-- Exact rollback-proven recording-aware private freeze authority. Runtime writer remains ungranted.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
SET LOCAL timezone='UTC';

ALTER TABLE platform_private.charts2_private_freezes_v1
 ADD COLUMN closure_manifest jsonb,
 ADD COLUMN previous_freeze_id uuid REFERENCES platform_private.charts2_private_freezes_v1(id);
DO $constraint$
DECLARE n integer; c text;
BEGIN
 SELECT count(*),min(conname::text) INTO n,c FROM pg_constraint
 WHERE conrelid='platform_private.charts2_private_freezes_v1'::regclass AND contype='c'
 AND pg_get_constraintdef(oid) LIKE '%scoring_policy_version%charts2-private-ordinal-v1%';
 IF n<>1 THEN RAISE EXCEPTION 'charts2_freeze_unexpected_legacy_constraint'; END IF;
 EXECUTE format('ALTER TABLE platform_private.charts2_private_freezes_v1 DROP CONSTRAINT %I',c);
END $constraint$;
ALTER TABLE platform_private.charts2_private_freezes_v1 ADD CONSTRAINT charts2_private_freeze_policy_shape_v2 CHECK ((
 (scoring_policy_version='charts2-private-ordinal-v1' AND closure_manifest IS NULL AND previous_freeze_id IS NULL) OR
 (scoring_policy_version='charts2-private-ordinal-determination-v2' AND
 jsonb_typeof(closure_manifest)='object' AND closure_manifest->>'closure_policy_version'='charts2-governed-editorial-closure-v1' AND
 closure_manifest->'disclosure'->'conflicts'='0'::jsonb AND
 closure_manifest->'disclosure'->'unresolved_appearances'=to_jsonb(unresolved_observations) AND
 closure_manifest->'ranking'=ranking AND closure_manifest->'source_receipts'=source_receipts AND
 closure_manifest->'can_publish'='false'::jsonb AND
 input_sha256=encode(extensions.digest(closure_manifest::text,'sha256'),'hex') AND
 ranking_sha256=encode(extensions.digest(ranking::text,'sha256'),'hex'))
) IS TRUE);

CREATE FUNCTION platform_private.charts2_compute_recording_freeze_v2(s jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY INVOKER SET search_path=''
AS $compute$
#variable_conflict use_column
DECLARE
 d jsonb:=s->'determination_snapshot'; r jsonb; o jsonb; src text; depth int; endpoint text; ext text;
 export_mode boolean; sha text; seen text[]:='{}'; ids text[]:='{}'; hashes text[]:='{}'; ranks int[]; native_ids text[];
 rank_no int; previous_views numeric; views numeric; material jsonb; result jsonb;
BEGIN
 IF s->>'contract' IS DISTINCT FROM 'charts2-private-studio/v1'
 OR d->>'contract' IS DISTINCT FROM 'charts2-recording-determination-snapshot/v1'
 OR s->'methodology'->>'version' IS DISTINCT FROM 'consumption_led_cultural_presence_v1'
 OR s->'methodology'->>'scoring_policy_version' IS DISTINCT FROM 'charts2-private-ordinal-v1'
 OR s->'methodology'->'rule_set'->'weights' IS DISTINCT FROM '{"youtube_ke":30,"mdundo_ke":25,"apple_ke":20,"audiomack_ke":15,"shazam_ke":10}'::jsonb
 OR s->'methodology'->'rule_set'->'unit_denominator' IS DISTINCT FROM '200'::jsonb
 OR jsonb_typeof(s->'receipts') IS DISTINCT FROM 'array' OR jsonb_array_length(s->'receipts')<>5
 OR jsonb_typeof(d->'recordings') IS DISTINCT FROM 'array'
 OR jsonb_typeof(d->'resolutions') IS DISTINCT FROM 'array'
 OR jsonb_typeof(d->'eligibility_decisions') IS DISTINCT FROM 'array'
 OR jsonb_typeof(d->'expected_receipts') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'charts2_freeze_snapshot_unqualified'; END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(s->'receipts') LOOP
   src:=r->>'source_key'; sha:=r->>'original_sha256'; export_mode:=r->>'capture_mode'='official_export_upload';
   CASE src
    WHEN 'youtube_ke' THEN depth:=100; endpoint:='https://charts.youtube.com/youtubei/v1/browse?alt=json'; ext:='.json';
    WHEN 'mdundo_ke' THEN depth:=100; endpoint:='https://play.mdundo.com/top-charts/ke'; ext:='.html';
    WHEN 'apple_ke' THEN depth:=100; endpoint:='https://music.apple.com/ke/playlist/top-100-kenya/pl.0b36ea82865d4adeb9d1d62207aab172'; ext:='.html';
    WHEN 'audiomack_ke' THEN depth:=100; endpoint:='https://audiomack.com/geo-charts/playlist/kenya'; ext:='.html';
    WHEN 'shazam_ke' THEN depth:=200; endpoint:='https://www.shazam.com/services/charts/csv/top-200/kenya'; ext:='.csv';
    ELSE RAISE EXCEPTION 'charts2_freeze_source_unqualified';
   END CASE;
   IF export_mode THEN
     IF src<>'youtube_ke' OR r->>'source_endpoint' IS DISTINCT FROM 'https://charts.youtube.com/charts/TopSongs/ke'
       OR r->'method_revision' IS DISTINCT FROM 'null'::jsonb OR r->>'original_content_type' IS DISTINCT FROM 'text/csv'
       OR r->>'parser_version' IS DISTINCT FROM 'charts2-youtube-official-export-v1'
       OR r->>'native_period_authority' IS DISTINCT FROM 'operator_confirmed_official_export'
       OR r->>'provider_updated_at' IS NOT NULL
       OR NOT coalesce(r->>'provider_week_ending_date' ~ '^\d{4}-\d{2}-\d{2}$',false)
       OR extract(isodow FROM (r->>'provider_week_ending_date')::date)<>4
       OR (r->>'observed_at')::timestamptz < (((r->>'provider_week_ending_date')::date+1)::timestamp AT TIME ZONE 'UTC')
     THEN RAISE EXCEPTION 'charts2_freeze_export_unqualified'; END IF;
     ext:='.csv';
   ELSE
     IF r->>'source_endpoint' IS DISTINCT FROM endpoint OR r->>'capture_mode' IS DISTINCT FROM 'service_original'
       OR coalesce((r->>'method_revision')::int,0)<1
       OR r->>'native_period_authority'='operator_confirmed_official_export'
       OR (r->>'native_period_authority'='provider_declared_end_date' AND r->>'provider_week_ending_date' IS NULL)
       OR (src='youtube_ke' AND (r->>'native_period_authority' IS DISTINCT FROM 'provider_declared_end_date' OR r->>'provider_week_ending_date' IS NULL))
     THEN RAISE EXCEPTION 'charts2_freeze_source_method_unqualified'; END IF;
   END IF;
   IF src=ANY(seen) OR r->>'id'=ANY(ids) OR sha=ANY(hashes)
     OR NOT coalesce(r->>'id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',false)
     OR NOT coalesce(sha ~ '^[0-9a-f]{64}$',false)
     OR r->>'receipt_schema' IS DISTINCT FROM 'charts2-original-receipt/v1' OR r->>'market' IS DISTINCT FROM 'KE'
     OR r->>'original_bucket' IS DISTINCT FROM 'charts2-evidence-private-v1'
     OR r->>'original_object_key' IS DISTINCT FROM src||'/'||left(sha,2)||'/'||sha||ext
     OR coalesce((r->>'original_byte_length')::int,0) NOT BETWEEN 1 AND 4000000
     OR r->>'observed_at' IS NULL OR r->>'original_verified_at' IS NULL
     OR (r->>'observed_at')::timestamptz>(r->>'original_verified_at')::timestamptz
     OR r->'candidate_only' IS DISTINCT FROM 'true'::jsonb OR r->'can_score' IS DISTINCT FROM 'false'::jsonb
     OR r->'can_publish' IS DISTINCT FROM 'false'::jsonb
     OR r->'expected_depth' IS DISTINCT FROM to_jsonb(depth) OR r->'observed_depth' IS DISTINCT FROM to_jsonb(depth)
     OR r->>'observed_status' IS DISTINCT FROM 'succeeded'
     OR jsonb_typeof(r->'observations') IS DISTINCT FROM 'array' OR jsonb_array_length(r->'observations')<>depth
   THEN RAISE EXCEPTION 'charts2_freeze_receipt_unqualified'; END IF;
   seen:=array_append(seen,src); ids:=array_append(ids,r->>'id'); hashes:=array_append(hashes,sha);
   ranks:='{}'; native_ids:='{}'; previous_views:=1000000000000000;
   FOR o IN SELECT value FROM jsonb_array_elements(r->'observations') LOOP
     IF NOT coalesce(o->>'rank' ~ '^[0-9]+$',false) OR jsonb_typeof(o->'rank') IS DISTINCT FROM 'number'
       OR jsonb_typeof(o->'title') IS DISTINCT FROM 'string' OR nullif(btrim(o->>'title'),'') IS NULL
       OR (o->>'provider_track_id' IS NOT NULL AND (jsonb_typeof(o->'provider_track_id') IS DISTINCT FROM 'string' OR nullif(btrim(o->>'provider_track_id'),'') IS NULL))
     THEN RAISE EXCEPTION 'charts2_freeze_observation_unqualified'; END IF;
     rank_no:=(o->>'rank')::int;
     IF rank_no NOT BETWEEN 1 AND depth OR rank_no=ANY(ranks) THEN RAISE EXCEPTION 'charts2_freeze_duplicate_or_invalid_rank'; END IF;
     IF export_mode THEN
       views:=(o->>'view_count')::numeric;
       IF rank_no<>cardinality(ranks)+1 OR NOT coalesce(o->>'provider_track_id' ~ '^[A-Za-z0-9_-]{11}$',false)
         OR o->>'provider_track_id'=ANY(native_ids) OR o->>'provider_url' IS DISTINCT FROM 'https://www.youtube.com/watch?v='||(o->>'provider_track_id')
         OR jsonb_typeof(o->'artist') IS DISTINCT FROM 'string' OR nullif(btrim(o->>'artist'),'') IS NULL
         OR length(o->>'artist')>500 OR length(o->>'title')>500 OR ((o->>'artist')||(o->>'title')) ~ '[[:cntrl:]]'
         OR jsonb_typeof(o->'view_count') IS DISTINCT FROM 'number' OR views IS NULL OR views<>trunc(views)
         OR views NOT BETWEEN 0 AND 999999999999999 OR views>previous_views
       THEN RAISE EXCEPTION 'charts2_freeze_export_row_unqualified'; END IF;
       native_ids:=array_append(native_ids,o->>'provider_track_id');previous_views:=views;
     END IF;
     ranks:=array_append(ranks,rank_no);
   END LOOP;
 END LOOP;
 IF d->'expected_receipts' IS DISTINCT FROM (SELECT jsonb_agg(jsonb_build_object('receipt_id',v->>'id','original_sha256',v->>'original_sha256') ORDER BY (v->>'source_key') COLLATE "C") FROM jsonb_array_elements(s->'receipts') x(v))
 THEN RAISE EXCEPTION 'charts2_freeze_receipt_cas_invalid'; END IF;
 -- Independent SQL ranking, based on exactly the persisted determination projection.
 WITH policy(source_key,weight,depth) AS (VALUES ('youtube_ke',30,100),('mdundo_ke',25,100),('apple_ke',20,100),('audiomack_ke',15,100),('shazam_ke',10,200)),
 receipts AS MATERIALIZED (SELECT v FROM jsonb_array_elements(s->'receipts') x(v)),
 obs AS MATERIALIZED (SELECT p.*,r.v->>'id' receipt_id,r.v->>'original_sha256' original_sha256,
  (o.v->>'rank')::int rank,o.v->>'title' title,nullif(o.v->>'artist','') artist,o.v->>'provider_track_id' provider_id,
  p.weight*(200/p.depth)*(p.depth-(o.v->>'rank')::int+1) units FROM receipts r JOIN policy p ON p.source_key=r.v->>'source_key' CROSS JOIN LATERAL jsonb_array_elements(r.v->'observations') o(v)),
 res AS MATERIALIZED (SELECT v FROM jsonb_array_elements(d->'resolutions') x(v)),
 elig AS MATERIALIZED (SELECT v,v->'appearance' a FROM jsonb_array_elements(d->'eligibility_decisions') x(v)),
 rec AS MATERIALIZED (SELECT v FROM jsonb_array_elements(d->'recordings') x(v)),
 matched AS MATERIALIZED (SELECT o.*,r.v resolution,e.v decision,e.a appearance,
  r.v->>'recording_id' recording_id,r.v->>'canonical_track_id' track_id,r.v->>'determination_event_id' event_id,
  (r.v->>'revision')::int revision,r.v->>'binding_kind' binding_kind,
  CASE WHEN e.v->>'state'='excluded' THEN 'excluded' WHEN r.v IS NULL THEN 'unresolved' ELSE r.v->>'state' END disposition
  FROM obs o LEFT JOIN res r ON r.v->>'source_key'=o.source_key AND r.v->>'receipt_id'=o.receipt_id AND r.v->>'original_sha256'=o.original_sha256 AND (r.v->>'rank')::int=o.rank
  LEFT JOIN elig e ON e.a->>'source_key'=o.source_key AND e.a->>'receipt_id'=o.receipt_id AND e.a->>'original_sha256'=o.original_sha256 AND (e.a->>'rank')::int=o.rank),
 validated AS MATERIALIZED (SELECT m.*,rec.v recording FROM matched m LEFT JOIN rec ON rec.v->>'recording_id'=m.recording_id),
 scores AS (SELECT recording_id,track_id,event_id,revision,recording,sum(units)::int score_units,count(*)::int source_count,
  array_agg(source_key ORDER BY source_key COLLATE "C") source_keys,
  jsonb_agg(jsonb_build_object('source_key',source_key,'receipt_id',receipt_id,'rank',rank,'depth',depth,'weight_points',weight,'credit_units',units,
   'credit_points',to_char(units::numeric/200,'FM999990.00'),'original_sha256',original_sha256,'determination_event_id',event_id,'determination_revision',revision,'binding_kind',binding_kind) ORDER BY source_key COLLATE "C") source_contributions
  FROM validated WHERE disposition='resolved' GROUP BY recording_id,track_id,event_id,revision,recording),
 ordered AS MATERIALIZED (SELECT *,row_number() OVER (ORDER BY score_units DESC,recording_id COLLATE "C")::int position FROM scores),
 ranking AS MATERIALIZED (SELECT position,recording_id,track_id,event_id AS determination_event_id,revision AS determination_revision,score_units,to_char(score_units::numeric/200,'FM999990.00') score_points,source_count,source_contributions,recording FROM ordered),
 cutoff AS (SELECT max(score_units) FILTER(WHERE position=100) boundary,max(score_units) FILTER(WHERE position=101) next_boundary FROM ordered),
 sources AS (SELECT source_key,count(*) FILTER(WHERE disposition='resolved') resolved,count(*) FILTER(WHERE disposition='excluded') excluded,
  count(*) FILTER(WHERE disposition='unresolved') unresolved,count(*) FILTER(WHERE disposition='conflict') conflict,
  coalesce(max(units) FILTER(WHERE disposition='unresolved'),0) max_remaining_units,
  count(*) FILTER(WHERE disposition='unresolved' AND units>=(SELECT boundary FROM cutoff)) individual_at_or_above_cutoff FROM validated GROUP BY source_key),
 bounds AS (SELECT o.position,o.score_units,o.score_units+coalesce((SELECT sum(x.max_remaining_units) FROM sources x WHERE NOT x.source_key=ANY(o.source_keys)),0) upper_units FROM ordered o),
 disclosure AS (SELECT jsonb_build_object('confirmed_candidates',(SELECT count(*) FROM scores),'resolved_appearances',count(*) FILTER(WHERE disposition='resolved'),
  'excluded_appearances',count(*) FILTER(WHERE disposition='excluded'),'unresolved_appearances',count(*) FILTER(WHERE disposition='unresolved'),
  'conflicts',count(*) FILTER(WHERE disposition='conflict'),'rank_100_cutoff_units',(SELECT boundary FROM cutoff),'rank_101_units',(SELECT next_boundary FROM cutoff),
  'boundary_gap_units',(SELECT boundary-next_boundary FROM cutoff),
  'individual_at_or_above_cutoff_count',count(*) FILTER(WHERE disposition='unresolved' AND units>=(SELECT boundary FROM cutoff)),
  'new_unassigned_only_upper_bound_units',(SELECT sum(max_remaining_units) FROM sources),
  'outside_top100_candidates_with_upper_bound_at_or_above_cutoff',(SELECT count(*) FROM bounds WHERE position>100 AND upper_units>=(SELECT boundary FROM cutoff)),
  'top100_candidates_with_possible_additional_units',(SELECT count(*) FROM bounds WHERE position<=100 AND upper_units>score_units),
  'sources',(SELECT jsonb_agg(to_jsonb(x) ORDER BY source_key COLLATE "C") FROM sources x),
  'exclusion_reasons',coalesce((SELECT jsonb_object_agg(reason,n) FROM (SELECT decision->>'reason' reason,count(*) n FROM validated WHERE disposition='excluded' GROUP BY 1) q),'{}'::jsonb),
  'bounds_are_not_identity_or_eligibility_evidence',true,'mathematical_completeness_claimed',false) j FROM validated),
 checks AS (SELECT
   (SELECT count(*) FROM validated)=600 AND (SELECT count(*) FROM obs)=600
   AND (SELECT count(*) FROM res)=(SELECT count(*) FROM matched WHERE resolution IS NOT NULL)
   AND (SELECT count(*) FROM elig)=(SELECT count(*) FROM matched WHERE decision IS NOT NULL)
   AND NOT EXISTS(SELECT 1 FROM validated WHERE disposition NOT IN ('resolved','excluded','unresolved') OR disposition IS NULL
     OR (decision->>'state'='excluded' AND resolution IS NOT NULL)
     OR (resolution IS NOT NULL AND (resolution->>'provider_track_id' IS DISTINCT FROM provider_id OR binding_kind NOT IN ('receipt_review','provider_reuse') OR binding_kind IS NULL OR (binding_kind='provider_reuse' AND provider_id IS NULL)))
     OR (decision IS NOT NULL AND (decision->>'state' NOT IN ('excluded','reopened') OR decision->>'state' IS NULL OR appearance->'reuse' IS DISTINCT FROM 'false'::jsonb OR appearance->>'title' IS DISTINCT FROM title OR appearance->>'artist' IS DISTINCT FROM artist OR appearance->>'provider_track_id' IS DISTINCT FROM provider_id OR (decision->>'state'='excluded' AND (decision->>'reason' NOT IN ('non_musical_sound','nonqualifying_reproduction','misattributed_or_misleading','other_ineligible') OR decision->>'reason' IS NULL)) OR (decision->>'state'='reopened' AND decision->>'reason' IS DISTINCT FROM 'reconsidered')))
     OR (disposition='resolved' AND (recording IS NULL OR recording->>'state' IS DISTINCT FROM 'confirmed' OR recording->>'id' IS DISTINCT FROM event_id OR recording->>'canonical_track_id' IS DISTINCT FROM track_id OR recording->'revision' IS DISTINCT FROM to_jsonb(revision) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(recording->'assertions') a(v) WHERE v->>'field'='title' AND nullif(btrim(v->>'value'),'') IS NOT NULL) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(recording->'assertions') a(v) WHERE v->>'field'='artist_display' AND nullif(btrim(v->>'value'),'') IS NOT NULL))))
   AND NOT EXISTS(SELECT 1 FROM validated GROUP BY source_key,receipt_id,rank HAVING count(*)<>1)
   AND NOT EXISTS(SELECT 1 FROM validated WHERE disposition='resolved' GROUP BY source_key,recording_id HAVING count(*)>1)
   AND NOT EXISTS(SELECT 1 FROM validated WHERE disposition='resolved' AND provider_id IS NOT NULL GROUP BY source_key,provider_id HAVING count(DISTINCT recording_id)>1)
   AND NOT EXISTS(SELECT 1 FROM scores GROUP BY recording_id HAVING count(*)>1)
   AND NOT EXISTS(SELECT 1 FROM scores WHERE track_id IS NOT NULL GROUP BY track_id HAVING count(*)>1)
   AND NOT EXISTS(SELECT 1 FROM scores GROUP BY event_id HAVING count(*)>1)
   AND (SELECT count(*) FROM scores)>=100 ok)
 SELECT jsonb_build_object('valid',(SELECT ok FROM checks),'closure_policy_version','charts2-governed-editorial-closure-v1','scoring_policy_version','charts2-private-ordinal-determination-v2',
   'methodology',s->'methodology','receipts',s->'receipts','determination_snapshot',d,'registry_links',s->'registry_links',
   'source_receipts',(SELECT jsonb_agg(jsonb_build_object('source_key',v->>'source_key','receipt_id',v->>'id','original_sha256',v->>'original_sha256','native_period_authority',v->>'native_period_authority','observed_at',v->>'observed_at','provider_updated_at',v->>'provider_updated_at','provider_week_ending_date',v->>'provider_week_ending_date') ORDER BY (v->>'source_key') COLLATE "C") FROM receipts),
   'ranking',(SELECT jsonb_agg(to_jsonb(r) ORDER BY position) FROM ranking r WHERE position<=100),
   'all_candidates',(SELECT jsonb_agg(to_jsonb(r) ORDER BY position) FROM ranking r),'disclosure',(SELECT j FROM disclosure),'can_publish',false) INTO material;
 IF material->'valid' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'charts2_freeze_recording_authority_invalid'; END IF;
 material:=material-'valid';
 result:=jsonb_build_object('manifest',material,'input_sha256',encode(extensions.digest(material::text,'sha256'),'hex'),'ranking_sha256',encode(extensions.digest((material->'ranking')::text,'sha256'),'hex'),'can_publish',false);
 RETURN result;
END $compute$;
REVOKE ALL ON FUNCTION platform_private.charts2_compute_recording_freeze_v2(jsonb) FROM public,anon,authenticated,service_role;

-- Proposed writer is not granted to any runtime role. The rollback fixture
-- temporarily grants it only inside the uncommitted transaction.
CREATE FUNCTION public.charts2_freeze_recording_candidate_v2(p_expected_input_sha256 text,p_expected_ranking_sha256 text,p_expected_previous_id uuid,p_ack text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path='' SET timezone='UTC'
AS $freeze$
DECLARE actor uuid:=auth.uid(); computed jsonb; m jsonb; prior uuid; existing platform_private.charts2_private_freezes_v1%rowtype; new_id uuid;
BEGIN
 IF actor IS NULL OR NOT coalesce(public.current_user_has_capability('manage_charts'),false) OR NOT coalesce(public.current_user_has_capability('manage_registry'),false)
 THEN RAISE EXCEPTION USING errcode='42501',message='charts2_freeze_recording_actor_denied'; END IF;
 IF p_ack IS DISTINCT FROM 'I approve freezing this exact 100-recording private chart candidate under Governed Editorial Closure v1. It will not publish.' THEN RAISE EXCEPTION 'charts2_freeze_explicit_approval_required'; END IF;
 IF NOT coalesce(p_expected_input_sha256 ~ '^[a-f0-9]{64}$',false) OR NOT coalesce(p_expected_ranking_sha256 ~ '^[a-f0-9]{64}$',false) THEN RAISE EXCEPTION 'charts2_freeze_digest_invalid'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('charts2-recording-determination-v1',0));
 PERFORM pg_advisory_xact_lock(hashtextextended('charts2-private-freeze-actor-approval-v1',0));
 LOCK TABLE platform_private.charts2_capture_receipts_v1,public.registry_tracks,public.registry_track_provider_links,public.wk_chart_methodologies_v2 IN SHARE MODE;
 computed:=platform_private.charts2_compute_recording_freeze_v2(public.charts2_recording_determination_snapshot_v1());m:=computed->'manifest';
 IF computed->>'input_sha256' IS DISTINCT FROM p_expected_input_sha256 OR computed->>'ranking_sha256' IS DISTINCT FROM p_expected_ranking_sha256 THEN RAISE EXCEPTION 'charts2_freeze_stale_snapshot'; END IF;
 SELECT * INTO existing FROM platform_private.charts2_private_freezes_v1 WHERE input_sha256=p_expected_input_sha256;
 IF FOUND THEN
   IF existing.ranking_sha256 IS DISTINCT FROM p_expected_ranking_sha256 OR existing.closure_manifest IS DISTINCT FROM m OR existing.frozen_by IS DISTINCT FROM actor OR existing.previous_freeze_id IS DISTINCT FROM p_expected_previous_id THEN RAISE EXCEPTION 'charts2_freeze_digest_conflict'; END IF;
   RETURN jsonb_build_object('id',existing.id,'input_sha256',existing.input_sha256,'ranking_sha256',existing.ranking_sha256,'idempotent',true,'can_publish',false);
 END IF;
 SELECT id INTO prior FROM platform_private.charts2_private_freezes_v1 ORDER BY frozen_at DESC,id DESC LIMIT 1;
 IF prior IS DISTINCT FROM p_expected_previous_id THEN RAISE EXCEPTION 'charts2_freeze_revision_conflict'; END IF;
 INSERT INTO platform_private.charts2_private_freezes_v1(methodology_version,scoring_policy_version,input_sha256,ranking_sha256,source_receipts,ranking,unresolved_observations,frozen_by,closure_manifest,previous_freeze_id)
 VALUES('consumption_led_cultural_presence_v1','charts2-private-ordinal-determination-v2',p_expected_input_sha256,p_expected_ranking_sha256,m->'source_receipts',m->'ranking',(m->'disclosure'->>'unresolved_appearances')::int,actor,m,p_expected_previous_id) RETURNING id INTO new_id;
 RETURN jsonb_build_object('id',new_id,'input_sha256',p_expected_input_sha256,'ranking_sha256',p_expected_ranking_sha256,'idempotent',false,'can_publish',false);
END $freeze$;
REVOKE ALL ON FUNCTION public.charts2_freeze_recording_candidate_v2(text,text,uuid,text) FROM public,anon,authenticated,service_role;

COMMIT;
