-- G2: CLI-minted immutable forward migration (disposable CI run #46282052592)
-- CLI output: WK_G2_CLI_MINTED_PATH=supabase/migrations/20261129160808_charts2_g2_durable_research_execution_v2.sql
-- Candidate only. This migration introduces no research spend, no job, no
-- publication, no standing historical steward grant and no automatic dispatch.
-- Exact G1-selected case + current signed-in steward + independent short-lived
-- job/worker grant are mandatory. Historical approvals remain immutable records.
begin;
set local lock_timeout='5s';
set local statement_timeout='180s';
do $preimage$
begin
 if to_regclass('mizizi_private.chart_research_worker_grants_v2') is not null
  or to_regprocedure('mizizi_private.read_leased_chart_research_context_v2(uuid,text)') is not null
  or to_regprocedure('public.mizizi_claim_exact_chart_research_job_v2(uuid,uuid,uuid,integer,text,integer)') is not null
  or to_regclass('mizizi_private.charts2_research_shortlist_manifests_v1') is null
 then raise exception 'STOP_G2_FORWARD_PREIMAGE' using errcode='55000';end if;
end $preimage$;

create table mizizi_private.chart_research_worker_grants_v2(
  id uuid primary key default pg_catalog.gen_random_uuid(),
  job_id uuid not null references platform_private.jobs(id) on update restrict on delete restrict,
  case_id uuid not null references mizizi_private.cases(id) on update restrict on delete restrict,
  workspace_id uuid not null,
  case_revision integer not null check(case_revision>=1),
  worker_id text not null check(worker_id ~ '^mizizi-chart:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'),
  shortlist_id uuid not null references mizizi_private.charts2_research_shortlist_manifests_v1(id)
    on update restrict on delete restrict,
  membership_sha256 text not null check(membership_sha256 ~ '^[a-f0-9]{64}$'),
  observation_sha256 text not null check(observation_sha256 ~ '^[a-f0-9]{64}$'),
  policy_revision integer not null check(policy_revision>=1),
  granted_by uuid not null,
  granted_at timestamptz not null default pg_catalog.clock_timestamp(),
  valid_until timestamptz not null,
  revoked_at timestamptz,
  revoked_by uuid,
  revocation_reason text,
  check((revoked_at is null and revoked_by is null and revocation_reason is null) or
    (revoked_at is not null and revoked_at>=granted_at and revoked_by is not null and
     revocation_reason is not null and length(revocation_reason) between 16 and 500 and
     btrim(revocation_reason)=revocation_reason))
);
-- Retain revoked grant history, permit a later steward to reissue for a
-- recovered job, and forbid simultaneous unrevoked worker authorities.
-- An expired grant must be explicitly revoked before reissue.
create unique index charts2_g2_one_unrevoked_worker_per_job_v2
  on mizizi_private.chart_research_worker_grants_v2(job_id)
  where revoked_at is null;
alter table mizizi_private.chart_research_worker_grants_v2 enable row level security;
alter table mizizi_private.chart_research_worker_grants_v2 force row level security;
revoke all on mizizi_private.chart_research_worker_grants_v2
 from public,anon,authenticated,service_role,mizizi_executor;

create function mizizi_private.guard_chart_worker_grant_v2()
returns trigger language plpgsql security invoker set search_path=pg_catalog as $guard$
begin
 if tg_op='DELETE' or (tg_op='UPDATE' and
  (old.revoked_at is not null or new.revoked_at is null
   or (to_jsonb(new)-'revoked_at'-'revoked_by'-'revocation_reason') is distinct from
       (to_jsonb(old)-'revoked_at'-'revoked_by'-'revocation_reason')))
 then raise exception 'Immutable chart worker grant; revocation only' using errcode='42501';end if;
 if tg_op='UPDATE' and new.revoked_at<clock_timestamp()-interval '5 seconds'
 then raise exception 'Invalid chart worker revocation time' using errcode='22023';end if;
 return new;
end $guard$;
create trigger charts2_g2_worker_grant_guard
before update or delete on mizizi_private.chart_research_worker_grants_v2
for each row execute function mizizi_private.guard_chart_worker_grant_v2();
revoke all on function mizizi_private.guard_chart_worker_grant_v2()
 from public,anon,authenticated,service_role,mizizi_executor;

-- Selected identity is determined entirely by the persisted G1 ordered manifest.
-- This is 98 exact primary hypotheses, never the unselected 399 other cases.
create function mizizi_private.selected_g1_research_case_v2(
 p_case_id uuid,p_workspace_id uuid
) returns uuid language plpgsql security definer set search_path=pg_catalog as $selected$
declare s mizizi_private.chart_candidate_subjects_v1; coordinates jsonb;
 manifest_id uuid; input_sha text;
begin
 perform mizizi_private.assert_chart_candidate_current_v1(p_case_id,p_workspace_id,null);
 select * into strict s from mizizi_private.chart_candidate_subjects_v1
  where case_id=p_case_id and workspace_id=p_workspace_id;
 select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
  'source_key',p.source_key,'receipt_id',p.receipt_id,
  'rank',p.rank,'original_sha256',p.original_sha256)
  order by p.source_key,p.receipt_id,p.rank)
 into coordinates
 from mizizi_private.chart_candidate_positions_v1 p
 where p.case_id=p_case_id and p.workspace_id=p_workspace_id;
 -- The confirmed shortlist is bound to the original admission snapshot.
 -- Unrelated position reviews must not invalidate a still-current exact case.
 input_sha:=s.admission_input_sha256;
 select m.id into manifest_id
 from mizizi_private.charts2_research_shortlist_manifests_v1 m,
 lateral pg_catalog.jsonb_array_elements(m.manifest_json_text::jsonb->'primaries') slot
 where m.chart_program_id='top100' and m.input_sha256=input_sha
  and m.research_authorized=false and m.approved_spend_usd=0
  and m.approved_provider_calls=0
  and slot->>'identity_type'='hypothesis'
  and slot->>'research_required'='true'
  and slot->'positions'=coordinates
 order by m.confirmed_at desc limit 1;
 if manifest_id is null then
  raise exception 'Not a current, G1-selected primary hypothesis' using errcode='42501';
 end if;
 return manifest_id;
