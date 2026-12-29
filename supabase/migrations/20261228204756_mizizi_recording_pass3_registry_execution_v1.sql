-- Pass 3: separately authorized, receipt-backed canonical Registry execution.
-- Each operation is bound to current research, a short-lived exact-target
-- execution grant and an independent canonical readback. Research grants do
-- not themselves authorize Registry writes.
begin;
set local lock_timeout='5s';
set local statement_timeout='180s';

select pg_catalog.pg_advisory_xact_lock(
  pg_catalog.hashtextextended('mizizi-recording-registry-execution-v1',0)
);

-- YouTube is a transient lead source only. Permit its one-field ISRC attempt
-- in the existing worker journal, while the observation writer continues to
-- reject YouTube so API Data cannot become retained evidence.
create or replace function mizizi_private.record_recording_research_source_attempt_v2(
 p_job uuid,p_worker text,p_provider text,p_questions text[],p_expected_evidence text[],p_plan_fingerprint text,
 p_status text,p_actual integer,p_candidates integer)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb; payload jsonb; attempts jsonb; old jsonb; next_attempt jsonb; allowed_questions text[]:=array[
 'identity','isrc','registry','release','duration','artwork','credits','preview','destination'];
 allowed_fields text[]:=array['providerObjectId','title','artist','isrc','releaseTitle','releaseDate','releaseType',
 'releaseUpc','trackNumber','discNumber','label','distributor','durationMs','artworkAvailable','artworkRef',
 'composer','lyricist','producer','performer','previewAvailable','previewRef','destinationAvailable'];
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 s:=mizizi_private.recording_research_job_subject_v1(p_job,p_worker);
 if p_provider is null or p_provider not in ('apple_music','spotify','musicbrainz','web','youtube')
  or (p_provider='youtube' and (p_questions is distinct from array['isrc']::text[]
    or p_expected_evidence is distinct from array['isrc']::text[]))
  or p_questions is null or cardinality(p_questions) not between 1 and 9
  or p_expected_evidence is null or cardinality(p_expected_evidence) not between 1 and 32
  or cardinality(p_questions)<>(select count(distinct x) from unnest(p_questions) x)
  or cardinality(p_expected_evidence)<>(select count(distinct x) from unnest(p_expected_evidence) x)
  or exists(select 1 from unnest(p_questions) q where q is null or q<>all(allowed_questions)
    or (jsonb_typeof(s->'grantDimensions')='array' and not (s->'grantDimensions' ? q)))
  or exists(select 1 from unnest(p_expected_evidence) f where f is null or f<>all(allowed_fields))
  or p_plan_fingerprint is null or p_plan_fingerprint !~ '^[a-f0-9]{64}$'
  or p_status is null or p_status not in ('planned','observed','no_evidence','unavailable','failed')
  or p_actual is null or p_actual not between 0 and 20 or p_candidates is null or p_candidates not between 0 and 20
  or (p_status='planned' and (p_actual<>0 or p_candidates<>0))
 then raise exception 'Invalid adaptive Recording research attempt' using errcode='22023'; end if;

 select coalesce(result_payload,'{}'::jsonb) into strict payload from platform_private.jobs where id=p_job for update;
 attempts:=coalesce(payload->'sourceAttempts','{}'::jsonb);
 old:=attempts->p_provider;
 if old ? 'planFingerprint' and old->>'planFingerprint'<>p_plan_fingerprint
    and old->>'status'='planned' then
   raise exception 'Adaptive research attempt context changed before completion' using errcode='55000';
 end if;
 next_attempt:=jsonb_build_object(
  'status',p_status,
  'actualRequests',coalesce((old->>'actualRequests')::integer,0)+p_actual,
  'candidates',p_candidates,
  'questions',to_jsonb(p_questions),
  'expectedEvidence',to_jsonb(p_expected_evidence),
  'planFingerprint',p_plan_fingerprint);
 update platform_private.jobs set result_payload=payload||jsonb_build_object('sourceAttempts',attempts||jsonb_build_object(p_provider,next_attempt))
  where id=p_job;
end $$;
revoke all on function mizizi_private.record_recording_research_source_attempt_v2(uuid,text,text,text[],text[],text,text,integer,integer)
 from public,anon,authenticated,service_role;
do $grant_pass3_youtube_source_attempt$
declare grantee text;
begin
 for grantee in select rolname from pg_roles where rolname in ('mizizi_executor','mizizi_worker_a','mizizi_worker_b') order by rolname
 loop
  execute format('grant execute on function %s to %I','mizizi_private.record_recording_research_source_attempt_v2(uuid,text,text,text[],text[],text,text,integer,integer)',grantee);
 end loop;
end
$grant_pass3_youtube_source_attempt$;

do $preflight$
begin
 if to_regclass('mizizi_private.recording_research_grants_v1') is null
  or to_regclass('mizizi_private.recording_research_grant_jobs_v1') is null
  or to_regclass('platform_private.registry_execution_grants') is null
  or to_regclass('platform_private.registry_execution_grant_targets') is null
  or to_regclass('platform_private.registry_mutation_operations') is null
  or to_regclass('platform_private.registry_operation_write_events') is null
  or to_regclass('public.registry_track_provider_links') is null
  or to_regclass('public.registry_canonical_write_events') is null
  or to_regprocedure('platform_private.begin_registry_mutation_operation(text,uuid)') is null
  or to_regprocedure('platform_private.registry_subject_state_fingerprint(text,uuid)') is null
  or to_regprocedure('platform_private.registry_plan_fingerprint(jsonb)') is null
  or to_regprocedure('mizizi_private.recording_enrichment_assessment_v1(uuid,text)') is null
 then raise exception 'STOP: Pass 2 Registry and Recording authority foundation is missing'; end if;
 if to_regprocedure('mizizi_private.plan_recording_registry_provider_links_v1(uuid,text)') is not null
  or to_regprocedure('mizizi_private.execute_recording_registry_provider_link_v1(uuid)') is not null
  or to_regprocedure('mizizi_private.verify_recording_registry_provider_link_v1(uuid)') is not null
 then raise exception 'STOP: Pass 3 Recording Registry execution already exists'; end if;
end
$preflight$;

insert into public.capability_definitions(capability_key,label,description,domain)
values(
 'admit_recording_registry_execution',
 'Execute verified Recording Registry operations',
 'Execute separately authorized and independently verified Recording Registry operations for a scoped research grant.',
 'registry'
)
on conflict(capability_key) do update set
 label=excluded.label,description=excluded.description,domain=excluded.domain;

insert into platform_private.registry_operation_types(
 operation_key,operation_version,capability_key,risk_class,allowed_subject_types,
 requires_existing_target,max_targets,max_rows_ceiling,max_grant_ttl_seconds,
 requires_human_approval,requires_verifier,enabled,description
)
values(
 'registry.track.provider_link.recording_research_admit',1,
 'admit_recording_registry_execution','high',array['track']::text[],
 true,1,1,300,false,true,false,
 'Add one exact provider identity backed by current scoped Recording research to an already linked active Track.'
);

-- Keep this adapter non-dispatchable until its positive, denial, independent
-- readback, idempotent replay and guarded correction cases pass in Docker.

create table mizizi_private.recording_registry_execution_decisions_v1(
 id uuid primary key default gen_random_uuid(),
 research_grant_id uuid not null references mizizi_private.recording_research_grants_v1(id),
 job_id uuid not null references platform_private.jobs(id),
 recording_id uuid not null,
 determination_event_id uuid not null,
 determination_revision integer not null check(determination_revision>0),
 action_key text not null,
 provider_key text,
 provider_track_id text,
 target_track_id uuid,
 evidence_id uuid references platform_private.registry_evidence_assertions(id),
 evidence_fingerprint text,
 effect_key text not null,
 status text not null check(status in('reused','held','authorized','succeeded','verified','failed','correction_required','corrected','conflict')),
 reason_code text not null,
 reason text not null,
 before_value jsonb,
 proposed_value jsonb,
 operation_id uuid references platform_private.registry_mutation_operations(id),
 execution_grant_id uuid references platform_private.registry_execution_grants(id),
 execution_attempt integer not null default 1 check(execution_attempt>0),
 canonical_write_event_id uuid references public.registry_canonical_write_events(id),
 correction_write_event_id uuid references public.registry_canonical_write_events(id),
 created_at timestamptz not null default clock_timestamp(),
 updated_at timestamptz not null default clock_timestamp(),
 unique(research_grant_id,job_id,action_key,effect_key)
);
alter table mizizi_private.recording_registry_execution_decisions_v1 enable row level security;
revoke all on mizizi_private.recording_registry_execution_decisions_v1
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;
create index recording_registry_execution_grant_idx
 on mizizi_private.recording_registry_execution_decisions_v1(research_grant_id,created_at desc);

create function public.admin_issue_mizizi_recording_registry_execution_capability_v1(
 p_research_grant uuid,p_operation_keys text[],p_expires_at timestamptz,p_reason text
)
returns uuid language plpgsql security definer
set search_path=pg_catalog,public,platform_private,auth
as $$
declare u uuid:=auth.uid(); gid uuid; supported text[];
begin
 perform mizizi_private.assert_headquarters_operator_v1('steward');
 if u is null or not coalesce(public.current_user_has_capability('manage_registry'),false)
 then raise exception using errcode='42501',message='manage_registry is required'; end if;
 select coalesce(array_agg(o.operation_key order by o.operation_key),'{}'::text[]) into supported
  from platform_private.registry_operation_types o
  where o.operation_key=any(coalesce(p_operation_keys,'{}'::text[]))
   and o.operation_version=1 and o.capability_key='admit_recording_registry_execution'
   and o.enabled and not o.requires_human_approval and o.requires_verifier
   and o.max_targets=1 and o.max_rows_ceiling=1 and o.max_grant_ttl_seconds=300;
 if p_operation_keys is null or cardinality(p_operation_keys)<1 or cardinality(p_operation_keys)>16
  or cardinality(p_operation_keys)<>(select count(distinct k) from unnest(p_operation_keys) k)
  or supported is distinct from (select array_agg(k order by k) from unnest(p_operation_keys) k)
  or p_research_grant is null or not mizizi_private.recording_research_grant_active_v1(p_research_grant)
  or p_expires_at<now()+interval '5 minutes' or p_expires_at>now()+interval '24 hours'
  or nullif(btrim(p_reason),'') is null or octet_length(p_reason)>1000
 then raise exception using errcode='22023',message='An exact enabled operation set, bounded expiry and reason are required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('mizizi-recording-registry-execution-capability',0));
 update platform_private.system_actor_capability_grants set status='expired',updated_at=now()
  where actor_key='mizizi' and capability_key='admit_recording_registry_execution'
   and status='active' and expires_at<=now();
 if exists(select 1 from platform_private.system_actor_capability_grants
   where actor_key='mizizi' and capability_key='admit_recording_registry_execution'
    and status='active' and valid_from<=now() and expires_at>now())
 then raise exception using errcode='23505',message='An active Recording Registry provider-link capability already exists'; end if;
 insert into platform_private.system_actor_capability_grants(
  actor_key,capability_key,scope,status,valid_from,expires_at,granted_by_user_id,grant_reason
 ) values(
  'mizizi','admit_recording_registry_execution',
  jsonb_build_object('operation_keys',to_jsonb(supported),
   'operation_version',1,'max_rows',1,'research_grant_id',p_research_grant),
  'active',now(),p_expires_at,u,btrim(p_reason)
 ) returning id into gid;
 insert into public.registry_audit_log(actor_id,actor_label,action,entity_type,entity_id,after_value,metadata)
 values(u,'registry_admin','issue_mizizi_recording_registry_capability','system_actor_capability_grant',gid,
  jsonb_build_object('actor_key','mizizi','capability_key','admit_recording_registry_execution','expires_at',p_expires_at),
  jsonb_build_object('operation_keys',to_jsonb(supported),'reason',btrim(p_reason)));
 return gid;
end
$$;
revoke all on function public.admin_issue_mizizi_recording_registry_execution_capability_v1(uuid,text[],timestamptz,text)
 from public,anon,authenticated,service_role;
grant execute on function public.admin_issue_mizizi_recording_registry_execution_capability_v1(uuid,text[],timestamptz,text)
 to authenticated;

create function public.admin_revoke_mizizi_recording_registry_execution_capability_v1(p_grant uuid,p_reason text)
returns boolean language plpgsql security definer
set search_path=pg_catalog,public,platform_private,auth
as $$
declare u uuid:=auth.uid(); n integer;
begin
 perform mizizi_private.assert_headquarters_operator_v1('steward');
 if u is null or not coalesce(public.current_user_has_capability('manage_registry'),false)
 then raise exception using errcode='42501',message='manage_registry is required'; end if;
 if p_grant is null or nullif(btrim(p_reason),'') is null or octet_length(p_reason)>1000
 then raise exception using errcode='22023',message='Grant id and bounded reason are required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('mizizi-recording-registry-execution-capability',0));
 update platform_private.system_actor_capability_grants set status='revoked',revoked_at=now(),
  revoked_by_user_id=u,revoke_reason=btrim(p_reason),updated_at=now()
 where id=p_grant and actor_key='mizizi'
  and capability_key='admit_recording_registry_execution' and status='active';
 get diagnostics n=row_count;
 if n<>1 then raise exception using errcode='P0002',message='Active Recording Registry provider-link capability not found'; end if;
 insert into public.registry_audit_log(actor_id,actor_label,action,entity_type,entity_id,metadata)
 values(u,'registry_admin','revoke_mizizi_recording_registry_capability','system_actor_capability_grant',p_grant,
  jsonb_build_object('capability_key','admit_recording_registry_execution','reason',btrim(p_reason)));
 return true;
end
$$;
revoke all on function public.admin_revoke_mizizi_recording_registry_execution_capability_v1(uuid,text)
 from public,anon,authenticated,service_role;
grant execute on function public.admin_revoke_mizizi_recording_registry_execution_capability_v1(uuid,text)
 to authenticated;

create function public.admin_mizizi_recording_registry_execution_operations_v1()
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,platform_private as $$
begin
 perform mizizi_private.assert_headquarters_operator_v1('reader');
 return coalesce((select jsonb_agg(jsonb_build_object(
  'operationKey',o.operation_key,'version',o.operation_version,'label',o.description,
  'description',o.description,'subjectTypes',to_jsonb(o.allowed_subject_types),
  'maxRows',o.max_rows_ceiling,'enabled',o.enabled)
  order by o.operation_key,o.operation_version)
  from platform_private.registry_operation_types o
  where o.capability_key='admit_recording_registry_execution' and o.operation_version=1
   and not o.requires_human_approval and o.requires_verifier
   and o.max_targets=1 and o.max_rows_ceiling=1 and o.max_grant_ttl_seconds=300),'[]'::jsonb);
end
$$;
revoke all on function public.admin_mizizi_recording_registry_execution_operations_v1()
 from public,anon,authenticated,service_role;
grant execute on function public.admin_mizizi_recording_registry_execution_operations_v1() to authenticated;

