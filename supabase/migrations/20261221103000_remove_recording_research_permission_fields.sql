-- Recording research observations no longer carry access-reference or expiry
-- metadata. Historical immutable assertions are left untouched.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';


create or replace function mizizi_private.recording_research_receipts_v1(p_subject jsonb)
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
  and e.claim_payload->>'publication_state'='held' and e.claim_payload->>'playback_state'='not_authorized'
  and not exists(select 1 from platform_private.registry_evidence_assertions rev
    where rev.subject_type='recording' and rev.subject_id=e.subject_id and rev.claim_key='registry.recording.research_review'
      and rev.claim_payload->>'evidence_id'=e.id::text and rev.claim_payload->>'decision'='revoke_source')
$$;

create or replace function mizizi_private.read_recording_research_job_v1(p_job uuid,p_worker text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 s:=mizizi_private.recording_research_job_subject_v1(p_job,p_worker);
 return s||jsonb_build_object('retained',(select coalesce(jsonb_agg(jsonb_build_object(
   'evidenceId',e.id,'provider',e.claim_payload->>'provider','sourceRef',e.source_ref,
   'fields',e.claim_payload->'observation','standing',e.claim_payload->>'standing')),'[]'::jsonb)
   from mizizi_private.recording_research_receipts_v1(s) e));
end $$;

drop function mizizi_private.record_recording_research_observation_v1(uuid,text,text,text,text,text,jsonb,text,text,timestamptz);

create or replace function mizizi_private.record_recording_research_observation_v1(
 p_job uuid,p_worker text,p_provider text,p_object_id text,p_source_ref text,p_payload_sha text,
 p_fields jsonb,p_standing text)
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
  'observation',p_fields,'standing',p_standing,
  'publication_state','held','playback_state','not_authorized');
 fp:=encode(extensions.digest(jsonb_build_object('subject',s->'recordingId','claim',claim,
   'source_ref',p_source_ref,'source_payload_fingerprint',p_payload_sha)::text,'sha256'),'hex');
 insert into platform_private.registry_evidence_assertions(subject_type,subject_id,claim_key,claim_payload,
  trust_class,source_kind,source_ref,source_payload_fingerprint,observed_at,recorded_by_principal_key,
  assertion_fingerprint,originator_ref,upstream_source_ref,lineage_key,verification_method,source_use_basis,source_use_detail)
 values('recording',(s->>'recordingId')::uuid,'registry.recording.research',claim,
  case when p_provider='web' then 'WEB_UNTRUSTED' else 'EXTERNAL_EVIDENCE' end,
  case when p_provider='web' then 'web_research' else 'provider_api' end,p_source_ref,p_payload_sha,clock_timestamp(),
  'system:mizizi',fp,'mizizi:recording_case:'||v_case,p_source_ref,p_source_ref,'candidate_observation',
  'research_observation',null)
 on conflict(assertion_fingerprint) do nothing;
 select id into strict eid from platform_private.registry_evidence_assertions where assertion_fingerprint=fp;
 insert into mizizi_private.case_receipt_links(workspace_id,case_id,relation_type,authority_schema,
  authority_object_type,authority_id,authority_fingerprint,linked_by_actor_key,link_reason)
 values(w,v_case,'evidence','platform_private','registry_evidence_assertions',eid,fp,'system:mizizi',
  'Linked current leased Recording factual research observation; no media or canonical authority.')
 on conflict on constraint mizizi_case_receipt_links_unique do nothing;
 return eid;
end $$;

create or replace function mizizi_private.read_recording_research_batch_results_v1(p_jobs uuid[])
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
          where e.id::text=x.ref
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
      'observedAt',e.observed_at) order by e.created_at)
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

create or replace function mizizi_private.verify_recording_research_sources_v1(p_job uuid,p_worker text,p_refs uuid[])
returns setof jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 s:=mizizi_private.recording_research_job_subject_v1(p_job,p_worker);
 return query select jsonb_build_object('sourceId',e.id,'caseId',s->'caseId','workspaceId',s->'workspaceId',
   'sourceUseBasis','research_observation','subjectType','recording','observationOnly',true,
   'sourceOriginRef',e.source_ref,'lineageKey',e.lineage_key,
   'sourcePayloadFingerprint',e.source_payload_fingerprint,'observedAt',e.observed_at,
   'revokedAt',null)
 from mizizi_private.recording_research_receipts_v1(s) e where e.id=any(p_refs);
end $$;

