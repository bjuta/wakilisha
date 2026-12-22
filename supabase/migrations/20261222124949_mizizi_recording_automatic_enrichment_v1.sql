
-- Scoped authority is derived from an approved research grant. Its lifetime
-- cannot exceed that grant. Revocation is checked again during assessment.
insert into public.capability_definitions(capability_key,domain,label,description)
values('admit_recording_enrichment_knowledge','registry','Admit Recording enrichment knowledge',
 'Admit corroborated private Recording facts under a scoped research grant.');
alter table platform_private.registry_operation_types drop constraint registry_operation_types_subjects_check;
alter table platform_private.registry_operation_types add constraint registry_operation_types_subjects_check
 check (cardinality(allowed_subject_types) between 1 and 8
 and array_position(allowed_subject_types,null::text) is null
 and allowed_subject_types <@ array['artist','track','release','registry_relationship','track_artist_credit',
 'release_track_membership','release_artist_credit','work','track_work_link','track_contribution',
 'work_contribution','rights_claim','external_identifier_assertion','recording']::text[]);
insert into platform_private.registry_operation_types(operation_key,operation_version,capability_key,
 enabled,risk_class,description,max_targets,max_rows_ceiling,max_grant_ttl_seconds,requires_verifier,
 allowed_subject_types,requires_human_approval,requires_existing_target)
values('registry.recording.enrichment.admit',1,'admit_recording_enrichment_knowledge',
 true,'medium','Admit corroborated private Recording enrichment facts.',1,1,300,true,array['recording'],false,true);

create function mizizi_private.recording_scoped_capability_v1(p_job uuid,p_cap text,p_op text,p_dimension text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare r mizizi_private.recording_research_grants_v1%rowtype; gid uuid; t timestamptz;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception 'Restricted worker session required' using errcode='42501'; end if;
 if not mizizi_private.recording_research_grant_dimension_v1(p_job,p_dimension) then return null; end if;
 select g.* into strict r from mizizi_private.recording_research_grants_v1 g
 join mizizi_private.recording_research_grant_jobs_v1 j on j.grant_id=g.id where j.job_id=p_job;
 if (p_cap,p_op,p_dimension) not in (
  ('admit_recording_isrc_knowledge','registry.recording.isrc.admit','isrc'),
  ('admit_recording_duration_knowledge','registry.recording.duration.admit','duration'),
  ('admit_recording_enrichment_knowledge','registry.recording.enrichment.admit','identity')
 ) then raise exception 'Unsupported capability' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('recording-scoped-capability:'||r.id||':'||p_cap,0));
 select id into gid from platform_private.system_actor_capability_grants
 where actor_key='mizizi' and capability_key=p_cap and status='active'
 and scope->>'research_grant_id'=r.id::text and expires_at>clock_timestamp();
 if found then return gid; end if;
 t:=clock_timestamp();
 insert into platform_private.system_actor_capability_grants(actor_key,capability_key,scope,status,
 valid_from,expires_at,granted_by_user_id,grant_reason)
 values('mizizi',p_cap,jsonb_build_object('operation_key',p_op,'operation_version',1,
 'subject_type','recording','max_rows',1,'research_grant_id',r.id),
 'active',t,r.expires_at,r.approved_by,'Derived from approved Recording research grant '||r.id)
 returning id into gid;
 return gid;
end $$;

