-- Temporary schema/authority contract. Run after the exact disposable 324 -> 325 replay.
-- Behavior acceptance is still required before any operation may be enabled.
\set ON_ERROR_STOP on

do $operation_contract$
declare op platform_private.registry_operation_types%rowtype;
begin
  select * into strict op
  from platform_private.registry_operation_types
  where operation_key='registry.track.provider_link.recording_research_admit'
    and operation_version=1;

  if op.capability_key<>'admit_recording_registry_execution'
     or op.risk_class<>'high'
     or op.allowed_subject_types<>array['track']::text[]
     or not op.requires_existing_target
     or op.max_targets<>1
     or op.max_rows_ceiling<>1
     or op.max_grant_ttl_seconds<>300
     or op.requires_human_approval
     or not op.requires_verifier
     or op.enabled
  then
    raise exception 'Pass 3 provider-link operation contract drifted';
  end if;

  if not exists(select 1 from public.capability_definitions
    where capability_key='admit_recording_registry_execution'
      and domain='registry')
  then raise exception 'Pass 3 capability definition missing'; end if;

  if to_regclass('mizizi_private.recording_registry_execution_decisions_v1') is null
     or not (select relrowsecurity from pg_class
       where oid='mizizi_private.recording_registry_execution_decisions_v1'::regclass)
  then raise exception 'Pass 3 private execution decision ledger is not protected'; end if;
end
$operation_contract$;
\echo MIZIZI_PASS3_REGISTRY_EXECUTION_CONTRACT=PASS

do $youtube_lead_boundary$
declare attempt text; observation text;
begin
  select pg_get_functiondef(
    'mizizi_private.record_recording_research_source_attempt_v2(uuid,text,text,text[],text[],text,text,integer,integer)'::regprocedure
  ) into strict attempt;
  select pg_get_functiondef(
    'mizizi_private.record_recording_research_observation_v1(uuid,text,text,text,text,text,jsonb,text)'::regprocedure
  ) into strict observation;

  if position('p_provider=''youtube''' in attempt)=0
     or position('p_questions is distinct from array' in attempt)=0
     or position('p_expected_evidence is distinct from array' in attempt)=0
     or position('array[''isrc'']::text[]' in attempt)=0
     or position('youtube' in observation)>0
  then raise exception 'Pass 3 YouTube lead boundary drifted'; end if;
end
$youtube_lead_boundary$;
\echo MIZIZI_PASS3_YOUTUBE_LEAD_BOUNDARY=PASS

do $operation_family_contract$
declare expected record; actual platform_private.registry_operation_types%rowtype;
 admin_issue text;
begin
  for expected in select * from (values
    ('registry.track.provider_link.recording_research_admit',false),
    ('registry.track.recording_research_field.admit',false),
    ('registry.track.recording_research_media_asset_bind',false),
    ('registry.track.recording_research_link',false),
    ('registry.track.recording_research_create',false),
    ('registry.release.recording_research_create',false)
  ) as contract(operation_key,enabled)
  loop
    select * into strict actual from platform_private.registry_operation_types
     where platform_private.registry_operation_types.operation_key=expected.operation_key
       and operation_version=1;
    if actual.capability_key<>'admit_recording_registry_execution'
      or actual.risk_class<>'high' or not actual.requires_verifier
      or actual.requires_human_approval or actual.max_targets<>1
      or actual.max_rows_ceiling<>1 or actual.max_grant_ttl_seconds<>300
      or actual.enabled is distinct from expected.enabled
    then raise exception 'Pass 3 operation family contract drifted: %',expected.operation_key; end if;
  end loop;
  if exists(select 1 from platform_private.registry_operation_types
    where operation_version=1 and capability_key='admit_recording_registry_execution'
     and operation_key like '%credit%' and enabled)
  then raise exception 'Pass 3 unexpectedly enables credit or membership mutation'; end if;
  select pg_get_functiondef(
    'public.admin_issue_mizizi_recording_registry_execution_capability_v1(uuid,text[],timestamp with time zone,text)'::regprocedure
  ) into strict admin_issue;
  if position('o.enabled' in admin_issue)=0 then
    raise exception 'Pass 3 Admin capability issuer does not filter operation types by enabled status';
  end if;