end $selected$;
revoke all on function mizizi_private.selected_g1_research_case_v2(uuid,uuid)
 from public,anon,authenticated,service_role,mizizi_executor;

-- The existing operational policy carries source/provider/finance reviews;
-- this grant only delegates a bounded worker lease and never mints any spend.
create function public.admin_mizizi_grant_chart_research_execution_v2(
 p_job_id uuid,p_case_id uuid,p_expected_revision integer,
 p_worker_id text,p_valid_until timestamptz,p_acknowledgement text
) returns jsonb language plpgsql security definer set search_path=pg_catalog as $issue$
declare actor uuid;c mizizi_private.cases%rowtype;
 j platform_private.jobs%rowtype;s mizizi_private.chart_candidate_subjects_v1%rowtype;
 o mizizi_private.desk_operational_policy_versions_v1;
 m_id uuid;row_id uuid;
 scope jsonb;
begin
 actor:=mizizi_private.assert_headquarters_operator_v1('steward');
 if not coalesce(public.current_user_has_capability('manage_charts'),false)
  or not coalesce(public.current_user_has_capability('manage_registry'),false)
 then raise exception 'Current Charts/Registry steward required' using errcode='42501';end if;
 if p_job_id is null or p_case_id is null or p_expected_revision is null
  or p_expected_revision<1 or p_worker_id is null
  or p_worker_id !~ '^mizizi-chart:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  or p_valid_until is null or not pg_catalog.isfinite(p_valid_until)
  or p_valid_until<=clock_timestamp()+interval '30 seconds'
  or p_valid_until>clock_timestamp()+interval '10 minutes'
  or p_acknowledgement is distinct from
   'I authorize one short-lived G1-selected worker lease. Provider and finance authority remain separately enforced.'
 then raise exception 'Invalid exact G2 worker grant' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(214781521,66155);
 select * into c from mizizi_private.cases where id=p_case_id for update;
 if not found or c.revision<>p_expected_revision
  or c.case_state<>'in_progress' or c.current_stage<>'research'
  or c.claim_family_key<>'charts2_recording_investigation_v1'
 then raise exception 'Research case not current' using errcode='42501';end if;
 m_id:=mizizi_private.selected_g1_research_case_v2(c.id,c.workspace_id);
 select * into strict s from mizizi_private.chart_candidate_subjects_v1
  where case_id=c.id and workspace_id=c.workspace_id;
 select * into j from platform_private.jobs where id=p_job_id
  and resource_id=c.id and command_type='mizizi.case_research_v1'
  and job_type='mizizi.case_research_v1' and status in ('queued','retry_wait')
  and locked_by is null and attempt_count<max_attempts for update;
 if not found or j.input_payload->>'workspace_id' is distinct from c.workspace_id::text
  or j.input_payload->>'expected_case_revision' is distinct from c.revision::text
  or j.input_payload->>'operation' is distinct from 'read_only_research'
 then raise exception 'No scoped queued research job' using errcode='42501';end if;
 scope:=pg_catalog.jsonb_build_object(
  'caseId',c.id,'workspaceId',c.workspace_id,'expectedRevision',c.revision,
  'membershipSha256',s.membership_sha256,'observationSha256',s.observation_sha256);
 o:=mizizi_private.current_desk_operational_policy_v1(scope);
 if not coalesce(mizizi_private.desk_operational_policy_live_v1(o,scope),false)
  or o.valid_until<p_valid_until then
  raise exception 'Independent current operational policy required' using errcode='42501';
 end if;
 insert into mizizi_private.chart_research_worker_grants_v2(
  job_id,case_id,workspace_id,case_revision,worker_id,shortlist_id,
  membership_sha256,observation_sha256,policy_revision,granted_by,valid_until)
 values(j.id,c.id,c.workspace_id,c.revision,p_worker_id,m_id,
  s.membership_sha256,s.observation_sha256,o.revision,actor,p_valid_until)
 returning id into row_id;
 return pg_catalog.jsonb_build_object('contract','mizizi.chart_worker_grant.v2',
   'grantId',row_id,'jobId',j.id,'caseId',c.id,'workerId',p_worker_id,
   'shortlistId',m_id,'validUntil',p_valid_until,
   'providerCallsApproved',false,'publicationApproved',false);
