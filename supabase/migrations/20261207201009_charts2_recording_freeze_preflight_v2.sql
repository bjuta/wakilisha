BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
CREATE FUNCTION public.charts2_recording_freeze_preflight_v2()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' SET timezone='UTC'
AS $preflight$
 SELECT platform_private.charts2_compute_recording_freeze_v2(public.charts2_recording_determination_snapshot_v1())
 || pg_catalog.jsonb_build_object('contract','charts2-recording-freeze-preflight/v2',
 'latest_freeze_id',(SELECT id FROM platform_private.charts2_private_freezes_v1 ORDER BY frozen_at DESC,id DESC LIMIT 1),
 'writer_enabled',false,'can_publish',false);
$preflight$;
REVOKE ALL ON FUNCTION public.charts2_recording_freeze_preflight_v2() FROM public,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.charts2_recording_freeze_preflight_v2() TO service_role;

COMMIT;
