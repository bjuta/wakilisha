-- Integrated Charts Recording researcher. Reuse shared jobs, cases and immutable
-- evidence; no new store, canonical operation, media right or rank write.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

create function mizizi_private.assert_recording_research_executor_v1()
returns void language plpgsql security definer set search_path=pg_catalog as $$
begin
  perform mizizi_private.assert_executor_v1();
  if session_user <> 'mizizi_executor' then
    raise exception 'Recording research requires approved JIT login' using errcode='42501';
  end if;
end $$;

-- Admission is tied to the actual latest published freeze, not caller-supplied
-- titles, IDs or scores. A new determination/policy gets a new job, not a new case.
create function mizizi_private.admit_chart_recording_research_batch_v1(p_limit integer,p_policy_sha text)
returns setof jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
  ed public.wk_chart_editions_v2%rowtype;
  fr platform_private.charts2_private_freezes_v1%rowtype;
  d platform_private.charts2_recording_determination_events_v1%rowtype;
  w uuid; c uuid; rev integer; r record; receipt record; reason text; idem text; fp text;
begin
  perform mizizi_private.assert_recording_research_executor_v1();
  if p_limit is null or p_limit not between 1 and 100 or p_policy_sha is null or p_policy_sha !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid Recording batch' using errcode='22023';
  end if;
  select * into strict ed from public.wk_chart_editions_v2
   where program_id='top100' and status='published'
   order by edition_date desc,id desc limit 1;
  select * into strict fr from platform_private.charts2_private_freezes_v1
   where platform_private.charts2_public_edition_id_v2(id)=ed.id;
  if ed.rule_set_snapshot->>'contract' is distinct from 'charts2-recording-draft/v2'
     or jsonb_array_length(fr.ranking) is distinct from 100
     or encode(extensions.digest(fr.ranking::text,'sha256'),'hex') is distinct from fr.ranking_sha256
     or encode(extensions.digest(fr.closure_manifest::text,'sha256'),'hex') is distinct from fr.input_sha256
     or fr.closure_manifest->'ranking' is distinct from fr.ranking
     or (select count(*) from public.admin_audit_events a where a.event_type='charts2_recording_published_v2'
         and a.target_table='wk_chart_editions_v2' and a.target_record_id=ed.id
         and a.metadata->>'freeze_id'=fr.id::text and a.metadata->>'ranking_sha256'=fr.ranking_sha256
         and a.metadata->>'input_sha256'=fr.input_sha256) <> 1 then
    raise exception 'Unverified published Recording cohort' using errcode='55000';
  end if;
  select id into strict w from mizizi_private.workspaces where workspace_key='wakilisha-internal'
    and workspace_kind='internal' and status='active';
  for r in select (x->>'recording_id')::uuid as rid,min((x->>'position')::int) as pos
     from jsonb_array_elements(fr.ranking) x group by (x->>'recording_id')::uuid order by pos limit p_limit
  loop
    select * into d from platform_private.charts2_recording_determination_events_v1 x where x.recording_id=r.rid order by revision desc limit 1;
    if not found or d.state<>'confirmed' then
      return next jsonb_build_object('editionId',ed.id,'rankingSha256',fr.ranking_sha256,'rank',r.pos,
        'recordingId',r.rid,'status','not_confirmed');
      continue;
    end if;
    c:=mizizi_private.open_recording_research_case_v1(w,d.recording_id,d.id,d.revision,'charts.recording_research.v1');
    rev:=mizizi_private.read_recording_research_case_revision_v1(c,w,d.recording_id);
    reason:='charts.recording.research:'||d.id||':'||d.revision||':'||p_policy_sha;
    idem:='recording-research:'||encode(extensions.digest(c::text||':'||rev||':'||reason,'sha256'),'hex');
    fp:=encode(extensions.digest(convert_to(c::text||E'\n'||w::text||E'\n'||rev::text||
      E'\nread_only_research\n'||reason,'UTF8'),'sha256'),'hex');
    select j.id as job_id,j.status as job_status,'replayed'::text as outcome into receipt
      from platform_private.command_receipts cr join platform_private.jobs j on j.command_receipt_id=cr.id
      where cr.principal_key='system:mizizi' and cr.command_type='mizizi.case_research_v1'
        and cr.idempotency_key=idem and cr.request_fingerprint=fp and j.resource_id=c;
    if not found then
      select job_id,job_status,outcome into strict receipt from mizizi_private.admit_case_research_job_v1(
        c,w,rev,'system:mizizi',idem,fp,reason);
    end if;
    return next jsonb_build_object('editionId',ed.id,'rankingSha256',fr.ranking_sha256,'rank',r.pos,
      'recordingId',d.recording_id,'determinationEventId',d.id,'determinationRevision',d.revision,
      'caseId',c,'workspaceId',w,'jobId',receipt.job_id,'status',receipt.job_status,'outcome',receipt.outcome);
  end loop;
end $$;

