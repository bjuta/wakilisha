BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
DO $verify$
DECLARE eid text; svc jsonb; actual jsonb; expected jsonb; row jsonb;
BEGIN
  IF current_database() NOT LIKE 'wkseo_chart_fixture_%' THEN RAISE EXCEPTION 'Populated fixture verifier is clone-only'; END IF;
  SELECT id INTO STRICT eid FROM public.wk_chart_editions_v2 WHERE status='published' AND program_id='top100';
  IF has_function_privilege('supabase_read_only_user','public.charts2_public_recording_projection_v2(text)','EXECUTE')
     OR has_function_privilege('anon','public.charts2_public_recording_projection_v2(text)','EXECUTE')
     OR has_function_privilege('authenticated','public.charts2_public_recording_projection_v2(text)','EXECUTE')
  THEN RAISE EXCEPTION 'Unexpected direct Chart grant'; END IF;
  PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
  EXECUTE 'SET LOCAL ROLE service_role';
  svc:=public.charts2_public_recording_projection_v2(eid);
  IF jsonb_array_length(svc->'entries') IS DISTINCT FROM 100 THEN RAISE EXCEPTION 'Service path broke'; END IF;
  IF public.charts2_public_recording_projection_v2('charts2-recording-wkseo-fixture-draft') IS NOT NULL
     OR public.charts2_public_recording_projection_v2('charts2-recording-wkseo-fixture-withdrawn') IS NOT NULL
  THEN RAISE EXCEPTION 'Nonpublished edition escaped'; END IF;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims','{}',true);
  PERFORM set_config('request.jwt.claim.role','',true);
  EXECUTE 'SET LOCAL ROLE supabase_read_only_user';
  IF current_setting('request.jwt.claims',true)::jsonb->>'role' = 'service_role' THEN RAISE EXCEPTION 'SEO path used a service JWT'; END IF;
  BEGIN
    PERFORM public.charts2_public_recording_projection_v2(eid);
    RAISE EXCEPTION 'Direct Chart RPC accepted dedicated reader';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  actual:=editorial.seo_governed_public_rows_v1();
  IF actual IS DISTINCT FROM editorial.seo_governed_public_rows_v1()
     OR jsonb_array_length(actual->'charts') IS DISTINCT FROM 1
     OR actual#>>'{charts,0,id}' IS DISTINCT FROM eid
     OR actual#>>'{charts,0,date}' IS DISTINCT FROM '2026-12-01'
     OR actual#>>'{charts,0,entries,0,canonicalTrackId}' IS DISTINCT FROM 'd3300000-0000-4000-8000-000000000004'
     OR actual->'publicationActivationAuthority' IS DISTINCT FROM 'false'::jsonb
  THEN RAISE EXCEPTION 'SEO Chart projection identity or replay invalid'; END IF;
  SELECT jsonb_agg(jsonb_build_object('rank',e->'rank','trackTitle',e->'trackTitle','trackSlug',e->'trackSlug',
    'canonicalTrackId',e->'canonicalTrackId','artistNames',e->'artistNames','artistSlugs',e->'artistSlugs','artworkUrl',e->'artworkUrl') ORDER BY (e->>'rank')::int)
    INTO expected FROM jsonb_array_elements(svc->'entries') e;
  IF actual#>'{charts,0,entries}' IS DISTINCT FROM expected THEN RAISE EXCEPTION 'SEO versus public Chart row divergence'; END IF;
  IF actual::text LIKE '%wkseo-private-%' THEN RAISE EXCEPTION 'Private Chart fixture identifier leaked'; END IF;
  FOREACH row IN ARRAY ARRAY[actual#>'{charts,0}'] LOOP
    IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(row) k) IS DISTINCT FROM ARRAY['date','entries','id']::text[] THEN RAISE EXCEPTION 'Unexpected Chart projection fields'; END IF;
  END LOOP;
  EXECUTE 'RESET ROLE';
END $verify$;
ROLLBACK;
