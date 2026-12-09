\set ON_ERROR_STOP on
BEGIN READ ONLY;
DO $verify$
DECLARE t text; r text; c text;
BEGIN
 FOREACH t IN ARRAY ARRAY['wk_legal_terms_versions','wk_legal_terms_acceptances'] LOOP
  IF NOT coalesce((SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass('public.'||t)),false) THEN
   RAISE EXCEPTION 'terms_rls_missing: %',t;
  END IF;
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_table_privilege(r,'public.'||t,'UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      OR has_any_column_privilege(r,'public.'||t,'UPDATE,REFERENCES') THEN
    RAISE EXCEPTION 'terms_mutation_acl_invalid: % %',r,t;
   END IF;
  END LOOP;
 END LOOP;
 IF NOT has_table_privilege('anon','public.wk_legal_terms_versions','SELECT')
 OR NOT has_table_privilege('authenticated','public.wk_legal_terms_versions','SELECT')
 OR NOT has_table_privilege('authenticated','public.wk_legal_terms_acceptances','SELECT')
 OR has_any_column_privilege('anon','public.wk_legal_terms_acceptances','SELECT,INSERT')
 OR has_any_column_privilege('service_role','public.wk_legal_terms_acceptances','SELECT,INSERT')
 OR has_any_column_privilege('service_role','public.wk_legal_terms_versions','SELECT,INSERT')
 OR has_any_column_privilege('anon','public.wk_legal_terms_versions','INSERT')
 OR has_any_column_privilege('authenticated','public.wk_legal_terms_versions','INSERT')
 OR has_table_privilege('authenticated','public.wk_legal_terms_acceptances','INSERT')
 OR has_column_privilege('authenticated','public.wk_legal_terms_acceptances','accepted_at','INSERT') THEN
  RAISE EXCEPTION 'terms_table_acl_invalid';
 END IF;
 FOREACH c IN ARRAY ARRAY['user_id','version','document_sha256'] LOOP
  IF NOT has_column_privilege('authenticated','public.wk_legal_terms_acceptances',c,'INSERT') THEN
   RAISE EXCEPTION 'terms_receipt_column_acl_missing: %',c;
  END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND tablename IN ('wk_legal_terms_versions','wk_legal_terms_acceptances')) <> 3 THEN
  RAISE EXCEPTION 'terms_policy_count_invalid';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.wk_legal_terms_acceptances'::regclass
  AND contype='f' AND confrelid='auth.users'::regclass AND confdeltype='c') THEN
  RAISE EXCEPTION 'terms_retirement_cascade_missing';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.wk_legal_terms_acceptances'::regclass
  AND contype='f' AND confrelid='public.wk_legal_terms_versions'::regclass AND array_length(conkey,1)=2) THEN
  RAISE EXCEPTION 'terms_exact_document_fk_missing';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.wk_legal_terms_acceptances'::regclass
  AND contype='p' AND array_length(conkey,1)=2) THEN
  RAISE EXCEPTION 'terms_duplicate_fence_missing';
 END IF;
 IF (SELECT pg_get_expr(d.adbin,d.adrelid) FROM pg_attrdef d JOIN pg_attribute a ON a.attrelid=d.adrelid AND a.attnum=d.adnum
  WHERE d.adrelid='public.wk_legal_terms_acceptances'::regclass AND a.attname='accepted_at') IS DISTINCT FROM 'statement_timestamp()' THEN
  RAISE EXCEPTION 'terms_server_timestamp_missing';
 END IF;
 RAISE NOTICE 'WK_TERMS_ACCEPTANCE_ACL_READ_ONLY=PASS';
END $verify$;
ROLLBACK;
