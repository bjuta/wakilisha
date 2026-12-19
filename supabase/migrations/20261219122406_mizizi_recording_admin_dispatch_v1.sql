-- One immutable operator intent for the exact published Ranking and research policy.
-- No alternate per-Recording queue, evidence store, publication or media authority.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

create table mizizi_private.recording_admin_dispatches_v1 (
 id uuid primary key default gen_random_uuid(),
 edition_id text not null check (edition_id ~ '^charts2-recording-[a-f0-9]{64}$'),
 ranking_sha text not null check (ranking_sha ~ '^[a-f0-9]{64}$'),
 policy_sha text not null check (policy_sha ~ '^[a-f0-9]{64}$'),
 requested_by uuid not null,
 requested_session uuid not null,
 requested_at timestamptz not null default clock_timestamp(),
 last_dispatch_attempt_at timestamptz,
 admitted_at timestamptz,
 cohort jsonb,
 unique(edition_id,ranking_sha,policy_sha),
 check ((admitted_at is null and cohort is null) or
        (admitted_at is not null and jsonb_typeof(cohort)='array' and jsonb_array_length(cohort)=100))
);
alter table mizizi_private.recording_admin_dispatches_v1 enable row level security;
revoke all on mizizi_private.recording_admin_dispatches_v1 from public,anon,authenticated,service_role,mizizi_executor;
comment on table mizizi_private.recording_admin_dispatches_v1 is
 'Exact human dispatch receipt and one-time shared-job bindings. Per-Recording execution, retries, completion and evidence remain in existing ledgers.';

-- The only edition eligible for new execution is the currently published Top 100.
create function mizizi_private.verify_recording_admin_edition_v1(p_edition text,p_ranking text)
returns void language plpgsql security definer set search_path=pg_catalog set lock_timeout='5s' as $$
declare ed public.wk_chart_editions_v2%rowtype;
 fr platform_private.charts2_private_freezes_v1%rowtype;
begin
 if p_edition is null or p_edition !~ '^charts2-recording-[a-f0-9]{64}$'
 or p_ranking is null or p_ranking !~ '^[a-f0-9]{64}$' then
  raise exception 'charts2_research_invalid_edition' using errcode='22023'; end if;
 -- Serialize publication/withdrawal with admission to prevent selecting a
 -- different "latest" edition inside the original batch gateway.
 lock table public.wk_chart_editions_v2 in share mode;
 select * into ed from public.wk_chart_editions_v2 where program_id='top100' and status='published'
 order by edition_date desc,id desc limit 1;
 if not found or ed.id is distinct from p_edition then
  raise exception 'charts2_research_edition_changed' using errcode='55000'; end if;
 select * into strict fr from platform_private.charts2_private_freezes_v1
 where platform_private.charts2_public_edition_id_v2(id)=ed.id;
 if fr.ranking_sha256 is distinct from p_ranking
 or ed.rule_set_snapshot->>'contract' is distinct from 'charts2-recording-draft/v2'
 or jsonb_array_length(fr.ranking) is distinct from 100
 or encode(extensions.digest(fr.ranking::text,'sha256'),'hex') is distinct from fr.ranking_sha256
 or encode(extensions.digest(fr.closure_manifest::text,'sha256'),'hex') is distinct from fr.input_sha256
 or fr.closure_manifest->'ranking' is distinct from fr.ranking
 or (select count(distinct x->>'recording_id') from jsonb_array_elements(fr.ranking) x)<>100
 or (select count(*) from public.admin_audit_events a
   where a.event_type='charts2_recording_published_v2' and a.target_table='wk_chart_editions_v2'
   and a.target_record_id=ed.id and a.metadata->>'freeze_id'=fr.id::text
   and a.metadata->>'ranking_sha256'=fr.ranking_sha256
   and a.metadata->>'input_sha256'=fr.input_sha256)<>1 then
  raise exception 'charts2_research_unverified_cohort' using errcode='55000'; end if;
end $$;
revoke all on function mizizi_private.verify_recording_admin_edition_v1(text,text)
 from public,anon,authenticated,service_role,mizizi_executor;

