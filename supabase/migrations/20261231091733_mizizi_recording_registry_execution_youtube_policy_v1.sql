-- Bind fresh grants to the currently deployed YouTube-lead policy and expose
-- only the first Registry operation after its isolated behavior replay.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

select pg_catalog.pg_advisory_xact_lock(
  pg_catalog.hashtextextended('mizizi-recording-registry-youtube-policy-v1',0)
);

do $policy_pin$
declare
  definition text;
  old_sha constant text := '9ca4015af2d5b5e5e9031ede676cd21262f0733ec258d082898c49889f4a3011';
  new_sha constant text := '2380b4c4029ec08a76754bd24af687a562120c4d7baf1e53527bc45b0e7a9ef7';
begin
  select pg_get_functiondef(
    'public.admin_approve_mizizi_recording_research_grant_v1(text,text,text,uuid[],text[],text,timestamp with time zone,text)'::regprocedure
  ) into strict definition;
  if position(old_sha in definition)>0 then
    if (length(definition)-length(replace(definition,old_sha,'')))/length(old_sha)<>1 then
      raise exception 'Admin research policy pin is ambiguous';
    end if;
    execute replace(definition,old_sha,new_sha);
  elsif position(new_sha in definition)=0 or position(old_sha in definition)>0 then
    raise exception 'Admin research policy pin is neither the expected prior nor current policy';
  end if;
end
$policy_pin$;

do $youtube_isrc_lead$
declare
  definition text;
  old_rule constant text := $needle$or (r ? 'provider' and coalesce(r->>'provider','') not in ('apple_music','spotify','musicbrainz'))$needle$;
  new_rule constant text := $needle$or (r ? 'provider' and coalesce(r->>'provider','') not in ('apple_music','spotify','musicbrainz','youtube'))
   or (r->>'provider'='youtube' and r->>'sourceClass'<>'lead')$needle$;
begin
  select pg_get_functiondef(
    'mizizi_private.recording_isrc_assessment_v2(uuid,text,text)'::regprocedure
  ) into strict definition;
  if position(old_rule in definition)>0 then
    if (length(definition)-length(replace(definition,old_rule,'')))/length(old_rule)<>1 then
      raise exception 'Recording ISRC provider allow-list is ambiguous';
    end if;
    execute replace(definition,old_rule,new_rule);
  elsif position(new_rule in definition)=0 then
    raise exception 'Recording ISRC provider allow-list differs from the expected contract';
  end if;
end
$youtube_isrc_lead$;

do $admitted_evidence_only$
declare
  definition text;
  old_filter constant text := $needle$where r.class in ('primary_authority','independent_reporting')$needle$;
  new_filter constant text := $needle$where exists (
    select 1 from jsonb_array_elements(coalesce(a->'evidence','[]'::jsonb)) admitted
    where admitted->>'id'=e.id::text
      and admitted->>'fingerprint'=e.assertion_fingerprint
  )$needle$;
begin
  select pg_get_functiondef(
    'mizizi_private.recording_enrichment_assessment_v1(uuid,text)'::regprocedure
  ) into strict definition;
  if position(old_filter in definition)>0 then
    if (length(definition)-length(replace(definition,old_filter,'')))/length(old_filter)<>1 then
      raise exception 'Recording enrichment source filter is ambiguous';
    end if;
    execute replace(definition,old_filter,new_filter);
  elsif position(new_filter in definition)=0 then
    raise exception 'Recording enrichment source filter differs from the expected contract';
  end if;
end
$admitted_evidence_only$;

do $enable_provider_link$
declare operation_count integer; enabled_count integer;
begin
  select count(*) into operation_count
  from platform_private.registry_operation_types
  where capability_key='admit_recording_registry_execution' and operation_version=1;
  if operation_count<>6 then
    raise exception 'Pass 3 Registry operation family is missing or ambiguous';
  end if;
  if exists(
    select 1 from platform_private.registry_operation_types
    where capability_key='admit_recording_registry_execution' and operation_version=1
      and (risk_class<>'high' or not requires_verifier or requires_human_approval
        or max_targets<>1 or max_rows_ceiling<>1 or max_grant_ttl_seconds<>300)
  ) then raise exception 'Pass 3 Registry operation bounds drifted'; end if;

  update platform_private.registry_operation_types
  set enabled=true
  where operation_key='registry.track.provider_link.recording_research_admit'
    and operation_version=1
    and capability_key='admit_recording_registry_execution'
    and allowed_subject_types=array['track']::text[]
    and requires_existing_target and max_targets=1 and max_rows_ceiling=1
    and max_grant_ttl_seconds=300 and not requires_human_approval and requires_verifier;
  if not found then raise exception 'Pass 3 provider-link operation did not match its reviewed contract'; end if;

  select count(*) into enabled_count
  from platform_private.registry_operation_types
  where capability_key='admit_recording_registry_execution' and operation_version=1 and enabled;
  if enabled_count<>1 or not exists(
    select 1 from platform_private.registry_operation_types
    where operation_key='registry.track.provider_link.recording_research_admit'
      and operation_version=1 and enabled
  ) then raise exception 'Only the reviewed provider-link operation may be enabled'; end if;
end
$enable_provider_link$;

commit;