-- A leased, exact Recording job is a prerequisite to every source spend/write.
-- The helper is private to the narrow gateways; it does not grant direct reads.
create function mizizi_private.recording_research_job_subject_v1(p_job uuid,p_worker text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare j platform_private.jobs%rowtype; c mizizi_private.cases%rowtype;
 d platform_private.charts2_recording_determination_events_v1%rowtype; pol text;
begin
 select * into strict j from platform_private.jobs where id=p_job for update;
 select * into strict c from mizizi_private.cases where id=j.resource_id for share;
 select * into strict d from platform_private.charts2_recording_determination_events_v1 where recording_id=c.subject_id order by revision desc limit 1;
 pol:=split_part(j.input_payload->>'reason',':',4);
 if j.command_type<>'mizizi.case_research_v1' or j.job_type<>'mizizi.case_research_v1'
   or j.status<>'running' or j.locked_by is distinct from p_worker or j.lease_expires_at<=clock_timestamp()
   or c.subject_type<>'recording' or c.claim_family_key<>'recording_research'
   or c.case_state not in ('open','in_progress') or c.current_stage<>'research'
   or c.revision is distinct from (j.input_payload->>'expected_case_revision')::int
   or j.input_payload->>'case_id' is distinct from c.id::text
   or j.input_payload->>'workspace_id' is distinct from c.workspace_id::text
   or j.input_payload->>'operation' is distinct from 'read_only_research'
   or d.state<>'confirmed' or pol is null or pol !~ '^[a-f0-9]{64}$'
   or j.input_payload->>'reason' is distinct from 'charts.recording.research:'||d.id||':'||d.revision||':'||pol
   or not exists(select 1 from mizizi_private.workspaces w where w.id=c.workspace_id and w.status='active'
     and w.workspace_key='wakilisha-internal')
   or not exists(select 1 from platform_private.command_receipts cr where cr.id=j.command_receipt_id
     and cr.resource_id=c.id and cr.status='accepted' and cr.command_type=j.command_type)
 then raise exception 'Recording research job no longer current' using errcode='55000'; end if;
 return jsonb_build_object('jobId',j.id,'caseId',c.id,'workspaceId',c.workspace_id,
   'caseRevision',c.revision,'recordingId',d.recording_id,'determinationEventId',d.id,
   'determinationRevision',d.revision,'policySha',pol,'leaseExpiresAt',j.lease_expires_at,
   'title',(select x->>'value' from jsonb_array_elements(d.assertions) x where x->>'field'='title' limit 1),
   'artist',(select x->>'value' from jsonb_array_elements(d.assertions) x where x->>'field'='artist_display' limit 1),
   'assertions',d.assertions,
   'registry',(select jsonb_strip_nulls(jsonb_build_object('title',t.title,'isrc',t.isrc,'durationMs',t.duration_ms))
     from public.registry_tracks t where t.id=d.canonical_track_id and t.status='active'),
   'leads',(select coalesce(jsonb_agg(distinct jsonb_build_object('provider',x->>'provider_key','objectId',x->>'provider_track_id')),'[]'::jsonb)
     from (select x from jsonb_array_elements(d.appearances) x where nullif(x->>'provider_track_id','') is not null
       union all select jsonb_build_object('provider_key',l.provider_key,'provider_track_id',l.provider_track_id)
       from public.registry_track_provider_links l join public.registry_tracks t on t.id=l.track_id and t.status='active'
       where t.id=d.canonical_track_id and l.match_status='matched' and (l.storefront is null or upper(l.storefront)='KE')) leads(x)),
   'sourceAttempts',coalesce(j.result_payload->'sourceAttempts','{}'::jsonb),
   'requestsReserved',coalesce((j.result_payload->>'requestsReserved')::integer,0));
end $$;

-- Retained observations are applicable only to this current determination and
-- policy, and only until their recorded private research permission expires.
create function mizizi_private.recording_research_receipts_v1(p_subject jsonb)
returns setof platform_private.registry_evidence_assertions language sql stable set search_path=pg_catalog as $$
 select e.* from mizizi_private.case_receipt_links l
 join platform_private.registry_evidence_assertions e on e.id=l.authority_id and e.assertion_fingerprint=l.authority_fingerprint
 where l.case_id=(p_subject->>'caseId')::uuid and l.workspace_id=(p_subject->>'workspaceId')::uuid
  and l.relation_type='evidence' and l.authority_schema='platform_private' and l.authority_object_type='registry_evidence_assertions'
  and e.subject_type='recording' and e.subject_id=(p_subject->>'recordingId')::uuid
  and e.claim_payload->>'determination_event_id'=p_subject->>'determinationEventId'
  and e.claim_payload->>'determination_revision'=p_subject->>'determinationRevision'
  and e.claim_payload->>'contract'='mizizi.recording_research_observation.v1'
  and e.claim_payload->>'policy_sha'=p_subject->>'policySha'
  and e.source_use_basis='research_observation'
  and (e.claim_payload->>'valid_until')::timestamptz>statement_timestamp()
  and e.claim_payload->>'publication_state'='held' and e.claim_payload->>'playback_state'='not_authorized'
  and not exists(select 1 from platform_private.registry_evidence_assertions rev
    where rev.subject_type='recording' and rev.subject_id=e.subject_id and rev.claim_key='registry.recording.research_review'
      and rev.claim_payload->>'evidence_id'=e.id::text and rev.claim_payload->>'decision'='revoke_source')
$$;

create function mizizi_private.read_recording_research_job_v1(p_job uuid,p_worker text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 s:=mizizi_private.recording_research_job_subject_v1(p_job,p_worker);
 return s||jsonb_build_object('retained',(select coalesce(jsonb_agg(jsonb_build_object(
   'evidenceId',e.id,'provider',e.claim_payload->>'provider','sourceRef',e.source_ref,
   'fields',e.claim_payload->'observation','standing',e.claim_payload->>'standing',
   'validUntil',e.claim_payload->>'valid_until')),'[]'::jsonb)
   from mizizi_private.recording_research_receipts_v1(s) e));
end $$;

-- Conservative reservation survives a crashed worker and retry. A web tool
-- request reserves its full search/fetch ceiling before any network activity.
create function mizizi_private.reserve_recording_research_requests_v1(p_job uuid,p_worker text,p_units integer)
returns integer language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb; n integer;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 s:=mizizi_private.recording_research_job_subject_v1(p_job,p_worker);
 n:=(s->>'requestsReserved')::int;
 if p_units is null or p_units not between 1 and 10 or n+p_units>20 then
   raise exception 'Recording research request budget exhausted' using errcode='55000';
 end if;
 update platform_private.jobs set result_payload=result_payload||jsonb_build_object('requestsReserved',n+p_units)
 where id=p_job;
 return n+p_units;
end $$;

-- Bounded source outcomes are part of the existing job journal, not a second queue.
create function mizizi_private.record_recording_research_source_attempt_v1(p_job uuid,p_worker text,p_provider text,
 p_status text,p_actual integer,p_candidates integer)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb; attempts jsonb; old jsonb;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 s:=mizizi_private.recording_research_job_subject_v1(p_job,p_worker);
 if p_provider is null or p_provider not in ('apple_music','spotify','musicbrainz','web')
 or p_status is null or p_status not in ('observed','no_evidence','unavailable','not_authorized','failed')
 or p_actual is null or p_actual not between 0 and 20 or p_candidates is null or p_candidates not between 0 and 20
 then raise exception 'Invalid source attempt receipt' using errcode='22023'; end if;
 attempts:=s->'sourceAttempts'; old:=attempts->p_provider;
 update platform_private.jobs set result_payload=result_payload||jsonb_build_object('sourceAttempts',
   attempts||jsonb_build_object(p_provider,jsonb_build_object('status',p_status,'actualRequests',
   coalesce((old->>'actualRequests')::int,0)+p_actual,'candidates',p_candidates))) where id=p_job;
end $$;

-- Strict flat factual field envelope, not raw provider material, media assets,
-- arbitrary model claims or a source licence. Private candidate/conflict only.
create function mizizi_private.record_recording_research_observation_v1(
 p_job uuid,p_worker text,p_provider text,p_object_id text,p_source_ref text,p_payload_sha text,
 p_fields jsonb,p_standing text,p_permission_ref text,p_valid_until timestamptz)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb; claim jsonb; fp text; eid uuid; kv record; v_case uuid; w uuid;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 s:=mizizi_private.recording_research_job_subject_v1(p_job,p_worker);
 if (s->>'requestsReserved')::int<1 or p_provider is null or p_provider not in ('apple_music','spotify','musicbrainz','web')
  or p_object_id is null or p_object_id !~ '^[A-Za-z0-9:_-]{4,128}$'
  or p_source_ref is null or octet_length(p_source_ref)>500 or p_source_ref !~ '^https://[A-Za-z0-9][A-Za-z0-9.-]+(/|$)'
  or (p_provider='apple_music' and p_source_ref !~ '^https://music[.]apple[.]com/')
  or (p_provider='spotify' and p_source_ref !~ '^https://open[.]spotify[.]com/')
  or (p_provider='musicbrainz' and p_source_ref !~ '^https://musicbrainz[.]org/')
  or p_source_ref ~* '[.](mp3|m4a|mp4|wav|flac|jpg|jpeg|png|webp|gif)([?]|$)'
  or p_source_ref ~ '[[:space:]@#]' or p_source_ref ~* '[?&](token|secret|password|auth|signature|api.?key)=' or p_payload_sha is null or p_payload_sha !~ '^[a-f0-9]{64}$'
  or p_standing is null or p_standing not in ('candidate','conflict')
  or p_permission_ref is null or length(btrim(p_permission_ref)) not between 12 and 400
  or p_valid_until is null or p_valid_until<=clock_timestamp() or p_valid_until>clock_timestamp()+interval '90 days'
  or jsonb_typeof(p_fields) is distinct from 'object' or p_fields='{}'::jsonb or octet_length(p_fields::text)>4096
 then raise exception 'Invalid factual research observation' using errcode='22023'; end if;
 for kv in select * from jsonb_each(p_fields) loop
   if kv.key not in ('title','artist','isrc','releaseTitle','releaseDate','releaseType','durationMs','label',
     'credit','distributor','context','artworkAvailable','previewAvailable','destinationAvailable')
    or (kv.key in ('artworkAvailable','previewAvailable','destinationAvailable') and jsonb_typeof(kv.value)<>'boolean')
    or (kv.key='durationMs' and (jsonb_typeof(kv.value)<>'number' or kv.value::text !~ '^[1-9][0-9]{0,8}$'))
    or (kv.key not in ('durationMs','artworkAvailable','previewAvailable','destinationAvailable')
       and (jsonb_typeof(kv.value)<>'string' or length(kv.value#>>'{}') not between 1 and 500
         or kv.value#>>'{}' ~* 'https?://|<[^>]*>'))
   then raise exception 'Unapproved factual field or media claim' using errcode='22023'; end if;
 end loop;
 v_case:=(s->>'caseId')::uuid; w:=(s->>'workspaceId')::uuid;
 claim:=jsonb_build_object('contract','mizizi.recording_research_observation.v1',
  'case_id',v_case,'case_revision',s->'caseRevision',
  'determination_event_id',s->'determinationEventId','determination_revision',s->'determinationRevision',
  'provider',p_provider,'provider_object_id',p_object_id,'territory','KE','policy_sha',s->>'policySha',
  'observation',p_fields,'standing',p_standing,'valid_until',p_valid_until,
  'publication_state','held','playback_state','not_authorized');
 fp:=encode(extensions.digest(jsonb_build_object('subject',s->'recordingId','claim',claim,
   'source_ref',p_source_ref,'source_payload_fingerprint',p_payload_sha,'permission',p_permission_ref)::text,'sha256'),'hex');
 insert into platform_private.registry_evidence_assertions(subject_type,subject_id,claim_key,claim_payload,
  trust_class,source_kind,source_ref,source_payload_fingerprint,observed_at,recorded_by_principal_key,
  assertion_fingerprint,originator_ref,upstream_source_ref,lineage_key,verification_method,source_use_basis,source_use_detail)
 values('recording',(s->>'recordingId')::uuid,'registry.recording.research',claim,
  case when p_provider='web' then 'WEB_UNTRUSTED' else 'EXTERNAL_EVIDENCE' end,
  case when p_provider='web' then 'web_research' else 'provider_api' end,p_source_ref,p_payload_sha,clock_timestamp(),
  'system:mizizi',fp,'mizizi:recording_case:'||v_case,p_source_ref,p_source_ref,'candidate_observation',
  'research_observation',p_permission_ref)
 on conflict(assertion_fingerprint) do nothing;
 select id into strict eid from platform_private.registry_evidence_assertions where assertion_fingerprint=fp;
 insert into mizizi_private.case_receipt_links(workspace_id,case_id,relation_type,authority_schema,
  authority_object_type,authority_id,authority_fingerprint,linked_by_actor_key,link_reason)
 values(w,v_case,'evidence','platform_private','registry_evidence_assertions',eid,fp,'system:mizizi',
  'Linked current leased Recording factual research observation; no media or canonical authority.')
 on conflict on constraint mizizi_case_receipt_links_unique do nothing;
 return eid;
end $$;

create function mizizi_private.read_recording_research_batch_results_v1(p_jobs uuid[])
returns setof jsonb language plpgsql security definer set search_path=pg_catalog as $$
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 if p_jobs is null or cardinality(p_jobs) not between 1 and 100 then raise exception 'Invalid research batch'; end if;
 return query select jsonb_build_object('jobId',j.id,'caseId',c.id,'recordingId',c.subject_id,
   'status',case when j.status='succeeded' and (
     not exists(select 1 from platform_private.charts2_current_determinations_v1() d
       where d.recording_id=c.subject_id and d.state='confirmed' and j.input_payload->>'reason' like
         'charts.recording.research:'||d.id||':'||d.revision||':%')
     or exists(select 1 from jsonb_array_elements_text(coalesce(j.result_payload->'sourceReferences','[]'::jsonb)) x(ref)
        where not exists(select 1 from platform_private.registry_evidence_assertions e
          where e.id::text=x.ref and (e.claim_payload->>'valid_until')::timestamptz>statement_timestamp()
            and not exists(select 1 from platform_private.registry_evidence_assertions rev
              where rev.subject_type='recording' and rev.subject_id=e.subject_id and rev.claim_key='registry.recording.research_review'
                and rev.claim_payload->>'evidence_id'=e.id::text and rev.claim_payload->>'decision'='revoke_source')))
     ) then 'revalidation_required' else j.status end,'requestsReserved',coalesce(j.result_payload->'requestsReserved','0'::jsonb),
   'sourceAttempts',coalesce(j.result_payload->'sourceAttempts','{}'::jsonb),
   'sourceReferences',coalesce(j.result_payload->'sourceReferences','[]'::jsonb),
   'initialKnowledge',coalesce((select jsonb_object_agg(a->>'field',a->'value')
      from platform_private.charts2_recording_determination_events_v1 d cross join lateral jsonb_array_elements(d.assertions) a
      where d.id::text=split_part(j.input_payload->>'reason',':',2)),'{}'::jsonb),
   'findings',coalesce((select jsonb_agg(jsonb_build_object('evidenceId',e.id,'provider',e.claim_payload->>'provider',
      'sourceRef',e.source_ref,'fields',e.claim_payload->'observation','standing',e.claim_payload->>'standing',
      'validUntil',e.claim_payload->>'valid_until','observedAt',e.observed_at) order by e.created_at)
     from platform_private.registry_evidence_assertions e join mizizi_private.case_receipt_links l
       on l.authority_id=e.id and l.authority_fingerprint=e.assertion_fingerprint
     where e.subject_type='recording' and e.subject_id=c.subject_id and l.case_id=c.id and l.workspace_id=c.workspace_id
       and l.relation_type='evidence' and e.claim_payload->>'contract'='mizizi.recording_research_observation.v1'
       and e.claim_payload->>'determination_event_id'=split_part(j.input_payload->>'reason',':',2)
       and e.claim_payload->>'policy_sha'=split_part(j.input_payload->>'reason',':',4)),'[]'::jsonb),
   'eligiblePublicEnrichment',platform_private.charts2_recording_research_enrichment_v1(c.subject_id))
 from platform_private.jobs j join mizizi_private.cases c on c.id=j.resource_id
 join mizizi_private.workspaces w on w.id=c.workspace_id and w.workspace_key='wakilisha-internal'
 where j.id=any(p_jobs) and j.command_type='mizizi.case_research_v1'
 and c.subject_type='recording' and j.input_payload->>'reason' like 'charts.recording.research:%';
end $$;

-- Genuine service-role worker transport, narrowed to the admitted batch.
create function public.mizizi_claim_recording_research_jobs_v1(
  p_job_ids uuid[], p_worker_id text, p_limit integer default 1, p_lease_seconds integer default 300
)
returns table(
  job_id uuid, command_receipt_id uuid, resource_id uuid, command_type text,
  job_type text, attempt_count integer, max_attempts integer,
  input_payload jsonb, lease_expires_at timestamptz
)
language plpgsql security definer set search_path to 'pg_catalog'
as $claim$
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'Service-role access is required' using errcode='42501';
  end if;
  if p_job_ids is null or cardinality(p_job_ids) not between 1 and 100 or p_worker_id is null or p_worker_id !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$'
     or p_limit is null or p_limit not between 1 and 10
     or p_lease_seconds is null or p_lease_seconds not between 30 and 3600 then
    raise exception 'Invalid MIZIZI job claim arguments' using errcode='22023';
  end if;
  return query
  with candidates as (
    select j.id
      from platform_private.jobs j
      join mizizi_private.case_resource_bindings b
        on b.resource_id=j.resource_id and b.case_id=j.resource_id
      join mizizi_private.cases c
        on c.id=b.case_id and c.workspace_id=b.workspace_id
      join platform_private.command_receipts cr
        on cr.id=j.command_receipt_id and cr.resource_id=j.resource_id
          and cr.command_type=j.command_type
     where j.id=any(p_job_ids)
       and j.input_payload->>'reason' like 'charts.recording.research:%'
       and j.command_type='mizizi.case_research_v1'
       and j.job_type='mizizi.case_research_v1'
       and j.status in ('queued','retry_wait')
       and j.available_at<=now()
       and j.attempt_count<j.max_attempts
       and j.locked_by is null
       and cr.status='accepted'
       and c.subject_type='recording' and c.claim_family_key='recording_research'
       and c.case_state in ('open','in_progress')
       and c.current_stage='research'
       and c.revision=(j.input_payload->>'expected_case_revision')::integer
       and exists(select 1 from platform_private.charts2_current_determinations_v1() d
         where d.recording_id=c.subject_id and d.state='confirmed'
           and j.input_payload->>'reason' like 'charts.recording.research:'||d.id||':'||d.revision||':%')
       and (j.input_payload->>'case_id')::uuid=c.id
       and (j.input_payload->>'workspace_id')::uuid=c.workspace_id
       and j.input_payload->>'operation'='read_only_research'
     order by j.priority,j.available_at,j.created_at
     for update of j skip locked
     limit p_limit
  ), claimed as (
    update platform_private.jobs j
       set status='running', attempt_count=j.attempt_count+1,
           locked_by=p_worker_id, locked_at=now(),
           lease_expires_at=now()+make_interval(secs=>p_lease_seconds),
           started_at=coalesce(j.started_at,now())
      from candidates
     where j.id=candidates.id
     returning j.*
  )
  select x.id,x.command_receipt_id,x.resource_id,x.command_type,
         x.job_type,x.attempt_count,x.max_attempts,x.input_payload,x.lease_expires_at
    from claimed x;
end;
$claim$;

create function public.mizizi_recover_recording_research_jobs_v1(
  p_job_ids uuid[], p_limit integer default 10, p_retry_delay_seconds integer default 30
)
returns integer
language plpgsql security definer set search_path to 'pg_catalog'
as $recover$
declare
  v_job platform_private.jobs%rowtype;
  v_count integer := 0;
  v_error text;
  v_event_type text;
  v_dead boolean;
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'Service-role access is required' using errcode='42501';
  end if;
  if p_job_ids is null or cardinality(p_job_ids) not between 1 and 100 or p_limit is null or p_limit not between 1 and 100
     or p_retry_delay_seconds is null or p_retry_delay_seconds not between 1 and 3600 then
    raise exception 'Invalid MIZIZI lease recovery arguments' using errcode='22023';
  end if;
  for v_job in
    select j.* from platform_private.jobs j
     join mizizi_private.cases c on c.id=j.resource_id and c.subject_type='recording' and c.claim_family_key='recording_research'
     where j.id=any(p_job_ids)
       and j.input_payload->>'reason' like 'charts.recording.research:%'
       and j.command_type='mizizi.case_research_v1'
       and j.job_type='mizizi.case_research_v1'
       and j.status='running'
       and j.lease_expires_at is not null
       and j.lease_expires_at<=now()
     order by j.lease_expires_at,j.created_at
     for update of j skip locked
     limit p_limit
  loop
    v_dead := v_job.attempt_count >= v_job.max_attempts;
    v_error := case when v_dead then
      'MIZIZI research lease expired after final allowed attempt.'
      else 'MIZIZI research lease expired before completion.' end;
    select case when v_dead then ct.failure_event_type else ct.retry_event_type end
      into strict v_event_type
      from platform_private.command_types ct
     where ct.command_type=v_job.command_type and ct.job_type=v_job.job_type and ct.enabled;
    if v_dead then
      update platform_private.jobs
         set status='dead_letter',locked_by=null,locked_at=null,
             lease_expires_at=null,finished_at=now(),last_error=v_error
       where id=v_job.id;
      update platform_private.command_receipts
         set status='failed',error_code='job_failed',error_message=v_error,
             completed_at=now()
       where id=v_job.command_receipt_id and status='accepted';
      if not found then
        raise exception 'MIZIZI terminal receipt mismatch' using errcode='23514';
      end if;
      insert into platform_private.outbox_events(
        event_key,command_receipt_id,job_id,command_type,aggregate_id,event_type,payload
      ) values (
        'command:'||v_job.command_receipt_id::text||':failed',
        v_job.command_receipt_id,v_job.id,v_job.command_type,v_job.resource_id,v_event_type,
        jsonb_build_object('command_receipt_id',v_job.command_receipt_id,'job_id',v_job.id,
          'resource_id',v_job.resource_id,'error',v_error,'failed_at',now())
      ) on conflict(event_key) do nothing;
    else
      update platform_private.jobs
         set status='retry_wait',available_at=now()+make_interval(secs=>p_retry_delay_seconds),
             locked_by=null,locked_at=null,lease_expires_at=null,last_error=v_error
       where id=v_job.id;
      insert into platform_private.outbox_events(
        event_key,command_receipt_id,job_id,command_type,aggregate_id,event_type,payload
      ) values (
        'job:'||v_job.id::text||':retry:'||v_job.attempt_count::text,
        v_job.command_receipt_id,v_job.id,v_job.command_type,v_job.resource_id,v_event_type,
        jsonb_build_object('command_receipt_id',v_job.command_receipt_id,'job_id',v_job.id,
          'resource_id',v_job.resource_id,'attempt_count',v_job.attempt_count,
          'error',v_error,'available_at',now()+make_interval(secs=>p_retry_delay_seconds))
      ) on conflict(event_key) do nothing;
    end if;
    v_count := v_count + 1;
  end loop;
  return v_count;
end;
$recover$;

-- Verify exact source receipts directly in the database at completion; a source
-- reference is not evidence by itself. Preserve the shared completion and outbox.
create function public.mizizi_complete_recording_research_job_v1(p_job_id uuid,p_worker_id text,p_result jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb; refs jsonb; n integer;
begin
 if coalesce(auth.role(),'')<>'service_role' then raise exception 'Service-role required' using errcode='42501'; end if;
 s:=mizizi_private.recording_research_job_subject_v1(p_job_id,p_worker_id);
 refs:=p_result->'sourceReferences';
 if p_result->>'contract' is distinct from 'mizizi.read_only_research_result.v1'
   or p_result->>'caseId' is distinct from s->>'caseId'
   or jsonb_typeof(refs) is distinct from 'array' or jsonb_array_length(refs)>20
   or p_result->>'status' is null or p_result->>'status' not in ('evidence_recorded','insufficient_evidence')
   or (p_result->>'status'='evidence_recorded')<>(jsonb_array_length(refs)>0)
 then raise exception 'Invalid Recording worker completion' using errcode='22023'; end if;
 select count(*) into n from mizizi_private.recording_research_receipts_v1(s) e
 where e.id::text in(select jsonb_array_elements_text(refs));
 if n<>jsonb_array_length(refs) then raise exception 'Recording receipts no longer current' using errcode='55000'; end if;
 return public.mizizi_complete_case_research_job_v1(p_job_id,p_worker_id,
   jsonb_build_object('contract',p_result->>'contract','caseId',s->>'caseId','status',p_result->>'status',
    'sourceReferences',refs,'requestsReserved',s->'requestsReserved','sourceAttempts',s->'sourceAttempts'));
end $$;

-- Verified receipt adapter for the existing worker's source verification.
create function mizizi_private.verify_recording_research_sources_v1(p_job uuid,p_worker text,p_refs uuid[])
returns setof jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 s:=mizizi_private.recording_research_job_subject_v1(p_job,p_worker);
 return query select jsonb_build_object('sourceId',e.id,'caseId',s->'caseId','workspaceId',s->'workspaceId',
   'sourceUseBasis','research_observation','subjectType','recording','observationOnly',true,
   'permissionAuthorityRef',e.source_use_detail,'privateResearchAllowed',true,
   'sourceOriginRef',e.source_ref,'lineageKey',e.lineage_key,
   'sourcePayloadFingerprint',e.source_payload_fingerprint,'observedAt',e.observed_at,
   'validUntil',e.claim_payload->'valid_until','revokedAt',null)
 from mizizi_private.recording_research_receipts_v1(s) e where e.id=any(p_refs);
end $$;

-- Review uses the existing Headquarters operator authority and append-only
-- evidence/receipt ledger. There is no auto-approval or execution grant.
create function public.admin_mizizi_recording_observations_v1(p_case uuid)
returns setof jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 perform mizizi_private.assert_headquarters_operator_v1('reader');
 return query select jsonb_build_object('evidenceId',e.id,'sourceRef',e.source_ref,
   'provider',e.claim_payload->>'provider','fields',e.claim_payload->'observation',
   'standing',e.claim_payload->>'standing','validUntil',e.claim_payload->>'valid_until',
   'observedAt',e.observed_at,'current',d.state='confirmed' and e.claim_payload->>'determination_event_id'=d.id::text
    and (e.claim_payload->>'valid_until')::timestamptz>statement_timestamp(),
   'reviews',(select coalesce(jsonb_object_agg(z.field,z.action),'{}'::jsonb) from (
      select distinct on (rev.claim_payload->>'field') rev.claim_payload->>'field' as field,rev.claim_payload->>'decision' as action
      from platform_private.registry_evidence_assertions rev where rev.subject_type='recording' and rev.subject_id=e.subject_id
      and rev.claim_key='registry.recording.research_review' and rev.claim_payload->>'evidence_id'=e.id::text
      order by rev.claim_payload->>'field',rev.created_at desc,rev.id desc) z))
 from mizizi_private.cases c join mizizi_private.workspaces w on w.id=c.workspace_id and w.workspace_key='wakilisha-internal' and w.status='active'
 join mizizi_private.case_receipt_links l on l.case_id=c.id and l.workspace_id=c.workspace_id and l.relation_type='evidence'
 join platform_private.registry_evidence_assertions e on e.id=l.authority_id and e.assertion_fingerprint=l.authority_fingerprint
 join platform_private.charts2_current_determinations_v1() d on d.recording_id=c.subject_id
 where c.id=p_case and c.subject_type='recording' and e.subject_type='recording' and e.subject_id=c.subject_id
 and e.claim_payload->>'contract'='mizizi.recording_research_observation.v1'
 order by e.created_at desc limit 100;
end $$;

create function public.admin_mizizi_review_recording_field_v1(p_case uuid,p_evidence uuid,p_field text,
 p_decision text,p_reason text,p_valid_until timestamptz)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid; c mizizi_private.cases%rowtype; e platform_private.registry_evidence_assertions%rowtype;
 d platform_private.charts2_recording_determination_events_v1%rowtype; claim jsonb; fp text; review_id uuid;
begin
 actor:=mizizi_private.assert_headquarters_operator_v1('reviewer');
 if p_field is null or p_field not in ('isrc','releaseTitle','releaseDate','releaseType','durationMs','label','credit','distributor','context','source')
  or p_decision is null or p_decision not in ('approve_display','revoke_display','revoke_source')
  or (p_field='source') is distinct from (p_decision='revoke_source')
  or p_reason is null or length(btrim(p_reason)) not between 12 and 1000
 then raise exception 'Invalid factual field review' using errcode='22023'; end if;
 select c0.* into strict c from mizizi_private.cases c0 join mizizi_private.workspaces w on w.id=c0.workspace_id
 where c0.id=p_case and c0.subject_type='recording' and w.workspace_key='wakilisha-internal' and w.status='active' for update of c0;
 select e0.* into strict e from platform_private.registry_evidence_assertions e0
 join mizizi_private.case_receipt_links l on l.authority_id=e0.id and l.authority_fingerprint=e0.assertion_fingerprint
 where e0.id=p_evidence and l.case_id=c.id and l.workspace_id=c.workspace_id and l.relation_type='evidence'
  and e0.subject_type='recording' and e0.subject_id=c.subject_id
  and e0.claim_payload->>'contract'='mizizi.recording_research_observation.v1';
 select * into strict d from platform_private.charts2_recording_determination_events_v1 where recording_id=c.subject_id order by revision desc limit 1;
 if p_field<>'source' and not (e.claim_payload->'observation' ? p_field) then raise exception 'Field not observed' using errcode='22023'; end if;
 if p_decision='approve_display' and (d.state<>'confirmed' or e.claim_payload->>'determination_event_id'<>d.id::text
   or e.claim_payload->>'standing'<>'candidate' or c.case_state not in ('open','in_progress','done_for_now')
   or p_valid_until is null or p_valid_until<=clock_timestamp()
   or p_valid_until>(e.claim_payload->>'valid_until')::timestamptz
   or exists(select 1 from platform_private.registry_evidence_assertions rev where rev.subject_type='recording'
      and rev.subject_id=e.subject_id and rev.claim_key='registry.recording.research_review'
      and rev.claim_payload->>'evidence_id'=e.id::text and rev.claim_payload->>'decision'='revoke_source'))
 then raise exception 'Cannot approve stale, conflicting or expired observation' using errcode='55000'; end if;
 -- Human reviewer affirms version, accuracy AND source-specific display use;
 -- revocation may be recorded even for an expired or superseded source.
 claim:=jsonb_build_object('contract','mizizi.recording_research_review.v1','case_id',c.id,
  'evidence_id',e.id,'evidence_fingerprint',e.assertion_fingerprint,'field',p_field,
  'decision',p_decision,'reviewer',actor,'reason',btrim(p_reason),
  'valid_until',case when p_decision='approve_display' then p_valid_until else null end,
  'determination_event_id',e.claim_payload->'determination_event_id','determination_revision',e.claim_payload->'determination_revision');
 fp:=encode(extensions.digest((claim||jsonb_build_object('event_id',gen_random_uuid()))::text,'sha256'),'hex');
 insert into platform_private.registry_evidence_assertions(subject_type,subject_id,claim_key,claim_payload,
  trust_class,source_kind,source_ref,source_payload_fingerprint,observed_at,recorded_by_principal_key,
  assertion_fingerprint,originator_ref,upstream_source_ref,lineage_key,verification_method,source_use_basis,source_use_detail)
 values('recording',c.subject_id,'registry.recording.research_review',claim,'TRUSTED_CONTROL','headquarters_review',
  'mizizi:review:'||actor,fp,clock_timestamp(),'system:mizizi',fp,'user:'||actor,e.source_ref,e.lineage_key,
  'human_field_review','first_party',btrim(p_reason)) returning id into review_id;
 insert into mizizi_private.case_receipt_links(workspace_id,case_id,relation_type,authority_schema,authority_object_type,
  authority_id,authority_fingerprint,linked_by_actor_key,link_reason)
 values(c.workspace_id,c.id,'evidence','platform_private','registry_evidence_assertions',review_id,fp,'user:'||actor,
  'Recorded independent factual field display decision; no media or Registry mutation authority.');
 return review_id;
end $$;

-- Project only currently reviewed, non-conflicting facts; never source bodies,
-- internal IDs, identity labels, asset URLs or playable destinations.
create function platform_private.charts2_recording_research_enrichment_v1(p_recording uuid)
returns jsonb language sql stable security definer set search_path=pg_catalog as $$
 with current_subject as (select * from (select * from platform_private.charts2_recording_determination_events_v1 d where d.recording_id=p_recording order by d.revision desc limit 1) latest where latest.state='confirmed'),
 decisions as (
   select distinct on (r.claim_payload->>'evidence_id',r.claim_payload->>'field') r.claim_payload
   from platform_private.registry_evidence_assertions r where r.subject_type='recording' and r.subject_id=p_recording
    and r.claim_key='registry.recording.research_review' and r.trust_class='TRUSTED_CONTROL'
    and r.claim_payload->>'contract'='mizizi.recording_research_review.v1'
   order by r.claim_payload->>'evidence_id',r.claim_payload->>'field',r.created_at desc,r.id desc
 ), reviewed as (
  select a.claim_payload->>'field' as field,e.claim_payload->'observation'->(a.claim_payload->>'field') as value
  from decisions a join platform_private.registry_evidence_assertions e
    on e.id=(a.claim_payload->>'evidence_id')::uuid and e.assertion_fingerprint=a.claim_payload->>'evidence_fingerprint'
  join current_subject d on e.subject_id=d.recording_id and e.claim_payload->>'determination_event_id'=d.id::text
  join mizizi_private.cases c on c.id=(e.claim_payload->>'case_id')::uuid and c.subject_id=d.recording_id
  join mizizi_private.workspaces w on w.id=c.workspace_id and w.status='active' and w.workspace_key='wakilisha-internal'
  where a.claim_payload->>'decision'='approve_display' and (a.claim_payload->>'valid_until')::timestamptz>statement_timestamp()
   and (e.claim_payload->>'valid_until')::timestamptz>statement_timestamp()
   and e.subject_type='recording' and e.claim_payload->>'contract'='mizizi.recording_research_observation.v1'
   and e.claim_payload->>'standing'='candidate' and c.case_state in ('open','in_progress','done_for_now')
   and not exists(select 1 from decisions rev where rev.claim_payload->>'evidence_id'=e.id::text
     and rev.claim_payload->>'decision'='revoke_source')
   and a.claim_payload->>'field' in ('isrc','releaseTitle','releaseDate','releaseType','durationMs','label','credit','distributor','context')
 ), selected as (
  select field,case when field in ('credit','context') then jsonb_agg(distinct value)
                    else (jsonb_agg(distinct value)->0) end as value
  from reviewed where value is not null group by field
  having field in ('credit','context') or count(distinct value)=1
 ) select coalesce(jsonb_object_agg(field,value),'{}'::jsonb) from selected
$$;

-- Preserve the exact current projection, its ACL and all release/SEO checks.
-- Update only the pinned projection dependency fingerprint after adding one field.
do $patch$
declare old_body text; new_body text; old_def text; new_sha text; manifest text; clone_body text; clone_def text;
 old_sha constant text:='88903672c98e6d0c3487282177e19087a7bc5be9b33abaa65a5957ed482b2e20';
 anchor constant text:=$a$'artworkUrl',ce.artwork_url,'score',ce.total_score$a$;
begin
 perform platform_private.seo_snapshot_dependency_check_v1(true);
 select prosrc,pg_get_functiondef(oid) into strict old_body,old_def from pg_proc
 where oid='public.charts2_public_recording_projection_v2(text)'::regprocedure;
 if encode(extensions.digest(old_body,'sha256'),'hex')<>old_sha
    or length(old_body)-length(replace(old_body,anchor,''))<>length(anchor)
 then raise exception 'Chart research projection preimage drift'; end if;
 new_body:=replace(old_body,anchor,$a$'researchEnrichment',platform_private.charts2_recording_research_enrichment_v1(c.rid::uuid),'artworkUrl',ce.artwork_url,'score',ce.total_score$a$);
 new_sha:=encode(extensions.digest(new_body,'sha256'),'hex');
 execute replace(old_def,old_body,new_body);
 select prosrc,pg_get_functiondef(oid) into strict clone_body,clone_def from pg_proc
 where oid='platform_private.seo_snapshot_chart_v1(text)'::regprocedure;
 if length(clone_body)-length(replace(clone_body,anchor,''))<>length(anchor)
 then raise exception 'Chart research SEO clone anchor drift'; end if;
 execute replace(clone_def,clone_body,replace(clone_body,anchor,$a$'researchEnrichment',platform_private.charts2_recording_research_enrichment_v1(c.rid::uuid),'artworkUrl',ce.artwork_url,'score',ce.total_score$a$));
 select pg_get_functiondef('platform_private.seo_snapshot_dependency_manifest_v1()'::regprocedure) into strict manifest;
 if length(manifest)-length(replace(manifest,old_sha,''))<>length(old_sha)
 then raise exception 'Chart research SEO fingerprint anchor drift'; end if;
 execute replace(manifest,old_sha,new_sha);
 perform platform_private.seo_snapshot_dependency_check_v1(true);
end $patch$;

revoke all on function
 mizizi_private.assert_recording_research_executor_v1(),
 mizizi_private.recording_research_job_subject_v1(uuid,text),
 mizizi_private.recording_research_receipts_v1(jsonb),
 platform_private.charts2_recording_research_enrichment_v1(uuid)
 from public,anon,authenticated,service_role,mizizi_executor;
revoke all on function
 mizizi_private.admit_chart_recording_research_batch_v1(integer,text),
 mizizi_private.read_recording_research_job_v1(uuid,text),
 mizizi_private.read_recording_research_batch_results_v1(uuid[]),
 mizizi_private.reserve_recording_research_requests_v1(uuid,text,integer),
 mizizi_private.record_recording_research_source_attempt_v1(uuid,text,text,text,integer,integer),
 mizizi_private.record_recording_research_observation_v1(uuid,text,text,text,text,text,jsonb,text,text,timestamptz),
 mizizi_private.verify_recording_research_sources_v1(uuid,text,uuid[])
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function
 mizizi_private.admit_chart_recording_research_batch_v1(integer,text),
 mizizi_private.read_recording_research_job_v1(uuid,text),
 mizizi_private.read_recording_research_batch_results_v1(uuid[]),
 mizizi_private.reserve_recording_research_requests_v1(uuid,text,integer),
 mizizi_private.record_recording_research_source_attempt_v1(uuid,text,text,text,integer,integer),
 mizizi_private.record_recording_research_observation_v1(uuid,text,text,text,text,text,jsonb,text,text,timestamptz),
 mizizi_private.verify_recording_research_sources_v1(uuid,text,uuid[])
 to mizizi_executor;
revoke all on function
 public.mizizi_claim_recording_research_jobs_v1(uuid[],text,integer,integer),
 public.mizizi_recover_recording_research_jobs_v1(uuid[],integer,integer),
 public.mizizi_complete_recording_research_job_v1(uuid,text,jsonb)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function
 public.mizizi_claim_recording_research_jobs_v1(uuid[],text,integer,integer),
 public.mizizi_recover_recording_research_jobs_v1(uuid[],integer,integer),
 public.mizizi_complete_recording_research_job_v1(uuid,text,jsonb) to service_role;
revoke all on function public.admin_mizizi_recording_observations_v1(uuid),
 public.admin_mizizi_review_recording_field_v1(uuid,uuid,text,text,text,timestamptz)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function public.admin_mizizi_recording_observations_v1(uuid),
 public.admin_mizizi_review_recording_field_v1(uuid,uuid,text,text,text,timestamptz) to authenticated;
commit;
