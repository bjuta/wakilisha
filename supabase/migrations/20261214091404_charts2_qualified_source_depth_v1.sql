-- Qualified provider tail coverage. Only Mdundo ranks 1 through 98 or 99 may be partial.
-- Preserve the declared-depth score kernel, immutable historical manifests, source authority,
-- release approval, ACLs and the exact managed SEO resolver dependency fence.
-- All preimages and every individual patch anchor are pinned; no receipt or edition is modified.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
DO $qualified_depth$
DECLARE
  dep record; src pg_catalog.pg_proc%rowtype; dst pg_catalog.pg_proc%rowtype;
  body text; definition text; i integer;
BEGIN
  PERFORM platform_private.seo_snapshot_dependency_check_v1(true);
  FOR dep IN SELECT * FROM (VALUES
($wkpatch$platform_private.charts2_compute_recording_freeze_v2(jsonb)$wkpatch$,$wkpatch$ce334d557c56b36fcc2be83f4ba97494d2dfbd28bb03fd9485f2179f255ab1dc$wkpatch$,$wkpatch$47ffe9895ee818bd8d27f243fec6023dd76fa3cc6fb4abfc65b492106a53f801$wkpatch$,ARRAY[$wkpatch$rank_no int; previous_views numeric;$wkpatch$,$wkpatch$OR r->'expected_depth' IS DISTINCT FROM to_jsonb(depth) OR r->'observed_depth' IS DISTINCT FROM to_jsonb(depth)
     OR r->>'observed_status' IS DISTINCT FROM 'succeeded'
     OR jsonb_typeof(r->'observations') IS DISTINCT FROM 'array' OR jsonb_array_length(r->'observations')<>depth$wkpatch$,$wkpatch$seen:=array_append(seen,src);$wkpatch$,$wkpatch$rank_no NOT BETWEEN 1 AND depth OR rank_no=ANY(ranks)$wkpatch$,$wkpatch$(SELECT count(*) FROM validated)=600 AND (SELECT count(*) FROM obs)=600$wkpatch$]::text[],ARRAY[$wkpatch$rank_no int; observed int; expected_total int:=0; previous_views numeric;$wkpatch$,$wkpatch$OR r->'expected_depth' IS DISTINCT FROM to_jsonb(depth)
     OR NOT coalesce((r->'observed_depth'=to_jsonb(depth) AND r->>'observed_status'='succeeded')
       OR (src='mdundo_ke' AND r->'observed_depth' IN ('98'::jsonb,'99'::jsonb) AND r->>'observed_status'='partial_depth'),false)
     OR jsonb_typeof(r->'observations') IS DISTINCT FROM 'array' OR jsonb_array_length(r->'observations') IS DISTINCT FROM (r->>'observed_depth')::int$wkpatch$,$wkpatch$observed:=(r->>'observed_depth')::int; expected_total:=expected_total+observed;
   seen:=array_append(seen,src);$wkpatch$,$wkpatch$rank_no NOT BETWEEN 1 AND observed OR rank_no=ANY(ranks)$wkpatch$,$wkpatch$(SELECT count(*) FROM validated)=expected_total AND (SELECT count(*) FROM obs)=expected_total$wkpatch$]::text[]),
($wkpatch$platform_private.charts2_stage_recording_draft_core_v3(uuid,text,text,date)$wkpatch$,$wkpatch$24d5b5a14fd82efa0bd0e6743f02db7629b9e4b502fb25aee0599f725c6a0a9d$wkpatch$,$wkpatch$7539ad2c8beeeac5d7e17da302a90a7c393171e45326d587967a2a13c6100722$wkpatch$,ARRAY[$wkpatch$(o->>'observed_depth')::int,'succeeded',$wkpatch$]::text[],ARRAY[$wkpatch$(o->>'observed_depth')::int,o->>'observed_status',$wkpatch$]::text[]),
($wkpatch$platform_private.charts2_assert_recording_draft_v2(text)$wkpatch$,$wkpatch$da7b1dc85413edda452609577251ea2d2dd47bc72ca3bf893a2be7c7bbcb237a$wkpatch$,$wkpatch$a8bf793182f639f82f4c33df5df44b96082af8783c1f0adc06c923ed94962eef$wkpatch$,ARRAY[$wkpatch$t.coverage_status IS DISTINCT FROM 'succeeded'$wkpatch$]::text[],ARRAY[$wkpatch$t.coverage_status IS DISTINCT FROM o->>'observed_status'$wkpatch$]::text[]),
($wkpatch$public.charts2_public_recording_projection_v2(text)$wkpatch$,$wkpatch$9a39c340e1486d74e5eb20d63efd1ddf656dea9295beaa962798736067e7bd62$wkpatch$,$wkpatch$88903672c98e6d0c3487282177e19087a7bc5be9b33abaa65a5957ed482b2e20$wkpatch$,ARRAY[$wkpatch$WHERE t.coverage_payload IS DISTINCT FROM jsonb_build_object($wkpatch$,$wkpatch$c.edition_id=ed.id AND c.coverage_status='succeeded';$wkpatch$]::text[],ARRAY[$wkpatch$WHERE t.coverage_status IS DISTINCT FROM o->>'observed_status'
      OR t.source_count IS DISTINCT FROM (o->>'observed_depth')::int
      OR t.coverage_payload IS DISTINCT FROM jsonb_build_object($wkpatch$,$wkpatch$c.edition_id=ed.id AND (c.coverage_status='succeeded'
    OR (c.source_name='mdundo_ke' AND c.coverage_status='partial_depth'
      AND c.coverage_payload->'expected_depth'='100'::jsonb
      AND c.coverage_payload->'observed_depth' IN ('98'::jsonb,'99'::jsonb)
      AND c.source_count=(c.coverage_payload->>'observed_depth')::int));$wkpatch$]::text[]),
($wkpatch$platform_private.seo_snapshot_chart_v1(text)$wkpatch$,$wkpatch$a8c63757fe7b8eced3f828f2d0d6c42619ec2a71efea5e834f5fa19f0b647659$wkpatch$,$wkpatch$67c154cfe7de5f09cb98c8f8ff1d36da5ff1a9c61bca4a41422bdfd500fab31e$wkpatch$,ARRAY[$wkpatch$WHERE t.coverage_payload IS DISTINCT FROM jsonb_build_object($wkpatch$,$wkpatch$c.edition_id=ed.id AND c.coverage_status='succeeded';$wkpatch$]::text[],ARRAY[$wkpatch$WHERE t.coverage_status IS DISTINCT FROM o->>'observed_status'
      OR t.source_count IS DISTINCT FROM (o->>'observed_depth')::int
      OR t.coverage_payload IS DISTINCT FROM jsonb_build_object($wkpatch$,$wkpatch$c.edition_id=ed.id AND (c.coverage_status='succeeded'
    OR (c.source_name='mdundo_ke' AND c.coverage_status='partial_depth'
      AND c.coverage_payload->'expected_depth'='100'::jsonb
      AND c.coverage_payload->'observed_depth' IN ('98'::jsonb,'99'::jsonb)
      AND c.source_count=(c.coverage_payload->>'observed_depth')::int));$wkpatch$]::text[]),
($wkpatch$platform_private.seo_snapshot_dependency_manifest_v1()$wkpatch$,$wkpatch$23e9099c9ee3217f486e23623114724f8741f5cbed607fd6b455802f0004d1e4$wkpatch$,$wkpatch$61acc85f79c5c8fd8490525b2ec5b61915b5a8694bab2ccea9c2f41031d43146$wkpatch$,ARRAY[$wkpatch$9a39c340e1486d74e5eb20d63efd1ddf656dea9295beaa962798736067e7bd62$wkpatch$]::text[],ARRAY[$wkpatch$88903672c98e6d0c3487282177e19087a7bc5be9b33abaa65a5957ed482b2e20$wkpatch$]::text[])
  ) AS p(signature,old_sha,new_sha,old_tokens,new_tokens)
  LOOP
    SELECT * INTO STRICT src FROM pg_catalog.pg_proc WHERE oid=pg_catalog.to_regprocedure(dep.signature);
    IF pg_catalog.pg_get_userbyid(src.proowner) IS DISTINCT FROM 'postgres'
      OR encode(extensions.digest(src.prosrc,'sha256'),'hex') IS DISTINCT FROM dep.old_sha
    THEN RAISE EXCEPTION 'Qualified depth preimage drift: %',dep.signature; END IF;
    body:=src.prosrc;
    FOR i IN 1..cardinality(dep.old_tokens) LOOP
      IF length(body)-length(replace(body,dep.old_tokens[i],''))<>length(dep.old_tokens[i])
      THEN RAISE EXCEPTION 'Qualified depth patch anchor drift: %',dep.signature; END IF;
      body:=replace(body,dep.old_tokens[i],dep.new_tokens[i]);
    END LOOP;
    IF encode(extensions.digest(body,'sha256'),'hex') IS DISTINCT FROM dep.new_sha
    THEN RAISE EXCEPTION 'Qualified depth target drift: %',dep.signature; END IF;
    definition:=pg_catalog.pg_get_functiondef(src.oid);
    IF length(definition)-length(replace(definition,src.prosrc,''))<>length(src.prosrc)
    THEN RAISE EXCEPTION 'Qualified depth definition drift: %',dep.signature; END IF;
    EXECUTE replace(definition,src.prosrc,body);
    SELECT * INTO STRICT dst FROM pg_catalog.pg_proc WHERE oid=src.oid;
    IF dst.prosrc IS DISTINCT FROM body OR dst.proowner<>src.proowner
      OR dst.proacl IS DISTINCT FROM src.proacl OR dst.proconfig IS DISTINCT FROM src.proconfig
      OR dst.prosecdef<>src.prosecdef OR dst.provolatile<>src.provolatile
      OR dst.prolang<>src.prolang OR dst.prorettype<>src.prorettype
      OR dst.proargtypes<>src.proargtypes OR dst.proretset<>src.proretset
      OR dst.proallargtypes IS DISTINCT FROM src.proallargtypes
      OR dst.proargmodes IS DISTINCT FROM src.proargmodes
      OR dst.proargnames IS DISTINCT FROM src.proargnames
    THEN RAISE EXCEPTION 'Qualified depth unrelated authority changed: %',dep.signature; END IF;
  END LOOP;
  PERFORM platform_private.seo_snapshot_dependency_check_v1(true);
END $qualified_depth$;
COMMIT;