end $issue$;
revoke all on function public.admin_mizizi_grant_chart_research_execution_v2(uuid,uuid,integer,text,timestamptz,text)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function public.admin_mizizi_grant_chart_research_execution_v2(uuid,uuid,integer,text,timestamptz,text)
 to authenticated;

create function public.admin_mizizi_revoke_chart_research_execution_v2(
 p_grant_id uuid,p_reason text
) returns boolean language plpgsql security definer set search_path=pg_catalog as $revoke$
declare actor uuid;g mizizi_private.chart_research_worker_grants_v2%rowtype;
begin
 actor:=mizizi_private.assert_headquarters_operator_v1('steward');
 if not coalesce(public.current_user_has_capability('manage_charts'),false)
  or p_grant_id is null or p_reason is null or length(p_reason) not between 16 and 500
  or btrim(p_reason)<>p_reason
 then raise exception 'Invalid reviewed G2 revocation' using errcode='42501';end if;
 select * into g from mizizi_private.chart_research_worker_grants_v2 where id=p_grant_id for update;
 if not found then raise exception 'Worker grant not found' using errcode='42501';end if;
 update mizizi_private.chart_research_worker_grants_v2
 set revoked_at=pg_catalog.clock_timestamp(),revoked_by=actor,revocation_reason=p_reason
 where id=p_grant_id and revoked_at is null;
 return true;
end $revoke$;
revoke all on function public.admin_mizizi_revoke_chart_research_execution_v2(uuid,text)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function public.admin_mizizi_revoke_chart_research_execution_v2(uuid,text) to authenticated;

create function mizizi_private.assert_chart_research_worker_grant_current_v2(
 p_job_id uuid,p_worker_id text,p_case_id uuid,p_workspace_id uuid,
 p_revision integer,p_membership_sha256 text,p_observation_sha256 text
) returns void language plpgsql security definer set search_path=pg_catalog as $current$
declare g mizizi_private.chart_research_worker_grants_v2%rowtype;
 o mizizi_private.desk_operational_policy_versions_v1;
 scope jsonb;
