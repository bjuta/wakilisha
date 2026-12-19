-- Preserve the existing shared stage uniqueness fence and immutable receipt
-- history; distinguish only verified Recording determination/policy scopes.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

create or replace function mizizi_private.admit_case_research_job_v1(
  p_case_id uuid,
  p_workspace_id uuid,
  p_expected_revision integer,
  p_principal_key text,
  p_idempotency_key text,
  p_request_fingerprint text,
  p_reason text
)
returns table (
  case_id uuid,
  workspace_id uuid,
  resource_id uuid,
  case_revision integer,
  command_receipt_id uuid,
  job_id uuid,
  job_status text,
  outcome text
)
language plpgsql security definer set search_path to 'pg_catalog' as $admit$
declare
  v_case mizizi_private.cases%rowtype;
  v_workspace uuid;
  v_resource editorial.resources%rowtype;
  v_binding mizizi_private.case_resource_bindings%rowtype;
  v_request jsonb;
  v_fp text;
  v_receipt platform_private.command_receipts%rowtype;
  v_job platform_private.jobs%rowtype;
  v_link mizizi_private.case_receipt_links%rowtype;
  v_created boolean := false;
  v_reason text;
  v_job_key text;
  v_recording_scope boolean;
  v_current_determination platform_private.charts2_recording_determination_events_v1%rowtype;