-- Use the existing authenticated actor+session verification pattern from
-- charts2_recording_workflow_v2; require Charts AND Headquarters steward.
create function mizizi_private.assert_recording_admin_actor_v1(p_actor uuid,p_session uuid,p_minimum text,p_check_session boolean)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare saved_claims text; saved_sub text; saved_role text;
begin
 if p_actor is null or p_session is null or p_check_session is null
  or not exists(select 1 from auth.users u where u.id=p_actor
    and (nullif(to_jsonb(u)->>'deleted_at','') is null)
    and (nullif(to_jsonb(u)->>'banned_until','') is null or (to_jsonb(u)->>'banned_until')::timestamptz<=clock_timestamp()))
  or (p_check_session and not exists(select 1 from auth.sessions s
    where s.id=p_session and s.user_id=p_actor
     and (nullif(to_jsonb(s)->>'not_after','') is null or (to_jsonb(s)->>'not_after')::timestamptz>clock_timestamp()))) then
  raise exception 'charts2_research_session_denied' using errcode='42501'; end if;
 saved_claims:=current_setting('request.jwt.claims',true);
 saved_sub:=current_setting('request.jwt.claim.sub',true);
 saved_role:=current_setting('request.jwt.claim.role',true);
 perform set_config('request.jwt.claims',jsonb_build_object('sub',p_actor,'role','authenticated','session_id',p_session)::text,true);
 perform set_config('request.jwt.claim.sub',p_actor::text,true);
 perform set_config('request.jwt.claim.role','authenticated',true);
 if not coalesce(public.current_user_has_capability('manage_charts'),false) then
  raise exception 'charts2_research_actor_denied' using errcode='42501'; end if;
 perform mizizi_private.assert_headquarters_operator_v1(p_minimum);
 perform set_config('request.jwt.claims',coalesce(saved_claims,''),true);
 perform set_config('request.jwt.claim.sub',coalesce(saved_sub,''),true);
 perform set_config('request.jwt.claim.role',coalesce(saved_role,''),true);
end $$;
revoke all on function mizizi_private.assert_recording_admin_actor_v1(uuid,uuid,text,boolean)
 from public,anon,authenticated,service_role,mizizi_executor;