begin
 select * into g from mizizi_private.chart_research_worker_grants_v2
 where job_id=p_job_id and worker_id=p_worker_id and case_id=p_case_id
  and workspace_id=p_workspace_id and case_revision=p_revision
  and membership_sha256=p_membership_sha256
  and observation_sha256=p_observation_sha256 and revoked_at is null
  and valid_until>clock_timestamp();
 if not found then raise exception 'G2 current bounded worker grant required' using errcode='42501';end if;
 if g.shortlist_id is distinct from mizizi_private.selected_g1_research_case_v2(p_case_id,p_workspace_id)
 then raise exception 'G1 shortlist membership changed' using errcode='42501';end if;
 scope:=pg_catalog.jsonb_build_object('caseId',p_case_id,'workspaceId',p_workspace_id,
  'expectedRevision',p_revision,'membershipSha256',p_membership_sha256,
  'observationSha256',p_observation_sha256);
 o:=mizizi_private.current_desk_operational_policy_v1(scope);
 if not coalesce(mizizi_private.desk_operational_policy_live_v1(o,scope),false)
  or o.revision<>g.policy_revision or g.valid_until>o.valid_until
 then raise exception 'G2 operational policy revoked or changed' using errcode='42501';end if;
end $current$;
revoke all on function mizizi_private.assert_chart_research_worker_grant_current_v2(uuid,text,uuid,uuid,integer,text,text)
 from public,anon,authenticated,service_role,mizizi_executor;

-- Retain exact recorded admission history, while allowing a properly signed
-- transition and event to survive the issuer's subsequent normal sign-out.
CREATE OR REPLACE FUNCTION mizizi_private.desk_reopening_event_current_v2(e mizizi_private.desk_reopening_events_v1)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare c mizizi_private.cases%rowtype;s mizizi_private.chart_candidate_subjects_v1;
 o mizizi_private.desk_operational_policy_versions_v1;j platform_private.jobs%rowtype;
 p mizizi_private.research_passes%rowtype;scope jsonb;
