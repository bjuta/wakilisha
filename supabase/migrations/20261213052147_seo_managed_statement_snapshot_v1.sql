-- REVIEW TEMPLATE ONLY. Not a generated Supabase migration filename.
-- These pure helpers retain the public image candidate recognized by the
-- canonical JS resolver. They never export raw provider payloads.
-- No table reads, mutations, or public API grants. The final migration must
-- be created by the accepted Supabase CLI and tested in the disposable DB.
CREATE FUNCTION platform_private.seo_snapshot_image_v1(p_value jsonb,p_depth integer)
RETURNS text LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER
SET search_path=pg_catalog AS $function$
DECLARE child jsonb; k text; v text; candidate text;
BEGIN
  IF p_value IS NULL OR jsonb_typeof(p_value)='null' THEN RETURN NULL; END IF;
  IF p_depth IS NULL OR p_depth<0 OR p_depth>16 OR octet_length(p_value::text)>1048576 THEN
    RAISE EXCEPTION USING ERRCODE='54000',MESSAGE='SEO image projection budget exceeded';
  END IF;
  IF jsonb_typeof(p_value)='string' THEN
    v:=p_value#>>'{}';
    -- ECMAScript String.trim whitespace and line terminators (not NEL).
    candidate:=btrim(v,chr(9)||chr(10)||chr(11)||chr(12)||chr(13)||chr(32)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279));
    IF candidate LIKE 'data:%' OR candidate LIKE 'http://%' OR candidate LIKE 'https://%' OR candidate LIKE '/%' THEN RETURN v; END IF;
    RETURN NULL;
  ELSIF jsonb_typeof(p_value)='array' THEN
    IF jsonb_array_length(p_value)>1000 THEN RAISE EXCEPTION 'SEO image array budget exceeded'; END IF;
    FOR child IN SELECT value FROM jsonb_array_elements(p_value) WITH ORDINALITY e(value,ordinal) ORDER BY ordinal LOOP
      candidate:=platform_private.seo_snapshot_image_v1(child,p_depth+1);
      IF candidate IS NOT NULL THEN RETURN candidate; END IF;
    END LOOP;
  ELSIF jsonb_typeof(p_value)='object' THEN
    FOREACH k IN ARRAY ARRAY['url','secure_url','src','href','images','image','artwork','cover','thumbnail','album','artist'] LOOP
      IF p_value ? k THEN
        candidate:=platform_private.seo_snapshot_image_v1(p_value->k,p_depth+1);
        IF candidate IS NOT NULL THEN RETURN candidate; END IF;
      END IF;
    END LOOP;
  END IF;
  RETURN NULL;
END $function$;
CREATE FUNCTION platform_private.seo_snapshot_metadata_v1(p_value jsonb,p_text_keys text[],p_image_keys text[])
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER
SET search_path=pg_catalog AS $function$
DECLARE k text; v jsonb; kind text; candidate text; result jsonb:='{}'::jsonb;
BEGIN
  IF p_value IS NULL OR jsonb_typeof(p_value)<>'object' THEN RETURN result; END IF;
  IF octet_length(p_value::text)>1048576 OR cardinality(p_text_keys)>100 OR cardinality(p_image_keys)>20 THEN
    RAISE EXCEPTION USING ERRCODE='54000',MESSAGE='SEO metadata projection budget exceeded';
  END IF;
  FOR k IN SELECT DISTINCT x FROM unnest(p_text_keys||p_image_keys) x LOOP
    IF NOT p_value ? k THEN CONTINUE; END IF;
    v:=p_value->k; kind:=jsonb_typeof(v);
    IF kind IN ('string','number','boolean','null') THEN
      result:=result||jsonb_build_object(k,v);
    ELSIF k=ANY(p_image_keys) THEN
      candidate:=platform_private.seo_snapshot_image_v1(v,0);
      -- Preserve object/array type: the renderer's metadata text lookup ignores
      -- them, even when the same key is also a textual Artist field.
      result:=result||jsonb_build_object(k,CASE WHEN kind='array' THEN CASE WHEN candidate IS NULL THEN '[]'::jsonb ELSE jsonb_build_array(candidate) END ELSE CASE WHEN candidate IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('url',candidate) END END);
    END IF;
  END LOOP;
  RETURN result;
