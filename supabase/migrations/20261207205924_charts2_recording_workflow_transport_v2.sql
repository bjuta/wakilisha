BEGIN;
SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='120s';
-- Rollback candidate. Release authority remains ungranted; no actual publication.
CREATE OR REPLACE FUNCTION platform_private.charts2_assert_release_fresh_v2(p_freeze uuid,p_now timestamptz)
RETURNS void LANGUAGE plpgsql STABLE SET search_path='' SET timezone='UTC'
AS $fresh$
DECLARE f platform_private.charts2_private_freezes_v1%rowtype; r jsonb; observed timestamptz; provider_updated timestamptz; native_day date; n int:=0;
BEGIN
 SELECT * INTO STRICT f FROM platform_private.charts2_private_freezes_v1 WHERE id=p_freeze;
 IF p_now IS NULL OR f.frozen_at>p_now OR f.lifecycle IS DISTINCT FROM 'frozen_private' OR f.can_publish IS DISTINCT FROM false
 OR jsonb_array_length(f.source_receipts) IS DISTINCT FROM 5 THEN RAISE EXCEPTION 'charts2_release_freeze_invalid'; END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(f.source_receipts) LOOP
  observed:=(r->>'observed_at')::timestamptz;
  IF observed IS NULL OR observed>f.frozen_at OR observed>p_now OR observed<p_now-interval '7 days' THEN RAISE EXCEPTION 'charts2_release_stale_receipt'; END IF;
  provider_updated:=(r->>'provider_updated_at')::timestamptz;
  IF provider_updated IS NOT NULL AND (provider_updated>observed OR provider_updated<p_now-interval '7 days') THEN RAISE EXCEPTION 'charts2_release_provider_update_stale'; END IF;
  native_day:=(r->>'provider_week_ending_date')::date;
  IF native_day IS NOT NULL AND (native_day>(observed AT TIME ZONE 'UTC')::date OR native_day<(p_now AT TIME ZONE 'UTC')::date-7) THEN RAISE EXCEPTION 'charts2_release_stale_native_period'; END IF;
  IF r->>'source_key'='youtube_ke' THEN
   n:=n+1;
   IF native_day IS NULL OR extract(isodow from native_day)<>4 OR observed<((native_day+1)::timestamp AT TIME ZONE 'UTC') THEN RAISE EXCEPTION 'charts2_release_youtube_period_invalid'; END IF;
  END IF;
 END LOOP;
 IF n<>1 THEN RAISE EXCEPTION 'charts2_release_youtube_period_invalid'; END IF;
 -- Each governed edition must be based on a new set of receipts, including after withdrawal.
 IF EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 e JOIN platform_private.charts2_private_freezes_v1 prior ON e.rule_set_snapshot->>'freeze_id'=prior.id::text
   CROSS JOIN LATERAL jsonb_array_elements(prior.source_receipts) x(a) CROSS JOIN LATERAL jsonb_array_elements(f.source_receipts) y(b)
   WHERE e.program_id='top100' AND e.scoring_policy_version='charts2-private-ordinal-determination-v2' AND e.status IN ('published','withdrawn') AND prior.id<>f.id
   AND (a->>'receipt_id'=b->>'receipt_id' OR (a->>'source_key'=b->>'source_key' AND (b->>'observed_at')::timestamptz<=(a->>'observed_at')::timestamptz)
   OR (a->>'source_key'=b->>'source_key' AND a->>'provider_updated_at' IS NOT NULL AND b->>'provider_updated_at' IS NOT NULL AND (b->>'provider_updated_at')::timestamptz<=(a->>'provider_updated_at')::timestamptz)
   OR (a->>'source_key'='youtube_ke' AND b->>'source_key'='youtube_ke' AND (b->>'provider_week_ending_date')::date<=(a->>'provider_week_ending_date')::date)))
 THEN RAISE EXCEPTION 'charts2_release_receipt_reused'; END IF;
END $fresh$;
REVOKE ALL ON FUNCTION platform_private.charts2_assert_release_fresh_v2(uuid,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

-- The only browser path is the verified existing charts2-capture Edge worker.
-- The service-only gateway delegates an authenticated actor from that worker;
-- it never accepts ranking material. The private authorities remain ungranted.
CREATE FUNCTION public.charts2_recording_workflow_v2(p_actor uuid,p_session uuid,p_action text,p_freeze_id uuid,p_input text,p_ranking text,p_previous uuid,p_date date,p_ack text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC'
AS $workflow$
DECLARE f platform_private.charts2_private_freezes_v1%rowtype; e public.wk_chart_editions_v2%rowtype; result jsonb; old_claims text; old_sub text; fresh boolean:=false; hold text; v_id text;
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
   SELECT * INTO e FROM public.wk_chart_editions_v2 WHERE id='charts2-recording-'||f.id::text;
   BEGIN PERFORM platform_private.charts2_assert_release_fresh_v2(f.id,clock_timestamp()); fresh:=true;
   EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT IN ('charts2_release_stale_receipt','charts2_release_stale_native_period','charts2_release_youtube_period_invalid','charts2_release_receipt_reused','charts2_release_provider_update_stale') THEN RAISE; END IF;
    hold:=SQLERRM;
   END;
   result:=jsonb_build_object('freeze',jsonb_build_object('id',f.id,'input_sha256',f.input_sha256,'ranking_sha256',f.ranking_sha256,'previous_freeze_id',f.previous_freeze_id,'frozen_at',f.frozen_at,'ranking',f.ranking,'disclosure',f.closure_manifest->'disclosure','source_receipts',f.source_receipts),'edition',CASE WHEN e.id IS NULL THEN NULL ELSE jsonb_build_object('id',e.id,'date',e.edition_date,'status',e.status) END,'fresh',fresh,'hold',hold,'can_publish',false);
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
 ELSIF p_action IN ('publish','withdraw') THEN
  -- Intentionally held until the final publication review and withdrawal audit are integrated.
  RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_workflow_release_held';
 ELSE RAISE EXCEPTION 'charts2_workflow_request_invalid'; END IF;
 PERFORM set_config('request.jwt.claims',coalesce(old_claims,''),true);
 PERFORM set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 RETURN result;
END $workflow$;
REVOKE ALL ON FUNCTION public.charts2_recording_workflow_v2(uuid,uuid,text,uuid,text,text,uuid,date,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.charts2_recording_workflow_v2(uuid,uuid,text,uuid,text,text,uuid,date,text) TO service_role;
-- Retire the superseded Registry-only writer, not its historical implementation.
REVOKE EXECUTE ON FUNCTION public.charts2_freeze_private_candidate_v1(text,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
NOTIFY pgrst, 'reload schema';

COMMIT;