begin
 if e.event_id is null or e.valid_until<=clock_timestamp() then return false;end if;
 select * into c from mizizi_private.cases where id=e.case_id and workspace_id=e.workspace_id;
 if not found or c.revision<>e.expected_revision or c.case_state<>'in_progress' or c.current_stage<>'research'
 or c.claim_family_key<>'charts2_recording_investigation_v1'
 or c.transition_reason<>'Investigate receipt-bound chart recording identity.' then return false;end if;
 -- v2 only evaluates already-stored independently admitted event history.
 -- The v1 issuance RPC retains its live, authenticated steward check.
 if not exists(select 1 from mizizi_private.desk_reopening_events_v1 prior
  where prior.event_id=e.event_id and prior.case_id=e.case_id
    and prior.workspace_id=e.workspace_id and prior.event_sha256=e.event_sha256
    and prior.actor_id=e.actor_id and prior.recorded_at=e.recorded_at)
 then return false;end if;
 perform mizizi_private.assert_chart_candidate_current_v1(e.case_id,e.workspace_id,null);
 select * into s from mizizi_private.chart_candidate_subjects_v1 where case_id=e.case_id and workspace_id=e.workspace_id;
 if not found or s.membership_sha256<>e.membership_sha256 or s.observation_sha256<>e.observation_sha256 then return false;end if;
 scope:=jsonb_build_object('caseId',e.case_id,'workspaceId',e.workspace_id,'expectedRevision',e.expected_revision,
  'membershipSha256',e.membership_sha256,'observationSha256',e.observation_sha256);
 o:=mizizi_private.current_desk_operational_policy_v1(scope);
 if not coalesce(mizizi_private.desk_operational_policy_live_v1(o,scope),false) or not o.adaptive_followups_allowed
 or o.revision<>e.operational_revision or e.valid_until>o.valid_until
 or not(encode(sha256(convert_to(e.question,'UTF8')),'hex')=any(o.question_sha256s)) then return false;end if;
 select * into j from platform_private.jobs where id=e.previous_job_id and resource_id=e.case_id
  and command_type='mizizi.case_research_v1' and job_type='mizizi.case_research_v1';
 if not found or j.status not in ('succeeded','dead_letter') or j.finished_at is null or e.observed_at<=j.finished_at
 or j.input_payload->>'workspace_id' is distinct from e.workspace_id::text
 or j.input_payload->>'expected_case_revision' is distinct from e.expected_revision::text
 or not exists(select 1 from platform_private.command_receipts cr where cr.id=j.command_receipt_id
  and cr.resource_id=e.case_id and cr.command_type=j.command_type and cr.status in ('succeeded','failed')) then return false;end if;
 select * into p from mizizi_private.research_passes where case_id=e.case_id and workspace_id=e.workspace_id and ordinal=e.predecessor_ordinal;
 if e.event_kind='terminal_requalification' and e.predecessor_ordinal=0 then
  if e.predecessor_fingerprint<>repeat('0',64) or j.status<>'dead_letter'
   or exists(select 1 from mizizi_private.research_passes q where q.case_id=e.case_id and q.ordinal>1)
  then return false;end if;
  -- Once the new first pass exists, it must belong to this event's exact
  -- dispatch; old terminal history cannot be silently rewritten.
  if exists(select 1 from mizizi_private.research_passes q where q.case_id=e.case_id and q.ordinal=1
   and (not exists(select 1 from mizizi_private.desk_reopening_dispatches_v1 d
    where d.event_id=e.event_id and d.job_id=q.job_id)
    or q.predecessor_fingerprint is not null
    or q.body_text::jsonb->'reopenEvent' is distinct from jsonb_build_object(
      'sourceEventRef',e.event_id,'eventSha256',e.event_sha256,
      'predecessorFingerprint',e.predecessor_fingerprint,'reopeningMode','terminal_retry')))
  then return false;end if;
 else
  if not found or p.fingerprint<>e.predecessor_fingerprint or p.job_id<>e.previous_job_id
   or encode(sha256(convert_to(p.body_text,'UTF8')),'hex')<>p.fingerprint
   or (e.event_kind='terminal_requalification' and (p.body_text::jsonb->'decision'->>'action' is distinct from 'continue'))
   or (e.event_kind<>'terminal_requalification' and p.body_text::jsonb->'decision'->>'action' is distinct from 'pause')
  then return false;end if;
 end if;
 -- Batch and interactive-browser cross-job replay require distinct custody
 -- qualification. Deny these histories rather than treating a fresh job as
 -- consent to replay a previous transient session or batch result.
 if exists(select 1 from mizizi_private.research_passes h where h.case_id=e.case_id and h.ordinal<=e.predecessor_ordinal
  and (h.body_text::jsonb ? 'deskBatchReceipt'
   or exists(select 1 from jsonb_array_elements(coalesce(h.body_text::jsonb->'deskToolReceipts','[]'::jsonb)) d
    join mizizi_private.desk_tool_receipts_v1 r on r.id::text=d->>'receiptId'
    where r.operation in ('browse_page','render_page','inspect_visual')))) then return false;end if;
 return true;
end $function$;