end
$operation_family_contract$;
\echo MIZIZI_PASS3_OPERATION_FAMILIES=PASS

do $policy_payload_binding$
declare
  provider_candidate text;
  provider_issue text;
  provider_verify text;
  bf_candidate text;
  bf_issue text;
  bf_verify text;
  field_candidate text;
  field_issue text;
  field_verify text;
  media_issue text;
  media_execute text;
  media_verify text;
begin
  select pg_get_functiondef('mizizi_private.recording_registry_provider_link_candidate_v1(uuid,text,text)'::regprocedure)
    into strict provider_candidate;
  select pg_get_functiondef('mizizi_private.issue_recording_registry_provider_link_grant_v1(uuid,text,text)'::regprocedure)
    into strict provider_issue;
  select pg_get_functiondef('mizizi_private.verify_recording_registry_provider_link_v1(uuid)'::regprocedure)
    into strict provider_verify;
  select pg_get_functiondef('mizizi_private.recording_registry_identity_candidate_v1(uuid,text,text)'::regprocedure)
    into strict bf_candidate;
  select pg_get_functiondef('mizizi_private.issue_recording_registry_bf_grant_v1(uuid,text,text)'::regprocedure)
    into strict bf_issue;
  select pg_get_functiondef('mizizi_private.verify_recording_registry_bf_v1(uuid)'::regprocedure)
    into strict bf_verify;
  select pg_get_functiondef('mizizi_private.recording_registry_track_field_candidate_v1(uuid,text,text)'::regprocedure)
    into strict field_candidate;
  select pg_get_functiondef('mizizi_private.issue_recording_registry_track_field_grant_v1(uuid,text,text)'::regprocedure)
    into strict field_issue;
  select pg_get_functiondef('mizizi_private.verify_recording_registry_track_field_v1(uuid)'::regprocedure)
    into strict field_verify;
  select pg_get_functiondef('mizizi_private.issue_recording_registry_de_execution_grant_v1(uuid,text,text,uuid)'::regprocedure)
    into strict media_issue;
  select pg_get_functiondef('mizizi_private.execute_recording_registry_media_asset_bind_v1(uuid)'::regprocedure)
    into strict media_execute;
  select pg_get_functiondef('mizizi_private.verify_recording_registry_media_asset_bind_v1(uuid)'::regprocedure)
    into strict media_verify;

  if position('recording_enrichment_subject_v1(p_job,p_policy)' in provider_candidate)=0
     or position('policy_payload' in provider_issue)=0
     or position('policy_sha' in provider_issue)=0
     or position('policy_payload' in provider_verify)=0
     or position('digest' in provider_verify)=0
     or position('recording_enrichment_subject_v1' in provider_verify)=0
     or position('recording_enrichment_subject_v1(p_job,p_policy)' in bf_candidate)=0
     or position('policy_payload' in bf_issue)=0
     or position('policy_sha' in bf_issue)=0
     or position('policy_payload' in bf_verify)=0
     or position('digest' in bf_verify)=0
     or position('recording_enrichment_subject_v1' in bf_verify)=0
     or position('digest(p_policy' in field_candidate)=0
     or position('b.policy_sha' in field_candidate)=0
     or position('policy_payload' in field_issue)=0
     or position('policy_sha' in field_issue)=0
     or position('policy_payload' in field_verify)=0
     or position('digest' in field_verify)=0
     or position('recording_enrichment_subject_v1' in field_verify)=0
     or position('policy_payload' in media_issue)=0
     or position('policy_sha' in media_issue)=0
     or position('policy_payload' in media_execute)=0
     or position('digest' in media_execute)=0
     or position('recording_registry_de_candidate_v1' in media_execute)=0
     or position('policy_payload' in media_verify)=0
     or position('digest' in media_verify)=0
     or position('recording_enrichment_subject_v1' in media_verify)=0
  then
    raise exception 'Pass 3 raw policy payload and SHA bindings drifted across planners, executors or verifiers';
  end if;
end
$policy_payload_binding$;
\echo MIZIZI_PASS3_POLICY_PAYLOAD_BINDING=PASS