create function mizizi_private.recording_registry_provider_link_candidate_v1(
 p_job uuid,p_policy text,p_provider text
)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,public,platform_private,mizizi_private as $$
declare s jsonb; a jsonb; d platform_private.charts2_recording_determination_events_v1%rowtype;
 t public.registry_tracks%rowtype; e record; best jsonb; n integer:=0;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception using errcode='42501',message='Restricted worker session required'; end if;
 s:=mizizi_private.recording_enrichment_subject_v1(p_job,p_policy);
 if s is null then return jsonb_build_object('status','held','reason_code','stale_research_scope'); end if;
 if not mizizi_private.recording_research_grant_dimension_v1(p_job,'registry')
  or not mizizi_private.recording_research_grant_dimension_v1(p_job,'identity')
  or not mizizi_private.recording_research_grant_dimension_v1(p_job,'isrc')
 then return jsonb_build_object('status','held','reason_code','recording_registry_scope_missing'); end if;
 a:=mizizi_private.recording_enrichment_assessment_v1(p_job,p_policy);
 if a is null then return jsonb_build_object('status','held','reason_code','no_current_verified_enrichment'); end if;
 select * into d from platform_private.charts2_current_determinations_v1()
  where recording_id=(s->>'recordingId')::uuid and state='confirmed';
 if not found or d.id::text is distinct from s->>'determinationEventId'
  or d.revision<>(s->>'determinationRevision')::integer
 then return jsonb_build_object('status','held','reason_code','stale_determination'); end if;
 if d.canonical_track_id is null then
  return jsonb_build_object('status','held','reason_code','unlinked_recording_requires_separate_charts_authority'); end if;
 if p_provider is not null and p_provider not in('apple_music','spotify','musicbrainz') then
  return jsonb_build_object('status','held','reason_code','unsupported_provider'); end if;
 select * into t from public.registry_tracks where id=d.canonical_track_id and status='active';
 if not found then return jsonb_build_object('status','held','reason_code','active_registry_track_missing'); end if;
 for e in
  select * from (
  select distinct on(x.claim_payload->>'provider',x.claim_payload->>'provider_object_id')
   x.id,x.assertion_fingerprint,x.claim_payload,x.source_ref
  from mizizi_private.recording_research_receipts_v1(s) x
  where x.claim_key='registry.recording.research'
   and x.source_kind='provider_api' and x.claim_payload->>'standing'='candidate'
   and x.recorded_by_principal_key='system:mizizi'
   and x.claim_payload->>'case_revision'=s->>'caseRevision'
   and x.claim_payload->>'provider' in('apple_music','spotify','musicbrainz')
   and (p_provider is null or x.claim_payload->>'provider'=p_provider)
   and x.claim_payload->>'territory'='KE'
   and upper(btrim(x.claim_payload#>>'{observation,isrc}'))=upper(btrim(t.isrc))
   and exists(select 1 from jsonb_array_elements(coalesce(a#>'{facts,identity,title,evidence}','[]'::jsonb)) q
    where q->>'id'=x.id::text and q->>'fingerprint'=x.assertion_fingerprint)
   and exists(select 1 from jsonb_array_elements(coalesce(a#>'{facts,identity,artist,evidence}','[]'::jsonb)) q
    where q->>'id'=x.id::text and q->>'fingerprint'=x.assertion_fingerprint)
   and lower(regexp_replace(btrim(x.claim_payload#>>'{observation,title}'),'[[:space:]]+',' ','g'))=
       lower(regexp_replace(btrim(t.title),'[[:space:]]+',' ','g'))
   and lower(regexp_replace(btrim(x.claim_payload#>>'{observation,title}'),'[[:space:]]+',' ','g'))=
       lower(regexp_replace(btrim((select z->>'value' from jsonb_array_elements(d.assertions) z where z->>'field'='title' limit 1)),'[[:space:]]+',' ','g'))
   and lower(regexp_replace(btrim(x.claim_payload#>>'{observation,artist}'),'[[:space:]]+',' ','g'))=
       lower(regexp_replace(btrim((select z->>'value' from jsonb_array_elements(d.assertions) z where z->>'field'='artist_display' limit 1)),'[[:space:]]+',' ','g'))
   and ((x.claim_payload->>'provider'='apple_music'
      and x.claim_payload->>'provider_object_id' ~ '^[0-9]{4,24}$'
      and x.source_ref ~ '^https://music[.]apple[.]com/[^[:space:]#]+'
      and (split_part(x.source_ref,'?',1) like '%/'||(x.claim_payload->>'provider_object_id')
       or substring(x.source_ref from '[?&]i=([0-9]+)')=x.claim_payload->>'provider_object_id'))
    or (x.claim_payload->>'provider'='spotify'
      and x.claim_payload->>'provider_object_id' ~ '^[A-Za-z0-9]{22}$'
      and x.source_ref=('https://open.spotify.com/track/'||(x.claim_payload->>'provider_object_id')))
    or (x.claim_payload->>'provider'='musicbrainz'
      and x.claim_payload->>'provider_object_id' ~ '^[a-f0-9-]{36}$'
      and x.source_ref=('https://musicbrainz.org/recording/'||(x.claim_payload->>'provider_object_id'))))
   and not exists(select 1 from platform_private.registry_evidence_assertions v
    where v.subject_type='recording' and v.subject_id=(s->>'recordingId')::uuid
     and v.claim_key='registry.recording.evidence_legitimacy'
     and v.claim_payload->>'evidence_id'=x.id::text and v.claim_payload->>'decision'='reject_evidence')
   and not exists(select 1 from platform_private.registry_evidence_assertions v
    where v.subject_type='recording' and v.subject_id=(s->>'recordingId')::uuid
     and v.claim_key='registry.recording.research_review'
     and v.claim_payload->>'evidence_id'=x.id::text and v.claim_payload->>'decision'='revoke_source')
  order by x.claim_payload->>'provider',x.claim_payload->>'provider_object_id',x.id
  ) eligible_provider
  order by case eligible_provider.claim_payload->>'provider'
    when 'apple_music' then 1 when 'spotify' then 2 else 3 end,eligible_provider.id
 loop
  n:=n+1;
  if best is null then best:=jsonb_build_object('status','eligible','recording_id',s->>'recordingId',
   'research_grant_id',s->>'grantId','job_id',p_job,'determination_event_id',d.id,
   'determination_revision',d.revision,'track_id',t.id,'evidence_id',e.id,
   'evidence_fingerprint',e.assertion_fingerprint,'claim_payload',e.claim_payload,
   'source_ref',e.source_ref,'policy_sha',s->>'policySha'); end if;
 end loop;
 if n=0 then return jsonb_build_object('status','held','reason_code','no_unique_verified_provider_identity'); end if;
 if p_provider is not null and n>1 then
  return jsonb_build_object('status','held','reason_code','multiple_verified_provider_objects_for_provider','provider',p_provider,'candidate_count',n);
 end if;
 return best;
end
$$;
revoke all on function mizizi_private.recording_registry_provider_link_candidate_v1(uuid,text,text)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.recording_registry_provider_link_candidate_v1(uuid,text,text)
 to mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.issue_recording_registry_provider_link_grant_v1(
 p_job uuid,p_policy text,p_provider text
)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,platform_private,mizizi_private,extensions as $$
declare c jsonb; standing platform_private.system_actor_capability_grants%rowtype;
 t uuid; plan jsonb; fp text; tfp text; linkfp text; effect text; idem text; attempt integer:=1;
 g platform_private.registry_execution_grants%rowtype; gid uuid; ex timestamptz;
 existing_link public.registry_track_provider_links%rowtype; wanted_duration integer;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception using errcode='42501',message='Restricted worker session required'; end if;
 c:=mizizi_private.recording_registry_provider_link_candidate_v1(p_job,p_policy,p_provider);
 if c->>'status'<>'eligible' then return c; end if;
 t:=(c->>'track_id')::uuid;
 select * into standing from platform_private.system_actor_capability_grants
  where actor_key='mizizi' and capability_key='admit_recording_registry_execution'
   and status='active' and valid_from<=now() and expires_at>now()
   and scope->'operation_keys' ? 'registry.track.provider_link.recording_research_admit'
   and scope @> jsonb_build_object('operation_version',1,'max_rows',1,
    'research_grant_id',c->>'research_grant_id')
  order by created_at desc limit 1;
 if not found then return c||jsonb_build_object('status','held','reason_code','recording_registry_capability_not_active'); end if;
 if not mizizi_private.recording_research_grant_job_v1(p_job,true) then
  return c||jsonb_build_object('status','held','reason_code','research_grant_inactive'); end if;
 linkfp:='absent';
 effect:=encode(extensions.digest((t::text||E'\n'||'registry.track.provider_link.recording_research_admit'||E'\n'||
  (c->>'evidence_fingerprint')||E'\n'||c#>>'{claim_payload,provider}'||E'\n'||
  c#>>'{claim_payload,provider_object_id}'||E'\n'||linkfp),'sha256'),'hex');
 wanted_duration:=case when c#>>'{claim_payload,observation,durationMs}' ~ '^[1-9][0-9]{0,8}$'
  then (c#>>'{claim_payload,observation,durationMs}')::integer else null end;
 select * into existing_link from public.registry_track_provider_links l
  where l.provider_key=c#>>'{claim_payload,provider}'
   and l.provider_track_id=c#>>'{claim_payload,provider_object_id}' for update;
 if found then
  if existing_link.track_id<>t then
   return c||jsonb_build_object('status','held','reason_code','provider_identity_bound_to_other_track',
    'effect_key',effect,'track_id',t);
  end if;
  if existing_link.isrc is distinct from nullif(c#>>'{claim_payload,observation,isrc}','')
   or existing_link.duration_ms is distinct from wanted_duration
   or existing_link.storefront is distinct from 'ke'
   or existing_link.match_method is distinct from 'isrc'
   or existing_link.match_confidence is distinct from 1.0::numeric
   or existing_link.match_status is distinct from 'matched'
   or existing_link.raw_payload is distinct from jsonb_build_object(
    'research_evidence_id',c->>'evidence_id','research_evidence_fingerprint',c->>'evidence_fingerprint',
    'research_grant_id',c->>'research_grant_id') then
   return c||jsonb_build_object('status','held','reason_code','provider_link_conflict',
    'effect_key',effect,'track_id',t);
  end if;
  return c||jsonb_build_object('status','reused','reason_code','provider_identity_already_recorded',
   'effect_key',effect,'track_id',t);
 end if;
 plan:=jsonb_build_object('operation_key','registry.track.provider_link.recording_research_admit',
  'operation_version',1,'research_grant_id',c->>'research_grant_id','job_id',p_job::text,
  'recording_id',c->>'recording_id','determination_event_id',c->>'determination_event_id',
  'determination_revision',c->'determination_revision','track_id',t::text,
  'evidence_assertion_id',c->>'evidence_id','evidence_assertion_fingerprint',c->>'evidence_fingerprint',
  'claim_payload',c->'claim_payload','source_ref',c->>'source_ref',
  'effect_key',effect,
  'expected_track_state_fingerprint',platform_private.registry_subject_state_fingerprint('track',t),
  'expected_provider_link_fingerprint',linkfp,'policy_sha',c->>'policy_sha',
  'policy_payload',p_policy,
  'policy_ruleset_version','mizizi-recording-provider-link-v1');
 if plan->>'expected_track_state_fingerprint' is null then
  return c||jsonb_build_object('status','held','reason_code','track_state_fingerprint_unavailable'); end if;
 fp:=platform_private.registry_plan_fingerprint(plan);
 tfp:=encode(extensions.digest(jsonb_build_array(jsonb_build_object('subject_type','track',
  'subject_id',t::text,'expected_state_fingerprint',plan->>'expected_track_state_fingerprint'))::text,'sha256'),'hex');
 idem:='mizizi-recording-provider-link:'||effect;
 perform pg_advisory_xact_lock(hashtextextended(idem,0));
 select * into g from platform_private.registry_execution_grants where actor_key='mizizi'
  and operation_key='registry.track.provider_link.recording_research_admit'
  and operation_version=1 and left(idempotency_key,length(idem)+1)=idem||':'
  order by created_at desc,id desc limit 1 for update;
 if found then
  if g.target_set_fingerprint<>tfp or (g.plan_payload-array['execution_attempt']::text[])<>plan then
   raise exception using errcode='23505',message='Provider-link execution key is bound to another plan'; end if;
  if exists(select 1 from platform_private.registry_mutation_operations x where x.execution_grant_id=g.id) then
   return c||jsonb_build_object('status','replay','execution_grant_id',g.id,
    'operation_id',(select x.id from platform_private.registry_mutation_operations x where x.execution_grant_id=g.id),
    'operation_status',(select x.status from platform_private.registry_mutation_operations x where x.execution_grant_id=g.id),
    'verifier_status',(select x.verifier_status from platform_private.registry_mutation_operations x where x.execution_grant_id=g.id),
    'execution_attempt',coalesce((g.plan_payload->>'execution_attempt')::integer,1),
    'effect_key',effect);
  end if;
  if g.status='active' and g.expires_at>now() then
   return c||jsonb_build_object('status','authorized','execution_grant_id',g.id,'effect_key',effect,
    'execution_attempt',coalesce((g.plan_payload->>'execution_attempt')::integer,1));
  end if;
  attempt:=coalesce((g.plan_payload->>'execution_attempt')::integer,1)+1;
 end if;
 idem:=idem||':'||attempt::text;
 plan:=plan||jsonb_build_object('execution_attempt',attempt);
 fp:=platform_private.registry_plan_fingerprint(plan);
 ex:=least(now()+interval '5 minutes',standing.expires_at);
 insert into platform_private.registry_execution_grants(
  actor_key,capability_key,system_actor_capability_grant_id,operation_key,operation_version,
  plan_payload,plan_fingerprint,target_set_fingerprint,max_rows,idempotency_key,status,
  issued_by_user_id,issued_by_principal_key,policy_ruleset_version,issued_at,expires_at
 ) values('mizizi','admit_recording_registry_execution',standing.id,
  'registry.track.provider_link.recording_research_admit',1,plan,fp,tfp,1,idem,'active',null,
  'policy:mizizi-recording-provider-link-v1','mizizi-recording-provider-link-v1',now(),ex)
 returning id into gid;
 insert into platform_private.registry_execution_grant_targets(execution_grant_id,subject_type,subject_id,expected_state_fingerprint)
 values(gid,'track',t,plan->>'expected_track_state_fingerprint');
 return c||jsonb_build_object('status','authorized','execution_grant_id',gid,'effect_key',effect,
  'execution_attempt',attempt);
end
$$;
revoke all on function mizizi_private.issue_recording_registry_provider_link_grant_v1(uuid,text,text)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.issue_recording_registry_provider_link_grant_v1(uuid,text,text)
 to mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.execute_recording_registry_provider_link_v1(p_execution_grant_id uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,platform_private,mizizi_private,extensions as $$
declare b record; op platform_private.registry_mutation_operations%rowtype;
 g platform_private.registry_execution_grants%rowtype; p jsonb; c jsonb;
 standing platform_private.system_actor_capability_grants%rowtype;
 t public.registry_tracks%rowtype; e platform_private.registry_evidence_assertions%rowtype;
 l public.registry_track_provider_links%rowtype; after_row jsonb; event_id uuid; link_id uuid;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception using errcode='42501',message='Restricted worker session required'; end if;
 begin
  select * into strict b from platform_private.begin_registry_mutation_operation('mizizi',p_execution_grant_id);
 exception when others then
  update mizizi_private.recording_registry_execution_decisions_v1 d set status='held',
   reason_code='execution_authority_not_current',
   reason='The exact Registry execution grant, standing authority, or typed target is no longer valid.',updated_at=now()
  from platform_private.registry_execution_grants g
  where g.id=p_execution_grant_id and d.research_grant_id=(g.plan_payload->>'research_grant_id')::uuid
   and d.job_id=(g.plan_payload->>'job_id')::uuid and d.action_key='provider_link'
   and d.effect_key=g.plan_payload->>'effect_key' and d.status='authorized';
  return jsonb_build_object('status','held','reasonCode','execution_authority_not_current');
 end;
 select * into strict op from platform_private.registry_mutation_operations where id=b.operation_id for update;
 if b.idempotent_replay then return jsonb_build_object('operationId',op.id,'status',op.status,
  'verifierStatus',op.verifier_status,'idempotentReplay',true,'result',op.result_payload); end if;
 begin
 select * into strict g from platform_private.registry_execution_grants where id=p_execution_grant_id;
 p:=g.plan_payload;
 select * into standing from platform_private.system_actor_capability_grants
  where id=g.system_actor_capability_grant_id and actor_key='mizizi'
   and capability_key='admit_recording_registry_execution' and status='active'
   and valid_from<=now() and expires_at>now()
   and scope @> jsonb_build_object('research_grant_id',p->>'research_grant_id')
  for share;
 if g.actor_key<>'mizizi' or g.operation_key<>'registry.track.provider_link.recording_research_admit'
  or g.operation_version<>1 or g.capability_key<>'admit_recording_registry_execution'
  or standing.id is null
  or op.status<>'authorized' or not platform_private.registry_execution_grant_has_current_authority(g.id)
  or not mizizi_private.recording_research_grant_job_v1((p->>'job_id')::uuid,true)
 then raise exception using errcode='42501',message='Current exact MIZIZI provider-link authority is required'; end if;
 select * into strict t from public.registry_tracks where id=(p->>'track_id')::uuid for update;
 if t.status<>'active' or platform_private.registry_subject_state_fingerprint('track',t.id)
   is distinct from p->>'expected_track_state_fingerprint'
 then raise exception using errcode='55000',message='Registry Track changed after provider-link plan'; end if;
 c:=mizizi_private.recording_registry_provider_link_candidate_v1((p->>'job_id')::uuid,
  p->>'policy_payload',null);
 if c->>'status'<>'eligible' or c->>'evidence_id' is distinct from p->>'evidence_assertion_id'
  or c->>'evidence_fingerprint' is distinct from p->>'evidence_assertion_fingerprint'
  or c->>'track_id' is distinct from p->>'track_id'
 then raise exception using errcode='55000',message='Provider evidence or determination changed after planning'; end if;
 select * into strict e from platform_private.registry_evidence_assertions where id=(p->>'evidence_assertion_id')::uuid;
 if e.assertion_fingerprint is distinct from p->>'evidence_assertion_fingerprint'
  or e.claim_payload is distinct from p->'claim_payload'
 then raise exception using errcode='42501',message='Provider evidence no longer matches the immutable execution plan'; end if;
 perform pg_advisory_xact_lock(hashtextextended('recording-provider-link:'||
  (e.claim_payload->>'provider')||':'||(e.claim_payload->>'provider_object_id'),0));
 select * into l from public.registry_track_provider_links where
  provider_key=e.claim_payload->>'provider' and provider_track_id=e.claim_payload->>'provider_object_id' for update;
 if found then
  if l.track_id<>t.id then
   update platform_private.registry_mutation_operations set status='rejected',verifier_status='failed',
    error_code='provider_identity_bound_to_other_track',
    error_message='Provider identity is already bound to a different canonical Track',updated_at=now()
   where id=op.id;
   update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',
    reason_code='provider_identity_bound_to_other_track',
    reason='Provider identity is already bound to a different canonical Track.',operation_id=op.id,updated_at=now()
   where research_grant_id=(p->>'research_grant_id')::uuid and job_id=(p->>'job_id')::uuid
    and action_key='provider_link' and effect_key=p->>'effect_key';
   return jsonb_build_object('operationId',op.id,'status','rejected','reasonCode','provider_identity_bound_to_other_track');
  end if;
  if l.isrc is distinct from nullif(e.claim_payload#>>'{observation,isrc}','')
   or l.duration_ms is distinct from (case
      when e.claim_payload#>>'{observation,durationMs}' ~ '^[1-9][0-9]{0,8}$'
      then (e.claim_payload#>>'{observation,durationMs}')::integer else null end)
   or l.storefront is distinct from 'ke'
   or l.match_method is distinct from 'isrc'
   or l.match_confidence is distinct from 1.0::numeric
   or l.raw_payload is distinct from jsonb_build_object(
      'research_evidence_id',e.id,'research_evidence_fingerprint',e.assertion_fingerprint,
      'research_grant_id',p->>'research_grant_id')
   or l.match_status<>'matched' then
   update platform_private.registry_mutation_operations set status='rejected',verifier_status='failed',
    error_code='provider_link_conflict',error_message='Existing provider link conflicts with current evidence',updated_at=now()
   where id=op.id;
   update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',
    reason_code='provider_link_conflict',reason='Existing provider link conflicts with current evidence.',
    operation_id=op.id,updated_at=now()
   where research_grant_id=(p->>'research_grant_id')::uuid and job_id=(p->>'job_id')::uuid
    and action_key='provider_link' and effect_key=p->>'effect_key';
   return jsonb_build_object('operationId',op.id,'status','rejected','reasonCode','provider_link_conflict');
  end if;
  update platform_private.registry_mutation_operations set status='succeeded',affected_rows=0,
   verifier_status='passed',result_payload=jsonb_build_object('reused',true,'track_id',t.id,
    'provider_key',l.provider_key,'provider_track_id',l.provider_track_id),completed_at=now(),updated_at=now()
  where id=op.id;
  update mizizi_private.recording_registry_execution_decisions_v1 set status='reused',
   reason_code='provider_identity_already_recorded',reason='Exact provider identity already exists on the same Registry Track.',
   operation_id=op.id,updated_at=now()
  where research_grant_id=(p->>'research_grant_id')::uuid and job_id=(p->>'job_id')::uuid
   and action_key='provider_link' and effect_key=p->>'effect_key';
  return jsonb_build_object('operationId',op.id,'status','reused','verifierStatus','passed');
 end if;
 begin
  insert into public.registry_track_provider_links as link(
   track_id,provider_key,provider_track_id,isrc,duration_ms,storefront,match_method,
   match_confidence,match_status,raw_payload,last_checked_at,updated_at
  ) values(
   t.id,e.claim_payload->>'provider',e.claim_payload->>'provider_object_id',
   nullif(e.claim_payload#>>'{observation,isrc}',''),
   case when e.claim_payload#>>'{observation,durationMs}' ~ '^[1-9][0-9]{0,8}$'
    then (e.claim_payload#>>'{observation,durationMs}')::integer else null end,
   'ke','isrc',1.0,'matched',jsonb_build_object('research_evidence_id',e.id,
    'research_evidence_fingerprint',e.assertion_fingerprint,'research_grant_id',p->>'research_grant_id'),now(),now()
  ) on conflict(track_id,provider_key,provider_track_id) do nothing returning link.id,to_jsonb(link)
  into link_id,after_row;
  if link_id is null then
   raise exception using errcode='23505',message='Provider identity was concurrently admitted; re-read before retry';
  end if;
  insert into public.registry_canonical_write_events(registry_entity_type,registry_entity_id,
   source_suggestion_id,source_table,field_name,target_path,before_value,after_value,action,status,actor)
  values('track',t.id::text,e.id::text,'platform_private.registry_evidence_assertions',
   'provider_link.'||(e.claim_payload->>'provider'),'public.registry_track_provider_links',null,after_row,
   'mizizi_recording_provider_link_admit','succeeded','system:mizizi') returning id into event_id;
  insert into platform_private.registry_operation_write_events(operation_id,canonical_write_event_id)
   values(op.id,event_id);
  update platform_private.registry_mutation_operations set affected_rows=1,status='succeeded',
   verifier_status='pending',result_payload=jsonb_build_object('track_id',t.id,'provider_key',e.claim_payload->>'provider',
    'provider_track_id',e.claim_payload->>'provider_object_id','provider_link_id',link_id,
    'evidence_assertion_id',e.id,'canonical_write_event_id',event_id),completed_at=now(),updated_at=now()
   where id=op.id;
  update mizizi_private.recording_registry_execution_decisions_v1 set status='succeeded',
   operation_id=op.id,canonical_write_event_id=event_id,updated_at=now()
   where research_grant_id=(p->>'research_grant_id')::uuid and job_id=(p->>'job_id')::uuid
    and action_key='provider_link' and effect_key=p->>'effect_key';
  return jsonb_build_object('operationId',op.id,'status','succeeded','verifierStatus','pending',
   'providerLinkId',link_id,'canonicalWriteEventId',event_id);
 exception when others then
  update platform_private.registry_mutation_operations set status='failed',verifier_status='failed',
   error_code=sqlstate,error_message=left(sqlerrm,1000),completed_at=now(),updated_at=now()
  where id=op.id;
  update mizizi_private.recording_registry_execution_decisions_v1 set status='failed',
   reason_code='canonical_write_failed',reason=left(sqlerrm,1000),operation_id=op.id,updated_at=now()
  where research_grant_id=(p->>'research_grant_id')::uuid and job_id=(p->>'job_id')::uuid
   and action_key='provider_link' and effect_key=p->>'effect_key';
  return jsonb_build_object('operationId',op.id,'status','failed','reasonCode','canonical_write_failed');
 end;
 exception when others then
  update platform_private.registry_mutation_operations set status='failed',verifier_status='failed',
   error_code=sqlstate,error_message=left(sqlerrm,1000),completed_at=now(),updated_at=now()
  where id=op.id and status in ('authorized','executing');
  update mizizi_private.recording_registry_execution_decisions_v1 set status='failed',
   reason_code='execution_precondition_failed',reason=left(sqlerrm,1000),operation_id=op.id,updated_at=now()
  where operation_id=op.id or (research_grant_id=(p->>'research_grant_id')::uuid
   and job_id=(p->>'job_id')::uuid and action_key='provider_link' and effect_key=p->>'effect_key');
  return jsonb_build_object('operationId',op.id,'status','failed','reasonCode','execution_precondition_failed');
 end;
end
$$;
revoke all on function mizizi_private.execute_recording_registry_provider_link_v1(uuid)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.execute_recording_registry_provider_link_v1(uuid)
 to mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.verify_recording_registry_provider_link_v1(p_operation_id uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,platform_private,mizizi_private as $$
declare op platform_private.registry_mutation_operations%rowtype; g platform_private.registry_execution_grants%rowtype;
 p jsonb; e platform_private.registry_evidence_assertions%rowtype; l public.registry_track_provider_links%rowtype;
 target uuid; events integer; valid_events integer; fail text; s jsonb;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception using errcode='42501',message='Restricted worker session required'; end if;
 select * into op from platform_private.registry_mutation_operations where id=p_operation_id for update;
 if not found or op.actor_key<>'mizizi' or op.operation_key<>'registry.track.provider_link.recording_research_admit'
 then raise exception using errcode='P0002',message='Recording provider-link operation not found'; end if;
 if op.status='compensated' then
  return jsonb_build_object('operationId',op.id,'status','corrected','idempotentReplay',true,
   'correctionWriteEventId',op.result_payload#>>'{correction,canonicalWriteEventId}');
 end if;
 if op.verifier_status='passed' then return jsonb_build_object('operationId',op.id,'status','verified','idempotentReplay',true); end if;
 select * into g from platform_private.registry_execution_grants where id=op.execution_grant_id;
 if not found or op.status<>'succeeded' or op.affected_rows<>1 then fail:='operation_not_succeeded_once'; end if;
 p:=g.plan_payload; target:=(p->>'track_id')::uuid;
 if fail is null and (
  g.actor_key<>'mizizi' or g.capability_key<>'admit_recording_registry_execution'
  or g.operation_key<>op.operation_key or g.operation_version<>1 or g.max_rows<>1
  or g.required_user_capability_key is not null or op.plan_fingerprint is distinct from g.plan_fingerprint
  or g.plan_fingerprint is distinct from platform_private.registry_plan_fingerprint(p)
  or p->>'policy_payload' is null
  or encode(extensions.digest(p->>'policy_payload','sha256'),'hex') is distinct from p->>'policy_sha'
  or (select count(*) from platform_private.registry_execution_grant_targets target_row
       where target_row.execution_grant_id=g.id)<>1
  or not exists(select 1 from platform_private.registry_execution_grant_targets target_row
       where target_row.execution_grant_id=g.id and target_row.subject_type='track'
        and target_row.subject_id=target and target_row.expected_state_fingerprint=p->>'expected_track_state_fingerprint')
  or not exists(select 1 from platform_private.system_actor_capability_grants capability
       where capability.id=g.system_actor_capability_grant_id and capability.actor_key='mizizi'
        and capability.capability_key='admit_recording_registry_execution'
        and capability.scope @> jsonb_build_object('research_grant_id',p->>'research_grant_id')
        and capability.scope->'operation_keys' ? g.operation_key
        and capability.scope->>'operation_version'='1' and capability.scope->>'max_rows'='1'
        and g.issued_at>=capability.valid_from and g.issued_at<capability.expires_at
        and op.started_at>=capability.valid_from and op.started_at<capability.expires_at
        and op.started_at>=g.issued_at and op.started_at<g.expires_at
        and (capability.revoked_at is null or op.started_at<capability.revoked_at)
        and g.expires_at<=capability.expires_at)
 ) then fail:='execution_authority_mismatch'; end if;
 if fail is null then
  if exists(select 1 from platform_private.registry_evidence_assertions review
    where review.subject_type='recording' and review.subject_id=(p->>'recording_id')::uuid
     and review.claim_key in('registry.recording.evidence_legitimacy','registry.recording.research_review')
     and review.claim_payload->>'evidence_id'=p->>'evidence_assertion_id'
     and review.claim_payload->>'decision' in('reject_evidence','revoke_source'))
  then fail:='research_evidence_withdrawn_after_write'; end if;
 end if;
 if fail is not null and (op.status<>'succeeded' or op.affected_rows<>1) then
  update platform_private.registry_mutation_operations set verifier_status='failed',
   error_code='recording_registry_operation_not_successful',error_message=fail,updated_at=now() where id=op.id;
  update mizizi_private.recording_registry_execution_decisions_v1 set
   status=case when fail='provider_identity_bound_to_other_track' then 'conflict' else 'failed' end,
   reason_code=fail,reason='Operation did not complete one canonical mutation; no inverse is authorized.',
   updated_at=now() where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,
   'status',case when fail='provider_identity_bound_to_other_track' then 'conflict' else 'failed' end,
   'reasonCode',fail);
 end if;
 if fail is null then
  s:=mizizi_private.recording_enrichment_subject_v1((p->>'job_id')::uuid,p->>'policy_payload');
  if s is null or s->>'recordingId' is distinct from p->>'recording_id'
   or s->>'determinationEventId' is distinct from p->>'determination_event_id'
   or s->>'determinationRevision' is distinct from p->>'determination_revision'
   or s->>'policySha' is distinct from p->>'policy_sha'
  then fail:='current_recording_or_policy_binding_mismatch'; end if;
 end if;
 if fail is null then
  select * into e from platform_private.registry_evidence_assertions where id=(p->>'evidence_assertion_id')::uuid
   and assertion_fingerprint=p->>'evidence_assertion_fingerprint';
  if not found or e.claim_payload is distinct from p->'claim_payload' then fail:='bound_evidence_missing_or_changed'; end if;
 end if;
 if fail is null then
  select * into l from public.registry_track_provider_links where track_id=target
   and provider_key=p#>>'{claim_payload,provider}'
   and provider_track_id=p#>>'{claim_payload,provider_object_id}';
  if not found or l.track_id is distinct from target
   or l.provider_key is distinct from p#>>'{claim_payload,provider}'
   or l.provider_track_id is distinct from p#>>'{claim_payload,provider_object_id}'
   or l.match_status is distinct from 'matched'
   or l.match_method is distinct from 'isrc'
   or l.match_confidence is distinct from 1.0::numeric
   or l.storefront is distinct from 'ke'
   or l.isrc is distinct from nullif(p#>>'{claim_payload,observation,isrc}','')
   or l.duration_ms is distinct from (case
     when p#>>'{claim_payload,observation,durationMs}' ~ '^[1-9][0-9]{0,8}$'
     then (p#>>'{claim_payload,observation,durationMs}')::integer else null end)
   or l.raw_payload is distinct from jsonb_build_object('research_evidence_id',p->>'evidence_assertion_id',
     'research_evidence_fingerprint',p->>'evidence_assertion_fingerprint',
     'research_grant_id',p->>'research_grant_id')
   or platform_private.registry_subject_state_fingerprint('track',target)
     is distinct from p->>'expected_track_state_fingerprint'
  then fail:='canonical_provider_link_readback_mismatch'; end if;
 end if;
 if fail is null then
  select count(*)::integer into events from platform_private.registry_operation_write_events where operation_id=op.id;
  select count(*)::integer into valid_events from platform_private.registry_operation_write_events oe
   join public.registry_canonical_write_events ce on ce.id=oe.canonical_write_event_id
   where oe.operation_id=op.id and ce.registry_entity_type='track' and ce.registry_entity_id=target::text
    and ce.source_suggestion_id=e.id::text and ce.source_table='platform_private.registry_evidence_assertions'
    and ce.field_name='provider_link.'||(p#>>'{claim_payload,provider}')
    and ce.action='mizizi_recording_provider_link_admit' and ce.status='succeeded' and ce.actor='system:mizizi'
    and ce.before_value is null and ce.after_value=to_jsonb(l);
  if events<>1 or valid_events<>1 then fail:='canonical_write_event_causality_mismatch'; end if;
 end if;
 if fail is null then
  update platform_private.registry_mutation_operations set verifier_status='passed',
   result_payload=result_payload||jsonb_build_object('verification',jsonb_build_object('status','passed','verified_at',clock_timestamp())),updated_at=now()
   where id=op.id;
  update mizizi_private.recording_registry_execution_decisions_v1 set status='verified',reason_code='canonical_readback_verified',
   reason='Provider link, evidence and canonical write receipt independently matched.',updated_at=now()
   where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','verified');
 end if;
 update platform_private.registry_mutation_operations set verifier_status='failed',error_code='recording_registry_verification_failed',
  error_message=fail,updated_at=now() where id=op.id;
 update mizizi_private.recording_registry_execution_decisions_v1 set status='correction_required',
  reason_code=fail,reason='Canonical mutation needs correction or conflict review after independent verification.',updated_at=now()
  where operation_id=op.id;
 return jsonb_build_object('operationId',op.id,'status','correction_required','reasonCode',fail);
end
$$;
revoke all on function mizizi_private.verify_recording_registry_provider_link_v1(uuid)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.verify_recording_registry_provider_link_v1(uuid)
 to mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.correct_recording_registry_provider_link_v1(p_operation_id uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,platform_private,mizizi_private as $$
declare op platform_private.registry_mutation_operations%rowtype;
 g platform_private.registry_execution_grants%rowtype; p jsonb;
 event_row public.registry_canonical_write_events%rowtype;
 link_row public.registry_track_provider_links%rowtype; event_count integer; event_id uuid; dependent_media boolean;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception using errcode='42501',message='Restricted worker session required'; end if;
 select * into op from platform_private.registry_mutation_operations where id=p_operation_id for update;
 if not found or op.actor_key<>'mizizi' or op.operation_key<>'registry.track.provider_link.recording_research_admit'
 then raise exception using errcode='P0002',message='Recording provider-link operation not found'; end if;
 if op.status='compensated' then
  return jsonb_build_object('operationId',op.id,'status','corrected','idempotentReplay',true,
   'correctionWriteEventId',op.result_payload#>>'{correction,canonicalWriteEventId}');
 end if;
 if op.status<>'succeeded' or op.verifier_status<>'failed' or op.affected_rows<>1 then
  raise exception using errcode='55000',message='Only a singly written failed-verification operation can be corrected'; end if;
 select * into strict g from platform_private.registry_execution_grants where id=op.execution_grant_id;
 p:=g.plan_payload;
 perform 1 from public.registry_tracks where id=(p->>'track_id')::uuid for update;
 if not found then
  update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',
   reason_code='correction_preserves_missing_track',
   reason='The target Track is missing; no dependent provider-link correction was attempted.',updated_at=now()
  where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_preserves_missing_track');
 end if;
 select exists(
  select 1 from platform_private.registry_mutation_operations child
  join platform_private.registry_execution_grants child_grant on child_grant.id=child.execution_grant_id
  where child.actor_key='mizizi'
   and child.operation_key='registry.track.recording_research_media_asset_bind'
   and child.operation_version=1
   and child.status in('executing','succeeded','compensating') and child.affected_rows>0
   and child_grant.plan_payload->>'track_id'=p->>'track_id'
 ) into dependent_media;
 if not dependent_media and exists(select 1 from platform_private.registry_execution_grants child_grant
   where child_grant.actor_key='mizizi'
    and child_grant.operation_key='registry.track.recording_research_media_asset_bind'
    and child_grant.operation_version=1 and child_grant.status='active'
    and child_grant.expires_at>now() and child_grant.plan_payload->>'track_id'=p->>'track_id'
    and not exists(select 1 from platform_private.registry_mutation_operations child
     where child.execution_grant_id=child_grant.id)) then dependent_media:=true; end if;
 if dependent_media then
  update mizizi_private.recording_registry_execution_decisions_v1 set status='correction_required',
   reason_code='dependent_media_binding_requires_reverse_correction',
   reason='A machine media binding depends on this provider link. It must be corrected and read back first; the provider link was preserved.',updated_at=now()
  where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','correction_required',
   'reasonCode','dependent_media_binding_requires_reverse_correction');
 end if;
 select count(*)::integer into event_count
  from platform_private.registry_operation_write_events oe where oe.operation_id=op.id;
 if event_count<>1 then
  update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',
   reason_code='correction_write_history_ambiguous',
   reason='Correction stopped because the operation does not have exactly one original canonical write event.',updated_at=now()
  where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_write_history_ambiguous');
 end if;
 select ce.* into strict event_row from platform_private.registry_operation_write_events oe
  join public.registry_canonical_write_events ce on ce.id=oe.canonical_write_event_id
  where oe.operation_id=op.id;
 select * into link_row from public.registry_track_provider_links
  where id=(op.result_payload->>'provider_link_id')::uuid for update;
 if not found or to_jsonb(link_row) is distinct from event_row.after_value then
  update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',
   reason_code='correction_preserves_intervening_change',
   reason='Current provider-link state differs from the exact machine-written row; the newer or missing state was preserved.',
   updated_at=now() where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','conflict',
   'reasonCode','correction_preserves_intervening_change');
 end if;
 if event_row.registry_entity_type<>'track'
  or event_row.registry_entity_id is distinct from p->>'track_id'
  or event_row.source_suggestion_id is distinct from p->>'evidence_assertion_id'
  or event_row.source_table<>'platform_private.registry_evidence_assertions'
  or event_row.field_name is distinct from 'provider_link.'||(p#>>'{claim_payload,provider}')
  or event_row.target_path<>'public.registry_track_provider_links'
  or event_row.action<>'mizizi_recording_provider_link_admit'
  or event_row.status<>'succeeded' or event_row.actor<>'system:mizizi'
  or event_row.before_value is not null
 then
  update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',
   reason_code='correction_write_receipt_mismatch',
   reason='Correction stopped because the original write receipt does not describe this exact provider-link mutation.',
   updated_at=now() where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_write_receipt_mismatch');
 end if;
 if exists(select 1 from public.registry_canonical_write_events later_event
  where later_event.id<>event_row.id and later_event.registry_entity_type='track'
   and later_event.registry_entity_id=p->>'track_id'
   and later_event.field_name=event_row.field_name
   and later_event.status='succeeded'
   and later_event.created_at>=event_row.created_at)
 then
  update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',
   reason_code='correction_preserves_later_provider_event',
   reason='A same-field canonical event may be concurrent or later than the machine write; the provider link was preserved.',
   updated_at=now() where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_preserves_later_provider_event');
 end if;
 delete from public.registry_track_provider_links where id=link_row.id;
 if not found then raise exception using errcode='40001',message='Provider-link row changed during guarded correction'; end if;
 insert into public.registry_canonical_write_events(
  registry_entity_type,registry_entity_id,source_suggestion_id,source_table,field_name,
  target_path,before_value,after_value,action,status,actor
 ) values('track',link_row.track_id::text,event_row.source_suggestion_id,
  'public.registry_track_provider_links','provider_link.'||link_row.provider_key,
  'public.registry_track_provider_links',to_jsonb(link_row),null,
  'mizizi_recording_provider_link_correct','succeeded','system:mizizi') returning id into event_id;
 insert into platform_private.registry_operation_write_events(operation_id,canonical_write_event_id)
  values(op.id,event_id);
 if exists(select 1 from public.registry_track_provider_links where id=link_row.id)
  or not exists(select 1 from public.registry_canonical_write_events where id=event_id
   and registry_entity_type='track' and registry_entity_id=link_row.track_id::text
   and before_value=to_jsonb(link_row) and after_value is null
   and action='mizizi_recording_provider_link_correct' and status='succeeded'
   and actor='system:mizizi')
 then raise exception using errcode='23514',message='Provider-link correction readback failed'; end if;
 update platform_private.registry_mutation_operations set status='compensated',verifier_status='passed',
  affected_rows=0,result_payload=result_payload||jsonb_build_object('correction',jsonb_build_object(
   'status','corrected','canonicalWriteEventId',event_id,'correctedAt',clock_timestamp())),
  updated_at=now() where id=op.id;
 update mizizi_private.recording_registry_execution_decisions_v1 set status='corrected',
  correction_write_event_id=event_id,reason_code='failed_verification_compensated',
  reason='The exact machine-written provider link was removed after failed verification; the correction receipt was independently checked.',
  updated_at=now() where operation_id=op.id;
 return jsonb_build_object('operationId',op.id,'status','corrected','correctionWriteEventId',event_id);
end
$$;
revoke all on function mizizi_private.correct_recording_registry_provider_link_v1(uuid)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.correct_recording_registry_provider_link_v1(uuid)
 to mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.plan_recording_grant_registry_provider_links_v1(p_grant uuid,p_policy text)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,platform_private,mizizi_private as $$
declare b record; provider text; candidate jsonb; issued jsonb; result jsonb:='[]'::jsonb; effect text;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true
  or not mizizi_private.recording_research_grant_active_v1(p_grant)
 then raise exception using errcode='42501',message='Active worker Recording grant required'; end if;
 for b in select j.id job_id,b.recording_id from mizizi_private.recording_research_grant_jobs_v1 b
  join platform_private.jobs j on j.id=b.job_id and j.status='succeeded'
  where b.grant_id=p_grant order by b.recording_id loop
  for provider in select unnest(array['apple_music','spotify','musicbrainz']::text[]) loop
  candidate:=mizizi_private.recording_registry_provider_link_candidate_v1(b.job_id,p_policy,provider);
  if candidate->>'status'='eligible' then
   issued:=mizizi_private.issue_recording_registry_provider_link_grant_v1(b.job_id,p_policy,provider);
   if issued->>'status'='authorized' then
    effect:=issued->>'effect_key';
    insert into mizizi_private.recording_registry_execution_decisions_v1(
     research_grant_id,job_id,recording_id,determination_event_id,determination_revision,
     action_key,provider_key,provider_track_id,target_track_id,evidence_id,evidence_fingerprint,
     effect_key,status,reason_code,reason,proposed_value,execution_grant_id,execution_attempt
    ) values(p_grant,b.job_id,b.recording_id,(issued->>'determination_event_id')::uuid,
     (issued->>'determination_revision')::integer,'provider_link',issued#>>'{claim_payload,provider}',
     issued#>>'{claim_payload,provider_object_id}',(issued->>'track_id')::uuid,
     (issued->>'evidence_id')::uuid,issued->>'evidence_fingerprint',effect,'authorized','exact_plan_authorized',
     'Exact provider identity plan issued under the separate Registry capability.',
     jsonb_build_object('provider',issued#>>'{claim_payload,provider}','providerTrackId',issued#>>'{claim_payload,provider_object_id}'),
     (issued->>'execution_grant_id')::uuid,coalesce((issued->>'execution_attempt')::integer,1))
    on conflict(research_grant_id,job_id,action_key,effect_key) do update set
     status='authorized',reason_code='exact_plan_authorized',
     reason='Exact provider identity plan issued under the separate Registry capability.',
     execution_grant_id=excluded.execution_grant_id,execution_attempt=excluded.execution_attempt,
     operation_id=null,canonical_write_event_id=null,updated_at=now();
   elsif issued->>'status'='replay' then
    effect:=issued->>'effect_key';
    update mizizi_private.recording_registry_execution_decisions_v1 d set
     execution_grant_id=(issued->>'execution_grant_id')::uuid,
     execution_attempt=coalesce((issued->>'execution_attempt')::integer,1),
     operation_id=(issued->>'operation_id')::uuid,
     status=case
      when issued->>'operation_status'='succeeded' and issued->>'verifier_status'='passed' then 'verified'
      when issued->>'operation_status'='succeeded' then 'succeeded'
      when issued->>'operation_status'='rejected' then 'conflict'
      when issued->>'operation_status'='failed' then 'failed'
      else 'authorized' end,
     reason_code=case
      when issued->>'operation_status'='succeeded' and issued->>'verifier_status'='passed' then 'verified_replay'
      when issued->>'operation_status'='succeeded' then 'verification_pending_replay'
      when issued->>'operation_status'='rejected' then 'rejected_operation_replay'
      when issued->>'operation_status'='failed' then 'failed_operation_replay'
      else 'operation_replay' end,
     reason='Existing exact-effect Registry operation was re-read for idempotent replay.',
     canonical_write_event_id=(select oe.canonical_write_event_id
      from platform_private.registry_operation_write_events oe
      where oe.operation_id=(issued->>'operation_id')::uuid
      order by oe.canonical_write_event_id limit 1),
     updated_at=now()
    where d.research_grant_id=p_grant and d.job_id=b.job_id
     and d.action_key='provider_link' and d.effect_key=effect;
    result:=result||jsonb_build_array(issued);
    continue;
   elsif issued->>'status'='reused' then
    effect:=coalesce(issued->>'effect_key',encode(extensions.digest((b.recording_id::text||E'\n'||
     coalesce(issued->>'reason_code','provider_identity_already_recorded')),'sha256'),'hex'));
    insert into mizizi_private.recording_registry_execution_decisions_v1(
     research_grant_id,job_id,recording_id,determination_event_id,determination_revision,
     action_key,provider_key,provider_track_id,target_track_id,evidence_id,evidence_fingerprint,
     effect_key,status,reason_code,reason
    ) values(p_grant,b.job_id,b.recording_id,(issued->>'determination_event_id')::uuid,
     (issued->>'determination_revision')::integer,'provider_link',issued#>>'{claim_payload,provider}',
     issued#>>'{claim_payload,provider_object_id}',null,(issued->>'evidence_id')::uuid,
     issued->>'evidence_fingerprint',effect,'reused',issued->>'reason_code',
     'Provider identity already exists in canonical Registry state.')
    on conflict(research_grant_id,job_id,action_key,effect_key) do update set status='reused',
     reason_code=excluded.reason_code,reason=excluded.reason,updated_at=now();
   else
    effect:=coalesce(issued->>'effect_key',encode(extensions.digest((b.recording_id::text||E'\n'||
     coalesce(issued->>'reason_code','provider_link_held')),'sha256'),'hex'));
    insert into mizizi_private.recording_registry_execution_decisions_v1(
     research_grant_id,job_id,recording_id,determination_event_id,determination_revision,
     action_key,provider_key,provider_track_id,target_track_id,evidence_id,evidence_fingerprint,
     effect_key,status,reason_code,reason
    ) values(p_grant,b.job_id,b.recording_id,(issued->>'determination_event_id')::uuid,
     (issued->>'determination_revision')::integer,'provider_link',issued#>>'{claim_payload,provider}',
     issued#>>'{claim_payload,provider_object_id}',null,(issued->>'evidence_id')::uuid,
     issued->>'evidence_fingerprint',effect,'held',coalesce(issued->>'reason_code','provider_link_held'),
     'Provider-link plan held: '||coalesce(issued->>'reason_code','provider_link_held'))
    on conflict(research_grant_id,job_id,action_key,effect_key) do update set status='held',
     reason_code=excluded.reason_code,reason=excluded.reason,updated_at=now();
   end if;
   result:=result||jsonb_build_array(issued);
  elsif candidate->>'status'='held' and candidate->>'reason_code'='no_unique_verified_provider_identity' then
   continue;
  elsif candidate->>'status'='reused' then
   effect:=encode(extensions.digest((b.recording_id::text||E'\n'||(candidate->>'reason_code')),'sha256'),'hex');
   insert into mizizi_private.recording_registry_execution_decisions_v1(
    research_grant_id,job_id,recording_id,determination_event_id,determination_revision,
    action_key,effect_key,status,reason_code,reason
   ) values(p_grant,b.job_id,b.recording_id,
    (select (x->>'determinationEventId')::uuid from jsonb_array_elements((select targets from mizizi_private.recording_research_grants_v1 where id=p_grant)) x where x->>'recordingId'=b.recording_id::text limit 1),
    (select (x->>'determinationRevision')::integer from jsonb_array_elements((select targets from mizizi_private.recording_research_grants_v1 where id=p_grant)) x where x->>'recordingId'=b.recording_id::text limit 1),
    'provider_link',effect,'reused',candidate->>'reason_code','Provider identity already exists in canonical Registry state.')
   on conflict(research_grant_id,job_id,action_key,effect_key) do update set status='reused',reason_code=excluded.reason_code,updated_at=now();
   result:=result||jsonb_build_array(candidate);
  else
   effect:=encode(extensions.digest((b.recording_id::text||E'\n'||coalesce(candidate->>'reason_code','candidate_missing')),'sha256'),'hex');
   insert into mizizi_private.recording_registry_execution_decisions_v1(
    research_grant_id,job_id,recording_id,determination_event_id,determination_revision,
    action_key,effect_key,status,reason_code,reason
   ) values(p_grant,b.job_id,b.recording_id,
    (select (x->>'determinationEventId')::uuid from jsonb_array_elements((select targets from mizizi_private.recording_research_grants_v1 where id=p_grant)) x where x->>'recordingId'=b.recording_id::text limit 1),
    (select (x->>'determinationRevision')::integer from jsonb_array_elements((select targets from mizizi_private.recording_research_grants_v1 where id=p_grant)) x where x->>'recordingId'=b.recording_id::text limit 1),
    'provider_link',effect,'held',coalesce(candidate->>'reason_code','candidate_missing'),
    'Provider-link plan held: '||coalesce(candidate->>'reason_code','candidate_missing'))
   on conflict(research_grant_id,job_id,action_key,effect_key) do update set status='held',reason_code=excluded.reason_code,reason=excluded.reason,updated_at=now();
   result:=result||jsonb_build_array(candidate);
  end if;
  end loop;
 end loop;
 return result;
end
$$;
revoke all on function mizizi_private.plan_recording_grant_registry_provider_links_v1(uuid,text)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.plan_recording_grant_registry_provider_links_v1(uuid,text)
 to mizizi_worker_a,mizizi_worker_b;



-- B/F: append-only Charts binding and draft-only identity creation.
do $preflight$
begin
  if to_regclass('mizizi_private.recording_registry_execution_decisions_v1') is null
     or to_regclass('mizizi_private.recording_research_grants_v1') is null
     or to_regclass('mizizi_private.recording_research_grant_jobs_v1') is null
     or to_regclass('platform_private.charts2_recording_determination_events_v1') is null
     or to_regclass('platform_private.registry_execution_grants') is null
     or to_regclass('platform_private.registry_execution_grant_targets') is null
     or to_regclass('platform_private.registry_mutation_operations') is null
     or to_regclass('platform_private.registry_operation_types') is null
     or to_regclass('platform_private.system_actor_capability_grants') is null
     or to_regclass('public.registry_tracks') is null
     or to_regclass('public.registry_releases') is null
     or to_regclass('public.registry_track_artists') is null
     or to_regclass('public.registry_release_artists') is null
     or to_regprocedure('public.admin_issue_mizizi_recording_registry_execution_capability_v1(uuid,text[],timestamp with time zone,text)') is null
     or to_regprocedure('public.admin_revoke_mizizi_recording_registry_execution_capability_v1(uuid,text)') is null
     or to_regprocedure('platform_private.begin_registry_mutation_operation(text,uuid)') is null
     or to_regprocedure('platform_private.registry_plan_fingerprint(jsonb)') is null
     or to_regprocedure('platform_private.registry_subject_state_fingerprint(text,uuid)') is null
     or to_regprocedure('platform_private.registry_execution_target_set_fingerprint(uuid)') is null
     or to_regprocedure('platform_private.registry_track_creation_collision_state_v1(uuid,text,uuid,text)') is null
     or to_regprocedure('platform_private.registry_release_creation_collision_state_v1(uuid,text,uuid,text)') is null
     or to_regprocedure('platform_private.registry_identity_creation_collision_fingerprint_v1(jsonb)') is null
     or to_regprocedure('platform_private.registry_identity_normalize_text_v1(text)') is null
     or to_regprocedure('platform_private.registry_identity_comparison_key_v1(text)') is null
     or to_regprocedure('platform_private.registry_track_creation_slug_v1(text,uuid)') is null
     or to_regprocedure('platform_private.registry_release_creation_slug_v1(text,uuid)') is null
     or to_regprocedure('platform_private.registry_discography_deterministic_uuid_v1(text,text)') is null
     or to_regprocedure('mizizi_private.recording_enrichment_subject_v1(uuid,text)') is null
     or to_regprocedure('mizizi_private.recording_enrichment_assessment_v1(uuid,text)') is null
     or to_regprocedure('mizizi_private.recording_research_receipts_v1(jsonb)') is null
     or to_regprocedure('mizizi_private.recording_research_grant_job_v1(uuid,boolean)') is null
     or to_regprocedure('mizizi_private.recording_research_grant_dimension_v1(uuid,text)') is null
     or to_regprocedure('mizizi_private.recording_isrc_decision_current_v1(jsonb,uuid)') is null
     or to_regprocedure('mizizi_private.is_recording_worker_login_v1()') is null
  then raise exception 'STOP: required Recording, Charts and Registry authority is missing'; end if;
  if exists(select 1 from platform_private.registry_operation_types
    where operation_key in ('registry.track.recording_research_link',
      'registry.track.recording_research_create','registry.release.recording_research_create')
      and operation_version=1)
     or to_regclass('mizizi_private.recording_registry_determination_receipts_v1') is not null
  then raise exception 'STOP: Pass 3 B/F adapter already exists; inspect before reuse'; end if;
end
$preflight$;

-- The determination table's actor_id is UUID-only. Keep a durable private mapping
-- from the synthetic machine principal ID to its actual System Actor key; public
-- Charts snapshots already strip actor_id, while this private receipt preserves
-- the machine principal and grant without attributing the write to a human.
create table mizizi_private.recording_registry_machine_principals_v1(
  actor_key text primary key references platform_private.system_actors(actor_key) on update restrict on delete restrict,
  actor_id uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now(),
  check(actor_key ~ '^[a-z][a-z0-9_.:-]{1,99}$')
);
insert into mizizi_private.recording_registry_machine_principals_v1(actor_key)
values('mizizi');
create function mizizi_private.reject_recording_registry_identity_receipt_mutation_v1()
returns trigger language plpgsql set search_path=pg_catalog as $$
begin
  raise exception using errcode='55000',message='Recording Registry machine identity receipts are immutable';
end $$;
create trigger recording_registry_machine_principals_immutable_v1
before update or delete on mizizi_private.recording_registry_machine_principals_v1
for each row execute function mizizi_private.reject_recording_registry_identity_receipt_mutation_v1();
create trigger recording_registry_machine_principals_no_truncate_v1
before truncate on mizizi_private.recording_registry_machine_principals_v1
for each statement execute function mizizi_private.reject_recording_registry_identity_receipt_mutation_v1();
revoke all on function mizizi_private.reject_recording_registry_identity_receipt_mutation_v1()
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;
revoke all on mizizi_private.recording_registry_machine_principals_v1
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;

create table mizizi_private.recording_registry_determination_receipts_v1(
  id uuid primary key default gen_random_uuid(),
  operation_id uuid not null unique references platform_private.registry_mutation_operations(id) on delete restrict,
  execution_grant_id uuid not null unique references platform_private.registry_execution_grants(id) on delete restrict,
  determination_event_id uuid not null unique references platform_private.charts2_recording_determination_events_v1(id) on delete restrict,
  research_grant_id uuid not null references mizizi_private.recording_research_grants_v1(id) on delete restrict,
  job_id uuid not null references platform_private.jobs(id) on delete restrict,
  recording_id uuid not null,
  target_track_id uuid not null references public.registry_tracks(id) on delete restrict,
  source_evidence_id uuid not null references platform_private.registry_evidence_assertions(id) on delete restrict,
  source_evidence_fingerprint text not null check(source_evidence_fingerprint ~ '^[0-9a-f]{64}$'),
  actor_key text not null references platform_private.system_actors(actor_key) on update restrict on delete restrict,
  actor_id uuid not null references mizizi_private.recording_registry_machine_principals_v1(actor_id) on delete restrict,
  created_at timestamptz not null default now()
);
alter table mizizi_private.recording_registry_determination_receipts_v1 enable row level security;
create trigger recording_registry_determination_receipts_immutable_v1
before update or delete on mizizi_private.recording_registry_determination_receipts_v1
for each row execute function mizizi_private.reject_recording_registry_identity_receipt_mutation_v1();
create trigger recording_registry_determination_receipts_no_truncate_v1
before truncate on mizizi_private.recording_registry_determination_receipts_v1
for each statement execute function mizizi_private.reject_recording_registry_identity_receipt_mutation_v1();
revoke all on mizizi_private.recording_registry_determination_receipts_v1
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;

create table mizizi_private.recording_registry_determination_correction_receipts_v1(
 id uuid primary key default gen_random_uuid(),
 operation_id uuid not null references platform_private.registry_mutation_operations(id) on delete restrict,
 original_determination_event_id uuid not null references platform_private.charts2_recording_determination_events_v1(id) on delete restrict,
 correction_determination_event_id uuid not null unique references platform_private.charts2_recording_determination_events_v1(id) on delete restrict,
 reason text not null,
 actor_key text not null references platform_private.system_actors(actor_key) on update restrict on delete restrict,
 created_at timestamptz not null default now(),
 unique(operation_id,original_determination_event_id)
);
alter table mizizi_private.recording_registry_determination_correction_receipts_v1 enable row level security;
create trigger recording_registry_determination_corrections_immutable_v1
before update or delete on mizizi_private.recording_registry_determination_correction_receipts_v1
for each row execute function mizizi_private.reject_recording_registry_identity_receipt_mutation_v1();
create trigger recording_registry_determination_corrections_no_truncate_v1
before truncate on mizizi_private.recording_registry_determination_correction_receipts_v1
for each statement execute function mizizi_private.reject_recording_registry_identity_receipt_mutation_v1();
revoke all on mizizi_private.recording_registry_determination_correction_receipts_v1
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;

insert into platform_private.registry_operation_types(
  operation_key,operation_version,capability_key,risk_class,allowed_subject_types,
  requires_existing_target,max_targets,max_rows_ceiling,max_grant_ttl_seconds,
  requires_human_approval,requires_verifier,enabled,description
) values
 ('registry.track.recording_research_link',1,'admit_recording_registry_execution','high',array['track']::text[],
  true,1,1,300,false,true,false,
  'Append one current Charts Recording determination binding to one exact active Registry Track from scoped verified Recording research.'),
 ('registry.track.recording_research_create',1,'admit_recording_registry_execution','high',array['track']::text[],
  false,1,1,300,false,true,false,
  'Create one exact evidence-bound draft Registry Track from scoped verified Recording research; activation is separate.'),
 ('registry.release.recording_research_create',1,'admit_recording_registry_execution','high',array['release']::text[],
  false,1,1,300,false,true,false,
  'Create one exact evidence-bound draft Registry Release from scoped verified Recording research; relationships are separate.');

-- Authority is issued and revoked only through the generic Admin API. B/F
-- use their own canonical readback and guarded correction functions. Their
-- operation types stay disabled until positive and negative replay passes.

create function mizizi_private.recording_registry_release_collision_state_v1(
  p_future_release_id uuid,p_title text,p_artist_id uuid,p_upc text
) returns jsonb language sql stable security definer
set search_path=pg_catalog,public,platform_private as $$
  select platform_private.registry_release_creation_collision_state_v1(
      p_future_release_id,p_title,p_artist_id,p_upc)
    || coalesce((
      select jsonb_agg(jsonb_build_object('registry_entity_id',r.id::text,
          'reason','same_title_without_artist_credit') order by r.id)
      from public.registry_releases r
      where platform_private.registry_identity_comparison_key_v1(r.title)=
            platform_private.registry_identity_comparison_key_v1(p_title)
        and not exists(select 1 from public.registry_release_artists ra where ra.release_id=r.id)
    ),'[]'::jsonb)
$$;
revoke all on function mizizi_private.recording_registry_release_collision_state_v1(uuid,text,uuid,text)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.recording_registry_release_collision_state_v1(uuid,text,uuid,text)
 to mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.recording_registry_track_collision_state_v1(
  p_future_track_id uuid,p_title text,p_artist_id uuid,p_isrc text
) returns jsonb language sql stable security definer
set search_path=pg_catalog,public,platform_private as $$
  select platform_private.registry_track_creation_collision_state_v1(
      p_future_track_id,p_title,p_artist_id,p_isrc)
    || coalesce((
      select jsonb_agg(jsonb_build_object('registry_entity_id',t.id::text,
          'reason','same_title_without_artist_credit') order by t.id)
      from public.registry_tracks t
      where platform_private.registry_identity_comparison_key_v1(t.title)=
            platform_private.registry_identity_comparison_key_v1(p_title)
        and not exists(select 1 from public.registry_track_artists ta where ta.track_id=t.id)
    ),'[]'::jsonb)
$$;
revoke all on function mizizi_private.recording_registry_track_collision_state_v1(uuid,text,uuid,text)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.recording_registry_track_collision_state_v1(uuid,text,uuid,text)
 to mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.recording_registry_identity_candidate_v1(
  p_job uuid,p_policy text,p_operation_key text
) returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public,platform_private,mizizi_private,extensions as $$
declare s jsonb; a jsonb; d platform_private.charts2_recording_determination_events_v1%rowtype;
  isrc_e platform_private.registry_evidence_assertions%rowtype; e record; artist_ids uuid[]; track_ids uuid[];
  release_ids uuid[]; evidence_count integer:=0; title text; artist_name text; code text; upc text;
  artist_id uuid; target_id uuid; normal_title text; slug text; collision jsonb; effect text;
  receipt_snapshot jsonb; evidence_refs jsonb; pkey text; source_ref text;
begin
  if mizizi_private.is_recording_worker_login_v1() is not true
     or p_operation_key not in('registry.track.recording_research_link',
       'registry.track.recording_research_create','registry.release.recording_research_create')
  then raise exception using errcode='42501',message='Restricted Recording worker and supported operation required'; end if;
  s:=mizizi_private.recording_enrichment_subject_v1(p_job,p_policy);
  a:=mizizi_private.recording_enrichment_assessment_v1(p_job,p_policy);
  if s is null or a is null or not mizizi_private.recording_research_grant_job_v1(p_job,true)
  then return jsonb_build_object('status','held','reason_code','stale_research_scope'); end if;
  if not mizizi_private.recording_research_grant_dimension_v1(p_job,'registry')
     or not mizizi_private.recording_research_grant_dimension_v1(p_job,'identity')
  then return jsonb_build_object('status','held','reason_code','recording_registry_scope_missing'); end if;
  select * into d from platform_private.charts2_current_determinations_v1()
   where recording_id=(s->>'recordingId')::uuid and state='confirmed';
  if not found or d.id::text is distinct from s->>'determinationEventId'
     or d.revision<>(s->>'determinationRevision')::integer
  then return jsonb_build_object('status','held','reason_code','stale_determination'); end if;
  title:=nullif(btrim(s->>'title'),''); artist_name:=nullif(btrim(s->>'artist'),'');
  if title is null or artist_name is null then return jsonb_build_object('status','held','reason_code','identity_facts_missing'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('receipt_id',r.id,'original_sha256',r.original_sha256)
    order by r.source_key),'[]'::jsonb) into receipt_snapshot
  from(select distinct on(source_key) id,source_key,original_sha256 from platform_private.charts2_capture_receipts_v1
    order by source_key,created_at desc,id desc) r;

  if p_operation_key in('registry.track.recording_research_link','registry.track.recording_research_create') then
    if not mizizi_private.recording_research_grant_dimension_v1(p_job,'isrc')
    then return jsonb_build_object('status','held','reason_code','isrc_scope_missing'); end if;
    select * into isrc_e from platform_private.registry_evidence_assertions e
     where e.id=(a->>'isrc_decision_id')::uuid and e.subject_type='recording'
      and e.subject_id=(s->>'recordingId')::uuid and e.claim_key='registry.recording.isrc.admission'
      and e.trust_class='INTERNAL_FACT' and e.recorded_by_principal_key='system:mizizi';
    if not found or not mizizi_private.recording_isrc_decision_current_v1(s,isrc_e.id)
    then return jsonb_build_object('status','held','reason_code','current_isrc_decision_missing'); end if;
    code:=upper(btrim(isrc_e.claim_payload#>>'{assessment,isrc}'));
    if code !~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$'
    then return jsonb_build_object('status','held','reason_code','canonical_isrc_missing'); end if;
    if p_operation_key='registry.track.recording_research_link' then
      if d.canonical_track_id is not null then
        if exists(select 1 from public.registry_tracks t where t.id=d.canonical_track_id and t.status='active')
        then return jsonb_build_object('status','reused','reason_code','recording_already_linked','track_id',d.canonical_track_id); end if;
        return jsonb_build_object('status','held','reason_code','existing_recording_target_not_active');
      end if;
      if jsonb_typeof(a#>'{facts,identity,title,evidence}') is distinct from 'array'
         or jsonb_typeof(a#>'{facts,identity,artist,evidence}') is distinct from 'array'
      then return jsonb_build_object('status','held','reason_code','corroborated_identity_evidence_missing'); end if;
      for e in select r.* from mizizi_private.recording_research_receipts_v1(s) r
       where r.claim_key='registry.recording.research' and r.source_kind='provider_api'
        and r.recorded_by_principal_key='system:mizizi' and r.claim_payload->>'standing'='candidate'
        and r.claim_payload->>'case_revision'=s->>'caseRevision' and r.claim_payload->>'territory'='KE'
        and upper(btrim(r.claim_payload#>>'{observation,isrc}'))=code
        and platform_private.registry_identity_comparison_key_v1(r.claim_payload#>>'{observation,title}')=
            platform_private.registry_identity_comparison_key_v1(title)
        and platform_private.registry_identity_comparison_key_v1(r.claim_payload#>>'{observation,artist}')=
            platform_private.registry_identity_comparison_key_v1(artist_name)
        and exists(select 1 from jsonb_array_elements(a#>'{facts,identity,title,evidence}') q
          where q->>'id'=r.id::text and q->>'fingerprint'=r.assertion_fingerprint)
        and exists(select 1 from jsonb_array_elements(a#>'{facts,identity,artist,evidence}') q
          where q->>'id'=r.id::text and q->>'fingerprint'=r.assertion_fingerprint)
        and not exists(select 1 from platform_private.registry_evidence_assertions x
          where x.subject_type='recording' and x.subject_id=(s->>'recordingId')::uuid
           and x.claim_key='registry.recording.evidence_legitimacy' and x.claim_payload->>'evidence_id'=r.id::text
           and x.claim_payload->>'decision'='reject_evidence')
        and not exists(select 1 from platform_private.registry_evidence_assertions x
          where x.subject_type='recording' and x.subject_id=(s->>'recordingId')::uuid
           and x.claim_key='registry.recording.research_review' and x.claim_payload->>'evidence_id'=r.id::text
           and x.claim_payload->>'decision'='revoke_source')
      loop evidence_count:=evidence_count+1; source_ref:=e.source_ref; end loop;
      if evidence_count=0 then return jsonb_build_object('status','held','reason_code','no_current_exact_identity_receipt'); end if;
      if evidence_count>1 then return jsonb_build_object('status','held','reason_code','multiple_current_exact_identity_receipts','candidate_count',evidence_count); end if;
      select array_agg(distinct t.id order by t.id) into track_ids
      from public.registry_tracks t
      join public.registry_track_artists c on c.track_id=t.id and c.status='active' and c.is_primary
      join public.registry_artists ar on ar.id=c.artist_id and ar.status='active'
      where t.status='active' and upper(btrim(t.isrc))=code
       and platform_private.registry_identity_comparison_key_v1(t.title)=platform_private.registry_identity_comparison_key_v1(title)
       and platform_private.registry_identity_comparison_key_v1(ar.display_name)=platform_private.registry_identity_comparison_key_v1(artist_name);
      if coalesce(cardinality(track_ids),0)=0 then return jsonb_build_object('status','held','reason_code','no_exact_active_registry_track'); end if;
      if cardinality(track_ids)<>1 then return jsonb_build_object('status','held','reason_code','ambiguous_active_registry_tracks','candidate_count',cardinality(track_ids)); end if;
      if exists(select 1 from public.registry_track_provider_links l where l.provider_key=e.claim_payload->>'provider'
        and l.provider_track_id=e.claim_payload->>'provider_object_id' and l.match_status='matched' and l.track_id<>track_ids[1])
      then return jsonb_build_object('status','held','reason_code','provider_identity_bound_to_other_track'); end if;
      target_id:=track_ids[1];
      if source_ref !~ '^https://[A-Za-z0-9][A-Za-z0-9.-]*[.][A-Za-z]{2,}([/?#][^[:space:]@]*)?$'
      then return jsonb_build_object('status','held','reason_code','verified_evidence_url_missing'); end if;
      if platform_private.registry_subject_state_fingerprint('track',target_id) is null
      then return jsonb_build_object('status','held','reason_code','track_state_fingerprint_unavailable'); end if;
      effect:=encode(extensions.digest(jsonb_build_object('operation',p_operation_key,'grant',s->>'grantId',
        'job',p_job,'recording',s->>'recordingId','determination',d.id,'revision',d.revision,
        'track',target_id,'evidence',e.id,'fingerprint',e.assertion_fingerprint,'isrc_evidence',isrc_e.id,
        'policy',s->>'policySha')::text,'sha256'),'hex');
      return jsonb_build_object('status','eligible','operation_key',p_operation_key,'action_key',p_operation_key,
        'research_grant_id',s->>'grantId','job_id',p_job,'recording_id',s->>'recordingId','case_id',s->>'caseId',
        'workspace_id',s->>'workspaceId','case_revision',s->'caseRevision','determination_event_id',d.id,
        'determination_revision',d.revision,'target_track_id',target_id,'evidence_id',e.id,
        'evidence_fingerprint',e.assertion_fingerprint,'evidence_source_ref',source_ref,'evidence_claim_payload',e.claim_payload,
        'isrc_evidence_id',isrc_e.id,'isrc_evidence_fingerprint',isrc_e.assertion_fingerprint,'isrc',code,
        'title',title,'artist_name',artist_name,'expected_receipts',receipt_snapshot,
        'expected_track_state_fingerprint',platform_private.registry_subject_state_fingerprint('track',target_id),
        'policy_sha',s->>'policySha','effect_key',effect);
    end if;

    if p_operation_key='registry.track.recording_research_create' then
      if d.canonical_track_id is not null then return jsonb_build_object('status','held','reason_code','recording_already_linked'); end if;
      if jsonb_typeof(a#>'{facts,identity,title,evidence}') is distinct from 'array'
         or coalesce(case when jsonb_typeof(a#>'{facts,identity,title,evidence}')='array'
           then jsonb_array_length(a#>'{facts,identity,title,evidence}') end,0)=0
         or jsonb_typeof(a#>'{facts,identity,artist,evidence}') is distinct from 'array'
         or coalesce(case when jsonb_typeof(a#>'{facts,identity,artist,evidence}')='array'
           then jsonb_array_length(a#>'{facts,identity,artist,evidence}') end,0)=0
      then return jsonb_build_object('status','held','reason_code','track_identity_evidence_missing'); end if;
      select array_agg(ar.id order by ar.id) into artist_ids from public.registry_artists ar
       where ar.status='active' and platform_private.registry_identity_comparison_key_v1(ar.display_name)=
        platform_private.registry_identity_comparison_key_v1(artist_name);
      if coalesce(cardinality(artist_ids),0)<>1 then return jsonb_build_object('status','held',
        'reason_code',case when coalesce(cardinality(artist_ids),0)=0 then 'active_artist_not_resolved' else 'active_artist_ambiguous' end); end if;
      artist_id:=artist_ids[1]; normal_title:=platform_private.registry_identity_normalize_text_v1(title);
      slug:=platform_private.registry_track_creation_slug_v1(title,artist_id);
      evidence_refs:=coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'fingerprint',r.assertion_fingerprint) order by r.id)
        from mizizi_private.recording_research_receipts_v1(s) r
        where (exists(select 1 from jsonb_array_elements(a#>'{facts,identity,title,evidence}') q
          where q->>'id'=r.id::text and q->>'fingerprint'=r.assertion_fingerprint)
          or exists(select 1 from jsonb_array_elements(a#>'{facts,identity,artist,evidence}') q
          where q->>'id'=r.id::text and q->>'fingerprint'=r.assertion_fingerprint))), '[]'::jsonb)
        || jsonb_build_array(jsonb_build_object('id',isrc_e.id,'fingerprint',isrc_e.assertion_fingerprint));
      if jsonb_array_length(evidence_refs)<2 then return jsonb_build_object('status','held','reason_code','track_identity_evidence_incomplete'); end if;
      effect:=encode(extensions.digest(jsonb_build_object('operation',p_operation_key,'grant',s->>'grantId',
        'job',p_job,'recording',s->>'recordingId','determination',d.id,'revision',d.revision,
        'title',title,'artist',artist_id,'isrc',code,'evidence',evidence_refs,'policy',s->>'policySha')::text,'sha256'),'hex');
      target_id:=platform_private.registry_discography_deterministic_uuid_v1(p_operation_key,effect);
      collision:=mizizi_private.recording_registry_track_collision_state_v1(target_id,title,artist_id,code);
      if collision<>'[]'::jsonb then return jsonb_build_object('status','held','reason_code','track_identity_collision','collisions',collision); end if;
      return jsonb_build_object('status','eligible','operation_key',p_operation_key,'action_key',p_operation_key,
        'research_grant_id',s->>'grantId','job_id',p_job,'recording_id',s->>'recordingId','case_id',s->>'caseId',
        'workspace_id',s->>'workspaceId','case_revision',s->'caseRevision','determination_event_id',d.id,
        'determination_revision',d.revision,'target_track_id',target_id,'title',title,'normalized_title',normal_title,
        'slug',slug,'isrc',code,'identity_artist_id',artist_id,'evidence_refs',evidence_refs,
        'collision_state_fingerprint',platform_private.registry_identity_creation_collision_fingerprint_v1(collision),
        'policy_sha',s->>'policySha','effect_key',effect);
    end if;
  end if;

  if p_operation_key='registry.release.recording_research_create' then
    if not mizizi_private.recording_research_grant_dimension_v1(p_job,'release')
    then return jsonb_build_object('status','held','reason_code','release_scope_missing'); end if;
    title:=nullif(btrim(a#>>'{facts,release,releaseTitle,value}'),'');
    upc:=nullif(btrim(a#>>'{facts,release,releaseUpc,value}'),'');
    if title is null or upc is null or upc !~ '^[0-9]{8,14}$'
    then return jsonb_build_object('status','held','reason_code','verified_release_title_and_upc_required'); end if;
    if jsonb_typeof(a#>'{facts,release,releaseTitle,evidence}') is distinct from 'array'
       or coalesce(case when jsonb_typeof(a#>'{facts,release,releaseTitle,evidence}')='array'
         then jsonb_array_length(a#>'{facts,release,releaseTitle,evidence}') end,0)=0
       or jsonb_typeof(a#>'{facts,release,releaseUpc,evidence}') is distinct from 'array'
       or coalesce(case when jsonb_typeof(a#>'{facts,release,releaseUpc,evidence}')='array'
         then jsonb_array_length(a#>'{facts,release,releaseUpc,evidence}') end,0)=0
       or jsonb_typeof(a#>'{facts,identity,artist,evidence}') is distinct from 'array'
       or coalesce(case when jsonb_typeof(a#>'{facts,identity,artist,evidence}')='array'
         then jsonb_array_length(a#>'{facts,identity,artist,evidence}') end,0)=0
    then return jsonb_build_object('status','held','reason_code','release_identity_evidence_missing'); end if;
    select array_agg(ar.id order by ar.id) into artist_ids from public.registry_artists ar
     where ar.status='active' and platform_private.registry_identity_comparison_key_v1(ar.display_name)=
      platform_private.registry_identity_comparison_key_v1(artist_name);
    if coalesce(cardinality(artist_ids),0)<>1 then return jsonb_build_object('status','held',
      'reason_code',case when coalesce(cardinality(artist_ids),0)=0 then 'active_artist_not_resolved' else 'active_artist_ambiguous' end); end if;
    artist_id:=artist_ids[1]; normal_title:=platform_private.registry_identity_normalize_text_v1(title);
    slug:=platform_private.registry_release_creation_slug_v1(title,artist_id);
    evidence_refs:=coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'fingerprint',r.assertion_fingerprint) order by r.id)
      from mizizi_private.recording_research_receipts_v1(s) r
      where (exists(select 1 from jsonb_array_elements(a#>'{facts,release,releaseTitle,evidence}') q
        where q->>'id'=r.id::text and q->>'fingerprint'=r.assertion_fingerprint)
        or exists(select 1 from jsonb_array_elements(a#>'{facts,release,releaseUpc,evidence}') q
        where q->>'id'=r.id::text and q->>'fingerprint'=r.assertion_fingerprint)
        or exists(select 1 from jsonb_array_elements(a#>'{facts,identity,artist,evidence}') q
        where q->>'id'=r.id::text and q->>'fingerprint'=r.assertion_fingerprint))), '[]'::jsonb);
    if jsonb_array_length(evidence_refs)<1 then return jsonb_build_object('status','held','reason_code','release_identity_evidence_incomplete'); end if;
    effect:=encode(extensions.digest(jsonb_build_object('operation',p_operation_key,'grant',s->>'grantId',
      'job',p_job,'recording',s->>'recordingId','determination',d.id,'revision',d.revision,
      'title',title,'artist',artist_id,'upc',upc,'evidence',evidence_refs,'policy',s->>'policySha')::text,'sha256'),'hex');
    target_id:=platform_private.registry_discography_deterministic_uuid_v1(p_operation_key,effect);
    collision:=mizizi_private.recording_registry_release_collision_state_v1(target_id,title,artist_id,upc);
    if collision<>'[]'::jsonb then return jsonb_build_object('status','held','reason_code','release_identity_collision','collisions',collision); end if;
    return jsonb_build_object('status','eligible','operation_key',p_operation_key,'action_key',p_operation_key,
      'research_grant_id',s->>'grantId','job_id',p_job,'recording_id',s->>'recordingId','case_id',s->>'caseId',
      'workspace_id',s->>'workspaceId','case_revision',s->'caseRevision','determination_event_id',d.id,
      'determination_revision',d.revision,'target_release_id',target_id,'title',title,'normalized_title',normal_title,
      'slug',slug,'upc',upc,'identity_artist_id',artist_id,'evidence_refs',evidence_refs,
      'collision_state_fingerprint',platform_private.registry_identity_creation_collision_fingerprint_v1(collision),
      'policy_sha',s->>'policySha','effect_key',effect);
  end if;
  return jsonb_build_object('status','held','reason_code','unsupported_operation');
end $$;
revoke all on function mizizi_private.recording_registry_identity_candidate_v1(uuid,text,text)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.recording_registry_identity_candidate_v1(uuid,text,text)
 to mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.recording_registry_identity_evidence_v1(
  p_subject_type text,p_subject_id uuid,p_operation_key text,p_candidate jsonb
) returns table(evidence_id uuid,evidence_fingerprint text)
language plpgsql security definer
set search_path=pg_catalog,platform_private,mizizi_private,extensions as $$
declare claim jsonb; source_ref text; source_fp text; assertion_fp text; eid uuid;
begin
  if mizizi_private.is_recording_worker_login_v1() is not true
     or p_subject_type not in('track','release') or p_subject_id is null
     or p_operation_key not in('registry.track.recording_research_create','registry.release.recording_research_create')
     or p_candidate->>'status'<>'eligible'
  then raise exception using errcode='42501',message='Exact worker identity evidence inputs are required'; end if;
  claim:=jsonb_build_object('contract','mizizi.recording.registry.identity.create.v1',
    'operation_key',p_operation_key,'research_grant_id',p_candidate->>'research_grant_id',
    'job_id',p_candidate->>'job_id','recording_id',p_candidate->>'recording_id',
    'case_id',p_candidate->>'case_id','workspace_id',p_candidate->>'workspace_id',
    'case_revision',p_candidate->'case_revision','determination_event_id',p_candidate->>'determination_event_id',
    'determination_revision',p_candidate->'determination_revision','policy_sha',p_candidate->>'policy_sha',
    'target_id',p_subject_id,'title',p_candidate->>'title',
    'identity_artist_id',p_candidate->>'identity_artist_id','isrc',p_candidate->>'isrc','upc',p_candidate->>'upc',
    'evidence_refs',p_candidate->'evidence_refs','effect_key',p_candidate->>'effect_key');
  source_ref:='mizizi-recording-research:'||p_candidate->>'research_grant_id'||':job:'||p_candidate->>'job_id';
  source_fp:=encode(extensions.digest(jsonb_build_object('claim',claim,'evidence_refs',p_candidate->'evidence_refs')::text,'sha256'),'hex');
  assertion_fp:=encode(extensions.digest(jsonb_build_object(
    'subject_type',p_subject_type,'subject_id',p_subject_id::text,
    'claim_key',case when p_subject_type='track' then 'registry.track.identity.create' else 'registry.release.identity.create' end,
    'claim_payload',claim,'trust_class','EXTERNAL_EVIDENCE','source_kind','recording_research',
    'source_ref',source_ref,'source_payload_fingerprint',source_fp,'recorded_by_principal_key','system:mizizi')::text,'sha256'),'hex');
  insert into platform_private.registry_evidence_assertions(
    subject_type,subject_id,claim_key,claim_payload,trust_class,source_kind,source_ref,
    source_payload_fingerprint,observed_at,recorded_by_principal_key,assertion_fingerprint
  ) values(p_subject_type,p_subject_id,
    case when p_subject_type='track' then 'registry.track.identity.create' else 'registry.release.identity.create' end,
    claim,'EXTERNAL_EVIDENCE','recording_research',source_ref,source_fp,now(),'system:mizizi',assertion_fp)
  on conflict(assertion_fingerprint) do nothing returning id into eid;
  if eid is null then select id into eid from platform_private.registry_evidence_assertions where assertion_fingerprint=assertion_fp; end if;
  return query select eid,assertion_fp;
end $$;
revoke all on function mizizi_private.recording_registry_identity_evidence_v1(text,uuid,text,jsonb)
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.issue_recording_registry_bf_grant_v1(
  p_job uuid,p_policy text,p_operation_key text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,platform_private,mizizi_private,extensions as $$
declare c jsonb; standing platform_private.system_actor_capability_grants%rowtype;
  g platform_private.registry_execution_grants%rowtype; plan jsonb; evidence_id uuid; evidence_fp text;
  target_id uuid; subject_type text; expected_fp text; target_fp text; plan_fp text; effect text; idem text;
  attempt integer:=1; gid uuid; issued timestamptz; expires timestamptz; source_e record;
begin
  if mizizi_private.is_recording_worker_login_v1() is not true then
    raise exception using errcode='42501',message='Restricted Recording worker required'; end if;
  c:=mizizi_private.recording_registry_identity_candidate_v1(p_job,p_policy,p_operation_key);
  if c->>'status'<>'eligible' then return c; end if;
  if not mizizi_private.recording_research_grant_job_v1(p_job,true)
  then return c||jsonb_build_object('status','held','reason_code','research_grant_inactive'); end if;
  select * into standing from platform_private.system_actor_capability_grants sg
   where sg.actor_key='mizizi' and sg.capability_key='admit_recording_registry_execution'
    and sg.status='active' and sg.valid_from<=now() and sg.expires_at>now()
    and sg.scope->'operation_keys' ? p_operation_key
    and sg.scope @> jsonb_build_object('operation_version',1,'max_rows',1,'research_grant_id',c->>'research_grant_id')
   order by sg.created_at desc limit 1;
  if not found then return c||jsonb_build_object('status','held','reason_code','recording_registry_capability_not_active'); end if;
  if not exists(select 1 from platform_private.registry_operation_types o where o.operation_key=p_operation_key
      and o.operation_version=1 and o.capability_key='admit_recording_registry_execution'
      and o.allowed_subject_types=array[case when p_operation_key like 'registry.release.%' then 'release' else 'track' end]::text[]
      and o.max_targets=1 and o.max_rows_ceiling=1 and o.max_grant_ttl_seconds=300
      and not o.requires_human_approval and o.requires_verifier and o.enabled
      and to_regprocedure('mizizi_private.verify_recording_registry_bf_v1(uuid)') is not null
      and to_regprocedure('mizizi_private.correct_recording_registry_bf_v1(uuid)') is not null)
  then return c||jsonb_build_object('status','held','reason_code','operation_disabled_or_malformed'); end if;
  effect:=c->>'effect_key';
  if effect is null or effect !~ '^[0-9a-f]{64}$' then raise exception using errcode='23514',message='Stable effect key is required'; end if;
  subject_type:=case when p_operation_key like 'registry.release.%' then 'release' else 'track' end;
  target_id:=case when subject_type='release' then (c->>'target_release_id')::uuid
    else coalesce((c->>'target_track_id')::uuid,
      platform_private.registry_discography_deterministic_uuid_v1(p_operation_key,effect)) end;
  expected_fp:=case when p_operation_key='registry.track.recording_research_link'
    then c->>'expected_track_state_fingerprint' else null end;
  if p_operation_key='registry.track.recording_research_link' then
    select id,assertion_fingerprint into evidence_id,evidence_fp from platform_private.registry_evidence_assertions
     where id=(c->>'evidence_id')::uuid;
  else
    select e.evidence_id,e.evidence_fingerprint into evidence_id,evidence_fp
    from mizizi_private.recording_registry_identity_evidence_v1(subject_type,target_id,p_operation_key,c) e;
  end if;
  if evidence_id is null or evidence_fp is null then return c||jsonb_build_object('status','held','reason_code','immutable_evidence_unavailable'); end if;
  if p_operation_key='registry.track.recording_research_link' then
    plan:=jsonb_build_object('operation_key',p_operation_key,'operation_version',1,
      'research_grant_id',c->>'research_grant_id','job_id',p_job,'recording_id',c->>'recording_id',
      'case_id',c->>'case_id','workspace_id',c->>'workspace_id','case_revision',c->'case_revision',
      'determination_event_id',c->>'determination_event_id','determination_revision',c->'determination_revision',
      'track_id',target_id,'evidence_assertion_id',evidence_id,'evidence_assertion_fingerprint',evidence_fp,
      'evidence_source_ref',c->>'evidence_source_ref','evidence_claim_payload',c->'evidence_claim_payload',
      'isrc_evidence_id',c->>'isrc_evidence_id','isrc_evidence_fingerprint',c->>'isrc_evidence_fingerprint',
      'expected_receipts',c->'expected_receipts','expected_track_state_fingerprint',expected_fp,
      'policy_sha',c->>'policy_sha','policy_payload',p_policy,'effect_key',effect,'policy_ruleset_version','mizizi-recording-track-link-v1');
  elsif subject_type='track' then
    plan:=jsonb_build_object('operation_key',p_operation_key,'operation_version',1,
      'research_grant_id',c->>'research_grant_id','job_id',p_job,'recording_id',c->>'recording_id',
      'case_id',c->>'case_id','workspace_id',c->>'workspace_id','case_revision',c->'case_revision',
      'determination_event_id',c->>'determination_event_id','determination_revision',c->'determination_revision',
      'track_id',target_id,'title',c->>'title','normalized_title',c->>'normalized_title','slug',c->>'slug','isrc',c->>'isrc',
      'identity_artist_id',c->>'identity_artist_id','collision_state_fingerprint',c->>'collision_state_fingerprint',
      'evidence_assertion_id',evidence_id,'evidence_assertion_fingerprint',evidence_fp,
      'evidence_refs',c->'evidence_refs','policy_sha',c->>'policy_sha','policy_payload',p_policy,'effect_key',effect,
      'trust_class','EXTERNAL_EVIDENCE','policy_ruleset_version','mizizi-recording-track-create-v1');
  else
    plan:=jsonb_build_object('operation_key',p_operation_key,'operation_version',1,
      'research_grant_id',c->>'research_grant_id','job_id',p_job,'recording_id',c->>'recording_id',
      'case_id',c->>'case_id','workspace_id',c->>'workspace_id','case_revision',c->'case_revision',
      'determination_event_id',c->>'determination_event_id','determination_revision',c->'determination_revision',
      'release_id',target_id,'title',c->>'title','normalized_title',c->>'normalized_title','slug',c->>'slug','upc',c->>'upc',
      'identity_artist_id',c->>'identity_artist_id','collision_state_fingerprint',c->>'collision_state_fingerprint',
      'evidence_assertion_id',evidence_id,'evidence_assertion_fingerprint',evidence_fp,
      'evidence_refs',c->'evidence_refs','policy_sha',c->>'policy_sha','policy_payload',p_policy,'effect_key',effect,
      'trust_class','EXTERNAL_EVIDENCE','policy_ruleset_version','mizizi-recording-release-create-v1');
  end if;
  expected_fp:=case when p_operation_key='registry.track.recording_research_link' then expected_fp else null end;
  target_fp:=encode(extensions.digest(jsonb_build_array(jsonb_build_object(
    'subject_type',subject_type,'subject_id',target_id::text,'expected_state_fingerprint',expected_fp))::text,'sha256'),'hex');
  perform pg_advisory_xact_lock(hashtextextended('mizizi-recording-bf:'||effect,0));
  idem:='mizizi-recording-bf:'||effect;
  select * into g from platform_private.registry_execution_grants x where x.actor_key='mizizi'
    and x.operation_key=p_operation_key and x.operation_version=1
    and left(x.idempotency_key,length(idem)+1)=idem||':' order by x.created_at desc,x.id desc limit 1 for update;
  if found then
    if g.target_set_fingerprint<>target_fp or (g.plan_payload-array['execution_attempt']::text[])<>plan
    then raise exception using errcode='23505',message='Recording B/F effect key is bound to a different exact plan'; end if;
    if exists(select 1 from platform_private.registry_mutation_operations x where x.execution_grant_id=g.id)
    then return c||jsonb_build_object('status','operation_exists','execution_grant_id',g.id,
      'operation_id',(select x.id from platform_private.registry_mutation_operations x where x.execution_grant_id=g.id),
      'operation_status',(select x.status from platform_private.registry_mutation_operations x where x.execution_grant_id=g.id),
      'execution_attempt',coalesce((g.plan_payload->>'execution_attempt')::integer,1),'effect_key',effect); end if;
    if g.status='active' and g.expires_at>now()
    then return c||jsonb_build_object('status','authorized','execution_grant_id',g.id,
      'execution_attempt',coalesce((g.plan_payload->>'execution_attempt')::integer,1),'effect_key',effect); end if;
    attempt:=coalesce((g.plan_payload->>'execution_attempt')::integer,1)+1;
  end if;
  plan:=plan||jsonb_build_object('execution_attempt',attempt);
  plan_fp:=platform_private.registry_plan_fingerprint(plan);
  idem:=idem||':'||attempt::text;
  issued:=clock_timestamp(); expires:=least(issued+interval '300 seconds',standing.expires_at);
  insert into platform_private.registry_execution_grants(
    actor_key,capability_key,system_actor_capability_grant_id,operation_key,operation_version,
    plan_payload,plan_fingerprint,target_set_fingerprint,max_rows,idempotency_key,status,
    issued_by_user_id,issued_by_principal_key,policy_ruleset_version,required_user_capability_key,issued_at,expires_at
  ) values('mizizi','admit_recording_registry_execution',standing.id,p_operation_key,1,
    plan,plan_fp,target_fp,1,idem,'active',null,'policy:mizizi-recording-bf-v1',
    'mizizi-recording-bf-v1',null,issued,expires) returning id into gid;
  insert into platform_private.registry_execution_grant_targets(execution_grant_id,subject_type,subject_id,expected_state_fingerprint)
   values(gid,subject_type,target_id,expected_fp);
  if platform_private.registry_execution_target_set_fingerprint(gid) is distinct from target_fp
  then raise exception using errcode='23514',message='B/F exact target fingerprint mismatch'; end if;
  insert into mizizi_private.recording_registry_execution_decisions_v1(
    research_grant_id,job_id,recording_id,determination_event_id,determination_revision,
    action_key,provider_key,provider_track_id,target_track_id,evidence_id,evidence_fingerprint,
    effect_key,status,reason_code,reason,proposed_value,execution_grant_id,execution_attempt
  ) values((c->>'research_grant_id')::uuid,p_job,(c->>'recording_id')::uuid,
    (c->>'determination_event_id')::uuid,(c->>'determination_revision')::integer,p_operation_key,
    c#>>'{evidence_claim_payload,provider}',c#>>'{evidence_claim_payload,provider_object_id}',
    case when subject_type='track' then target_id else null end,evidence_id,evidence_fp,effect,'authorized',
    'exact_plan_authorized','Exact B/F plan issued under the scoped Recording Registry capability.',
    case when p_operation_key='registry.track.recording_research_link'
      then jsonb_build_object('canonicalTrackId',target_id,'expectedDeterminationEventId',c->>'determination_event_id')
      when subject_type='track' then jsonb_build_object('trackId',target_id,'title',c->>'title','isrc',c->>'isrc')
      else jsonb_build_object('releaseId',target_id,'title',c->>'title','upc',c->>'upc') end,gid,attempt)
  on conflict(research_grant_id,job_id,action_key,effect_key) do update set
    status='authorized',reason_code='exact_plan_authorized',reason=excluded.reason,
    execution_grant_id=excluded.execution_grant_id,execution_attempt=excluded.execution_attempt,updated_at=now();
  return c||jsonb_build_object('status','authorized','execution_grant_id',gid,
    'execution_attempt',attempt,'effect_key',effect);
end $$;
revoke all on function mizizi_private.issue_recording_registry_bf_grant_v1(uuid,text,text)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.issue_recording_registry_bf_grant_v1(uuid,text,text)
 to mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.plan_recording_grant_registry_bf_v1(p_grant uuid,p_policy text)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,platform_private,mizizi_private,extensions as $$
declare b record; k text; c jsonb; action text; result jsonb:='[]'::jsonb; effect text; prior record;
  target_snapshot jsonb; recording_id uuid; determination_event_id uuid; determination_revision integer;
begin
  if mizizi_private.is_recording_worker_login_v1() is not true
     or not mizizi_private.recording_research_grant_active_v1(p_grant)
  then raise exception using errcode='42501',message='Active worker Recording grant required'; end if;
  for b in select g.id grant_id,j.id job_id,x.recording_id,
      (select t.value from jsonb_array_elements(g.targets) t(value)
       where t.value->>'recordingId'=x.recording_id::text limit 1) target_snapshot
    from mizizi_private.recording_research_grant_jobs_v1 x
    join platform_private.jobs j on j.id=x.job_id and j.status='succeeded'
    join mizizi_private.recording_research_grants_v1 g on g.id=x.grant_id
    where x.grant_id=p_grant order by x.recording_id
  loop
    target_snapshot:=b.target_snapshot;
    if target_snapshot is null or target_snapshot->>'determinationEventId' is null
       or target_snapshot->>'determinationRevision' !~ '^[1-9][0-9]*$'
    then raise exception using errcode='23514',message='Recording grant target lacks its pinned determination'; end if;
    recording_id:=b.recording_id;
    determination_event_id:=(target_snapshot->>'determinationEventId')::uuid;
    determination_revision:=(target_snapshot->>'determinationRevision')::integer;
    foreach k in array array['registry.track.recording_research_link',
      'registry.track.recording_research_create','registry.release.recording_research_create'] loop
      select d.status,d.reason_code,d.reason,d.execution_grant_id,d.operation_id,d.effect_key,d.target_track_id,d.proposed_value
       into prior from mizizi_private.recording_registry_execution_decisions_v1 d
       where d.research_grant_id=p_grant and d.job_id=b.job_id and d.action_key=k
        and d.status in('authorized','succeeded','verified','failed','reused','correction_required','corrected','conflict')
       order by d.created_at desc,d.id desc limit 1;
      if found then
        result:=result||jsonb_build_array(jsonb_build_object('status',prior.status,'operation_key',k,
          'reason_code',prior.reason_code,'execution_grant_id',prior.execution_grant_id,
          'operation_id',prior.operation_id,'effect_key',prior.effect_key,'track_id',prior.target_track_id,'proposed',prior.proposed_value));
        continue;
      end if;
      c:=mizizi_private.recording_registry_identity_candidate_v1(b.job_id,p_policy,k);
      -- Candidate holds may have no live assessment or current event. Bind every
      -- ledger row to the immutable determination pinned in the research grant.
      c:=c||jsonb_build_object('research_grant_id',p_grant,'job_id',b.job_id,
        'recording_id',recording_id,'determination_event_id',
        coalesce(c->>'determination_event_id',determination_event_id::text),
        'determination_revision',coalesce(c->'determination_revision',to_jsonb(determination_revision)));
      if c->>'status'='eligible' then c:=mizizi_private.issue_recording_registry_bf_grant_v1(b.job_id,p_policy,k); end if;
      action:=k;
      effect:=coalesce(c->>'effect_key',encode(extensions.digest(p_grant::text||E'\n'||b.job_id::text||E'\n'||k||E'\n'||coalesce(c->>'reason_code','held'),'sha256'),'hex'));
      if c->>'status' in('held','reused') then
        insert into mizizi_private.recording_registry_execution_decisions_v1(
          research_grant_id,job_id,recording_id,determination_event_id,determination_revision,
          action_key,provider_key,provider_track_id,target_track_id,evidence_id,evidence_fingerprint,
          effect_key,status,reason_code,reason,before_value,proposed_value
        ) values(p_grant,b.job_id,recording_id,determination_event_id,
          determination_revision,action,c#>>'{evidence_claim_payload,provider}',
          c#>>'{evidence_claim_payload,provider_object_id}',coalesce((c->>'target_track_id')::uuid,(c->>'track_id')::uuid),
          (c->>'evidence_id')::uuid,c->>'evidence_fingerprint',effect,c->>'status',
          coalesce(c->>'reason_code','candidate_not_eligible'),coalesce(c->>'reason','B/F candidate held or already satisfied.'),
          null,c)
        on conflict(research_grant_id,job_id,action_key,effect_key) do update set
          status=excluded.status,reason_code=excluded.reason_code,reason=excluded.reason,proposed_value=excluded.proposed_value,updated_at=now();
      end if;
      result:=result||jsonb_build_array(c);
    end loop;
  end loop;
  return result;
end $$;
revoke all on function mizizi_private.plan_recording_grant_registry_bf_v1(uuid,text)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.plan_recording_grant_registry_bf_v1(uuid,text)
 to mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.execute_recording_registry_bf_v1(p_execution_grant uuid,p_policy text)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,platform_private,mizizi_private,extensions as $$
declare b record; g platform_private.registry_execution_grants%rowtype; op platform_private.registry_mutation_operations%rowtype;
  standing platform_private.system_actor_capability_grants%rowtype; p jsonb; c jsonb;
  d platform_private.charts2_recording_determination_events_v1%rowtype;
  d_after platform_private.charts2_recording_determination_events_v1%rowtype;
  track public.registry_tracks%rowtype;
  assertion platform_private.registry_evidence_assertions%rowtype; target_id uuid; target_type text;
  actor_id uuid; now_receipts jsonb; new_event_id uuid; write_event_id uuid; after_value jsonb;
  collision jsonb; collision_fp text; rows integer; fail text; state text;
  identity_artist_id uuid;
begin
  if mizizi_private.is_recording_worker_login_v1() is not true
  then raise exception using errcode='42501',message='Restricted Recording worker required'; end if;
  if to_regprocedure('mizizi_private.verify_recording_registry_bf_v1(uuid)') is null
     or to_regprocedure('mizizi_private.correct_recording_registry_bf_v1(uuid)') is null
     or not exists(
       select 1 from platform_private.registry_execution_grants g
       join platform_private.registry_operation_types o
        on o.operation_key=g.operation_key and o.operation_version=g.operation_version
       where g.id=p_execution_grant and g.actor_key='mizizi'
        and g.operation_key in('registry.track.recording_research_link',
          'registry.track.recording_research_create','registry.release.recording_research_create')
        and o.enabled and o.requires_verifier and not o.requires_human_approval)
  then return jsonb_build_object('status','held','reasonCode','operation_disabled_or_verifier_unimplemented'); end if;
  begin
    select * into strict b from platform_private.begin_registry_mutation_operation('mizizi',p_execution_grant);
  exception when others then
    update mizizi_private.recording_registry_execution_decisions_v1 d set status='held',
      reason_code='execution_authority_not_current',
      reason='The exact B/F execution grant, capability or typed operation is no longer current.',updated_at=now()
     from platform_private.registry_execution_grants g where g.id=p_execution_grant
      and d.execution_grant_id=g.id and d.status='authorized';
    return jsonb_build_object('status','held','reasonCode','execution_authority_not_current');
  end;
  select * into strict op from platform_private.registry_mutation_operations where id=b.operation_id for update;
  select * into strict g from platform_private.registry_execution_grants where id=p_execution_grant;
  p:=g.plan_payload;
  target_type:=case when g.operation_key='registry.release.recording_research_create' then 'release' else 'track' end;
  target_id:=case when target_type='release' then (p->>'release_id')::uuid
    when g.operation_key='registry.track.recording_research_link' then (p->>'track_id')::uuid
    else (p->>'track_id')::uuid end;
  if b.idempotent_replay then
    return jsonb_build_object('operationId',op.id,'status',op.status,'verifierStatus',op.verifier_status,
      'idempotentReplay',true,'result',op.result_payload);
  end if;
  begin
    select * into standing from platform_private.system_actor_capability_grants sg
     where sg.id=g.system_actor_capability_grant_id and sg.actor_key='mizizi'
      and sg.capability_key='admit_recording_registry_execution' and sg.status='active'
      and sg.valid_from<=now() and sg.expires_at>now()
      and sg.scope->'operation_keys' ? g.operation_key
      and sg.scope @> jsonb_build_object('research_grant_id',p->>'research_grant_id','operation_version',1,'max_rows',1)
      for share;
    if g.actor_key<>'mizizi' or g.capability_key<>'admit_recording_registry_execution'
       or g.operation_version<>1 or standing.id is null or op.status<>'authorized'
       or not platform_private.registry_execution_grant_has_current_authority(g.id)
       or encode(extensions.digest(p_policy,'sha256'),'hex') is distinct from p->>'policy_sha'
       or not mizizi_private.recording_research_grant_job_v1((p->>'job_id')::uuid,true)
    then raise exception using errcode='42501',message='Current exact B/F authority and research scope are required'; end if;
    if g.operation_key='registry.track.recording_research_link' then
      select * into strict track from public.registry_tracks where id=target_id for update;
      if track.status<>'active' or platform_private.registry_subject_state_fingerprint('track',target_id)
        is distinct from p->>'expected_track_state_fingerprint'
      then raise exception using errcode='55000',message='Active Track changed after exact link plan'; end if;
      -- Match the Charts writer lock order, lock the actual immutable base event,
      -- then re-read the current-event projection after that row lock.
      perform pg_advisory_xact_lock(hashtextextended('charts2-recording-determination-v1',0));
      lock table platform_private.charts2_capture_receipts_v1 in share mode;
      select * into strict d from platform_private.charts2_current_determinations_v1()
       where recording_id=(p->>'recording_id')::uuid and state='confirmed';
      perform 1 from platform_private.charts2_recording_determination_events_v1
       where id=d.id for share;
      select * into strict d_after from platform_private.charts2_current_determinations_v1()
       where recording_id=(p->>'recording_id')::uuid and state='confirmed';
      if d_after.id is distinct from d.id or d_after.revision is distinct from d.revision then
        raise exception using errcode='55000',message='Current Recording determination changed while acquiring its base-row lock';
      end if;
      d:=d_after;
      if d.id::text is distinct from p->>'determination_event_id'
         or d.revision<>(p->>'determination_revision')::integer or d.canonical_track_id is not null
      then raise exception using errcode='55000',message='Recording determination changed after link plan'; end if;
      select coalesce(jsonb_agg(jsonb_build_object('receipt_id',r.id,'original_sha256',r.original_sha256)
        order by r.source_key),'[]'::jsonb) into now_receipts
      from(select distinct on(source_key) id,source_key,original_sha256 from platform_private.charts2_capture_receipts_v1
        order by source_key,created_at desc,id desc) r;
      if now_receipts is distinct from p->'expected_receipts'
      then raise exception using errcode='PT409',message='charts2_determination_stale_receipts'; end if;
      c:=mizizi_private.recording_registry_identity_candidate_v1(
        (p->>'job_id')::uuid,p_policy,g.operation_key);
      if c->>'status'<>'eligible' or c->>'effect_key' is distinct from p->>'effect_key'
        or c->>'evidence_id' is distinct from p->>'evidence_assertion_id'
        or c->>'evidence_fingerprint' is distinct from p->>'evidence_assertion_fingerprint'
        or c->>'target_track_id' is distinct from target_id::text
      then raise exception using errcode='55000',message='Current B evidence or exact Track candidate changed after planning'; end if;
      select * into strict assertion from platform_private.registry_evidence_assertions
       where id=(p->>'evidence_assertion_id')::uuid and assertion_fingerprint=p->>'evidence_assertion_fingerprint'
        and subject_type='recording' and subject_id=(p->>'recording_id')::uuid
        and claim_key='registry.recording.research' and claim_payload=p->'evidence_claim_payload'
        and recorded_by_principal_key='system:mizizi';
      if not exists(select 1 from mizizi_private.recording_research_receipts_v1(jsonb_build_object(
          'recordingId',p->>'recording_id','caseId',p->>'case_id','workspaceId',p->>'workspace_id',
          'caseRevision',p->'case_revision','determinationEventId',p->>'determination_event_id',
          'determinationRevision',p->'determination_revision','policySha',p->>'policy_sha')) r
        where r.id=assertion.id and r.assertion_fingerprint=assertion.assertion_fingerprint)
      then raise exception using errcode='42501',message='Link evidence was withdrawn or is no longer scoped'; end if;
      select actor_id into strict actor_id from mizizi_private.recording_registry_machine_principals_v1 where actor_key='mizizi';
      update platform_private.registry_mutation_operations set status='executing',started_at=coalesce(started_at,now()),updated_at=now()
       where id=op.id;
      insert into platform_private.charts2_recording_determination_events_v1(
        recording_id,revision,previous_event_id,request_id,request_sha256,actor_id,
        canonical_track_id,state,appearances,assertions,review_note,evidence_url
      ) values((p->>'recording_id')::uuid,d.revision+1,d.id,g.id,g.plan_fingerprint,actor_id,
        target_id,'confirmed',d.appearances,d.assertions,
        'Automated exact Track link: current verified ISRC, title, artist and active Registry Track agree; source evidence is receipt-bound.',
        p->>'evidence_source_ref') returning id into new_event_id;
      insert into mizizi_private.recording_registry_determination_receipts_v1(
        operation_id,execution_grant_id,determination_event_id,research_grant_id,job_id,recording_id,
        target_track_id,source_evidence_id,source_evidence_fingerprint,actor_key,actor_id
      ) values(op.id,g.id,new_event_id,(p->>'research_grant_id')::uuid,(p->>'job_id')::uuid,
        (p->>'recording_id')::uuid,target_id,assertion.id,assertion.assertion_fingerprint,'mizizi',actor_id);
      update platform_private.registry_mutation_operations set affected_rows=1,status='succeeded',verifier_status='pending',
        result_payload=jsonb_build_object('subject_type','track','subject_id',target_id,
          'determination_event_id',new_event_id,'determination_revision',d.revision+1,
          'source_evidence_id',assertion.id,'machine_principal','system:mizizi'),completed_at=now(),updated_at=now()
       where id=op.id;
      update mizizi_private.recording_registry_execution_decisions_v1 set status='succeeded',
        reason_code='determination_appended',reason='One immutable current determination event was appended for the exact active Track.',
        operation_id=op.id,proposed_value=jsonb_build_object('canonicalTrackId',target_id,
          'determinationEventId',new_event_id,'determinationRevision',d.revision+1),updated_at=now()
       where execution_grant_id=g.id;
      return jsonb_build_object('operationId',op.id,'status','succeeded','determinationEventId',new_event_id,
        'determinationRevision',d.revision+1);
    end if;

    -- F: rerun identity collision checks under the operation transaction's exact
    -- subject. Every created identity is a draft; no activation branch exists.
    if target_type='track' then
      if g.operation_key<>'registry.track.recording_research_create'
        or (p->>'track_id')::uuid<>target_id
      then raise exception using errcode='42501',message='Track Create plan is malformed'; end if;
      lock table public.registry_artists in share row exclusive mode;
      lock table public.registry_tracks in share row exclusive mode;
      lock table public.registry_track_artists in share row exclusive mode;
      select a.id into strict identity_artist_id from public.registry_artists a
       where a.id=(p->>'identity_artist_id')::uuid and a.status='active' for share;
      c:=mizizi_private.recording_registry_identity_candidate_v1(
        (p->>'job_id')::uuid,p_policy,g.operation_key);
      if c->>'status'<>'eligible' or c->>'effect_key' is distinct from p->>'effect_key'
        or c->>'target_track_id' is distinct from target_id::text
        or c->>'evidence_refs' is distinct from p->'evidence_refs'
      then raise exception using errcode='40001',message='Current Track evidence or identity candidate changed after planning'; end if;
      collision:=mizizi_private.recording_registry_track_collision_state_v1(target_id,p->>'title',
        (p->>'identity_artist_id')::uuid,p->>'isrc');
      collision_fp:=platform_private.registry_identity_creation_collision_fingerprint_v1(collision);
      if collision<>'[]'::jsonb or collision_fp is distinct from p->>'collision_state_fingerprint'
      then raise exception using errcode='40001',message='Track identity collision state changed before execution'; end if;
      select * into strict assertion from platform_private.registry_evidence_assertions
       where id=(p->>'evidence_assertion_id')::uuid and assertion_fingerprint=p->>'evidence_assertion_fingerprint'
        and subject_type='track' and subject_id=target_id and claim_key='registry.track.identity.create'
        and trust_class='EXTERNAL_EVIDENCE' and recorded_by_principal_key='system:mizizi';
      if assertion.claim_payload->>'effect_key' is distinct from p->>'effect_key'
        or assertion.claim_payload->>'recording_id' is distinct from p->>'recording_id'
        or assertion.claim_payload->>'target_id' is distinct from target_id::text
        or assertion.claim_payload->>'title' is distinct from p->>'title'
        or assertion.claim_payload->>'identity_artist_id' is distinct from p->>'identity_artist_id'
        or assertion.claim_payload->>'isrc' is distinct from p->>'isrc'
        or assertion.claim_payload->'evidence_refs' is distinct from p->'evidence_refs'
        or assertion.claim_payload->>'determination_event_id' is distinct from p->>'determination_event_id'
        or assertion.claim_payload->>'determination_revision' is distinct from p->>'determination_revision'
      then raise exception using errcode='42501',message='Track evidence does not match exact Recording effect'; end if;
      update platform_private.registry_mutation_operations set status='executing',started_at=coalesce(started_at,now()),updated_at=now()
       where id=op.id;
      insert into public.registry_tracks(id,slug,title,normalized_title,isrc,status,metadata)
       values(target_id,p->>'slug',p->>'title',p->>'normalized_title',nullif(p->>'isrc',''),'draft','{}'::jsonb);
      get diagnostics rows=row_count;
      after_value:=jsonb_build_object('id',target_id,'slug',p->>'slug','title',p->>'title',
        'normalized_title',p->>'normalized_title','isrc',nullif(p->>'isrc',''),'status','draft');
      insert into public.registry_canonical_write_events(registry_entity_type,registry_entity_id,
        source_suggestion_id,source_table,field_name,target_path,before_value,after_value,action,status,actor)
       values('track',target_id::text,assertion.id::text,'platform_private.registry_evidence_assertions',
        'identity','public.registry_tracks',null,after_value,'create_identity','succeeded','system:mizizi') returning id into write_event_id;
    else
      if g.operation_key<>'registry.release.recording_research_create'
        or (p->>'release_id')::uuid<>target_id
      then raise exception using errcode='42501',message='Release Create plan is malformed'; end if;
      lock table public.registry_artists in share row exclusive mode;
      lock table public.registry_releases in share row exclusive mode;
      lock table public.registry_release_artists in share row exclusive mode;
      select a.id into strict identity_artist_id from public.registry_artists a
       where a.id=(p->>'identity_artist_id')::uuid and a.status='active' for share;
      c:=mizizi_private.recording_registry_identity_candidate_v1(
        (p->>'job_id')::uuid,p_policy,g.operation_key);
      if c->>'status'<>'eligible' or c->>'effect_key' is distinct from p->>'effect_key'
        or c->>'target_release_id' is distinct from target_id::text
        or c->>'evidence_refs' is distinct from p->'evidence_refs'
      then raise exception using errcode='40001',message='Current Release evidence or identity candidate changed after planning'; end if;
      collision:=mizizi_private.recording_registry_release_collision_state_v1(target_id,p->>'title',
        (p->>'identity_artist_id')::uuid,p->>'upc');
      collision_fp:=platform_private.registry_identity_creation_collision_fingerprint_v1(collision);
      if collision<>'[]'::jsonb or collision_fp is distinct from p->>'collision_state_fingerprint'
      then raise exception using errcode='40001',message='Release identity collision state changed before execution'; end if;
      select * into strict assertion from platform_private.registry_evidence_assertions
       where id=(p->>'evidence_assertion_id')::uuid and assertion_fingerprint=p->>'evidence_assertion_fingerprint'
        and subject_type='release' and subject_id=target_id and claim_key='registry.release.identity.create'
        and trust_class='EXTERNAL_EVIDENCE' and recorded_by_principal_key='system:mizizi';
      if assertion.claim_payload->>'effect_key' is distinct from p->>'effect_key'
        or assertion.claim_payload->>'recording_id' is distinct from p->>'recording_id'
        or assertion.claim_payload->>'target_id' is distinct from target_id::text
        or assertion.claim_payload->>'title' is distinct from p->>'title'
        or assertion.claim_payload->>'identity_artist_id' is distinct from p->>'identity_artist_id'
        or assertion.claim_payload->>'upc' is distinct from p->>'upc'
        or assertion.claim_payload->'evidence_refs' is distinct from p->'evidence_refs'
        or assertion.claim_payload->>'determination_event_id' is distinct from p->>'determination_event_id'
        or assertion.claim_payload->>'determination_revision' is distinct from p->>'determination_revision'
      then raise exception using errcode='42501',message='Release evidence does not match exact Recording effect'; end if;
      update platform_private.registry_mutation_operations set status='executing',started_at=coalesce(started_at,now()),updated_at=now()
       where id=op.id;
      insert into public.registry_releases(id,slug,title,normalized_title,upc,status,metadata)
       values(target_id,p->>'slug',p->>'title',p->>'normalized_title',nullif(p->>'upc',''),'draft','{}'::jsonb);
      get diagnostics rows=row_count;
      after_value:=jsonb_build_object('id',target_id,'slug',p->>'slug','title',p->>'title',
        'normalized_title',p->>'normalized_title','upc',nullif(p->>'upc',''),'status','draft');
      insert into public.registry_canonical_write_events(registry_entity_type,registry_entity_id,
        source_suggestion_id,source_table,field_name,target_path,before_value,after_value,action,status,actor)
       values('release',target_id::text,assertion.id::text,'platform_private.registry_evidence_assertions',
        'identity','public.registry_releases',null,after_value,'create_identity','succeeded','system:mizizi') returning id into write_event_id;
    end if;
    if rows<>1 or write_event_id is null then raise exception using errcode='40001',message='Draft identity lost exact one-row boundary'; end if;
    insert into platform_private.registry_operation_write_events(operation_id,canonical_write_event_id)
     values(op.id,write_event_id);
    update platform_private.registry_mutation_operations set affected_rows=1,status='succeeded',verifier_status='pending',
      result_payload=jsonb_build_object('subject_type',target_type,'subject_id',target_id,
        'evidence_assertion_id',assertion.id,'canonical_write_event_id',write_event_id,'status','draft'),
      completed_at=now(),updated_at=now() where id=op.id;
    update mizizi_private.recording_registry_execution_decisions_v1 set status='succeeded',
      reason_code='draft_identity_created',reason='One evidence-bound draft identity was created; activation and relationships remain separate.',
      operation_id=op.id,canonical_write_event_id=write_event_id,
      proposed_value=jsonb_build_object('subjectType',target_type,'subjectId',target_id,'status','draft'),updated_at=now()
     where execution_grant_id=g.id;
    return jsonb_build_object('operationId',op.id,'status','succeeded','subjectType',target_type,'subjectId',target_id,
      'canonicalWriteEventId',write_event_id,'draft',true,'activated',false);
  exception when others then
    get stacked diagnostics fail=message_text,state=returned_sqlstate;
    update platform_private.registry_mutation_operations set status='failed',verifier_status='failed',
      error_code=state,error_message=left(fail,1000),completed_at=now(),updated_at=now()
     where id=op.id and status in('authorized','executing');
    update mizizi_private.recording_registry_execution_decisions_v1 set status='failed',
      reason_code='execution_precondition_failed',reason=left(fail,1000),operation_id=op.id,updated_at=now()
     where execution_grant_id=g.id;
    return jsonb_build_object('operationId',op.id,'status','failed','reasonCode','execution_precondition_failed');
  end;
end $$;
revoke all on function mizizi_private.execute_recording_registry_bf_v1(uuid,text)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.execute_recording_registry_bf_v1(uuid,text)
 to mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.verify_recording_registry_bf_v1(p_operation_id uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,platform_private,mizizi_private as $$
declare op platform_private.registry_mutation_operations%rowtype;
  g platform_private.registry_execution_grants%rowtype; p jsonb;
  d platform_private.charts2_recording_determination_events_v1%rowtype;
  base_event platform_private.charts2_recording_determination_events_v1%rowtype;
  target_type text; target_id uuid; evidence platform_private.registry_evidence_assertions%rowtype;
  track public.registry_tracks%rowtype; rel public.registry_releases%rowtype;
  receipt_count integer; event_count integer; valid_events integer; fail text; s jsonb;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception using errcode='42501',message='Restricted Recording worker required'; end if;
 select * into op from platform_private.registry_mutation_operations where id=p_operation_id for update;
 if not found or op.actor_key<>'mizizi' or op.operation_key not in(
  'registry.track.recording_research_link','registry.track.recording_research_create',
  'registry.release.recording_research_create') or op.operation_version<>1
 then raise exception using errcode='P0002',message='Recording Registry B/F operation not found'; end if;
 if op.status='compensated' then
  return jsonb_build_object('operationId',op.id,'status','corrected','idempotentReplay',true,
   'correctionWriteEventId',op.result_payload#>>'{correction,canonical_write_event_id}');
 end if;
 if op.verifier_status='passed' then
  return jsonb_build_object('operationId',op.id,'status','verified','idempotentReplay',true); end if;
 select * into g from platform_private.registry_execution_grants where id=op.execution_grant_id;
 if not found or op.status<>'succeeded' or op.affected_rows<>1 then fail:='operation_not_succeeded_once'; end if;
 p:=g.plan_payload;
 if fail is null and (g.actor_key<>'mizizi' or g.capability_key<>'admit_recording_registry_execution'
   or g.operation_key<>op.operation_key or g.operation_version<>1
   or op.plan_fingerprint<>g.plan_fingerprint
   or platform_private.registry_plan_fingerprint(p)<>g.plan_fingerprint
    or p->>'policy_payload' is null
    or encode(extensions.digest(p->>'policy_payload','sha256'),'hex') is distinct from p->>'policy_sha'
   or not mizizi_private.recording_research_grant_job_v1((p->>'job_id')::uuid,true)
   or not exists(select 1 from mizizi_private.recording_research_grant_jobs_v1 x
      join mizizi_private.recording_research_grants_v1 rg on rg.id=x.grant_id
      join platform_private.jobs j on j.id=x.job_id
      join mizizi_private.cases c on c.id=j.resource_id and c.subject_id=x.recording_id
      where x.job_id=(p->>'job_id')::uuid and x.grant_id=(p->>'research_grant_id')::uuid
       and x.recording_id=(p->>'recording_id')::uuid and c.id=(p->>'case_id')::uuid
       and c.workspace_id=(p->>'workspace_id')::uuid and c.revision=(p->>'case_revision')::integer
       and c.case_state in('open','in_progress') and c.current_stage='research'
       and rg.policy_sha=p->>'policy_sha')
  or not exists(select 1 from platform_private.registry_execution_grant_targets t
      where t.execution_grant_id=g.id and t.subject_type=(case when g.operation_key='registry.release.recording_research_create' then 'release' else 'track' end)
       and t.subject_id=(case when g.operation_key='registry.release.recording_research_create' then (p->>'release_id')::uuid else (p->>'track_id')::uuid end)
       and ((g.operation_key='registry.track.recording_research_link'
          and t.expected_state_fingerprint=platform_private.registry_subject_state_fingerprint(t.subject_type,t.subject_id))
         or (g.operation_key in('registry.track.recording_research_create','registry.release.recording_research_create')
          and t.expected_state_fingerprint is null))))
 then fail:='execution_grant_or_target_receipt_mismatch'; end if;
 if fail is null then
  select * into evidence from platform_private.registry_evidence_assertions e
   where e.id=(p->>'evidence_assertion_id')::uuid
    and e.assertion_fingerprint=p->>'evidence_assertion_fingerprint'
    and e.recorded_by_principal_key='system:mizizi';
  if not found then fail:='exact_source_evidence_missing';
  elsif not mizizi_private.recording_research_grant_job_v1((p->>'job_id')::uuid,true) then
    fail:='research_scope_stale';
  elsif g.operation_key='registry.track.recording_research_link' and (
    evidence.subject_type<>'recording' or evidence.subject_id<>(p->>'recording_id')::uuid
    or evidence.claim_key<>'registry.recording.research'
    or evidence.claim_payload is distinct from p->'evidence_claim_payload'
    or evidence.claim_payload->>'case_revision' is distinct from p->>'case_revision') then
    fail:='link_research_evidence_mismatch';
  elsif g.operation_key in('registry.track.recording_research_create','registry.release.recording_research_create') and (
    evidence.subject_type is distinct from (case when g.operation_key='registry.release.recording_research_create' then 'release' else 'track' end)
    or evidence.subject_id is distinct from (case when g.operation_key='registry.release.recording_research_create' then (p->>'release_id')::uuid else (p->>'track_id')::uuid end)
    or evidence.claim_key is distinct from (case when g.operation_key='registry.release.recording_research_create' then 'registry.release.identity.create' else 'registry.track.identity.create' end)
    or evidence.trust_class<>'EXTERNAL_EVIDENCE'
    or evidence.claim_payload->>'contract'<>'mizizi.recording.registry.identity.create.v1'
    or evidence.claim_payload->>'operation_key' is distinct from g.operation_key
    or evidence.claim_payload->>'research_grant_id' is distinct from p->>'research_grant_id'
    or evidence.claim_payload->>'job_id' is distinct from p->>'job_id'
    or evidence.claim_payload->>'recording_id' is distinct from p->>'recording_id'
    or evidence.claim_payload->>'case_id' is distinct from p->>'case_id'
    or evidence.claim_payload->>'workspace_id' is distinct from p->>'workspace_id'
    or evidence.claim_payload->>'case_revision' is distinct from p->>'case_revision'
    or evidence.claim_payload->>'determination_event_id' is distinct from p->>'determination_event_id'
    or evidence.claim_payload->>'determination_revision' is distinct from p->>'determination_revision'
    or evidence.claim_payload->>'policy_sha' is distinct from p->>'policy_sha'
    or evidence.claim_payload->>'effect_key' is distinct from p->>'effect_key'
    or evidence.claim_payload->>'target_id' is distinct from (case when g.operation_key='registry.release.recording_research_create' then p->>'release_id' else p->>'track_id' end)
    or evidence.claim_payload->>'title' is distinct from p->>'title'
    or evidence.claim_payload->>'identity_artist_id' is distinct from p->>'identity_artist_id'
    or evidence.claim_payload->>'isrc' is distinct from p->>'isrc'
    or evidence.claim_payload->>'upc' is distinct from p->>'upc'
    or evidence.claim_payload->'evidence_refs' is distinct from p->'evidence_refs') then
    fail:='draft_identity_evidence_mismatch';
  end if;
  if fail is null then
    s:=mizizi_private.recording_enrichment_subject_v1((p->>'job_id')::uuid,p->>'policy_payload');
    if s is null or s->>'recordingId' is distinct from p->>'recording_id'
      or s->>'caseId' is distinct from p->>'case_id'
      or s->>'workspaceId' is distinct from p->>'workspace_id'
      or s->>'caseRevision' is distinct from p->>'case_revision'
       or s->>'policySha' is distinct from p->>'policy_sha'
      or (g.operation_key<>'registry.track.recording_research_link'
        and (s->>'determinationEventId' is distinct from p->>'determination_event_id'
          or s->>'determinationRevision' is distinct from p->>'determination_revision')) then
      fail:='current_research_context_mismatch';
    end if;
  end if;
  if fail is null and g.operation_key='registry.track.recording_research_link' then
    if s->>'determinationEventId' is distinct from (select previous_event_id::text
        from platform_private.charts2_recording_determination_events_v1 where id=(p->>'determination_event_id')::uuid)
      or s->>'determinationRevision' is distinct from (select revision::text
        from platform_private.charts2_recording_determination_events_v1 where id=(p->>'determination_event_id')::uuid)
      or not exists(select 1 from mizizi_private.recording_research_receipts_v1(s) receipt
        where receipt.id=evidence.id and receipt.assertion_fingerprint=evidence.assertion_fingerprint
         and receipt.claim_key='registry.recording.research' and receipt.claim_payload->>'standing'='candidate')
    then fail:='current_link_evidence_or_determination_mismatch'; end if;
  end if;
  if fail is null and g.operation_key in('registry.track.recording_research_create','registry.release.recording_research_create')
   and (jsonb_typeof(p->'evidence_refs')<>'array'
    or jsonb_array_length(coalesce(p->'evidence_refs','[]'::jsonb))<1
    or exists(select 1 from jsonb_array_elements(p->'evidence_refs') item
     where not exists(select 1 from mizizi_private.recording_research_receipts_v1(s) receipt
       where receipt.id::text=item->>'id' and receipt.assertion_fingerprint=item->>'fingerprint'
        and receipt.claim_key='registry.recording.research' and receipt.claim_payload->>'standing'='candidate')
      and not exists(select 1 from platform_private.registry_evidence_assertions isrc_decision
       where isrc_decision.id=(item->>'id')::uuid
        and isrc_decision.assertion_fingerprint=item->>'fingerprint'
        and isrc_decision.subject_type='recording' and isrc_decision.subject_id=(p->>'recording_id')::uuid
        and isrc_decision.claim_key='registry.recording.isrc.admission'
        and mizizi_private.recording_isrc_decision_current_v1(s,isrc_decision.id) is true))) then
    fail:='draft_identity_evidence_bundle_stale_or_incomplete';
  end if;
 end if;
 if fail is null and g.operation_key='registry.track.recording_research_link' then
  select * into d from platform_private.charts2_current_determinations_v1()
   where recording_id=(p->>'recording_id')::uuid and state='confirmed';
  select * into base_event from platform_private.charts2_recording_determination_events_v1
   where id=(p->>'determination_event_id')::uuid;
  select count(*)::integer into receipt_count from mizizi_private.recording_registry_determination_receipts_v1 r
   where r.operation_id=op.id and r.execution_grant_id=g.id and r.determination_event_id=d.id
    and r.research_grant_id=(p->>'research_grant_id')::uuid and r.job_id=(p->>'job_id')::uuid
    and r.recording_id=(p->>'recording_id')::uuid and r.target_track_id=(p->>'track_id')::uuid
    and r.source_evidence_id=evidence.id and r.source_evidence_fingerprint=evidence.assertion_fingerprint
    and r.actor_key='mizizi';
  if d.id is null or base_event.id is null or d.id::text is distinct from op.result_payload->>'determination_event_id'
    or d.previous_event_id is distinct from base_event.id
    or d.revision<>base_event.revision+1
    or d.canonical_track_id is distinct from (p->>'track_id')::uuid
    or d.state<>'confirmed' or d.appearances is distinct from base_event.appearances
    or d.assertions is distinct from base_event.assertions
    or op.result_payload->>'determination_revision'<>d.revision::text
    or receipt_count<>1
  then fail:='current_charts_determination_or_receipt_mismatch'; end if;
 elsif fail is null then
  target_type:=case when g.operation_key='registry.release.recording_research_create' then 'release' else 'track' end;
  target_id:=case when target_type='release' then (p->>'release_id')::uuid else (p->>'track_id')::uuid end;
  select count(*)::integer into event_count from platform_private.registry_operation_write_events where operation_id=op.id;
  select count(*)::integer into valid_events
  from platform_private.registry_operation_write_events oe
  join public.registry_canonical_write_events ce on ce.id=oe.canonical_write_event_id
  where oe.operation_id=op.id and ce.registry_entity_type=target_type and ce.registry_entity_id=target_id::text
   and ce.source_suggestion_id=evidence.id::text and ce.source_table='platform_private.registry_evidence_assertions'
   and ce.field_name='identity' and ce.action='create_identity' and ce.status='succeeded'
   and ce.actor='system:mizizi' and ce.before_value is null
   and ce.after_value->>'id'=target_id::text and ce.after_value->>'status'='draft';
  if target_type='track' then
   select * into track from public.registry_tracks where id=target_id;
   if not found or track.status<>'draft' or track.slug is distinct from p->>'slug'
     or track.title is distinct from p->>'title' or track.normalized_title is distinct from p->>'normalized_title'
     or track.isrc is distinct from nullif(p->>'isrc','') then fail:='draft_track_readback_mismatch'; end if;
   if exists(select 1 from public.registry_track_provider_links x where x.track_id=target_id)
    or exists(select 1 from public.registry_track_artists x where x.track_id=target_id)
    or exists(select 1 from public.registry_release_tracks x where x.track_id=target_id)
   then fail:='draft_track_has_unplanned_relationships'; end if;
  else
   select * into rel from public.registry_releases where id=target_id;
   if not found or rel.status<>'draft' or rel.slug is distinct from p->>'slug'
     or rel.title is distinct from p->>'title' or rel.normalized_title is distinct from p->>'normalized_title'
     or rel.upc is distinct from nullif(p->>'upc','') then fail:='draft_release_readback_mismatch'; end if;
   if exists(select 1 from public.registry_release_tracks x where x.release_id=target_id)
    or exists(select 1 from public.registry_release_artists x where x.release_id=target_id)
   then fail:='draft_release_has_unplanned_relationships'; end if;
  end if;
  if event_count<>1 or valid_events<>1 then fail:=coalesce(fail,'canonical_create_receipt_mismatch'); end if;
 end if;
 if fail is not null then
  update platform_private.registry_mutation_operations set verifier_status='failed',error_code='recording_registry_bf_verification_failed',
   error_message=fail,updated_at=now() where id=op.id;
  update mizizi_private.recording_registry_execution_decisions_v1 set status='correction_required',reason_code=fail,
   reason='B/F operation readback or receipt failed; dependent work is stopped pending exact correction.',updated_at=now()
   where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','correction_required','reasonCode',fail);
 end if;
 update platform_private.registry_mutation_operations set verifier_status='passed',
  result_payload=result_payload||jsonb_build_object('verification',jsonb_build_object('status','passed','verified_at',clock_timestamp())),updated_at=now()
  where id=op.id;
 update mizizi_private.recording_registry_execution_decisions_v1 set status='verified',reason_code='canonical_readback_verified',
  reason='Exact B/F canonical state and immutable source/write receipt independently matched.',updated_at=now()
  where operation_id=op.id;
 return jsonb_build_object('operationId',op.id,'status','verified');
end $$;
revoke all on function mizizi_private.verify_recording_registry_bf_v1(uuid)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.verify_recording_registry_bf_v1(uuid)
 to mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.correct_recording_registry_bf_v1(p_operation_id uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,platform_private,mizizi_private as $$
declare op platform_private.registry_mutation_operations%rowtype; g platform_private.registry_execution_grants%rowtype;
 p jsonb; d platform_private.charts2_recording_determination_events_v1%rowtype;
 prior platform_private.charts2_recording_determination_events_v1%rowtype; actor_id uuid;
 entity_type text; target_uuid uuid; event_row public.registry_canonical_write_events%rowtype;
 track public.registry_tracks%rowtype; rel public.registry_releases%rowtype;
 correction_event_id uuid; dep_count integer; event_count integer; reason_text text;
 s jsonb;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception using errcode='42501',message='Restricted Recording worker required'; end if;
 select * into op from platform_private.registry_mutation_operations where id=p_operation_id for update;
 if not found or op.actor_key<>'mizizi' or op.operation_key not in(
  'registry.track.recording_research_link','registry.track.recording_research_create',
  'registry.release.recording_research_create') or op.operation_version<>1
 then raise exception using errcode='P0002',message='Recording Registry B/F operation not found'; end if;
 if op.status='compensated' then return jsonb_build_object('operationId',op.id,'status','corrected','idempotentReplay',true); end if;
 if op.status<>'succeeded' or op.verifier_status<>'failed' or op.affected_rows<>1 then
  raise exception using errcode='55000',message='Only one failed-verification B/F write can be corrected'; end if;
 select * into strict g from platform_private.registry_execution_grants where id=op.execution_grant_id;
 p:=g.plan_payload;
 if g.operation_key='registry.track.recording_research_link' then
  perform pg_advisory_xact_lock(hashtextextended('charts2-recording-determination-v1',0));
  lock table platform_private.charts2_capture_receipts_v1 in share mode;
  select * into d from platform_private.charts2_current_determinations_v1()
   where recording_id=(p->>'recording_id')::uuid and state='confirmed';
  if not found or d.id::text is distinct from op.result_payload->>'determination_event_id'
    or d.canonical_track_id is distinct from (p->>'track_id')::uuid then
   update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',
    reason_code='correction_preserves_intervening_determination',
    reason='A later or different Charts determination is current; it was preserved.',updated_at=now() where operation_id=op.id;
   return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_preserves_intervening_determination');
  end if;
  select count(*)::integer into dep_count from platform_private.registry_mutation_operations child
   join platform_private.registry_execution_grants cg on cg.id=child.execution_grant_id
   where child.actor_key='mizizi' and child.id<>op.id and child.status in('executing','succeeded','compensating')
    and child.affected_rows>0 and child.operation_key in(
      'registry.track.recording_research_field.admit','registry.track.provider_link.recording_research_admit',
      'registry.track.recording_research_media_asset_bind')
    and cg.plan_payload->>'track_id'=p->>'track_id';
  dep_count:=dep_count+(select count(*)::integer from platform_private.registry_execution_grants dependent_grant
   where dependent_grant.actor_key='mizizi' and dependent_grant.operation_key in(
    'registry.track.recording_research_field.admit','registry.track.provider_link.recording_research_admit',
    'registry.track.recording_research_media_asset_bind')
    and dependent_grant.status='active' and dependent_grant.expires_at>now()
    and dependent_grant.id<>g.id and dependent_grant.plan_payload->>'track_id'=p->>'track_id'
    and not exists(select 1 from platform_private.registry_mutation_operations existing_operation
     where existing_operation.execution_grant_id=dependent_grant.id));
  if dep_count>0 then
   update mizizi_private.recording_registry_execution_decisions_v1 set status='correction_required',
    reason_code='dependent_registry_operations_require_reverse_correction',
    reason='Dependent Registry mutations must be corrected and read back first; this Charts link was preserved.',updated_at=now()
    where operation_id=op.id;
   return jsonb_build_object('operationId',op.id,'status','correction_required','reasonCode','dependent_registry_operations_require_reverse_correction');
  end if;
  select * into prior from platform_private.charts2_recording_determination_events_v1
   where id=d.previous_event_id;
  if not found or prior.recording_id<>d.recording_id or prior.revision+1<>d.revision then
   update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',
    reason_code='correction_original_event_chain_mismatch',
    reason='The original Charts event chain does not match the exact machine link; no correction was written.',updated_at=now()
    where operation_id=op.id;
   return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_original_event_chain_mismatch');
  end if;
  select actor_id into strict actor_id from mizizi_private.recording_registry_machine_principals_v1 where actor_key='mizizi';
  insert into platform_private.charts2_recording_determination_events_v1(
   recording_id,revision,previous_event_id,request_id,request_sha256,actor_id,canonical_track_id,state,
   appearances,assertions,review_note,evidence_url
  ) values(d.recording_id,d.revision+1,d.id,gen_random_uuid(),
   encode(extensions.digest(convert_to(op.id::text||E'\n'||'recording-link-correction'||E'\n'||op.plan_fingerprint,'UTF8'),'sha256'),'hex'),
   actor_id,null,'confirmed',d.appearances,d.assertions,
   'Automated correction: the exact preceding machine-linked determination failed independent verification; history retained.',d.evidence_url)
  returning * into prior;
  insert into mizizi_private.recording_registry_determination_correction_receipts_v1(
   operation_id,original_determination_event_id,correction_determination_event_id,reason,actor_key)
  values(op.id,d.id,prior.id,'Independent verification failed; append-only link correction.', 'mizizi');
  if not exists(select 1 from platform_private.charts2_current_determinations_v1() current_row
    where current_row.recording_id=d.recording_id and current_row.id=prior.id
     and current_row.canonical_track_id is null and current_row.revision=d.revision+1)
  then raise exception using errcode='23514',message='Charts correction readback failed'; end if;
  update platform_private.registry_mutation_operations set status='compensated',verifier_status='passed',affected_rows=0,
   result_payload=result_payload||jsonb_build_object('correction',jsonb_build_object(
    'status','corrected','determination_event_id',prior.id,'determination_revision',prior.revision,'corrected_at',clock_timestamp())),updated_at=now()
   where id=op.id;
  update mizizi_private.recording_registry_execution_decisions_v1 set status='corrected',
   reason_code='failed_link_verification_compensated',
   reason='A new unlinked Charts determination superseded the exact machine event after failed verification.',
   correction_write_event_id=null,updated_at=now() where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','corrected','determinationEventId',prior.id);
 end if;
 entity_type:=case when g.operation_key='registry.release.recording_research_create' then 'release' else 'track' end;
 target_uuid:=case when entity_type='release' then (p->>'release_id')::uuid else (p->>'track_id')::uuid end;
 select count(*)::integer into event_count from platform_private.registry_operation_write_events where operation_id=op.id;
 if event_count<>1 then
  update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',reason_code='correction_write_history_ambiguous',
   reason='The draft creation receipt is not exactly one event; the entity was preserved.',updated_at=now() where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_write_history_ambiguous');
 end if;
 select ce.* into event_row from platform_private.registry_operation_write_events oe
  join public.registry_canonical_write_events ce on ce.id=oe.canonical_write_event_id where oe.operation_id=op.id;
 if not found or event_row.registry_entity_type<>entity_type or event_row.registry_entity_id<>target_uuid::text
  or event_row.source_suggestion_id<>p->>'evidence_assertion_id'
  or event_row.source_table<>'platform_private.registry_evidence_assertions'
  or event_row.field_name<>'identity'
  or event_row.target_path<>'public.registry_'||(case when entity_type='track' then 'tracks' else 'releases' end)
  or event_row.before_value is not null or event_row.after_value->>'id'<>target_uuid::text
  or event_row.after_value->>'status'<>'draft' or event_row.action<>'create_identity'
  or event_row.status<>'succeeded' or event_row.actor<>'system:mizizi' then
  update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',
   reason_code='correction_write_receipt_mismatch',
   reason='Correction stopped because the original draft receipt does not describe this exact machine-created entity.',updated_at=now()
   where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_write_receipt_mismatch');
 end if;
 select count(*)::integer into dep_count from public.registry_canonical_write_events later
  where later.registry_entity_type=entity_type and later.registry_entity_id=target_uuid::text
   and later.id<>event_row.id and later.status='succeeded' and later.created_at>=event_row.created_at;
 if dep_count>0 then
  update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',
   reason_code='correction_preserves_later_entity_event',reason='A later canonical event exists for this draft; it was preserved.',updated_at=now()
   where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_preserves_later_entity_event');
 end if;
 if entity_type='track' then
  select * into track from public.registry_tracks where id=target_uuid for update;
  if not found or track.status<>'draft' or track.slug is distinct from p->>'slug'
   or track.title is distinct from p->>'title' or track.normalized_title is distinct from p->>'normalized_title'
   or track.isrc is distinct from nullif(p->>'isrc','') or track.metadata<>'{}'::jsonb
   or exists(select 1 from public.registry_track_provider_links x where x.track_id=target_uuid)
   or exists(select 1 from public.registry_track_artists x where x.track_id=target_uuid)
   or exists(select 1 from public.registry_release_tracks x where x.track_id=target_uuid)
  then
   update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',
    reason_code='correction_preserves_intervening_draft_change',reason='Draft Track state or dependencies changed; entity was preserved.',updated_at=now()
    where operation_id=op.id;
   return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_preserves_intervening_draft_change');
  end if;
  delete from public.registry_tracks where id=target_uuid and status='draft' and slug=p->>'slug'
   and title=p->>'title' and normalized_title=p->>'normalized_title' and isrc is not distinct from nullif(p->>'isrc','')
   and metadata='{}'::jsonb;
 else
  select * into rel from public.registry_releases where id=target_uuid for update;
  if not found or rel.status<>'draft' or rel.slug is distinct from p->>'slug'
   or rel.title is distinct from p->>'title' or rel.normalized_title is distinct from p->>'normalized_title'
   or rel.upc is distinct from nullif(p->>'upc','') or rel.metadata<>'{}'::jsonb
   or exists(select 1 from public.registry_release_tracks x where x.release_id=target_uuid)
   or exists(select 1 from public.registry_release_artists x where x.release_id=target_uuid)
  then
   update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',
    reason_code='correction_preserves_intervening_draft_change',reason='Draft Release state or dependencies changed; entity was preserved.',updated_at=now()
    where operation_id=op.id;
   return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_preserves_intervening_draft_change');
  end if;
  delete from public.registry_releases where id=target_uuid and status='draft' and slug=p->>'slug'
   and title=p->>'title' and normalized_title=p->>'normalized_title' and upc is not distinct from nullif(p->>'upc','')
   and metadata='{}'::jsonb;
 end if;
 if not found then raise exception using errcode='40001',message='Draft identity changed during guarded correction'; end if;
 insert into public.registry_canonical_write_events(registry_entity_type,registry_entity_id,
  source_suggestion_id,source_table,field_name,target_path,before_value,after_value,action,status,actor)
 values(entity_type,target_uuid::text,p->>'evidence_assertion_id','public.registry_'||case when entity_type='track' then 'tracks' else 'releases' end,
  'identity','public.registry_'||case when entity_type='track' then 'tracks' else 'releases' end,
  event_row.after_value,null,'mizizi_recording_identity_draft_correct','succeeded','system:mizizi')
 returning id into correction_event_id;
 insert into platform_private.registry_operation_write_events(operation_id,canonical_write_event_id)
  values(op.id,correction_event_id);
 if exists(select 1 from public.registry_entity_index entity_row where entity_row.entity_id=target_uuid)
  or not exists(select 1 from public.registry_canonical_write_events where id=correction_event_id
   and before_value=event_row.after_value and after_value is null
   and action='mizizi_recording_identity_draft_correct' and status='succeeded' and actor='system:mizizi')
 then raise exception using errcode='23514',message='Draft correction readback failed'; end if;
 update platform_private.registry_mutation_operations set status='compensated',verifier_status='passed',affected_rows=0,
  result_payload=result_payload||jsonb_build_object('correction',jsonb_build_object('status','corrected',
   'canonical_write_event_id',correction_event_id,'corrected_at',clock_timestamp())),updated_at=now() where id=op.id;
 update mizizi_private.recording_registry_execution_decisions_v1 set status='corrected',
  correction_write_event_id=correction_event_id,reason_code='failed_draft_verification_compensated',
  reason='The exact unchanged machine-created draft was removed after failed verification and receipted.',updated_at=now()
  where operation_id=op.id;
 return jsonb_build_object('operationId',op.id,'status','corrected','correctionWriteEventId',correction_event_id);
end $$;
revoke all on function mizizi_private.correct_recording_registry_bf_v1(uuid)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.correct_recording_registry_bf_v1(uuid)
 to mizizi_worker_a,mizizi_worker_b;


-- C: one missing verified Track field, guarded by exact state and evidence.
-- Pass 3 C-family adapter: fill only a missing ISRC or duration on an
-- already-linked active Registry Track. This block must be appended after the
-- Pass 3 execution decision ledger is created. It never overwrites a value,
-- creates an entity, changes a Charts determination, or grants public/media use.

insert into platform_private.registry_operation_types(
 operation_key,operation_version,capability_key,risk_class,allowed_subject_types,
 requires_existing_target,max_targets,max_rows_ceiling,max_grant_ttl_seconds,
 requires_human_approval,requires_verifier,enabled,description
) values(
 'registry.track.recording_research_field.admit',1,
 'admit_recording_registry_execution','high',array['track']::text[],
 true,1,1,300,false,true,false,
 'Fill exactly one missing ISRC or duration value on an already-linked active Track from current scoped Recording research.'
);

-- Keep this adapter non-dispatchable until its positive, denial, independent
-- readback, idempotent replay and guarded correction cases pass in Docker.

create function mizizi_private.recording_registry_track_field_candidate_v1(
 p_job uuid,p_policy text,p_field text
) returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public,platform_private,mizizi_private as $$
declare s jsonb; assessment jsonb; isrc_decision uuid; b record;
 decision platform_private.registry_evidence_assertions%rowtype;
 t public.registry_tracks%rowtype; d platform_private.charts2_recording_determination_events_v1%rowtype;
 value_text text; evidence_id uuid; evidence_fp text; evidence_bundle jsonb; field_dimension text;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception using errcode='42501',message='Restricted worker session required'; end if;
 if p_field is null or p_field not in('isrc','duration_ms') then
  return jsonb_build_object('status','held','reason_code','unsupported_track_field'); end if;
 field_dimension:=case when p_field='isrc' then 'isrc' else 'duration' end;
 if not mizizi_private.recording_research_grant_job_v1(p_job,true) then
  return jsonb_build_object('status','held','reason_code','stale_research_scope'); end if;
 -- Reconstruct the same bound job/case context as the Pass 2 assessment
 -- and validate the exact raw policy payload against the Pass 2 digest.
 select j.resource_id case_id,c.workspace_id,c.revision case_revision,c.subject_id recording_id,
  g.id grant_id,g.policy_sha,g.dimensions,j.input_payload
 into b from mizizi_private.recording_research_grant_jobs_v1 x
 join mizizi_private.recording_research_grants_v1 g on g.id=x.grant_id
 join platform_private.jobs j on j.id=x.job_id and j.status='succeeded' and j.locked_by is null
 join mizizi_private.cases c on c.id=j.resource_id and c.subject_id=x.recording_id
 where x.job_id=p_job and c.subject_type='recording' and c.claim_family_key='recording_research'
  and c.case_state in('open','in_progress') and c.current_stage='research'
  and c.revision::text=j.input_payload->>'expected_case_revision'
  and j.command_type='mizizi.case_research_v1' and j.job_type='mizizi.case_research_v1'
  and exists(select 1 from mizizi_private.workspaces w where w.id=c.workspace_id
   and w.status='active' and w.workspace_key='wakilisha-internal')
  and exists(select 1 from platform_private.command_receipts r where r.id=j.command_receipt_id
   and r.resource_id=c.id and r.status='succeeded' and r.command_type=j.command_type);
 if not found or p_policy is null
   or encode(extensions.digest(p_policy,'sha256'),'hex') is distinct from b.policy_sha then
  return jsonb_build_object('status','held','reason_code','stale_research_policy_binding'); end if;
 select * into d from platform_private.charts2_current_determinations_v1()
  where recording_id=b.recording_id and state='confirmed';
 if not found then return jsonb_build_object('status','held','reason_code','stale_determination'); end if;
 select * into t from public.registry_tracks where id=d.canonical_track_id and status='active';
 if d.canonical_track_id is null or not found then
  return jsonb_build_object('status','held','reason_code','track_field_requires_existing_active_link'); end if;
 s:=jsonb_build_object('recordingId',d.recording_id,'caseId',b.case_id,'workspaceId',b.workspace_id,
  'caseRevision',b.case_revision,'determinationEventId',d.id,'determinationRevision',d.revision,
  'policySha',b.policy_sha,'grantId',b.grant_id,'dimensions',to_jsonb(b.dimensions),
  'assertions',d.assertions,'trackId',d.canonical_track_id,
  'title',(select x->>'value' from jsonb_array_elements(d.assertions) x where x->>'field'='title' limit 1),
  'artist',(select x->>'value' from jsonb_array_elements(d.assertions) x where x->>'field'='artist_display' limit 1),
  'registry',jsonb_strip_nulls(jsonb_build_object('isrc',t.isrc)));
 if not mizizi_private.recording_research_grant_dimension_v1(p_job,'registry')
  or not mizizi_private.recording_research_grant_dimension_v1(p_job,field_dimension)
  or not mizizi_private.recording_research_grant_dimension_v1(p_job,'isrc') then
  return jsonb_build_object('status','held','reason_code','track_field_scope_missing'); end if;
 if s->>'trackId' is null then
  return jsonb_build_object('status','held','reason_code','track_field_requires_existing_link'); end if;
 if d.id::text is distinct from s->>'determinationEventId'
  or d.revision<>(s->>'determinationRevision')::integer
  or d.canonical_track_id is distinct from (s->>'trackId')::uuid then
  return jsonb_build_object('status','held','reason_code','stale_determination'); end if;
 if p_field='isrc' then
  select e.id into isrc_decision from platform_private.registry_evidence_assertions e
  join platform_private.registry_mutation_operations o on o.id::text=e.claim_payload->>'operation_id'
   and o.status='succeeded' and o.verifier_status='passed'
   and o.result_payload->>'decision_id'=e.id::text
  where e.subject_type='recording' and e.subject_id=d.recording_id
   and e.claim_key='registry.recording.isrc.admission'
   and e.trust_class='INTERNAL_FACT' and e.recorded_by_principal_key='system:mizizi'
   and e.claim_payload#>>'{assessment,case_id}'=b.case_id::text
   and e.claim_payload#>>'{assessment,research_policy_sha}'=b.policy_sha
  order by e.created_at desc,e.id desc limit 1;
  if isrc_decision is null or not mizizi_private.recording_isrc_decision_current_v1(s,isrc_decision) then
   return jsonb_build_object('status','held','reason_code','isrc_decision_not_current'); end if;
  select * into decision from platform_private.registry_evidence_assertions where id=isrc_decision
   and subject_type='recording' and subject_id=(s->>'recordingId')::uuid
   and claim_key='registry.recording.isrc.admission';
  if not found then return jsonb_build_object('status','held','reason_code','isrc_decision_missing'); end if;
  assessment:=decision.claim_payload->'assessment';
  value_text:=upper(btrim(assessment->>'isrc'));
  evidence_id:=decision.id;
  evidence_fp:=decision.assertion_fingerprint;
  evidence_bundle:=assessment->'evidence';
  if coalesce(value_text,'') !~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$'
   or assessment->>'recording_id' is distinct from s->>'recordingId'
   or assessment->>'determination_id' is distinct from d.id::text
   or assessment->>'determination_revision' is distinct from d.revision::text
   or assessment->>'case_id' is distinct from s->>'caseId'
   or assessment->>'case_revision' is distinct from s->>'caseRevision'
   or assessment->>'research_policy_sha' is distinct from s->>'policySha' then
   return jsonb_build_object('status','held','reason_code','isrc_assessment_binding_mismatch'); end if;
  if t.isrc is not null then
   if upper(btrim(t.isrc))=value_text then
    return jsonb_build_object('status','reused','reason_code','track_isrc_already_matches',
     'recording_id',s->>'recordingId','research_grant_id',s->>'grantId','job_id',p_job,
     'determination_event_id',d.id,'determination_revision',d.revision,'track_id',t.id,
     'field',p_field,'value',value_text,'evidence_id',evidence_id,
     'evidence_fingerprint',evidence_fp,'policy_sha',s->>'policySha',
     'assessment',assessment,'effect_key',encode(extensions.digest((t.id::text||E'\n'||
      'registry.track.recording_research_field.admit'||E'\n'||p_field||E'\n'||
      value_text||E'\n'||evidence_fp||E'\n'||encode(extensions.digest(assessment::text,'sha256'),'hex')||E'\n'||'null'),'sha256'),'hex'));
   end if;
   return jsonb_build_object('status','held','reason_code','existing_track_isrc_conflict');
  end if;
  if exists(select 1 from public.registry_tracks other
    where other.id<>t.id and other.status in('active','draft','needs_review')
     and upper(btrim(other.isrc))=value_text) then
   return jsonb_build_object('status','held','reason_code','isrc_already_bound_to_another_track'); end if;
 else
  assessment:=mizizi_private.recording_grant_duration_assessment_v1(p_job);
  if assessment is null or assessment->>'determination_id' is distinct from d.id::text
   or assessment->>'determination_revision' is distinct from d.revision::text
   or assessment->>'recording_id' is distinct from s->>'recordingId'
   or assessment->>'case_id' is distinct from s->>'caseId'
   or assessment->>'case_revision' is distinct from s->>'caseRevision'
   or assessment->>'research_policy_sha' is distinct from s->>'policySha' then
   return jsonb_build_object('status','held','reason_code','duration_assessment_missing_or_stale'); end if;
  if coalesce(assessment->>'duration_ms','') !~ '^[1-9][0-9]{0,8}$' then
   return jsonb_build_object('status','held','reason_code','duration_assessment_invalid'); end if;
  value_text:=assessment->>'duration_ms';
  evidence_bundle:=assessment->'evidence';
  evidence_id:=nullif(assessment#>>'{evidence,0,id}','')::uuid;
  evidence_fp:=assessment#>>'{evidence,0,fingerprint}';
  if evidence_id is null or evidence_fp is null or jsonb_typeof(evidence_bundle)<>'array'
   or jsonb_array_length(evidence_bundle)<2
   or exists(select 1 from jsonb_array_elements(evidence_bundle) ev
    where not exists(select 1 from platform_private.registry_evidence_assertions e
      where e.id=(ev->>'id')::uuid and e.assertion_fingerprint=ev->>'fingerprint'
       and e.subject_type='recording' and e.subject_id=(s->>'recordingId')::uuid
       and e.claim_key='registry.recording.research'
       and e.claim_payload->>'case_revision'=s->>'caseRevision')) then
   return jsonb_build_object('status','held','reason_code','duration_evidence_missing'); end if;
  if t.duration_ms is not null then
   if t.duration_ms=value_text::integer then
    return jsonb_build_object('status','reused','reason_code','track_duration_already_matches',
     'recording_id',s->>'recordingId','research_grant_id',s->>'grantId','job_id',p_job,
     'determination_event_id',d.id,'determination_revision',d.revision,'track_id',t.id,
     'field',p_field,'value',value_text::integer,'evidence_id',evidence_id,
     'evidence_fingerprint',evidence_fp,'policy_sha',s->>'policySha',
     'assessment',assessment,
     'effect_key',encode(extensions.digest((t.id::text||E'\n'||
      'registry.track.recording_research_field.admit'||E'\n'||p_field||E'\n'||
      value_text||E'\n'||evidence_fp||E'\n'||encode(extensions.digest(assessment::text,'sha256'),'hex')||E'\n'||'null'),'sha256'),'hex'));
   end if;
   return jsonb_build_object('status','held','reason_code','existing_track_duration_conflict');
  end if;
 end if;
 return jsonb_build_object('status','eligible','recording_id',s->>'recordingId',
  'research_grant_id',s->>'grantId','job_id',p_job,'determination_event_id',d.id,
  'determination_revision',d.revision,'track_id',t.id,'field',p_field,'value',
  case when p_field='isrc' then to_jsonb(value_text) else to_jsonb(value_text::integer) end,
  'evidence_id',evidence_id,'evidence_fingerprint',evidence_fp,'evidence_bundle',evidence_bundle,
  'assessment',assessment,'policy_sha',s->>'policySha',
  'effect_key',encode(extensions.digest((t.id::text||E'\n'||
   'registry.track.recording_research_field.admit'||E'\n'||p_field||E'\n'||
   value_text||E'\n'||evidence_fp||E'\n'||encode(extensions.digest(assessment::text,'sha256'),'hex')||E'\n'||'null'),'sha256'),'hex'));
end
$$;
revoke all on function mizizi_private.recording_registry_track_field_candidate_v1(uuid,text,text)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.recording_registry_track_field_candidate_v1(uuid,text,text)
 to mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.issue_recording_registry_track_field_grant_v1(
 p_job uuid,p_policy text,p_field text
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,platform_private,mizizi_private,extensions as $$
declare c jsonb; standing platform_private.system_actor_capability_grants%rowtype;
 plan jsonb; fp text; tfp text; effect text; idem text; g platform_private.registry_execution_grants%rowtype;
 gid uuid; ttl timestamptz; target uuid; attempt integer:=1;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception using errcode='42501',message='Restricted worker session required'; end if;
 c:=mizizi_private.recording_registry_track_field_candidate_v1(p_job,p_policy,p_field);
 if c->>'status'<>'eligible' then return c; end if;
 target:=(c->>'track_id')::uuid;
 select * into standing from platform_private.system_actor_capability_grants
  where actor_key='mizizi' and capability_key='admit_recording_registry_execution'
   and status='active' and valid_from<=now() and expires_at>now()
   and scope->'operation_keys' ? 'registry.track.recording_research_field.admit'
   and scope @> jsonb_build_object('operation_version',1,'max_rows',1,
    'research_grant_id',c->>'research_grant_id') order by created_at desc limit 1;
 if not found then return c||jsonb_build_object('status','held','reason_code','recording_registry_capability_not_active'); end if;
 if not mizizi_private.recording_research_grant_job_v1(p_job,true) then
  return c||jsonb_build_object('status','held','reason_code','research_grant_inactive'); end if;
 effect:=c->>'effect_key';
 plan:=jsonb_build_object('operation_key','registry.track.recording_research_field.admit',
  'operation_version',1,'research_grant_id',c->>'research_grant_id','job_id',p_job,
  'recording_id',c->>'recording_id','determination_event_id',c->>'determination_event_id',
  'determination_revision',c->'determination_revision','track_id',target,'field',p_field,
  'value',c->'value','evidence_assertion_id',c->>'evidence_id',
  'evidence_assertion_fingerprint',c->>'evidence_fingerprint','evidence_bundle',c->'evidence_bundle',
  'assessment',c->'assessment','policy_sha',c->>'policy_sha','policy_payload',p_policy,'effect_key',effect,
  'expected_track_state_fingerprint',platform_private.registry_subject_state_fingerprint('track',target),
  'prior_value',null,'policy_ruleset_version','mizizi-recording-track-field-v1');
 if plan->>'expected_track_state_fingerprint' is null then
  return c||jsonb_build_object('status','held','reason_code','track_state_fingerprint_unavailable'); end if;
 tfp:=encode(extensions.digest(jsonb_build_array(jsonb_build_object('subject_type','track',
  'subject_id',target::text,'expected_state_fingerprint',plan->>'expected_track_state_fingerprint'))::text,'sha256'),'hex');
 idem:='mizizi-recording-track-field:'||effect;
 perform pg_advisory_xact_lock(hashtextextended(idem,0));
 select * into g from platform_private.registry_execution_grants where actor_key='mizizi'
  and operation_key='registry.track.recording_research_field.admit' and operation_version=1
  and left(idempotency_key,length(idem)+1)=idem||':' order by created_at desc,id desc limit 1 for update;
 if found then
  if g.target_set_fingerprint<>tfp or (g.plan_payload-array['execution_attempt']::text[])<>plan then
   raise exception using errcode='23505',message='Track-field execution key is bound to another plan'; end if;
  if exists(select 1 from platform_private.registry_mutation_operations op where op.execution_grant_id=g.id) then
   return c||jsonb_build_object('status','replay','execution_grant_id',g.id,
    'operation_id',(select op.id from platform_private.registry_mutation_operations op where op.execution_grant_id=g.id),
    'operation_status',(select op.status from platform_private.registry_mutation_operations op where op.execution_grant_id=g.id),
    'verifier_status',(select op.verifier_status from platform_private.registry_mutation_operations op where op.execution_grant_id=g.id),
    'execution_attempt',coalesce((g.plan_payload->>'execution_attempt')::integer,1),'effect_key',effect);
  end if;
  if g.status='active' and g.expires_at>now() then
   return c||jsonb_build_object('status','authorized','execution_grant_id',g.id,'effect_key',effect,
    'execution_attempt',coalesce((g.plan_payload->>'execution_attempt')::integer,1)); end if;
  attempt:=coalesce((g.plan_payload->>'execution_attempt')::integer,1)+1;
 end if;
 idem:=idem||':'||attempt::text;
 plan:=plan||jsonb_build_object('execution_attempt',attempt);
 fp:=platform_private.registry_plan_fingerprint(plan);
 ttl:=least(now()+interval '5 minutes',standing.expires_at);
 insert into platform_private.registry_execution_grants(
  actor_key,capability_key,system_actor_capability_grant_id,operation_key,operation_version,
  plan_payload,plan_fingerprint,target_set_fingerprint,max_rows,idempotency_key,status,
  issued_by_user_id,issued_by_principal_key,policy_ruleset_version,issued_at,expires_at
 ) values('mizizi','admit_recording_registry_execution',standing.id,
  'registry.track.recording_research_field.admit',1,plan,fp,tfp,1,idem,'active',null,
  'policy:mizizi-recording-track-field-v1','mizizi-recording-track-field-v1',now(),ttl)
 returning id into gid;
 insert into platform_private.registry_execution_grant_targets(execution_grant_id,subject_type,subject_id,expected_state_fingerprint)
 values(gid,'track',target,plan->>'expected_track_state_fingerprint');
 return c||jsonb_build_object('status','authorized','execution_grant_id',gid,'effect_key',effect,'execution_attempt',attempt);
end
$$;
revoke all on function mizizi_private.issue_recording_registry_track_field_grant_v1(uuid,text,text)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.issue_recording_registry_track_field_grant_v1(uuid,text,text)
 to mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.execute_recording_registry_track_field_v1(p_execution_grant uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,platform_private,mizizi_private,extensions as $$
declare b record; op platform_private.registry_mutation_operations%rowtype;
 g platform_private.registry_execution_grants%rowtype; standing platform_private.system_actor_capability_grants%rowtype;
 p jsonb; c jsonb; t public.registry_tracks%rowtype; ev platform_private.registry_evidence_assertions%rowtype;
 field text; val jsonb; event_id uuid; after_value jsonb; rows_changed integer;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception using errcode='42501',message='Restricted worker session required'; end if;
 select * into strict b from platform_private.begin_registry_mutation_operation('mizizi',p_execution_grant);
 select * into strict op from platform_private.registry_mutation_operations where id=b.operation_id for update;
 if b.idempotent_replay then return jsonb_build_object('operationId',op.id,'status',op.status,
  'verifierStatus',op.verifier_status,'idempotentReplay',true,'result',op.result_payload); end if;
 begin
  select * into strict g from platform_private.registry_execution_grants where id=p_execution_grant;
  p:=g.plan_payload; field:=p->>'field'; val:=p->'value';
  select * into standing from platform_private.system_actor_capability_grants
   where id=g.system_actor_capability_grant_id and actor_key='mizizi'
    and capability_key='admit_recording_registry_execution' and status='active'
    and valid_from<=now() and expires_at>now()
    and scope @> jsonb_build_object('research_grant_id',p->>'research_grant_id') for share;
  if standing.id is null or g.actor_key<>'mizizi'
   or g.operation_key<>'registry.track.recording_research_field.admit' or g.operation_version<>1
   or g.capability_key<>'admit_recording_registry_execution'
   or op.status<>'authorized' or not platform_private.registry_execution_grant_has_current_authority(g.id)
   or not mizizi_private.recording_research_grant_job_v1((p->>'job_id')::uuid,true)
   or field is null or field not in('isrc','duration_ms') then
   raise exception using errcode='42501',message='Current exact Recording Track-field authority is required'; end if;
  -- Registry ISRC is indexed but not globally unique. Serialize writers to the
  -- Track table for the brief null-slot ISRC check and update so a concurrent
  -- Registry writer cannot bind the same code between those two statements.
  if field='isrc' then lock table public.registry_tracks in share row exclusive mode; end if;
  select * into strict t from public.registry_tracks where id=(p->>'track_id')::uuid for update;
  if t.status<>'active' or platform_private.registry_subject_state_fingerprint('track',t.id)
   is distinct from p->>'expected_track_state_fingerprint' then
   raise exception using errcode='40001',message='Registry Track changed after field plan'; end if;
  c:=mizizi_private.recording_registry_track_field_candidate_v1((p->>'job_id')::uuid,
   p->>'policy_payload',field);
  if c->>'status'<>'eligible' or c->>'track_id' is distinct from p->>'track_id'
   or c->'value' is distinct from val or c->>'evidence_id' is distinct from p->>'evidence_assertion_id'
   or c->>'evidence_fingerprint' is distinct from p->>'evidence_assertion_fingerprint'
   or c->'assessment' is distinct from p->'assessment' then
   raise exception using errcode='40001',message='Verified field evidence changed after planning'; end if;
  select * into strict ev from platform_private.registry_evidence_assertions where id=(p->>'evidence_assertion_id')::uuid
   and assertion_fingerprint=p->>'evidence_assertion_fingerprint';
  if field='isrc' then
   if jsonb_typeof(val)<>'string' or val#>>'{}' !~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$'
    or t.isrc is not null or exists(select 1 from public.registry_tracks other
      where other.id<>t.id and other.status in('active','draft','needs_review')
       and upper(btrim(other.isrc))=upper(val#>>'{}')) then
    raise exception using errcode='23514',message='ISRC Track write violates exact empty-slot or cross-Track uniqueness'; end if;
   update public.registry_tracks set isrc=upper(val#>>'{}') where id=t.id and isrc is null;
   after_value:=jsonb_build_object('isrc',upper(val#>>'{}'));
  else
   if jsonb_typeof(val)<>'number' or (val#>>'{}') !~ '^[1-9][0-9]{0,8}$'
    or t.duration_ms is not null then
    raise exception using errcode='23514',message='Duration Track write violates exact empty-slot or value validation'; end if;
   update public.registry_tracks set duration_ms=(val#>>'{}')::integer where id=t.id and duration_ms is null;
   after_value:=jsonb_build_object('duration_ms',(val#>>'{}')::integer);
  end if;
  get diagnostics rows_changed=row_count;
  if rows_changed<>1 then raise exception using errcode='40001',message='Track field was concurrently written'; end if;
  insert into public.registry_canonical_write_events(registry_entity_type,registry_entity_id,
   source_suggestion_id,source_table,field_name,target_path,before_value,after_value,action,status,actor)
  values('track',t.id::text,ev.id::text,'platform_private.registry_evidence_assertions',field,
   'public.registry_tracks.'||field,jsonb_build_object(field,null),after_value,
   'mizizi_recording_track_field_admit','succeeded','system:mizizi') returning id into event_id;
  insert into platform_private.registry_operation_write_events(operation_id,canonical_write_event_id)
   values(op.id,event_id);
  update platform_private.registry_mutation_operations set affected_rows=1,status='succeeded',
   verifier_status='pending',result_payload=jsonb_build_object('track_id',t.id,'field',field,
    'value',val,'evidence_assertion_id',ev.id,'canonical_write_event_id',event_id),
   completed_at=now(),updated_at=now() where id=op.id;
  update mizizi_private.recording_registry_execution_decisions_v1 set status='succeeded',operation_id=op.id,
   canonical_write_event_id=event_id,before_value=jsonb_build_object(field,null),proposed_value=after_value,
   updated_at=now() where research_grant_id=(p->>'research_grant_id')::uuid
    and job_id=(p->>'job_id')::uuid and action_key='track_field' and effect_key=p->>'effect_key';
  return jsonb_build_object('operationId',op.id,'status','succeeded','verifierStatus','pending',
   'canonicalWriteEventId',event_id,'field',field);
 exception when others then
  update platform_private.registry_mutation_operations set status='failed',verifier_status='failed',
   error_code=sqlstate,error_message=left(sqlerrm,1000),completed_at=now(),updated_at=now()
   where id=op.id and status in('authorized','executing');
  update mizizi_private.recording_registry_execution_decisions_v1 set status='failed',
   reason_code='track_field_execution_failed',reason=left(sqlerrm,1000),operation_id=op.id,updated_at=now()
   where operation_id=op.id or (research_grant_id=(p->>'research_grant_id')::uuid
    and job_id=(p->>'job_id')::uuid and action_key='track_field' and effect_key=p->>'effect_key');
  return jsonb_build_object('operationId',op.id,'status','failed','reasonCode','track_field_execution_failed');
 end;
end
$$;
revoke all on function mizizi_private.execute_recording_registry_track_field_v1(uuid)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.execute_recording_registry_track_field_v1(uuid)
 to mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.verify_recording_registry_track_field_v1(p_operation uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,platform_private,mizizi_private as $$
declare op platform_private.registry_mutation_operations%rowtype; g platform_private.registry_execution_grants%rowtype;
 p jsonb; field text; val jsonb; t public.registry_tracks%rowtype; ev platform_private.registry_evidence_assertions%rowtype;
 events integer; valid_events integer; fail text; source_evidence uuid;
 s jsonb; current_d platform_private.charts2_recording_determination_events_v1%rowtype;
 decision_op platform_private.registry_mutation_operations%rowtype; evidence_item jsonb;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception using errcode='42501',message='Restricted worker session required'; end if;
 select * into op from platform_private.registry_mutation_operations where id=p_operation for update;
 if not found or op.actor_key<>'mizizi'
  or op.operation_key<>'registry.track.recording_research_field.admit' then
  raise exception using errcode='P0002',message='Recording Track-field operation not found'; end if;
 if op.status='compensated' then
  return jsonb_build_object('operationId',op.id,'status','corrected','idempotentReplay',true,
   'correctionWriteEventId',op.result_payload#>>'{correction,canonical_write_event_id}');
 end if;
 if op.verifier_status='passed' then return jsonb_build_object('operationId',op.id,'status','verified','idempotentReplay',true); end if;
 select * into g from platform_private.registry_execution_grants where id=op.execution_grant_id;
 if not found or op.status<>'succeeded' or op.affected_rows<>1 then fail:='operation_not_succeeded_once'; end if;
 p:=g.plan_payload; field:=p->>'field'; val:=p->'value'; source_evidence:=(p->>'evidence_assertion_id')::uuid;
 if fail is null and (
   g.actor_key<>'mizizi' or g.capability_key<>'admit_recording_registry_execution'
   or g.operation_key<>'registry.track.recording_research_field.admit' or g.operation_version<>1
   or g.max_rows<>1 or g.required_user_capability_key is not null
   or op.plan_fingerprint is distinct from g.plan_fingerprint
   or g.plan_fingerprint is distinct from platform_private.registry_plan_fingerprint(p)
    or p->>'policy_payload' is null
    or encode(extensions.digest(p->>'policy_payload','sha256'),'hex') is distinct from p->>'policy_sha'
   or (select count(*) from platform_private.registry_execution_grant_targets target_row
       where target_row.execution_grant_id=g.id)<>1
   or not exists(select 1 from platform_private.registry_execution_grant_targets target_row
       where target_row.execution_grant_id=g.id and target_row.subject_type='track'
        and target_row.subject_id=(p->>'track_id')::uuid
        and target_row.expected_state_fingerprint is not distinct from p->>'expected_track_state_fingerprint')
   or not exists(select 1 from platform_private.system_actor_capability_grants capability
       where capability.id=g.system_actor_capability_grant_id and capability.actor_key='mizizi'
        and capability.capability_key='admit_recording_registry_execution'
        and capability.scope @> jsonb_build_object('research_grant_id',p->>'research_grant_id')
        and capability.scope->'operation_keys' ? g.operation_key
        and capability.scope->>'operation_version'='1' and capability.scope->>'max_rows'='1'
        and g.issued_at>=capability.valid_from and g.issued_at<capability.expires_at
        and op.started_at>=capability.valid_from and op.started_at<capability.expires_at
        and op.started_at>=g.issued_at and op.started_at<g.expires_at
        and (capability.revoked_at is null or op.started_at<capability.revoked_at)
        and g.expires_at<=capability.expires_at)
 ) then fail:='execution_authority_mismatch'; end if;
 if fail is null then
  if not mizizi_private.recording_research_grant_job_v1((p->>'job_id')::uuid,true)
   or not exists(select 1 from mizizi_private.recording_research_grant_jobs_v1 x
     join mizizi_private.recording_research_grants_v1 rg on rg.id=x.grant_id
     join platform_private.jobs j on j.id=x.job_id
     join mizizi_private.cases c on c.id=j.resource_id and c.subject_id=x.recording_id
     where x.job_id=(p->>'job_id')::uuid and x.grant_id=(p->>'research_grant_id')::uuid
      and x.recording_id=(p->>'recording_id')::uuid
      and c.revision=(p->'assessment'->>'case_revision')::integer
      and c.id=(p->'assessment'->>'case_id')::uuid
      and c.workspace_id=(p->'assessment'->>'workspace_id')::uuid
      and rg.policy_sha=p->>'policy_sha') then
   fail:='research_scope_or_case_revision_stale';
  end if;
 end if;
 if fail is null then
  select * into ev from platform_private.registry_evidence_assertions e
   where e.id=source_evidence and e.assertion_fingerprint=p->>'evidence_assertion_fingerprint';
  if not found or e.subject_type<>'recording' or e.subject_id<>(p->>'recording_id')::uuid
   or e.recorded_by_principal_key<>'system:mizizi' then
   fail:='track_field_source_evidence_missing_after_write';
  elsif field='isrc' and (e.claim_key<>'registry.recording.isrc.admission'
    or e.trust_class<>'INTERNAL_FACT'
    or e.claim_payload->>'operation_id' is null
    or e.claim_payload->'assessment' is distinct from p->'assessment'
    or p->'assessment'->>'isrc' is distinct from p->>'value') then
   fail:='isrc_decision_evidence_mismatch';
  elsif field='duration_ms' and (e.claim_key<>'registry.recording.research'
    or e.claim_payload->>'case_revision' is distinct from p->'assessment'->>'case_revision'
    or (p->'assessment'->>'duration_ms')::integer is distinct from (p->>'value')::integer) then
   fail:='duration_research_evidence_mismatch';
  end if;
  if fail is null and (jsonb_typeof(p->'evidence_bundle')<>'array'
    or p->'evidence_bundle' is distinct from p#>'{assessment,evidence}'
    or jsonb_array_length(coalesce(p->'evidence_bundle','[]'::jsonb))=0) then
   fail:='track_field_evidence_bundle_mismatch';
  end if;
  if fail is null then
   s:=mizizi_private.recording_enrichment_subject_v1((p->>'job_id')::uuid,p->>'policy_payload');
   if s is null or s->>'recordingId' is distinct from p->>'recording_id'
    or s->>'caseId' is distinct from p->'assessment'->>'case_id'
    or s->>'workspaceId' is distinct from p->'assessment'->>'workspace_id'
    or s->>'caseRevision' is distinct from p->'assessment'->>'case_revision'
    or s->>'determinationEventId' is distinct from p->>'determination_event_id'
    or s->>'determinationRevision' is distinct from p->>'determination_revision'
     or s->>'policySha' is distinct from p->>'policy_sha' then
    fail:='current_recording_or_determination_binding_mismatch';
   end if;
  end if;
  if fail is null and field='isrc' then
   select * into decision_op from platform_private.registry_mutation_operations
    where id=(ev.claim_payload->>'operation_id')::uuid;
   if not found or decision_op.actor_key<>'mizizi' or decision_op.status<>'succeeded'
    or decision_op.verifier_status<>'passed'
    or decision_op.result_payload->>'decision_id' is distinct from ev.id::text
    or ev.claim_payload#>>'{assessment,recording_id}' is distinct from p->>'recording_id'
    or ev.claim_payload#>>'{assessment,determination_id}' is distinct from p->>'determination_event_id'
    or ev.claim_payload#>>'{assessment,determination_revision}' is distinct from p->>'determination_revision'
    or ev.claim_payload#>>'{assessment,case_id}' is distinct from p->'assessment'->>'case_id'
    or ev.claim_payload#>>'{assessment,case_revision}' is distinct from p->'assessment'->>'case_revision'
    or ev.claim_payload#>>'{assessment,research_policy_sha}' is distinct from p->>'policy_sha'
    or mizizi_private.recording_isrc_decision_current_v1(s,ev.id) is not true then
    fail:='current_isrc_decision_or_evidence_bundle_mismatch';
   end if;
  end if;
  if fail is null and field='duration_ms' and exists(
    select 1 from jsonb_array_elements(p->'evidence_bundle') item
     where not exists(select 1 from mizizi_private.recording_research_receipts_v1(s) current_receipt
       where current_receipt.id::text=item->>'id'
        and current_receipt.assertion_fingerprint=item->>'fingerprint'
        and current_receipt.claim_key='registry.recording.research'
        and current_receipt.claim_payload->>'standing'='candidate')) then
   fail:='duration_evidence_bundle_withdrawn_or_stale';
  end if;
 end if;
 if fail is null then
  select * into t from public.registry_tracks where id=(p->>'track_id')::uuid;
  if not found or t.status<>'active'
   or (field='isrc' and upper(btrim(t.isrc)) is distinct from upper(p->>'value'))
   or (field='duration_ms' and t.duration_ms is distinct from (p->>'value')::integer)
  then fail:='canonical_track_field_readback_mismatch'; end if;
 end if;
 if fail is null then
  select count(*)::integer into events from platform_private.registry_operation_write_events where operation_id=op.id;
  select count(*)::integer into valid_events from platform_private.registry_operation_write_events oe
   join public.registry_canonical_write_events ce on ce.id=oe.canonical_write_event_id
   where oe.operation_id=op.id and ce.registry_entity_type='track'
    and ce.registry_entity_id=(p->>'track_id') and ce.source_suggestion_id=source_evidence::text
    and ce.source_table='platform_private.registry_evidence_assertions' and ce.field_name=field
    and ce.target_path='public.registry_tracks.'||field
    and ce.action='mizizi_recording_track_field_admit' and ce.status='succeeded'
    and ce.actor='system:mizizi' and ce.before_value=jsonb_build_object(field,null)
    and ce.after_value=jsonb_build_object(field,p->'value');
  if events<>1 or valid_events<>1 then fail:='canonical_write_event_causality_mismatch'; end if;
 end if;
 if fail is null then
  update platform_private.registry_mutation_operations set verifier_status='passed',
   result_payload=result_payload||jsonb_build_object('verification',jsonb_build_object('status','passed','verified_at',clock_timestamp())),updated_at=now()
   where id=op.id;
  update mizizi_private.recording_registry_execution_decisions_v1 set status='verified',
   reason_code='canonical_track_field_verified',reason='Current evidence and exact canonical Track field readback matched the write receipt.',updated_at=now()
   where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','verified');
 end if;
 update platform_private.registry_mutation_operations set verifier_status='failed',error_code='recording_track_field_verification_failed',
  error_message=fail,updated_at=now() where id=op.id;
 update mizizi_private.recording_registry_execution_decisions_v1 set status='correction_required',
  reason_code=fail,reason='Track-field mutation requires exact guarded correction or conflict review.',updated_at=now()
  where operation_id=op.id;
 return jsonb_build_object('operationId',op.id,'status','correction_required','reasonCode',fail);
end
$$;
revoke all on function mizizi_private.verify_recording_registry_track_field_v1(uuid)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.verify_recording_registry_track_field_v1(uuid)
 to mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.correct_recording_registry_track_field_v1(p_operation uuid)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,platform_private,mizizi_private as $$
declare op platform_private.registry_mutation_operations%rowtype; g platform_private.registry_execution_grants%rowtype;
 p jsonb; field text; t public.registry_tracks%rowtype; event_row public.registry_canonical_write_events%rowtype;
 event_id uuid; event_count integer;
 dependents integer:=0; before_val jsonb; after_val jsonb; rows_changed integer;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception using errcode='42501',message='Restricted worker session required'; end if;
 select * into op from platform_private.registry_mutation_operations where id=p_operation for update;
 if not found or op.actor_key<>'mizizi' or op.operation_key<>'registry.track.recording_research_field.admit'
 then raise exception using errcode='P0002',message='Recording Track-field operation not found'; end if;
 if op.status='compensated' then return jsonb_build_object('operationId',op.id,'status','corrected','idempotentReplay',true); end if;
 if op.status<>'succeeded' or op.verifier_status<>'failed' or op.affected_rows<>1 then
  raise exception using errcode='55000',message='Only one failed-verification Track-field write can be corrected'; end if;
 select * into strict g from platform_private.registry_execution_grants where id=op.execution_grant_id;
 p:=g.plan_payload; field:=p->>'field';
 select * into t from public.registry_tracks where id=(p->>'track_id')::uuid for update;
 if not found or t.status<>'active' then
  update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',
   reason_code='correction_preserves_missing_or_inactive_track',
   reason='The target Track is missing or inactive; no field correction was attempted.',updated_at=now()
   where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_preserves_missing_or_inactive_track');
 end if;
 select count(*)::integer into event_count from platform_private.registry_operation_write_events where operation_id=op.id;
 if event_count<>1 then
  update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',
   reason_code='correction_write_history_ambiguous',reason='Correction stopped because the original write receipt is ambiguous.',updated_at=now()
   where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_write_history_ambiguous');
 end if;
 select ce.* into event_row from platform_private.registry_operation_write_events oe
  join public.registry_canonical_write_events ce on ce.id=oe.canonical_write_event_id
  where oe.operation_id=op.id;
 if not found or event_row.registry_entity_type<>'track'
  or event_row.registry_entity_id is distinct from p->>'track_id'
  or event_row.source_suggestion_id is distinct from p->>'evidence_assertion_id'
  or event_row.source_table<>'platform_private.registry_evidence_assertions'
  or event_row.field_name is distinct from field
  or event_row.target_path is distinct from 'public.registry_tracks.'||field
  or event_row.before_value is distinct from jsonb_build_object(field,null)
  or event_row.after_value is distinct from jsonb_build_object(field,p->'value')
  or event_row.action<>'mizizi_recording_track_field_admit'
  or event_row.status<>'succeeded' or event_row.actor<>'system:mizizi' then
  update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',
   reason_code='correction_write_receipt_mismatch',
   reason='Correction stopped because the original canonical write receipt does not exactly describe this field operation.',updated_at=now()
   where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_write_receipt_mismatch');
 end if;
 -- An ISRC can justify a later provider link. Preserve all state and refuse to
 -- remove the prerequisite while any dependent operation is still written.
 if field='isrc' then
  select count(*)::integer into dependents from platform_private.registry_mutation_operations child
   join platform_private.registry_execution_grants cg on cg.id=child.execution_grant_id
   where child.actor_key='mizizi' and child.status in('executing','succeeded','compensating')
    and child.affected_rows>0
    and child.operation_key in('registry.track.provider_link.recording_research_admit',
      'registry.track.recording_research_media_asset_bind')
    and cg.plan_payload->>'track_id'=p->>'track_id'
    and child.id<>op.id;
  dependents:=dependents+(select count(*)::integer from platform_private.registry_mutation_operations child
   join platform_private.registry_execution_grants cg on cg.id=child.execution_grant_id
   where child.actor_key='mizizi' and child.operation_key='registry.track.recording_research_link'
    and child.status in('executing','succeeded','compensating') and child.affected_rows>0
    and cg.plan_payload->>'track_id'=p->>'track_id' and child.id<>op.id);
  dependents:=dependents+(select count(*)::integer from platform_private.registry_execution_grants child_grant
   where child_grant.actor_key='mizizi' and child_grant.operation_key in(
    'registry.track.provider_link.recording_research_admit','registry.track.recording_research_media_asset_bind',
    'registry.track.recording_research_link') and child_grant.status='active' and child_grant.expires_at>now()
    and child_grant.plan_payload->>'track_id'=p->>'track_id'
    and not exists(select 1 from platform_private.registry_mutation_operations child
     where child.execution_grant_id=child_grant.id));
  dependents:=dependents+(select count(*)::integer from public.registry_track_provider_links l
   where l.track_id=(p->>'track_id')::uuid and l.match_status='matched');
  if dependents>0 then
   update mizizi_private.recording_registry_execution_decisions_v1 set status='correction_required',
    reason_code='correction_preserves_dependent_provider_link',
    reason='The ISRC field has a dependent provider-link operation; reverse dependency verification is required before correction.',updated_at=now()
    where operation_id=op.id;
   return jsonb_build_object('operationId',op.id,'status','correction_required','reasonCode','correction_preserves_dependent_provider_link');
  end if;
 end if;
 if t.status<>'active'
  or (field='isrc' and upper(btrim(t.isrc)) is distinct from upper(p->>'value'))
  or (field='duration_ms' and t.duration_ms is distinct from (p->>'value')::integer) then
  update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',
   reason_code='correction_preserves_intervening_change',
   reason='Current Track field differs from the exact machine-written value; intervening state was preserved.',updated_at=now()
   where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_preserves_intervening_change');
 end if;
 if exists(select 1 from public.registry_canonical_write_events later_event
   where later_event.id<>event_row.id and later_event.registry_entity_type='track'
    and later_event.registry_entity_id=p->>'track_id' and later_event.field_name=field
    and later_event.status='succeeded' and later_event.created_at>=event_row.created_at) then
  update mizizi_private.recording_registry_execution_decisions_v1 set status='conflict',
   reason_code='correction_preserves_later_field_event',
   reason='A same-field canonical event may be concurrent or later than the machine write; the Track field was preserved.',updated_at=now()
   where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_preserves_later_field_event');
 end if;
 before_val:=jsonb_build_object(field,p->'value'); after_val:=jsonb_build_object(field,null);
 if field='isrc' then
  update public.registry_tracks set isrc=null where id=t.id and upper(btrim(isrc))=upper(p->>'value');
 else
  update public.registry_tracks set duration_ms=null where id=t.id and duration_ms=(p->>'value')::integer;
 end if;
 get diagnostics rows_changed=row_count;
 if rows_changed<>1 then raise exception using errcode='40001',message='Track field changed during correction'; end if;
 insert into public.registry_canonical_write_events(registry_entity_type,registry_entity_id,
  source_suggestion_id,source_table,field_name,target_path,before_value,after_value,action,status,actor)
 select 'track',p->>'track_id',p->>'evidence_assertion_id','platform_private.registry_evidence_assertions',field,
  'public.registry_tracks.'||field,before_val,after_val,'mizizi_recording_track_field_correct','succeeded','system:mizizi'
 returning id into event_id;
 insert into platform_private.registry_operation_write_events(operation_id,canonical_write_event_id)
  values(op.id,event_id);
 if (field='isrc' and exists(select 1 from public.registry_tracks where id=t.id and isrc is not null))
  or (field='duration_ms' and exists(select 1 from public.registry_tracks where id=t.id and duration_ms is not null))
  or not exists(select 1 from public.registry_canonical_write_events where id=event_id
   and field_name=field and target_path='public.registry_tracks.'||field
   and before_value=before_val and after_value=after_val and action='mizizi_recording_track_field_correct'
   and status='succeeded' and actor='system:mizizi') then
  raise exception using errcode='23514',message='Track field correction readback failed'; end if;
 update platform_private.registry_mutation_operations set status='compensated',verifier_status='passed',
  affected_rows=0,result_payload=result_payload||jsonb_build_object('correction',jsonb_build_object(
   'status','corrected','canonical_write_event_id',event_id,'corrected_at',clock_timestamp())),updated_at=now()
  where id=op.id;
 update mizizi_private.recording_registry_execution_decisions_v1 set status='corrected',
  correction_write_event_id=event_id,reason_code='failed_verification_compensated',
  reason='The exact null-to-value Track field write was reversed after failed verification and receipted.',updated_at=now()
  where operation_id=op.id;
 return jsonb_build_object('operationId',op.id,'status','corrected','correctionWriteEventId',event_id);
end
$$;
revoke all on function mizizi_private.correct_recording_registry_track_field_v1(uuid)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.correct_recording_registry_track_field_v1(uuid)
 to mizizi_worker_a,mizizi_worker_b;

create function mizizi_private.plan_recording_grant_registry_track_fields_v1(p_grant uuid,p_policy text)
returns jsonb language plpgsql security definer
set search_path=pg_catalog,platform_private,mizizi_private,extensions as $$
declare b record; field text; dimension text; c jsonb; issued jsonb; result jsonb:='[]'::jsonb; effect text;
 issued_track_ids uuid[]:='{}'::uuid[];
begin
 if mizizi_private.is_recording_worker_login_v1() is not true
  or not mizizi_private.recording_research_grant_active_v1(p_grant) then
  raise exception using errcode='42501',message='Active worker Recording grant required'; end if;
 for b in select j.id job_id,b.recording_id from mizizi_private.recording_research_grant_jobs_v1 b
  join platform_private.jobs j on j.id=b.job_id and j.status='succeeded'
  where b.grant_id=p_grant order by b.recording_id loop
  for field,dimension in select * from(values('isrc','isrc'),('duration_ms','duration')) as f(field,dimension) loop
   if not mizizi_private.recording_research_grant_dimension_v1(b.job_id,dimension) then continue; end if;
   c:=mizizi_private.recording_registry_track_field_candidate_v1(b.job_id,p_policy,field);
   if c->>'status'='eligible' then
    -- Multiple fields can be eligible against one Track snapshot. Only issue the
    -- first grant per target in this pass; the worker re-plans after its write
    -- so every following field receives a current whole-Track fingerprint.
    if c->>'track_id' is not null and (c->>'track_id')::uuid=any(issued_track_ids) then
     continue;
    end if;
    issued:=mizizi_private.issue_recording_registry_track_field_grant_v1(b.job_id,p_policy,field);
    effect:=issued->>'effect_key';
    if issued->>'status'='authorized' then
     insert into mizizi_private.recording_registry_execution_decisions_v1(
      research_grant_id,job_id,recording_id,determination_event_id,determination_revision,
      action_key,target_track_id,evidence_id,evidence_fingerprint,effect_key,status,reason_code,reason,
      before_value,proposed_value,execution_grant_id,execution_attempt
     ) values(p_grant,b.job_id,b.recording_id,(issued->>'determination_event_id')::uuid,
      (issued->>'determination_revision')::integer,'track_field',(issued->>'track_id')::uuid,
      (issued->>'evidence_id')::uuid,issued->>'evidence_fingerprint',effect,'authorized','exact_plan_authorized',
      'One missing Track field was bound to current evidence and a short-lived exact execution grant.',
      jsonb_build_object(field,null),jsonb_build_object(field,issued->'value'),
      (issued->>'execution_grant_id')::uuid,coalesce((issued->>'execution_attempt')::integer,1))
     on conflict(research_grant_id,job_id,action_key,effect_key) do update set
      status='authorized',reason_code='exact_plan_authorized',reason=excluded.reason,
      execution_grant_id=excluded.execution_grant_id,execution_attempt=excluded.execution_attempt,
      operation_id=null,canonical_write_event_id=null,updated_at=now();
    elsif issued->>'status'='replay' then
     update mizizi_private.recording_registry_execution_decisions_v1 d set
      execution_grant_id=(issued->>'execution_grant_id')::uuid,operation_id=(issued->>'operation_id')::uuid,
      status=case when issued->>'operation_status'='succeeded' and issued->>'verifier_status'='passed' then 'verified'
       when issued->>'operation_status'='succeeded' then 'succeeded'
       when issued->>'operation_status'='compensated' then 'corrected'
       when issued->>'operation_status'='rejected' then 'conflict'
       when issued->>'operation_status'='failed' then 'failed' else 'authorized' end,
      reason_code='exact_effect_replay',reason='The exact Track-field operation was read from its prior receipt.',updated_at=now()
     where d.research_grant_id=p_grant and d.job_id=b.job_id and d.action_key='track_field' and d.effect_key=effect;
    end if;
    if issued->>'track_id' is not null and (
     issued->>'status'='authorized'
     or (issued->>'status'='replay' and coalesce(issued->>'operation_status','') not in('failed','rejected','compensated'))
    ) then
     issued_track_ids:=array_append(issued_track_ids,(issued->>'track_id')::uuid);
    end if;
    result:=result||jsonb_build_array(issued);
   elsif c->>'status'='reused' then
    effect:=c->>'effect_key';
    insert into mizizi_private.recording_registry_execution_decisions_v1(
     research_grant_id,job_id,recording_id,determination_event_id,determination_revision,
     action_key,target_track_id,evidence_id,evidence_fingerprint,effect_key,status,reason_code,reason,before_value,proposed_value
    ) values(p_grant,b.job_id,b.recording_id,(c->>'determination_event_id')::uuid,
     (c->>'determination_revision')::integer,'track_field',(c->>'track_id')::uuid,
     (c->>'evidence_id')::uuid,c->>'evidence_fingerprint',effect,'reused',c->>'reason_code',
     'The Registry Track field already matches current verified research.',jsonb_build_object(field,c->'value'),jsonb_build_object(field,c->'value'))
    on conflict(research_grant_id,job_id,action_key,effect_key) do update set status='reused',reason_code=excluded.reason_code,
     reason=excluded.reason,updated_at=now()
     where mizizi_private.recording_registry_execution_decisions_v1.status not in('verified','succeeded','corrected');
    result:=result||jsonb_build_array(c||jsonb_build_object('effect_key',effect));
   else
    effect:=encode(extensions.digest((b.recording_id::text||E'\n'||field||E'\n'||coalesce(c->>'reason_code','candidate_missing')),'sha256'),'hex');
    insert into mizizi_private.recording_registry_execution_decisions_v1(
     research_grant_id,job_id,recording_id,determination_event_id,determination_revision,
     action_key,effect_key,status,reason_code,reason
    ) values(p_grant,b.job_id,b.recording_id,
     (select (x->>'determinationEventId')::uuid from jsonb_array_elements((select targets from mizizi_private.recording_research_grants_v1 where id=p_grant)) x where x->>'recordingId'=b.recording_id::text limit 1),
     (select (x->>'determinationRevision')::integer from jsonb_array_elements((select targets from mizizi_private.recording_research_grants_v1 where id=p_grant)) x where x->>'recordingId'=b.recording_id::text limit 1),
     'track_field',effect,'held',coalesce(c->>'reason_code','track_field_held'),
     'Track-field plan held: '||coalesce(c->>'reason_code','candidate_missing'))
    on conflict(research_grant_id,job_id,action_key,effect_key) do update set status='held',reason_code=excluded.reason_code,
     reason=excluded.reason,updated_at=now();
    result:=result||jsonb_build_array(c||jsonb_build_object('field',field,'effect_key',effect));
   end if;
  end loop;
 end loop;
 return result;
end
$$;
revoke all on function mizizi_private.plan_recording_grant_registry_track_fields_v1(uuid,text)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function mizizi_private.plan_recording_grant_registry_track_fields_v1(uuid,text)
 to mizizi_worker_a,mizizi_worker_b;


-- D/E: explicit contribution/membership holds and rights-cleared artwork binding.
do $preflight$
begin
  if to_regclass('mizizi_private.recording_registry_execution_decisions_v1') is null
     or to_regclass('mizizi_private.recording_research_grants_v1') is null
     or to_regclass('mizizi_private.recording_research_grant_jobs_v1') is null
     or to_regclass('public.registry_tracks') is null
     or to_regclass('public.registry_media_assets') is null
     or to_regclass('public.registry_canonical_write_events') is null
     or to_regclass('platform_private.registry_operation_write_events') is null
     or to_regprocedure('mizizi_private.recording_enrichment_subject_v1(uuid,text)') is null
     or to_regprocedure('mizizi_private.recording_enrichment_assessment_v1(uuid,text)') is null
     or to_regprocedure('mizizi_private.recording_registry_provider_link_candidate_v1(uuid,text,text)') is null
     or to_regprocedure('mizizi_private.is_recording_worker_login_v1()') is null
     or to_regprocedure('platform_private.begin_registry_mutation_operation(text,uuid)') is null
     or to_regprocedure('platform_private.registry_subject_state_fingerprint(text,uuid)') is null
     or to_regprocedure('platform_private.registry_plan_fingerprint(jsonb)') is null
  then
    raise exception 'STOP: D/E adapter dependencies are incomplete';
  end if;

  if to_regprocedure('mizizi_private.recording_registry_de_candidate_v1(uuid,text,text)') is not null
     or to_regprocedure('mizizi_private.issue_recording_registry_de_execution_grant_v1(uuid,text,text,uuid)') is not null
     or to_regprocedure('mizizi_private.execute_recording_registry_media_asset_bind_v1(uuid)') is not null
     or to_regprocedure('mizizi_private.verify_recording_registry_media_asset_bind_v1(uuid)') is not null
     or to_regprocedure('mizizi_private.correct_recording_registry_media_asset_bind_v1(uuid)') is not null
  then
    raise exception 'STOP: D/E adapter already exists';
  end if;
end
$preflight$;

insert into platform_private.registry_operation_types(
  operation_key,operation_version,capability_key,risk_class,allowed_subject_types,
  requires_existing_target,max_targets,max_rows_ceiling,max_grant_ttl_seconds,
  requires_human_approval,requires_verifier,enabled,description
)
values(
  'registry.track.recording_research_media_asset_bind',1,
  'admit_recording_registry_execution','high',array['track']::text[],
  true,1,1,300,false,true,false,
  'Bind one exact active KE Track-artwork asset whose existing Registry rights status is cleared.'
);

-- Keep this adapter non-dispatchable until its positive, denial, independent
-- readback, idempotent replay and guarded correction cases pass in Docker.

update platform_private.system_actors
set capability_profile=jsonb_set(
  coalesce(capability_profile,'{}'::jsonb),
  '{operation_family}',
  (
    select jsonb_agg(value order by value::text)
    from (
      select distinct value
      from jsonb_array_elements(
        coalesce(capability_profile->'operation_family','[]'::jsonb)
        || jsonb_build_array('registry.track.recording_research_media_asset_bind/v1',
          'registry.track.provider_link.recording_research_admit/v1',
          'registry.track.recording_research_link/v1',
          'registry.track.recording_research_create/v1',
          'registry.release.recording_research_create/v1',
          'registry.track.recording_research_field.admit/v1')
      ) operation(value)
    ) family
  ),
  true
)
where actor_key='mizizi' and status='active';

create function mizizi_private.recording_registry_de_candidate_v1(
  p_job uuid,p_policy text,p_action text
)
returns jsonb
language plpgsql
stable
security definer
set search_path=pg_catalog,public,platform_private,mizizi_private,extensions
as $candidate$
declare
  s jsonb;
  a jsonb;
  c jsonb;
  e platform_private.registry_evidence_assertions%rowtype;
  t public.registry_tracks%rowtype;
  asset public.registry_media_assets%rowtype;
  v_media_count integer;
  v_asset_id uuid;
  v_current_fingerprint text;
  v_asset_fingerprint text;
  v_artwork_ref text;
  v_provider_link_count integer;
  v_album_id text;
  v_song_id text;
  v_release_count integer;
  v_release_id uuid;
  v_membership_count integer;
begin
  if mizizi_private.is_recording_worker_login_v1() is not true then
    raise exception using errcode='42501',message='Restricted worker session required';
  end if;
  if p_action not in ('track_artist_credit','release_track_membership','media_asset_binding') then
    raise exception using errcode='22023',message='Unsupported D/E action';
  end if;
  s:=mizizi_private.recording_enrichment_subject_v1(p_job,p_policy);
  if s is null or not mizizi_private.recording_research_grant_job_v1(p_job,true) then
    return jsonb_build_object('status','held','reason_code','stale_research_scope');
  end if;

  -- Retained research has a display credit string, not a canonical contributor
  -- or Work identity. Existing contribution admission requires a reviewed,
  -- corroborated/confirmed attestation and Admin authority.
  if p_action='track_artist_credit' then
    return jsonb_build_object(
      'status','held','reason_code','canonical_person_and_reviewed_contribution_attestation_missing',
      'reason','Retained composer/performer names do not establish a canonical person or Work. The existing contribution command requires a corroborated or confirmed Registry contribution attestation.'
    );
  end if;

  c:=mizizi_private.recording_registry_provider_link_candidate_v1(p_job,p_policy,null);
  if c->>'status'<>'eligible' then
    return c||jsonb_build_object('status','held',
      'reason_code',coalesce(c->>'reason_code','current_track_identity_not_verified'));
  end if;
  a:=mizizi_private.recording_enrichment_assessment_v1(p_job,p_policy);
  if a is null then
    return c||jsonb_build_object('status','held','reason_code','current_assessment_missing');
  end if;
  select assertion.* into e
  from platform_private.registry_evidence_assertions assertion
  where assertion.id=(c->>'evidence_id')::uuid
    and assertion.assertion_fingerprint=c->>'evidence_fingerprint'
    and assertion.subject_type='recording'
    and assertion.subject_id=(s->>'recordingId')::uuid
    and assertion.claim_key='registry.recording.research'
    and assertion.recorded_by_principal_key='system:mizizi';
  if not found then
    return c||jsonb_build_object('status','held','reason_code','current_identity_evidence_missing');
  end if;

  if p_action='release_track_membership' then
    -- The immutable, job-bound Apple snapshot may retain disc and track
    -- positions. It does not itself authorize a Registry write: existing
    -- `registry.release_track_set.replace` replaces the complete set, and a
    -- new active membership has a public-facing consequence. Hold until the
    -- one-row operation, verifier/correction and display gate are reviewed.
    if not mizizi_private.recording_research_grant_dimension_v1(p_job,'release') then
      return c||jsonb_build_object('status','held','reason_code','release_scope_missing');
    end if;
    return c||jsonb_build_object(
      'status','held','reason_code','release_membership_add_operation_not_enabled',
      'reason','A retained Apple snapshot may establish exact position, but no add-only machine operation with its own readback, correction and display decision is enabled.'
    );
  end if;

  if not mizizi_private.recording_research_grant_dimension_v1(p_job,'artwork') then
    return c||jsonb_build_object('status','held','reason_code','artwork_scope_missing');
  end if;
  v_artwork_ref:=e.claim_payload#>>'{observation,artworkRef}';
  if not mizizi_private.recording_research_media_ref_v1(
       e.claim_payload->>'provider','artworkRef',v_artwork_ref)
  then
    return c||jsonb_build_object('status','held','reason_code','validated_artwork_reference_missing');
  end if;
  select count(*)::integer into v_provider_link_count
  from public.registry_track_provider_links link
  where link.track_id=(c->>'track_id')::uuid
    and link.provider_key=e.claim_payload->>'provider'
    and link.provider_track_id=e.claim_payload->>'provider_object_id'
    and link.match_status='matched'
    and (link.storefront is null or lower(link.storefront)='ke');
  if v_provider_link_count<>1 then
    return c||jsonb_build_object('status','held','reason_code',
      case when v_provider_link_count=0 then 'matched_provider_link_required'
           else 'matched_provider_link_ambiguous' end);
  end if;
  select track.* into t
  from public.registry_tracks track
  where track.id=(c->>'track_id')::uuid and track.status='active';
  if not found then
    return c||jsonb_build_object('status','held','reason_code','active_track_missing');
  end if;
  if nullif(btrim(t.artwork_url),'') is null then
    return c||jsonb_build_object('status','held','reason_code','retained_track_artwork_url_missing');
  end if;
  select count(*)::integer,(array_agg(media.id order by media.id))[1]
    into v_media_count,v_asset_id
  from public.registry_media_assets media
  where media.status='active'
    and media.media_kind='image'
    and media.asset_purpose='track_artwork'
    and media.rights_status in ('owned','licensed','public_domain')
    and media.country_code='KE'
    and media.url=t.artwork_url
    and media.url=v_artwork_ref;
  if v_media_count<>1 then
    return c||jsonb_build_object('status','held','reason_code',
      case when v_media_count=0 then 'exact_active_ke_rights_cleared_asset_missing'
        else 'exact_media_asset_ambiguous' end);
  end if;
  select media.* into asset from public.registry_media_assets media where media.id=v_asset_id;
  v_current_fingerprint:=platform_private.registry_subject_state_fingerprint('track',t.id);
  v_asset_fingerprint:=encode(extensions.digest(to_jsonb(asset)::text,'sha256'),'hex');
  if t.artwork_image_id is not null then
    if t.artwork_image_id=v_asset_id then
      return c||jsonb_build_object('status','reused','reason_code','exact_rights_cleared_asset_already_bound',
        'track_id',t.id,'media_asset_id',asset.id,'track_state_fingerprint',v_current_fingerprint,
        'media_asset_state_fingerprint',v_asset_fingerprint);
    end if;
    return c||jsonb_build_object('status','held','reason_code','existing_media_binding_preserved',
      'track_id',t.id,'current_media_asset_id',t.artwork_image_id,'media_asset_id',asset.id);
  end if;
  return c||jsonb_build_object(
    'status','eligible','operation_key','registry.track.recording_research_media_asset_bind',
    'track_id',t.id,'media_asset_id',asset.id,'source_url',t.artwork_url,
    'track_state_fingerprint',v_current_fingerprint,
    'media_asset_state_fingerprint',v_asset_fingerprint,
    'rights_status',asset.rights_status,'asset_purpose',asset.asset_purpose,
    'territory',asset.country_code
  );
end
$candidate$;

create function mizizi_private.issue_recording_registry_de_execution_grant_v1(
  p_job uuid,p_policy text,p_operation_key text,p_research_grant uuid
)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,platform_private,mizizi_private,extensions
as $issue$
declare
  c jsonb;
  standing platform_private.system_actor_capability_grants%rowtype;
  plan jsonb;
  plan_fp text;
  target_fp text;
  effect text;
  base_key text;
  idem text;
  attempt integer:=1;
  grant_row platform_private.registry_execution_grants%rowtype;
  grant_id uuid;
  target_id uuid;
begin
  if mizizi_private.is_recording_worker_login_v1() is not true then
    raise exception using errcode='42501',message='Restricted worker session required';
  end if;
  if p_operation_key<>'registry.track.recording_research_media_asset_bind'
     or p_research_grant is null
     or not mizizi_private.recording_research_grant_active_v1(p_research_grant)
  then
    raise exception using errcode='42501',message='Current scoped media-binding authority is required';
  end if;
  c:=mizizi_private.recording_registry_de_candidate_v1(p_job,p_policy,'media_asset_binding');
  if c->>'status'<>'eligible' or c->>'operation_key'<>p_operation_key
     or c->>'research_grant_id' is distinct from p_research_grant::text
  then
    return c;
  end if;
  select capability.* into standing
  from platform_private.system_actor_capability_grants capability
  where capability.actor_key='mizizi'
    and capability.capability_key='admit_recording_registry_execution'
    and capability.status='active' and capability.valid_from<=now() and capability.expires_at>now()
    and capability.scope @> jsonb_build_object('research_grant_id',p_research_grant)
    and capability.scope->'operation_keys' ? p_operation_key
    and capability.scope->>'operation_version'='1'
    and capability.scope->>'max_rows'='1'
  order by capability.created_at desc limit 1;
  if not found then
    return c||jsonb_build_object('status','held','reason_code','recording_registry_capability_not_active');
  end if;
  if not mizizi_private.recording_research_grant_job_v1(p_job,true) then
    return c||jsonb_build_object('status','held','reason_code','research_grant_inactive');
  end if;

  target_id:=(c->>'track_id')::uuid;
  effect:=encode(extensions.digest(
    (target_id::text||E'\n'||p_operation_key||E'\n'||(c->>'evidence_fingerprint')||E'\n'||
      (c->>'media_asset_id')||E'\n'||(c->>'track_state_fingerprint')||E'\n'||
      (c->>'media_asset_state_fingerprint')),'sha256'),'hex');
  plan:=jsonb_build_object(
    'operation_key',p_operation_key,'operation_version',1,
    'research_grant_id',p_research_grant,'job_id',p_job,
    'recording_id',c->>'recording_id','determination_event_id',c->>'determination_event_id',
    'determination_revision',c->'determination_revision','track_id',target_id,
    'media_asset_id',c->>'media_asset_id','source_url',c->>'source_url',
    'evidence_assertion_id',c->>'evidence_id','evidence_assertion_fingerprint',c->>'evidence_fingerprint',
    'expected_track_state_fingerprint',c->>'track_state_fingerprint',
    'expected_media_asset_state_fingerprint',c->>'media_asset_state_fingerprint',
    'rights_status',c->>'rights_status','asset_purpose',c->>'asset_purpose','territory',c->>'territory',
    'effect_key',effect,'policy_sha',c->>'policy_sha','policy_payload',p_policy,
    'policy_ruleset_version','mizizi-recording-media-binding-v1'
  );
  plan_fp:=platform_private.registry_plan_fingerprint(plan);
  target_fp:=encode(extensions.digest(jsonb_build_array(jsonb_build_object(
    'subject_type','track','subject_id',target_id::text,
    'expected_state_fingerprint',plan->>'expected_track_state_fingerprint'))::text,'sha256'),'hex');
  base_key:='mizizi-de-media:'||substr(effect,1,48);
  perform pg_advisory_xact_lock(hashtextextended(base_key,0));
  select execution_grant.* into grant_row
  from platform_private.registry_execution_grants execution_grant
  where execution_grant.actor_key='mizizi'
    and execution_grant.operation_key=p_operation_key and execution_grant.operation_version=1
    and left(execution_grant.idempotency_key,length(base_key)+1)=base_key||':'
  order by execution_grant.created_at desc,execution_grant.id desc
  limit 1 for update;
  if found then
    if grant_row.target_set_fingerprint<>target_fp
       or grant_row.plan_fingerprint<>platform_private.registry_plan_fingerprint(
         grant_row.plan_payload-'execution_attempt')
       or (grant_row.plan_payload-'execution_attempt')<>plan
    then
      raise exception using errcode='23505',message='D/E idempotency key is bound to a different exact plan';
    end if;
    select operation.id into grant_id
    from platform_private.registry_mutation_operations operation
    where operation.execution_grant_id=grant_row.id;
    if grant_id is not null then
      return c||jsonb_build_object('status','replay','execution_grant_id',grant_row.id,
        'operation_id',grant_id,'operation_status',(select status from platform_private.registry_mutation_operations where id=grant_id),
        'verifier_status',(select verifier_status from platform_private.registry_mutation_operations where id=grant_id),
        'effect_key',effect);
    end if;
    if grant_row.status='active' and grant_row.expires_at>now() then
      return c||jsonb_build_object('status','authorized','execution_grant_id',grant_row.id,'effect_key',effect);
    end if;
    attempt:=coalesce((grant_row.plan_payload->>'execution_attempt')::integer,1)+1;
  end if;
  idem:=base_key||':'||attempt::text;
  plan:=plan||jsonb_build_object('execution_attempt',attempt);
  plan_fp:=platform_private.registry_plan_fingerprint(plan);
  insert into platform_private.registry_execution_grants(
    actor_key,capability_key,system_actor_capability_grant_id,operation_key,operation_version,
    plan_payload,plan_fingerprint,target_set_fingerprint,max_rows,idempotency_key,status,
    issued_by_user_id,issued_by_principal_key,policy_ruleset_version,
    required_user_capability_key,issued_at,expires_at
  ) values(
    'mizizi','admit_recording_registry_execution',standing.id,p_operation_key,1,
    plan,plan_fp,target_fp,1,idem,'active',null,'policy:mizizi-recording-de-v1',
    'mizizi-recording-media-binding-v1',null,now(),least(now()+interval '5 minutes',standing.expires_at)
  ) returning id into grant_id;
  insert into platform_private.registry_execution_grant_targets(
    execution_grant_id,subject_type,subject_id,expected_state_fingerprint
  ) values(grant_id,'track',target_id,plan->>'expected_track_state_fingerprint');
  return c||jsonb_build_object('status','authorized','execution_grant_id',grant_id,
    'effect_key',effect,'execution_attempt',attempt);
end
$issue$;

create function mizizi_private.execute_recording_registry_media_asset_bind_v1(p_execution_grant_id uuid)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,platform_private,mizizi_private,extensions
as $execute$
declare
  b record;
  op platform_private.registry_mutation_operations%rowtype;
  g platform_private.registry_execution_grants%rowtype;
  standing platform_private.system_actor_capability_grants%rowtype;
  target platform_private.registry_execution_grant_targets%rowtype;
  plan jsonb;
  c jsonb;
  t public.registry_tracks%rowtype;
  asset public.registry_media_assets%rowtype;
  event_id uuid;
  rows_changed integer;
  before_row jsonb;
  after_row jsonb;
  after_fp text;
begin
  if mizizi_private.is_recording_worker_login_v1() is not true then
    raise exception using errcode='42501',message='Restricted worker session required';
  end if;
  select * into strict b from platform_private.begin_registry_mutation_operation('mizizi',p_execution_grant_id);
  select * into strict op from platform_private.registry_mutation_operations where id=b.operation_id for update;
  if b.idempotent_replay then
    return jsonb_build_object('operationId',op.id,'status',op.status,
      'verifierStatus',op.verifier_status,'idempotentReplay',true,'result',op.result_payload);
  end if;
  begin
    select * into strict g from platform_private.registry_execution_grants where id=p_execution_grant_id;
    plan:=g.plan_payload;
    select * into standing from platform_private.system_actor_capability_grants capability
    where capability.id=g.system_actor_capability_grant_id and capability.actor_key='mizizi'
      and capability.capability_key='admit_recording_registry_execution'
      and capability.status='active' and capability.valid_from<=now() and capability.expires_at>now()
      and capability.scope @> jsonb_build_object('research_grant_id',plan->>'research_grant_id')
      and capability.scope->'operation_keys' ? g.operation_key
      and capability.scope->>'max_rows'='1'
    for share;
    if g.actor_key<>'mizizi'
       or g.operation_key<>'registry.track.recording_research_media_asset_bind'
       or g.operation_version<>1
       or g.capability_key<>'admit_recording_registry_execution'
       or g.max_rows<>1 or g.required_user_capability_key is not null
       or standing.id is null or op.status<>'authorized'
       or not platform_private.registry_execution_grant_has_current_authority(g.id)
       or not mizizi_private.recording_research_grant_job_v1((plan->>'job_id')::uuid,true)
    then
      raise exception using errcode='42501',message='Current exact media-binding authority is required';
    end if;
    select * into strict target from platform_private.registry_execution_grant_targets x
    where x.execution_grant_id=g.id and x.subject_type='track';
    if (select count(*) from platform_private.registry_execution_grant_targets x
        where x.execution_grant_id=g.id)<>1
       or target.subject_id<>(plan->>'track_id')::uuid
       or target.expected_state_fingerprint is distinct from plan->>'expected_track_state_fingerprint'
       or plan->>'policy_ruleset_version'<>'mizizi-recording-media-binding-v1'
       or plan->>'operation_key'<>g.operation_key
       or plan->>'policy_payload' is null
       or encode(extensions.digest(plan->>'policy_payload','sha256'),'hex') is distinct from plan->>'policy_sha'
       or plan->>'source_url' is null or plan->>'media_asset_id' is null
    then
      raise exception using errcode='42501',message='Exact D/E target or plan is malformed';
    end if;
    c:=mizizi_private.recording_registry_de_candidate_v1(
      (plan->>'job_id')::uuid,plan->>'policy_payload','media_asset_binding');
    if c->>'status'<>'eligible'
       or c->>'track_id'<>plan->>'track_id'
       or c->>'media_asset_id'<>plan->>'media_asset_id'
       or c->>'evidence_id'<>plan->>'evidence_assertion_id'
       or c->>'evidence_fingerprint'<>plan->>'evidence_assertion_fingerprint'
       or c->>'track_state_fingerprint'<>plan->>'expected_track_state_fingerprint'
       or c->>'media_asset_state_fingerprint'<>plan->>'expected_media_asset_state_fingerprint'
    then
      raise exception using errcode='55000',message='Research or exact rights-cleared media candidate changed';
    end if;
    select * into strict t from public.registry_tracks where id=target.subject_id and status='active' for update;
    select * into strict asset from public.registry_media_assets
    where id=(plan->>'media_asset_id')::uuid for share;
    if asset.status<>'active' or asset.media_kind<>'image'
       or asset.asset_purpose<>'track_artwork'
       or asset.rights_status not in ('owned','licensed','public_domain')
       or asset.country_code<>'KE' or asset.url is distinct from t.artwork_url
       or t.artwork_image_id is not null
       or platform_private.registry_subject_state_fingerprint('track',t.id)
          is distinct from target.expected_state_fingerprint
    then
      raise exception using errcode='55000',message='Current Track or asset no longer satisfies exact rights-cleared binding';
    end if;
    before_row:=to_jsonb(t);
    update platform_private.registry_mutation_operations
      set status='executing',started_at=coalesce(started_at,now()),updated_at=now()
    where id=op.id;
    update public.registry_tracks track
      set artwork_image_id=asset.id,updated_at=now()
    where track.id=t.id and track.status='active' and track.artwork_image_id is null
      and track.artwork_url=asset.url;
    get diagnostics rows_changed=row_count;
    select to_jsonb(track) into after_row from public.registry_tracks track where track.id=t.id;
    if rows_changed<>1
       or (before_row-array['artwork_image_id','updated_at']::text[])
          is distinct from (after_row-array['artwork_image_id','updated_at']::text[])
       or after_row->>'artwork_image_id'<>asset.id::text
    then
      raise exception using errcode='23514',message='Media bind exceeded the single artwork_image_id field';
    end if;
    after_fp:=platform_private.registry_subject_state_fingerprint('track',t.id);
    insert into public.registry_canonical_write_events(
      registry_entity_type,registry_entity_id,source_suggestion_id,source_table,
      field_name,target_path,before_value,after_value,action,status,actor
    ) values(
      'track',t.id::text,plan->>'evidence_assertion_id','platform_private.registry_evidence_assertions',
      'artwork_image_id','public.registry_tracks.artwork_image_id',
      jsonb_build_object('artwork_image_id',null),jsonb_build_object('artwork_image_id',asset.id),
      'mizizi_recording_media_asset_bind','succeeded','system:mizizi'
    ) returning id into event_id;
    insert into platform_private.registry_operation_write_events(operation_id,canonical_write_event_id)
      values(op.id,event_id);
    update platform_private.registry_mutation_operations
      set affected_rows=1,status='succeeded',verifier_status='pending',
          result_payload=jsonb_build_object('track_id',t.id,'media_asset_id',asset.id,
            'evidence_assertion_id',plan->>'evidence_assertion_id',
            'canonical_write_event_id',event_id,'after_track_state_fingerprint',after_fp,
            'media_asset_state_fingerprint',plan->>'expected_media_asset_state_fingerprint'),
          completed_at=now(),updated_at=now()
    where id=op.id;
    update mizizi_private.recording_registry_execution_decisions_v1
      set status='succeeded',operation_id=op.id,execution_grant_id=g.id,
          canonical_write_event_id=event_id,updated_at=now()
    where research_grant_id=(plan->>'research_grant_id')::uuid
      and job_id=(plan->>'job_id')::uuid and action_key='media_asset_binding'
      and effect_key=plan->>'effect_key';
    return jsonb_build_object('operationId',op.id,'status','succeeded',
      'verifierStatus','pending','mediaAssetId',asset.id,'canonicalWriteEventId',event_id);
  exception when others then
    update platform_private.registry_mutation_operations
      set status='failed',verifier_status='failed',error_code=sqlstate,
          error_message=left(sqlerrm,1000),completed_at=now(),updated_at=now()
    where id=op.id and status in ('authorized','executing');
    update mizizi_private.recording_registry_execution_decisions_v1
      set status='failed',reason_code='media_binding_execution_failed',
          reason=left(sqlerrm,1000),operation_id=op.id,updated_at=now()
    where operation_id=op.id or (research_grant_id=(plan->>'research_grant_id')::uuid
      and job_id=(plan->>'job_id')::uuid and action_key='media_asset_binding'
      and effect_key=plan->>'effect_key');
    return jsonb_build_object('operationId',op.id,'status','failed',
      'reasonCode','media_binding_execution_failed');
  end;
end
$execute$;

create function mizizi_private.verify_recording_registry_media_asset_bind_v1(p_operation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,platform_private,mizizi_private,extensions
as $verify$
declare
  op platform_private.registry_mutation_operations%rowtype;
  g platform_private.registry_execution_grants%rowtype;
  evidence platform_private.registry_evidence_assertions%rowtype;
  plan jsonb;
  t public.registry_tracks%rowtype;
  asset public.registry_media_assets%rowtype;
  events integer;
  valid_events integer;
  provider_links integer;
  s jsonb;
  fail text;
begin
  if mizizi_private.is_recording_worker_login_v1() is not true then
    raise exception using errcode='42501',message='Restricted worker session required';
  end if;
  select * into op from platform_private.registry_mutation_operations where id=p_operation_id for update;
  if not found or op.actor_key<>'mizizi'
     or op.operation_key<>'registry.track.recording_research_media_asset_bind'
     or op.operation_version<>1
  then
    raise exception using errcode='P0002',message='Recording media-binding operation not found';
  end if;
  if op.status='compensated' then
    return jsonb_build_object('operationId',op.id,'status','corrected','idempotentReplay',true,
      'correctionWriteEventId',op.result_payload#>>'{correction,canonicalWriteEventId}');
  end if;
  if op.verifier_status='passed' then
    return jsonb_build_object('operationId',op.id,'status','verified','idempotentReplay',true);
  end if;
  select * into g from platform_private.registry_execution_grants where id=op.execution_grant_id;
  if not found or op.status<>'succeeded' or op.affected_rows<>1 then
    fail:='operation_not_succeeded_once';
  end if;
  if fail is null then
    plan:=g.plan_payload;
    if g.id is distinct from op.execution_grant_id
       or g.plan_fingerprint is distinct from platform_private.registry_plan_fingerprint(plan)
       or plan->>'policy_payload' is null
       or encode(extensions.digest(plan->>'policy_payload','sha256'),'hex') is distinct from plan->>'policy_sha'
       or (select count(*) from platform_private.registry_execution_grant_targets target_row
           where target_row.execution_grant_id=g.id)<>1
       or not exists(
         select 1 from platform_private.registry_execution_grant_targets target_row
         where target_row.execution_grant_id=g.id
           and target_row.subject_type='track'
           and target_row.subject_id=(plan->>'track_id')::uuid
           and target_row.expected_state_fingerprint is not distinct from plan->>'expected_track_state_fingerprint'
       )
       or g.actor_key<>'mizizi' or g.capability_key<>'admit_recording_registry_execution'
       or g.operation_key<>op.operation_key or g.operation_version<>1 or g.max_rows<>1
       or g.required_user_capability_key is not null
       or not exists(
         select 1
         from platform_private.system_actor_capability_grants capability
         where capability.id=g.system_actor_capability_grant_id
           and capability.actor_key='mizizi'
           and capability.capability_key='admit_recording_registry_execution'
           and capability.scope @> jsonb_build_object('research_grant_id',plan->>'research_grant_id')
           and capability.scope->'operation_keys' ? g.operation_key
           and capability.scope->>'operation_version'='1'
           and capability.scope->>'max_rows'='1'
           and g.issued_at>=capability.valid_from
           and g.issued_at<capability.expires_at
           and op.started_at>=capability.valid_from
           and op.started_at<capability.expires_at
           and op.started_at>=g.issued_at
           and op.started_at<g.expires_at
           and (capability.revoked_at is null or op.started_at<capability.revoked_at)
           and g.expires_at<=capability.expires_at
       )
    then fail:='execution_authority_mismatch'; end if;
  end if;
  if fail is null then
     s:=mizizi_private.recording_enrichment_subject_v1((plan->>'job_id')::uuid,plan->>'policy_payload');
     if s is null or s->>'recordingId' is distinct from plan->>'recording_id'
        or s->>'determinationEventId' is distinct from plan->>'determination_event_id'
        or s->>'determinationRevision' is distinct from plan->>'determination_revision'
        or s->>'policySha' is distinct from plan->>'policy_sha'
     then fail:='current_recording_or_policy_binding_mismatch'; end if;
   end if;
   if fail is null then
    select * into evidence from platform_private.registry_evidence_assertions e
    where e.id=(plan->>'evidence_assertion_id')::uuid
      and e.assertion_fingerprint=plan->>'evidence_assertion_fingerprint'
      and e.subject_type='recording' and e.subject_id=(plan->>'recording_id')::uuid
      and e.claim_key='registry.recording.research'
      and e.recorded_by_principal_key='system:mizizi'
      and e.claim_payload#>>'{observation,artworkRef}'=plan->>'source_url';
    if not found then fail:='exact_artwork_evidence_missing_after_write'; end if;
    if fail is null and exists(select 1 from platform_private.registry_evidence_assertions review
      where review.subject_type='recording' and review.subject_id=(plan->>'recording_id')::uuid
       and review.claim_key in('registry.recording.evidence_legitimacy','registry.recording.research_review')
       and review.claim_payload->>'evidence_id'=plan->>'evidence_assertion_id'
       and review.claim_payload->>'decision' in('reject_evidence','revoke_source'))
    then fail:='artwork_evidence_withdrawn_after_write'; end if;
    if fail is null then
      select count(*)::integer into provider_links from public.registry_track_provider_links link
      where link.track_id=(plan->>'track_id')::uuid
       and link.provider_key=evidence.claim_payload->>'provider'
       and link.provider_track_id=evidence.claim_payload->>'provider_object_id'
       and link.match_status='matched' and (link.storefront is null or lower(link.storefront)='ke');
      if provider_links<>1 then fail:='matched_provider_link_readback_mismatch'; end if;
    end if;
  end if;
  if fail is null then
    select * into t from public.registry_tracks where id=(plan->>'track_id')::uuid;
    if not found then fail:='canonical_track_missing'; end if;
    select * into asset from public.registry_media_assets where id=(plan->>'media_asset_id')::uuid;
    if not found then fail:='canonical_media_asset_missing'; end if;
    if fail is null and (t.status<>'active' or t.artwork_image_id is distinct from asset.id
       or t.artwork_url is distinct from asset.url
       or asset.status<>'active' or asset.media_kind<>'image'
       or asset.asset_purpose<>'track_artwork'
       or asset.rights_status not in ('owned','licensed','public_domain')
       or asset.country_code<>'KE'
       or asset.url is distinct from plan->>'source_url'
       or encode(extensions.digest(to_jsonb(asset)::text,'sha256'),'hex')
          is distinct from plan->>'expected_media_asset_state_fingerprint'
    ) then fail:='canonical_media_binding_or_rights_state_mismatch'; end if;
  end if;
  if fail is null then
    select count(*)::integer into events
    from platform_private.registry_operation_write_events where operation_id=op.id;
    select count(*)::integer into valid_events
    from platform_private.registry_operation_write_events oe
    join public.registry_canonical_write_events ce on ce.id=oe.canonical_write_event_id
    where oe.operation_id=op.id and ce.registry_entity_type='track'
      and ce.registry_entity_id=plan->>'track_id'
      and ce.source_suggestion_id=plan->>'evidence_assertion_id'
      and ce.source_table='platform_private.registry_evidence_assertions'
      and ce.field_name='artwork_image_id'
      and ce.target_path='public.registry_tracks.artwork_image_id'
      and ce.action='mizizi_recording_media_asset_bind'
      and ce.status='succeeded' and ce.actor='system:mizizi'
      and ce.before_value->>'artwork_image_id' is null
      and ce.after_value->>'artwork_image_id'=plan->>'media_asset_id';
    if events<>1 or valid_events<>1 then fail:='canonical_write_event_causality_mismatch'; end if;
  end if;
  if fail is null then
    update platform_private.registry_mutation_operations
      set verifier_status='passed',result_payload=result_payload||jsonb_build_object(
        'verification',jsonb_build_object('status','passed','verified_at',clock_timestamp())),updated_at=now()
    where id=op.id;
    update mizizi_private.recording_registry_execution_decisions_v1
      set status='verified',reason_code='canonical_media_binding_verified',
          reason='Exact active KE rights-cleared media asset and canonical write receipt matched.',updated_at=now()
    where operation_id=op.id;
    return jsonb_build_object('operationId',op.id,'status','verified');
  end if;
  update platform_private.registry_mutation_operations
    set verifier_status='failed',error_code='recording_media_binding_verification_failed',
        error_message=fail,result_payload=result_payload||jsonb_build_object(
          'verification',jsonb_build_object('status','failed','reason',fail,'verified_at',clock_timestamp())),updated_at=now()
  where id=op.id;
  update mizizi_private.recording_registry_execution_decisions_v1
    set status='correction_required',reason_code=fail,
        reason='Media binding verifier failed; preserve the journal and stop dependent writes for governed correction.',updated_at=now()
  where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','correction_required','reasonCode',fail);
end
$verify$;

create function mizizi_private.correct_recording_registry_media_asset_bind_v1(p_operation_id uuid)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,platform_private,mizizi_private
as $correct$
declare
  op platform_private.registry_mutation_operations%rowtype;
  g platform_private.registry_execution_grants%rowtype;
  event_row public.registry_canonical_write_events%rowtype;
  track public.registry_tracks%rowtype;
  event_count integer;
  later_field_events integer;
  correction_event_id uuid;
  plan jsonb;
begin
  if mizizi_private.is_recording_worker_login_v1() is not true then
    raise exception using errcode='42501',message='Restricted worker session required';
  end if;
  select * into op from platform_private.registry_mutation_operations
  where id=p_operation_id for update;
  if not found or op.actor_key<>'mizizi'
     or op.operation_key<>'registry.track.recording_research_media_asset_bind'
     or op.operation_version<>1
  then
    raise exception using errcode='P0002',message='Recording media-binding operation not found';
  end if;
  if op.status='compensated' then
    return jsonb_build_object('operationId',op.id,'status','corrected','idempotentReplay',true,
      'correctionWriteEventId',op.result_payload#>>'{correction,canonicalWriteEventId}');
  end if;
  if op.status<>'succeeded' or op.verifier_status<>'failed' or op.affected_rows<>1 then
    raise exception using errcode='55000',message='Only a singly written failed-verification operation can be corrected';
  end if;
  select * into strict g from platform_private.registry_execution_grants where id=op.execution_grant_id;
  plan:=g.plan_payload;
  select count(*)::integer into event_count
  from platform_private.registry_operation_write_events write_event
  where write_event.operation_id=op.id;
  if event_count<>1 then
    update mizizi_private.recording_registry_execution_decisions_v1
    set status='conflict',reason_code='correction_write_history_ambiguous',
        reason='Correction stopped because the operation does not have exactly one original canonical write event.',updated_at=now()
    where operation_id=op.id;
    return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_write_history_ambiguous');
  end if;
  select canonical_event.* into strict event_row
  from platform_private.registry_operation_write_events write_event
  join public.registry_canonical_write_events canonical_event
    on canonical_event.id=write_event.canonical_write_event_id
  where write_event.operation_id=op.id;
  if event_row.registry_entity_type<>'track'
     or event_row.registry_entity_id<>plan->>'track_id'
     or event_row.source_suggestion_id<>plan->>'evidence_assertion_id'
     or event_row.source_table<>'platform_private.registry_evidence_assertions'
     or event_row.field_name<>'artwork_image_id'
     or event_row.target_path<>'public.registry_tracks.artwork_image_id'
     or event_row.action<>'mizizi_recording_media_asset_bind'
     or event_row.status<>'succeeded' or event_row.actor<>'system:mizizi'
     or event_row.before_value->>'artwork_image_id' is not null
     or event_row.after_value->>'artwork_image_id' is distinct from plan->>'media_asset_id'
  then
    update mizizi_private.recording_registry_execution_decisions_v1
    set status='conflict',reason_code='correction_receipt_mismatch',
        reason='Correction stopped because the original event does not match the exact planned artwork field.',updated_at=now()
    where operation_id=op.id;
    return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_receipt_mismatch');
  end if;
  select * into track from public.registry_tracks
  where id=(plan->>'track_id')::uuid for update;
  if not found or track.artwork_image_id is distinct from (plan->>'media_asset_id')::uuid
     or track.artwork_url is distinct from plan->>'source_url'
  then
    update mizizi_private.recording_registry_execution_decisions_v1
    set status='conflict',reason_code='correction_preserves_intervening_change',
        reason='Current Track artwork no longer equals the exact machine-written binding; the later or missing state was preserved.',updated_at=now()
    where operation_id=op.id;
    return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_preserves_intervening_change');
  end if;
  select count(*)::integer into later_field_events
  from public.registry_canonical_write_events later_event
  where later_event.registry_entity_type='track'
    and later_event.registry_entity_id=plan->>'track_id'
    and later_event.field_name='artwork_image_id'
    and later_event.status='succeeded'
    and later_event.id<>event_row.id
    and later_event.created_at>=event_row.created_at;
  if later_field_events<>0 then
    update mizizi_private.recording_registry_execution_decisions_v1
    set status='conflict',reason_code='correction_preserves_later_artwork_event',
        reason='A later artwork field event exists; the correction preserved it for review.',updated_at=now()
    where operation_id=op.id;
    return jsonb_build_object('operationId',op.id,'status','conflict','reasonCode','correction_preserves_later_artwork_event');
  end if;
  update public.registry_tracks
  set artwork_image_id=null,updated_at=now()
  where id=track.id and artwork_image_id=(plan->>'media_asset_id')::uuid
    and artwork_url=plan->>'source_url';
  if not found then
    raise exception using errcode='40001',message='Track artwork changed during guarded correction';
  end if;
  insert into public.registry_canonical_write_events(
    registry_entity_type,registry_entity_id,source_suggestion_id,source_table,
    field_name,target_path,before_value,after_value,action,status,actor
  ) values(
    'track',track.id::text,plan->>'evidence_assertion_id','platform_private.registry_evidence_assertions',
    'artwork_image_id','public.registry_tracks.artwork_image_id',
    jsonb_build_object('artwork_image_id',plan->>'media_asset_id'),jsonb_build_object('artwork_image_id',null),
    'mizizi_recording_media_asset_bind_correct','succeeded','system:mizizi'
  ) returning id into correction_event_id;
  insert into platform_private.registry_operation_write_events(operation_id,canonical_write_event_id)
  values(op.id,correction_event_id);
  if exists(select 1 from public.registry_tracks current_track
      where current_track.id=track.id and current_track.artwork_image_id is not null)
     or not exists(select 1 from public.registry_canonical_write_events correction_event
       where correction_event.id=correction_event_id
         and correction_event.registry_entity_type='track'
         and correction_event.registry_entity_id=track.id::text
         and correction_event.before_value->>'artwork_image_id'=plan->>'media_asset_id'
         and correction_event.after_value->>'artwork_image_id' is null
         and correction_event.action='mizizi_recording_media_asset_bind_correct'
         and correction_event.status='succeeded' and correction_event.actor='system:mizizi')
  then raise exception using errcode='23514',message='Media-binding correction readback failed'; end if;
  update platform_private.registry_mutation_operations
  set status='compensated',verifier_status='passed',affected_rows=0,
      result_payload=result_payload||jsonb_build_object('correction',jsonb_build_object(
        'status','corrected','canonicalWriteEventId',correction_event_id,'correctedAt',clock_timestamp())),
      updated_at=now()
  where id=op.id;
  update mizizi_private.recording_registry_execution_decisions_v1
  set status='corrected',correction_write_event_id=correction_event_id,
      reason_code='failed_media_binding_verification_compensated',
      reason='The exact machine-written artwork binding was cleared after failed verification; the correction receipt was independently checked.',
      updated_at=now()
  where operation_id=op.id;
  return jsonb_build_object('operationId',op.id,'status','corrected','correctionWriteEventId',correction_event_id);
end
$correct$;

create function mizizi_private.plan_recording_grant_registry_de_actions_v1(p_grant uuid,p_policy text)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,platform_private,mizizi_private,extensions
as $plan$
declare
  b record;
  s jsonb;
  candidate jsonb;
  issued jsonb;
  out_rows jsonb:='[]'::jsonb;
  action text;
  reason_code text;
  reason_text text;
  effect text;
  determination_event uuid;
  determination_revision integer;
  issued_track_ids uuid[]:='{}'::uuid[];
begin
  if mizizi_private.is_recording_worker_login_v1() is not true
     or not mizizi_private.recording_research_grant_active_v1(p_grant)
  then
    raise exception using errcode='42501',message='Active worker Recording grant required';
  end if;
  for b in
    select j.id job_id,binding.recording_id
    from mizizi_private.recording_research_grant_jobs_v1 binding
    join platform_private.jobs j on j.id=binding.job_id and j.status='succeeded'
    where binding.grant_id=p_grant order by binding.recording_id
  loop
    s:=mizizi_private.recording_enrichment_subject_v1(b.job_id,p_policy);
    if s is null then
      out_rows:=out_rows||jsonb_build_array(jsonb_build_object('jobId',b.job_id,'status','held','reasonCode','stale_research_scope'));
      continue;
    end if;
    select determination.id,determination.revision
      into determination_event,determination_revision
    from platform_private.charts2_current_determinations_v1() determination
    where determination.recording_id=b.recording_id and determination.state='confirmed'
      and determination.id::text=s->>'determinationEventId'
      and determination.revision=(s->>'determinationRevision')::integer;
    if not found then
      out_rows:=out_rows||jsonb_build_array(jsonb_build_object('jobId',b.job_id,'status','held','reasonCode','stale_determination'));
      continue;
    end if;

    -- Durable, named D holds.  No artist credit or complete membership set is
    -- created, replaced, or inferred by this adapter.
    for action,reason_code,reason_text in
      select * from (values
        ('track_artist_credit','canonical_person_and_reviewed_contribution_attestation_missing',
         'Retained composer/performer names do not establish a canonical person or Work. The existing contribution command requires a corroborated or confirmed Registry contribution attestation.'),
        ('release_track_membership','release_membership_add_operation_not_enabled',
         'A retained Apple snapshot may establish exact position, but no add-only machine operation with its own readback, correction and display decision is enabled.')
      ) d(action,reason_code,reason_text)
    loop
      effect:=encode(extensions.digest((b.recording_id::text||E'\n'||
        determination_event::text||E'\n'||determination_revision::text||E'\n'||action),
        'sha256'),'hex');
      insert into mizizi_private.recording_registry_execution_decisions_v1(
        research_grant_id,job_id,recording_id,determination_event_id,determination_revision,
        action_key,effect_key,status,reason_code,reason
      ) values(p_grant,b.job_id,b.recording_id,determination_event,determination_revision,
        action,effect,'held',reason_code,reason_text)
      on conflict(research_grant_id,job_id,action_key,effect_key) do update set
        status='held',reason_code=excluded.reason_code,reason=excluded.reason,updated_at=now()
      where mizizi_private.recording_registry_execution_decisions_v1.status in ('held','reused');
      out_rows:=out_rows||jsonb_build_array(jsonb_build_object(
        'jobId',b.job_id,'action',action,'status','held','reasonCode',reason_code));
    end loop;

    candidate:=mizizi_private.recording_registry_de_candidate_v1(b.job_id,p_policy,'media_asset_binding');
    if candidate->>'status'='eligible' then
      -- This executor changes the whole Track row. Keep one exact Track snapshot
      -- per planning pass and let the dispatcher re-plan after the first write.
      if candidate->>'track_id' is not null and (candidate->>'track_id')::uuid=any(issued_track_ids) then
        continue;
      end if;
      issued:=mizizi_private.issue_recording_registry_de_execution_grant_v1(
        b.job_id,p_policy,'registry.track.recording_research_media_asset_bind',p_grant);
      if issued->>'status'='authorized' then
        effect:=issued->>'effect_key';
        insert into mizizi_private.recording_registry_execution_decisions_v1(
          research_grant_id,job_id,recording_id,determination_event_id,determination_revision,
          action_key,provider_key,provider_track_id,target_track_id,evidence_id,evidence_fingerprint,
          effect_key,status,reason_code,reason,proposed_value,execution_grant_id,execution_attempt
        ) values(p_grant,b.job_id,b.recording_id,determination_event,determination_revision,
          'media_asset_binding',candidate#>>'{claim_payload,provider}',candidate#>>'{claim_payload,provider_object_id}',
          (candidate->>'track_id')::uuid,(candidate->>'evidence_id')::uuid,candidate->>'evidence_fingerprint',
          effect,'authorized','exact_rights_cleared_asset_plan',
          'One exact active KE rights-cleared Track-artwork asset is bound to an existing active Track.',
          jsonb_build_object('mediaAssetId',candidate->>'media_asset_id','trackId',candidate->>'track_id'),
          (issued->>'execution_grant_id')::uuid,coalesce((issued->>'execution_attempt')::integer,1))
        on conflict(research_grant_id,job_id,action_key,effect_key) do update set
          status='authorized',reason_code='exact_rights_cleared_asset_plan',
          reason=excluded.reason,execution_grant_id=excluded.execution_grant_id,
          execution_attempt=excluded.execution_attempt,updated_at=now()
        where mizizi_private.recording_registry_execution_decisions_v1.status in ('held','authorized','failed');
      else
        effect:=coalesce(issued->>'effect_key',encode(extensions.digest(
          (b.recording_id::text||E'\n'||coalesce(issued->>'reason_code','media_binding_held')),'sha256'),'hex'));
        insert into mizizi_private.recording_registry_execution_decisions_v1(
          research_grant_id,job_id,recording_id,determination_event_id,determination_revision,
          action_key,effect_key,status,reason_code,reason,proposed_value
        ) values(p_grant,b.job_id,b.recording_id,determination_event,determination_revision,
          'media_asset_binding',effect,'held',coalesce(issued->>'reason_code','media_binding_held'),
          'Media binding held: '||coalesce(issued->>'reason_code','media_binding_held'),
          coalesce(issued,'{}'::jsonb))
        on conflict(research_grant_id,job_id,action_key,effect_key) do update set
          status='held',reason_code=excluded.reason_code,reason=excluded.reason,updated_at=now()
        where mizizi_private.recording_registry_execution_decisions_v1.status in ('held','reused');
      end if;
      if issued->>'track_id' is not null and (
       issued->>'status'='authorized'
       or (issued->>'status'='replay' and coalesce(issued->>'operation_status','') not in('failed','rejected','compensated'))
      ) then
        issued_track_ids:=array_append(issued_track_ids,(issued->>'track_id')::uuid);
      end if;
      out_rows:=out_rows||jsonb_build_array(issued);
    else
      effect:=encode(extensions.digest((b.recording_id::text||E'\n'||'media_asset_binding'||E'\n'||
        coalesce(candidate->>'reason_code','media_binding_held')),'sha256'),'hex');
      insert into mizizi_private.recording_registry_execution_decisions_v1(
        research_grant_id,job_id,recording_id,determination_event_id,determination_revision,
        action_key,effect_key,status,reason_code,reason,proposed_value
      ) values(p_grant,b.job_id,b.recording_id,determination_event,determination_revision,
        'media_asset_binding',effect,
        case when candidate->>'status'='reused' then 'reused' else 'held' end,
        coalesce(candidate->>'reason_code','media_binding_held'),
        coalesce(candidate->>'reason','Media binding held: '||coalesce(candidate->>'reason_code','media_binding_held')),
        candidate)
      on conflict(research_grant_id,job_id,action_key,effect_key) do update set
        status=excluded.status,reason_code=excluded.reason_code,reason=excluded.reason,updated_at=now()
      where mizizi_private.recording_registry_execution_decisions_v1.status in ('held','reused');
      out_rows:=out_rows||jsonb_build_array(candidate);
    end if;
  end loop;
  return out_rows;
end
$plan$;

-- Private helpers and executors are callable only by the two restricted worker
-- logins. Capability issuance and revocation use the central P3 Admin RPCs.
revoke all on function mizizi_private.recording_registry_de_candidate_v1(uuid,text,text)
from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.recording_registry_de_candidate_v1(uuid,text,text)
to mizizi_worker_a,mizizi_worker_b;

revoke all on function mizizi_private.issue_recording_registry_de_execution_grant_v1(uuid,text,text,uuid)
from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.issue_recording_registry_de_execution_grant_v1(uuid,text,text,uuid)
to mizizi_worker_a,mizizi_worker_b;

revoke all on function mizizi_private.execute_recording_registry_media_asset_bind_v1(uuid)
from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.execute_recording_registry_media_asset_bind_v1(uuid)
to mizizi_worker_a,mizizi_worker_b;

revoke all on function mizizi_private.verify_recording_registry_media_asset_bind_v1(uuid)
from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.verify_recording_registry_media_asset_bind_v1(uuid)
to mizizi_worker_a,mizizi_worker_b;

revoke all on function mizizi_private.correct_recording_registry_media_asset_bind_v1(uuid)
from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.correct_recording_registry_media_asset_bind_v1(uuid)
to mizizi_worker_a,mizizi_worker_b;

revoke all on function mizizi_private.plan_recording_grant_registry_de_actions_v1(uuid,text)
from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.plan_recording_grant_registry_de_actions_v1(uuid,text)
to mizizi_worker_a,mizizi_worker_b;

do $proof$
begin
  if not exists(
    select 1 from platform_private.registry_operation_types operation_type
    where operation_type.operation_key='registry.track.recording_research_media_asset_bind'
      and operation_type.operation_version=1
      and operation_type.capability_key='admit_recording_registry_execution'
      and not operation_type.enabled and operation_type.allowed_subject_types=array['track']::text[]
      and operation_type.requires_existing_target and operation_type.max_targets=1
      and operation_type.max_rows_ceiling=1 and operation_type.max_grant_ttl_seconds=300
      and not operation_type.requires_human_approval and operation_type.requires_verifier
  ) then raise exception 'Media binding operation contract drifted'; end if;
  if has_function_privilege('anon',
       'public.admin_issue_mizizi_recording_registry_execution_capability_v1(uuid,text[],timestamp with time zone,text)','EXECUTE')
     or has_function_privilege('service_role',
       'public.admin_issue_mizizi_recording_registry_execution_capability_v1(uuid,text[],timestamp with time zone,text)','EXECUTE')
     or not has_function_privilege('authenticated',
       'public.admin_issue_mizizi_recording_registry_execution_capability_v1(uuid,text[],timestamp with time zone,text)','EXECUTE')
     or has_function_privilege('anon',
       'public.admin_revoke_mizizi_recording_registry_execution_capability_v1(uuid,text)','EXECUTE')
     or has_function_privilege('service_role',
       'public.admin_revoke_mizizi_recording_registry_execution_capability_v1(uuid,text)','EXECUTE')
     or not has_function_privilege('authenticated',
       'public.admin_revoke_mizizi_recording_registry_execution_capability_v1(uuid,text)','EXECUTE')
     or has_function_privilege('authenticated',
       'mizizi_private.execute_recording_registry_media_asset_bind_v1(uuid)','EXECUTE')
     or has_function_privilege('service_role',
       'mizizi_private.execute_recording_registry_media_asset_bind_v1(uuid)','EXECUTE')
     or has_function_privilege('authenticated',
       'mizizi_private.correct_recording_registry_media_asset_bind_v1(uuid)','EXECUTE')
     or has_function_privilege('service_role',
       'mizizi_private.correct_recording_registry_media_asset_bind_v1(uuid)','EXECUTE')
     or not has_function_privilege('mizizi_worker_a',
       'mizizi_private.correct_recording_registry_media_asset_bind_v1(uuid)','EXECUTE')
     or not has_function_privilege('mizizi_worker_b',
       'mizizi_private.correct_recording_registry_media_asset_bind_v1(uuid)','EXECUTE')
  then raise exception 'D/E adapter ACL drifted'; end if;
end
$proof$;


create function public.admin_mizizi_recording_registry_execution_authority_v1()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,platform_private as $$
begin
 perform mizizi_private.assert_headquarters_operator_v1('reader');
 return coalesce((select jsonb_agg(jsonb_build_object('id',g.id,'status',g.status,'scope',g.scope,
  'expiresAt',g.expires_at,'grantedAt',g.created_at,'reason',g.grant_reason,
  'revokedAt',g.revoked_at,'revokeReason',g.revoke_reason) order by g.created_at desc)
  from platform_private.system_actor_capability_grants g
  where g.actor_key='mizizi' and g.capability_key='admit_recording_registry_execution'),'[]'::jsonb);
end
$$;
revoke all on function public.admin_mizizi_recording_registry_execution_authority_v1()
 from public,anon,authenticated,service_role;
grant execute on function public.admin_mizizi_recording_registry_execution_authority_v1() to authenticated;

create function public.admin_mizizi_recording_registry_execution_v1(p_research_grant uuid)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog,platform_private,mizizi_private as $$
begin
 perform mizizi_private.assert_headquarters_operator_v1('reader');
 if not exists(select 1 from mizizi_private.recording_research_grants_v1 where id=p_research_grant)
 then raise exception using errcode='P0002',message='Recording research grant not found'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'jobId',d.job_id,
  'recordingId',d.recording_id,'determinationEventId',d.determination_event_id,
  'determinationRevision',d.determination_revision,'action',d.action_key,
  'provider',d.provider_key,'providerTrackId',d.provider_track_id,'trackId',d.target_track_id,
  'evidenceId',d.evidence_id,'evidenceFingerprint',d.evidence_fingerprint,
  'effectKey',d.effect_key,'status',d.status,'reasonCode',d.reason_code,'reason',d.reason,
  'before',d.before_value,
  'current',case
    when d.action_key='track_field' and d.target_track_id is not null then (
      select case op.result_payload->>'field'
        when 'isrc' then jsonb_build_object('isrc',t.isrc)
        when 'duration_ms' then jsonb_build_object('duration_ms',t.duration_ms)
        else null end
      from public.registry_tracks t where t.id=d.target_track_id)
    when d.action_key='provider_link' and d.target_track_id is not null then (
      select to_jsonb(l) from public.registry_track_provider_links l
      where l.track_id=d.target_track_id and l.provider_key=d.provider_key
        and l.provider_track_id=d.provider_track_id)
    when d.action_key='media_asset_binding' and d.target_track_id is not null then (
      select jsonb_build_object('artwork_image_id',t.artwork_image_id)
      from public.registry_tracks t where t.id=d.target_track_id)
    when d.action_key='track_link' then (
      select jsonb_build_object('determinationEventId',current_row.id,
        'determinationRevision',current_row.revision,'canonicalTrackId',current_row.canonical_track_id)
      from platform_private.charts2_current_determinations_v1() current_row
      where current_row.recording_id=d.recording_id)
    else op.result_payload
  end,
  'proposed',d.proposed_value,'operationId',d.operation_id,
  'executionGrantId',d.execution_grant_id,'executionAttempt',d.execution_attempt,
  'operationStatus',op.status,'verifierStatus',op.verifier_status,
  'affectedRows',op.affected_rows,
  'canonicalWriteEventId',d.canonical_write_event_id,
  'correctionWriteEventId',d.correction_write_event_id,
  'correction',op.result_payload->'correction','createdAt',d.created_at,'updatedAt',d.updated_at)
  order by d.recording_id,d.created_at,d.id)
  from mizizi_private.recording_registry_execution_decisions_v1 d
  left join platform_private.registry_mutation_operations op on op.id=d.operation_id
  where d.research_grant_id=p_research_grant),'[]'::jsonb);
end
$$;
revoke all on function public.admin_mizizi_recording_registry_execution_v1(uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.admin_mizizi_recording_registry_execution_v1(uuid) to authenticated;

commit;