CREATE OR REPLACE FUNCTION mizizi_private.desk_reopening_job_current_v2(j platform_private.jobs, c mizizi_private.cases, cr platform_private.command_receipts)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare e mizizi_private.desk_reopening_events_v1;d mizizi_private.desk_reopening_dispatches_v1;p mizizi_private.research_passes%rowtype;
begin
 select * into d from mizizi_private.desk_reopening_dispatches_v1 where job_id=j.id and command_receipt_id=cr.id and case_id=c.id;
 if not found then return false;end if;
 select * into e from mizizi_private.desk_reopening_events_v1 where event_id=d.event_id;
 if e.event_id is null or e.case_id<>c.id or e.workspace_id<>c.workspace_id or e.expected_revision<>c.revision
 or d.predecessor_fingerprint<>e.predecessor_fingerprint
 or j.input_payload->>'reopen_event_id' is distinct from e.event_id::text
 or cr.idempotency_key is distinct from 'mizizi.case_research_v1.reopen.'||e.event_id::text
 or cr.request_fingerprint is distinct from encode(sha256(convert_to(j.input_payload::text,'UTF8')),'hex')
 or not mizizi_private.desk_reopening_event_current_v2(e) then return false;end if;
 select * into p from mizizi_private.research_passes where case_id=c.id and ordinal=e.predecessor_ordinal+1;
 if found then return coalesce(p.job_id=j.id
  and ((e.predecessor_ordinal=0 and p.predecessor_fingerprint is null)
   or (e.predecessor_ordinal>0 and p.predecessor_fingerprint=e.predecessor_fingerprint))
  and p.body_text::jsonb->>'question'=e.question and p.body_text::jsonb->'reopenEvent'=(
   jsonb_build_object('sourceEventRef',e.event_id,'eventSha256',e.event_sha256,
    'predecessorFingerprint',e.predecessor_fingerprint)||
    case when e.event_kind='terminal_requalification'
      then jsonb_build_object('reopeningMode','terminal_retry') else '{}'::jsonb end),false);end if;
 if e.predecessor_ordinal=0 then return not exists(
  select 1 from mizizi_private.research_passes h where h.case_id=c.id);end if;
 return (select h.fingerprint from mizizi_private.research_passes h where h.case_id=c.id order by h.ordinal desc limit 1)=e.predecessor_fingerprint;
end $function$;


