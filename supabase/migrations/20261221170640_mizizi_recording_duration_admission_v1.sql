-- Private duration knowledge for the retained chart-anchored cohort.
-- Separate bounded authority; no Track mutation, release admission or publication.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';
insert into public.capability_definitions(capability_key,label,description,domain)
values ('admit_recording_duration_knowledge','Admit Recording duration knowledge',
 'Admit corroborated private Recording duration knowledge.','registry');
insert into platform_private.registry_operation_types(operation_key,operation_version,capability_key,risk_class,
 allowed_subject_types,requires_existing_target,max_targets,max_rows_ceiling,max_grant_ttl_seconds,
 requires_human_approval,requires_verifier,enabled,description)
values ('registry.recording.duration.admit',1,'admit_recording_duration_knowledge','medium',
 array['recording'],true,1,1,300,false,true,true,'Admit corroborated private Recording duration knowledge.');
CREATE OR REPLACE FUNCTION public.admin_issue_mizizi_stewardship_capability_grant_v1(p_capability_key text, p_expires_at timestamp with time zone, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'platform_private', 'auth'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_operation_key text;
  v_subject_type text;
  v_grant_id uuid;
begin
  if v_user_id is null
     or not public.current_user_has_capability('manage_registry')
  then
    raise exception using errcode='42501',
      message='manage_registry is required.';
  end if;

  select
    operation_type.operation_key,
    operation_type.allowed_subject_types[1]
  into
    v_operation_key,
    v_subject_type
  from platform_private.registry_operation_types operation_type
  where operation_type.operation_version=1
    and operation_type.capability_key=p_capability_key
    and operation_type.operation_key in (
      'registry.track_slug.canonicalize',
      'registry.release_taxonomy.repair',
      'registry.release_slug.canonicalize',
      'registry.chart_track_slug.synchronize',
      'registry.recording.isrc.admit',
      'registry.recording.duration.admit'
    );

  if v_operation_key is null
     or v_subject_type is null
     or p_expires_at < now()+interval '5 minutes'
     or p_expires_at > now()+interval '30 days'
     or nullif(btrim(p_reason),'') is null
     or octet_length(p_reason)>1000
  then
    raise exception using errcode='22023',
      message='Invalid bounded MIZIZI stewardship grant request.';
  end if;

  update platform_private.system_actor_capability_grants
  set
    status='expired',
    updated_at=now()
  where actor_key='mizizi'
    and capability_key=p_capability_key
    and status='active'
    and expires_at<=now();

  if exists (
    select 1
    from platform_private.system_actor_capability_grants
    where actor_key='mizizi'
      and capability_key=p_capability_key
      and status='active'
      and valid_from<=now()
      and expires_at>now()
  ) then
    raise exception using errcode='23505',
      message='An active MIZIZI grant already exists for this capability.';
  end if;

  insert into platform_private.system_actor_capability_grants (
    actor_key,
    capability_key,
    scope,
    status,
    valid_from,
    expires_at,
    granted_by_user_id,
    grant_reason
  )
  values (
    'mizizi',
    p_capability_key,
    jsonb_build_object(
      'operation_key',v_operation_key,
      'operation_version',1,
      'subject_type',v_subject_type,
      'max_rows',1
    ),
    'active',
    now(),
    p_expires_at,
    v_user_id,
    btrim(p_reason)
  )
  returning id into v_grant_id;

  insert into public.registry_audit_log (
    actor_id,
    actor_label,
    action,
    entity_type,
    entity_id,
    after_value,
    metadata
  )
  values (
    v_user_id,
    'registry_admin',
    'issue_mizizi_stewardship_capability_grant',
    'system_actor_capability_grant',
    v_grant_id,
    jsonb_build_object(
      'actor_key','mizizi',
      'capability_key',p_capability_key,
      'expires_at',p_expires_at
    ),
    jsonb_build_object(
      'operation_key',v_operation_key,
      'operation_version',1,
      'subject_type',v_subject_type,
      'reason',btrim(p_reason)
    )
  );

  return v_grant_id;
end
$function$
;
CREATE OR REPLACE FUNCTION public.admin_revoke_mizizi_stewardship_capability_grant_v1(p_grant_id uuid, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'platform_private', 'auth'
AS $function$
declare
  v_user_id uuid := auth.uid();
  v_rows integer;
begin
  if v_user_id is null
     or not public.current_user_has_capability('manage_registry')
  then
    raise exception using errcode='42501',
      message='manage_registry is required.';
  end if;

  if p_grant_id is null
     or nullif(btrim(p_reason),'') is null
     or octet_length(p_reason)>1000
  then
    raise exception using errcode='22023',
      message='Grant id and bounded revoke reason are required.';
  end if;

  update platform_private.system_actor_capability_grants
  set
    status='revoked',
    revoked_at=now(),
    revoked_by_user_id=v_user_id,
    revoke_reason=btrim(p_reason),
    updated_at=now()
  where id=p_grant_id
    and actor_key='mizizi'
    and capability_key in (
      'canonicalize_registry_track_slug',
      'repair_registry_release_taxonomy',
      'canonicalize_registry_release_slug',
      'synchronize_chart_track_slug',
      'admit_recording_isrc_knowledge',
      'admit_recording_duration_knowledge'
    )
    and status='active';

  get diagnostics v_rows=row_count;

  if v_rows<>1 then
    raise exception using errcode='P0002',
      message='Active MIZIZI stewardship grant not found.';
  end if;

  return true;
end
$function$
;

create function mizizi_private.recording_duration_assessment_v1(p_job uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare prior jsonb; s jsonb; did uuid; n integer; apple bigint; spotify bigint;
 lo bigint; hi bigint; canonical bigint; evidence jsonb; d platform_private.charts2_recording_determination_events_v1%rowtype;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception 'Restricted worker session required' using errcode='42501'; end if;
 -- Re-evaluate the original bounded identity and lock the same job and case.
 prior:=mizizi_private.recording_isrc_chart_anchored_assessment_v1(p_job);
 if prior is null then return null; end if;
 select * into strict d from platform_private.charts2_recording_determination_events_v1
  where id=(prior->>'determination_id')::uuid;
 select t.duration_ms into canonical from public.registry_tracks t where t.id=d.canonical_track_id and t.status='active';
 s:=jsonb_build_object('recordingId',prior->>'recording_id','caseId',prior->>'case_id',
  'workspaceId',prior->>'workspace_id','caseRevision',prior->>'case_revision',
  'determinationEventId',prior->>'determination_id','determinationRevision',prior->>'determination_revision',
  'policySha',prior->>'research_policy_sha',
  'title',(select x->>'value' from jsonb_array_elements(d.assertions) x where x->>'field'='title' limit 1),
  'artist',(select x->>'value' from jsonb_array_elements(d.assertions) x where x->>'field'='artist_display' limit 1),
  'registry',jsonb_build_object('isrc',prior->>'isrc'));
 select count(*), (array_agg(e.id order by e.id))[1] into n,did
 from platform_private.registry_evidence_assertions e
 join platform_private.registry_mutation_operations o on o.id::text=e.claim_payload->>'operation_id'
 where e.subject_type='recording' and e.subject_id=(prior->>'recording_id')::uuid
  and e.claim_key='registry.recording.isrc.admission' and e.claim_payload->'assessment'=prior
  and o.status='succeeded' and o.verifier_status='passed' and o.result_payload->>'decision_id'=e.id::text;
 if n<>1 or mizizi_private.recording_isrc_decision_current_v1(s,did) is not true then return null; end if;
 if exists(select 1 from mizizi_private.recording_research_receipts_v1(s) e
   where e.claim_key='registry.recording.research' and e.recorded_by_principal_key='system:mizizi'
    and e.claim_payload->>'standing'='conflict') then return null; end if;
 select max(case when e.claim_payload->>'provider'='apple_music' then (e.claim_payload#>>'{observation,durationMs}')::bigint end),
  max(case when e.claim_payload->>'provider'='spotify' then (e.claim_payload#>>'{observation,durationMs}')::bigint end)
 into apple,spotify
 from mizizi_private.recording_research_receipts_v1(s) e
 where exists(select 1 from jsonb_array_elements(prior->'evidence') x
   where x->>'id'=e.id::text and x->>'fingerprint'=e.assertion_fingerprint)
  and e.claim_payload#>>'{observation,durationMs}' ~ '^[1-9][0-9]{0,8}$';
 if apple is null or spotify is null then return null; end if;
 -- All current matching observations participate in the version check.
 select min(v),max(v) into lo,hi from (
  select (e.claim_payload#>>'{observation,durationMs}')::bigint v
  from mizizi_private.recording_research_receipts_v1(s) e
  where e.claim_key='registry.recording.research' and e.recorded_by_principal_key='system:mizizi'
   and e.claim_payload->>'standing'='candidate' and e.claim_payload->>'case_revision'=s->>'caseRevision'
   and upper(btrim(e.claim_payload#>>'{observation,isrc}'))=prior->>'isrc'
   and e.claim_payload#>>'{observation,durationMs}' ~ '^[1-9][0-9]{0,8}$'
 ) q;
 if exists(select 1 from jsonb_array_elements(d.assertions) x
   where x->>'field'='duration_ms' and case when x->>'value' ~ '^[1-9][0-9]{0,8}$'
    then (x->>'value')::bigint<hi-2000 or (x->>'value')::bigint>lo+2000 else true end)
 then return null; end if;
 if lo is null or hi-lo>2000 or (canonical is not null and
   (canonical<=0 or canonical<hi-2000 or canonical>lo+2000)) then return null; end if;
 evidence:=prior->'evidence';
 return jsonb_build_object('contract','mizizi.recording_duration_assessment.v1',
  'ruleset','recording-duration-chart-anchored-v1','recording_id',prior->>'recording_id',
  'determination_id',prior->>'determination_id','determination_revision',prior->>'determination_revision',
  'case_id',prior->>'case_id','workspace_id',prior->>'workspace_id','case_revision',prior->>'case_revision',
  'research_policy_sha',prior->>'research_policy_sha','isrc_decision_id',did,'isrc',prior->>'isrc',
  'duration_ms',coalesce(canonical,apple),'range_ms',jsonb_build_array(lo,hi),'evidence',evidence);
end $$;
create or replace function mizizi_private.issue_recording_duration_grant_v1(p_job uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare a jsonb; g platform_private.system_actor_capability_grants%rowtype;
 n integer; plan jsonb; targets jsonb; fp text; tfp text; sfp text; key text; gid uuid; t timestamptz;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then raise exception 'Restricted worker session required' using errcode='42501'; end if;
 a:=mizizi_private.recording_duration_assessment_v1(p_job);
 if a is null then return null; end if;
 perform mizizi_private.assert_registry_admission_not_held_v1('registry.recording.duration.admit',1);
 select count(*) into n from platform_private.system_actor_capability_grants
  where actor_key='mizizi' and capability_key='admit_recording_duration_knowledge'
   and status='active' and valid_from<=clock_timestamp() and expires_at>clock_timestamp();
 if n=0 then return null; end if;
 if n<>1 then raise exception 'Ambiguous standing authority' using errcode='42501'; end if;
 select * into strict g from platform_private.system_actor_capability_grants
  where actor_key='mizizi' and capability_key='admit_recording_duration_knowledge'
   and status='active' and valid_from<=clock_timestamp() and expires_at>clock_timestamp();
 if not (g.scope @> '{"operation_key":"registry.recording.duration.admit","operation_version":1,"subject_type":"recording","max_rows":1}'::jsonb)
  or not exists (select 1 from platform_private.registry_operation_types o
   where o.operation_key='registry.recording.duration.admit' and o.operation_version=1
    and o.capability_key='admit_recording_duration_knowledge' and o.enabled
    and o.allowed_subject_types=array['recording'] and o.requires_existing_target
    and o.max_targets=1 and o.max_rows_ceiling=1 and o.max_grant_ttl_seconds=300
    and not o.requires_human_approval and o.requires_verifier)
 then raise exception 'Invalid recording ISRC authority' using errcode='42501'; end if;
 sfp:=platform_private.registry_subject_state_fingerprint('recording',(a->>'recording_id')::uuid);
 if sfp is null then raise exception 'Missing Recording state' using errcode='55000'; end if;
 plan:=jsonb_build_object('operation_key','registry.recording.duration.admit','operation_version',1,
  'assessment',a,'standing_grant_id',g.id,'expected_state_fingerprint',sfp,'policy_ruleset_version','recording-duration-chart-anchored-v1');
 fp:=platform_private.registry_plan_fingerprint(plan);
 targets:=jsonb_build_array(jsonb_build_object('subject_type','recording','subject_id',a->>'recording_id',
  'expected_state_fingerprint',sfp));
 tfp:=encode(extensions.digest(targets::text,'sha256'),'hex');
 key:='recording-duration:'||encode(extensions.digest(plan::text,'sha256'),'hex');
 perform pg_advisory_xact_lock(hashtextextended(key,0));
 select id into gid from platform_private.registry_execution_grants where actor_key='mizizi'
  and operation_key='registry.recording.duration.admit' and operation_version=1 and idempotency_key=key;
 if found then return gid; end if;
 t:=clock_timestamp();
 insert into platform_private.registry_execution_grants(actor_key,capability_key,system_actor_capability_grant_id,
  operation_key,operation_version,plan_payload,plan_fingerprint,target_set_fingerprint,max_rows,idempotency_key,
  status,issued_by_principal_key,policy_ruleset_version,issued_at,expires_at)
 values('mizizi','admit_recording_duration_knowledge',g.id,'registry.recording.duration.admit',1,plan,fp,tfp,1,key,
  'active','policy:recording-duration-chart-anchored-v1','recording-duration-chart-anchored-v1',t,
  least(t+interval '300 seconds',g.expires_at))
 returning id into gid;
 insert into platform_private.registry_execution_grant_targets(execution_grant_id,subject_type,subject_id,expected_state_fingerprint)
 values(gid,'recording',(a->>'recording_id')::uuid,sfp);
 if platform_private.registry_execution_target_set_fingerprint(gid) is distinct from tfp then
  raise exception 'Target fingerprint mismatch' using errcode='23514'; end if;
 return gid;
end $$;

create function mizizi_private.verify_recording_duration_admission_v1(p_job uuid,p_operation uuid,p_decision uuid)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare op platform_private.registry_mutation_operations%rowtype;
 g platform_private.registry_execution_grants%rowtype;
 e platform_private.registry_evidence_assertions%rowtype; a jsonb;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then raise exception 'Restricted worker session required' using errcode='42501'; end if;
 select * into strict op from platform_private.registry_mutation_operations where id=p_operation;
 select * into strict g from platform_private.registry_execution_grants where id=op.execution_grant_id;
 select * into strict e from platform_private.registry_evidence_assertions where id=p_decision;
 a:=mizizi_private.recording_duration_assessment_v1(p_job);
 if a is null or g.plan_payload->'assessment' is distinct from a
  or g.actor_key<>'mizizi' or g.operation_key<>'registry.recording.duration.admit'
  or g.operation_version<>1 or g.capability_key<>'admit_recording_duration_knowledge'
  or not platform_private.registry_execution_grant_has_current_authority(g.id)
  or op.status<>'executing' or op.affected_rows<>1
  or e.subject_type<>'recording' or e.subject_id::text<>a->>'recording_id'
  or e.claim_key<>'registry.recording.duration.admission' or e.trust_class<>'INTERNAL_FACT'
  or e.claim_payload->>'operation_id' is distinct from op.id::text
  or e.claim_payload->>'grant_id' is distinct from g.id::text
  or e.claim_payload->'assessment' is distinct from a
  or e.recorded_by_principal_key<>'system:mizizi'
  or not exists(select 1 from platform_private.registry_execution_grant_targets t
    where t.execution_grant_id=g.id and t.subject_type='recording'
     and t.subject_id=e.subject_id
     and t.expected_state_fingerprint=platform_private.registry_subject_state_fingerprint('recording',e.subject_id))
 then raise exception 'Recording duration verification failed' using errcode='23514'; end if;
end $$;

create function mizizi_private.execute_recording_duration_grant_v1(p_job uuid,p_grant uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare b record; g platform_private.registry_execution_grants%rowtype; a jsonb; claim jsonb;
 fp text; eid uuid; previous uuid;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then raise exception 'Restricted worker session required' using errcode='42501'; end if;
 a:=mizizi_private.recording_duration_assessment_v1(p_job);
 select * into strict g from platform_private.registry_execution_grants where id=p_grant;
 if a is null or g.actor_key<>'mizizi' or g.operation_key<>'registry.recording.duration.admit'
  or g.operation_version<>1 or g.capability_key<>'admit_recording_duration_knowledge'
  or g.policy_ruleset_version<>'recording-duration-chart-anchored-v1'
  or g.status not in ('active','consumed')
  or not platform_private.registry_execution_grant_has_current_authority(g.id)
  or g.plan_payload->'assessment' is distinct from a
  or g.plan_payload->>'standing_grant_id' is distinct from g.system_actor_capability_grant_id::text
  or not exists(select 1 from platform_private.system_actor_capability_grants c
    where c.id=g.system_actor_capability_grant_id and c.actor_key='mizizi'
     and c.capability_key=g.capability_key
     and c.scope @> '{"operation_key":"registry.recording.duration.admit","operation_version":1,"subject_type":"recording","max_rows":1}'::jsonb)
 then raise exception 'Recording duration grant mismatch' using errcode='42501'; end if;
 perform mizizi_private.assert_registry_admission_not_held_v1('registry.recording.duration.admit',1);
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
 claim:=jsonb_build_object('contract','mizizi.recording_duration_admission.v1','operation_id',b.operation_id,
  'grant_id',g.id,'assessment',a);
 fp:=encode(extensions.digest(claim::text,'sha256'),'hex');
 insert into platform_private.registry_evidence_assertions(subject_type,subject_id,claim_key,claim_payload,
  trust_class,source_kind,source_ref,source_payload_fingerprint,observed_at,recorded_by_principal_key,
  assertion_fingerprint,originator_ref,upstream_source_ref,lineage_key,verification_method,source_use_basis,source_use_detail)
 values('recording',(a->>'recording_id')::uuid,'registry.recording.duration.admission',claim,'INTERNAL_FACT',
  'policy_assessment','mizizi:policy:recording-duration-chart-anchored-v1',fp,clock_timestamp(),'system:mizizi',
  fp,'policy:recording-duration-chart-anchored-v1','mizizi:execution:'||g.id,'mizizi:recording:'||(a->>'recording_id'),
  'recording_duration_policy_v1','derived_knowledge','Policy-bound private factual admission; no display or playback authority.')
 returning id into eid;
 insert into mizizi_private.case_receipt_links(workspace_id,case_id,relation_type,authority_schema,
  authority_object_type,authority_id,authority_fingerprint,linked_by_actor_key,link_reason)
 values((a->>'workspace_id')::uuid,(a->>'case_id')::uuid,'evidence','platform_private',
  'registry_evidence_assertions',eid,fp,'system:mizizi','Governed private Recording duration admission.');
 update platform_private.registry_mutation_operations set affected_rows=1 where id=b.operation_id;
 perform mizizi_private.verify_recording_duration_admission_v1(p_job,b.operation_id,eid);
 update platform_private.registry_mutation_operations set status='succeeded',verifier_status='passed',
  result_payload=jsonb_build_object('decision_id',eid,'decision_fingerprint',fp),completed_at=clock_timestamp(),
  updated_at=clock_timestamp() where id=b.operation_id;
 return eid;
end $$;


create function mizizi_private.admit_recording_duration_cohort_v1()
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare b mizizi_private.recording_admin_dispatches_v1%rowtype; x jsonb; a jsonb; gid uuid; eid uuid;
 eligible integer:=0; admitted integer:=0; deferred integer:=0;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception 'Restricted worker session required' using errcode='42501'; end if;
 select * into strict b from mizizi_private.recording_admin_dispatches_v1
 where id='4df6e46e-a513-4df7-814d-f7fae4e4ef23'
  and policy_sha='9ca4015af2d5b5e5e9031ede676cd21262f0733ec258d082898c49889f4a3011'
  and admitted_at is not null for share;
 if jsonb_array_length(b.cohort)<>100 or
  (select count(distinct q.value->>'jobId') from jsonb_array_elements(b.cohort) q)<>100 or
  (select count(distinct q.value->>'recordingId') from jsonb_array_elements(b.cohort) q)<>100
 then raise exception 'Unexpected cohort' using errcode='55000'; end if;
 for x in select value from jsonb_array_elements(b.cohort) order by value->>'jobId' loop
  a:=mizizi_private.recording_duration_assessment_v1((x->>'jobId')::uuid);
  if a is null or a->>'recording_id' is distinct from x->>'recordingId' then deferred:=deferred+1; continue; end if;
  eligible:=eligible+1;
  gid:=mizizi_private.issue_recording_duration_grant_v1((x->>'jobId')::uuid);
  if gid is null then deferred:=deferred+1; continue; end if;
  eid:=mizizi_private.execute_recording_duration_grant_v1((x->>'jobId')::uuid,gid);
  if eid is null then raise exception 'Admission unconfirmed' using errcode='55000'; end if;
  admitted:=admitted+1;
 end loop;
 return jsonb_build_object('total',100,'eligible',eligible,'admitted',admitted,'deferred',deferred);
end $$;
revoke all on function mizizi_private.recording_duration_assessment_v1(uuid),
 mizizi_private.issue_recording_duration_grant_v1(uuid),
 mizizi_private.verify_recording_duration_admission_v1(uuid,uuid,uuid),
 mizizi_private.execute_recording_duration_grant_v1(uuid,uuid),
 mizizi_private.admit_recording_duration_cohort_v1()
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.admit_recording_duration_cohort_v1() to mizizi_worker_a,mizizi_worker_b;
commit;