begin
  perform mizizi_private.assert_executor_v1();
  if session_user <> 'mizizi_executor' then
    raise exception 'Only approved MIZIZI JIT executor may admit research jobs' using errcode='42501';
  end if;
  v_reason := btrim(p_reason);
  if p_case_id is null or p_workspace_id is null
     or p_expected_revision is null or p_expected_revision < 1
     or p_principal_key is distinct from 'system:mizizi'
     or p_idempotency_key is null
     or p_idempotency_key !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$'
     or p_request_fingerprint is null
     or p_request_fingerprint !~ '^[0-9a-f]{64}$'
     or p_reason is null or char_length(v_reason) < 8
     or octet_length(v_reason) > 2000
  then
    raise exception 'Invalid MIZIZI shared research command' using errcode='22023';
  end if;
  v_fp := encode(extensions.digest(convert_to(
    p_case_id::text || E'\n' || p_workspace_id::text || E'\n' ||
    p_expected_revision::text || E'\nread_only_research\n' || v_reason,
    'UTF8'), 'sha256'),'hex');
  if p_request_fingerprint <> v_fp then
    raise exception 'MIZIZI research command fingerprint mismatch' using errcode='23514';
  end if;
  select w.id into strict v_workspace from mizizi_private.workspaces w
  where w.id=p_workspace_id and w.workspace_key='wakilisha-internal'
    and w.workspace_kind='internal' and w.status='active';
  select c.* into strict v_case from mizizi_private.cases c
  where c.id=p_case_id and c.workspace_id=v_workspace for update;
  if v_case.revision <> p_expected_revision
     or v_case.case_state not in ('open','in_progress') or v_case.current_stage <> 'research'
  then
    raise exception 'MIZIZI case revision or stage not eligible for research' using errcode='55000';
  end if;
  -- Preserve the shared unique index. Only a current confirmed Recording's
  -- explicit determination/policy identity earns a distinct stage job key.
  v_job_key := 'research:' || p_expected_revision::text;
  v_recording_scope := v_case.subject_type='recording' and v_case.claim_family_key='recording_research';
  if v_reason like 'charts.recording.research:%' then
    if not v_recording_scope then
      raise exception 'Recording policy reason requires a Recording research case' using errcode='22023';
    end if;
    select d.* into v_current_determination
      from platform_private.charts2_recording_determination_events_v1 d
      where d.recording_id=v_case.subject_id order by d.revision desc limit 1 for share;
    if not found or v_current_determination.state <> 'confirmed'
       or split_part(v_reason,':',4) !~ '^[a-f0-9]{64}$'
       or v_reason is distinct from 'charts.recording.research:'||v_current_determination.id||':'||
          v_current_determination.revision||':'||split_part(v_reason,':',4) then
      raise exception 'Recording policy reason is not bound to the current determination' using errcode='55000';
    end if;
    v_job_key := v_job_key||':'||encode(extensions.digest(convert_to(v_reason,'UTF8'),'sha256'),'hex');
    -- A different caller-chosen idempotency key must not duplicate either a
    -- legacy job or a policy-keyed job for the exact same research scope.
    if exists (
      select 1 from platform_private.jobs j
      join platform_private.command_receipts cr on cr.id=j.command_receipt_id
      where j.resource_id=v_case.id and j.command_type='mizizi.case_research_v1'
        and j.input_payload->>'expected_case_revision'=p_expected_revision::text
        and j.input_payload->>'reason'=v_reason
        and cr.idempotency_key<>p_idempotency_key
    ) then
      raise exception 'Recording research scope already has an immutable command' using errcode='23505';
    end if;
  end if;
  -- One active investigation per Recording case, including legacy work.
  -- The case row lock above serializes this guard with other admissions.
  if v_recording_scope and not exists (
    select 1 from platform_private.command_receipts cr
      where cr.resource_id=v_case.id and cr.principal_key=p_principal_key
        and cr.command_type='mizizi.case_research_v1' and cr.idempotency_key=p_idempotency_key
        and cr.request_fingerprint=v_fp
  ) and exists (
    select 1 from platform_private.jobs j
    join platform_private.command_receipts cr on cr.id=j.command_receipt_id
    where j.resource_id=v_case.id and j.command_type='mizizi.case_research_v1'
      and j.status in ('queued','running','retry_wait')
      and cr.idempotency_key<>p_idempotency_key
  ) then
    raise exception 'Recording case already has active research' using errcode='55000';
  end if;
  -- Make the exact case ID an actual typed editorial Resource, not a cast.
  insert into editorial.resources(id,resource_kind,visibility,lifecycle_state)
  values (v_case.id,'mizizi_case','internal','active')
  on conflict (id) do nothing;
  select res.* into strict v_resource from editorial.resources res
  where res.id=v_case.id for update;
  if v_resource.resource_kind <> 'mizizi_case'
     or v_resource.visibility <> 'internal'
     or v_resource.lifecycle_state <> 'active' then
    raise exception 'MIZIZI case Resource ID collided with another authority' using errcode='23514';
  end if;
  insert into mizizi_private.case_resource_bindings(case_id,workspace_id,resource_id)
  values(v_case.id,v_workspace,v_case.id) on conflict on constraint case_resource_bindings_pkey do nothing;
  select b.* into strict v_binding from mizizi_private.case_resource_bindings b
  where b.case_id=v_case.id for update;
  if v_binding.workspace_id <> v_workspace or v_binding.resource_id <> v_case.id
     or v_binding.resource_kind <> 'mizizi_case' then
    raise exception 'MIZIZI case Resource binding drift' using errcode='23514';
  end if;

  v_request := jsonb_build_object(
    'case_id',v_case.id,'workspace_id',v_workspace,
    'expected_case_revision',p_expected_revision,
    'operation','read_only_research','reason',v_reason);
  insert into platform_private.command_receipts(
    command_type,resource_id,principal_key,actor_user_id,idempotency_key,
    request_fingerprint,request_payload
  ) values (
    'mizizi.case_research_v1',v_case.id,p_principal_key,null,p_idempotency_key,
    v_fp,v_request
  ) on conflict (principal_key,command_type,idempotency_key) do nothing
  returning * into v_receipt;
  if v_receipt.id is null then
    select cr.* into strict v_receipt from platform_private.command_receipts cr
    where cr.principal_key=p_principal_key and cr.command_type='mizizi.case_research_v1'
      and cr.idempotency_key=p_idempotency_key for update;
    if v_receipt.resource_id <> v_case.id
       or v_receipt.request_fingerprint <> v_fp
       or v_receipt.request_payload <> v_request then
      raise exception 'MIZIZI job idempotency key was reused for a different command' using errcode='23505';
    end if;
  else
    v_created := true;
  end if;

  -- Old immutable receipt/job pairs retain their original stage key. Do not
  -- re-key or rewrite them; replay by the exact receipt before any insert.
  if (select count(*) from platform_private.jobs j where j.command_receipt_id=v_receipt.id
      and j.job_key in (v_job_key,'research:'||p_expected_revision::text))>1 then
    raise exception 'Ambiguous existing Recording research job binding' using errcode='23514';
  end if;
  select j.* into v_job from platform_private.jobs j
    where j.command_receipt_id=v_receipt.id
      and j.job_key in (v_job_key,'research:'||p_expected_revision::text) for update;
  if not found then
    insert into platform_private.jobs (
      command_receipt_id,resource_id,command_type,job_key,job_type,
      status,input_payload
    ) values (
      v_receipt.id,v_case.id,'mizizi.case_research_v1',
      v_job_key,'mizizi.case_research_v1','queued',v_request
    ) on conflict on constraint jobs_receipt_job_key do nothing returning * into v_job;
    if v_job.id is null then
      select j.* into strict v_job from platform_private.jobs j
        where j.command_receipt_id=v_receipt.id and j.job_key=v_job_key for update;
    end if;
  end if;
  if v_job.resource_id <> v_case.id
     or v_job.command_type <> 'mizizi.case_research_v1'
     or v_job.job_type <> 'mizizi.case_research_v1'
     or v_job.input_payload <> v_request then
    raise exception 'MIZIZI job replay disagrees with immutable command' using errcode='23514';
  end if;
  if v_job.status not in ('queued','retry_wait','running','succeeded') then
    raise exception 'MIZIZI job is terminal and requires a separate reviewed retry' using errcode='55000';
  end if;
  -- Reuse DB02's immutable, existence-checked typed authority links, rather
  -- than inventing a parallel receipt table or copying private payloads.
  insert into mizizi_private.case_receipt_links (
    workspace_id,case_id,relation_type,authority_schema,authority_object_type,
    authority_id,authority_fingerprint,linked_by_actor_key,link_reason
  ) values (
    v_workspace,v_case.id,'command_receipt','platform_private','command_receipts',
    v_receipt.id,v_fp,'system:mizizi',
    'MIZIZI read-only research stage accepted by the shared platform jobs ledger.'
  ) on conflict on constraint mizizi_case_receipt_links_unique
    do nothing;
  select l.* into strict v_link from mizizi_private.case_receipt_links l
  where l.case_id=v_case.id and l.relation_type='command_receipt'
    and l.authority_schema='platform_private'
    and l.authority_object_type='command_receipts'
    and l.authority_id=v_receipt.id;
  if v_link.workspace_id <> v_workspace or v_link.authority_fingerprint <> v_fp
     or v_link.linked_by_actor_key <> 'system:mizizi' then
    raise exception 'MIZIZI command receipt link identity/fingerprint drift' using errcode='23514';
  end if;
  insert into platform_private.outbox_events (
    event_key,command_receipt_id,job_id,command_type,aggregate_id,event_type,payload
  ) values (
    'command:' || v_receipt.id::text || ':accepted',v_receipt.id,v_job.id,
    'mizizi.case_research_v1',v_case.id,'mizizi.case_research_v1.accepted',
    jsonb_build_object('case_id',v_case.id,'workspace_id',v_workspace,
      'case_revision',v_case.revision,'job_id',v_job.id,
      'command_receipt_id',v_receipt.id)
  ) on conflict (event_key) do nothing;

  return query select v_case.id,v_workspace,v_case.id,v_case.revision,
    v_receipt.id,v_job.id,v_job.status,
    case when v_created then 'created'::text else 'replayed'::text end;
end;
$admit$;

revoke all on function mizizi_private.admit_case_research_job_v1(uuid,uuid,integer,text,text,text,text)
  from public,anon,authenticated,service_role;
grant execute on function mizizi_private.admit_case_research_job_v1(uuid,uuid,integer,text,text,text,text)
  to mizizi_executor;

commit;