do $target_snapshot_replan$
declare field_plan text; media_plan text;
begin
  select pg_get_functiondef('mizizi_private.plan_recording_grant_registry_track_fields_v1(uuid,text)'::regprocedure)
    into strict field_plan;
  select pg_get_functiondef('mizizi_private.plan_recording_grant_registry_de_actions_v1(uuid,text)'::regprocedure)
    into strict media_plan;
  if position('issued_track_ids' in field_plan)=0
     or position('array_append(issued_track_ids' in field_plan)=0
     or position('issued_track_ids' in media_plan)=0
     or position('array_append(issued_track_ids' in media_plan)=0
     or position('coalesce(issued->>''operation_status'','''') not in(''failed'',''rejected'',''compensated'')' in field_plan)=0
     or position('coalesce(issued->>''operation_status'','''') not in(''failed'',''rejected'',''compensated'')' in media_plan)=0 then
    raise exception 'Pass 3 whole-Track operations must re-plan before issuing a second grant for the same Track snapshot';
  end if;
end
$target_snapshot_replan$;
\echo MIZIZI_PASS3_TARGET_SNAPSHOT_REPLAN=PASS

do $reverse_correction_contract$
declare provider_correct text; field_correct text; bf_correct text;
begin
  select pg_get_functiondef('mizizi_private.correct_recording_registry_provider_link_v1(uuid)'::regprocedure)
    into strict provider_correct;
  select pg_get_functiondef('mizizi_private.correct_recording_registry_track_field_v1(uuid)'::regprocedure)
    into strict field_correct;
  select pg_get_functiondef('mizizi_private.correct_recording_registry_bf_v1(uuid)'::regprocedure)
    into strict bf_correct;
  if position('dependent_media_binding_requires_reverse_correction' in provider_correct)=0
     or position($needle$'status','correction_required'$needle$ in provider_correct)=0
     or position('dependent_registry_operations_require_reverse_correction' in bf_correct)=0
     or position($needle$'status','correction_required'$needle$ in bf_correct)=0
     or position('correction_preserves_dependent_provider_link' in field_correct)=0
     or position($needle$'status','correction_required'$needle$ in field_correct)=0 then
    raise exception 'Pass 3 dependency blockers must remain retryable until reverse corrections finish';
  end if;
end
$reverse_correction_contract$;
\echo MIZIZI_PASS3_REVERSE_CORRECTION_RETRY=PASS

do $provider_partition_contract$
declare candidate_def text; planner_def text;
begin
  select pg_get_functiondef('mizizi_private.recording_registry_provider_link_candidate_v1(uuid,text,text)'::regprocedure)
    into strict candidate_def;
  select pg_get_functiondef('mizizi_private.plan_recording_grant_registry_provider_links_v1(uuid,text)'::regprocedure)
    into strict planner_def;
  if position('p_provider' in candidate_def)=0
     or position('multiple_verified_provider_objects_for_provider' in candidate_def)=0
     or position('recording_registry_provider_link_candidate_v1' in planner_def)=0
     or position('issue_recording_registry_provider_link_grant_v1' in planner_def)=0
     or position('apple_music' in planner_def)=0 or position('spotify' in planner_def)=0
     or position('musicbrainz' in planner_def)=0
  then raise exception 'Pass 3 provider candidates are not partitioned and independently planned by provider'; end if;
end
$provider_partition_contract$;
\echo MIZIZI_PASS3_PROVIDER_CANDIDATE_PARTITION=PASS