END $function$;
REVOKE ALL ON FUNCTION platform_private.seo_snapshot_image_v1(jsonb,integer) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION platform_private.seo_snapshot_metadata_v1(jsonb,text[],text[]) FROM PUBLIC,anon,authenticated,service_role;
-- Both functions operate only on values explicitly supplied by the read-only
-- caller. They do not acquire authority to read any additional relation.
DO $grant$ BEGIN
  IF to_regrole('supabase_read_only_user') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION platform_private.seo_snapshot_image_v1(jsonb,integer) TO supabase_read_only_user;
    GRANT EXECUTE ON FUNCTION platform_private.seo_snapshot_metadata_v1(jsonb,text[],text[]) TO supabase_read_only_user;
  END IF;
END $grant$;

-- Candidate template; allocate migration version with approved Supabase CLI.
-- Private SEO copies only; preserve original resolvers, roles and ACLs.
CREATE FUNCTION platform_private.seo_snapshot_dependency_manifest_v1()
RETURNS TABLE(original text,clone text,volatility text,body_sha text,old_tokens text[],new_tokens text[])
LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=pg_catalog AS $manifest$
VALUES
('public.resolve_media_asset_delivery(uuid,uuid,uuid,text)','platform_private.seo_snapshot_media_delivery_v1(uuid,uuid,uuid,text)','v','5ff6e807e87f177064eafe437ca3dab8106da954f7f73210186812980cd684dc',ARRAY[]::text[],ARRAY[]::text[]),
('editorial.playlist_publication_payload_safety_v1(uuid,jsonb)','platform_private.seo_snapshot_playlist_safety_v1(uuid,jsonb)','s','79e5fdb9f01c71c7f80a8e850c7ef812a5bde42ad960a9d951413d0515ec485c',ARRAY[$patch$public.resolve_media_asset_delivery($patch$]::text[],ARRAY[$patch$platform_private.seo_snapshot_media_delivery_v1($patch$]::text[]),
('public.list_public_playlists(integer,timestamptz,uuid)','platform_private.seo_snapshot_playlists_v1(integer,timestamptz,uuid)','s','5d5bccee24166cedbe1f0723039fb4f8ae5666e1e712676a5e7dbc1b121347d1',ARRAY[$patch$editorial.playlist_publication_payload_safety_v1($patch$]::text[],ARRAY[$patch$platform_private.seo_snapshot_playlist_safety_v1($patch$]::text[]),
('public.charts2_public_recording_projection_v2(text)','platform_private.seo_snapshot_chart_v1(text)','s','9a39c340e1486d74e5eb20d63efd1ddf656dea9295beaa962798736067e7bd62',ARRAY[$patch$IF auth.jwt()->>'role' IS DISTINCT FROM 'service_role' AND NOT (
    (current_setting('role', true) = 'supabase_read_only_user'
     OR (current_setting('role', true) = 'none' AND session_user = 'supabase_read_only_user'))
    AND current_setting('transaction_read_only') = 'on'
    AND current_setting('transaction_isolation') IN ('repeatable read','serializable')
  ) THEN$patch$]::text[],ARRAY[$patch$IF NOT ((current_setting('role', true) = 'supabase_read_only_user' OR (current_setting('role', true) = 'none' AND session_user = 'supabase_read_only_user')) AND current_setting('transaction_read_only') = 'on') THEN$patch$]::text[]),
('editorial.seo_governed_publication_evidence_v1()','platform_private.seo_snapshot_evidence_v1()','s','312c6b8e8f204e66129da916c87bf9ec1bd8d2bbd58f9c352c4cf82ebcbd9680',ARRAY[$patch$
      OR current_setting('transaction_isolation') NOT IN ('repeatable read','serializable')$patch$,$patch$public.list_public_playlists($patch$]::text[],ARRAY[$patch$$patch$,$patch$platform_private.seo_snapshot_playlists_v1($patch$]::text[]),
('editorial.seo_governed_public_rows_v1()','platform_private.seo_snapshot_public_rows_v1()','s','7240f02a89312af0f80c8bff056da5c1f24c7928230b88c084a4ae8fa833e811',ARRAY[$patch$
      OR current_setting('transaction_isolation') NOT IN ('repeatable read','serializable')$patch$,$patch$public.list_public_playlists($patch$,$patch$public.charts2_public_recording_projection_v2($patch$]::text[],ARRAY[$patch$$patch$,$patch$platform_private.seo_snapshot_playlists_v1($patch$,$patch$platform_private.seo_snapshot_chart_v1($patch$]::text[]),
('editorial.list_current_public_person_work(uuid)',NULL,'s','8f178767c428e1150c6a82b46a8e89d49289d83ca92d94d2617609237b3101da',ARRAY[]::text[],ARRAY[]::text[]),
('editorial.resolve_credit_person(uuid)',NULL,'s','06f755e5a869be7273fe89129ff1687b1a6ab678d64e56716111de007f22732b',ARRAY[]::text[],ARRAY[]::text[]),
('editorial.resolve_person_presentation(uuid)',NULL,'s','bb5f0d30b345a2eacbf9d39e6ad9cebeaac92e00a0f006086a3a587238c528ef',ARRAY[]::text[],ARRAY[]::text[]),
('media.usage_role_requires_stability(text)',NULL,'i','85391cc4f765571cad936c5de7795e48f9835b691868e533a059edbaf80cfd02',ARRAY[]::text[],ARRAY[]::text[]),
('messaging.assert_media_file_not_safety_contained_v1(uuid)',NULL,'s','d1a7b9f37a3f71c2cb67fa5321a88e544244b0e44b7b90ed8b898593b2e3b113',ARRAY[]::text[],ARRAY[]::text[]),
('messaging.media_file_is_safety_contained(uuid)',NULL,'s','dc8697a6cbaf83eed87721a109c7ff7d5636762474284c43a28591cb2a368106',ARRAY[]::text[],ARRAY[]::text[]),
('platform_private.charts2_public_edition_id_v2(uuid)',NULL,'i','88d01bb8e1625681b0a04d3f8b3f3a754d9c7b9e3f96b833f12c018992336483',ARRAY[]::text[],ARRAY[]::text[]),
('public.get_public_organization(text)',NULL,'s','2313c8bcffc9fb3b87c724810d6861b4f5dd78166c8d6ae9e5080c8019d84340',ARRAY[]::text[],ARRAY[]::text[]),
('public.get_public_person(text)',NULL,'s','f0b68f9cbfc47005f42713468dffc9eba8f13e6302272371b31c65a19bc5c9db',ARRAY[]::text[],ARRAY[]::text[]),
('public.list_public_article_author_organization_paths(text)',NULL,'s','9f6258ea2efbca0c87aa9fcde7327b546fef5e4dcd67bd77fe382795b8aa01e9',ARRAY[]::text[],ARRAY[]::text[]),
('public.list_public_organization_work(uuid,integer,timestamptz,uuid)',NULL,'s','87c27382bc0ab47f4005510925e5e967d36d86854c697893fea7ff78ed2b7f19',ARRAY[]::text[],ARRAY[]::text[])
$manifest$;
ALTER FUNCTION platform_private.seo_snapshot_dependency_manifest_v1() OWNER TO postgres;
REVOKE ALL ON FUNCTION platform_private.seo_snapshot_dependency_manifest_v1() FROM PUBLIC,anon,authenticated,service_role,supabase_read_only_user;
CREATE FUNCTION platform_private.seo_snapshot_dependency_check_v1(p_require_clones boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $guard$
DECLARE dep record; src pg_proc%rowtype; dst pg_proc%rowtype; body text; i int;
BEGIN
  FOR dep IN SELECT * FROM platform_private.seo_snapshot_dependency_manifest_v1() LOOP
    SELECT * INTO STRICT src FROM pg_proc WHERE oid=to_regprocedure(dep.original);
    IF src.provolatile::text<>dep.volatility OR pg_get_userbyid(src.proowner)<>'postgres'
      OR encode(extensions.digest(src.prosrc,'sha256'),'hex')<>dep.body_sha THEN
      RAISE EXCEPTION USING ERRCODE='55000', MESSAGE='SEO snapshot resolver preimage drift: '||dep.original;
    END IF;
    IF dep.clone IS NULL THEN CONTINUE; END IF;
    IF NOT src.prosecdef THEN RAISE EXCEPTION 'SEO source definer changed'; END IF;
    body:=src.prosrc;
    FOR i IN 1..cardinality(dep.old_tokens) LOOP
      IF length(body)-length(replace(body,dep.old_tokens[i],''))<>length(dep.old_tokens[i]) THEN
        RAISE EXCEPTION 'SEO snapshot patch anchor changed: %',dep.original;
      END IF;
      body:=replace(body,dep.old_tokens[i],dep.new_tokens[i]);
    END LOOP;
    IF p_require_clones THEN
      SELECT * INTO STRICT dst FROM pg_proc WHERE oid=to_regprocedure(dep.clone);
      IF dst.prosrc IS DISTINCT FROM body OR dst.provolatile<>'s' OR NOT dst.prosecdef OR dst.proowner<>src.proowner
        OR dst.proconfig IS DISTINCT FROM src.proconfig OR dst.prolang<>src.prolang OR dst.prorettype<>src.prorettype
        OR dst.proargtypes<>src.proargtypes OR dst.proretset<>src.proretset OR dst.proallargtypes IS DISTINCT FROM src.proallargtypes
        OR dst.proargmodes IS DISTINCT FROM src.proargmodes OR dst.proargnames IS DISTINCT FROM src.proargnames THEN
        RAISE EXCEPTION 'SEO snapshot clone drift: %',dep.clone;
      END IF;
      IF EXISTS(SELECT 1 FROM aclexplode(coalesce(dst.proacl,acldefault('f',dst.proowner))) a
         WHERE a.privilege_type='EXECUTE' AND a.grantee<>dst.proowner
)
         OR has_function_privilege('anon',dst.oid,'EXECUTE') OR has_function_privilege('authenticated',dst.oid,'EXECUTE') OR has_function_privilege('service_role',dst.oid,'EXECUTE')
         OR has_function_privilege('supabase_read_only_user',dst.oid,'EXECUTE') THEN
        RAISE EXCEPTION 'SEO snapshot clone ACL drift: %',dep.clone;
      END IF;
    END IF;
  END LOOP;
  RETURN true;
END $guard$;
ALTER FUNCTION platform_private.seo_snapshot_dependency_check_v1(boolean) OWNER TO postgres;
REVOKE ALL ON FUNCTION platform_private.seo_snapshot_dependency_check_v1(boolean) FROM PUBLIC,anon,authenticated,service_role,supabase_read_only_user;
DO $install$
DECLARE dep record; src pg_proc%rowtype; definition text; original_name text; target_name text; body text; i int;
BEGIN
  PERFORM set_config('search_path','pg_catalog',true);
  PERFORM platform_private.seo_snapshot_dependency_check_v1(false);
  FOR dep IN SELECT * FROM platform_private.seo_snapshot_dependency_manifest_v1() WHERE clone IS NOT NULL ORDER BY array_position(ARRAY['platform_private.seo_snapshot_media_delivery_v1(uuid,uuid,uuid,text)','platform_private.seo_snapshot_playlist_safety_v1(uuid,jsonb)','platform_private.seo_snapshot_playlists_v1(integer,timestamptz,uuid)','platform_private.seo_snapshot_chart_v1(text)','platform_private.seo_snapshot_evidence_v1()','platform_private.seo_snapshot_public_rows_v1()']::text[],clone) LOOP
    IF to_regprocedure(dep.clone) IS NOT NULL THEN RAISE EXCEPTION 'SEO clone already exists'; END IF;
    SELECT * INTO STRICT src FROM pg_proc WHERE oid=to_regprocedure(dep.original);
    body:=src.prosrc;
    FOR i IN 1..cardinality(dep.old_tokens) LOOP
      body:=replace(body,dep.old_tokens[i],dep.new_tokens[i]);
    END LOOP;
    definition:=pg_get_functiondef(src.oid);
    original_name:=split_part(dep.original,'(',1);
    target_name:=split_part(dep.clone,'(',1);
    IF left(definition,length('CREATE OR REPLACE FUNCTION '||original_name||'('))<>'CREATE OR REPLACE FUNCTION '||original_name||'('
      OR length(definition)-length(replace(definition,src.prosrc,''))<>length(src.prosrc) THEN
      RAISE EXCEPTION 'Unexpected canonical resolver definition: %',dep.original;
    END IF;
    definition:='CREATE FUNCTION '||target_name||substr(definition,length('CREATE OR REPLACE FUNCTION '||original_name)+1);
    EXECUTE replace(definition,src.prosrc,body);
    EXECUTE 'ALTER FUNCTION '||dep.clone||' OWNER TO postgres';
    EXECUTE 'ALTER FUNCTION '||dep.clone||' STABLE';
    EXECUTE 'REVOKE ALL ON FUNCTION '||dep.clone||' FROM PUBLIC,anon,authenticated,service_role,supabase_read_only_user';
  END LOOP;
  PERFORM platform_private.seo_snapshot_dependency_check_v1(true);
END $install$;
CREATE FUNCTION platform_private.seo_snapshot_guard_v1()
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $guard$
BEGIN
  IF NOT (current_setting('role',true)='supabase_read_only_user' OR (current_setting('role',true)='none' AND session_user='supabase_read_only_user')) THEN
    RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='SEO snapshot requires dedicated reader';
  END IF;
  IF current_setting('transaction_read_only')<>'on' THEN
    RAISE EXCEPTION USING ERRCODE='25006',MESSAGE='SEO snapshot requires read-only statement';
  END IF;
  RETURN platform_private.seo_snapshot_dependency_check_v1(true);
END $guard$;
ALTER FUNCTION platform_private.seo_snapshot_guard_v1() OWNER TO postgres;
REVOKE ALL ON FUNCTION platform_private.seo_snapshot_guard_v1() FROM PUBLIC,anon,authenticated,service_role,supabase_read_only_user;
-- The reader may not invoke the unguarded copies or the guard independently.
CREATE FUNCTION platform_private.seo_snapshot_resolver_bundle_v1()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $bundle$
BEGIN
  IF NOT platform_private.seo_snapshot_guard_v1() THEN RAISE EXCEPTION 'SEO dependency verification failed'; END IF;
  RETURN jsonb_build_object('publicationEvidence',platform_private.seo_snapshot_evidence_v1(),
    'publicRows',platform_private.seo_snapshot_public_rows_v1());
END $bundle$;
ALTER FUNCTION platform_private.seo_snapshot_resolver_bundle_v1() OWNER TO postgres;
REVOKE ALL ON FUNCTION platform_private.seo_snapshot_resolver_bundle_v1() FROM PUBLIC,anon,authenticated,service_role,supabase_read_only_user;
GRANT EXECUTE ON FUNCTION platform_private.seo_snapshot_resolver_bundle_v1() TO supabase_read_only_user;
