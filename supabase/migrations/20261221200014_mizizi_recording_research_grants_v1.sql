-- Additive, scoped Recording research grants. Existing edition dispatches remain valid.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

create table mizizi_private.recording_research_grants_v1 (
 id uuid primary key default gen_random_uuid(),
 target_mode text not null check(target_mode in ('edition','selection')),
 edition_id text,
 ranking_sha text,
 targets jsonb not null check(jsonb_typeof(targets)='array' and jsonb_array_length(targets) between 1 and 100),
 dimensions text[] not null,
 policy_sha text not null,
 expires_at timestamptz not null,
 reason text not null,
 approved_by uuid not null,
 approved_session uuid not null,
 approved_at timestamptz not null default clock_timestamp()
);
create table mizizi_private.recording_research_grant_revocations_v1 (
 grant_id uuid primary key references mizizi_private.recording_research_grants_v1(id),
 revoked_by uuid not null,
 reason text not null,
 revoked_at timestamptz not null default clock_timestamp()
);
create table mizizi_private.recording_research_grant_requests_v1 (
 grant_id uuid primary key references mizizi_private.recording_research_grants_v1(id),
 requested_by uuid not null,
 requested_at timestamptz not null default clock_timestamp(),
 cohort jsonb,
 knowledge_at timestamptz,
 knowledge_result jsonb
);
create table mizizi_private.recording_research_grant_jobs_v1 (
 job_id uuid primary key references platform_private.jobs(id),
 grant_id uuid not null references mizizi_private.recording_research_grants_v1(id),
 recording_id uuid not null,
 unique(grant_id,recording_id)
);
alter table mizizi_private.recording_research_grants_v1 enable row level security;
alter table mizizi_private.recording_research_grant_revocations_v1 enable row level security;
alter table mizizi_private.recording_research_grant_requests_v1 enable row level security;
alter table mizizi_private.recording_research_grant_jobs_v1 enable row level security;
revoke all on mizizi_private.recording_research_grants_v1,
 mizizi_private.recording_research_grant_revocations_v1,
 mizizi_private.recording_research_grant_requests_v1,
 mizizi_private.recording_research_grant_jobs_v1
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.recording_research_grant_active_v1(p_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog as $$
 select exists(select 1 from mizizi_private.recording_research_grants_v1 g
  where g.id=p_id and g.expires_at>statement_timestamp()
   and not exists(select 1 from mizizi_private.recording_research_grant_revocations_v1 r where r.grant_id=g.id))
$$;
revoke all on function mizizi_private.recording_research_grant_active_v1(uuid) from public,anon,authenticated,service_role;

create function public.admin_mizizi_recording_research_grants_v1()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 perform mizizi_private.assert_headquarters_operator_v1('reader');
 return coalesce((select jsonb_agg(jsonb_build_object(
  'id',g.id,'targetMode',g.target_mode,'editionId',g.edition_id,'targets',g.targets,
  'dimensions',g.dimensions,'policySha',g.policy_sha,'expiresAt',g.expires_at,
  'approvedBy',g.approved_by,'approvedAt',g.approved_at,'reason',g.reason,
  'state',case when r.grant_id is not null then 'revoked' when g.expires_at<=now() then 'expired' else 'active' end,
  'revokedAt',r.revoked_at,'revokedBy',r.revoked_by,'revokeReason',r.reason,
  'requestedAt',q.requested_at,'cohort',q.cohort,'knowledgeResult',q.knowledge_result,
  'progress',coalesce((select jsonb_object_agg(z.status,z.n) from (
    select j.status,count(*) n from mizizi_private.recording_research_grant_jobs_v1 b
    join platform_private.jobs j on j.id=b.job_id where b.grant_id=g.id group by j.status
  ) z),'{}'::jsonb),
  'jobs',coalesce((select jsonb_agg(jsonb_build_object('recordingId',b.recording_id,
    'jobId',j.id,'status',j.status) order by b.recording_id)
    from mizizi_private.recording_research_grant_jobs_v1 b join platform_private.jobs j on j.id=b.job_id
    where b.grant_id=g.id),'[]'::jsonb))
  order by g.approved_at desc)
 from mizizi_private.recording_research_grants_v1 g
 left join mizizi_private.recording_research_grant_revocations_v1 r on r.grant_id=g.id
 left join mizizi_private.recording_research_grant_requests_v1 q on q.grant_id=g.id),'[]'::jsonb);
end $$;

create function public.admin_approve_mizizi_recording_research_grant_v1(
 p_mode text,p_edition text,p_ranking text,p_recordings uuid[],p_dimensions text[],
 p_policy text,p_expires timestamptz,p_reason text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid; sess uuid; ids uuid[]; targets jsonb; gid uuid;
begin
 actor:=mizizi_private.assert_headquarters_operator_v1('steward');
 if not coalesce(public.current_user_has_capability('manage_charts'),false) then
  raise exception 'Charts stewardship required' using errcode='42501'; end if;
 sess:=nullif(auth.jwt()->>'session_id','')::uuid;
 perform mizizi_private.assert_recording_admin_actor_v1(actor,sess,'steward',true);
 if p_policy is distinct from '9ca4015af2d5b5e5e9031ede676cd21262f0733ec258d082898c49889f4a3011'
  or p_expires is null or p_expires<=clock_timestamp() or p_expires>clock_timestamp()+interval '30 days'
  or p_reason is null or length(btrim(p_reason)) not between 12 and 1000
  or p_dimensions is null or cardinality(p_dimensions) not between 1 and 9
  or not ('identity'=any(p_dimensions))
  or (select count(distinct x) from unnest(p_dimensions) x)<>cardinality(p_dimensions)
  or exists(select 1 from unnest(p_dimensions) x where x is null or x not in
   ('identity','isrc','registry','release','duration','artwork','credits','preview','destination'))
 then raise exception 'Invalid research grant' using errcode='22023'; end if;
 if p_mode='edition' then
  if p_recordings is not null then raise exception 'Unexpected selection' using errcode='22023'; end if;
  perform 1 from public.wk_chart_editions_v2 e
  join platform_private.charts2_private_freezes_v1 f
   on platform_private.charts2_public_edition_id_v2(f.id)=e.id
  where e.id=p_edition and e.program_id='top100' and e.status='published'
   and f.ranking_sha256=p_ranking and jsonb_array_length(f.ranking)=100
   and encode(extensions.digest(f.ranking::text,'sha256'),'hex')=f.ranking_sha256
   and encode(extensions.digest(f.closure_manifest::text,'sha256'),'hex')=f.input_sha256
   and f.closure_manifest->'ranking'=f.ranking
   and (select count(distinct x->>'recording_id') from jsonb_array_elements(f.ranking) x)=100
   and (select count(*) from public.admin_audit_events a where a.event_type='charts2_recording_published_v2'
     and a.target_table='wk_chart_editions_v2' and a.target_record_id=e.id
     and a.metadata->>'freeze_id'=f.id::text and a.metadata->>'ranking_sha256'=f.ranking_sha256
     and a.metadata->>'input_sha256'=f.input_sha256)=1
  for share of e;
  if not found then raise exception 'Published edition changed' using errcode='55000'; end if;
  select array_agg((x->>'recording_id')::uuid order by (x->>'position')::int) into ids
  from platform_private.charts2_private_freezes_v1 f cross join lateral jsonb_array_elements(f.ranking) x
  where platform_private.charts2_public_edition_id_v2(f.id)=p_edition and f.ranking_sha256=p_ranking;
 elsif p_mode='selection' then
  if p_edition is not null or p_ranking is not null or p_recordings is null
   or cardinality(p_recordings) not between 1 and 100
   or (select count(distinct x) from unnest(p_recordings) x)<>cardinality(p_recordings)
  then raise exception 'Invalid Recording selection' using errcode='22023'; end if;
  ids:=p_recordings;
 else raise exception 'Invalid target mode' using errcode='22023'; end if;
 if ids is null or cardinality(ids) not between 1 and 100 then
  raise exception 'Empty target set' using errcode='22023'; end if;
 select jsonb_agg(jsonb_build_object('recordingId',d.recording_id,'determinationEventId',d.id,
  'determinationRevision',d.revision) order by ord.n) into targets
 from unnest(ids) with ordinality ord(id,n)
 join platform_private.charts2_current_determinations_v1() d on d.recording_id=ord.id and d.state='confirmed';
 if targets is null or jsonb_array_length(targets)<>cardinality(ids) then
  raise exception 'A selected Recording lacks a current confirmed determination' using errcode='55000'; end if;
 insert into mizizi_private.recording_research_grants_v1
 (target_mode,edition_id,ranking_sha,targets,dimensions,policy_sha,expires_at,reason,approved_by,approved_session)
 values(p_mode,p_edition,p_ranking,targets,p_dimensions,p_policy,p_expires,btrim(p_reason),actor,sess)
 returning id into gid;
 return gid;
end $$;

create function public.admin_revoke_mizizi_recording_research_grant_v1(p_grant uuid,p_reason text)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid;
begin
 actor:=mizizi_private.assert_headquarters_operator_v1('steward');
 if not coalesce(public.current_user_has_capability('manage_charts'),false) then
  raise exception 'Charts stewardship required' using errcode='42501'; end if;
 if p_reason is null or length(btrim(p_reason)) not between 12 and 1000 then
  raise exception 'A reason is required' using errcode='22023'; end if;
 perform 1 from mizizi_private.recording_research_grants_v1 where id=p_grant for update;
 if not found then raise exception 'Grant not found' using errcode='P0002'; end if;
 insert into mizizi_private.recording_research_grant_revocations_v1(grant_id,revoked_by,reason)
 values(p_grant,actor,btrim(p_reason)) on conflict(grant_id) do nothing;
end $$;

create function public.admin_start_mizizi_recording_research_grant_v1(p_grant uuid)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid;
begin
 actor:=mizizi_private.assert_headquarters_operator_v1('steward');
 if not coalesce(public.current_user_has_capability('manage_charts'),false) then
  raise exception 'Charts stewardship required' using errcode='42501'; end if;
 perform 1 from mizizi_private.recording_research_grants_v1 where id=p_grant for update;
 if not mizizi_private.recording_research_grant_active_v1(p_grant) then
  raise exception 'Grant is inactive' using errcode='55000'; end if;
 insert into mizizi_private.recording_research_grant_requests_v1(grant_id,requested_by)
 values(p_grant,actor) on conflict(grant_id) do nothing;
end $$;

revoke all on function public.admin_mizizi_recording_research_grants_v1(),
 public.admin_approve_mizizi_recording_research_grant_v1(text,text,text,uuid[],text[],text,timestamptz,text),
 public.admin_revoke_mizizi_recording_research_grant_v1(uuid,text),
 public.admin_start_mizizi_recording_research_grant_v1(uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.admin_mizizi_recording_research_grants_v1(),
 public.admin_approve_mizizi_recording_research_grant_v1(text,text,text,uuid[],text[],text,timestamptz,text),
 public.admin_revoke_mizizi_recording_research_grant_v1(uuid,text),
 public.admin_start_mizizi_recording_research_grant_v1(uuid) to authenticated;

-- A grant suffix binds a distinct job to one approval. Legacy jobs keep their
-- original reason and are never silently adopted into a new grant.
create function mizizi_private.recording_research_grant_reason_v1(p_reason text,p_recording uuid,p_determination uuid,p_revision integer)
returns boolean language plpgsql stable security definer set search_path=pg_catalog as $$
declare gid uuid; g mizizi_private.recording_research_grants_v1%rowtype;
begin
 if p_reason is null or p_reason !~ '^charts[.]recording[.]research:[0-9a-f-]{36}:[0-9]+:[0-9a-f]{64}:[0-9a-f-]{36}$' then return false; end if;
 begin gid:=split_part(p_reason,':',5)::uuid; exception when invalid_text_representation then return false; end;
 select * into g from mizizi_private.recording_research_grants_v1 where id=gid;
 if not found or not mizizi_private.recording_research_grant_active_v1(gid)
  or p_reason is distinct from 'charts.recording.research:'||p_determination||':'||p_revision||':'||g.policy_sha||':'||gid
  or not exists(select 1 from jsonb_array_elements(g.targets) t where t->>'recordingId'=p_recording::text
    and t->>'determinationEventId'=p_determination::text and t->>'determinationRevision'=p_revision::text)
  or not exists(select 1 from mizizi_private.recording_research_grant_requests_v1 q where q.grant_id=gid)
 then return false; end if;
 return true;
end $$;
revoke all on function mizizi_private.recording_research_grant_reason_v1(text,uuid,uuid,integer)
 from public,anon,authenticated,service_role;

create function mizizi_private.recording_research_grant_job_v1(p_job uuid,p_active boolean)
returns boolean language sql stable security definer set search_path=pg_catalog as $$
 select exists(select 1 from mizizi_private.recording_research_grant_jobs_v1 b
 join mizizi_private.recording_research_grants_v1 g on g.id=b.grant_id
 join platform_private.jobs j on j.id=b.job_id
 join mizizi_private.cases c on c.id=j.resource_id and c.subject_id=b.recording_id
 where b.job_id=p_job and (not p_active or
   (mizizi_private.recording_research_grant_active_v1(g.id) and
    split_part(j.input_payload->>'reason',':',5)=g.id::text)))
$$;
revoke all on function mizizi_private.recording_research_grant_job_v1(uuid,boolean)
 from public,anon,authenticated,service_role;

-- Extend only the exact reviewed anchors in the existing shared admission
-- and leased-subject guards. Abort if the installed definitions have drifted.
do $patch$
declare d text; old text; replacement text;
begin
 select pg_get_functiondef('mizizi_private.admit_case_research_job_v1(uuid,uuid,integer,text,text,text,text)'::regprocedure) into d;
 old:=$a$or v_reason is distinct from 'charts.recording.research:'||v_current_determination.id||':'||
          v_current_determination.revision||':'||split_part(v_reason,':',4)$a$;
 replacement:=$a$or (v_reason is distinct from 'charts.recording.research:'||v_current_determination.id||':'||
          v_current_determination.revision||':'||split_part(v_reason,':',4)
       and not mizizi_private.recording_research_grant_reason_v1(v_reason,v_case.subject_id,
         v_current_determination.id,v_current_determination.revision))$a$;
 if strpos(d,old)=0 then raise exception 'Research admission anchor missing'; end if;
 execute replace(d,old,replacement);

 select pg_get_functiondef('mizizi_private.recording_research_job_subject_v1(uuid,text)'::regprocedure) into d;
 old:=$a$or j.input_payload->>'reason' is distinct from 'charts.recording.research:'||d.id||':'||d.revision||':'||pol$a$;
 replacement:=$a$or (j.input_payload->>'reason' is distinct from 'charts.recording.research:'||d.id||':'||d.revision||':'||pol
    and not (mizizi_private.recording_research_grant_reason_v1(j.input_payload->>'reason',c.subject_id,d.id,d.revision)
      and mizizi_private.recording_research_grant_job_v1(j.id,true)))$a$;
 if strpos(d,old)=0 then raise exception 'Research subject anchor missing'; end if;
 d:=replace(d,old,replacement);
 old:=$a$'sourceAttempts',coalesce(j.result_payload->'sourceAttempts','{}'::jsonb)$a$;
 replacement:=$a$'grantDimensions',(select to_jsonb(g.dimensions) from mizizi_private.recording_research_grant_jobs_v1 b
   join mizizi_private.recording_research_grants_v1 g on g.id=b.grant_id where b.job_id=j.id),
   'sourceAttempts',coalesce(j.result_payload->'sourceAttempts','{}'::jsonb)$a$;
 if strpos(d,old)=0 then raise exception 'Research dimensions anchor missing'; end if;
 execute replace(d,old,replacement);

 -- Restricted worker completion and failure accept the new typed job binding.
 -- Completion requires an active grant. Failure can clean up a revoked lease.
 for old in select unnest(array[
  'platform_private.complete_job(uuid,text,jsonb)',
  'platform_private.fail_job(uuid,text,text,boolean,integer)',
  'public.mizizi_complete_case_research_job_v1(uuid,text,jsonb)'])
 loop
  select pg_get_functiondef(to_regprocedure(old)) into d;
  if d is null then raise exception 'Missing worker lifecycle function %',old; end if;
  replacement:=$a$join mizizi_private.recording_admin_dispatches_v1 d
        on d.cohort @> jsonb_build_array(jsonb_build_object('jobId',j.id::text))$a$;
  if strpos(d,replacement)=0 then raise exception 'Worker lifecycle anchor missing %',old; end if;
  d:=replace(d,replacement,$a$left join mizizi_private.recording_admin_dispatches_v1 d
        on d.cohort @> jsonb_build_array(jsonb_build_object('jobId',j.id::text))$a$);
  replacement:=$a$and c.subject_type='recording' and c.claim_family_key='recording_research'$a$;
  if strpos(d,replacement)=0 then raise exception 'Worker lifecycle scope missing %',old; end if;
  d:=replace(d,replacement,replacement||case when old like '%fail_job%' then
    $a$ and (d.id is not null or mizizi_private.recording_research_grant_job_v1(j.id,false))$a$
   else $a$ and (d.id is not null or mizizi_private.recording_research_grant_job_v1(j.id,true))$a$ end);
  execute d;
 end loop;
end $patch$;

-- Retire only jobs bound to an inactive grant. Live leases remain owned by
-- their worker until it fails or the lease expires.
do $patch$
declare d text; a text;
begin
 select pg_get_functiondef('public.mizizi_fail_case_research_job_v1(uuid,text,text,boolean,integer)'::regprocedure) into d;
 a:=$a$p_job_id,p_worker_id,p_error,p_retryable,p_retry_delay_seconds$a$;
 if strpos(d,a)=0 then raise exception 'Failure retry anchor missing'; end if;
 execute replace(d,a,$a$p_job_id,p_worker_id,p_error,
   p_retryable and not (mizizi_private.recording_research_grant_job_v1(p_job_id,false)
     and not mizizi_private.recording_research_grant_job_v1(p_job_id,true)),p_retry_delay_seconds$a$);
end $patch$;

create function mizizi_private.retire_inactive_recording_grant_jobs_v1()
returns integer language plpgsql security definer set search_path=pg_catalog as $$
declare j record; n integer:=0; worker text:='recording-grant-cleanup';
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 for j in
  select q.id from platform_private.jobs q
  join mizizi_private.recording_research_grant_jobs_v1 b on b.job_id=q.id
  where not mizizi_private.recording_research_grant_active_v1(b.grant_id)
   and q.command_type='mizizi.case_research_v1' and q.job_type='mizizi.case_research_v1'
   and (q.status in ('queued','retry_wait') or
    (q.status='running' and q.lease_expires_at<=now()))
  order by q.created_at limit 100 for update of q skip locked
 loop
  update platform_private.jobs set status='running',locked_by=worker,locked_at=now(),
   lease_expires_at=now()+interval '60 seconds',started_at=coalesce(started_at,now())
   where id=j.id;
  perform public.mizizi_fail_case_research_job_v1(j.id,worker,'Research grant revoked or expired',false,60);
  n:=n+1;
 end loop;
 return n;
end $$;
revoke all on function mizizi_private.retire_inactive_recording_grant_jobs_v1()
 from public,anon,authenticated,service_role;
grant execute on function mizizi_private.retire_inactive_recording_grant_jobs_v1()
 to mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.admit_recording_research_grant_v1(p_grant uuid,p_policy text)
returns setof jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare g mizizi_private.recording_research_grants_v1%rowtype; t jsonb; w uuid; c uuid; rev integer;
 reason text; idem text; fp text; receipt record; result jsonb:='[]'::jsonb;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 select * into strict g from mizizi_private.recording_research_grants_v1 where id=p_grant for update;
 if not mizizi_private.recording_research_grant_active_v1(g.id) or g.policy_sha is distinct from p_policy
  or not exists(select 1 from mizizi_private.recording_research_grant_requests_v1 q where q.grant_id=g.id)
 then raise exception 'Research grant inactive or policy changed' using errcode='55000'; end if;
 perform mizizi_private.assert_recording_admin_actor_v1(g.approved_by,g.approved_session,'steward',false);
 select q.cohort into result from mizizi_private.recording_research_grant_requests_v1 q where q.grant_id=g.id;
 if result is not null then
  return query select value from jsonb_array_elements(result); return;
 end if;
 result:='[]'::jsonb;
 select id into strict w from mizizi_private.workspaces where workspace_key='wakilisha-internal'
  and workspace_kind='internal' and status='active';
 for t in select value from jsonb_array_elements(g.targets) loop
  if not exists(select 1 from platform_private.charts2_current_determinations_v1() d
    where d.recording_id=(t->>'recordingId')::uuid and d.id=(t->>'determinationEventId')::uuid
     and d.revision=(t->>'determinationRevision')::integer and d.state='confirmed')
  then raise exception 'Research grant target changed' using errcode='55000'; end if;
  c:=mizizi_private.open_recording_research_case_v1(w,(t->>'recordingId')::uuid,
    (t->>'determinationEventId')::uuid,(t->>'determinationRevision')::int,'charts.recording_research.v1');
  rev:=mizizi_private.read_recording_research_case_revision_v1(c,w,(t->>'recordingId')::uuid);
  reason:='charts.recording.research:'||(t->>'determinationEventId')||':'||
   (t->>'determinationRevision')||':'||p_policy||':'||g.id;
  idem:='recording-research:'||encode(extensions.digest(c::text||':'||rev||':'||reason,'sha256'),'hex');
  fp:=encode(extensions.digest(convert_to(c::text||E'\n'||w::text||E'\n'||rev::text||
    E'\nread_only_research\n'||reason,'UTF8'),'sha256'),'hex');
  select * into strict receipt from mizizi_private.admit_case_research_job_v1(c,w,rev,'system:mizizi',idem,fp,reason);
  insert into mizizi_private.recording_research_grant_jobs_v1(job_id,grant_id,recording_id)
   values(receipt.job_id,g.id,(t->>'recordingId')::uuid) on conflict do nothing;
  if not exists(select 1 from mizizi_private.recording_research_grant_jobs_v1 b
    where b.job_id=receipt.job_id and b.grant_id=g.id and b.recording_id=(t->>'recordingId')::uuid)
  then raise exception 'Research grant job binding conflict' using errcode='23514'; end if;
  result:=result||jsonb_build_array(t||jsonb_build_object('jobId',receipt.job_id,'caseId',c,
   'workspaceId',w,'status',receipt.job_status));
 end loop;
 update mizizi_private.recording_research_grant_requests_v1 set cohort=result where grant_id=g.id;
 return query select value from jsonb_array_elements(result);
end $$;

create function mizizi_private.list_recording_research_grant_requests_v1(p_excluded uuid[])
returns setof uuid language plpgsql security definer set search_path=pg_catalog as $$
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 if coalesce(cardinality(p_excluded),0)>100 then raise exception 'Too many exclusions'; end if;
 return query select g.id from mizizi_private.recording_research_grant_requests_v1 q
 join mizizi_private.recording_research_grants_v1 g on g.id=q.grant_id
 where mizizi_private.recording_research_grant_active_v1(g.id)
 and not(g.id=any(coalesce(p_excluded,'{}'::uuid[])))
 and (q.knowledge_at is null or q.cohort is null or exists(select 1 from mizizi_private.recording_research_grant_jobs_v1 b
   join platform_private.jobs j on j.id=b.job_id where b.grant_id=g.id and j.status in ('queued','running','retry_wait')))
 order by q.requested_at limit 100;
end $$;
revoke all on function mizizi_private.admit_recording_research_grant_v1(uuid,text),
 mizizi_private.list_recording_research_grant_requests_v1(uuid[])
 from public,anon,authenticated,service_role;
grant execute on function mizizi_private.admit_recording_research_grant_v1(uuid,text),
 mizizi_private.list_recording_research_grant_requests_v1(uuid[]) to mizizi_worker_a,mizizi_worker_b;

-- Facts outside the approved dimensions cannot enter the evidence ledger.
create function mizizi_private.recording_research_grant_fields_v1(p_job uuid,p_fields jsonb)
returns boolean language sql stable security definer set search_path=pg_catalog as $$
 select not exists(
  select 1 from mizizi_private.recording_research_grant_jobs_v1 b
  join mizizi_private.recording_research_grants_v1 g on g.id=b.grant_id
  cross join lateral jsonb_object_keys(p_fields) k
  where b.job_id=p_job and not (
   case when k in ('title','artist') then 'identity'
    when k='isrc' then 'isrc'
    when k in ('releaseTitle','releaseDate','releaseType','releaseUpc','trackNumber','discNumber','releaseDetailsChecked','label','distributor') then 'release'
    when k='durationMs' then 'duration'
    when k in ('artworkAvailable','artworkRef') then 'artwork'
    when k in ('credit','composer','lyricist','producer','performer','creditsChecked') then 'credits'
    when k in ('previewAvailable','previewRef') then 'preview'
    when k='destinationAvailable' then 'destination'
    when k='context' then 'identity'
    else '__denied__' end=any(g.dimensions)))
$$;
revoke all on function mizizi_private.recording_research_grant_fields_v1(uuid,jsonb)
 from public,anon,authenticated,service_role;

do $patch$
declare d text; a text; b text;
begin
 select pg_get_functiondef('mizizi_private.record_recording_research_observation_v1(uuid,text,text,text,text,text,jsonb,text)'::regprocedure) into d;
 a:=$a$s:=mizizi_private.recording_research_job_subject_v1(p_job,p_worker);$a$;
 if strpos(d,a)=0 then raise exception 'Observation guard anchor missing'; end if;
 b:=a||$a$
 if not mizizi_private.recording_research_grant_fields_v1(p_job,p_fields) then
  raise exception 'Research field outside grant' using errcode='42501'; end if;$a$;
 execute replace(d,a,b);
 select pg_get_functiondef('mizizi_private.recording_research_job_subject_v1(uuid,text)'::regprocedure) into d;
 a:=$a$select * into strict j from platform_private.jobs where id=p_job for update;$a$;
 if strpos(d,a)=0 then raise exception 'Research lock anchor missing'; end if;
 b:=a||$a$
 if split_part(j.input_payload->>'reason',':',5)<>'' then
  perform 1 from mizizi_private.recording_research_grants_v1
   where id=(split_part(j.input_payload->>'reason',':',5))::uuid for share;
 end if;$a$;
 execute replace(d,a,b);
end $patch$;

create function public.admin_mizizi_recording_research_targets_v1(p_query text,p_edition text)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare result jsonb;
begin
 perform mizizi_private.assert_headquarters_operator_v1('reader');
 if p_query is null or length(p_query)>100 then raise exception 'Invalid search' using errcode='22023'; end if;
 select coalesce(jsonb_agg(to_jsonb(q) order by q.title,q.artist,q."recordingId"),'[]'::jsonb) into result from (
  select d.recording_id as "recordingId",d.id as "determinationEventId",d.revision as "determinationRevision",
   (select x->>'value' from jsonb_array_elements(d.assertions) x where x->>'field'='title' limit 1) as title,
   (select x->>'value' from jsonb_array_elements(d.assertions) x where x->>'field'='artist_display' limit 1) as artist
  from platform_private.charts2_current_determinations_v1() d where d.state='confirmed'
   and (p_edition is null or exists(select 1 from public.wk_chart_editions_v2 e
    join platform_private.charts2_private_freezes_v1 f on platform_private.charts2_public_edition_id_v2(f.id)=e.id
    cross join lateral jsonb_array_elements(f.ranking) x
    where e.id=p_edition and e.status='published' and x->>'recording_id'=d.recording_id::text))
   and (p_query='' or d.recording_id::text like '%'||lower(p_query)||'%' or exists(
    select 1 from jsonb_array_elements(d.assertions) x where x->>'field' in ('title','artist_display')
      and position(lower(p_query) in lower(coalesce(x->>'value','')))>0))
  order by title,artist,d.recording_id limit 100
 ) q;
 return result;
end $$;
create function public.admin_mizizi_recording_research_editions_v1()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 perform mizizi_private.assert_headquarters_operator_v1('reader');
 return coalesce((select jsonb_agg(jsonb_build_object('editionId',e.id,'date',e.edition_date,'rankingSha',f.ranking_sha256)
   order by e.edition_date desc,e.id desc) from public.wk_chart_editions_v2 e
   join platform_private.charts2_private_freezes_v1 f on platform_private.charts2_public_edition_id_v2(f.id)=e.id
   where e.program_id='top100' and e.status='published'),'[]'::jsonb);
end $$;
revoke all on function public.admin_mizizi_recording_research_targets_v1(text,text),
 public.admin_mizizi_recording_research_editions_v1() from public,anon,authenticated,service_role;
grant execute on function public.admin_mizizi_recording_research_targets_v1(text,text),
 public.admin_mizizi_recording_research_editions_v1() to authenticated;
-- Store bounded provider references as private evidence only. No media fetch,
-- display or playback permission is implied by a reference.
create function mizizi_private.recording_research_media_ref_v1(p_provider text,p_field text,p_value text)
returns boolean language sql immutable set search_path=pg_catalog as $$
 select coalesce(length(p_value) between 10 and 500 and
  case when p_provider='apple_music' and p_field='artworkRef' then
    p_value ~ '^https://([a-z0-9-]+[.])*mzstatic[.]com/[^[:space:]?#@]+$'
   when p_provider='apple_music' and p_field='previewRef' then
    p_value ~ '^https://([a-z0-9-]+[.])*(mzstatic[.]com|apple[.]com)/[^[:space:]?#@]+$'
   when p_provider='spotify' and p_field='artworkRef' then
    p_value ~ '^https://i[.]scdn[.]co/[^[:space:]?#@]+$'
   when p_provider='spotify' and p_field='previewRef' then
    p_value ~ '^https://p[.]scdn[.]co/[^[:space:]?#@]+$'
   else false end,false)
$$;
revoke all on function mizizi_private.recording_research_media_ref_v1(text,text,text)
 from public,anon,authenticated,service_role;
do $patch$
declare d text; a text; b text;
begin
 select pg_get_functiondef('mizizi_private.record_recording_research_observation_v1(uuid,text,text,text,text,text,jsonb,text)'::regprocedure) into d;
 a:=$a$'credit','distributor','context','artworkAvailable','previewAvailable','destinationAvailable')$a$;
 b:=$a$'credit','distributor','context','artworkAvailable','previewAvailable','destinationAvailable','artworkRef','previewRef')$a$;
 if strpos(d,a)=0 then raise exception 'Media field allowlist anchor missing'; end if;
 d:=replace(d,a,b);
 a:=$a$or (kv.key not in ('durationMs','artworkAvailable','previewAvailable','destinationAvailable')$a$;
 b:=$a$or (kv.key in ('artworkRef','previewRef') and (jsonb_typeof(kv.value)<>'string' or
   not mizizi_private.recording_research_media_ref_v1(p_provider,kv.key,kv.value#>>'{}')))
    or (kv.key not in ('durationMs','artworkAvailable','previewAvailable','destinationAvailable','artworkRef','previewRef')$a$;
 if strpos(d,a)=0 then raise exception 'Media validation anchor missing'; end if;
 d:=replace(d,a,b);
 a:=$a$or kv.value#>>'{}' ~* 'https?://|<[^>]*>'$a$;
 b:=$a$or (kv.key not in ('artworkRef','previewRef') and kv.value#>>'{}' ~* 'https?://|<[^>]*>')$a$;
 if strpos(d,a)=0 then raise exception 'Media text validation anchor missing'; end if;
 execute replace(d,a,b);
end $patch$;
-- Additional factual fields remain bounded private observations. Positions are
-- positive integers and UPCs retain leading zeroes.
do $patch$
declare d text; a text; b text;
begin
 select pg_get_functiondef('mizizi_private.record_recording_research_observation_v1(uuid,text,text,text,text,text,jsonb,text)'::regprocedure) into d;
 a:=$a$'credit','distributor','context'$a$;
 b:=$a$'credit','composer','lyricist','producer','performer','releaseUpc','trackNumber','discNumber','releaseDetailsChecked','creditsChecked','distributor','context'$a$;
 if strpos(d,a)=0 then raise exception 'Extended observation allowlist anchor missing'; end if;
 d:=replace(d,a,b);
 a:=$a$or (kv.key='durationMs' and$a$;
 b:=$a$or (kv.key in ('trackNumber','discNumber') and
    (jsonb_typeof(kv.value)<>'number' or kv.value::text !~ '^[1-9][0-9]{0,3}$'))
    or (kv.key='releaseUpc' and (kv.value#>>'{}') !~ '^[0-9]{8,14}$')
    or (kv.key='durationMs' and$a$;
 if strpos(d,a)=0 then raise exception 'Extended observation validation anchor missing'; end if;
 d:=replace(d,a,b);
 a:=$a$kv.key in ('artworkAvailable','previewAvailable','destinationAvailable')$a$;
 b:=$a$kv.key in ('artworkAvailable','previewAvailable','destinationAvailable','releaseDetailsChecked','creditsChecked')$a$;
 if strpos(d,a)=0 then raise exception 'Extended observation boolean anchor missing'; end if;
 d:=replace(d,a,b);
 a:=$a$kv.key not in ('durationMs','artworkAvailable'$a$;
 b:=$a$kv.key not in ('durationMs','trackNumber','discNumber','releaseDetailsChecked','creditsChecked','artworkAvailable'$a$;
 if strpos(d,a)=0 then raise exception 'Extended observation type anchor missing'; end if;
 execute replace(d,a,b);
end $patch$;

-- Reuse the existing typed ISRC and duration admissions only for explicitly
-- scoped grants. Standing operation authority and independent verification
-- remain mandatory. No new Registry operation authority is issued here.
create function mizizi_private.recording_research_grant_dimension_v1(p_job uuid,p_dimension text)
returns boolean language sql stable security definer set search_path=pg_catalog as $$
 select exists(select 1 from mizizi_private.recording_research_grant_jobs_v1 b
 join mizizi_private.recording_research_grants_v1 g on g.id=b.grant_id
 where b.job_id=p_job and p_dimension=any(g.dimensions)
 and mizizi_private.recording_research_grant_job_v1(p_job,true))
$$;
revoke all on function mizizi_private.recording_research_grant_dimension_v1(uuid,text)
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;

-- Derive duration only from the current, policy-classified ISRC decision.
-- The legacy fixed-provider assessment remains unchanged for legacy jobs.
create function mizizi_private.recording_grant_duration_assessment_v1(p_job uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb; a jsonb; did uuid; n integer; origins integer; lo bigint; hi bigint;
 canonical bigint; b record; d platform_private.charts2_recording_determination_events_v1%rowtype;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception 'Restricted worker session required' using errcode='42501'; end if;
 if not mizizi_private.recording_research_grant_dimension_v1(p_job,'duration')
  or not mizizi_private.recording_research_grant_dimension_v1(p_job,'isrc') then return null; end if;
 select j.resource_id,c.workspace_id,c.revision,c.subject_id,j.input_payload,g.policy_sha into b
 from mizizi_private.recording_research_grant_jobs_v1 x
 join mizizi_private.recording_research_grants_v1 g on g.id=x.grant_id
 join platform_private.jobs j on j.id=x.job_id and j.status='succeeded' and j.locked_by is null
 join mizizi_private.cases c on c.id=j.resource_id and c.subject_id=x.recording_id
 where x.job_id=p_job and c.subject_type='recording' and c.claim_family_key='recording_research'
  and c.case_state in ('open','in_progress') and c.current_stage='research'
  and c.revision::text=j.input_payload->>'expected_case_revision'
  and j.command_type='mizizi.case_research_v1' and j.job_type='mizizi.case_research_v1'
  and exists(select 1 from mizizi_private.workspaces w where w.id=c.workspace_id and w.status='active'
   and w.workspace_key='wakilisha-internal')
  and exists(select 1 from platform_private.command_receipts r where r.id=j.command_receipt_id
   and r.resource_id=c.id and r.status='succeeded' and r.command_type=j.command_type)
 for update of j;
 if not found then return null; end if;
 select * into d from platform_private.charts2_current_determinations_v1() x
  where x.recording_id=b.subject_id and x.state='confirmed';
 if not found or not mizizi_private.recording_research_grant_reason_v1(
  b.input_payload->>'reason',d.recording_id,d.id,d.revision) then return null; end if;
 s:=jsonb_build_object('recordingId',d.recording_id,'caseId',b.resource_id,'workspaceId',b.workspace_id,
  'caseRevision',b.revision,'determinationEventId',d.id,'determinationRevision',d.revision,'policySha',b.policy_sha,
  'title',(select x->>'value' from jsonb_array_elements(d.assertions) x where x->>'field'='title' limit 1),
  'artist',(select x->>'value' from jsonb_array_elements(d.assertions) x where x->>'field'='artist_display' limit 1),
  'registry',(select jsonb_build_object('isrc',t.isrc) from public.registry_tracks t
    where t.id=d.canonical_track_id and t.status='active'));
 select count(*),(array_agg(e.id order by e.id))[1],(array_agg(e.claim_payload->'assessment' order by e.id))[1]
 into n,did,a
 from platform_private.registry_evidence_assertions e
 join platform_private.registry_mutation_operations o on o.id::text=e.claim_payload->>'operation_id'
  and o.status='succeeded' and o.verifier_status='passed' and o.result_payload->>'decision_id'=e.id::text
 where e.subject_type='recording' and e.subject_id=d.recording_id
  and e.claim_key='registry.recording.isrc.admission'
  and e.claim_payload#>>'{assessment,case_id}'=b.resource_id::text
  and e.claim_payload#>>'{assessment,research_policy_sha}'=b.policy_sha
  and e.claim_payload#>>'{assessment,ruleset}'='recording-isrc-classes-v2';
 if n<>1 or mizizi_private.recording_isrc_decision_current_v1(s,did) is not true then return null; end if;
 if exists(select 1 from mizizi_private.recording_research_receipts_v1(s) e
  where e.claim_payload->>'standing'='conflict') then return null; end if;
 -- Require two independent origins with durations on the exact admitted ISRC.
 select count(distinct x->>'origin'),min((e.claim_payload#>>'{observation,durationMs}')::bigint),
  max((e.claim_payload#>>'{observation,durationMs}')::bigint)
 into origins,lo,hi
 from jsonb_array_elements(a->'evidence') x
 join mizizi_private.recording_research_receipts_v1(s) e
  on e.id::text=x->>'id' and e.assertion_fingerprint=x->>'fingerprint'
 where e.claim_payload->>'standing'='candidate'
  and upper(btrim(e.claim_payload#>>'{observation,isrc}'))=a->>'isrc'
  and e.claim_payload#>>'{observation,durationMs}' ~ '^[1-9][0-9]{0,8}$';
 if origins<2 or lo is null or hi-lo>2000 then return null; end if;
 -- Other current observations and canonical values can veto the decision.
 if exists(select 1 from mizizi_private.recording_research_receipts_v1(s) e
  where e.claim_payload->>'standing'='candidate'
   and upper(btrim(e.claim_payload#>>'{observation,isrc}'))=a->>'isrc'
   and e.claim_payload#>>'{observation,durationMs}' ~ '^[1-9][0-9]{0,8}$'
   and ((e.claim_payload#>>'{observation,durationMs}')::bigint<hi-2000
    or (e.claim_payload#>>'{observation,durationMs}')::bigint>lo+2000)) then return null; end if;
 select t.duration_ms into canonical from public.registry_tracks t where t.id=d.canonical_track_id and t.status='active';
 if canonical is not null and (canonical<=0 or canonical<hi-2000 or canonical>lo+2000) then return null; end if;
 if exists(select 1 from jsonb_array_elements(d.assertions) x where x->>'field'='duration_ms'
  and case when x->>'value' ~ '^[1-9][0-9]{0,8}$' then
   (x->>'value')::bigint<hi-2000 or (x->>'value')::bigint>lo+2000 else true end) then return null; end if;
 return jsonb_build_object('contract','mizizi.recording_duration_assessment.v1',
  'ruleset','recording-duration-chart-anchored-v1','recording_id',d.recording_id,
  'determination_id',d.id,'determination_revision',d.revision,'case_id',b.resource_id,
  'workspace_id',b.workspace_id,'case_revision',b.revision,'research_policy_sha',b.policy_sha,
  'isrc_decision_id',did,'isrc',a->>'isrc','duration_ms',coalesce(canonical,lo),
  'range_ms',jsonb_build_array(lo,hi),'evidence',a->'evidence');
end $$;
revoke all on function mizizi_private.recording_grant_duration_assessment_v1(uuid)
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;
do $patch$
declare d text; anchor text;
begin
 select pg_get_functiondef('mizizi_private.recording_duration_assessment_v1(uuid)'::regprocedure) into d;
 anchor:='prior:=mizizi_private.recording_isrc_chart_anchored_assessment_v1(p_job);';
 if strpos(d,anchor)=0 then raise exception 'Duration assessment anchor missing'; end if;
 execute replace(d,anchor,$a$if mizizi_private.recording_research_grant_job_v1(p_job,true) then
  return mizizi_private.recording_grant_duration_assessment_v1(p_job); end if;
 $a$||anchor);
end $patch$;
create function mizizi_private.admit_recording_research_grant_knowledge_v1(p_grant uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare x record; gid uuid; eid uuid; n_isrc integer:=0; n_duration integer:=0;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception 'Restricted worker session required' using errcode='42501'; end if;
 perform 1 from mizizi_private.recording_research_grants_v1 where id=p_grant for share;
 if not mizizi_private.recording_research_grant_active_v1(p_grant) then
  raise exception 'Research grant inactive' using errcode='55000'; end if;
 -- ISRC decisions are made under the exact source-class policy while the
 -- worker holds the job lease. Never rerun the legacy fixed-source policy.
 select count(distinct b.job_id)::integer into n_isrc
 from mizizi_private.recording_research_grant_jobs_v1 b
 join platform_private.jobs j on j.id=b.job_id and j.status='succeeded'
 join platform_private.registry_evidence_assertions e
  on e.subject_type='recording' and e.subject_id=b.recording_id
  and e.claim_key='registry.recording.isrc.admission'
  and e.claim_payload#>>'{assessment,case_id}'=j.resource_id::text
  and e.claim_payload#>>'{assessment,research_policy_sha}'=split_part(j.input_payload->>'reason',':',4)
 join platform_private.registry_mutation_operations o
  on o.id::text=e.claim_payload->>'operation_id' and o.status='succeeded'
  and o.verifier_status='passed' and o.result_payload->>'decision_id'=e.id::text
 where b.grant_id=p_grant;
 for x in select b.job_id from mizizi_private.recording_research_grant_jobs_v1 b
  join platform_private.jobs j on j.id=b.job_id where b.grant_id=p_grant and j.status='succeeded'
  order by b.job_id loop
  if mizizi_private.recording_research_grant_dimension_v1(x.job_id,'duration')
   and mizizi_private.recording_research_grant_dimension_v1(x.job_id,'isrc') then
   gid:=mizizi_private.issue_recording_duration_grant_v1(x.job_id);
   if gid is not null then
    eid:=mizizi_private.execute_recording_duration_grant_v1(x.job_id,gid);
    if eid is null then raise exception 'Duration admission unconfirmed'; end if;
    n_duration:=n_duration+1;
   end if;
  end if;
 end loop;
 update mizizi_private.recording_research_grant_requests_v1
 set knowledge_at=clock_timestamp(),knowledge_result=jsonb_build_object('isrc',n_isrc,'duration',n_duration)
 where grant_id=p_grant;
 return jsonb_build_object('isrc',n_isrc,'duration',n_duration);
end $$;
revoke all on function mizizi_private.admit_recording_research_grant_knowledge_v1(uuid)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.admit_recording_research_grant_knowledge_v1(uuid)
 to mizizi_worker_a,mizizi_worker_b;
-- Authoritative Registry snapshot for this exact determination. Provider
-- candidates cannot create a Registry link. Preserve relationship status.
create function mizizi_private.recording_research_registry_snapshot_v1(p_recording uuid,p_event uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog as $$
 select jsonb_build_object(
  'trackId',t.id,'trackStatus',t.status,'title',t.title,'isrc',t.isrc,'durationMs',t.duration_ms,
  'artworkImageId',t.artwork_image_id,
  'releases',coalesce((select jsonb_agg(jsonb_build_object('membershipId',m.id,'releaseId',r.id,
    'title',r.title,'date',r.release_date,'type',r.release_type,'upc',r.upc,'status',m.status,
    'disc',m.disc_number,'position',m.track_number) order by m.disc_number,m.track_number,m.id)
    from public.registry_release_tracks m join public.registry_releases r on r.id=m.release_id
    where m.track_id=t.id and m.status='active' and r.status='active'),'[]'::jsonb),
  'credits',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'artistId',a.artist_id,
    'name',coalesce(a.display_credit,a.artist_name_text),'role',a.role,'order',a.credit_order)
    order by a.credit_order,a.id) from public.registry_track_artists a
    where a.track_id=t.id and a.status='active'),'[]'::jsonb),
  'providerLinks',coalesce((select jsonb_agg(jsonb_build_object('provider',l.provider_key,
    'objectId',l.provider_track_id,'territory',l.storefront) order by l.id)
    from public.registry_track_provider_links l where l.track_id=t.id and l.match_status='matched'),'[]'::jsonb))
 from platform_private.charts2_recording_determination_events_v1 d
 join public.registry_tracks t on t.id=d.canonical_track_id and t.status='active'
 where d.recording_id=p_recording and d.id=p_event
$$;
revoke all on function mizizi_private.recording_research_registry_snapshot_v1(uuid,uuid)
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;
do $patch$
declare d text; a text;
begin
 select pg_get_functiondef('mizizi_private.recording_research_job_subject_v1(uuid,text)'::regprocedure) into d;
 a:=$a$'assertions',d.assertions,$a$;
 if strpos(d,a)=0 then raise exception 'Registry snapshot anchor missing'; end if;
 execute replace(d,a,a||$a$
   'registryContext',mizizi_private.recording_research_registry_snapshot_v1(d.recording_id,d.id),$a$);
end $patch$;

create function mizizi_private.read_recording_grant_registry_v1(p_grant uuid)
returns setof jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 if mizizi_private.is_recording_worker_login_v1() is not true
  or not mizizi_private.recording_research_grant_active_v1(p_grant) then
  raise exception 'Active worker grant required' using errcode='42501'; end if;
 return query select jsonb_build_object('recordingId',b.recording_id,'registry',
  mizizi_private.recording_research_registry_snapshot_v1(b.recording_id,
    (t.value->>'determinationEventId')::uuid))
 from mizizi_private.recording_research_grant_jobs_v1 b
 join mizizi_private.recording_research_grants_v1 g on g.id=b.grant_id
 cross join lateral jsonb_array_elements(g.targets) t
 where b.grant_id=p_grant and t.value->>'recordingId'=b.recording_id::text;
end $$;
revoke all on function mizizi_private.read_recording_grant_registry_v1(uuid)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.read_recording_grant_registry_v1(uuid) to mizizi_worker_a,mizizi_worker_b;
do $patch$
declare d text; a text;
begin
 select pg_get_functiondef('mizizi_private.read_recording_research_batch_results_v1(uuid[])'::regprocedure) into d;
 a:=$a$'initialKnowledge',coalesce($a$;
 if strpos(d,a)=0 then raise exception 'Registry reporting anchor missing'; end if;
 execute replace(d,a,$a$'registryContext',mizizi_private.recording_research_registry_snapshot_v1(
   c.subject_id,split_part(j.input_payload->>'reason',':',2)::uuid),
   'initialKnowledge',coalesce($a$);
end $patch$;
-- A steward can explicitly review an observed provider identity for the
-- already-linked Registry Track. The existing typed Registry operation owns
-- the write and verification. Media references are deliberately excluded.
create table mizizi_private.recording_research_provider_reviews_v1 (
 grant_id uuid not null references mizizi_private.recording_research_grants_v1(id),
 evidence_id uuid not null references platform_private.registry_evidence_assertions(id),
 track_id uuid not null references public.registry_tracks(id),
 reviewed_by uuid not null references auth.users(id),
 reason text not null check(length(btrim(reason)) between 12 and 1000),
 authority jsonb not null, reviewed_at timestamptz not null default clock_timestamp(),
 primary key(grant_id,evidence_id,track_id)
);
alter table mizizi_private.recording_research_provider_reviews_v1 enable row level security;
revoke all on mizizi_private.recording_research_provider_reviews_v1
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;
create function public.admin_admit_mizizi_recording_provider_link_v1(
 p_grant uuid,p_recording uuid,p_evidence uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid; g mizizi_private.recording_research_grants_v1%rowtype;
 d platform_private.charts2_recording_determination_events_v1%rowtype;
 t public.registry_tracks%rowtype; e platform_private.registry_evidence_assertions%rowtype;
 j record; s jsonb; result jsonb; prior jsonb; provider text; object_id text;
 link_id uuid; decision_id uuid; projection jsonb;
begin
 actor:=mizizi_private.assert_headquarters_operator_v1('steward');
 if not coalesce(public.current_user_has_capability('manage_registry'),false) then
  raise exception 'Registry management permission required' using errcode='42501'; end if;
 if p_reason is null or length(btrim(p_reason)) not between 12 and 1000 then
  raise exception 'Review reason required' using errcode='22023'; end if;
 select * into strict g from mizizi_private.recording_research_grants_v1 where id=p_grant for share;
 if not mizizi_private.recording_research_grant_active_v1(g.id) or not ('registry'=any(g.dimensions))
  or not exists(select 1 from jsonb_array_elements(g.targets) x where x->>'recordingId'=p_recording::text)
 then raise exception 'Active Registry research grant required' using errcode='42501'; end if;
 select * into d from platform_private.charts2_current_determinations_v1() x
  where x.recording_id=p_recording and x.state='confirmed';
 if not found or not mizizi_private.recording_research_grant_reason_v1(
   'charts.recording.research:'||d.id||':'||d.revision||':'||g.policy_sha||':'||g.id,p_recording,d.id,d.revision)
 then raise exception 'Recording determination changed' using errcode='55000'; end if;
 select * into t from public.registry_tracks where id=d.canonical_track_id and status='active' for share;
 if not found then raise exception 'An active canonical Track is required' using errcode='55000'; end if;
 select c.id as case_id,c.workspace_id,c.revision into j
 from mizizi_private.recording_research_grant_jobs_v1 b
 join platform_private.jobs q on q.id=b.job_id and q.status='succeeded'
 join mizizi_private.cases c on c.id=q.resource_id and c.subject_id=b.recording_id
 where b.grant_id=g.id and b.recording_id=p_recording;
 if not found then raise exception 'Completed scoped research required' using errcode='55000'; end if;
 s:=jsonb_build_object('recordingId',p_recording,'caseId',j.case_id,'workspaceId',j.workspace_id,
  'caseRevision',j.revision,'determinationEventId',d.id,'determinationRevision',d.revision,'policySha',g.policy_sha);
 select * into e from mizizi_private.recording_research_receipts_v1(s) x where x.id=p_evidence
  and x.claim_key='registry.recording.research' and x.recorded_by_principal_key='system:mizizi'
  and x.source_kind='provider_api' and x.claim_payload->>'standing'='candidate'
  and x.claim_payload->>'case_revision'=j.revision::text;
 if not found then raise exception 'Current provider evidence required' using errcode='42501'; end if;
 provider:=e.claim_payload->>'provider'; object_id:=e.claim_payload->>'provider_object_id';
 if provider not in ('apple_music','spotify','musicbrainz') or object_id is null
  or not coalesce(case provider
   when 'apple_music' then object_id ~ '^[0-9]{4,24}$' and e.source_ref ~ '^https://music[.]apple[.]com/'
    and (split_part(e.source_ref,'?',1) like '%/'||object_id or substring(e.source_ref from '[?&]i=([0-9]+)')=object_id)
   when 'spotify' then object_id ~ '^[A-Za-z0-9]{22}$' and e.source_ref='https://open.spotify.com/track/'||object_id
   when 'musicbrainz' then object_id ~ '^[a-f0-9-]{36}$' and e.source_ref='https://musicbrainz.org/recording/'||object_id
   else false end,false)
  or (e.claim_payload#>>'{observation,isrc}' is not null and
    e.claim_payload#>>'{observation,isrc}' !~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$')
  or lower(btrim(e.claim_payload#>>'{observation,title}')) is distinct from
     lower(btrim((select x->>'value' from jsonb_array_elements(d.assertions) x where x->>'field'='title' limit 1)))
  or lower(btrim(e.claim_payload#>>'{observation,artist}')) is distinct from
     lower(btrim((select x->>'value' from jsonb_array_elements(d.assertions) x where x->>'field'='artist_display' limit 1)))
  or (t.isrc is not null and e.claim_payload#>>'{observation,isrc}' is not null
    and upper(t.isrc)<>upper(e.claim_payload#>>'{observation,isrc}'))
  or (t.duration_ms is not null and e.claim_payload#>>'{observation,durationMs}' ~ '^[1-9][0-9]{0,8}$'
    and abs(t.duration_ms::bigint-(e.claim_payload#>>'{observation,durationMs}')::bigint)>2000)
 then raise exception 'Provider identity conflicts with the canonical Track' using errcode='23514'; end if;
 if exists(select 1 from public.registry_track_provider_links l where l.track_id=t.id and l.provider_key=provider
  and l.match_status='matched' and l.provider_track_id<>object_id
  and (l.storefront is null or lower(l.storefront)='ke'))
 then raise exception 'Existing provider link requires separate reconciliation' using errcode='23514'; end if;
 select authority into prior from mizizi_private.recording_research_provider_reviews_v1
  where grant_id=g.id and evidence_id=e.id and track_id=t.id;
 if found then
  if not exists(select 1 from public.registry_track_provider_links l where l.track_id=t.id
   and l.provider_key=provider and l.provider_track_id=object_id and l.match_status='matched'
   and (l.storefront is null or lower(l.storefront)='ke')) then
   raise exception 'Previously reviewed provider link changed' using errcode='55000'; end if;
  return prior;
 end if;
 if exists(select 1 from public.registry_track_provider_links l where l.track_id=t.id
  and l.provider_key=provider and l.provider_track_id=object_id and l.match_status='matched'
  and (l.storefront is null or lower(l.storefront)='ke')) then
  result:=jsonb_build_object('_authority',jsonb_build_object('mode','already_current','verified',true));
 elsif exists(select 1 from public.registry_track_provider_links l where l.track_id=t.id
  and l.provider_key=provider and l.provider_track_id=object_id) then
  raise exception 'Existing provider link requires separate reconciliation' using errcode='23514';
 else
 result:=public.admin_admit_registry_track_provider_link_v1(t.id,provider,object_id,null,null,
  e.claim_payload#>>'{observation,isrc}',e.claim_payload#>>'{observation,releaseUpc}',null,null,
  case when e.claim_payload#>>'{observation,durationMs}' ~ '^[1-9][0-9]{0,8}$'
   then (e.claim_payload#>>'{observation,durationMs}')::integer else null end,
  case when provider='musicbrainz' then null else 'ke' end,'manual',1,'matched',
  jsonb_build_object('mizizi_grant_id',g.id,'mizizi_evidence_id',e.id,
   'evidence_fingerprint',e.assertion_fingerprint,'review_reason',btrim(p_reason)));
 end if;
 if result#>>'{_authority,verified}' is distinct from 'true' then
  raise exception 'Registry provider link verification failed' using errcode='23514'; end if;
 -- Project only a current corroborated ISRC through the existing typed
 -- Registry operation. An uncorroborated link remains a provider observation.
 select l.id into link_id from public.registry_track_provider_links l
  where l.track_id=t.id and l.provider_key=provider and l.provider_track_id=object_id
   and l.match_status='matched' and (l.storefront is null or lower(l.storefront)='ke')
  order by l.id limit 1;
 select e2.id into decision_id from platform_private.registry_evidence_assertions e2
  where e2.subject_type='recording' and e2.subject_id=p_recording
   and e2.claim_key='registry.recording.isrc.admission'
   and e2.claim_payload#>>'{assessment,case_id}'=j.case_id::text
   and e2.claim_payload#>>'{assessment,research_policy_sha}'=g.policy_sha
   and e2.claim_payload#>>'{assessment,isrc}'=e.claim_payload#>>'{observation,isrc}'
   and mizizi_private.recording_isrc_decision_current_v1(s,e2.id)
  order by e2.created_at desc,e2.id limit 1;
 if link_id is not null and decision_id is not null then
  projection:=platform_private.registry_track_isrc_projection_candidate_state_v1(t.id,link_id);
  if projection->>'candidate_state' in ('already_current','deterministic_projection_candidate') then
   result:=result||jsonb_build_object('_isrc_projection',
     public.admin_admit_registry_track_isrc_projection_v1(t.id,link_id));
  end if;
 end if;
 insert into mizizi_private.recording_research_provider_reviews_v1(grant_id,evidence_id,track_id,reviewed_by,reason,authority)
 values(g.id,e.id,t.id,actor,btrim(p_reason),result);
 return result;
end $$;
revoke all on function public.admin_admit_mizizi_recording_provider_link_v1(uuid,uuid,uuid,text)
 from public,anon,authenticated,service_role;
grant execute on function public.admin_admit_mizizi_recording_provider_link_v1(uuid,uuid,uuid,text) to authenticated;
-- Expose the current linked Track identity to authorized Admin reviewers.
do $patch$
declare d text; a text;
begin
 select pg_get_functiondef('public.admin_mizizi_recording_observations_v1(uuid)'::regprocedure) into d;
 a:=$a$'evidenceId',e.id,$a$;
 if strpos(d,a)=0 then raise exception 'Observation review anchor missing'; end if;
 execute replace(d,a,a||$a$
   'registryReviewState',case when d.state='confirmed' then (
     select jsonb_build_object(
       'trackFingerprint',platform_private.registry_subject_state_fingerprint('track',t.id),
       'releaseFingerprint',platform_private.registry_subject_state_fingerprint('release',r.id),
       'trackNumber',t.track_number,'discNumber',t.disc_number,
       'releaseDate',r.release_date,'releaseUpc',r.upc)
     from public.registry_tracks t left join public.registry_releases r on r.id=t.release_id
     where t.id=d.canonical_track_id and t.status='active'
   ) else null end,
   'registryTrackId',case when d.state='confirmed' and exists(select 1 from public.registry_tracks t
     where t.id=d.canonical_track_id and t.status='active') then d.canonical_track_id else null end,$a$);
end $patch$;
-- A reviewed MIZIZI intake is bound to the original evidence and grant.
-- No media URL or credit is inferred from a provider availability flag.
do $constraints$
declare n text; expr text;
begin
 foreach n in array array['registry_provider_track_suggestions_intake_origin_check',
  'registry_provider_track_suggestions_provider_evidence_check'] loop
  select pg_get_expr(conbin,conrelid) into strict expr from pg_constraint
   where conrelid='public.registry_provider_track_suggestions'::regclass and conname=n;
  execute format('alter table public.registry_provider_track_suggestions drop constraint %I',n);
  execute format('alter table public.registry_provider_track_suggestions add constraint %I check ((%s) or
   (intake_origin=''mizizi_research'' and canonical_track_id is not null and provider_key is null
    and provider_object_id is null and provider_url is null and playback_kind is null))',n,expr);
 end loop;
end $constraints$;

create table mizizi_private.recording_research_profile_reviews_v1 (
 grant_id uuid not null references mizizi_private.recording_research_grants_v1(id),
 evidence_id uuid not null references platform_private.registry_evidence_assertions(id),
 track_id uuid not null references public.registry_tracks(id),
 fields text[] not null,
 correction_state text not null default '',
 artist_id uuid references public.registry_artists(id),
 suggestion_id uuid not null unique references public.registry_provider_track_suggestions(id),
 reviewed_by uuid not null references auth.users(id),
 reason text not null,
 receipt jsonb not null,
 reviewed_at timestamptz not null default clock_timestamp(),
 primary key(grant_id,evidence_id,track_id,fields,correction_state)
);
alter table mizizi_private.recording_research_profile_reviews_v1 enable row level security;
revoke all on mizizi_private.recording_research_profile_reviews_v1
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;

create function public.admin_review_mizizi_recording_profile_v1(
 p_grant uuid,p_recording uuid,p_evidence uuid,p_fields text[],p_reason text,p_artist uuid default null,
 p_expected_state text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid; g mizizi_private.recording_research_grants_v1%rowtype;
 d platform_private.charts2_recording_determination_events_v1%rowtype;
 t public.registry_tracks%rowtype; rel public.registry_releases%rowtype;
 e platform_private.registry_evidence_assertions%rowtype; j record; s jsonb; obs jsonb;
 f text; field_name text; val text; proposed jsonb:='{}'; sid uuid; receipt jsonb:='{}';
 prior jsonb; fs text[]; duration_value text; artist public.registry_artists%rowtype; credit_id uuid;
 correction_kind text;
begin
 actor:=mizizi_private.assert_headquarters_operator_v1('steward');
 if not coalesce(public.current_user_has_capability('manage_registry'),false) then
  raise exception 'Registry management permission required' using errcode='42501'; end if;
 if p_reason is null or length(btrim(p_reason)) not between 12 and 1000
  or p_fields is null or cardinality(p_fields) not between 1 and 7
  or (select count(distinct x) from unnest(p_fields) x)<>cardinality(p_fields)
  or exists(select 1 from unnest(p_fields) x where x is null or x not in
   ('durationMs','releaseTitle','releaseDate','releaseUpc','trackNumber','discNumber','primaryArtist'))
 then raise exception 'Invalid profile review' using errcode='22023'; end if;
 select array_agg(x order by x) into fs from unnest(p_fields) x;
 if p_expected_state is not null then
  if p_expected_state !~ '^[0-9a-f]{64}$' then
   raise exception 'Invalid correction state' using errcode='22023'; end if;
  if fs <@ array['releaseDate','releaseUpc'] then correction_kind:='release';
  elsif fs <@ array['trackNumber','discNumber'] then correction_kind:='track';
  else raise exception 'Correct one release or track subject at a time' using errcode='22023'; end if;
 end if;
 select * into strict g from mizizi_private.recording_research_grants_v1 where id=p_grant for share;
 if not mizizi_private.recording_research_grant_active_v1(g.id) or not ('registry'=any(g.dimensions))
  or not exists(select 1 from jsonb_array_elements(g.targets) x where x->>'recordingId'=p_recording::text)
 then raise exception 'Active Registry grant required' using errcode='42501'; end if;
 foreach f in array fs loop
  if not (case when f='durationMs' then 'duration' when f='primaryArtist' then 'credits' else 'release' end=any(g.dimensions))
  then raise exception 'Field outside grant' using errcode='42501'; end if;
 end loop;
 select * into d from platform_private.charts2_current_determinations_v1() x
  where x.recording_id=p_recording and x.state='confirmed';
 if not found or not mizizi_private.recording_research_grant_reason_v1(
   'charts.recording.research:'||d.id||':'||d.revision||':'||g.policy_sha||':'||g.id,p_recording,d.id,d.revision)
 then raise exception 'Recording determination changed' using errcode='55000'; end if;
 select * into t from public.registry_tracks where id=d.canonical_track_id and status='active' for update;
 if not found then raise exception 'Active canonical Track required' using errcode='55000'; end if;
 select c.id as case_id,c.workspace_id,c.revision,b.job_id into j
 from mizizi_private.recording_research_grant_jobs_v1 b
 join platform_private.jobs q on q.id=b.job_id and q.status='succeeded'
 join mizizi_private.cases c on c.id=q.resource_id and c.subject_id=b.recording_id
 where b.grant_id=g.id and b.recording_id=p_recording;
 if not found then raise exception 'Completed scoped research required' using errcode='55000'; end if;
 s:=jsonb_build_object('recordingId',p_recording,'caseId',j.case_id,'workspaceId',j.workspace_id,
  'caseRevision',j.revision,'determinationEventId',d.id,'determinationRevision',d.revision,'policySha',g.policy_sha);
 select * into e from mizizi_private.recording_research_receipts_v1(s) x
  where x.id=p_evidence and x.claim_key='registry.recording.research'
   and x.recorded_by_principal_key='system:mizizi' and x.source_kind='provider_api'
   and x.claim_payload->>'standing'='candidate' and x.claim_payload->>'case_revision'=j.revision::text;
 if not found then raise exception 'Current provider evidence required' using errcode='42501'; end if;
 obs:=e.claim_payload->'observation';
 if not exists(select 1 from public.registry_track_provider_links l where l.track_id=t.id
  and l.provider_key=e.claim_payload->>'provider' and l.provider_track_id=e.claim_payload->>'provider_object_id'
  and l.match_status='matched' and (l.storefront is null or lower(l.storefront)='ke'))
 then raise exception 'Review the provider link first' using errcode='55000'; end if;
 select r.receipt into prior from mizizi_private.recording_research_profile_reviews_v1 r
  where grant_id=g.id and evidence_id=e.id and track_id=t.id and fields=fs
   and artist_id is not distinct from p_artist and correction_state=coalesce(p_expected_state,'');
 if found then return prior; end if;
 if exists(select 1 from mizizi_private.recording_research_profile_reviews_v1
  where grant_id=g.id and evidence_id=e.id and track_id=t.id and fields=fs
   and correction_state=coalesce(p_expected_state,''))
 then raise exception 'Review already bound to another artist' using errcode='23514'; end if;
 if ('primaryArtist'=any(fs)) is distinct from (p_artist is not null) then
  raise exception 'Exact artist selection required for primary credit' using errcode='22023'; end if;
 if p_artist is not null then
  select * into artist from public.registry_artists where id=p_artist and status='active' for share;
  if not found or lower(btrim(artist.display_name)) is distinct from lower(btrim(obs->>'artist'))
  then raise exception 'Exact active Artist match required' using errcode='23514'; end if;
  if exists(select 1 from public.registry_track_artists a where a.track_id=t.id and a.status='active'
   and a.role='primary_artist' and a.artist_id is distinct from p_artist)
  then raise exception 'Existing primary credit requires separate reconciliation' using errcode='23514'; end if;
 end if;
 if exists(select 1 from unnest(fs) x where x not in ('durationMs','primaryArtist')) then
  select * into rel from public.registry_releases where id=t.release_id and status<>'archived' for update;
  if not found or lower(btrim(rel.title)) is distinct from lower(btrim(obs->>'releaseTitle'))
  then raise exception 'Matching canonical Release required' using errcode='55000'; end if;
 end if;
 if correction_kind is not null and p_expected_state is distinct from
   platform_private.registry_subject_state_fingerprint(correction_kind,
    case when correction_kind='track' then t.id else rel.id end)
 then raise exception 'Registry state changed; review again' using errcode='55000'; end if;
 foreach f in array fs loop
  val:=case when f='primaryArtist' then obs->>'artist' else obs->>f end;
  if val is null or btrim(val)='' then raise exception 'Field has no evidence: %',f using errcode='22023'; end if;
  case f
   when 'primaryArtist' then
    continue;
   when 'durationMs' then
    select x.claim_payload#>>'{assessment,duration_ms}' into duration_value
    from platform_private.registry_evidence_assertions x
    join platform_private.registry_mutation_operations o on o.id::text=x.claim_payload->>'operation_id'
      and o.status='succeeded' and o.verifier_status='passed' and o.result_payload->>'decision_id'=x.id::text
    where x.subject_type='recording' and x.subject_id=p_recording
     and x.claim_key='registry.recording.duration.admission'
     and x.claim_payload#>>'{assessment,case_id}'=j.case_id::text
     and x.claim_payload#>>'{assessment,research_policy_sha}'=g.policy_sha
     and x.claim_payload#>>'{assessment,determination_id}'=d.id::text
    order by x.created_at desc,x.id limit 1;
    if duration_value is null or duration_value !~ '^[1-9][0-9]{0,8}$'
     or val !~ '^[1-9][0-9]{0,8}$' then raise exception 'Corroborated duration required' using errcode='55000'; end if;
    if abs(duration_value::bigint-val::bigint)>2000 or
     (t.duration_ms is not null and t.duration_ms::text<>duration_value)
    then raise exception 'Duration conflicts with canonical state' using errcode='23514'; end if;
    field_name:='duration_ms'; val:=duration_value;
   when 'releaseTitle' then field_name:='release_title';
   when 'releaseDate' then
    if val !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Full release date required' using errcode='22023'; end if;
    perform val::date;
    if correction_kind is null and ((rel.release_date is not null and rel.release_date<>val::date) or
     (rel.release_date_precision is not null and rel.release_date_precision not in ('day','unknown'))) then raise exception 'Release date conflict' using errcode='23514'; end if;
    field_name:='release_date';
   when 'releaseUpc' then
    if val !~ '^[0-9]{8,14}$' or (correction_kind is null and rel.upc is not null and rel.upc<>val)
    then raise exception 'Release UPC conflict' using errcode='23514'; end if;
    field_name:='upc';
   when 'trackNumber' then
    if val !~ '^[1-9][0-9]{0,3}$' or (correction_kind is null and t.track_number is not null and t.track_number::text<>val)
    then raise exception 'Track position conflict' using errcode='23514'; end if;
    field_name:='track_number';
   when 'discNumber' then
    if val !~ '^[1-9][0-9]{0,3}$' or (correction_kind is null and t.disc_number is not null and t.disc_number::text<>val)
    then raise exception 'Disc position conflict' using errcode='23514'; end if;
    field_name:='disc_number';
  end case;
  proposed:=proposed||jsonb_build_object(field_name,val);
 end loop;
 insert into public.registry_provider_track_suggestions
  (intake_origin,canonical_track_id,requested_by,validation_snapshot)
 values('mizizi_research',t.id,actor,jsonb_build_object('grant_id',g.id,'evidence_id',e.id,
  'evidence_fingerprint',e.assertion_fingerprint,'reason',btrim(p_reason),
  'correction_state',p_expected_state)) returning id into sid;
 for f,val in select key,value from jsonb_each_text(proposed) loop
  insert into public.registry_enrichment_suggestions
   (registry_entity_type,registry_entity_id,field_name,suggested_value,decision_status,decision_reason)
  values('track',sid::text,f,val,'approved',btrim(p_reason));
  if f='release_date' then
   insert into public.registry_enrichment_suggestions
    (registry_entity_type,registry_entity_id,field_name,suggested_value,decision_status,decision_reason)
   values('track',sid::text,'release_date_precision','day','approved',btrim(p_reason));
  end if;
 end loop;
 if 'primaryArtist'=any(fs) then
  if exists(select 1 from public.registry_track_artists a where a.track_id=t.id
   and a.artist_id=p_artist and a.role='primary_artist' and a.status='active') then
   receipt:=receipt||jsonb_build_object('credit',jsonb_build_object('mode','already_current'));
  else
   insert into public.registry_provider_track_suggestion_artists
    (suggestion_id,credit_order,credit_role,resolution_mode,registry_artist_id,observed_name)
   values(sid,1,'primary','existing_artist',p_artist,obs->>'artist') returning id into credit_id;
   receipt:=receipt||jsonb_build_object('credit',public.admin_reconcile_registry_track_intake_credit_v1(sid,credit_id,t.id));
  end if;
 end if;
 if proposed ?| array['duration_ms','track_number','disc_number'] then
  receipt:=receipt||jsonb_build_object('track',public.admin_admit_registry_track_intake_track_profile_v1(sid,t.id,coalesce(correction_kind='track',false)));
 end if;
 if proposed ?| array['release_title','release_date','upc'] then
  receipt:=receipt||jsonb_build_object('release',public.admin_admit_registry_track_intake_release_profile_v1(sid,t.id,coalesce(correction_kind='release',false)));
 end if;
 if exists(select 1 from jsonb_each(receipt) x where x.value->>'verifier_status' is distinct from 'passed'
   and coalesce(x.value->>'mode','') not in ('already_current','no_reviewed_fields')
   and x.value#>>'{_authority,verified}' is distinct from 'true')
 then raise exception 'Registry profile verification failed' using errcode='23514'; end if;
 receipt:=receipt||jsonb_build_object('suggestionId',sid,'fields',fs);
 insert into mizizi_private.recording_research_profile_reviews_v1
  (grant_id,evidence_id,track_id,fields,correction_state,artist_id,suggestion_id,reviewed_by,reason,receipt)
 values(g.id,e.id,t.id,fs,coalesce(p_expected_state,''),p_artist,sid,actor,btrim(p_reason),receipt);
 return receipt;
end $$;
revoke all on function public.admin_review_mizizi_recording_profile_v1(uuid,uuid,uuid,text[],text,uuid,text)
 from public,anon,authenticated,service_role;
grant execute on function public.admin_review_mizizi_recording_profile_v1(uuid,uuid,uuid,text[],text,uuid,text) to authenticated;

-- Bind only an already retained artwork URL to an independently cleared
-- existing asset. Research cannot create an asset or publish a new URL.
create table mizizi_private.recording_research_artwork_reviews_v1 (
 grant_id uuid not null references mizizi_private.recording_research_grants_v1(id),
 evidence_id uuid not null references platform_private.registry_evidence_assertions(id),
 track_id uuid not null references public.registry_tracks(id),
 asset_id uuid not null references public.registry_media_assets(id),
 reviewed_by uuid not null references auth.users(id),
 reason text not null,
 receipt jsonb not null,
 reviewed_at timestamptz not null default clock_timestamp(),
 primary key(grant_id,evidence_id,track_id,asset_id)
);
alter table mizizi_private.recording_research_artwork_reviews_v1 enable row level security;
revoke all on mizizi_private.recording_research_artwork_reviews_v1
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;
create function public.admin_review_mizizi_recording_artwork_v1(
 p_grant uuid,p_recording uuid,p_evidence uuid,p_asset uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid; g mizizi_private.recording_research_grants_v1%rowtype;
 d platform_private.charts2_recording_determination_events_v1%rowtype;
 t public.registry_tracks%rowtype; a public.registry_media_assets%rowtype;
 e platform_private.registry_evidence_assertions%rowtype; j record; s jsonb; r jsonb;
begin
 actor:=mizizi_private.assert_headquarters_operator_v1('steward');
 if not coalesce(public.current_user_has_capability('manage_registry'),false)
 then raise exception 'Registry management permission required' using errcode='42501'; end if;
 if p_reason is null or length(btrim(p_reason)) not between 12 and 1000 or p_asset is null
 then raise exception 'An asset and review reason are required' using errcode='22023'; end if;
 select * into strict g from mizizi_private.recording_research_grants_v1 where id=p_grant for share;
 if not mizizi_private.recording_research_grant_active_v1(g.id)
  or not ('registry'=any(g.dimensions)) or not ('artwork'=any(g.dimensions))
  or not exists(select 1 from jsonb_array_elements(g.targets) x where x->>'recordingId'=p_recording::text)
 then raise exception 'Active artwork and Registry grant required' using errcode='42501'; end if;
 select * into d from platform_private.charts2_current_determinations_v1() x
  where x.recording_id=p_recording and x.state='confirmed';
 if not found or not mizizi_private.recording_research_grant_reason_v1(
   'charts.recording.research:'||d.id||':'||d.revision||':'||g.policy_sha||':'||g.id,p_recording,d.id,d.revision)
 then raise exception 'Recording determination changed' using errcode='55000'; end if;
 select * into t from public.registry_tracks where id=d.canonical_track_id and status='active' for update;
 if not found then raise exception 'Active canonical Track required' using errcode='55000'; end if;
 select c.id as case_id,c.workspace_id,c.revision into j
 from mizizi_private.recording_research_grant_jobs_v1 b
 join platform_private.jobs q on q.id=b.job_id and q.status='succeeded'
 join mizizi_private.cases c on c.id=q.resource_id and c.subject_id=b.recording_id
 where b.grant_id=g.id and b.recording_id=p_recording;
 if not found then raise exception 'Completed scoped research required' using errcode='55000'; end if;
 s:=jsonb_build_object('recordingId',p_recording,'caseId',j.case_id,'workspaceId',j.workspace_id,
  'caseRevision',j.revision,'determinationEventId',d.id,'determinationRevision',d.revision,'policySha',g.policy_sha);
 select * into e from mizizi_private.recording_research_receipts_v1(s) x
  where x.id=p_evidence and x.claim_key='registry.recording.research'
   and x.recorded_by_principal_key='system:mizizi' and x.source_kind='provider_api'
   and x.claim_payload->>'standing'='candidate' and x.claim_payload->>'case_revision'=j.revision::text;
 if not found or not mizizi_private.recording_research_media_ref_v1(
  e.claim_payload->>'provider','artworkRef',e.claim_payload#>>'{observation,artworkRef}')
 then raise exception 'Current artwork evidence required' using errcode='42501'; end if;
 if not exists(select 1 from public.registry_track_provider_links l where l.track_id=t.id
  and l.provider_key=e.claim_payload->>'provider' and l.provider_track_id=e.claim_payload->>'provider_object_id'
  and l.match_status='matched' and (l.storefront is null or lower(l.storefront)='ke'))
 then raise exception 'Review the provider link first' using errcode='55000'; end if;
 select * into a from public.registry_media_assets where id=p_asset for share;
 if not found or a.status<>'active' or a.media_kind<>'image'
  or a.asset_purpose is distinct from 'track_artwork' or a.rights_status not in ('owned','licensed','public_domain')
  or a.country_code is distinct from 'KE'
  or a.url is distinct from e.claim_payload#>>'{observation,artworkRef}'
  or t.artwork_url is distinct from a.url
 then raise exception 'Independently cleared, matching retained artwork required' using errcode='23514'; end if;
 select v.receipt into r from mizizi_private.recording_research_artwork_reviews_v1 v
  where v.grant_id=g.id and v.evidence_id=e.id and v.track_id=t.id and v.asset_id=a.id;
 if found then return r; end if;
 r:=public.admin_admit_registry_track_media_asset_candidate_v1(t.id,a.id);
 if r#>>'{_authority,verified}' is distinct from 'true'
 then raise exception 'Artwork binding verification failed' using errcode='23514'; end if;
 insert into mizizi_private.recording_research_artwork_reviews_v1
  (grant_id,evidence_id,track_id,asset_id,reviewed_by,reason,receipt)
 values(g.id,e.id,t.id,a.id,actor,btrim(p_reason),
  jsonb_build_object('_authority',r->'_authority','trackId',t.id,'assetId',a.id));
 return jsonb_build_object('_authority',r->'_authority','trackId',t.id,'assetId',a.id);
end $$;
revoke all on function public.admin_review_mizizi_recording_artwork_v1(uuid,uuid,uuid,uuid,text)
 from public,anon,authenticated,service_role;
grant execute on function public.admin_review_mizizi_recording_artwork_v1(uuid,uuid,uuid,uuid,text) to authenticated;

commit;