do $worker_boundary$
declare f text;
begin
  if to_regprocedure('mizizi_private.recording_registry_provider_link_candidate_v1(uuid,text)') is not null
     or to_regprocedure('mizizi_private.issue_recording_registry_provider_link_grant_v1(uuid,text)') is not null
  then raise exception 'Pass 3 provider-link helpers must keep a single unambiguous signature'; end if;

  foreach f in array array[
    'mizizi_private.recording_registry_provider_link_candidate_v1(uuid,text,text)',
    'mizizi_private.issue_recording_registry_provider_link_grant_v1(uuid,text,text)',
    'mizizi_private.execute_recording_registry_provider_link_v1(uuid)',
    'mizizi_private.verify_recording_registry_provider_link_v1(uuid)',
    'mizizi_private.correct_recording_registry_provider_link_v1(uuid)',
    'mizizi_private.plan_recording_grant_registry_provider_links_v1(uuid,text)',
    'mizizi_private.recording_registry_track_field_candidate_v1(uuid,text,text)',
    'mizizi_private.issue_recording_registry_track_field_grant_v1(uuid,text,text)',
    'mizizi_private.execute_recording_registry_track_field_v1(uuid)',
    'mizizi_private.verify_recording_registry_track_field_v1(uuid)',
    'mizizi_private.correct_recording_registry_track_field_v1(uuid)',
    'mizizi_private.plan_recording_grant_registry_track_fields_v1(uuid,text)',
    'mizizi_private.recording_registry_de_candidate_v1(uuid,text,text)',
    'mizizi_private.issue_recording_registry_de_execution_grant_v1(uuid,text,text,uuid)',
    'mizizi_private.execute_recording_registry_media_asset_bind_v1(uuid)',
    'mizizi_private.verify_recording_registry_media_asset_bind_v1(uuid)',
    'mizizi_private.correct_recording_registry_media_asset_bind_v1(uuid)',
    'mizizi_private.plan_recording_grant_registry_de_actions_v1(uuid,text)',
    'mizizi_private.execute_recording_registry_bf_v1(uuid,text)',
    'mizizi_private.verify_recording_registry_bf_v1(uuid)',
    'mizizi_private.correct_recording_registry_bf_v1(uuid)',
    'mizizi_private.plan_recording_grant_registry_bf_v1(uuid,text)'
  ] loop
    if to_regprocedure(f) is null
       or has_function_privilege('anon',f,'execute')
       or has_function_privilege('authenticated',f,'execute')
       or has_function_privilege('service_role',f,'execute')
       or has_function_privilege('mizizi_executor',f,'execute')
       or not has_function_privilege('mizizi_worker_a',f,'execute')
       or not has_function_privilege('mizizi_worker_b',f,'execute')
    then raise exception 'Pass 3 worker function boundary drifted: %',f; end if;
  end loop;

  if not has_function_privilege('authenticated',
       'public.admin_issue_mizizi_recording_registry_execution_capability_v1(uuid,text[],timestamp with time zone,text)','execute')
     or not has_function_privilege('authenticated',
       'public.admin_revoke_mizizi_recording_registry_execution_capability_v1(uuid,text)','execute')
     or has_function_privilege('anon',
       'public.admin_issue_mizizi_recording_registry_execution_capability_v1(uuid,text[],timestamp with time zone,text)','execute')
     or has_function_privilege('service_role',
       'public.admin_issue_mizizi_recording_registry_execution_capability_v1(uuid,text[],timestamp with time zone,text)','execute')
  then raise exception 'Pass 3 administrative capability boundary drifted'; end if;

  if has_table_privilege('mizizi_worker_a','mizizi_private.recording_registry_execution_decisions_v1','select')
     or has_table_privilege('mizizi_worker_a','mizizi_private.recording_registry_execution_decisions_v1','insert')
     or has_table_privilege('mizizi_worker_b','mizizi_private.recording_registry_execution_decisions_v1','select')
     or has_table_privilege('mizizi_worker_b','mizizi_private.recording_registry_execution_decisions_v1','insert')
     or has_table_privilege('anon','mizizi_private.recording_registry_execution_decisions_v1','select')
     or has_table_privilege('authenticated','mizizi_private.recording_registry_execution_decisions_v1','select')
     or has_table_privilege('service_role','mizizi_private.recording_registry_execution_decisions_v1','select')
  then raise exception 'Pass 3 workers can access the private decision ledger directly'; end if;

  if has_table_privilege('mizizi_worker_a','public.registry_track_provider_links','insert')
     or has_table_privilege('mizizi_worker_a','public.registry_track_provider_links','update')
     or has_table_privilege('mizizi_worker_a','public.registry_track_provider_links','delete')
     or has_table_privilege('mizizi_worker_b','public.registry_track_provider_links','insert')
     or has_table_privilege('mizizi_worker_b','public.registry_track_provider_links','update')
     or has_table_privilege('mizizi_worker_b','public.registry_track_provider_links','delete')
  then raise exception 'Pass 3 workers have direct provider-link table write privileges'; end if;

  if has_table_privilege('mizizi_worker_a','public.registry_tracks','update')
     or has_table_privilege('mizizi_worker_a','public.registry_tracks','insert')
     or has_table_privilege('mizizi_worker_a','public.registry_tracks','delete')
     or has_table_privilege('mizizi_worker_b','public.registry_tracks','update')
     or has_table_privilege('mizizi_worker_b','public.registry_tracks','insert')
     or has_table_privilege('mizizi_worker_b','public.registry_tracks','delete')
     or has_table_privilege('mizizi_worker_a','public.registry_releases','insert')
     or has_table_privilege('mizizi_worker_a','public.registry_releases','update')
     or has_table_privilege('mizizi_worker_a','public.registry_releases','delete')
     or has_table_privilege('mizizi_worker_b','public.registry_releases','insert')
     or has_table_privilege('mizizi_worker_b','public.registry_releases','update')
     or has_table_privilege('mizizi_worker_b','public.registry_releases','delete')
     or has_table_privilege('mizizi_worker_a','public.registry_track_artists','insert')
     or has_table_privilege('mizizi_worker_a','public.registry_track_artists','update')
     or has_table_privilege('mizizi_worker_a','public.registry_track_artists','delete')
     or has_table_privilege('mizizi_worker_b','public.registry_track_artists','insert')
     or has_table_privilege('mizizi_worker_b','public.registry_track_artists','update')
     or has_table_privilege('mizizi_worker_b','public.registry_track_artists','delete')
     or has_table_privilege('mizizi_worker_a','public.registry_release_tracks','insert')
     or has_table_privilege('mizizi_worker_a','public.registry_release_tracks','update')
     or has_table_privilege('mizizi_worker_a','public.registry_release_tracks','delete')
     or has_table_privilege('mizizi_worker_b','public.registry_release_tracks','insert')
     or has_table_privilege('mizizi_worker_b','public.registry_release_tracks','update')
     or has_table_privilege('mizizi_worker_b','public.registry_release_tracks','delete')
  then raise exception 'Pass 3 workers can bypass operation receipts with direct identity writes'; end if;
