-- Approved chart-anchored private ISRC corroboration for the retained 14 Dec cohort.
-- No provider calls, new research jobs, display approvals or Track creation.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';


create function mizizi_private.recording_isrc_chart_anchored_assessment_v1(p_job uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare j platform_private.jobs%rowtype; c mizizi_private.cases%rowtype;
 d platform_private.charts2_recording_determination_events_v1%rowtype;
 s jsonb; reg_isrc text; a jsonb; apple uuid; spotify uuid; isrc text;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then raise exception 'Restricted worker session required' using errcode='42501'; end if;
 -- The approved backfill is limited to the immutable, completed dispatch.
 select j0.* into j from platform_private.jobs j0
 join mizizi_private.recording_admin_dispatches_v1 b
  on b.id='4df6e46e-a513-4df7-814d-f7fae4e4ef23'::uuid
  and b.policy_sha='9ca4015af2d5b5e5e9031ede676cd21262f0733ec258d082898c49889f4a3011'
  and b.admitted_at is not null
  and b.cohort @> jsonb_build_array(jsonb_build_object('jobId',j0.id::text))
 where j0.id=p_job for update of j0;
 if not found or j.status<>'succeeded' or j.locked_by is not null
  or j.command_type<>'mizizi.case_research_v1' or j.job_type<>'mizizi.case_research_v1'
 then return null; end if;
 select * into c from mizizi_private.cases where id=j.resource_id for share;
 if not found or c.subject_type<>'recording' or c.claim_family_key<>'recording_research'
  or c.case_state not in ('open','in_progress') or c.current_stage<>'research'
  or c.revision::text is distinct from j.input_payload->>'expected_case_revision'
  or j.input_payload->>'case_id' is distinct from c.id::text
  or j.input_payload->>'workspace_id' is distinct from c.workspace_id::text
  or j.input_payload->>'operation' is distinct from 'read_only_research'
  or not exists(select 1 from mizizi_private.workspaces w where w.id=c.workspace_id
     and w.workspace_key='wakilisha-internal' and w.status='active')
  or not exists(select 1 from platform_private.command_receipts r where r.id=j.command_receipt_id
     and r.resource_id=c.id and r.status='succeeded' and r.command_type=j.command_type)
 then return null; end if;
 select * into d from platform_private.charts2_recording_determination_events_v1
  where recording_id=c.subject_id order by revision desc limit 1;
 if not found or d.state<>'confirmed' or j.input_payload->>'reason' is distinct from
    ('charts.recording.research:'||d.id||':'||d.revision||':9ca4015af2d5b5e5e9031ede676cd21262f0733ec258d082898c49889f4a3011')
 then return null; end if;
 select t.isrc into reg_isrc from public.registry_tracks t where t.id=d.canonical_track_id and t.status='active';
 s:=jsonb_build_object('recordingId',d.recording_id,'caseId',c.id,'workspaceId',c.workspace_id,
  'caseRevision',c.revision,'determinationEventId',d.id,'determinationRevision',d.revision,
  'policySha','9ca4015af2d5b5e5e9031ede676cd21262f0733ec258d082898c49889f4a3011',
  'title',(select x->>'value' from jsonb_array_elements(d.assertions) x where x->>'field'='title' limit 1),
  'artist',(select x->>'value' from jsonb_array_elements(d.assertions) x where x->>'field'='artist_display' limit 1),
  'assertions',d.assertions,'registry',jsonb_strip_nulls(jsonb_build_object('isrc',reg_isrc)));
 if not exists(select 1 from mizizi_private.recording_admin_dispatches_v1 b where b.id='4df6e46e-a513-4df7-814d-f7fae4e4ef23' and b.cohort @> jsonb_build_array(jsonb_build_object('jobId',j.id::text,'recordingId',d.recording_id::text))) then return null; end if;
 if s->>'title' is null or s->>'artist' is null then return null; end if;
 -- Any retained conflict or contradictory ISRC vetoes the rule, including unclassified sources.
 if exists(select 1 from mizizi_private.recording_research_receipts_v1(s) e
    where e.claim_key='registry.recording.research' and e.recorded_by_principal_key='system:mizizi'
     and e.claim_payload->>'standing'='conflict'
     and lower(btrim(e.claim_payload#>>'{observation,title}'))=lower(btrim(s->>'title'))
     and lower(btrim(e.claim_payload#>>'{observation,artist}'))=lower(btrim(s->>'artist')))
 then return null; end if;
 if (select count(distinct upper(btrim(e.claim_payload#>>'{observation,isrc}')))
    from mizizi_private.recording_research_receipts_v1(s) e
    where e.claim_key='registry.recording.research' and e.recorded_by_principal_key='system:mizizi'
     and e.claim_payload->>'standing'='candidate' and e.claim_payload->>'case_revision'=s->>'caseRevision'
     and lower(regexp_replace(btrim(e.claim_payload#>>'{observation,title}'),'[[:space:]]+',' ','g'))
       =lower(regexp_replace(btrim(s->>'title'),'[[:space:]]+',' ','g'))
     and lower(regexp_replace(btrim(e.claim_payload#>>'{observation,artist}'),'[[:space:]]+',' ','g'))
       =lower(regexp_replace(btrim(s->>'artist'),'[[:space:]]+',' ','g'))
     and upper(btrim(e.claim_payload#>>'{observation,isrc}')) ~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$')<>1
 then return null; end if;
 with eligible as (
  select e.id,e.assertion_fingerprint,e.claim_payload->>'provider' provider,
   upper(btrim(e.claim_payload#>>'{observation,isrc}')) code
  from mizizi_private.recording_research_receipts_v1(s) e
  where e.claim_key='registry.recording.research' and e.recorded_by_principal_key='system:mizizi'
   and e.source_kind='provider_api' and e.claim_payload->>'standing'='candidate'
   and e.claim_payload->>'case_revision'=s->>'caseRevision'
   and lower(regexp_replace(btrim(e.claim_payload#>>'{observation,title}'),'[[:space:]]+',' ','g'))
      =lower(regexp_replace(btrim(s->>'title'),'[[:space:]]+',' ','g'))
   and lower(regexp_replace(btrim(e.claim_payload#>>'{observation,artist}'),'[[:space:]]+',' ','g'))
      =lower(regexp_replace(btrim(s->>'artist'),'[[:space:]]+',' ','g'))
   and upper(btrim(e.claim_payload#>>'{observation,isrc}')) ~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$'
   and not exists(select 1 from platform_private.registry_evidence_assertions rev
    where rev.subject_type='recording' and rev.subject_id=d.recording_id
     and rev.claim_key='registry.recording.evidence_legitimacy' and rev.trust_class='TRUSTED_CONTROL'
     and rev.claim_payload->>'evidence_id'=e.id::text and rev.claim_payload->>'field'='isrc'
     and rev.claim_payload->>'decision'='reject_evidence')
   and ((e.claim_payload->>'provider'='apple_music'
     and e.claim_payload->>'provider_object_id' ~ '^[0-9]{4,24}$'
     and e.source_ref ~ '^https://music[.]apple[.]com/[^[:space:]#]+'
     and (split_part(e.source_ref,'?',1) like '%/'||(e.claim_payload->>'provider_object_id')
       or substring(e.source_ref from '[?&]i=([0-9]+)')=e.claim_payload->>'provider_object_id')
     and exists(select 1 from jsonb_array_elements(d.appearances) x
       where x->>'provider_key'='apple_music' and x->>'provider_track_id'=e.claim_payload->>'provider_object_id'))
    or (e.claim_payload->>'provider'='spotify' and e.claim_payload->>'provider_object_id' ~ '^[A-Za-z0-9]{22}$'
     and e.source_ref='https://open.spotify.com/track/'||(e.claim_payload->>'provider_object_id')))
 ), one_each as (
  select distinct on(provider) * from eligible order by provider,id
 )
 select min(code),jsonb_agg(jsonb_build_object('id',id,'fingerprint',assertion_fingerprint,
   'origin',provider,'class','catalogue_corroboration','review_id',null,'review_fingerprint',null) order by id)
 into isrc,a from one_each having count(*)=2 and count(distinct code)=1;
 if a is null or exists(select 1 from jsonb_array_elements(d.assertions) x
   where x->>'field'='isrc' and upper(btrim(x->>'value')) is distinct from isrc)
  or (reg_isrc is not null and upper(btrim(reg_isrc))<>isrc)
 then return null; end if;
 return jsonb_build_object('contract','mizizi.recording_isrc_assessment.v1',
  'recording_id',d.recording_id,'determination_id',d.id,'determination_revision',d.revision,
  'case_id',c.id,'workspace_id',c.workspace_id,'case_revision',c.revision,
  'research_policy_sha',s->>'policySha','ruleset','recording-isrc-chart-anchored-v1',
  'isrc',isrc,'disposition','corroborated','evidence',a);
end $$;

create or replace function mizizi_private.issue_recording_chart_anchored_grant_v1(p_job uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare a jsonb; g platform_private.system_actor_capability_grants%rowtype;
 n integer; plan jsonb; targets jsonb; fp text; tfp text; sfp text; key text; gid uuid; t timestamptz;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then raise exception 'Restricted worker session required' using errcode='42501'; end if;
 a:=mizizi_private.recording_isrc_chart_anchored_assessment_v1(p_job);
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
  'assessment',a,'standing_grant_id',g.id,'expected_state_fingerprint',sfp,'policy_ruleset_version','recording-isrc-chart-anchored-v1');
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
  'active','policy:recording-isrc-chart-anchored-v1','recording-isrc-chart-anchored-v1',t,
  least(t+interval '300 seconds',g.expires_at))
 returning id into gid;
 insert into platform_private.registry_execution_grant_targets(execution_grant_id,subject_type,subject_id,expected_state_fingerprint)
 values(gid,'recording',(a->>'recording_id')::uuid,sfp);
 if platform_private.registry_execution_target_set_fingerprint(gid) is distinct from tfp then
  raise exception 'Target fingerprint mismatch' using errcode='23514'; end if;
 return gid;
end $$;

create function mizizi_private.verify_recording_chart_anchored_admission_v1(p_job uuid,p_operation uuid,p_decision uuid)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare op platform_private.registry_mutation_operations%rowtype;
 g platform_private.registry_execution_grants%rowtype;
 e platform_private.registry_evidence_assertions%rowtype; a jsonb;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then raise exception 'Restricted worker session required' using errcode='42501'; end if;
 select * into strict op from platform_private.registry_mutation_operations where id=p_operation;
 select * into strict g from platform_private.registry_execution_grants where id=op.execution_grant_id;
 select * into strict e from platform_private.registry_evidence_assertions where id=p_decision;
 a:=mizizi_private.recording_isrc_chart_anchored_assessment_v1(p_job);
 if a is null or g.plan_payload->'assessment' is distinct from a
  or g.actor_key<>'mizizi' or g.operation_key<>'registry.recording.isrc.admit'
  or g.operation_version<>1 or g.capability_key<>'admit_recording_isrc_knowledge'
  or not platform_private.registry_execution_grant_has_current_authority(g.id)
  or op.status<>'executing' or op.affected_rows<>1
  or e.subject_type<>'recording' or e.subject_id::text<>a->>'recording_id'
  or e.claim_key<>'registry.recording.isrc.admission' or e.trust_class<>'INTERNAL_FACT'
  or e.claim_payload->>'operation_id' is distinct from op.id::text
  or e.claim_payload->>'grant_id' is distinct from g.id::text
  or e.claim_payload->'assessment' is distinct from a
  or e.recorded_by_principal_key<>'system:mizizi'
  or not exists(select 1 from platform_private.registry_execution_grant_targets t
    where t.execution_grant_id=g.id and t.subject_type='recording'
     and t.subject_id=e.subject_id
     and t.expected_state_fingerprint=platform_private.registry_subject_state_fingerprint('recording',e.subject_id))
 then raise exception 'Recording ISRC verification failed' using errcode='23514'; end if;
end $$;

create function mizizi_private.execute_recording_chart_anchored_grant_v1(p_job uuid,p_grant uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare b record; g platform_private.registry_execution_grants%rowtype; a jsonb; claim jsonb;
 fp text; eid uuid; previous uuid;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then raise exception 'Restricted worker session required' using errcode='42501'; end if;
 a:=mizizi_private.recording_isrc_chart_anchored_assessment_v1(p_job);
 select * into strict g from platform_private.registry_execution_grants where id=p_grant;
 if a is null or g.actor_key<>'mizizi' or g.operation_key<>'registry.recording.isrc.admit'
  or g.operation_version<>1 or g.capability_key<>'admit_recording_isrc_knowledge'
  or g.policy_ruleset_version<>'recording-isrc-chart-anchored-v1'
  or g.status not in ('active','consumed')
  or not platform_private.registry_execution_grant_has_current_authority(g.id)
  or g.plan_payload->'assessment' is distinct from a
  or g.plan_payload->>'standing_grant_id' is distinct from g.system_actor_capability_grant_id::text
  or not exists(select 1 from platform_private.system_actor_capability_grants c
    where c.id=g.system_actor_capability_grant_id and c.actor_key='mizizi'
     and c.capability_key=g.capability_key
     and c.scope @> '{"operation_key":"registry.recording.isrc.admit","operation_version":1,"subject_type":"recording","max_rows":1}'::jsonb)
 then raise exception 'Recording ISRC grant mismatch' using errcode='42501'; end if;
 perform mizizi_private.assert_registry_admission_not_held_v1('registry.recording.isrc.admit',1);
 select * into strict b from platform_private.begin_registry_mutation_operation('mizizi',p_grant);
 if b.idempotent_replay then
  select (result_payload->>'decision_id')::uuid into previous from platform_private.registry_mutation_operations
   where id=b.operation_id and status='succeeded' and verifier_status='passed';
  if previous is null then raise exception 'Incomplete prior operation' using errcode='55000'; end if;
  return previous;
 end if;
 update platform_private.registry_mutation_operations set status='executing',started_at=clock_timestamp()
  where id=b.operation_id and status='authorized';
 if not found then raise exception 'Operation not authorized' using errcode='42501'; end if;
 claim:=jsonb_build_object('contract','mizizi.recording_isrc_admission.v1','operation_id',b.operation_id,
  'grant_id',g.id,'assessment',a);
 fp:=encode(extensions.digest(claim::text,'sha256'),'hex');
 insert into platform_private.registry_evidence_assertions(subject_type,subject_id,claim_key,claim_payload,
  trust_class,source_kind,source_ref,source_payload_fingerprint,observed_at,recorded_by_principal_key,
  assertion_fingerprint,originator_ref,upstream_source_ref,lineage_key,verification_method,source_use_basis,source_use_detail)
 values('recording',(a->>'recording_id')::uuid,'registry.recording.isrc.admission',claim,'INTERNAL_FACT',
  'policy_assessment','mizizi:policy:recording-isrc-chart-anchored-v1',fp,clock_timestamp(),'system:mizizi',
  fp,'policy:recording-isrc-chart-anchored-v1','mizizi:execution:'||g.id,'mizizi:recording:'||(a->>'recording_id'),
  'recording_isrc_policy_v1','derived_knowledge','Policy-bound private factual admission; no display or playback authority.')
 returning id into eid;
 insert into mizizi_private.case_receipt_links(workspace_id,case_id,relation_type,authority_schema,
  authority_object_type,authority_id,authority_fingerprint,linked_by_actor_key,link_reason)
 values((a->>'workspace_id')::uuid,(a->>'case_id')::uuid,'evidence','platform_private',
  'registry_evidence_assertions',eid,fp,'system:mizizi','Governed private Recording ISRC admission.');
 update platform_private.registry_mutation_operations set affected_rows=1 where id=b.operation_id;
 perform mizizi_private.verify_recording_chart_anchored_admission_v1(p_job,b.operation_id,eid);
 update platform_private.registry_mutation_operations set status='succeeded',verifier_status='passed',
  result_payload=jsonb_build_object('decision_id',eid,'decision_fingerprint',fp),completed_at=clock_timestamp(),
  updated_at=clock_timestamp() where id=b.operation_id;
 return eid;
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
     and d.a->>'ruleset' in ('recording-isrc-corroboration-v1','recording-isrc-classes-v2','recording-isrc-chart-anchored-v1')
     and jsonb_array_length(d.a->'evidence') between (case when d.a->>'ruleset'='recording-isrc-classes-v2' and d.a->>'disposition' in ('direct','reviewed') then 1 else 2 end) and 20
     and not exists (
       select 1 from jsonb_array_elements(d.a->'evidence') x
       where not exists (select 1 from current_receipts e
         where e.id::text=x->>'id' and e.assertion_fingerprint=x->>'fingerprint')
     )
     and (d.a->>'ruleset' not in ('recording-isrc-classes-v2','recording-isrc-chart-anchored-v1') or not exists (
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

create function mizizi_private.admit_recording_chart_anchored_cohort_v1()
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare b mizizi_private.recording_admin_dispatches_v1%rowtype; x jsonb; a jsonb; gid uuid; eid uuid;
 eligible integer:=0; admitted integer:=0; deferred integer:=0;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then raise exception 'Restricted worker session required' using errcode='42501'; end if;
 select * into strict b from mizizi_private.recording_admin_dispatches_v1
  where id='4df6e46e-a513-4df7-814d-f7fae4e4ef23' and policy_sha='9ca4015af2d5b5e5e9031ede676cd21262f0733ec258d082898c49889f4a3011'
   and admitted_at is not null for share;
 if jsonb_array_length(b.cohort)<>100 or (select count(distinct q.value->>'jobId') from jsonb_array_elements(b.cohort) q)<>100 or (select count(distinct q.value->>'recordingId') from jsonb_array_elements(b.cohort) q)<>100 then raise exception 'Unexpected cohort' using errcode='55000'; end if;
 for x in select value from jsonb_array_elements(b.cohort) order by value->>'jobId' loop
  a:=mizizi_private.recording_isrc_chart_anchored_assessment_v1((x->>'jobId')::uuid);
  if a is null then deferred:=deferred+1; continue; end if;
  eligible:=eligible+1;
  gid:=mizizi_private.issue_recording_chart_anchored_grant_v1((x->>'jobId')::uuid);
  if gid is null then deferred:=deferred+1; continue; end if;
  eid:=mizizi_private.execute_recording_chart_anchored_grant_v1((x->>'jobId')::uuid,gid);
  if eid is null then raise exception 'Admission unconfirmed' using errcode='55000'; end if;
  admitted:=admitted+1;
 end loop;
 return jsonb_build_object('eligible',eligible,'admitted',admitted,'deferred',deferred,'total',100);
end $$;
revoke all on function mizizi_private.recording_isrc_chart_anchored_assessment_v1(uuid),
 mizizi_private.issue_recording_chart_anchored_grant_v1(uuid),
 mizizi_private.verify_recording_chart_anchored_admission_v1(uuid,uuid,uuid),
 mizizi_private.execute_recording_chart_anchored_grant_v1(uuid,uuid),
 mizizi_private.admit_recording_chart_anchored_cohort_v1()
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.admit_recording_chart_anchored_cohort_v1() to mizizi_worker_a,mizizi_worker_b;
commit;
