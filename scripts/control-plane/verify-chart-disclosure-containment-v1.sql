\set ON_ERROR_STOP on
BEGIN READ ONLY;
DO $verify$
DECLARE t text; r text; n bigint; eid text; p jsonb; sample_count int;
BEGIN
 IF pg_has_role('authenticated','mizizi_executor','MEMBER') OR pg_has_role('mizizi_executor','authenticated','MEMBER') THEN RAISE EXCEPTION 'chart_executor_role_overlap'; END IF;
 FOREACH t IN ARRAY ARRAY['wk_chart_editions_v2','wk_chart_entries_v2','wk_chart_source_coverage_v2'] LOOP
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('public.'||t)) THEN RAISE EXCEPTION 'chart_rls_disabled: %',t; END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename=t AND permissive='RESTRICTIVE' AND cmd='SELECT' AND policyname IN (t||'_disclosure_anon_v1',t||'_disclosure_auth_v1'))<>2 THEN RAISE EXCEPTION 'chart_disclosure_policy_missing: %',t; END IF;
  IF NOT has_table_privilege('service_role','public.'||t,'SELECT') THEN RAISE EXCEPTION 'chart_service_read_missing: %',t; END IF;
 END LOOP;
 IF has_function_privilege('anon','public.chart_get_edition_integrity_report(text)','EXECUTE') OR has_function_privilege('anon','public.charts2_public_recording_projection_v2(text)','EXECUTE') OR has_function_privilege('authenticated','public.charts2_public_recording_projection_v2(text)','EXECUTE') OR NOT has_function_privilege('service_role','public.charts2_public_recording_projection_v2(text)','EXECUTE') THEN RAISE EXCEPTION 'chart_rpc_acl_invalid'; END IF;
 SELECT count(*) INTO sample_count FROM public.wk_chart_editions_v2 WHERE status='published' AND program_id='top100' AND id LIKE 'charts2-recording-%';
 SELECT id INTO eid FROM public.wk_chart_editions_v2 WHERE status='published' AND program_id='top100' AND id LIKE 'charts2-recording-%' ORDER BY edition_date DESC LIMIT 1;
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
  -- Synthetic role, not a real user's identity or session.
  PERFORM set_config('request.jwt.claims',CASE WHEN r='anon' THEN '{"role":"anon"}' ELSE '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000001"}' END,true);
  PERFORM set_config('request.jwt.claim.sub',CASE WHEN r='anon' THEN '' ELSE '00000000-0000-4000-8000-000000000001' END,true);
  EXECUTE format('SET LOCAL ROLE %I',r);
  FOREACH t IN ARRAY ARRAY['wk_chart_editions_v2','wk_chart_entries_v2','wk_chart_source_coverage_v2'] LOOP
   EXECUTE format('SELECT count(*) FROM (SELECT 1 FROM public.%I LIMIT 1) AS visible',t) INTO n;
   IF n<>0 THEN RAISE EXCEPTION 'chart_raw_read_leak: % %',r,t; END IF;
  END LOOP;
  IF r='authenticated' THEN
   IF eid IS NOT NULL THEN
    IF public.chart_get_edition_integrity_report(eid) IS NOT NULL THEN
     RAISE EXCEPTION 'chart_integrity_report_leak';
    END IF;
   END IF;
  END IF;
  EXECUTE 'RESET ROLE';
 END LOOP;
 IF eid IS NOT NULL THEN
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  PERFORM set_config('request.jwt.claim.sub','',true);
  EXECUTE 'SET LOCAL ROLE service_role';
  p:=public.charts2_public_recording_projection_v2(eid);
  IF p IS NULL OR jsonb_array_length(p->'entries') IS DISTINCT FROM 100 THEN RAISE EXCEPTION 'chart_service_projection_invalid'; END IF;
  IF public.chart_get_edition_integrity_report(eid) IS NULL THEN RAISE EXCEPTION 'chart_service_report_invalid'; END IF;
  EXECUTE 'RESET ROLE';
 END IF;
 RAISE NOTICE 'WK_CHART_DISCLOSURE_LIVE_READ_ONLY=PASS (published governed editions: %)',sample_count;
END $verify$;
ROLLBACK;
