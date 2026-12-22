\set ON_ERROR_STOP on
INSERT INTO public.user_role_assignments VALUES ('11111111-1111-4111-8111-111111111111','admin','active',null);
INSERT INTO public.role_capabilities VALUES ('admin','manage_charts');
INSERT INTO platform_private.charts2_source_methods_v1 VALUES ('mdundo_ke','https://play.mdundo.com/top-charts/ke',4,'GET','collector_admitted',now()+interval '1 hour','abc');
INSERT INTO storage.objects VALUES ('charts2-evidence-private-v1','mdundo_ke/aa/'||repeat('a',64)||'.html','{"size":"123","mimetype":"text/html"}');
DO $test$
DECLARE p jsonb; id uuid; n int;
BEGIN
 SELECT jsonb_agg(jsonb_build_object('rank',i,'provider_track_id',i::text,'title','Song '||i,'artist','Artist')) INTO p FROM generate_series(1,100) i;
 p:=jsonb_build_object('source_key','mdundo_ke','source_endpoint','https://play.mdundo.com/top-charts/ke',
  'capture_mode','mdundo_page_upload','observed_at',now()-interval '1 minute',
  'original_object_key','mdundo_ke/aa/'||repeat('a',64)||'.html','original_sha256',repeat('a',64),
  'original_byte_length',123,'original_verified_at',now(),'original_content_type','text/html',
  'expected_depth',100,'observations',p,'parser_version','charts2-mdundo-page-upload-v1',
  'native_period_authority','unknown','method_revision',4,'captured_by','11111111-1111-4111-8111-111111111111',
  'verification_state','server_sha256_storage_readback',
  'operator_export_acknowledgement','I confirm this is the unmodified Mdundo Kenya Top Songs page captured at the stated time.');
 id:=public.charts2_commit_verified_original_v1(p);
 IF id IS NULL THEN RAISE EXCEPTION 'missing receipt'; END IF;
 IF public.charts2_commit_verified_original_v1(p)<>id THEN RAISE EXCEPTION 'idempotency'; END IF;
 BEGIN
   PERFORM public.charts2_commit_verified_original_v1(jsonb_set(p,'{source_key}','"apple_ke"'));
   RAISE EXCEPTION 'unexpected source accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
   PERFORM public.charts2_commit_verified_original_v1(jsonb_set(p,'{captured_by}','"22222222-2222-4222-8222-222222222222"'));
   RAISE EXCEPTION 'unexpected actor accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   PERFORM public.charts2_commit_verified_original_v1(jsonb_set(p,'{observed_at}',to_jsonb(now()-interval '25 hours')));
   RAISE EXCEPTION 'stale capture accepted';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
   PERFORM public.charts2_commit_verified_original_v1(jsonb_set(p,'{method_revision}','3'));
   RAISE EXCEPTION 'unapproved method accepted';
 EXCEPTION WHEN raise_exception THEN
   IF SQLERRM<>'charts2_source_method_not_admitted' THEN RAISE; END IF;
 END;
END $test$;
SELECT 'MDUNDO_SQL_TEST=PASS';