CREATE OR REPLACE FUNCTION mizizi_private.issue_recording_isrc_grant_v2(p_job uuid, p_worker text, p_policy text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare a jsonb; g platform_private.system_actor_capability_grants%rowtype;
 n integer; plan jsonb; targets jsonb; fp text; tfp text; sfp text; key text; gid uuid; t timestamptz;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 a:=mizizi_private.recording_isrc_assessment_v2(p_job,p_worker,p_policy);
 if a is null then return null; end if;
 perform mizizi_private.assert_registry_admission_not_held_v1('registry.recording.isrc.admit',1);
 if mizizi_private.recording_research_grant_job_v1(p_job,true) then
  gid:=mizizi_private.recording_scoped_capability_v1(p_job,'admit_recording_isrc_knowledge','registry.recording.isrc.admit','isrc');
  if gid is null then return null; end if;
  select * into strict g from platform_private.system_actor_capability_grants where id=gid;
 else
 select count(*) into n from platform_private.system_actor_capability_grants
  where actor_key='mizizi' and capability_key='admit_recording_isrc_knowledge'
   and not (scope ? 'research_grant_id') and status='active' and valid_from<=clock_timestamp() and expires_at>clock_timestamp();
 if n=0 then return null; end if;
 if n<>1 then raise exception 'Ambiguous standing authority' using errcode='42501'; end if;
 select * into strict g from platform_private.system_actor_capability_grants
  where actor_key='mizizi' and capability_key='admit_recording_isrc_knowledge'
   and not (scope ? 'research_grant_id') and status='active' and valid_from<=clock_timestamp() and expires_at>clock_timestamp();
 end if;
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
end $function$;

CREATE OR REPLACE FUNCTION mizizi_private.issue_recording_duration_grant_v1(p_job uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare a jsonb; g platform_private.system_actor_capability_grants%rowtype;
 n integer; plan jsonb; targets jsonb; fp text; tfp text; sfp text; key text; gid uuid; t timestamptz;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then raise exception 'Restricted worker session required' using errcode='42501'; end if;
 a:=mizizi_private.recording_duration_assessment_v1(p_job);
 if a is null then return null; end if;
 perform mizizi_private.assert_registry_admission_not_held_v1('registry.recording.duration.admit',1);
 if mizizi_private.recording_research_grant_job_v1(p_job,true) then
  gid:=mizizi_private.recording_scoped_capability_v1(p_job,'admit_recording_duration_knowledge','registry.recording.duration.admit','duration');
  if gid is null then return null; end if;
  select * into strict g from platform_private.system_actor_capability_grants where id=gid;
 else
 select count(*) into n from platform_private.system_actor_capability_grants
  where actor_key='mizizi' and capability_key='admit_recording_duration_knowledge'
   and not (scope ? 'research_grant_id') and status='active' and valid_from<=clock_timestamp() and expires_at>clock_timestamp();
 if n=0 then return null; end if;
 if n<>1 then raise exception 'Ambiguous standing authority' using errcode='42501'; end if;
 select * into strict g from platform_private.system_actor_capability_grants
  where actor_key='mizizi' and capability_key='admit_recording_duration_knowledge'
   and not (scope ? 'research_grant_id') and status='active' and valid_from<=clock_timestamp() and expires_at>clock_timestamp();
 end if;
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
end $function$;


-- Reconstruct the current, approved target after the research job has completed.
create function mizizi_private.recording_enrichment_subject_v1(p_job uuid,p_policy text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare b record; d platform_private.charts2_recording_determination_events_v1%rowtype;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception 'Restricted worker session required' using errcode='42501'; end if;
 if not mizizi_private.recording_research_grant_job_v1(p_job,true) then return null; end if;
 select j.resource_id,c.workspace_id,c.revision,c.subject_id,g.policy_sha,g.id grant_id,g.dimensions
 into b from mizizi_private.recording_research_grant_jobs_v1 x
 join mizizi_private.recording_research_grants_v1 g on g.id=x.grant_id
 join platform_private.jobs j on j.id=x.job_id and j.status='succeeded' and j.locked_by is null
 join mizizi_private.cases c on c.id=j.resource_id and c.subject_id=x.recording_id
 where x.job_id=p_job and c.subject_type='recording' and c.claim_family_key='recording_research'
 and c.case_state in ('open','in_progress') and c.current_stage='research'
 and c.revision::text=j.input_payload->>'expected_case_revision'
 and j.command_type='mizizi.case_research_v1' and j.job_type='mizizi.case_research_v1'
 and exists(select 1 from mizizi_private.workspaces w where w.id=c.workspace_id
  and w.status='active' and w.workspace_key='wakilisha-internal')
 and exists(select 1 from platform_private.command_receipts r where r.id=j.command_receipt_id
  and r.resource_id=c.id and r.status='succeeded' and r.command_type=j.command_type);
 if not found then return null; end if;
 if p_policy is null or octet_length(p_policy)>1048576 or
  encode(extensions.digest(p_policy,'sha256'),'hex') is distinct from b.policy_sha then
  raise exception 'Research policy binding failed' using errcode='42501'; end if;
 select * into d from platform_private.charts2_current_determinations_v1() x
 where x.recording_id=b.subject_id and x.state='confirmed';
 if not found or not mizizi_private.recording_research_grant_reason_v1(
  (select j.input_payload->>'reason' from platform_private.jobs j where j.id=p_job),
  d.recording_id,d.id,d.revision) then return null; end if;
 return jsonb_build_object('recordingId',d.recording_id,'caseId',b.resource_id,'workspaceId',b.workspace_id,
  'caseRevision',b.revision,'determinationEventId',d.id,'determinationRevision',d.revision,
  'policySha',b.policy_sha,'grantId',b.grant_id,'dimensions',to_jsonb(b.dimensions),
  'assertions',d.assertions,'trackId',d.canonical_track_id,
  'title',(select x->>'value' from jsonb_array_elements(d.assertions) x where x->>'field'='title' limit 1),
  'artist',(select x->>'value' from jsonb_array_elements(d.assertions) x where x->>'field'='artist_display' limit 1),
  'registry',(select jsonb_strip_nulls(jsonb_build_object('isrc',t.isrc)) from public.registry_tracks t
    where t.id=d.canonical_track_id and t.status='active'));
end $$;

-- Facts are admitted at field level. Availability is provider-specific and never
-- grants display, download or playback rights. Source groups come from the bound policy.
create function mizizi_private.recording_enrichment_assessment_v1(p_job uuid,p_policy text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb; policy jsonb; did uuid; a jsonb; facts jsonb; conflicts jsonb;
begin
 s:=mizizi_private.recording_enrichment_subject_v1(p_job,p_policy);
 if s is null then return null; end if;
 policy:=p_policy::jsonb;
 if jsonb_typeof(policy->'isrcEvidenceRules') is distinct from 'array' then return null; end if;
 select e.id,e.claim_payload->'assessment' into did,a
 from platform_private.registry_evidence_assertions e
 join platform_private.registry_mutation_operations o on o.id::text=e.claim_payload->>'operation_id'
  and o.status='succeeded' and o.verifier_status='passed' and o.result_payload->>'decision_id'=e.id::text
 where e.subject_type='recording' and e.subject_id=(s->>'recordingId')::uuid
 and e.claim_key='registry.recording.isrc.admission'
 and e.claim_payload#>>'{assessment,case_id}'=s->>'caseId'
 and e.claim_payload#>>'{assessment,research_policy_sha}'=s->>'policySha'
 order by e.created_at desc,e.id desc limit 1;
 if did is null or not mizizi_private.recording_isrc_decision_current_v1(s,did) then return null; end if;
 -- A matching ISRC and exact chart identity are required for every contributing receipt.
 with rules as (
  select r->>'sourceRef' ref,r->>'provider' provider,r->>'originGroup' origin,r->>'sourceClass' class
  from jsonb_array_elements(policy->'isrcEvidenceRules') r
 ), eligible as (
  select e.id,e.assertion_fingerprint,e.claim_payload->'observation' obs,
   e.claim_payload->>'provider' provider,r.origin,e.source_kind,e.source_ref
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
  where r.class in ('primary_authority','independent_reporting')
   and e.claim_key='registry.recording.research' and e.recorded_by_principal_key='system:mizizi'
   and e.claim_payload->>'case_revision'=s->>'caseRevision'
   and upper(btrim(e.claim_payload#>>'{observation,isrc}'))=a->>'isrc'
   and lower(regexp_replace(btrim(e.claim_payload#>>'{observation,title}'),'[[:space:]]+',' ','g'))
       =lower(regexp_replace(btrim(s->>'title'),'[[:space:]]+',' ','g'))
   and lower(regexp_replace(btrim(e.claim_payload#>>'{observation,artist}'),'[[:space:]]+',' ','g'))
       =lower(regexp_replace(btrim(s->>'artist'),'[[:space:]]+',' ','g'))
   and coalesce(r.origin,'') ~ '^[A-Za-z0-9:_-]{4,128}$'
   and not exists(select 1 from platform_private.registry_evidence_assertions v
    where v.subject_type='recording' and v.subject_id=(s->>'recordingId')::uuid
    and v.claim_key='registry.recording.evidence_legitimacy'
    and v.claim_payload->>'evidence_id'=e.id::text and v.claim_payload->>'decision'='reject_evidence')
 ), field_map(dim,k) as (values
  ('identity','title'),('identity','artist'),('release','releaseTitle'),('release','releaseDate'),
  ('release','releaseType'),('release','releaseUpc'),('release','trackNumber'),('release','discNumber'),
  ('release','label'),('release','distributor'),('credits','credit'),('credits','composer'),
  ('credits','lyricist'),('credits','producer'),('credits','performer'),
  ('artwork','artworkAvailable'),('artwork','artworkRef'),('preview','previewAvailable'),
  ('preview','previewRef'),('destination','destinationAvailable')
 ), vals as (
  select m.dim,m.k,e.id,e.assertion_fingerprint,e.origin,e.provider,e.source_kind,e.obs->m.k val,
   e.obs->>'releaseTitle' release_title
  from eligible e cross join field_map m
  where (s->'dimensions') ? m.dim and e.obs ? m.k
   and e.obs->m.k <> 'null'::jsonb
   and (jsonb_typeof(e.obs->m.k)='boolean' or
    (jsonb_typeof(e.obs->m.k)='string' and length(btrim(e.obs->>m.k)) between 1 and 500) or
    (m.k in ('trackNumber','discNumber') and e.obs->>m.k ~ '^[1-9][0-9]{0,3}$'))
   and (m.k not in ('artworkRef','previewRef') or
    mizizi_private.recording_research_media_ref_v1(e.provider,m.k,e.obs->>m.k))
   and (m.k<>'releaseDate' or e.obs->>m.k ~ '^[0-9]{4}(-[0-9]{2}(-[0-9]{2})?)?$')
   and (m.k<>'releaseUpc' or e.obs->>m.k ~ '^[0-9]{8,14}$')
 ), grouped as (
  select dim,k,case when dim in ('artwork','preview','destination') then provider else '' end provider,
   count(distinct lower(btrim(val#>>'{}'))) variants,count(distinct origin) origins,
   (array_agg(val order by id))[1] val,
   jsonb_agg(jsonb_build_object('id',id,'fingerprint',assertion_fingerprint) order by id) evidence
  from vals where (dim not in ('artwork','preview','destination') or source_kind='provider_api')
   and (dim<>'release' or k='releaseTitle' or nullif(btrim(release_title),'') is not null)
  group by dim,k,case when dim in ('artwork','preview','destination') then provider else '' end
 ), release_conflict as (
  select count(distinct lower(btrim(release_title)))>1 bad from vals
  where dim='release' and nullif(btrim(release_title),'') is not null
 ), accepted as (
  select * from grouped where variants=1 and
   (origins>=2 or (dim in ('artwork','preview','destination') and provider<>''))
   and (dim<>'release' or not (select bad from release_conflict))
 ), per_field as (
  select dim,k,case when dim in ('artwork','preview','destination') then
   jsonb_build_object('providers',jsonb_object_agg(provider,jsonb_build_object('value',val,'evidence',evidence)))
   else (jsonb_agg(jsonb_build_object('value',val,'evidence',evidence) order by provider)->0) end fact
  from accepted group by dim,k
 ), dim_facts as (
  select dim,jsonb_object_agg(k,fact) fields from per_field group by dim
 )
 select coalesce((select jsonb_object_agg(dim,fields) from dim_facts),'{}'::jsonb),
  coalesce((select jsonb_agg(dim order by dim) from (
   select distinct dim from grouped where variants>1
   union select 'release' where (select bad from release_conflict)
  ) z),'[]'::jsonb)
 into facts,conflicts;
 -- Registry linkage is authoritative only when the current determination already
 -- points to an active Track with the same ISRC. No title-only link is created.
 if (s->'dimensions') ? 'registry' and s->>'trackId' is not null and
   upper(btrim(s#>>'{registry,isrc}'))=a->>'isrc' then
  facts:=facts||jsonb_build_object('registry',jsonb_build_object('trackId',
   jsonb_build_object('value',s->'trackId','isrcDecisionId',did)));
 end if;
 if facts='{}'::jsonb and conflicts='[]'::jsonb then return null; end if;
 return jsonb_build_object('contract','mizizi.recording_enrichment_assessment.v1',
  'ruleset','recording-enrichment-corroborated-v1','recording_id',s->>'recordingId',
  'case_id',s->>'caseId','workspace_id',s->>'workspaceId','grant_id',s->>'grantId',
  'determination_id',s->>'determinationEventId','determination_revision',s->'determinationRevision',
  'case_revision',s->'caseRevision','research_policy_sha',s->>'policySha','isrc_decision_id',did,
  'facts',facts,'conflicting_dimensions',conflicts);
end $$;

CREATE OR REPLACE FUNCTION mizizi_private.issue_recording_enrichment_grant_v1(p_job uuid,p_policy text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare a jsonb; g platform_private.system_actor_capability_grants%rowtype;
 n integer; plan jsonb; targets jsonb; fp text; tfp text; sfp text; key text; gid uuid; t timestamptz;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then raise exception 'Restricted worker session required' using errcode='42501'; end if;
 a:=mizizi_private.recording_enrichment_assessment_v1(p_job,p_policy);
 if a is null or a->'facts'='{}'::jsonb then return null; end if;
 perform mizizi_private.assert_registry_admission_not_held_v1('registry.recording.enrichment.admit',1);
 gid:=mizizi_private.recording_scoped_capability_v1(p_job,'admit_recording_enrichment_knowledge',
  'registry.recording.enrichment.admit','identity');
 if gid is null then return null; end if;
 select * into strict g from platform_private.system_actor_capability_grants where id=gid;
 if not (g.scope @> '{"operation_key":"registry.recording.enrichment.admit","operation_version":1,"subject_type":"recording","max_rows":1}'::jsonb)
  or not exists (select 1 from platform_private.registry_operation_types o
   where o.operation_key='registry.recording.enrichment.admit' and o.operation_version=1
    and o.capability_key='admit_recording_enrichment_knowledge' and o.enabled
    and o.allowed_subject_types=array['recording'] and o.requires_existing_target
    and o.max_targets=1 and o.max_rows_ceiling=1 and o.max_grant_ttl_seconds=300
    and not o.requires_human_approval and o.requires_verifier)
 then raise exception 'Invalid recording ISRC authority' using errcode='42501'; end if;
 sfp:=platform_private.registry_subject_state_fingerprint('recording',(a->>'recording_id')::uuid);
 if sfp is null then raise exception 'Missing Recording state' using errcode='55000'; end if;
 plan:=jsonb_build_object('operation_key','registry.recording.enrichment.admit','operation_version',1,
  'assessment',a,'standing_grant_id',g.id,'expected_state_fingerprint',sfp,'policy_ruleset_version','recording-enrichment-corroborated-v1');
 fp:=platform_private.registry_plan_fingerprint(plan);
 targets:=jsonb_build_array(jsonb_build_object('subject_type','recording','subject_id',a->>'recording_id',
  'expected_state_fingerprint',sfp));
 tfp:=encode(extensions.digest(targets::text,'sha256'),'hex');
 key:='recording-enrichment:'||encode(extensions.digest(plan::text,'sha256'),'hex');
 perform pg_advisory_xact_lock(hashtextextended(key,0));
 select id into gid from platform_private.registry_execution_grants where actor_key='mizizi'
  and operation_key='registry.recording.enrichment.admit' and operation_version=1 and idempotency_key=key;
 if found then return gid; end if;
 t:=clock_timestamp();
 insert into platform_private.registry_execution_grants(actor_key,capability_key,system_actor_capability_grant_id,
  operation_key,operation_version,plan_payload,plan_fingerprint,target_set_fingerprint,max_rows,idempotency_key,
  status,issued_by_principal_key,policy_ruleset_version,issued_at,expires_at)
 values('mizizi','admit_recording_enrichment_knowledge',g.id,'registry.recording.enrichment.admit',1,plan,fp,tfp,1,key,
  'active','policy:recording-enrichment-corroborated-v1','recording-enrichment-corroborated-v1',t,
  least(t+interval '300 seconds',g.expires_at))
 returning id into gid;
 insert into platform_private.registry_execution_grant_targets(execution_grant_id,subject_type,subject_id,expected_state_fingerprint)
 values(gid,'recording',(a->>'recording_id')::uuid,sfp);
 if platform_private.registry_execution_target_set_fingerprint(gid) is distinct from tfp then
  raise exception 'Target fingerprint mismatch' using errcode='23514'; end if;
 return gid;
end $function$;

CREATE OR REPLACE FUNCTION mizizi_private.execute_recording_enrichment_grant_v1(p_job uuid,p_grant uuid,p_policy text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare b record; g platform_private.registry_execution_grants%rowtype; a jsonb; claim jsonb;
 fp text; eid uuid; previous uuid;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then raise exception 'Restricted worker session required' using errcode='42501'; end if;
 a:=mizizi_private.recording_enrichment_assessment_v1(p_job,p_policy);
 select * into strict g from platform_private.registry_execution_grants where id=p_grant;
 if a is null or g.actor_key<>'mizizi' or g.operation_key<>'registry.recording.enrichment.admit'
  or g.operation_version<>1 or g.capability_key<>'admit_recording_enrichment_knowledge'
  or g.policy_ruleset_version<>'recording-enrichment-corroborated-v1'
  or g.status not in ('active','consumed')
  or not platform_private.registry_execution_grant_has_current_authority(g.id)
  or g.plan_payload->'assessment' is distinct from a
  or g.plan_payload->>'standing_grant_id' is distinct from g.system_actor_capability_grant_id::text
  or not exists(select 1 from platform_private.system_actor_capability_grants c
    where c.id=g.system_actor_capability_grant_id and c.actor_key='mizizi'
     and c.capability_key=g.capability_key
     and c.scope @> '{"operation_key":"registry.recording.enrichment.admit","operation_version":1,"subject_type":"recording","max_rows":1}'::jsonb)
 then raise exception 'Recording enrichment grant mismatch' using errcode='42501'; end if;
 perform mizizi_private.assert_registry_admission_not_held_v1('registry.recording.enrichment.admit',1);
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
 claim:=jsonb_build_object('contract','mizizi.recording_enrichment_admission.v1','operation_id',b.operation_id,
  'grant_id',g.id,'assessment',a);
 fp:=encode(extensions.digest(claim::text,'sha256'),'hex');
 insert into platform_private.registry_evidence_assertions(subject_type,subject_id,claim_key,claim_payload,
  trust_class,source_kind,source_ref,source_payload_fingerprint,observed_at,recorded_by_principal_key,
  assertion_fingerprint,originator_ref,upstream_source_ref,lineage_key,verification_method,source_use_basis,source_use_detail)
 values('recording',(a->>'recording_id')::uuid,'registry.recording.enrichment.admission',claim,'INTERNAL_FACT',
  'policy_assessment','mizizi:policy:recording-enrichment-corroborated-v1',fp,clock_timestamp(),'system:mizizi',
  fp,'policy:recording-enrichment-corroborated-v1','mizizi:execution:'||g.id,'mizizi:recording:'||(a->>'recording_id'),
  'recording_enrichment_policy_v1','derived_knowledge','Policy-bound private factual admission; no display or playback authority.')
 returning id into eid;
 insert into mizizi_private.case_receipt_links(workspace_id,case_id,relation_type,authority_schema,
  authority_object_type,authority_id,authority_fingerprint,linked_by_actor_key,link_reason)
 values((a->>'workspace_id')::uuid,(a->>'case_id')::uuid,'evidence','platform_private',
  'registry_evidence_assertions',eid,fp,'system:mizizi','Governed private Recording enrichment admission.');
 update platform_private.registry_mutation_operations set affected_rows=1 where id=b.operation_id;
 perform mizizi_private.verify_recording_enrichment_admission_v1(p_job,b.operation_id,eid,p_policy);
 update platform_private.registry_mutation_operations set status='succeeded',verifier_status='passed',
  result_payload=jsonb_build_object('decision_id',eid,'decision_fingerprint',fp),completed_at=clock_timestamp(),
  updated_at=clock_timestamp() where id=b.operation_id;
 return eid;
end $function$;

CREATE OR REPLACE FUNCTION mizizi_private.verify_recording_enrichment_admission_v1(p_job uuid,p_operation uuid,p_decision uuid,p_policy text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare op platform_private.registry_mutation_operations%rowtype;
 g platform_private.registry_execution_grants%rowtype;
 e platform_private.registry_evidence_assertions%rowtype; a jsonb;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then raise exception 'Restricted worker session required' using errcode='42501'; end if;
 select * into strict op from platform_private.registry_mutation_operations where id=p_operation;
 select * into strict g from platform_private.registry_execution_grants where id=op.execution_grant_id;
 select * into strict e from platform_private.registry_evidence_assertions where id=p_decision;
 a:=mizizi_private.recording_enrichment_assessment_v1(p_job,p_policy);
 if a is null or g.plan_payload->'assessment' is distinct from a
  or g.actor_key<>'mizizi' or g.operation_key<>'registry.recording.enrichment.admit'
  or g.operation_version<>1 or g.capability_key<>'admit_recording_enrichment_knowledge'
  or not platform_private.registry_execution_grant_has_current_authority(g.id)
  or op.status<>'executing' or op.affected_rows<>1
  or e.subject_type<>'recording' or e.subject_id::text<>a->>'recording_id'
  or e.claim_key<>'registry.recording.enrichment.admission' or e.trust_class<>'INTERNAL_FACT'
  or e.claim_payload->>'operation_id' is distinct from op.id::text
  or e.claim_payload->>'grant_id' is distinct from g.id::text
  or e.claim_payload->'assessment' is distinct from a
  or e.recorded_by_principal_key<>'system:mizizi'
  or not exists(select 1 from platform_private.registry_execution_grant_targets t
    where t.execution_grant_id=g.id and t.subject_type='recording'
     and t.subject_id=e.subject_id
     and t.expected_state_fingerprint=platform_private.registry_subject_state_fingerprint('recording',e.subject_id))
 then raise exception 'Recording enrichment verification failed' using errcode='23514'; end if;
end $function$;

create function mizizi_private.admit_recording_enrichment_job_v1(p_job uuid,p_policy text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare gid uuid; eid uuid;
begin
 gid:=mizizi_private.issue_recording_enrichment_grant_v1(p_job,p_policy);
 if gid is null then return null; end if;
 eid:=mizizi_private.execute_recording_enrichment_grant_v1(p_job,gid,p_policy);
 if eid is null then raise exception 'Enrichment admission unconfirmed'; end if;
 return eid;
end $$;

create function mizizi_private.admit_recording_grant_enrichment_v1(p_grant uuid,p_policy text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare x record; gid uuid; eid uuid; base jsonb; s jsonb; a jsonb; dims text[];
 dim text; keys text[]; discovered boolean; contested boolean; applied boolean;
 report jsonb:='{}'; cell jsonb; oldcell jsonb; n integer:=0;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception 'Restricted worker session required' using errcode='42501'; end if;
 if not mizizi_private.recording_research_grant_active_v1(p_grant) then
  raise exception 'Research grant inactive' using errcode='55000'; end if;
 base:=mizizi_private.admit_recording_research_grant_knowledge_v1(p_grant);
 select dimensions into strict dims from mizizi_private.recording_research_grants_v1 where id=p_grant;
 foreach dim in array dims loop
  report:=report||jsonb_build_object(dim,jsonb_build_object('discovered',0,'automaticallyApplied',0,
   'awaitingReview',0,'conflicting',0,'unavailable',0));
 end loop;
 for x in select b.job_id from mizizi_private.recording_research_grant_jobs_v1 b
  join platform_private.jobs j on j.id=b.job_id and j.status='succeeded'
  where b.grant_id=p_grant order by b.job_id loop
  s:=mizizi_private.recording_enrichment_subject_v1(x.job_id,p_policy);
  a:=mizizi_private.recording_enrichment_assessment_v1(x.job_id,p_policy);
  select e.id into eid from platform_private.registry_evidence_assertions e
  join platform_private.registry_mutation_operations o on o.id::text=e.claim_payload->>'operation_id'
   and o.status='succeeded' and o.verifier_status='passed' and o.result_payload->>'decision_id'=e.id::text
  where e.subject_type='recording' and e.subject_id=(s->>'recordingId')::uuid
   and e.claim_key='registry.recording.enrichment.admission'
   and e.claim_payload#>>'{assessment,grant_id}'=p_grant::text
   and e.claim_payload->'assessment'=a order by e.created_at desc,e.id desc limit 1;
  if eid is not null then n:=n+1; end if;
  foreach dim in array dims loop
   keys:=case dim when 'identity' then array['title','artist'] when 'isrc' then array['isrc']
    when 'registry' then array[]::text[] when 'release' then array['releaseTitle','releaseDate','releaseType','releaseUpc','trackNumber','discNumber','label','distributor']
    when 'duration' then array['durationMs'] when 'artwork' then array['artworkAvailable','artworkRef']
    when 'credits' then array['credit','composer','lyricist','producer','performer']
    when 'preview' then array['previewAvailable','previewRef'] when 'destination' then array['destinationAvailable'] else array[]::text[] end;
   select exists(select 1 from mizizi_private.recording_research_receipts_v1(s) e
     where (e.claim_payload->'observation') ?| keys) into discovered;
   if dim='registry' then discovered:=s->>'trackId' is not null; end if;
   select exists(select 1 from mizizi_private.recording_research_receipts_v1(s) e
    where e.claim_payload->>'standing'='conflict' and (e.claim_payload->'observation') ?| keys)
    into contested;
   if dim not in ('registry','artwork','preview','destination','credits','duration') then
    contested:=contested or exists(select 1 from unnest(keys) k
     join mizizi_private.recording_research_receipts_v1(s) e on (e.claim_payload->'observation') ? k
     where e.claim_payload->>'standing' in ('candidate','conflict')
     group by k having count(distinct lower(btrim(e.claim_payload->'observation'->>k)))>1);
   end if;
   contested:=contested or coalesce((a->'conflicting_dimensions') ? dim,false);
   applied:=eid is not null and coalesce((a->'facts') ? dim,false);
   if dim in ('isrc','duration') then
    select exists(select 1 from platform_private.registry_evidence_assertions e
     join platform_private.registry_mutation_operations o on o.id::text=e.claim_payload->>'operation_id'
      and o.status='succeeded' and o.verifier_status='passed' and o.result_payload->>'decision_id'=e.id::text
     where e.subject_type='recording' and e.subject_id=(s->>'recordingId')::uuid
      and e.claim_key='registry.recording.'||dim||'.admission'
      and e.claim_payload#>>'{assessment,case_id}'=s->>'caseId'
      and e.claim_payload#>>'{assessment,determination_id}'=s->>'determinationEventId'
      and e.claim_payload#>>'{assessment,research_policy_sha}'=s->>'policySha') into applied;
   end if;
   -- Conflicts take precedence over a partial admission in the summary.
   oldcell:=report->dim; cell:=oldcell;
   if discovered then cell:=jsonb_set(cell,'{discovered}',to_jsonb((cell->>'discovered')::int+1)); end if;
   if s is null then cell:=jsonb_set(cell,'{awaitingReview}',to_jsonb((cell->>'awaitingReview')::int+1));
   elsif contested then cell:=jsonb_set(cell,'{conflicting}',to_jsonb((cell->>'conflicting')::int+1));
   elsif applied then cell:=jsonb_set(cell,'{automaticallyApplied}',to_jsonb((cell->>'automaticallyApplied')::int+1));
   elsif discovered then cell:=jsonb_set(cell,'{awaitingReview}',to_jsonb((cell->>'awaitingReview')::int+1));
   else cell:=jsonb_set(cell,'{unavailable}',to_jsonb((cell->>'unavailable')::int+1)); end if;
   report:=jsonb_set(report,array[dim],cell);
  end loop;
 end loop;
 base:=base||jsonb_build_object('enrichmentDecisions',n,'outcomes',report);
 update mizizi_private.recording_research_grant_requests_v1 set knowledge_result=base,knowledge_at=clock_timestamp()
 where grant_id=p_grant;
 return base;
end $$;

revoke all on function mizizi_private.recording_scoped_capability_v1(uuid,text,text,text),
 mizizi_private.recording_enrichment_subject_v1(uuid,text),
 mizizi_private.recording_enrichment_assessment_v1(uuid,text),
 mizizi_private.issue_recording_enrichment_grant_v1(uuid,text),
 mizizi_private.execute_recording_enrichment_grant_v1(uuid,uuid,text),
 mizizi_private.verify_recording_enrichment_admission_v1(uuid,uuid,uuid,text),
 mizizi_private.admit_recording_grant_enrichment_v1(uuid,text),
 mizizi_private.admit_recording_enrichment_job_v1(uuid,text)
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.admit_recording_grant_enrichment_v1(uuid,text)
 to mizizi_worker_a,mizizi_worker_b;

grant execute on function mizizi_private.admit_recording_enrichment_job_v1(uuid,text) to mizizi_worker_a,mizizi_worker_b;