create function mizizi_private.recording_admin_progress_v1(p_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare d mizizi_private.recording_admin_dispatches_v1%rowtype; counts jsonb;
begin
 select * into strict d from mizizi_private.recording_admin_dispatches_v1 where id=p_id;
 select coalesce(jsonb_object_agg(s.status,s.n),'{}'::jsonb)
 into counts from (
  select j.status,count(*) as n from jsonb_array_elements(coalesce(d.cohort,'[]'::jsonb)) x
    join platform_private.jobs j on j.id=(x->>'jobId')::uuid
    join mizizi_private.cases c on c.id=j.resource_id and c.subject_type='recording' and c.subject_id=(x->>'recordingId')::uuid
    join mizizi_private.workspaces w on w.id=c.workspace_id and w.workspace_key='wakilisha-internal'
   where j.command_type='mizizi.case_research_v1' and j.job_type='mizizi.case_research_v1'
     and split_part(j.input_payload->>'reason',':',4)=d.policy_sha
   group by j.status
 ) s;
 if d.admitted_at is not null and (select coalesce(sum(value::int),0) from jsonb_each_text(counts))<>100 then
  raise exception 'charts2_research_job_binding_invalid' using errcode='55000'; end if;
 return jsonb_build_object('requestId',d.id,'editionId',d.edition_id,'rankingSha256',d.ranking_sha,
  'policySha256',d.policy_sha,'total',100,'admitted',d.admitted_at is not null,
  'counts',counts,'requestedAt',d.requested_at,'lastDispatchAttemptAt',d.last_dispatch_attempt_at,
  'publicationAuthority',false);
end $$;
revoke all on function mizizi_private.recording_admin_progress_v1(uuid)
 from public,anon,authenticated,service_role,mizizi_executor;

-- Service-only boundary. The Edge function verifies the human JWT and provides
-- a server-configured policy hash; browser cannot supply worker inputs or IDs.
create function public.admin_mizizi_recording_dispatch_v1(
 p_actor uuid,p_session uuid,p_action text,p_edition text,p_ranking text,p_policy text,p_ack text
) returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare d mizizi_private.recording_admin_dispatches_v1%rowtype; reserve boolean:=false; latest boolean;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'charts2_research_service_required' using errcode='42501'; end if;
 if p_action not in ('read','start') or p_action is null or p_policy is null or p_policy !~ '^[a-f0-9]{64}$'
 or p_edition is null or p_edition !~ '^charts2-recording-[a-f0-9]{64}$'
 or p_ranking is null or p_ranking !~ '^[a-f0-9]{64}$' then
  raise exception 'charts2_research_invalid_request' using errcode='22023'; end if;
 perform mizizi_private.assert_recording_admin_actor_v1(p_actor,p_session,case when p_action='start' then 'steward' else 'reader' end,true);
 select e.id=p_edition into latest from public.wk_chart_editions_v2 e where e.program_id='top100' and e.status='published'
 order by e.edition_date desc,e.id desc limit 1;
 if p_action='start' then
  if p_ack is distinct from 'Run private research on these exact 100 Recordings; no publication or playback authority.' then
   raise exception 'charts2_research_approval_required' using errcode='22023'; end if;
  perform mizizi_private.verify_recording_admin_edition_v1(p_edition,p_ranking);
  insert into mizizi_private.recording_admin_dispatches_v1(edition_id,ranking_sha,policy_sha,requested_by,requested_session)
   values(p_edition,p_ranking,p_policy,p_actor,p_session)
   on conflict(edition_id,ranking_sha,policy_sha) do nothing;
  select * into strict d from mizizi_private.recording_admin_dispatches_v1
   where edition_id=p_edition and ranking_sha=p_ranking and policy_sha=p_policy for update;
  -- Dispatch may be retried after an uncertain HTTP response; serialize and
  -- throttle attempts. Job completion, not an HTTP 204, is execution proof.
  if (d.last_dispatch_attempt_at is null or d.last_dispatch_attempt_at<clock_timestamp()-interval '10 minutes')
    and (d.cohort is null or exists(select 1 from jsonb_array_elements(d.cohort) x
      join platform_private.jobs j on j.id=(x->>'jobId')::uuid
      where j.status in ('queued','retry_wait','running'))) then
   update mizizi_private.recording_admin_dispatches_v1 set last_dispatch_attempt_at=clock_timestamp()
    where id=d.id;
   reserve:=true;
  end if;
 else
  select * into d from mizizi_private.recording_admin_dispatches_v1
   where edition_id=p_edition and ranking_sha=p_ranking and policy_sha=p_policy;
 end if;
 return jsonb_build_object('latest',coalesce(latest,false),'dispatchReserved',reserve,
  'progress',case when d.id is null then null else mizizi_private.recording_admin_progress_v1(d.id) end);
end $$;
revoke all on function public.admin_mizizi_recording_dispatch_v1(uuid,uuid,text,text,text,text,text)
 from public,anon,authenticated,mizizi_executor;
grant execute on function public.admin_mizizi_recording_dispatch_v1(uuid,uuid,text,text,text,text,text) to service_role;

-- JIT worker receives only a durable request ID and the normalized runtime
-- policy hash. Binding to the exact cohort and recording job IDs is atomic.
create function mizizi_private.admit_recording_admin_dispatch_v1(p_id uuid,p_policy text)
returns setof jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare d mizizi_private.recording_admin_dispatches_v1%rowtype; bound jsonb;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 select * into strict d from mizizi_private.recording_admin_dispatches_v1 where id=p_id;
 if p_policy is distinct from d.policy_sha then
  raise exception 'charts2_research_policy_changed' using errcode='55000'; end if;
 perform mizizi_private.verify_recording_admin_edition_v1(d.edition_id,d.ranking_sha);
 select * into strict d from mizizi_private.recording_admin_dispatches_v1 where id=p_id for update;
 if p_policy is distinct from d.policy_sha then
  raise exception 'charts2_research_policy_changed' using errcode='55000'; end if;
 -- Approval was bound to a real session when recorded. The worker rechecks
  -- the original operator's current capability and membership, not whether
  -- their browser is still open. No source calls occur in this transaction.
 perform mizizi_private.assert_recording_admin_actor_v1(d.requested_by,d.requested_session,'steward',false);
 if d.cohort is null then
  select jsonb_agg(x order by (x->>'rank')::integer) into bound
    from mizizi_private.admit_chart_recording_research_batch_v1(100,p_policy) x;
  if jsonb_array_length(bound) is distinct from 100 or
     (select count(distinct x->>'jobId') from jsonb_array_elements(bound) x)<>100 or
     exists(select 1 from jsonb_array_elements(bound) x where x->>'editionId' is distinct from d.edition_id
        or x->>'rankingSha256' is distinct from d.ranking_sha or x->>'jobId' is null) then
   raise exception 'charts2_research_unconfirmed_cohort' using errcode='55000'; end if;
  update mizizi_private.recording_admin_dispatches_v1 set cohort=bound,admitted_at=clock_timestamp()
   where id=d.id;
 else bound:=d.cohort; end if;
 return query select x from jsonb_array_elements(bound) x;
end $$;
revoke all on function mizizi_private.admit_recording_admin_dispatch_v1(uuid,text)
 from public,anon,authenticated,service_role;
grant execute on function mizizi_private.admit_recording_admin_dispatch_v1(uuid,text) to mizizi_executor;
commit;