end
$worker_boundary$;
\echo MIZIZI_PASS3_WORKER_AUTH_BOUNDARY=PASS

do $authority_at_rest$
begin
  if exists(select 1 from platform_private.system_actor_capability_grants
    where actor_key='mizizi'
      and capability_key='admit_recording_registry_execution'
      and status='active'
      and valid_from<=now()
      and expires_at>now())
  then raise exception 'Pass 3 capability must not be granted at rest'; end if;
end
$authority_at_rest$;
\echo MIZIZI_PASS3_NO_AUTHORITY_AT_REST=PASS

do $execution_held$
begin
  if exists(select 1 from platform_private.registry_operation_types
    where operation_version=1
      and capability_key='admit_recording_registry_execution'
      and operation_key in (
        'registry.track.provider_link.recording_research_admit',
        'registry.track.recording_research_field.admit',
        'registry.track.recording_research_media_asset_bind',
        'registry.track.recording_research_link',
        'registry.track.recording_research_create',
        'registry.release.recording_research_create'
      ) and enabled)
  then raise exception 'Pass 3 exposed a mutation before positive and reversal behavior proofs'; end if;
end
$execution_held$;
\echo MIZIZI_PASS3_MUTATIONS_HELD_PENDING_BEHAVIOR_PROOF=PASS

do $admin_reconciliation_contract$
declare reader text;
begin
  select pg_get_functiondef(
    'public.admin_mizizi_recording_registry_execution_v1(uuid)'::regprocedure
  ) into strict reader;
  if position($needle$'current'$needle$ in reader)=0
     or position('registry_track_provider_links' in reader)=0
     or position('registry_tracks' in reader)=0
     or position('before' in reader)=0
     or position('proposed' in reader)=0
     or position('canonicalWriteEventId' in reader)=0
     or position('correctionWriteEventId' in reader)=0
  then raise exception 'Pass 3 Admin reconciliation does not expose before/current/proposed values and write history'; end if;
end
$admin_reconciliation_contract$;
\echo MIZIZI_PASS3_ADMIN_RECONCILIATION=PASS

-- This contract replay checks schema, authority and privilege invariants.
-- Behavioural mutation proofs are required before disabled B/F operations can
-- be enabled. The integrated enrichment replay records those receipts.
