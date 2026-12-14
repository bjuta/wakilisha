-- Retain reviewed receipt evidence and recognize previously approved labels.
-- No data rewrite, schema shape change, privilege change or publication.
-- Promote only after the native CLI creates the canonical migration filename.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
DO $retention$
DECLARE
  dep record; src pg_catalog.pg_proc%rowtype; dst pg_catalog.pg_proc%rowtype;
  body text; definition text; i integer;
BEGIN
  PERFORM platform_private.seo_snapshot_dependency_check_v1(true);
  FOR dep IN SELECT * FROM (VALUES
($wkretention$public.charts2_recording_determination_snapshot_v1()$wkretention$,$wkretention$dfaa46c889fb6d8e55d3acaa75397cf80136858aca48ed1b689d07ce1c058543$wkretention$,$wkretention$857720cbb164873bd9cda1d160b654eb457cec0e916444887745fa30a7a0a7c4$wkretention$,ARRAY[$wkretention$case when m.exact then false else
      m.appearance->>'title' is distinct from o.title or
      nullif(m.appearance->>'artist','') is distinct from o.artist
    end labels_changed$wkretention$]::text[],ARRAY[$wkretention$case when m.exact then false else not exists (
      -- Only explicitly reusable evidence still attached to this stable identity.
      -- The outer newest-review reuse gate continues to honour opt-out.
      select 1 from active reviewed
      where reviewed.recording_id=m.recording_id
        and reviewed.appearance->>'provider_key'=o.provider_key
        and reviewed.appearance->>'provider_track_id'=o.provider_track_id
        and reviewed.appearance->'reuse'='true'::jsonb
        and (reviewed.appearance->>'observed_at')::timestamptz<=o.observed_at
        and nullif(lower(btrim(regexp_replace((reviewed.appearance->>'title') COLLATE "C",'[[:space:]]+',' ','g'))),'') is not distinct from nullif(lower(btrim(regexp_replace((o.title) COLLATE "C",'[[:space:]]+',' ','g'))),'')
        and nullif(lower(btrim(regexp_replace((reviewed.appearance->>'artist') COLLATE "C",'[[:space:]]+',' ','g'))),'') is not distinct from nullif(lower(btrim(regexp_replace((o.artist) COLLATE "C",'[[:space:]]+',' ','g'))),'')
    ) end labels_changed$wkretention$]::text[]),
($wkretention$public.admin_save_charts2_recording_determination_v1(uuid,jsonb,jsonb)$wkretention$,$wkretention$f586aa662e6ae1b952d9630e287a5a2ca2de7ae790063c861ec294358a0770be$wkretention$,$wkretention$a66134f5a969efe70d204a7e380facf43238d17c2432a8655fdbedc72dee6e33$wkretention$,ARRAY[$wkretention$      appearances:=appearances||jsonb_build_array(a);$wkretention$]::text[],ARRAY[$wkretention$      -- Retain reviewed positions from other receipts, without admitting
      -- competing positions from the same receipt.
      if exists(select 1 from jsonb_array_elements(appearances) x(v)
        where x.v->>'receipt_id'=a->>'receipt_id')
      then raise exception 'charts2_determination_receipt_position_conflict';end if;
      appearances:=appearances||jsonb_build_array(a);$wkretention$]::text[])
  ) AS p(signature,old_sha,new_sha,old_tokens,new_tokens)
  LOOP
    SELECT * INTO STRICT src FROM pg_catalog.pg_proc WHERE oid=pg_catalog.to_regprocedure(dep.signature);
    IF pg_catalog.pg_get_userbyid(src.proowner) IS DISTINCT FROM 'postgres'
      OR encode(extensions.digest(src.prosrc,'sha256'),'hex') IS DISTINCT FROM dep.old_sha
    THEN RAISE EXCEPTION 'Recording evidence retention preimage drift: %',dep.signature; END IF;
    body:=src.prosrc;
    FOR i IN 1..cardinality(dep.old_tokens) LOOP
      IF length(body)-length(replace(body,dep.old_tokens[i],''))<>length(dep.old_tokens[i])
      THEN RAISE EXCEPTION 'Recording evidence retention patch anchor drift: %',dep.signature; END IF;
      body:=replace(body,dep.old_tokens[i],dep.new_tokens[i]);
    END LOOP;
    IF encode(extensions.digest(body,'sha256'),'hex') IS DISTINCT FROM dep.new_sha
    THEN RAISE EXCEPTION 'Recording evidence retention target drift: %',dep.signature; END IF;
    definition:=pg_catalog.pg_get_functiondef(src.oid);
    IF length(definition)-length(replace(definition,src.prosrc,''))<>length(src.prosrc)
    THEN RAISE EXCEPTION 'Recording evidence retention definition drift: %',dep.signature; END IF;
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
    THEN RAISE EXCEPTION 'Recording evidence retention unrelated authority changed: %',dep.signature; END IF;
  END LOOP;
  PERFORM platform_private.seo_snapshot_dependency_check_v1(true);
END $retention$;
COMMIT;
