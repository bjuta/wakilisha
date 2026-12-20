-- Server discovery of already-authorized requests. Existing RPC signature and grants remain unchanged.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';
create or replace function public.admin_mizizi_recording_dispatch_v1(
 p_actor uuid,p_session uuid,p_action text,p_edition text,p_ranking text,p_policy text,p_ack text
) returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare d mizizi_private.recording_admin_dispatches_v1%rowtype; reserve boolean:=false; latest boolean;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'charts2_research_service_required' using errcode='42501'; end if;
 -- The server worker can only discover already-authorized requests.
 if p_action='server_list' then
  if p_actor is not null or p_session is not null or p_edition is not null or p_ranking is not null
   or p_policy is null or p_policy !~ '^[a-f0-9]{64}$' or p_ack is null or length(p_ack)>4000 then
   raise exception 'charts2_research_invalid_request' using errcode='22023'; end if;
  declare excluded jsonb;
  begin
   excluded:=p_ack::jsonb;
   if jsonb_typeof(excluded)<>'array' or jsonb_array_length(excluded)>100 then
    raise exception 'charts2_research_invalid_request' using errcode='22023'; end if;
   return jsonb_build_object('requestIds',coalesce((
    select jsonb_agg(q.id order by q.requested_at,q.id) from (
     select req.id,req.requested_at from mizizi_private.recording_admin_dispatches_v1 req
      where req.policy_sha=p_policy
       and req.edition_id=(select e.id from public.wk_chart_editions_v2 e where e.program_id='top100' and e.status='published'
        order by e.edition_date desc,e.id desc limit 1)
       and not (excluded ? req.id::text)
       and (req.admitted_at is null or exists (
        select 1 from jsonb_array_elements(req.cohort) x
         join platform_private.jobs j on j.id=(x->>'jobId')::uuid
         where j.command_type='mizizi.case_research_v1' and j.job_type='mizizi.case_research_v1'
          and split_part(j.input_payload->>'reason',':',4)=req.policy_sha
          and j.status in ('queued','retry_wait','running')))
      order by req.requested_at,req.id limit 100
    ) q
   ),'[]'::jsonb));
  end;
 end if;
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
commit;
