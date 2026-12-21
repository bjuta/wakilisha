-- Scope restricted worker lifecycle transitions to leased, dispatched Recordings.
begin;

CREATE OR REPLACE FUNCTION platform_private.complete_job(p_job_id uuid, p_worker_id text, p_result jsonb DEFAULT '{}'::jsonb)
 RETURNS TABLE(command_receipt_id uuid, success_event_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'platform_private'
AS $function$
declare
  v_job platform_private.jobs%rowtype;
  v_event_id uuid;
  v_event_type text;
begin
  if session_user in ('mizizi_worker_a','mizizi_worker_b') then
    if not mizizi_private.is_recording_worker_login_v1() or not exists (
      select 1 from platform_private.jobs j
      join mizizi_private.cases c on c.id=j.resource_id
      join mizizi_private.recording_admin_dispatches_v1 d
        on d.cohort @> jsonb_build_array(jsonb_build_object('jobId',j.id::text))
      where j.id=p_job_id and j.locked_by=p_worker_id
        and j.status='running' and j.lease_expires_at>now()
        and j.command_type='mizizi.case_research_v1'
        and j.job_type='mizizi.case_research_v1'
        and j.input_payload->>'reason' like 'charts.recording.research:%'
        and c.subject_type='recording' and c.claim_family_key='recording_research'
    ) then
      raise exception using errcode='42501', message='Service-role access is required.';
    end if;
  elsif coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode='42501', message='Service-role access is required.';
  end if;

  if p_result is null
    or jsonb_typeof(p_result) <> 'object'
    or octet_length(p_result::text) > 65536
  then
    raise exception
      using
        errcode = '22023',
        message =
          'result must be a JSON object no larger than 64 KB.';
  end if;

  select jobs.*
  into v_job
  from platform_private.jobs
  where jobs.id = p_job_id
  for update;

  if not found then
    raise exception
      using
        errcode = 'P0002',
        message = 'The requested job does not exist.';
  end if;

  if v_job.status <> 'running'
    or v_job.locked_by is distinct from
      p_worker_id
    or v_job.lease_expires_at is null
    or v_job.lease_expires_at <= now()
  then
    raise exception
      using
        errcode = '55000',
        message =
          'The job is not actively leased to this worker.';
  end if;

  update platform_private.jobs
  set
    status = 'succeeded',
    result_payload = p_result,
    locked_by = null,
    locked_at = null,
    lease_expires_at = null,
    finished_at = now(),
    last_error = null
  where id = v_job.id;

  update platform_private.command_receipts
  set
    status = 'succeeded',
    result_payload = p_result,
    error_code = null,
    error_message = null,
    completed_at = now()
  where id = v_job.command_receipt_id;

  select command_types.success_event_type
  into v_event_type
  from platform_private.command_types
  where command_types.command_type =
    v_job.command_type;

  insert into platform_private.outbox_events (
    event_key,
    command_receipt_id,
    job_id,
    command_type,
    aggregate_id,
    event_type,
    payload
  )
  values (
    'command:' ||
      v_job.command_receipt_id::text ||
      ':succeeded',
    v_job.command_receipt_id,
    v_job.id,
    v_job.command_type,
    v_job.resource_id,
    v_event_type,
    jsonb_build_object(
      'command_receipt_id',
      v_job.command_receipt_id,
      'job_id',
      v_job.id,
      'resource_id',
      v_job.resource_id,
      'result',
      p_result,
      'completed_at',
      now()
    )
  )
  returning id
  into v_event_id;

  return query
  select
    v_job.command_receipt_id,
    v_event_id;
end
$function$
;

CREATE OR REPLACE FUNCTION platform_private.fail_job(p_job_id uuid, p_worker_id text, p_error text, p_retryable boolean DEFAULT true, p_retry_delay_seconds integer DEFAULT 60)
 RETURNS TABLE(job_status text, command_receipt_status text, outbox_event_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'auth', 'platform_private'
AS $function$
declare
  v_job platform_private.jobs%rowtype;
  v_terminal boolean;
  v_event_id uuid;
  v_event_type text;
  v_receipt_status text;
begin
  if session_user in ('mizizi_worker_a','mizizi_worker_b') then
    if not mizizi_private.is_recording_worker_login_v1() or not exists (
      select 1 from platform_private.jobs j
      join mizizi_private.cases c on c.id=j.resource_id
      join mizizi_private.recording_admin_dispatches_v1 d
        on d.cohort @> jsonb_build_array(jsonb_build_object('jobId',j.id::text))
      where j.id=p_job_id and j.locked_by=p_worker_id
        and j.status='running' and j.lease_expires_at>now()
        and j.command_type='mizizi.case_research_v1'
        and j.job_type='mizizi.case_research_v1'
        and j.input_payload->>'reason' like 'charts.recording.research:%'
        and c.subject_type='recording' and c.claim_family_key='recording_research'
    ) then
      raise exception using errcode='42501', message='Service-role access is required.';
    end if;
  elsif coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode='42501', message='Service-role access is required.';
  end if;

  if nullif(btrim(p_error), '') is null then
    raise exception
      using
        errcode = '22023',
        message = 'error is required.';
  end if;

  if p_retry_delay_seconds not between
    1 and 86400
  then
    raise exception
      using
        errcode = '22023',
        message =
          'retry_delay_seconds must be between 1 and 86400.';
  end if;

  select jobs.*
  into v_job
  from platform_private.jobs
  where jobs.id = p_job_id
  for update;

  if not found then
    raise exception
      using
        errcode = 'P0002',
        message = 'The requested job does not exist.';
  end if;

  if v_job.status <> 'running'
    or v_job.locked_by is distinct from
      p_worker_id
    or v_job.lease_expires_at is null
    or v_job.lease_expires_at <= now()
  then
    raise exception
      using
        errcode = '55000',
        message =
          'The job is not actively leased to this worker.';
  end if;

  v_terminal :=
    not p_retryable
    or v_job.attempt_count >=
      v_job.max_attempts;

  if v_terminal then
    update platform_private.jobs
    set
      status = 'dead_letter',
      locked_by = null,
      locked_at = null,
      lease_expires_at = null,
      finished_at = now(),
      last_error = p_error
    where id = v_job.id;

    update platform_private.command_receipts
    set
      status = 'failed',
      error_code = 'job_failed',
      error_message = p_error,
      completed_at = now()
    where id = v_job.command_receipt_id;

    v_receipt_status := 'failed';

    select command_types.failure_event_type
    into v_event_type
    from platform_private.command_types
    where command_types.command_type =
      v_job.command_type;

    insert into platform_private.outbox_events (
      event_key,
      command_receipt_id,
      job_id,
      command_type,
      aggregate_id,
      event_type,
      payload
    )
    values (
      'command:' ||
        v_job.command_receipt_id::text ||
        ':failed',
      v_job.command_receipt_id,
      v_job.id,
      v_job.command_type,
      v_job.resource_id,
      v_event_type,
      jsonb_build_object(
        'command_receipt_id',
        v_job.command_receipt_id,
        'job_id',
        v_job.id,
        'resource_id',
        v_job.resource_id,
        'error',
        p_error,
        'failed_at',
        now()
      )
    )
    returning id
    into v_event_id;

    return query
    select
      'dead_letter'::text,
      v_receipt_status,
      v_event_id;

    return;
  end if;

  update platform_private.jobs
  set
    status = 'retry_wait',
    available_at =
      now() +
      make_interval(
        secs => p_retry_delay_seconds
      ),
    locked_by = null,
    locked_at = null,
    lease_expires_at = null,
    last_error = p_error
  where id = v_job.id;

  v_receipt_status := 'accepted';

  select command_types.retry_event_type
  into v_event_type
  from platform_private.command_types
  where command_types.command_type =
    v_job.command_type;

  insert into platform_private.outbox_events (
    event_key,
    command_receipt_id,
    job_id,
    command_type,
    aggregate_id,
    event_type,
    payload
  )
  values (
    'job:' ||
      v_job.id::text ||
      ':retry:' ||
      v_job.attempt_count::text,
    v_job.command_receipt_id,
    v_job.id,
    v_job.command_type,
    v_job.resource_id,
    v_event_type,
    jsonb_build_object(
      'command_receipt_id',
      v_job.command_receipt_id,
      'job_id',
      v_job.id,
      'resource_id',
      v_job.resource_id,
      'attempt_count',
      v_job.attempt_count,
      'error',
      p_error,
      'available_at',
      now() +
      make_interval(
        secs => p_retry_delay_seconds
      )
    )
  )
  returning id
  into v_event_id;

  return query
  select
    'retry_wait'::text,
    v_receipt_status,
    v_event_id;
end
$function$
;

CREATE OR REPLACE FUNCTION public.mizizi_complete_case_research_job_v1(p_job_id uuid, p_worker_id text, p_result jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
  v_job_id uuid;
  v_case_id uuid;
  v_receipt_id uuid;
  v_event_id uuid;
begin
  if session_user in ('mizizi_worker_a','mizizi_worker_b') then
    if not mizizi_private.is_recording_worker_login_v1() or not exists (
      select 1 from platform_private.jobs j
      join mizizi_private.cases c on c.id=j.resource_id
      join mizizi_private.recording_admin_dispatches_v1 d
        on d.cohort @> jsonb_build_array(jsonb_build_object('jobId',j.id::text))
      where j.id=p_job_id and j.locked_by=p_worker_id
        and j.status='running' and j.lease_expires_at>now()
        and j.command_type='mizizi.case_research_v1'
        and j.job_type='mizizi.case_research_v1'
        and j.input_payload->>'reason' like 'charts.recording.research:%'
        and c.subject_type='recording' and c.claim_family_key='recording_research'
    ) then
      raise exception using errcode='42501', message='Service-role access is required.';
    end if;
  elsif coalesce(auth.role(), '') <> 'service_role' then
    raise exception using errcode='42501', message='Service-role access is required.';
  end if;
  if p_job_id is null or p_worker_id is null or
     p_worker_id !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$' or
     p_result is null or jsonb_typeof(p_result) <> 'object' or
     octet_length(p_result::text) > 65536
  then
    raise exception 'Invalid MIZIZI research completion request' using errcode='22023';
  end if;

  -- Lock job and case before completion. The immutable typed case/resource
  -- binding and receipt tuple are both checked under the same transaction.
  select j.id, c.id
    into v_job_id, v_case_id
    from platform_private.jobs j
    join platform_private.command_receipts cr
      on cr.id=j.command_receipt_id
     and cr.resource_id=j.resource_id and cr.command_type=j.command_type
    join mizizi_private.case_resource_bindings b
      on b.resource_id=j.resource_id and b.case_id=j.resource_id
    join mizizi_private.cases c
      on c.id=b.case_id and c.workspace_id=b.workspace_id
   where j.id=p_job_id
     and j.command_type='mizizi.case_research_v1'
     and j.job_type='mizizi.case_research_v1'
     and j.status='running'
     and j.locked_by=p_worker_id
     and j.lease_expires_at>now()
     and cr.status='accepted'
     and c.case_state in ('open','in_progress')
     and c.current_stage='research'
     and c.revision=(j.input_payload->>'expected_case_revision')::integer
     and (j.input_payload->>'case_id')::uuid=c.id
     and (j.input_payload->>'workspace_id')::uuid=c.workspace_id
     and j.input_payload->>'operation'='read_only_research'
    for update of j,c;
  if not found then
    raise exception 'MIZIZI research job is not leased, current, and tied to this case'
      using errcode='55000';
  end if;
  select command_receipt_id,success_event_id
    into strict v_receipt_id,v_event_id
    from platform_private.complete_job(p_job_id,p_worker_id,p_result);
  return jsonb_build_object(
    'job_id',p_job_id,
    'case_id',v_case_id,
    'command_receipt_id',v_receipt_id,
    'success_event_id',v_event_id,
    'job_status','succeeded'
  );
end;
$function$
;

commit;

