BEGIN;
SET LOCAL lock_timeout='5s'; SET LOCAL statement_timeout='120s';
-- Scoped audit protection; all unrelated audit events retain existing behavior.
CREATE FUNCTION platform_private.charts2_release_audit_guard_v2() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $audit$
DECLARE old_reserved boolean:=false; new_reserved boolean:=false;
BEGIN
 IF TG_OP<>'INSERT' THEN old_reserved:=OLD.event_type IN ('charts2_recording_published_v2','charts2_recording_withdrawn_v2'); END IF;
 IF TG_OP<>'DELETE' THEN new_reserved:=NEW.event_type IN ('charts2_recording_published_v2','charts2_recording_withdrawn_v2'); END IF;
 IF old_reserved OR new_reserved THEN
  IF TG_OP='UPDATE' THEN
   IF old_reserved AND OLD.actor_user_id IS NOT NULL AND NEW.actor_user_id IS NULL
     AND (to_jsonb(NEW)-'actor_user_id')=(to_jsonb(OLD)-'actor_user_id')
     AND NOT EXISTS(SELECT 1 FROM auth.users u WHERE u.id=OLD.actor_user_id) THEN RETURN NEW; END IF;
  END IF;
  IF TG_OP<>'INSERT' THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_release_audit_immutable'; END IF;
  IF current_user<>'postgres' OR NEW.target_table IS DISTINCT FROM 'wk_chart_editions_v2' OR NEW.target_record_id IS NULL OR current_setting('wakilisha.charts2_release_audit_id',true) IS DISTINCT FROM NEW.target_record_id OR NEW.actor_user_id IS DISTINCT FROM auth.uid() OR NEW.actor_user_id IS NULL THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_release_audit_denied'; END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $audit$;
REVOKE ALL ON FUNCTION platform_private.charts2_release_audit_guard_v2() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER charts2_release_audit_guard_v2 BEFORE INSERT OR UPDATE OR DELETE ON public.admin_audit_events FOR EACH ROW EXECUTE FUNCTION platform_private.charts2_release_audit_guard_v2();
CREATE OR REPLACE FUNCTION public.charts2_recording_workflow_v2(p_actor uuid,p_session uuid,p_action text,p_freeze_id uuid,p_input text,p_ranking text,p_previous uuid,p_date date,p_ack text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC'
AS $workflow$
DECLARE f platform_private.charts2_private_freezes_v1%rowtype; e public.wk_chart_editions_v2%rowtype; result jsonb; old_claims text; old_sub text; fresh boolean:=false; hold text; v_id text; audit_type text; audit_meta jsonb; audit_count integer; audit_actor uuid; old_audit text;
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
  IF p_freeze_id IS NULL OR p_date IS NULL OR p_previous IS NOT NULL OR NOT coalesce(p_input ~ '^[a-f0-9]{64}$',false) OR NOT coalesce(p_ranking ~ '^[a-f0-9]{64}$',false) THEN RAISE EXCEPTION 'charts2_workflow_request_invalid'; END IF;
  IF NOT coalesce(public.current_user_has_capability('publish_charts'),false) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_release_actor_denied'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('charts2-recording-stage-v2',0));
  v_id:='charts2-recording-'||p_freeze_id::text;
  -- Reject historical evidence even before a draft lookup on a publish attempt.
  IF p_action='publish' AND NOT EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 WHERE id=v_id AND status='published') THEN
   PERFORM platform_private.charts2_assert_release_fresh_v2(p_freeze_id,clock_timestamp());
  END IF;
  result:=platform_private.charts2_release_recording_edition_v2(v_id,p_input,p_ranking,p_date,p_action,p_ack);
  audit_type:=CASE p_action WHEN 'publish' THEN 'charts2_recording_published_v2' ELSE 'charts2_recording_withdrawn_v2' END;
  audit_meta:=jsonb_build_object('freeze_id',p_freeze_id,'input_sha256',p_input,'ranking_sha256',p_ranking,'edition_date',p_date,'approval',p_ack);
  SELECT count(*) INTO audit_count FROM public.admin_audit_events a WHERE a.event_type=audit_type AND a.target_table='wk_chart_editions_v2' AND a.target_record_id=v_id;
  IF result->'idempotent'='true'::jsonb THEN
   IF audit_count<>1 OR NOT EXISTS(SELECT 1 FROM public.admin_audit_events a WHERE a.event_type=audit_type AND a.target_table='wk_chart_editions_v2' AND a.target_record_id=v_id AND a.actor_user_id=p_actor AND a.metadata=audit_meta) THEN RAISE EXCEPTION 'charts2_release_audit_replay_conflict'; END IF;
  ELSE
   IF audit_count<>0 THEN RAISE EXCEPTION 'charts2_release_audit_conflict'; END IF;
   old_audit:=current_setting('wakilisha.charts2_release_audit_id',true);
   PERFORM set_config('wakilisha.charts2_release_audit_id',v_id,true);
   INSERT INTO public.admin_audit_events(actor_user_id,event_type,target_table,target_record_id,message,metadata)
   VALUES(p_actor,audit_type,'wk_chart_editions_v2',v_id,CASE p_action WHEN 'publish' THEN 'Exact Kenya Top 100 edition approved and published.' ELSE 'Exact Kenya Top 100 edition approved and withdrawn.' END,audit_meta);
   PERFORM set_config('wakilisha.charts2_release_audit_id',coalesce(old_audit,''),true);
  END IF;
 ELSE RAISE EXCEPTION 'charts2_workflow_request_invalid'; END IF;
 IF p_action='read' THEN result:=result||jsonb_build_object('release_controls_enabled',true,'publisher_authorized',coalesce(public.current_user_has_capability('publish_charts'),false),
  'recent_freezes',(SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.frozen_at DESC,q.id DESC),'[]'::jsonb) FROM (SELECT z.id,z.frozen_at,ed.edition_date AS date,ed.status FROM platform_private.charts2_private_freezes_v1 z LEFT JOIN public.wk_chart_editions_v2 ed ON ed.id='charts2-recording-'||z.id::text WHERE z.scoring_policy_version='charts2-private-ordinal-determination-v2' ORDER BY z.frozen_at DESC,z.id DESC LIMIT 50) q)); END IF;
 PERFORM set_config('request.jwt.claims',coalesce(old_claims,''),true);
 PERFORM set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 RETURN result;
END $workflow$;

NOTIFY pgrst, 'reload schema';

COMMIT;
