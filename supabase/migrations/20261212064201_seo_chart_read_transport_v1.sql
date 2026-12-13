-- SEO dedicated reader transport for the existing governed Chart projection.
-- Keep the service JWT transport and all Chart release-integrity checks intact.
-- Do not grant EXECUTE to the reader: only the private SEO SECURITY DEFINER
-- function may reach this resolver while the dedicated reader is selected.
DO $seo_chart_transport$
DECLARE
  f regprocedure := 'public.charts2_public_recording_projection_v2(text)'::regprocedure;
  old_body text;
  old_def text;
  old_acl aclitem[];
  old_owner oid;
  old_config text[];
  old_guard constant text := $old$IF auth.jwt()->>'role' IS DISTINCT FROM 'service_role' THEN$old$;
  new_guard constant text := $new$IF auth.jwt()->>'role' IS DISTINCT FROM 'service_role' AND NOT (
    (current_setting('role', true) = 'supabase_read_only_user'
     OR (current_setting('role', true) = 'none' AND session_user = 'supabase_read_only_user'))
    AND current_setting('transaction_read_only') = 'on'
    AND current_setting('transaction_isolation') IN ('repeatable read','serializable')
  ) THEN$new$;
BEGIN
  SELECT prosrc, proacl, proowner, proconfig INTO STRICT old_body,old_acl,old_owner,old_config
    FROM pg_catalog.pg_proc WHERE oid=f AND prosecdef AND provolatile='s';
  IF encode(extensions.digest(old_body,'sha256'),'hex') IS DISTINCT FROM 'd00e52e3c50cd32265bd8dcb7d5e018fecf4b1c5a595f3f4aec0c11077c2e792'
     OR pg_catalog.pg_get_userbyid(old_owner) IS DISTINCT FROM 'postgres'
     OR NOT has_function_privilege('service_role',f,'EXECUTE')
     OR has_function_privilege('anon',f,'EXECUTE')
     OR has_function_privilege('authenticated',f,'EXECUTE')
     OR (to_regrole('supabase_read_only_user') IS NOT NULL AND has_function_privilege('supabase_read_only_user',f,'EXECUTE'))
     OR length(old_body)-length(replace(old_body,old_guard,'')) <> length(old_guard)
  THEN RAISE EXCEPTION 'SEO Chart transport preimage or ACL mismatch'; END IF;
  old_def := pg_catalog.pg_get_functiondef(f);
  IF length(old_def)-length(replace(old_def,old_guard,'')) <> length(old_guard)
  THEN RAISE EXCEPTION 'SEO Chart transport definition mismatch'; END IF;
  EXECUTE replace(old_def,old_guard,new_guard);
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p WHERE p.oid=f AND p.prosecdef AND p.provolatile='s'
    AND p.proowner=old_owner AND p.proacl IS NOT DISTINCT FROM old_acl AND p.proconfig IS NOT DISTINCT FROM old_config
    AND p.prosrc=replace(old_body,old_guard,new_guard))
  THEN RAISE EXCEPTION 'SEO Chart transport changed unrelated authority'; END IF;
END $seo_chart_transport$;
