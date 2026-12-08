\set ON_ERROR_STOP on
-- Disposable database only. No publication or user fixture persists.
BEGIN;
DO $proof$
DECLARE
 a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
 h text:=repeat('a',64); n bigint; accepted timestamptz;
BEGIN
 IF EXISTS (SELECT 1 FROM public.wk_legal_terms_versions) OR EXISTS (SELECT 1 FROM public.wk_legal_terms_acceptances) THEN
  RAISE EXCEPTION 'STOP: fixture requires empty inactive Terms foundation';
 END IF;
 INSERT INTO auth.users(id,aud,role,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at,is_sso_user,is_anonymous)
 SELECT u,'authenticated','authenticated','terms-proof-'||u::text||'@example.invalid',
 '{"provider":"email","providers":["email"]}'::jsonb,'{"name":"Terms rollback verifier","fixture":"rollback-only"}'::jsonb,
 now(),now(),false,false FROM unnest(ARRAY[a,b]) AS u;
 -- Explicit historical/current/future fixtures, never Production legal releases.
 INSERT INTO public.wk_legal_terms_versions(version,document_sha256,operator_name,effective_at) VALUES
 ('1.0',h,'Rollback fixture',now()-interval '2 days'),
 ('2.0',h,'Rollback fixture',now()-interval '1 day'),
 ('3.0',h,'Rollback fixture',now()+interval '1 day');

 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 PERFORM set_config('request.jwt.claim.sub','',true);
 SET LOCAL ROLE anon;
 SELECT count(*) INTO n FROM public.wk_legal_terms_versions;
 IF n<>2 THEN RAISE EXCEPTION 'terms_anon_public_versions_invalid'; END IF;
 BEGIN
  PERFORM 1 FROM public.wk_legal_terms_acceptances;
  RAISE EXCEPTION 'terms_anon_receipt_read_allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;

 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',a,'is_anonymous',false)::text,true);
 PERFORM set_config('request.jwt.claim.sub',a::text,true);
 SET LOCAL ROLE authenticated;
 BEGIN
  INSERT INTO public.wk_legal_terms_acceptances(user_id,version,document_sha256) VALUES(b,'2.0',h);
  RAISE EXCEPTION 'terms_cross_account_insert_allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  INSERT INTO public.wk_legal_terms_acceptances(user_id,version,document_sha256) VALUES(a,'1.0',h);
  RAISE EXCEPTION 'terms_old_version_insert_allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  INSERT INTO public.wk_legal_terms_acceptances(user_id,version,document_sha256) VALUES(a,'3.0',h);
  RAISE EXCEPTION 'terms_future_version_insert_allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  INSERT INTO public.wk_legal_terms_acceptances(user_id,version,document_sha256) VALUES(a,'2.0',repeat('b',64));
  RAISE EXCEPTION 'terms_wrong_digest_insert_allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  INSERT INTO public.wk_legal_terms_acceptances(user_id,version,document_sha256,accepted_at) VALUES(a,'2.0',h,now()-interval '3 days');
  RAISE EXCEPTION 'terms_client_timestamp_allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 INSERT INTO public.wk_legal_terms_acceptances(user_id,version,document_sha256) VALUES(a,'2.0',h) RETURNING accepted_at INTO accepted;
 IF accepted IS DISTINCT FROM statement_timestamp() THEN RAISE EXCEPTION 'terms_server_timestamp_invalid'; END IF;
 BEGIN
  INSERT INTO public.wk_legal_terms_acceptances(user_id,version,document_sha256) VALUES(a,'2.0',h);
  RAISE EXCEPTION 'terms_duplicate_receipt_allowed';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
  UPDATE public.wk_legal_terms_acceptances SET accepted_at=now() WHERE user_id=a;
  RAISE EXCEPTION 'terms_receipt_update_allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  DELETE FROM public.wk_legal_terms_acceptances WHERE user_id=a;
  RAISE EXCEPTION 'terms_receipt_delete_allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;

 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',b,'is_anonymous',true)::text,true);
 PERFORM set_config('request.jwt.claim.sub',b::text,true);
 SET LOCAL ROLE authenticated;
 BEGIN
  INSERT INTO public.wk_legal_terms_acceptances(user_id,version,document_sha256) VALUES(b,'2.0',h);
  RAISE EXCEPTION 'terms_anonymous_auth_insert_allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 RESET ROLE;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',b,'is_anonymous',false)::text,true);
 SET LOCAL ROLE authenticated;
 SELECT count(*) INTO n FROM public.wk_legal_terms_acceptances WHERE user_id=a;
 IF n<>0 THEN RAISE EXCEPTION 'terms_cross_account_receipt_read_allowed'; END IF;
 INSERT INTO public.wk_legal_terms_acceptances(user_id,version,document_sha256) VALUES(b,'2.0',h);
 SELECT count(*) INTO n FROM public.wk_legal_terms_acceptances;
 IF n<>1 THEN RAISE EXCEPTION 'terms_own_receipt_read_invalid'; END IF;
 RESET ROLE;
 SET CONSTRAINTS ALL IMMEDIATE;
 IF (SELECT count(*) FROM public.wk_legal_terms_acceptances)<>2 THEN RAISE EXCEPTION 'terms_fixture_receipt_count_invalid'; END IF;
 RAISE NOTICE 'WK_TERMS_ACCEPTANCE_DISPOSABLE_SQL=PASS';
END $proof$;
ROLLBACK;
DO $empty$
BEGIN
 IF EXISTS (SELECT 1 FROM public.wk_legal_terms_versions) OR EXISTS (SELECT 1 FROM public.wk_legal_terms_acceptances) THEN
  RAISE EXCEPTION 'terms_fixture_persisted';
 END IF;
 RAISE NOTICE 'WK_TERMS_INACTIVE_EMPTY_STATE=PASS';
END $empty$;