CREATE OR REPLACE FUNCTION mizizi_private.read_leased_chart_research_context_v2(p_job_id uuid, p_worker_id text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare
 j platform_private.jobs%rowtype;
 c mizizi_private.cases%rowtype;
 s mizizi_private.chart_candidate_subjects_v1%rowtype;
 material jsonb;
 positions jsonb;
begin
 if coalesce(auth.role(),'')<>'service_role' then
  raise exception 'Service-role chart research authority required' using errcode='42501';end if;
 if p_job_id is null or p_worker_id is null
   or p_worker_id !~ '^mizizi-chart:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
 then raise exception 'Invalid scoped chart worker' using errcode='22023';end if;
 select jobs.* into j from platform_private.jobs jobs where jobs.id=p_job_id
  and jobs.command_type='mizizi.case_research_v1' and jobs.job_type='mizizi.case_research_v1'
  and jobs.status='running' and jobs.locked_by=p_worker_id
  and jobs.lease_expires_at>clock_timestamp() for update;
 if not found then raise exception 'Chart research lease is not current' using errcode='55000';end if;
 select k.* into c from mizizi_private.cases k
 join mizizi_private.case_resource_bindings b on b.case_id=k.id and b.workspace_id=k.workspace_id
 where b.resource_id=j.resource_id and b.case_id=j.resource_id and b.resource_kind='mizizi_case'
  and k.case_state='in_progress' and k.current_stage='research'
  and k.claim_family_key='charts2_recording_investigation_v1'
  and k.revision::text=j.input_payload->>'expected_case_revision'
  and k.id::text=j.input_payload->>'case_id' and k.workspace_id::text=j.input_payload->>'workspace_id'
  and j.input_payload->>'operation'='read_only_research'
  and j.input_payload->>'reason'='Investigate receipt-bound chart recording identity.'
  and k.transition_reason='Investigate receipt-bound chart recording identity.'
  and k.transition_actor_key ~ '^user:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  and exists (select 1 from platform_private.command_receipts cr where cr.id=j.command_receipt_id
    and cr.resource_id=k.id and cr.command_type=j.command_type and cr.status='accepted'
    and cr.principal_key='system:mizizi' and cr.request_payload=j.input_payload
    and ((not(j.input_payload ? 'reopen_event_id') and cr.idempotency_key='mizizi.case_research_v1.'||k.id::text||'.'||k.revision::text)
      or (j.input_payload ? 'reopen_event_id' and mizizi_private.desk_reopening_job_current_v2(j,k,cr))))
 for update of k;
 if not found then raise exception 'Chart research job scope changed' using errcode='55000';end if;
 -- Immutable recorded transition, not a permanent steward privilege.
 if not exists(select 1 from mizizi_private.case_events ev
   where ev.case_id=c.id and ev.workspace_id=c.workspace_id
     and ev.case_revision=c.revision and ev.event_type='case_state_changed'
     and ev.actor_key=c.transition_actor_key
     and ev.reason=c.transition_reason
     and ev.resulting_case_state='in_progress'
     and ev.resulting_stage='research')
 then raise exception 'Original reviewed case transition not recorded' using errcode='42501';end if;
 perform mizizi_private.assert_chart_candidate_current_v1(c.id,c.workspace_id,null);
 select b.* into strict s from mizizi_private.chart_candidate_subjects_v1 b where b.case_id=c.id and b.workspace_id=c.workspace_id;
 perform mizizi_private.assert_chart_research_worker_grant_current_v2(
   j.id,p_worker_id,c.id,c.workspace_id,c.revision,s.membership_sha256,s.observation_sha256);
 material:=platform_private.charts2_compute_private_freeze_v1(true);
 select jsonb_agg((v-'disposition')||jsonb_build_object(
  'original_bucket',r.original_bucket,'original_object_key',r.original_object_key,
  'original_byte_length',r.original_byte_length,'original_content_type',r.original_content_type)
  order by p.source_key,p.receipt_id,p.rank) into positions
 from mizizi_private.chart_candidate_positions_v1 p
 join platform_private.charts2_capture_receipts_v1 r on r.id=p.receipt_id
  and r.source_key=p.source_key and r.original_sha256=p.original_sha256
 join jsonb_array_elements(material->'investigation_positions') v
  on v->>'receipt_id'=p.receipt_id::text and (v->>'rank')::integer=p.rank
  and v->>'source_key'=p.source_key and v->>'original_sha256'=p.original_sha256
  and v->>'disposition'='research'
 where p.case_id=c.id and p.workspace_id=c.workspace_id
  and r.original_verified_at is not null and r.original_bucket='charts2-evidence-private-v1'
  and r.original_byte_length between 1 and 4000000
  and ((p.source_key in ('apple_ke','mdundo_ke','audiomack_ke') and r.original_content_type='text/html')
    or (p.source_key='shazam_ke' and r.original_content_type='text/csv')
    or (p.source_key='youtube_ke' and r.original_content_type in ('application/json','text/csv')))
  and r.original_object_key=p.source_key||'/'||left(p.original_sha256,2)||'/'||p.original_sha256||
   case r.original_content_type when 'text/html' then '.html' when 'text/csv' then '.csv'
    when 'application/json' then '.json' end;
 if positions is null or jsonb_array_length(positions)<>s.member_count
  or encode(extensions.digest((select jsonb_agg(v - 'original_bucket' - 'original_object_key' -
    'original_byte_length' - 'original_content_type' || jsonb_build_object('disposition','research')
    order by v->>'source_key',v->>'receipt_id',(v->>'rank')::integer) from jsonb_array_elements(positions) v)::text,'sha256'),'hex')
    is distinct from s.observation_sha256
  or j.lease_expires_at<=clock_timestamp()
 then raise exception 'Chart research original context is stale or incomplete' using errcode='PT409';end if;
 return jsonb_build_object('contract','mizizi.charts.research_context.v1',
  'jobId',j.id,'receiptId',j.command_receipt_id,'caseId',c.id,'workspaceId',c.workspace_id,
  'expectedRevision',c.revision,'leaseExpiresAt',j.lease_expires_at,
  'membershipSha256',s.membership_sha256,'observationSha256',s.observation_sha256,
  'positions',positions,'publicSourceSearchApproved',false,'externalModelProcessingAllowed',false);
end $function$;