create or replace function public.admin_mizizi_recording_observations_v1(p_case uuid)
returns setof jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
begin
 perform mizizi_private.assert_headquarters_operator_v1('reader');
 return query select jsonb_build_object('evidenceId',e.id,'sourceRef',e.source_ref,
   'provider',e.claim_payload->>'provider','fields',e.claim_payload->'observation',
   'fingerprint',e.assertion_fingerprint,'lineage',e.lineage_key,'payloadFingerprint',e.source_payload_fingerprint,
   'legitimacyReviews',(select coalesce(jsonb_object_agg(z.field,z.decision),'{}'::jsonb) from (
    select distinct on (r.claim_payload->>'field') r.claim_payload->>'field' field,r.claim_payload->>'decision' decision
    from platform_private.registry_evidence_assertions r where r.subject_type='recording' and r.subject_id=e.subject_id
     and r.claim_key='registry.recording.evidence_legitimacy' and r.trust_class='TRUSTED_CONTROL'
     and r.claim_payload->>'evidence_id'=e.id::text and r.claim_payload->>'evidence_fingerprint'=e.assertion_fingerprint
    order by r.claim_payload->>'field',r.created_at desc,r.id desc) z),
   'standing',e.claim_payload->>'standing',
   'observedAt',e.observed_at,'current',d.state='confirmed' and e.claim_payload->>'determination_event_id'=d.id::text,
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

create or replace function mizizi_private.review_recording_evidence_v1(
 p_case uuid,p_evidence uuid,p_field text,p_decision text,p_reason text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid; c mizizi_private.cases%rowtype; e platform_private.registry_evidence_assertions%rowtype;
 d platform_private.charts2_recording_determination_events_v1%rowtype; claim jsonb; fp text; rid uuid;
begin
 actor:=mizizi_private.assert_headquarters_operator_v1('reviewer');
 if p_field is null or p_field not in ('isrc','releaseTitle','releaseDate','releaseType','durationMs',
  'label','credit','distributor','context') or p_decision is null or p_decision not in ('approve_evidence','reject_evidence')
  or p_reason is null or length(btrim(p_reason)) not between 12 and 1000
 then raise exception 'Invalid evidence review' using errcode='22023'; end if;
 select c0.* into strict c from mizizi_private.cases c0 join mizizi_private.workspaces w on w.id=c0.workspace_id
 where c0.id=p_case and c0.subject_type='recording' and w.workspace_key='wakilisha-internal' and w.status='active'
 for update of c0;
 select e0.* into strict e from platform_private.registry_evidence_assertions e0
 join mizizi_private.case_receipt_links l on l.authority_id=e0.id and l.authority_fingerprint=e0.assertion_fingerprint
 where e0.id=p_evidence and l.case_id=c.id and l.workspace_id=c.workspace_id and l.relation_type='evidence'
  and e0.subject_type='recording' and e0.subject_id=c.subject_id
  and e0.claim_key='registry.recording.research'
  and e0.claim_payload->>'contract'='mizizi.recording_research_observation.v1';
 if not (e.assertion_fingerprint ~ '^[a-f0-9]{64}$') or not (e.claim_payload->'observation' ? p_field)
 then raise exception 'Evidence changed or field missing' using errcode='55000'; end if;
 select * into strict d from platform_private.charts2_recording_determination_events_v1
 where recording_id=c.subject_id order by revision desc limit 1;
 if p_decision='approve_evidence' and (d.state<>'confirmed'
  or e.claim_payload->>'determination_event_id' is distinct from d.id::text
  or e.claim_payload->>'case_revision' is distinct from c.revision::text
  or e.claim_payload->>'standing'<>'candidate'
  or exists(select 1 from platform_private.registry_evidence_assertions rev
   where rev.subject_type='recording' and rev.subject_id=c.subject_id
    and rev.claim_key='registry.recording.research_review' and rev.claim_payload->>'evidence_id'=e.id::text
    and rev.claim_payload->>'decision'='revoke_source'))
 then raise exception 'Evidence is stale or withdrawn' using errcode='55000'; end if;
 claim:=jsonb_build_object('contract','mizizi.recording_evidence_legitimacy.v1','case_id',c.id,
  'case_revision',c.revision,'evidence_id',e.id,'evidence_fingerprint',e.assertion_fingerprint,
  'field',p_field,'value',e.claim_payload->'observation'->p_field,'decision',p_decision,
  'reviewer',actor,'reason',btrim(p_reason),'determination_event_id',e.claim_payload->'determination_event_id',
  'event_id',gen_random_uuid());
 fp:=encode(extensions.digest(claim::text,'sha256'),'hex');
 insert into platform_private.registry_evidence_assertions(subject_type,subject_id,claim_key,claim_payload,
  trust_class,source_kind,source_ref,source_payload_fingerprint,observed_at,recorded_by_principal_key,
  assertion_fingerprint,originator_ref,upstream_source_ref,lineage_key,verification_method,source_use_basis,source_use_detail)
 values('recording',c.subject_id,'registry.recording.evidence_legitimacy',claim,'TRUSTED_CONTROL','headquarters_review',
  'mizizi:review:'||actor,fp,clock_timestamp(),'system:mizizi',fp,'user:'||actor,e.source_ref,e.lineage_key,
  'human_evidence_review','first_party',btrim(p_reason)) returning id into rid;
 insert into mizizi_private.case_receipt_links(workspace_id,case_id,relation_type,authority_schema,authority_object_type,
  authority_id,authority_fingerprint,linked_by_actor_key,link_reason)
 values(c.workspace_id,c.id,'evidence','platform_private','registry_evidence_assertions',rid,fp,'user:'||actor,
  'Recorded evidence legitimacy decision; no display or Registry write authority.');
 return rid;
end $$;

create or replace function public.admin_mizizi_review_recording_field_v1(p_case uuid,p_evidence uuid,p_field text,
 p_decision text,p_reason text,p_valid_until timestamptz)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare actor uuid; c mizizi_private.cases%rowtype; e platform_private.registry_evidence_assertions%rowtype;
 d platform_private.charts2_recording_determination_events_v1%rowtype; claim jsonb; fp text; review_id uuid;
begin
 if p_decision in ('approve_evidence','reject_evidence') then
  return mizizi_private.review_recording_evidence_v1(p_case,p_evidence,p_field,p_decision,p_reason);
 end if;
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

create or replace function platform_private.charts2_recording_research_enrichment_v1(p_recording uuid)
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

create or replace function mizizi_private.recording_isrc_assessment_v1(p_job uuid,p_worker text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb; a jsonb; d platform_private.charts2_recording_determination_events_v1%rowtype;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 s:=mizizi_private.recording_research_job_subject_v1(p_job,p_worker);
 select * into strict d from platform_private.charts2_recording_determination_events_v1
  where id=(s->>'determinationEventId')::uuid;
 -- Existing knowledge and any same-identity conflicting observation veto admission.
 if exists (select 1 from mizizi_private.recording_research_receipts_v1(s) e
   where e.claim_payload->>'standing'='conflict'
    and lower(btrim(e.claim_payload#>>'{observation,title}'))=lower(btrim(s->>'title'))
    and lower(btrim(e.claim_payload#>>'{observation,artist}'))=lower(btrim(s->>'artist')))
 then return null; end if;
 with eligible as (
  select e.id,e.assertion_fingerprint,e.claim_payload,e.source_ref,
   e.claim_payload->>'provider' provider,
   upper(btrim(e.claim_payload#>>'{observation,isrc}')) isrc,
   e.claim_payload->>'provider_object_id' object_id
  from mizizi_private.recording_research_receipts_v1(s) e
  where e.claim_key='registry.recording.research'
   and e.recorded_by_principal_key='system:mizizi'
   and e.source_kind='provider_api'
   and e.claim_payload->>'standing'='candidate'
   and e.claim_payload->>'case_revision'=s->>'caseRevision'
   and lower(regexp_replace(btrim(e.claim_payload#>>'{observation,title}'),'[[:space:]]+',' ','g'))
       =lower(regexp_replace(btrim(s->>'title'),'[[:space:]]+',' ','g'))
   and lower(regexp_replace(btrim(e.claim_payload#>>'{observation,artist}'),'[[:space:]]+',' ','g'))
       =lower(regexp_replace(btrim(s->>'artist'),'[[:space:]]+',' ','g'))
   and ((e.claim_payload->>'provider'='apple_music'
     and e.claim_payload->>'provider_object_id' ~ '^[0-9]{4,24}$'
     and e.source_ref ~ '^https://music[.]apple[.]com/[^[:space:]#]+'
     and (split_part(e.source_ref,'?',1) like '%/'||(e.claim_payload->>'provider_object_id')
       or substring(e.source_ref from '[?&]i=([0-9]+)')=e.claim_payload->>'provider_object_id'))
    or (e.claim_payload->>'provider'='spotify'
     and e.claim_payload->>'provider_object_id' ~ '^[A-Za-z0-9]{22}$'
     and e.source_ref='https://open.spotify.com/track/'||(e.claim_payload->>'provider_object_id')))
 ), facts as (
  select * from eligible where isrc ~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$'
 )
 select jsonb_build_object('contract','mizizi.recording_isrc_assessment.v1',
  'recording_id',s->>'recordingId','determination_id',s->>'determinationEventId',
  'determination_revision',s->'determinationRevision','case_id',s->>'caseId',
  'workspace_id',s->>'workspaceId','case_revision',s->'caseRevision',
  'research_policy_sha',s->>'policySha','ruleset','recording-isrc-corroboration-v1',
  'isrc',min(isrc),
  'evidence',jsonb_agg(jsonb_build_object('id',id,'fingerprint',assertion_fingerprint) order by id))
 into a from facts
 having count(distinct isrc)=1 and count(distinct provider)=2
  and count(*)<=20
  and not exists (select 1 from jsonb_array_elements(s->'assertions') x
   where x->>'field'='isrc' and upper(btrim(x->>'value'))<>(select min(isrc) from facts))
  and (s#>>'{registry,isrc}' is null or upper(btrim(s#>>'{registry,isrc}'))=(select min(isrc) from facts))
  and bool_or(provider='apple_music' and exists (
   select 1 from jsonb_array_elements(d.appearances) x
   where x->>'provider_key'='apple_music' and x->>'provider_track_id'=facts.object_id));
 return a;
end $$;

create or replace function mizizi_private.issue_recording_isrc_grant_v1(p_job uuid,p_worker text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare a jsonb; g platform_private.system_actor_capability_grants%rowtype;
 n integer; plan jsonb; targets jsonb; fp text; tfp text; sfp text; key text; gid uuid; t timestamptz;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 a:=mizizi_private.recording_isrc_assessment_v1(p_job,p_worker);
 if a is null then return null; end if;
 perform mizizi_private.assert_registry_admission_not_held_v1('registry.recording.isrc.admit',1);
 select count(*) into n from platform_private.system_actor_capability_grants
  where actor_key='mizizi' and capability_key='admit_recording_isrc_knowledge'
   and status='active' and valid_from<=clock_timestamp() and expires_at>clock_timestamp();
 if n=0 then return null; end if;
 if n<>1 then raise exception 'Ambiguous standing authority' using errcode='42501'; end if;
 select * into strict g from platform_private.system_actor_capability_grants
  where actor_key='mizizi' and capability_key='admit_recording_isrc_knowledge'
   and status='active' and valid_from<=clock_timestamp() and expires_at>clock_timestamp();
 if not (g.scope @> '{"operation_key":"registry.recording.isrc.admit","operation_version":1,"subject_type":"recording","max_rows":1}'::jsonb)
  or not exists (select 1 from platform_private.registry_operation_types o
   where o.operation_key='registry.recording.isrc.admit' and o.operation_version=1
    and o.capability_key='admit_recording_isrc_knowledge' and o.enabled
    and o.allowed_subject_types=array['recording'] and o.requires_existing_target
    and o.max_targets=1 and o.max_rows_ceiling=1 and o.max_grant_ttl_seconds=300
    and not o.requires_human_approval and o.requires_verifier)
 then raise exception 'Invalid recording ISRC authority' using errcode='42501'; end if;
 sfp:=platform_private.registry_subject_state_fingerprint('recording',(a->>'recording_id')::uuid);
 if sfp is null then raise exception 'Missing Recording state' using errcode='55000'; end if;
 plan:=jsonb_build_object('operation_key','registry.recording.isrc.admit','operation_version',1,
  'assessment',a,'standing_grant_id',g.id,'expected_state_fingerprint',sfp,'policy_ruleset_version','recording-isrc-corroboration-v1');
 fp:=platform_private.registry_plan_fingerprint(plan);
 targets:=jsonb_build_array(jsonb_build_object('subject_type','recording','subject_id',a->>'recording_id',
  'expected_state_fingerprint',sfp));
 tfp:=encode(extensions.digest(targets::text,'sha256'),'hex');
 key:='recording-isrc:'||encode(extensions.digest(plan::text,'sha256'),'hex');
 perform pg_advisory_xact_lock(hashtextextended(key,0));
 select id into gid from platform_private.registry_execution_grants where actor_key='mizizi'
  and operation_key='registry.recording.isrc.admit' and operation_version=1 and idempotency_key=key;
 if found then return gid; end if;
 t:=clock_timestamp();
 insert into platform_private.registry_execution_grants(actor_key,capability_key,system_actor_capability_grant_id,
  operation_key,operation_version,plan_payload,plan_fingerprint,target_set_fingerprint,max_rows,idempotency_key,
  status,issued_by_principal_key,policy_ruleset_version,issued_at,expires_at)
 values('mizizi','admit_recording_isrc_knowledge',g.id,'registry.recording.isrc.admit',1,plan,fp,tfp,1,key,
  'active','policy:recording-isrc-corroboration-v1','recording-isrc-corroboration-v1',t,
  least(t+interval '300 seconds',g.expires_at))
 returning id into gid;
 insert into platform_private.registry_execution_grant_targets(execution_grant_id,subject_type,subject_id,expected_state_fingerprint)
 values(gid,'recording',(a->>'recording_id')::uuid,sfp);
 if platform_private.registry_execution_target_set_fingerprint(gid) is distinct from tfp then
  raise exception 'Target fingerprint mismatch' using errcode='23514'; end if;
 return gid;
end $$;

create or replace function mizizi_private.recording_isrc_assessment_v2(p_job uuid,p_worker text,p_policy text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb; policy jsonb; a jsonb; d platform_private.charts2_recording_determination_events_v1%rowtype;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 s:=mizizi_private.recording_research_job_subject_v1(p_job,p_worker);
 if p_policy is null or octet_length(p_policy)>1048576 or
   encode(extensions.digest(p_policy,'sha256'),'hex') is distinct from s->>'policySha'
 then raise exception 'Recording source policy binding failed' using errcode='42501'; end if;
 policy:=p_policy::jsonb;
 if jsonb_typeof(policy->'isrcEvidenceRules') is distinct from 'array'
  or jsonb_array_length(policy->'isrcEvidenceRules') not between 1 and 1000
 then raise exception 'Invalid ISRC source policy' using errcode='22023'; end if;
 if exists(select 1 from jsonb_array_elements(policy->'isrcEvidenceRules') r
  where jsonb_typeof(r) is distinct from 'object'
   or coalesce(r->>'sourceClass','') not in ('primary_authority','independent_reporting','lead')
   or ((r ? 'sourceRef') = (r ? 'provider'))
   or (r ? 'sourceRef' and coalesce(r->>'sourceRef','') !~ '^https://[A-Za-z0-9][A-Za-z0-9.-]+/')
   or (r ? 'provider' and coalesce(r->>'provider','') not in ('apple_music','spotify','musicbrainz'))
   or coalesce(r->>'originGroup','') !~ '^[A-Za-z0-9:_-]{4,128}$')
 or exists(select 1 from jsonb_array_elements(policy->'isrcEvidenceRules') r
  group by coalesce('url:'||(r->>'sourceRef'),'provider:'||(r->>'provider')) having count(*)<>1)
 then raise exception 'Invalid ISRC source rules' using errcode='22023'; end if;
 select * into strict d from platform_private.charts2_recording_determination_events_v1
  where id=(s->>'determinationEventId')::uuid;
 if exists(select 1 from mizizi_private.recording_research_receipts_v1(s) e
   where e.claim_payload->>'standing'='conflict'
    and lower(btrim(e.claim_payload#>>'{observation,title}'))=lower(btrim(s->>'title'))
    and lower(btrim(e.claim_payload#>>'{observation,artist}'))=lower(btrim(s->>'artist')))
 then return null; end if;
 -- Unclassified current evidence may still contradict the proposed value.
 -- It cannot be silently discarded by omitting its URL from the policy.
 if (select count(distinct upper(btrim(e.claim_payload#>>'{observation,isrc}')))
     from mizizi_private.recording_research_receipts_v1(s) e
     where e.claim_key='registry.recording.research' and e.recorded_by_principal_key='system:mizizi'
      and e.claim_payload->>'standing'='candidate'
      and e.claim_payload->>'case_revision'=s->>'caseRevision'
      and lower(regexp_replace(btrim(e.claim_payload#>>'{observation,title}'),'[[:space:]]+',' ','g'))
          =lower(regexp_replace(btrim(s->>'title'),'[[:space:]]+',' ','g'))
      and lower(regexp_replace(btrim(e.claim_payload#>>'{observation,artist}'),'[[:space:]]+',' ','g'))
          =lower(regexp_replace(btrim(s->>'artist'),'[[:space:]]+',' ','g'))
      and upper(btrim(e.claim_payload#>>'{observation,isrc}')) ~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$')>1
 then return null; end if;
 with rules as (
  select r->>'sourceRef' ref,r->>'provider' provider,r->>'originGroup' origin,r->>'sourceClass' class
  from jsonb_array_elements(policy->'isrcEvidenceRules') r
 ), facts as (
  select e.id,e.assertion_fingerprint,e.claim_payload,r.origin,
   case when r.class='lead' and rev.decision='approve_evidence' then 'reviewed' else r.class end class,
   rev.id review_id,rev.fingerprint review_fingerprint,
   upper(btrim(e.claim_payload#>>'{observation,isrc}')) isrc
  from mizizi_private.recording_research_receipts_v1(s) e join rules r on
   (r.ref=e.source_ref and r.provider is null and e.source_kind='web_research') or
   (r.provider=e.claim_payload->>'provider' and r.ref is null and e.source_kind='provider_api'
    and ((r.provider='apple_music' and e.claim_payload->>'provider_object_id' ~ '^[0-9]{4,24}$'
      and e.source_ref ~ '^https://music[.]apple[.]com/[^[:space:]#]+'
      and (split_part(e.source_ref,'?',1) like '%/'||(e.claim_payload->>'provider_object_id')
       or substring(e.source_ref from '[?&]i=([0-9]+)')=e.claim_payload->>'provider_object_id'))
     or (r.provider='spotify' and e.claim_payload->>'provider_object_id' ~ '^[A-Za-z0-9]{22}$'
       and e.source_ref='https://open.spotify.com/track/'||(e.claim_payload->>'provider_object_id'))
     or (r.provider='musicbrainz' and e.claim_payload->>'provider_object_id' ~ '^[a-f0-9-]{36}$'
       and e.source_ref='https://musicbrainz.org/recording/'||(e.claim_payload->>'provider_object_id'))))
  left join lateral (
   select v.id,v.assertion_fingerprint fingerprint,v.claim_payload->>'decision' decision
   from platform_private.registry_evidence_assertions v
   where v.subject_type='recording' and v.subject_id=(s->>'recordingId')::uuid
    and v.claim_key='registry.recording.evidence_legitimacy' and v.trust_class='TRUSTED_CONTROL'
    and v.claim_payload->>'evidence_id'=e.id::text
    and v.claim_payload->>'evidence_fingerprint'=e.assertion_fingerprint
    and v.claim_payload->>'field'='isrc'
    and v.claim_payload->>'case_revision'=s->>'caseRevision'
    and v.claim_payload->>'determination_event_id'=s->>'determinationEventId'
   order by v.created_at desc,v.id desc limit 1
  ) rev on true
  where e.claim_key='registry.recording.research' and e.recorded_by_principal_key='system:mizizi'
   and e.source_kind in ('provider_api','web_research')
   and e.claim_payload->>'standing'='candidate'
   and e.claim_payload->>'case_revision'=s->>'caseRevision'
   and lower(regexp_replace(btrim(e.claim_payload#>>'{observation,title}'),'[[:space:]]+',' ','g'))
       =lower(regexp_replace(btrim(s->>'title'),'[[:space:]]+',' ','g'))
   and lower(regexp_replace(btrim(e.claim_payload#>>'{observation,artist}'),'[[:space:]]+',' ','g'))
       =lower(regexp_replace(btrim(s->>'artist'),'[[:space:]]+',' ','g'))
   and upper(btrim(e.claim_payload#>>'{observation,isrc}')) ~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$'
   and coalesce(rev.decision,'')<>'reject_evidence'
   and (r.class<>'lead' or rev.decision='approve_evidence')
 ), origins as (
  select origin,max(case class when 'primary_authority' then 4 when 'reviewed' then 4 else 2 end) points
  from facts group by origin
 )
 select jsonb_build_object('contract','mizizi.recording_isrc_assessment.v1',
  'recording_id',s->>'recordingId','determination_id',s->>'determinationEventId',
  'determination_revision',s->'determinationRevision','case_id',s->>'caseId',
  'workspace_id',s->>'workspaceId','case_revision',s->'caseRevision',
  'research_policy_sha',s->>'policySha','ruleset','recording-isrc-classes-v2',
  'isrc',min(isrc),
  'disposition',case when bool_or(class='primary_authority') then 'direct'
    when bool_or(class='reviewed') then 'reviewed' else 'corroborated' end,
  'evidence',jsonb_agg(jsonb_build_object('id',id,'fingerprint',assertion_fingerprint,
   'origin',origin,'class',class,
   'review_id',case when class='reviewed' then review_id else null end,
   'review_fingerprint',case when class='reviewed' then review_fingerprint else null end) order by id))
 into a from facts
 having count(distinct isrc)=1 and count(*) between 1 and 20
  and (bool_or(class in ('primary_authority','reviewed')) or
    ((select count(*) from origins)>=2 and (select sum(points) from origins)>=4))
  and not exists(select 1 from jsonb_array_elements(s->'assertions') x
   where x->>'field'='isrc' and upper(btrim(x->>'value'))<>(select min(isrc) from facts))
  and (s#>>'{registry,isrc}' is null or upper(btrim(s#>>'{registry,isrc}'))=(select min(isrc) from facts))
  and exists(select 1 from mizizi_private.recording_research_receipts_v1(s) e
   where e.claim_key='registry.recording.research' and e.recorded_by_principal_key='system:mizizi'
    and e.source_kind='provider_api' and e.claim_payload->>'standing'='candidate'
    and e.claim_payload->>'provider'='apple_music'
    and e.source_ref ~ '^https://music[.]apple[.]com/'
    and exists(select 1 from jsonb_array_elements(d.appearances) x
      where x->>'provider_key'='apple_music' and x->>'provider_track_id'=e.claim_payload->>'provider_object_id'));
 return a;
end $$;

create or replace function mizizi_private.issue_recording_isrc_grant_v2(p_job uuid,p_worker text,p_policy text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare a jsonb; g platform_private.system_actor_capability_grants%rowtype;
 n integer; plan jsonb; targets jsonb; fp text; tfp text; sfp text; key text; gid uuid; t timestamptz;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 a:=mizizi_private.recording_isrc_assessment_v2(p_job,p_worker,p_policy);
 if a is null then return null; end if;
 perform mizizi_private.assert_registry_admission_not_held_v1('registry.recording.isrc.admit',1);
 select count(*) into n from platform_private.system_actor_capability_grants
  where actor_key='mizizi' and capability_key='admit_recording_isrc_knowledge'
   and status='active' and valid_from<=clock_timestamp() and expires_at>clock_timestamp();
 if n=0 then return null; end if;
 if n<>1 then raise exception 'Ambiguous standing authority' using errcode='42501'; end if;
 select * into strict g from platform_private.system_actor_capability_grants
  where actor_key='mizizi' and capability_key='admit_recording_isrc_knowledge'
   and status='active' and valid_from<=clock_timestamp() and expires_at>clock_timestamp();
 if not (g.scope @> '{"operation_key":"registry.recording.isrc.admit","operation_version":1,"subject_type":"recording","max_rows":1}'::jsonb)
  or not exists (select 1 from platform_private.registry_operation_types o
   where o.operation_key='registry.recording.isrc.admit' and o.operation_version=1
    and o.capability_key='admit_recording_isrc_knowledge' and o.enabled
    and o.allowed_subject_types=array['recording'] and o.requires_existing_target
    and o.max_targets=1 and o.max_rows_ceiling=1 and o.max_grant_ttl_seconds=300
    and not o.requires_human_approval and o.requires_verifier)
 then raise exception 'Invalid recording ISRC authority' using errcode='42501'; end if;
 sfp:=platform_private.registry_subject_state_fingerprint('recording',(a->>'recording_id')::uuid);
 if sfp is null then raise exception 'Missing Recording state' using errcode='55000'; end if;
 plan:=jsonb_build_object('operation_key','registry.recording.isrc.admit','operation_version',1,
  'assessment',a,'standing_grant_id',g.id,'expected_state_fingerprint',sfp,'policy_ruleset_version','recording-isrc-classes-v2');
 fp:=platform_private.registry_plan_fingerprint(plan);
 targets:=jsonb_build_array(jsonb_build_object('subject_type','recording','subject_id',a->>'recording_id',
  'expected_state_fingerprint',sfp));
 tfp:=encode(extensions.digest(targets::text,'sha256'),'hex');
 key:='recording-isrc:'||encode(extensions.digest(plan::text,'sha256'),'hex');
 perform pg_advisory_xact_lock(hashtextextended(key,0));
 select id into gid from platform_private.registry_execution_grants where actor_key='mizizi'
  and operation_key='registry.recording.isrc.admit' and operation_version=1 and idempotency_key=key;
 if found then return gid; end if;
 t:=clock_timestamp();
 insert into platform_private.registry_execution_grants(actor_key,capability_key,system_actor_capability_grant_id,
  operation_key,operation_version,plan_payload,plan_fingerprint,target_set_fingerprint,max_rows,idempotency_key,
  status,issued_by_principal_key,policy_ruleset_version,issued_at,expires_at)
 values('mizizi','admit_recording_isrc_knowledge',g.id,'registry.recording.isrc.admit',1,plan,fp,tfp,1,key,
  'active','policy:recording-isrc-classes-v2','recording-isrc-classes-v2',t,
  least(t+interval '300 seconds',g.expires_at))
 returning id into gid;
 insert into platform_private.registry_execution_grant_targets(execution_grant_id,subject_type,subject_id,expected_state_fingerprint)
 values(gid,'recording',(a->>'recording_id')::uuid,sfp);
 if platform_private.registry_execution_target_set_fingerprint(gid) is distinct from tfp then
  raise exception 'Target fingerprint mismatch' using errcode='23514'; end if;
 return gid;
end $$;

create or replace function mizizi_private.recording_isrc_decision_current_v1(s jsonb, p_decision uuid)
returns boolean language sql stable security definer set search_path=pg_catalog as $$
 with decision as (
   select e.claim_payload->'assessment' a
   from platform_private.registry_evidence_assertions e
   join platform_private.registry_mutation_operations o
     on o.id::text=e.claim_payload->>'operation_id'
    and o.status='succeeded' and o.verifier_status='passed'
    and o.result_payload->>'decision_id'=e.id::text
   where e.id=p_decision and e.subject_type='recording'
     and e.subject_id::text=s->>'recordingId'
     and e.claim_key='registry.recording.isrc.admission'
     and e.trust_class='INTERNAL_FACT' and e.recorded_by_principal_key='system:mizizi'
 ), current_receipts as (
   select * from mizizi_private.recording_research_receipts_v1(s)
 )
 select exists (
   select 1 from decision d
   where d.a->>'contract'='mizizi.recording_isrc_assessment.v1'
     and d.a->>'recording_id'=s->>'recordingId'
     and d.a->>'determination_id'=s->>'determinationEventId'
     and d.a->>'determination_revision'=s->>'determinationRevision'
     and d.a->>'case_id'=s->>'caseId'
     and d.a->>'workspace_id'=s->>'workspaceId'
     and d.a->>'case_revision'=s->>'caseRevision'
     and d.a->>'research_policy_sha'=s->>'policySha'
     and d.a->>'ruleset' in ('recording-isrc-corroboration-v1','recording-isrc-classes-v2')
     and jsonb_array_length(d.a->'evidence') between (case when d.a->>'ruleset'='recording-isrc-classes-v2' and d.a->>'disposition' in ('direct','reviewed') then 1 else 2 end) and 20
     and not exists (
       select 1 from jsonb_array_elements(d.a->'evidence') x
       where not exists (select 1 from current_receipts e
         where e.id::text=x->>'id' and e.assertion_fingerprint=x->>'fingerprint')
     )
     and (d.a->>'ruleset'<>'recording-isrc-classes-v2' or not exists (
       select 1 from jsonb_array_elements(d.a->'evidence') x
       where exists (
        select 1 from platform_private.registry_evidence_assertions v
        where v.subject_type='recording' and v.subject_id=(s->>'recordingId')::uuid
         and v.claim_key='registry.recording.evidence_legitimacy' and v.trust_class='TRUSTED_CONTROL'
         and v.claim_payload->>'evidence_id'=x->>'id' and v.claim_payload->>'field'='isrc'
         and v.claim_payload->>'evidence_fingerprint'=x->>'fingerprint'
         and v.claim_payload->>'case_revision'=s->>'caseRevision'
         and v.claim_payload->>'determination_event_id'=s->>'determinationEventId'
         and v.id=(select v2.id from platform_private.registry_evidence_assertions v2
           where v2.subject_type='recording' and v2.subject_id=v.subject_id
            and v2.claim_key=v.claim_key and v2.trust_class='TRUSTED_CONTROL'
            and v2.claim_payload->>'evidence_id'=x->>'id' and v2.claim_payload->>'field'='isrc'
            and v2.claim_payload->>'evidence_fingerprint'=x->>'fingerprint'
            and v2.claim_payload->>'case_revision'=s->>'caseRevision'
            and v2.claim_payload->>'determination_event_id'=s->>'determinationEventId'
           order by v2.created_at desc,v2.id desc limit 1)
         and (v.claim_payload->>'decision'='reject_evidence'
          or (x->>'class'='reviewed' and (v.id::text is distinct from x->>'review_id'
            or v.assertion_fingerprint is distinct from x->>'review_fingerprint')))
       ) or (x->>'class'='reviewed' and not exists (
        select 1 from platform_private.registry_evidence_assertions v where v.id::text=x->>'review_id'
         and v.assertion_fingerprint=x->>'review_fingerprint' and v.claim_payload->>'decision'='approve_evidence'
       ))
     ))
     and not exists (
       select 1 from current_receipts e
       where e.claim_payload->>'standing'='conflict'
         and lower(btrim(e.claim_payload#>>'{observation,title}'))=lower(btrim(s->>'title'))
         and lower(btrim(e.claim_payload#>>'{observation,artist}'))=lower(btrim(s->>'artist'))
     )
     and (s#>>'{registry,isrc}' is null or upper(btrim(s#>>'{registry,isrc}'))=d.a->>'isrc')
     and not exists (select 1 from jsonb_array_elements(s->'assertions') x
       where x->>'field'='isrc' and upper(btrim(x->>'value'))<>d.a->>'isrc')
 );
$$;

revoke all on function mizizi_private.record_recording_research_observation_v1(uuid,text,text,text,text,text,jsonb,text)
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.record_recording_research_observation_v1(uuid,text,text,text,text,text,jsonb,text)
 to mizizi_executor,mizizi_worker_a,mizizi_worker_b;
commit;
