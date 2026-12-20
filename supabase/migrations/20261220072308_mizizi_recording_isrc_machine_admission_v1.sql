alter table platform_private.registry_execution_grant_targets drop constraint registry_execution_grant_targets_subject_type_check;
alter table platform_private.registry_execution_grant_targets add constraint registry_execution_grant_targets_subject_type_check CHECK ((subject_type = ANY (ARRAY['artist'::text, 'track'::text, 'release'::text, 'registry_relationship'::text, 'track_artist_credit'::text, 'release_track_membership'::text, 'release_artist_credit'::text, 'work'::text, 'track_work_link'::text, 'track_contribution'::text, 'work_contribution'::text, 'rights_claim'::text, 'external_identifier_assertion'::text, 'recording'::text])));
alter table platform_private.registry_operation_types drop constraint registry_operation_types_subjects_check;
alter table platform_private.registry_operation_types add constraint registry_operation_types_subjects_check CHECK (((cardinality(allowed_subject_types) >= 1) AND (cardinality(allowed_subject_types) <= 8) AND (array_position(allowed_subject_types, NULL::text) IS NULL) AND (allowed_subject_types <@ ARRAY['artist'::text, 'track'::text, 'release'::text, 'registry_relationship'::text, 'track_artist_credit'::text, 'release_track_membership'::text, 'release_artist_credit'::text, 'work'::text, 'track_work_link'::text, 'track_contribution'::text, 'work_contribution'::text, 'rights_claim'::text, 'external_identifier_assertion'::text, 'recording'::text])));
CREATE OR REPLACE FUNCTION platform_private.registry_subject_exists(p_subject_type text, p_subject_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
  if p_subject_id is null then
    return false;
  end if;

  return case p_subject_type
    when 'recording' then exists (select 1 from platform_private.charts2_recording_determination_events_v1 d where d.recording_id=p_subject_id and d.state='confirmed' and d.revision=(select max(z.revision) from platform_private.charts2_recording_determination_events_v1 z where z.recording_id=p_subject_id))
    when 'artist' then
      exists (
        select 1
        from public.registry_artists artist
        where artist.id = p_subject_id
      )
    when 'track' then
      exists (
        select 1
        from public.registry_tracks track
        where track.id = p_subject_id
      )
    when 'release' then
      exists (
        select 1
        from public.registry_releases release
        where release.id = p_subject_id
      )
    when 'registry_relationship' then
      exists (
        select 1
        from public.registry_entity_relationships relationship
        where relationship.id = p_subject_id
      )
    when 'track_artist_credit' then
      exists (
        select 1
        from public.registry_track_artists credit
        where credit.id = p_subject_id
      )
    when 'release_track_membership' then
      exists (
        select 1
        from public.registry_release_tracks membership
        where membership.id = p_subject_id
      )
    when 'release_artist_credit' then
      exists (
        select 1
        from public.registry_release_artists credit
        where credit.id = p_subject_id
      )
    else false
  end;
end
$function$
;

CREATE OR REPLACE FUNCTION platform_private.registry_subject_state_fingerprint(p_subject_type text, p_subject_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'extensions'
AS $function$
declare
  v_state jsonb;
begin
  if p_subject_id is null then
    return null;
  end if;

  case p_subject_type
    when 'recording' then
      select to_jsonb(d) into v_state from platform_private.charts2_recording_determination_events_v1 d where d.recording_id=p_subject_id order by d.revision desc limit 1;
    when 'artist' then
      select to_jsonb(artist)
      into v_state
      from public.registry_artists artist
      where artist.id = p_subject_id;
    when 'track' then
      select to_jsonb(track)
      into v_state
      from public.registry_tracks track
      where track.id = p_subject_id;
    when 'release' then
      select to_jsonb(release)
      into v_state
      from public.registry_releases release
      where release.id = p_subject_id;
    when 'registry_relationship' then
      select to_jsonb(relationship)
      into v_state
      from public.registry_entity_relationships relationship
      where relationship.id = p_subject_id;
    when 'track_artist_credit' then
      select to_jsonb(credit)
      into v_state
      from public.registry_track_artists credit
      where credit.id = p_subject_id;
    when 'release_track_membership' then
      select to_jsonb(membership)
      into v_state
      from public.registry_release_tracks membership
      where membership.id = p_subject_id;
    when 'release_artist_credit' then
      select to_jsonb(credit)
      into v_state
      from public.registry_release_artists credit
      where credit.id = p_subject_id;
    else
      return null;
  end case;

  if v_state is null then
    return null;
  end if;

  return encode(
    extensions.digest(
      v_state::text,
      'sha256'
    ),
    'hex'
  );
end
$function$
;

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
      'registry.recording.isrc.admit'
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

insert into public.capability_definitions(capability_key,label,description,domain)
values ('admit_recording_isrc_knowledge','Admit Recording ISRC knowledge','Admit corroborated private ISRC knowledge for a confirmed Charts Recording.','registry');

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
      'admit_recording_isrc_knowledge'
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

insert into platform_private.registry_operation_types(operation_key,operation_version,capability_key,risk_class,allowed_subject_types,requires_existing_target,max_targets,max_rows_ceiling,max_grant_ttl_seconds,requires_human_approval,requires_verifier,enabled,description)
values ('registry.recording.isrc.admit',1,'admit_recording_isrc_knowledge','medium',array['recording'],true,1,1,300,false,true,true,'Admit one corroborated private ISRC knowledge receipt for a confirmed Charts Recording; no Registry Track mutation or publication.');


-- Policy evaluates retained provider observations, never search snippets.
-- Provider payloads are captured by the existing JIT-authenticated research worker.
create function mizizi_private.recording_isrc_assessment_v1(p_job uuid,p_worker text)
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
  'valid_until',min((claim_payload->>'valid_until')::timestamptz),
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

-- The issuer uses the existing standing grant and exact execution-grant ledger.
create function mizizi_private.issue_recording_isrc_grant_v1(p_job uuid,p_worker text)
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
  least(t+interval '300 seconds',g.expires_at,(a->>'valid_until')::timestamptz))
 returning id into gid;
 insert into platform_private.registry_execution_grant_targets(execution_grant_id,subject_type,subject_id,expected_state_fingerprint)
 values(gid,'recording',(a->>'recording_id')::uuid,sfp);
 if platform_private.registry_execution_target_set_fingerprint(gid) is distinct from tfp then
  raise exception 'Target fingerprint mismatch' using errcode='23514'; end if;
 return gid;
end $$;

-- Separate verification recomputes the policy against current evidence and identity.
create function mizizi_private.verify_recording_isrc_admission_v1(
 p_job uuid,p_worker text,p_operation uuid,p_decision uuid)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare op platform_private.registry_mutation_operations%rowtype;
 g platform_private.registry_execution_grants%rowtype;
 e platform_private.registry_evidence_assertions%rowtype; a jsonb;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 select * into strict op from platform_private.registry_mutation_operations where id=p_operation;
 select * into strict g from platform_private.registry_execution_grants where id=op.execution_grant_id;
 select * into strict e from platform_private.registry_evidence_assertions where id=p_decision;
 a:=mizizi_private.recording_isrc_assessment_v1(p_job,p_worker);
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

create function mizizi_private.execute_recording_isrc_grant_v1(p_job uuid,p_worker text,p_grant uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare b record; g platform_private.registry_execution_grants%rowtype; a jsonb; claim jsonb;
 fp text; eid uuid; previous uuid;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 a:=mizizi_private.recording_isrc_assessment_v1(p_job,p_worker);
 select * into strict g from platform_private.registry_execution_grants where id=p_grant;
 if a is null or g.actor_key<>'mizizi' or g.operation_key<>'registry.recording.isrc.admit'
  or g.operation_version<>1 or g.capability_key<>'admit_recording_isrc_knowledge'
  or g.policy_ruleset_version<>'recording-isrc-corroboration-v1'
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
  'policy_assessment','mizizi:policy:recording-isrc-corroboration-v1',fp,clock_timestamp(),'system:mizizi',
  fp,'policy:recording-isrc-corroboration-v1','mizizi:execution:'||g.id,'mizizi:recording:'||(a->>'recording_id'),
  'recording_isrc_policy_v1','derived_knowledge','Policy-bound private factual admission; no display or playback authority.')
 returning id into eid;
 insert into mizizi_private.case_receipt_links(workspace_id,case_id,relation_type,authority_schema,
  authority_object_type,authority_id,authority_fingerprint,linked_by_actor_key,link_reason)
 values((a->>'workspace_id')::uuid,(a->>'case_id')::uuid,'evidence','platform_private',
  'registry_evidence_assertions',eid,fp,'system:mizizi','Governed private Recording ISRC admission.');
 update platform_private.registry_mutation_operations set affected_rows=1 where id=b.operation_id;
 perform mizizi_private.verify_recording_isrc_admission_v1(p_job,p_worker,b.operation_id,eid);
 update platform_private.registry_mutation_operations set status='succeeded',verifier_status='passed',
  result_payload=jsonb_build_object('decision_id',eid,'decision_fingerprint',fp),completed_at=clock_timestamp(),
  updated_at=clock_timestamp() where id=b.operation_id;
 return eid;
end $$;

-- Only this entry point is exposed to the existing JIT executor.
create function mizizi_private.admit_recording_isrc_knowledge_v1(p_job uuid,p_worker text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare gid uuid; eid uuid;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 gid:=mizizi_private.issue_recording_isrc_grant_v1(p_job,p_worker);
 if gid is null then return jsonb_build_object('status','deferred'); end if;
 eid:=mizizi_private.execute_recording_isrc_grant_v1(p_job,p_worker,gid);
 return jsonb_build_object('status','admitted','decisionId',eid,'grantId',gid,
  'evidenceIds',(select jsonb_agg(x->>'id' order by x->>'id')
    from jsonb_array_elements((select claim_payload#>'{assessment,evidence}'
      from platform_private.registry_evidence_assertions where id=eid)) x));
end $$;
revoke all on function mizizi_private.recording_isrc_assessment_v1(uuid,text),
 mizizi_private.issue_recording_isrc_grant_v1(uuid,text),
 mizizi_private.verify_recording_isrc_admission_v1(uuid,text,uuid,uuid),
 mizizi_private.execute_recording_isrc_grant_v1(uuid,text,uuid),
 mizizi_private.admit_recording_isrc_knowledge_v1(uuid,text)
 from public,anon,authenticated,service_role,mizizi_executor;
 grant execute on function mizizi_private.admit_recording_isrc_knowledge_v1(uuid,text) to mizizi_executor;


-- A decision remains in the immutable evidence ledger. Its current authority
-- is derived from the original receipts, not from the historical admission.
create function mizizi_private.recording_isrc_decision_current_v1(s jsonb, p_decision uuid)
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
     and d.a->>'ruleset'='recording-isrc-corroboration-v1'
     and (d.a->>'valid_until')::timestamptz>statement_timestamp()
     and jsonb_array_length(d.a->'evidence') between 2 and 20
     and not exists (
       select 1 from jsonb_array_elements(d.a->'evidence') x
       where not exists (select 1 from current_receipts e
         where e.id::text=x->>'id' and e.assertion_fingerprint=x->>'fingerprint')
     )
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
revoke all on function mizizi_private.recording_isrc_decision_current_v1(jsonb,uuid)
 from public,anon,authenticated,service_role,mizizi_executor;

create or replace function public.mizizi_complete_recording_research_job_v1(p_job_id uuid,p_worker_id text,p_result jsonb)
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
 if p_result ? 'admissionDecisionId' and (
   jsonb_typeof(p_result->'admissionDecisionId') is distinct from 'string'
   or coalesce(p_result->>'admissionDecisionId','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 ) then raise exception 'Invalid admission receipt' using errcode='22023'; end if;
 if p_result ? 'admissionDecisionId' then
   if p_result->>'status'<>'evidence_recorded' or not mizizi_private.recording_isrc_decision_current_v1(
     s,(p_result->>'admissionDecisionId')::uuid) then
     raise exception 'Recording ISRC decision no longer current' using errcode='55000';
   end if;
 end if;
 select count(*) into n from mizizi_private.recording_research_receipts_v1(s) e
 where e.id::text in(select jsonb_array_elements_text(refs));
 if n<>jsonb_array_length(refs) then raise exception 'Recording receipts no longer current' using errcode='55000'; end if;
 return public.mizizi_complete_case_research_job_v1(p_job_id,p_worker_id,
   jsonb_build_object('contract',p_result->>'contract','caseId',s->>'caseId','status',p_result->>'status',
    'sourceReferences',refs,'requestsReserved',s->'requestsReserved','sourceAttempts',s->'sourceAttempts')
    || case when p_result ? 'admissionDecisionId' then jsonb_build_object('admissionDecisionId',p_result->'admissionDecisionId') else '{}'::jsonb end);
end $$;