CREATE OR REPLACE FUNCTION public.mizizi_claim_exact_chart_research_job_v2(p_job_id uuid, p_case_id uuid, p_workspace_id uuid, p_expected_revision integer, p_worker_id text, p_lease_seconds integer DEFAULT 300)
 RETURNS TABLE(job_id uuid, command_receipt_id uuid, resource_id uuid, command_type text, job_type text, attempt_count integer, max_attempts integer, input_payload jsonb, lease_expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare claimed platform_private.jobs%rowtype;claim_started_at timestamptz;
begin
 if coalesce(auth.role(),'')<>'service_role' then
  raise exception 'Service-role chart research authority required' using errcode='42501';end if;
 if p_job_id is null or p_case_id is null or p_workspace_id is null
  or p_expected_revision is null or p_expected_revision<1 or p_worker_id is null
  or p_worker_id !~ '^mizizi-chart:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  or p_lease_seconds is null or p_lease_seconds not between 30 and 3600
 then raise exception 'Invalid exact chart claim' using errcode='22023';end if;
 claim_started_at:=clock_timestamp();
 with candidate as (
  select j.id from platform_private.jobs j
  join mizizi_private.chart_candidate_subjects_v1 s on s.case_id=j.resource_id
  join mizizi_private.cases c on c.id=s.case_id and c.workspace_id=s.workspace_id
  where j.id=p_job_id and j.resource_id=p_case_id and s.workspace_id=p_workspace_id
   and c.revision=p_expected_revision and c.case_state='in_progress' and c.current_stage='research'
   and j.command_type='mizizi.case_research_v1' and j.job_type='mizizi.case_research_v1'
   and j.status in ('queued','retry_wait') and j.available_at<=now()
   and j.attempt_count<j.max_attempts and j.locked_by is null
   and j.input_payload->>'case_id'=p_case_id::text
   and j.input_payload->>'workspace_id'=p_workspace_id::text
   and j.input_payload->>'expected_case_revision'=p_expected_revision::text
   and j.input_payload->>'operation'='read_only_research'
   and j.input_payload->>'reason'='Investigate receipt-bound chart recording identity.'
  for update of j skip locked
 )
 update platform_private.jobs j set status='running',attempt_count=j.attempt_count+1,
  locked_by=p_worker_id,locked_at=claim_started_at,lease_expires_at=claim_started_at+make_interval(secs=>p_lease_seconds),
  started_at=coalesce(j.started_at,claim_started_at)
 from candidate where j.id=candidate.id returning j.* into claimed;
 if not found then return;end if;
 -- A context denial rolls back the lease and its attempt increment atomically.
 perform mizizi_private.read_leased_chart_research_context_v2(claimed.id,p_worker_id);
 return query select claimed.id,claimed.command_receipt_id,claimed.resource_id,
  claimed.command_type,claimed.job_type,claimed.attempt_count,claimed.max_attempts,
  claimed.input_payload,claimed.lease_expires_at;
end $function$;


-- The unmodified v1 event-issuance function retains the live steward check.
-- All v1 journal, source, resource and Notes call sites now follow the stricter
-- v2 leased context; no old v1 route bypasses the new grant.
create or replace function mizizi_private.read_leased_chart_research_context_v1(
 p_job_id uuid,p_worker_id text
) returns jsonb language sql security definer set search_path=pg_catalog as $bridge$
 select mizizi_private.read_leased_chart_research_context_v2(p_job_id,p_worker_id)
$bridge$;

create function public.mizizi_read_leased_chart_research_context_v2(
 p_job_id uuid,p_worker_id text
) returns jsonb language sql security definer set search_path=pg_catalog as $reader$
 select mizizi_private.read_leased_chart_research_context_v2(p_job_id,p_worker_id)
$reader$;

revoke all on function mizizi_private.desk_reopening_event_current_v2(mizizi_private.desk_reopening_events_v1),
 mizizi_private.desk_reopening_job_current_v2(platform_private.jobs,mizizi_private.cases,platform_private.command_receipts),
 mizizi_private.read_leased_chart_research_context_v2(uuid,text),
 public.mizizi_claim_exact_chart_research_job_v2(uuid,uuid,uuid,integer,text,integer),
 public.mizizi_read_leased_chart_research_context_v2(uuid,text)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function public.mizizi_claim_exact_chart_research_job_v2(uuid,uuid,uuid,integer,text,integer)
 to service_role;
grant execute on function public.mizizi_read_leased_chart_research_context_v2(uuid,text)
 to service_role;
commit;
