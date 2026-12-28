-- Disposable PostgreSQL only. Always rollback all fixture writes.
\set ON_ERROR_STOP on
select id as workspace_id from mizizi_private.workspaces
where workspace_key='wakilisha-internal' and status='active'
\gset
\set recording_id '8bc40000-0000-4000-8000-000000000001'
\set event_id '8bc40000-0000-4000-8000-000000000002'
begin;

insert into platform_private.charts2_recording_determination_events_v1 (
  id,recording_id,revision,previous_event_id,request_id,request_sha256,
  actor_id,canonical_track_id,state,appearances,assertions,review_note,evidence_url
) values (
  :'event_id'::uuid,:'recording_id'::uuid,1,null,
  '8bc40000-0000-4000-8000-000000000003'::uuid,repeat('a',64),
  '8bc40000-0000-4000-8000-000000000004'::uuid,null,
  'confirmed',
  '[{"rank":1,"receipt_id":"8bc40000-0000-4000-8000-000000000005","source_key":"apple_ke","provider_key":"apple_music","provider_track_id":"1846452662","reuse":false}]'::jsonb,
  '[{"field":"title","value":"Disposable Fixture"},{"field":"artist_display","value":"Fixture Artist"}]'::jsonb,
  'Disposable fixture establishes a confirmed Recording without canonical Track admission.',
  'https://example.test/disposable-recording'
);

set session authorization mizizi_executor;

select mizizi_private.read_recording_research_lead_v1(
  :'workspace_id'::uuid,:'recording_id'::uuid,:'event_id'::uuid,1
) as confirmed_lead
\gset

select mizizi_private.open_recording_research_case_v1(
  :'workspace_id'::uuid,:'recording_id'::uuid,:'event_id'::uuid,
  1,'charts.recording_research.v1'
) as case_id
\gset

select mizizi_private.record_recording_research_evidence_v1(
  :'workspace_id'::uuid,:'case_id'::uuid,1,
  :'recording_id'::uuid,:'event_id'::uuid,1,
  'registry.recording.identity',
  '{"title":"Disposable Fixture","artist":"Fixture Artist"}'::jsonb,
  'apple_music','1846452662','KE',
  'apple_music:catalog:ke:songs:1846452662',repeat('b',64),
  '2026-12-17 10:00:00+00'::timestamptz,
  'apple_music:catalog:ke:songs:1846452662',
  'documented_contract',
  'Disposable evidence-use fixture, not a public media licence.',
  'disposable-confirmed-object-fixture'
) as evidence_id
\gset

select mizizi_private.record_recording_research_evidence_v1(
  :'workspace_id'::uuid,:'case_id'::uuid,1,
  :'recording_id'::uuid,:'event_id'::uuid,1,
  'registry.recording.identity',
  '{"title":"Disposable Fixture","artist":"Fixture Artist"}'::jsonb,
  'apple_music','1846452662','KE',
  'apple_music:catalog:ke:songs:1846452662',repeat('b',64),
  '2026-12-17 10:00:00+00'::timestamptz,
  'apple_music:catalog:ke:songs:1846452662',
  'documented_contract',
  'Disposable evidence-use fixture, not a public media licence.',
  'disposable-confirmed-object-fixture'
) as replay_evidence_id
\gset

select set_config('wk.workspace_id', :'workspace_id', true),
       set_config('wk.recording_id', :'recording_id', true),
       set_config('wk.event_id', :'event_id', true),
       set_config('wk.case_id', :'case_id', true),
       set_config('wk.evidence_id', :'evidence_id', true),
       set_config('wk.replay_evidence_id', :'replay_evidence_id', true);

do $negative$
begin
  if current_setting('wk.evidence_id') is distinct from current_setting('wk.replay_evidence_id') then
    raise exception 'Recording evidence replay created a second assertion';
  end if;
end
$negative$;

-- Wrong case revision must reject even when evidence matches exactly.
do $negative$
begin
  perform mizizi_private.record_recording_research_evidence_v1(
    current_setting('wk.workspace_id')::uuid,current_setting('wk.case_id')::uuid,2,
    current_setting('wk.recording_id')::uuid,current_setting('wk.event_id')::uuid,1,
    'registry.recording.identity','{"title":"Stale"}'::jsonb,
    'apple_music','1846452662','KE',
    'apple_music:catalog:ke:songs:1846452662',repeat('b',64),
    '2026-12-17 10:00:00+00'::timestamptz,
    'apple_music:catalog:ke:songs:1846452662',
    'documented_contract',
    'Disposable evidence-use fixture, not a public media licence.',
    'disposable-confirmed-object-fixture'
  );
  raise exception 'Stale case revision was wrongly admitted';
exception when sqlstate '55000' then
  raise notice 'WK_RECORDING_STALE_CASE_REJECTED=PASS';
end
$negative$;


-- A real Recording cannot acquire a different song merely because a JIT
-- caller supplies a plausible-looking Apple identifier.
do $negative$
begin
  perform mizizi_private.record_recording_research_evidence_v1(
    current_setting('wk.workspace_id')::uuid,current_setting('wk.case_id')::uuid,1,
    current_setting('wk.recording_id')::uuid,current_setting('wk.event_id')::uuid,1,
    'registry.recording.identity','{"title":"Unrelated Song"}'::jsonb,
    'apple_music','9999999999','KE',
    'apple_music:catalog:ke:songs:9999999999',repeat('e',64),
    '2026-12-17 10:00:00+00'::timestamptz,
    'apple_music:catalog:ke:songs:9999999999',
    'documented_contract',
    'Disposable evidence-use fixture, not a public media licence.',
    'disposable-confirmed-object-fixture'
  );
  raise exception 'Unrelated Apple object was incorrectly admitted';
exception when sqlstate '55000' then
  raise notice 'WK_RECORDING_UNRELATED_PROVIDER_REJECTED=PASS';
end
$negative$;

reset session authorization;

do $positive$
declare
  v_count integer;
begin
  select count(*) into v_count
    from mizizi_private.case_receipt_links l
    join platform_private.registry_evidence_assertions e
      on e.id=l.authority_id
   where l.case_id=current_setting('wk.case_id')::uuid
     and l.workspace_id=current_setting('wk.workspace_id')::uuid
     and l.authority_fingerprint=e.assertion_fingerprint
     and e.subject_type='recording'
     and e.subject_id=current_setting('wk.recording_id')::uuid
     and e.claim_payload->>'publication_state'='held'
     and e.claim_payload->>'playback_state'='not_authorized';
  if v_count<>1 then
    raise exception 'Expected one private immutable Recording evidence receipt, got %',v_count;
  end if;
  if has_function_privilege('anon',
      'mizizi_private.record_recording_research_evidence_v1(uuid,uuid,integer,uuid,uuid,integer,text,jsonb,text,text,text,text,text,timestamptz,text,text,text,text)',
      'EXECUTE')
     or has_function_privilege('authenticated',
      'mizizi_private.record_recording_research_evidence_v1(uuid,uuid,integer,uuid,uuid,integer,text,jsonb,text,text,text,text,text,timestamptz,text,text,text,text)',
      'EXECUTE')
     or has_function_privilege('service_role',
      'mizizi_private.record_recording_research_evidence_v1(uuid,uuid,integer,uuid,uuid,integer,text,jsonb,text,text,text,text,text,timestamptz,text,text,text,text)',
      'EXECUTE') then
    raise exception 'Private MIZIZI evidence writer callable outside JIT executor';
  end if;
  raise notice 'WK_RECORDING_EVIDENCE_RECEIPT=PASS';
  raise notice 'WK_RECORDING_PRIVATE_ACL=PASS';
end
$positive$;

-- A later revocation disqualifies any further reuse, even on the same case.
insert into platform_private.charts2_recording_determination_events_v1 (
  recording_id,revision,previous_event_id,request_id,request_sha256,
  actor_id,canonical_track_id,state,appearances,assertions,review_note,evidence_url
) values (
  :'recording_id'::uuid,2,:'event_id'::uuid,
  '8bc40000-0000-4000-8000-000000000006'::uuid,repeat('c',64),
  '8bc40000-0000-4000-8000-000000000004'::uuid,null,
  'revoked','[]'::jsonb,'[]'::jsonb,
  'Disposable fixture revokes the originally confirmed Recording determination for test.',
  'https://example.test/disposable-revocation'
);

set session authorization mizizi_executor;
do $negative$
begin
  perform mizizi_private.record_recording_research_evidence_v1(
    current_setting('wk.workspace_id')::uuid,current_setting('wk.case_id')::uuid,1,
    current_setting('wk.recording_id')::uuid,current_setting('wk.event_id')::uuid,1,
    'registry.recording.release','{"release":"Revoked"}'::jsonb,
    'apple_music','1846452662','KE',
    'apple_music:catalog:ke:songs:1846452662',repeat('d',64),
    '2026-12-17 10:00:00+00'::timestamptz,
    'apple_music:catalog:ke:songs:1846452662',
    'documented_contract',
    'Disposable evidence-use fixture, not a public media licence.',
    'disposable-confirmed-object-fixture'
  );
  raise exception 'Revoked determination was wrongly admitted';
exception when sqlstate '55000' then
  raise notice 'WK_RECORDING_REVOKED_DETERMINATION_REJECTED=PASS';
end
$negative$;

do $negative$
begin
  perform mizizi_private.read_recording_research_lead_v1(
    current_setting('wk.workspace_id')::uuid,
    current_setting('wk.recording_id')::uuid,
    current_setting('wk.event_id')::uuid,1
  );
  raise exception 'Revoked Recording lead remained readable';
exception when sqlstate '55000' then
  raise notice 'WK_RECORDING_REVOKED_LEAD_REJECTED=PASS';
end
$negative$;
reset session authorization;
rollback;
\echo WK_RECORDING_DISPOSABLE_ROLLBACK=PASS

-- Private factual research retention and media-authority rejection.
begin;

insert into platform_private.charts2_recording_determination_events_v1 (
  id, recording_id, revision, previous_event_id,
  request_id, request_sha256, actor_id, canonical_track_id,
  state, appearances, assertions, review_note, evidence_url
) values (
  '8bc50000-0000-4000-8000-000000000002',
  '8bc50000-0000-4000-8000-000000000001',
  1, null,
  '8bc50000-0000-4000-8000-000000000003',
  repeat('c',64),
  '8bc50000-0000-4000-8000-000000000004',
  null, 'confirmed',
  '[{"rank":1,"receipt_id":"8bc50000-0000-4000-8000-000000000005","source_key":"apple_ke","provider_key":"apple_music","provider_track_id":"1846452662","reuse":false}]'::jsonb,
  '[{"field":"title","value":"Finale"},{"field":"artist_display","value":"Bien & Alikiba"}]'::jsonb,
  'Disposable factual research retention fixture.',
  'https://example.test/recording-research-observation'
);

select id as research_workspace
from mizizi_private.workspaces
where workspace_key='wakilisha-internal'
and status='active'
\gset

set session authorization mizizi_executor;

select mizizi_private.open_recording_research_case_v1(
  :'research_workspace'::uuid,
  '8bc50000-0000-4000-8000-000000000001'::uuid,
  '8bc50000-0000-4000-8000-000000000002'::uuid,
  1,
  'charts.recording_research.v1'
) as research_case
\gset

select set_config(
  'wk.acceptance.research_workspace',
  :'research_workspace',
  true
);

select set_config(
  'wk.acceptance.research_case',
  :'research_case',
  true
);

select mizizi_private.record_recording_research_evidence_v1(
  :'research_workspace'::uuid,
  :'research_case'::uuid,
  1,
  '8bc50000-0000-4000-8000-000000000001'::uuid,
  '8bc50000-0000-4000-8000-000000000002'::uuid,
  1,
  'registry.recording.identity',
  '{"title":"Finale","artist":"Bien & Alikiba","artworkUrl":null,"previewUrl":null}'::jsonb,
  'apple_music','1846452662','KE',
  'apple_music:catalog:ke:songs:1846452662',
  repeat('d',64),
  '2026-12-17 10:00:00+00'::timestamptz,
  'apple_music:catalog:ke:songs:1846452662',
  'research_observation',
  'Private factual research, no media licence asserted.',
  'disposable-research-observation-acceptance'
) as research_evidence
\gset

do $test$
declare
  v_claim text;
  v_observation jsonb;
  v_rejected integer := 0;
begin
  for v_claim, v_observation in
    select * from (
      values
        ('registry.recording.artwork', '{}'::jsonb),
        ('registry.recording.preview', '{}'::jsonb),
        ('registry.recording.destination', '{}'::jsonb),
        ('registry.recording.identity',
         '{"artworkUrl":"https://example.test/artwork.jpg"}'::jsonb),
        ('registry.recording.identity',
         '{"previewUrl":"https://example.test/preview.m4a"}'::jsonb)
    ) as forbidden(claim_key, observation)
  loop
    begin
      perform mizizi_private.record_recording_research_evidence_v1(
        current_setting('wk.acceptance.research_workspace')::uuid,
        current_setting('wk.acceptance.research_case')::uuid,
        1,
        '8bc50000-0000-4000-8000-000000000001'::uuid,
        '8bc50000-0000-4000-8000-000000000002'::uuid,
        1,
        v_claim,
        v_observation,
        'apple_music','1846452662','KE',
        'apple_music:catalog:ke:songs:1846452662',
        repeat('e',64),
        '2026-12-17 10:00:00+00'::timestamptz,
        'apple_music:catalog:ke:songs:1846452662',
        'research_observation',
        'Private factual research, no media licence asserted.',
        'disposable-media-authority-negative-test'
      );

      raise exception 'Forbidden media claim was accepted';
    exception
      when sqlstate '22023' then
        if sqlerrm not in (
          'Research observation cannot confer media authority',
          'Research observation cannot retain media asset URLs'
        ) then
          raise;
        end if;
        v_rejected := v_rejected + 1;
    end;
  end loop;

  if v_rejected <> 5 then
    raise exception 'Expected five media-authority rejections';
  end if;
end
$test$;

\echo WK_RESEARCH_MEDIA_AUTHORITY_REJECTED=PASS

reset session authorization;

select (
  count(*) = 1
) as research_retained
from platform_private.registry_evidence_assertions e
join mizizi_private.case_receipt_links l
  on l.authority_id=e.id
 and l.authority_fingerprint=e.assertion_fingerprint
where e.id=:'research_evidence'::uuid
and e.subject_type='recording'
and e.subject_id='8bc50000-0000-4000-8000-000000000001'::uuid
and e.source_use_basis='research_observation'
and e.source_payload_fingerprint=repeat('d',64)
and e.claim_payload->>'publication_state'='held'
and e.claim_payload->>'playback_state'='not_authorized'
and e.claim_payload->'observation'->>'title'='Finale'
and e.claim_payload->'observation'->>'artist'='Bien & Alikiba'
and l.case_id=:'research_case'::uuid
and l.workspace_id=:'research_workspace'::uuid
\gset

\if :research_retained
  \echo WK_RESEARCH_OBSERVATION_RETENTION=PASS
\else
  select 1/0;
\endif

select (count(*)=1) as research_no_extra_evidence
from platform_private.registry_evidence_assertions
where subject_type='recording'
and subject_id='8bc50000-0000-4000-8000-000000000001'::uuid
\gset

\if :research_no_extra_evidence
  \echo WK_RESEARCH_NO_FORBIDDEN_WRITES=PASS
\else
  select 1/0;
\endif

-- Verify explicit EXECUTE along the complete call graph, carrying the current
-- effective role through invoker and SECURITY DEFINER function boundaries.
with recursive roots(proc_oid,effective_role,path) as (
 select p.oid,p.proowner,array[p.oid]::oid[]
 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where p.prokind='f' and p.prosecdef
  and n.nspname not in ('pg_catalog','information_schema')
  and (strpos(p.prosrc,'mizizi_private.recording_research_')>0
    or strpos(p.prosrc,'mizizi_private.record_recording_research_')>0
    or strpos(p.prosrc,'mizizi_private.recording_knowledge_')>0
    or strpos(p.prosrc,'mizizi_private.recording_isrc_')>0)
), walk(proc_oid,effective_role,path) as (
 select proc_oid,effective_role,path from roots
 union all
 select helper.oid,
  case when helper.prosecdef then helper.proowner else w.effective_role end,
  w.path||helper.oid
 from walk w join pg_proc caller on caller.oid=w.proc_oid
 join pg_proc helper on helper.pronamespace='mizizi_private'::regnamespace
  and helper.prokind='f'
 where strpos(caller.prosrc,'mizizi_private.'||helper.proname||'(')>0
  and not helper.oid=any(w.path)
), helper_counts as (
 select proname,count(*) as overload_count
 from pg_proc where pronamespace='mizizi_private'::regnamespace and prokind='f'
 group by proname
), edges as (
 select distinct w.effective_role,helper.oid as helper_oid,helper.proowner as helper_owner,
  counts.overload_count
 from walk w join pg_proc caller on caller.oid=w.proc_oid
 join pg_proc helper on helper.pronamespace='mizizi_private'::regnamespace
  and helper.prokind='f'
 join helper_counts counts on counts.proname=helper.proname
 where strpos(caller.prosrc,'mizizi_private.'||helper.proname||'(')>0
)
select
 not exists (
  select 1 from walk w join pg_roles r on r.oid=w.effective_role
  where r.rolname in ('anon','authenticated','service_role',
   'mizizi_executor','mizizi_worker_a','mizizi_worker_b')
 )
 and not exists (select 1 from edges where overload_count>1)
 and not exists (
  select 1 from edges e join pg_proc helper on helper.oid=e.helper_oid
  where e.effective_role<>e.helper_owner
   and not exists (
    select 1 from aclexplode(coalesce(helper.proacl,acldefault('f',helper.proowner))) acl
    where acl.grantee=e.effective_role and acl.privilege_type='EXECUTE'
   )
 )
 and not exists (
  select 1 from edges e
  where has_function_privilege('anon',e.helper_oid,'EXECUTE')
   or has_function_privilege('authenticated',e.helper_oid,'EXECUTE')
   or has_function_privilege('service_role',e.helper_oid,'EXECUTE')
 ) as research_helper_owner_acl
\gset
\if :research_helper_owner_acl
 \echo RECORDING_RESEARCH_HELPER_OWNER_ACL=PASS
\else
 select 1/0;
\endif

-- Integrated handler uses the same case/job bridge and a real scoped lease.
-- This fixture does not claim a live provider call or a published cohort.
select 'charts.recording.research:8bc50000-0000-4000-8000-000000000002:1:'||repeat('f',64) as engine_reason
\gset
select encode(extensions.digest(convert_to(:'research_case'||E'\n'||:'research_workspace'||E'\n1\nread_only_research\n'||:'engine_reason','UTF8'),'sha256'),'hex') as engine_fp
\gset
set session authorization mizizi_executor;
select job_id as engine_job from mizizi_private.admit_case_research_job_v1(
  :'research_case'::uuid,:'research_workspace'::uuid,1,'system:mizizi',
  'recording-research:disposable-engine-v1',:'engine_fp',:'engine_reason')
\gset
reset session authorization;
select set_config('request.jwt.claim.role','service_role',true),
       set_config('wk.acceptance.engine_job',:'engine_job',true),
       set_config('wk.acceptance.engine_worker','disposable-recording-worker',true);
select job_id as claimed_engine_job from public.mizizi_claim_recording_research_jobs_v1(
  array[:'engine_job'::uuid],'disposable-recording-worker',1,600)
\gset
set session authorization mizizi_executor;
select mizizi_private.read_recording_research_job_v1(:'engine_job'::uuid,'disposable-recording-worker')->>'title' = 'Finale' as engine_read
\gset
\if :engine_read
  \echo WK_ENGINE_EXACT_SUBJECT=PASS
\else
  select 1/0;
\endif
select mizizi_private.reserve_recording_research_requests_v1(:'engine_job'::uuid,'disposable-recording-worker',7);
select mizizi_private.record_recording_research_observation_v1(
  :'engine_job'::uuid,'disposable-recording-worker','web','fixture-source-1','https://example.test/recording',
  repeat('f',64),'{"credit":"Fixture producer credit","artworkAvailable":true}'::jsonb,
  'candidate') as engine_evidence
\gset
select mizizi_private.record_recording_research_observation_v1(
  :'engine_job'::uuid,'disposable-recording-worker','web','fixture-source-1','https://example.test/recording',
  repeat('f',64),'{"credit":"Fixture producer credit","artworkAvailable":true}'::jsonb,
  'candidate')=:'engine_evidence'::uuid as engine_replay
\gset
\if :engine_replay
  \echo WK_ENGINE_RESEARCH_DEDUPLICATED=PASS
\else
  select 1/0;
\endif
select count(*)=1 as engine_current_source from mizizi_private.verify_recording_research_sources_v1(
  :'engine_job'::uuid,'disposable-recording-worker',array[:'engine_evidence'::uuid])
\gset
\if :engine_current_source
  \echo WK_ENGINE_RESEARCH_RECEIPT_VERIFIED=PASS
\else
  select 1/0;
\endif
do $engine_negative$
declare f jsonb; rejected integer:=0;
begin
 for f in select value from jsonb_array_elements(
    '[{"artworkUrl":"https://example.test/a.jpg"},{"previewUrl":"https://example.test/a.mp3"},
    {"playbackAllowed":true},{"publicationAllowed":true},{"credit":"https://example.test/image.png"}]'::jsonb)
 loop
  begin
   perform mizizi_private.record_recording_research_observation_v1(
     current_setting('wk.acceptance.engine_job')::uuid,current_setting('wk.acceptance.engine_worker'),'web',
     'fixture-source-2','https://example.test/recording',repeat('a',64),f,'candidate');
   raise exception 'Media or authority claim accepted';
  exception when sqlstate '22023' then rejected:=rejected+1;
  end;
 end loop;
 if rejected<>5 then raise exception 'Media rejection count mismatch'; end if;
 begin
  perform mizizi_private.read_recording_research_job_v1(current_setting('wk.acceptance.engine_job')::uuid,'wrong-worker');
  raise exception 'Wrong worker accepted';
 exception when sqlstate '55000' then null;
 end;
end $engine_negative$;
\echo WK_ENGINE_MEDIA_AND_WRONG_LEASE_REJECTED=PASS
select mizizi_private.record_recording_research_source_attempt_v1(
  :'engine_job'::uuid,'disposable-recording-worker','web','observed',3,1);
select mizizi_private.record_recording_research_source_attempt_v2(
  :'engine_job'::uuid,'disposable-recording-worker','apple_music',array['isrc'],array['isrc','providerObjectId'],
  repeat('d',64),'planned',0,0);
select mizizi_private.record_recording_research_source_attempt_v2(
  :'engine_job'::uuid,'disposable-recording-worker','apple_music',array['isrc'],array['isrc','providerObjectId'],
  repeat('d',64),'no_evidence',1,0);
select mizizi_private.record_recording_research_decision_v2(:'engine_job'::uuid,'disposable-recording-worker',jsonb_build_object(
  'contract','mizizi.recording_adaptive_plan.v2','subjectFingerprint',repeat('e',64),'stopReason','missing_capability',
  'questions',jsonb_build_array(jsonb_build_object('question','isrc','state','open','reason','missing_capability',
    'missing',jsonb_build_array('isrc'),'evidenceIds','[]'::jsonb)),
  'capabilities',jsonb_build_array(
    jsonb_build_object('action','registry','status','not_connected','details','fixture'),
    jsonb_build_object('action','retained_evidence','status','reconciled','details','fixture'),
    jsonb_build_object('action','apple_music','status','available','details','fixture')),
  'nextAction',null));
reset session authorization;
select public.mizizi_complete_recording_research_job_v1(:'engine_job'::uuid,'disposable-recording-worker',
  jsonb_build_object('contract','mizizi.read_only_research_result.v1','caseId',:'research_case',
    'status','evidence_recorded','sourceReferences',jsonb_build_array(:'engine_evidence')));
select (
 e.source_use_basis='research_observation' and e.claim_payload->>'publication_state'='held'
 and e.claim_payload->>'playback_state'='not_authorized'
 and e.claim_payload->'observation'->>'credit'='Fixture producer credit'
 and platform_private.charts2_recording_research_enrichment_v1(e.subject_id)='{}'::jsonb
 and j.status='succeeded' and (j.result_payload->>'requestsReserved')::int=7
) as engine_retained_held
from platform_private.registry_evidence_assertions e cross join platform_private.jobs j
where e.id=:'engine_evidence'::uuid and j.id=:'engine_job'::uuid
\gset
set session authorization mizizi_executor;
select (r->'adaptiveDecision'->>'stopReason'='missing_capability'
 and jsonb_array_length(r->'adaptiveDecisionHistory')=1
 and r->'sourceAttempts'->'apple_music'->>'status'='no_evidence') as engine_decision_reported
from mizizi_private.read_recording_research_batch_results_v1(array[:'engine_job'::uuid]) r
\gset
reset session authorization;
\if :engine_decision_reported
  \echo WK_ENGINE_ADAPTIVE_DECISION_REASON_RETAINED=PASS
\else
  \echo WK_ENGINE_ADAPTIVE_DECISION_REASON_RETAINED=FAIL
  select 1/0;
\endif
\if :engine_retained_held
  \echo WK_ENGINE_RESEARCH_RETAINED_PUBLICATION_HELD=PASS
\else
  select 1/0;
\endif


-- A genuinely different policy may research the same confirmed Recording
-- after completion. The old case, command, evidence and stage fence stay intact.
select 'charts.recording.research:8bc50000-0000-4000-8000-000000000002:1:'||repeat('a',64) as next_reason,
       'charts.recording.research:8bc50000-0000-4000-8000-000000000002:1:'||repeat('b',64) as concurrent_reason
\gset
select encode(extensions.digest(convert_to(:'research_case'||E'\n'||:'research_workspace'||E'\n1\nread_only_research\n'||:'next_reason','UTF8'),'sha256'),'hex') as next_fp,
       encode(extensions.digest(convert_to(:'research_case'||E'\n'||:'research_workspace'||E'\n1\nread_only_research\n'||:'concurrent_reason','UTF8'),'sha256'),'hex') as concurrent_fp
\gset
select set_config('wk.acceptance.next_reason',:'next_reason',true),
       set_config('wk.acceptance.next_fp',:'next_fp',true),
       set_config('wk.acceptance.concurrent_reason',:'concurrent_reason',true),
       set_config('wk.acceptance.concurrent_fp',:'concurrent_fp',true);
set session authorization mizizi_executor;
select job_id as next_job from mizizi_private.admit_case_research_job_v1(
  :'research_case'::uuid,:'research_workspace'::uuid,1,'system:mizizi',
  'recording-research:disposable-engine-v2',:'next_fp',:'next_reason')
\gset
select (job_id=:'next_job'::uuid and outcome='replayed') as next_replay
from mizizi_private.admit_case_research_job_v1(
  :'research_case'::uuid,:'research_workspace'::uuid,1,'system:mizizi',
  'recording-research:disposable-engine-v2',:'next_fp',:'next_reason')
\gset
\if :next_replay
  \echo WK_RECORDING_POLICY_REPLAY=PASS
\else
  select 1/0;
\endif
do $policy_negative$
begin
  begin
    perform mizizi_private.admit_case_research_job_v1(
      current_setting('wk.acceptance.research_case')::uuid,current_setting('wk.acceptance.research_workspace')::uuid,1,
      'system:mizizi','recording-research:duplicate-policy',current_setting('wk.acceptance.next_fp'),current_setting('wk.acceptance.next_reason'));
    raise exception 'Duplicate policy admitted';
  exception when sqlstate '23505' then null;
  end;
  begin
    perform mizizi_private.admit_case_research_job_v1(
      current_setting('wk.acceptance.research_case')::uuid,current_setting('wk.acceptance.research_workspace')::uuid,1,
      'system:mizizi','recording-research:concurrent-policy',current_setting('wk.acceptance.concurrent_fp'),current_setting('wk.acceptance.concurrent_reason'));
    raise exception 'Concurrent policy admitted';
  exception when sqlstate '55000' then null;
  end;
end $policy_negative$;
reset session authorization;
select (count(*)=2 and count(distinct job_key)=2 and
  count(*) filter(where status='succeeded' and id=:'engine_job'::uuid)=1 and
  count(*) filter(where status='queued' and id=:'next_job'::uuid)=1) as policy_jobs
from platform_private.jobs where resource_id=:'research_case'::uuid
and command_type='mizizi.case_research_v1'
\gset
\if :policy_jobs
  \echo WK_RECORDING_NEW_POLICY_SAME_CASE=PASS
  \echo WK_RECORDING_DUPLICATE_AND_CONCURRENT_POLICY_REJECTED=PASS
\else
  select 1/0;
\endif

rollback;

\echo WK_RESEARCH_OBSERVATION_ROLLBACK=PASS

-- Existing acceptance harness: Admin transport privileges, verified actor and
-- exact cohort binding. All fixture changes roll back; never dispatch HTTP.
begin;
select (not has_function_privilege('authenticated','public.admin_mizizi_recording_dispatch_v1(uuid,uuid,text,text,text,text,text)','EXECUTE')
  and not has_function_privilege('anon','public.admin_mizizi_recording_dispatch_v1(uuid,uuid,text,text,text,text,text)','EXECUTE')
  and has_function_privilege('service_role','public.admin_mizizi_recording_dispatch_v1(uuid,uuid,text,text,text,text,text)','EXECUTE')
  and not has_table_privilege('service_role','mizizi_private.recording_admin_dispatches_v1','INSERT')
  and not has_table_privilege('authenticated','mizizi_private.recording_admin_dispatches_v1','SELECT')
  and not has_function_privilege('service_role','mizizi_private.admit_recording_admin_dispatch_v1(uuid,text)','EXECUTE')
  and has_function_privilege('mizizi_executor','mizizi_private.admit_recording_admin_dispatch_v1(uuid,text)','EXECUTE')) as admin_dispatch_grants
\gset
\if :admin_dispatch_grants
  \echo WK_RECORDING_ADMIN_DISPATCH_GRANTS=PASS
\else
  select 1/0;
\endif

-- Create a disposable authenticated actor; derive the actual role assignments
-- from the installed capability authority rather than assume a role name.
select gen_random_uuid() as dispatch_actor,gen_random_uuid() as dispatch_session
\gset
insert into auth.users(id,is_sso_user,is_anonymous) values(:'dispatch_actor'::uuid,false,false);
insert into auth.sessions(id,user_id) values(:'dispatch_session'::uuid,:'dispatch_actor'::uuid);
select set_config('wk.acceptance.dispatch_actor',:'dispatch_actor',true),
       set_config('wk.acceptance.dispatch_session',:'dispatch_session',true);
select set_config('request.jwt.claims','{"role":"service_role"}',true),
       set_config('request.jwt.claim.role','service_role',true),
       set_config('request.jwt.claim.sub','',true);
do $admin_denied$
begin
  begin
    perform public.admin_mizizi_recording_dispatch_v1(
      current_setting('wk.acceptance.dispatch_actor')::uuid,current_setting('wk.acceptance.dispatch_session')::uuid,
      'start','charts2-recording-'||repeat('a',64),repeat('b',64),repeat('c',64),
      'Run private research on these exact 100 Recordings; no publication or playback authority.');
    raise exception 'Unauthorized actor accepted';
  exception when insufficient_privilege then null;
  end;
end $admin_denied$;
\echo WK_RECORDING_ADMIN_UNAUTHORIZED_DENIED=PASS

insert into public.user_role_assignments(user_id,role_key,status,notes)
select :'dispatch_actor'::uuid,role_key,'active','Rollback-only Admin dispatch fixture'
from (select distinct on (capability_key) role_key,capability_key
      from public.role_capabilities where capability_key in ('manage_charts','manage_registry')
      order by capability_key,role_key) roles group by role_key;
insert into mizizi_private.workspace_memberships(workspace_id,user_id,member_role,grant_source,granted_by,last_changed_by,change_reason)
select id,:'dispatch_actor'::uuid,'steward','operator_review',:'dispatch_actor'::uuid,:'dispatch_actor'::uuid,
       'Rollback-only Admin dispatch fixture'
from mizizi_private.workspaces where workspace_key='wakilisha-internal';

do $admin_invalid$
begin
  begin
    perform public.admin_mizizi_recording_dispatch_v1(
      current_setting('wk.acceptance.dispatch_actor')::uuid,current_setting('wk.acceptance.dispatch_session')::uuid,
      'start','charts2-recording-'||repeat('a',64),repeat('b',64),repeat('c',64),
      'Run private research on these exact 100 Recordings; no publication or playback authority.');
    raise exception 'Non-current edition accepted';
  exception when sqlstate '55000' then null;
  end;
end $admin_invalid$;
\echo WK_RECORDING_ADMIN_INVALID_EDITION_DENIED=PASS

-- The historical Mac Docker fixture includes the imported real 100. A clean
-- CI baseline need not contain a published edition: run the actual cohort
-- test whenever present, and require the marker in the Mac runner.
select exists(select 1 from public.wk_chart_editions_v2 e join platform_private.charts2_private_freezes_v1 f
  on platform_private.charts2_public_edition_id_v2(f.id)=e.id where e.program_id='top100' and e.status='published') as admin_has_cohort
\gset
\if :admin_has_cohort
  select e.id as admin_edition,f.ranking_sha256 as admin_ranking
  from public.wk_chart_editions_v2 e join platform_private.charts2_private_freezes_v1 f
  on platform_private.charts2_public_edition_id_v2(f.id)=e.id
  where e.program_id='top100' and e.status='published' order by e.edition_date desc,e.id desc limit 1
  \gset
  select (r->'progress'->>'requestId') as admin_request,(r->>'dispatchReserved')::boolean as admin_first_reservation
  from public.admin_mizizi_recording_dispatch_v1(:'dispatch_actor'::uuid,:'dispatch_session'::uuid,
     'start',:'admin_edition',:'admin_ranking',repeat('e',64),
     'Run private research on these exact 100 Recordings; no publication or playback authority.') r
  \gset
  \if :admin_first_reservation
  \else
    select 1/0;
  \endif
  select ((r->'progress'->>'requestId')=:'admin_request' and (r->>'dispatchReserved')::boolean=false) as admin_replay
  from public.admin_mizizi_recording_dispatch_v1(:'dispatch_actor'::uuid,:'dispatch_session'::uuid,
     'start',:'admin_edition',:'admin_ranking',repeat('e',64),
     'Run private research on these exact 100 Recordings; no publication or playback authority.') r
  \gset
  \if :admin_replay
  \else
    select 1/0;
  \endif
  set session authorization mizizi_executor;
  select (count(*)=100 and count(distinct x->>'jobId')=100 and count(distinct x->>'recordingId')=100
       and bool_and(x->>'editionId'=:'admin_edition' and x->>'rankingSha256'=:'admin_ranking')) as admin_bound
  from mizizi_private.admit_recording_admin_dispatch_v1(:'admin_request'::uuid,repeat('e',64)) x
  \gset
  \if :admin_bound
  \else
    select 1/0;
  \endif
  select jsonb_agg(x order by (x->>'rank')::integer)::text as replay_cohort
  from mizizi_private.admit_recording_admin_dispatch_v1(:'admin_request'::uuid,repeat('e',64)) x
  \gset
  reset session authorization;
  select cohort=:'replay_cohort'::jsonb as admin_same_jobs
  from mizizi_private.recording_admin_dispatches_v1 where id=:'admin_request'::uuid
  \gset
  \if :admin_same_jobs
    \echo WK_RECORDING_ADMIN_EXACT_100_REPLAY=PASS
  \else
    select 1/0;
  \endif
\else
  \echo WK_RECORDING_ADMIN_EXACT_100_REPLAY=NO_PUBLISHED_FIXTURE
\endif
rollback;
\echo WK_RECORDING_ADMIN_ROLLBACK=PASS

-- Run only in the disposable local database. All fixture changes roll back.
\set ON_ERROR_STOP on
begin;
do $$
declare r text; p text;
begin
 if has_function_privilege('anon','mizizi_private.admit_recording_isrc_knowledge_v1(uuid,text)','execute')
  or has_function_privilege('authenticated','mizizi_private.admit_recording_isrc_knowledge_v1(uuid,text)','execute')
  or has_function_privilege('service_role','mizizi_private.admit_recording_isrc_knowledge_v1(uuid,text)','execute')
  or not has_function_privilege('mizizi_executor','mizizi_private.admit_recording_isrc_knowledge_v1(uuid,text)','execute')
  or has_function_privilege('mizizi_executor','mizizi_private.issue_recording_isrc_grant_v1(uuid,text)','execute')
 then raise exception 'Unexpected admission ACL'; end if;
end $$;
\echo ADMISSION_ACL=PASS

select id as workspace from mizizi_private.workspaces where workspace_key='wakilisha-internal' and status='active'
\gset
insert into platform_private.charts2_recording_determination_events_v1(
 id,recording_id,revision,request_id,request_sha256,actor_id,state,appearances,assertions,review_note,evidence_url)
values('8bc60000-0000-4000-8000-000000000002','8bc60000-0000-4000-8000-000000000001',1,
 '8bc60000-0000-4000-8000-000000000003',repeat('a',64),'8bc60000-0000-4000-8000-000000000004',
 'confirmed','[{"rank":1,"receipt_id":"8bc60000-0000-4000-8000-000000000005","source_key":"apple_ke","provider_key":"apple_music","provider_track_id":"1846452662","reuse":false}]',
 '[{"field":"title","value":"Fixture Song"},{"field":"artist_display","value":"Fixture Artist"}]',
 'Disposable governed ISRC fixture for isolated machine admission acceptance.','https://example.test/fixture');
set session authorization mizizi_executor;
select mizizi_private.open_recording_research_case_v1(:'workspace'::uuid,
 '8bc60000-0000-4000-8000-000000000001','8bc60000-0000-4000-8000-000000000002',1,
 'charts.recording_research.v1') as case_id
\gset
select mizizi_private.read_recording_research_case_revision_v1(:'case_id'::uuid,:'workspace'::uuid,
 '8bc60000-0000-4000-8000-000000000001') as revision
\gset
reset session authorization;
-- The v2 policy is bound to the same authorized job hash as production.
select jsonb_build_object('isrcEvidenceRules',jsonb_build_array(
 jsonb_build_object('provider','apple_music',
  'originGroup','fixture-origin-a','sourceClass','independent_reporting'),
 jsonb_build_object('provider','spotify',
  'originGroup','fixture-origin-b','sourceClass','independent_reporting')))::text as class_policy
\gset
select 'charts.recording.research:8bc60000-0000-4000-8000-000000000002:1:'||
 encode(extensions.digest(:'class_policy','sha256'),'hex') as reason
\gset
select encode(extensions.digest(convert_to(:'case_id'||E'\n'||:'workspace'||E'\n'||:'revision'||E'\nread_only_research\n'||:'reason','UTF8'),'sha256'),'hex') as fp
\gset
set session authorization mizizi_executor;
select job_id as job from mizizi_private.admit_case_research_job_v1(:'case_id'::uuid,:'workspace'::uuid,
 :'revision'::integer,'system:mizizi','recording-research:governed-isrc-fixture',:'fp',:'reason')
\gset
reset session authorization;
select set_config('request.jwt.claim.role','service_role',true);
select job_id as claimed from public.mizizi_claim_recording_research_jobs_v1(array[:'job'::uuid],'fixture-worker',1,600)
\gset
set session authorization mizizi_executor;
select mizizi_private.reserve_recording_research_requests_v1(:'job'::uuid,'fixture-worker',3);
select mizizi_private.record_recording_research_observation_v1(:'job'::uuid,'fixture-worker','apple_music','1846452662',
 'https://music.apple.com/ke/song/1846452662',repeat('b',64),
 '{"title":"Fixture Song","artist":"Fixture Artist","isrc":"KEABC2600001"}','candidate');
select (mizizi_private.admit_recording_isrc_knowledge_v1(:'job'::uuid,'fixture-worker')->>'status')='deferred' as no_grant
\gset
\if :no_grant
\else
 select 1/0;
\endif
reset session authorization;

-- Fixture authority only; rolled back with the rest of this transaction.
insert into auth.users(id,email) values('8bc60000-0000-4000-8000-000000000006','mizizi-isrc-fixture@example.test');
insert into platform_private.system_actor_capability_grants(actor_key,capability_key,scope,status,valid_from,
 expires_at,granted_by_user_id,grant_reason)
values('mizizi','admit_recording_isrc_knowledge',
 '{"operation_key":"registry.recording.isrc.admit","operation_version":1,"subject_type":"recording","max_rows":1}',
 'active',now()-interval '1 minute',now()+interval '1 day','8bc60000-0000-4000-8000-000000000006',
 'Disposable acceptance fixture');
set session authorization mizizi_executor;
select (mizizi_private.admit_recording_isrc_knowledge_v1(:'job'::uuid,'fixture-worker')->>'status')='deferred' as insufficient
\gset
\if :insufficient
\else
 select 1/0;
\endif
select mizizi_private.record_recording_research_observation_v1(:'job'::uuid,'fixture-worker','spotify','0123456789ABCDEFGHIJKL',
 'https://open.spotify.com/track/0123456789ABCDEFGHIJKL',repeat('c',64),
 '{"title":"Fixture Song","artist":"Fixture Artist","isrc":"KEABC2600001"}','candidate');
-- Exercise the same grant and verifier in a savepoint; retain the original
-- v1 fixture below for its independent regression checks.
savepoint class_policy_test;
select mizizi_private.admit_recording_isrc_knowledge_v2(:'job'::uuid,'fixture-worker',:'class_policy') as class_admitted
\gset
reset session authorization;
select (:'class_admitted'::jsonb->>'status')='admitted' and
 (select claim_payload#>>'{assessment,disposition}' from platform_private.registry_evidence_assertions
   where id=(:'class_admitted'::jsonb->>'decisionId')::uuid)='corroborated' and
 mizizi_private.recording_isrc_decision_current_v1(
  mizizi_private.recording_research_job_subject_v1(:'job'::uuid,'fixture-worker'),
  (:'class_admitted'::jsonb->>'decisionId')::uuid) as class_current
\gset
\if :class_current
\else
 select 1/0;
\endif
rollback to savepoint class_policy_test;
release savepoint class_policy_test;
set session authorization mizizi_executor;
\echo RECORDING_SOURCE_CLASSES=PASS
select mizizi_private.admit_recording_isrc_knowledge_v1(:'job'::uuid,'fixture-worker') as admitted
\gset
select (:'admitted'::jsonb->>'status')='admitted' as success
\gset
\if :success
\else
 select 1/0;
\endif
select mizizi_private.admit_recording_isrc_knowledge_v1(:'job'::uuid,'fixture-worker') as replay
\gset
select (:'admitted'::jsonb->>'decisionId')=(:'replay'::jsonb->>'decisionId') as same
\gset
\if :same
\else
 select 1/0;
\endif
reset session authorization;
select (mizizi_private.recording_isrc_decision_current_v1(
 mizizi_private.recording_research_job_subject_v1(:'job'::uuid,'fixture-worker'),
 (:'admitted'::jsonb->>'decisionId')::uuid)) as current_decision
\gset
\if :current_decision
\else
 select 1/0;
\endif
-- Restricted worker lifecycle regression. The synthetic dispatch exists only
-- inside this disposable savepoint and is never an execution grant.
savepoint restricted_lifecycle;
insert into mizizi_private.recording_admin_dispatches_v1
 (edition_id,ranking_sha,policy_sha,requested_by,requested_session,admitted_at,cohort)
select 'charts2-recording-'||repeat('d',64),repeat('d',64),repeat('d',64),
 '8bc60000-0000-4000-8000-000000000006'::uuid,'8bc60000-0000-4000-8000-000000000007'::uuid,now(),
 jsonb_agg(jsonb_build_object('jobId',:'job'::text)) from generate_series(1,100);
select set_config('wk.acceptance.worker_completion_job',:'job',true),
       set_config('wk.acceptance.worker_completion_case',:'case_id',true),
       set_config('wk.acceptance.worker_completion_admission',:'admitted',true),
       set_config('request.jwt.claim.role','',true);
set session authorization mizizi_worker_a;
do $worker_completion$
declare completed jsonb;
begin
 completed:=public.mizizi_complete_recording_research_job_v1(
  current_setting('wk.acceptance.worker_completion_job')::uuid,'fixture-worker',
  jsonb_build_object('contract','mizizi.read_only_research_result.v1',
   'caseId',current_setting('wk.acceptance.worker_completion_case'),
   'status','evidence_recorded',
   'sourceReferences',current_setting('wk.acceptance.worker_completion_admission')::jsonb->'evidenceIds',
   'admissionDecisionId',current_setting('wk.acceptance.worker_completion_admission')::jsonb->>'decisionId'));
 if completed->>'job_status' is distinct from 'succeeded' then
  raise exception 'Verified worker completion failed'; end if;
end $worker_completion$;
\echo RECORDING_WORKER_COMPLETION=PASS
reset session authorization;
rollback to savepoint restricted_lifecycle;
insert into mizizi_private.recording_admin_dispatches_v1
 (edition_id,ranking_sha,policy_sha,requested_by,requested_session,admitted_at,cohort)
select 'charts2-recording-'||repeat('d',64),repeat('d',64),repeat('d',64),
 '8bc60000-0000-4000-8000-000000000006'::uuid,'8bc60000-0000-4000-8000-000000000007'::uuid,now(),
 jsonb_agg(jsonb_build_object('jobId',:'job'::text)) from generate_series(1,100);
select set_config('request.jwt.claims','{}',true),set_config('request.jwt.claim.role','',true);
set session authorization mizizi_worker_a;
select (public.mizizi_fail_case_research_job_v1(:'job'::uuid,'fixture-worker','fixture retry',true,60)
 ->>'job_status')='retry_wait' as worker_retried
\gset
\if :worker_retried
\else
 select 1/0;
\endif
reset session authorization;
rollback to savepoint restricted_lifecycle;
release savepoint restricted_lifecycle;
\echo RECORDING_RESTRICTED_LIFECYCLE=PASS

savepoint completion_receipt;
select set_config('request.jwt.claim.role','service_role',true);
select (public.mizizi_complete_recording_research_job_v1(:'job'::uuid,'fixture-worker',
 jsonb_build_object('contract','mizizi.read_only_research_result.v1','caseId',:'case_id',
  'status','evidence_recorded','sourceReferences',:'admitted'::jsonb->'evidenceIds',
  'admissionDecisionId',:'admitted'::jsonb->>'decisionId'))->>'job_status')='succeeded' as completed
\gset
\if :completed
\else
 select 1/0;
\endif
rollback to savepoint completion_receipt;
release savepoint completion_receipt;
set session authorization mizizi_executor;
select set_config('wk.isrc_job',:'job',true);
do $$
begin
 begin
  perform mizizi_private.admit_recording_isrc_knowledge_v1(current_setting('wk.isrc_job')::uuid,'wrong-worker');
  raise exception 'Wrong lease accepted';
 exception when sqlstate '55000' then null;
 end;
end $$;
reset session authorization;
update platform_private.system_actor_capability_grants
 set status='revoked',revoked_at=clock_timestamp(),revoked_by_user_id='8bc60000-0000-4000-8000-000000000006',
     revoke_reason='Disposable revocation fixture'
 where actor_key='mizizi' and capability_key='admit_recording_isrc_knowledge' and status='active';
savepoint source_withdrawal;
insert into platform_private.registry_evidence_assertions(subject_type,subject_id,claim_key,claim_payload,
 trust_class,source_kind,source_ref,source_payload_fingerprint,observed_at,recorded_by_principal_key,assertion_fingerprint)
select 'recording',e.subject_id,'registry.recording.research_review',
 jsonb_build_object('evidence_id',e.id,'decision','revoke_source'),'TRUSTED_CONTROL','headquarters_review',
 'fixture:source-withdrawal',repeat('e',64),now(),'system:mizizi',repeat('f',64)
from platform_private.registry_evidence_assertions e
where e.subject_type='recording' and e.claim_key='registry.recording.research'
 and e.claim_payload->>'provider'='apple_music'
 and e.subject_id='8bc60000-0000-4000-8000-000000000001';
select not mizizi_private.recording_isrc_decision_current_v1(
 mizizi_private.recording_research_job_subject_v1(:'job'::uuid,'fixture-worker'),
 (:'admitted'::jsonb->>'decisionId')::uuid) as invalidated
\gset
\if :invalidated
\else
 select 1/0;
\endif
rollback to savepoint source_withdrawal;
release savepoint source_withdrawal;
set session authorization mizizi_executor;
select (mizizi_private.admit_recording_isrc_knowledge_v1(:'job'::uuid,'fixture-worker')->>'status')='deferred' as revoked
\gset
\if :revoked
\else
 select 1/0;
\endif
reset session authorization;
insert into platform_private.system_actor_capability_grants(actor_key,capability_key,scope,status,valid_from,
 expires_at,granted_by_user_id,grant_reason)
values('mizizi','admit_recording_isrc_knowledge',
 '{"operation_key":"registry.recording.isrc.admit","operation_version":1,"subject_type":"recording","max_rows":1}',
 'active',now()-interval '1 minute',now()+interval '1 day','8bc60000-0000-4000-8000-000000000006',
 'Disposable replacement authority');
set session authorization mizizi_executor;
select mizizi_private.record_recording_research_observation_v1(:'job'::uuid,'fixture-worker','spotify','0123456789ABCDEFGHIJKM',
 'https://open.spotify.com/track/0123456789ABCDEFGHIJKM',repeat('d',64),
 '{"title":"Fixture Song","artist":"Fixture Artist","isrc":"KEABC2600002"}','conflict');
select (mizizi_private.admit_recording_isrc_knowledge_v1(:'job'::uuid,'fixture-worker')->>'status')='deferred' as conflict
\gset
\if :conflict
\else
 select 1/0;
\endif
reset session authorization;
select (count(*)=1 and bool_and(o.verifier_status='passed' and o.status='succeeded')) as verified
from platform_private.registry_mutation_operations o
where o.operation_key='registry.recording.isrc.admit'
 and o.result_payload->>'decision_id'=(:'admitted'::jsonb->>'decisionId')
\gset
\if :verified
\else
 select 1/0;
\endif
-- Server discovery is read-only and available only to the service role.
select has_function_privilege('service_role','public.admin_mizizi_recording_dispatch_v1(uuid,uuid,text,text,text,text,text)','EXECUTE')
 and not has_function_privilege('authenticated','public.admin_mizizi_recording_dispatch_v1(uuid,uuid,text,text,text,text,text)','EXECUTE')
 and not has_function_privilege('anon','public.admin_mizizi_recording_dispatch_v1(uuid,uuid,text,text,text,text,text)','EXECUTE') as private_dispatch
\gset
\if :private_dispatch
\else
 select 1/0;
\endif
set local role service_role;
select set_config('request.jwt.claim.role','service_role',true);
select (public.admin_mizizi_recording_dispatch_v1(null,null,'server_list',null,null,repeat('0',64),'[]')->'requestIds')='[]'::jsonb as server_list_empty
\gset
\if :server_list_empty
\else
 select 1/0;
\endif
reset role;
rollback;
\echo GOVERNED_ISRC_ACCEPTANCE=PASS


-- Restricted worker logins retain the same governed entry points. No password
-- or production connection is needed for this disposable authorization proof.
begin;
select not pg_has_role('mizizi_worker_a','mizizi_executor','MEMBER')
   and not pg_has_role('mizizi_worker_b','service_role','MEMBER')
   and not has_table_privilege('mizizi_worker_a','mizizi_private.cases','SELECT,INSERT,UPDATE,DELETE')
   and not has_function_privilege('mizizi_worker_a','mizizi_private.issue_recording_isrc_grant_v1(uuid,text)','EXECUTE')
   and not has_function_privilege('mizizi_worker_b','mizizi_private.close_stewardship_authority_window_v1(text,uuid,text)','EXECUTE')
   and not has_function_privilege('mizizi_worker_a','mizizi_private.admit_recording_isrc_knowledge_v1(uuid,text)','EXECUTE')
   and not has_function_privilege('mizizi_worker_b','mizizi_private.admit_recording_isrc_knowledge_v1(uuid,text)','EXECUTE')
   and has_function_privilege('mizizi_worker_a','mizizi_private.admit_recording_isrc_knowledge_v2(uuid,text,text)','EXECUTE')
   and has_function_privilege('mizizi_worker_b','mizizi_private.admit_recording_isrc_knowledge_v2(uuid,text,text)','EXECUTE')
   and has_function_privilege('mizizi_executor','mizizi_private.is_recording_worker_login_v1()','EXECUTE')
   and has_function_privilege('mizizi_worker_a','mizizi_private.is_recording_worker_login_v1()','EXECUTE')
   and has_function_privilege('mizizi_worker_b','mizizi_private.is_recording_worker_login_v1()','EXECUTE')
   and not has_function_privilege('anon','mizizi_private.is_recording_worker_login_v1()','EXECUTE')
   and not has_function_privilege('authenticated','mizizi_private.is_recording_worker_login_v1()','EXECUTE')
   and not has_function_privilege('service_role','mizizi_private.is_recording_worker_login_v1()','EXECUTE')
   and not exists (
     select 1
     from pg_proc p
     join pg_namespace n on n.oid=p.pronamespace
     where p.prosecdef
       and n.nspname in ('mizizi_private','public')
       and position('mizizi_private.is_recording_worker_login_v1()' in p.prosrc)>0
       and not has_function_privilege(
         p.proowner,
         'mizizi_private.is_recording_worker_login_v1()',
         'EXECUTE'
       )
   ) as scoped_grants
\gset
\if :scoped_grants
\else
 select 1/0;
\endif
set session authorization mizizi_executor;
do $executor_predicate$
begin
  if mizizi_private.is_recording_worker_login_v1() then
    raise exception 'Executor login was misidentified as a restricted worker';
  end if;
end $executor_predicate$;
reset session authorization;
set session authorization mizizi_worker_a;
do $test$
begin
  if not mizizi_private.is_recording_worker_login_v1() then raise exception 'Worker A binding missing'; end if;
  perform public.admin_mizizi_recording_dispatch_v1(null,null,'server_list',null,null,repeat('0',64),'[]');
  perform set_config('request.jwt.claim.role','service_role',true);
  begin
    perform public.admin_mizizi_recording_dispatch_v1(null,null,'start',null,null,repeat('0',64),'[]');
    raise exception 'Worker was allowed to start admin dispatch';
  exception when insufficient_privilege then null; end;
  begin
    perform 1 from mizizi_private.cases limit 1;
    raise exception 'Worker was allowed direct table access';
  exception when insufficient_privilege then null; end;
end $test$;
reset session authorization;
set session authorization mizizi_worker_b;
do $test$
begin
  if not mizizi_private.is_recording_worker_login_v1() then raise exception 'Worker B binding missing'; end if;
  perform public.admin_mizizi_recording_dispatch_v1(null,null,'server_list',null,null,repeat('0',64),'[]');
end $test$;
reset session authorization;
update platform_private.system_actor_executor_bindings set status='disabled'
 where actor_key='mizizi' and executor_kind='database_role' and executor_key='mizizi_worker_a';
set session authorization mizizi_worker_a;
do $test$
begin
  if mizizi_private.is_recording_worker_login_v1() then raise exception 'Disabled worker still active'; end if;
  perform set_config('request.jwt.claim.role','service_role',true);
  begin
    perform public.admin_mizizi_recording_dispatch_v1(null,null,'server_list',null,null,repeat('0',64),'[]');
    raise exception 'Disabled worker was allowed to dispatch';
  exception when insufficient_privilege then null; end;
end $test$;
reset session authorization;
rollback;
\echo RECORDING_WORKER_LOGINS=PASS

-- Chart-anchored cohort admission, disposable only.
begin;
select id as workspace from mizizi_private.workspaces where workspace_key='wakilisha-internal' and status='active'
\gset
insert into platform_private.charts2_recording_determination_events_v1(
 id,recording_id,revision,request_id,request_sha256,actor_id,state,appearances,assertions,review_note,evidence_url)
values('8bc70000-0000-4000-8000-000000000002','8bc70000-0000-4000-8000-000000000001',1,
 '8bc70000-0000-4000-8000-000000000003',repeat('a',64),'8bc70000-0000-4000-8000-000000000004',
 'confirmed','[{"rank":1,"receipt_id":"8bc70000-0000-4000-8000-000000000005","source_key":"apple_ke","provider_key":"apple_music","provider_track_id":"1846452662","reuse":false}]',
 '[{"field":"title","value":"Fixture Song"},{"field":"artist_display","value":"Fixture Artist"}]',
 'Disposable governed ISRC fixture for isolated machine admission acceptance.','https://example.test/fixture');
set session authorization mizizi_executor;
select mizizi_private.open_recording_research_case_v1(:'workspace'::uuid,
 '8bc70000-0000-4000-8000-000000000001','8bc70000-0000-4000-8000-000000000002',1,
 'charts.recording_research.v1') as case_id
\gset
select mizizi_private.read_recording_research_case_revision_v1(:'case_id'::uuid,:'workspace'::uuid,
 '8bc70000-0000-4000-8000-000000000001') as revision
\gset
reset session authorization;

select 'charts.recording.research:8bc70000-0000-4000-8000-000000000002:1:9ca4015af2d5b5e5e9031ede676cd21262f0733ec258d082898c49889f4a3011' as reason
\gset
select encode(extensions.digest(convert_to(:'case_id'||E'\n'||:'workspace'||E'\n'||:'revision'||E'\nread_only_research\n'||:'reason','UTF8'),'sha256'),'hex') as fp
\gset
set session authorization mizizi_executor;
select job_id as job from mizizi_private.admit_case_research_job_v1(:'case_id'::uuid,:'workspace'::uuid,
 :'revision'::integer,'system:mizizi','recording-research:chart-anchored-fixture',:'fp',:'reason')
\gset
reset session authorization;
select set_config('request.jwt.claim.role','service_role',true);
select job_id from public.mizizi_claim_recording_research_jobs_v1(array[:'job'::uuid],'fixture-worker',1,600);
set session authorization mizizi_executor;
select mizizi_private.reserve_recording_research_requests_v1(:'job'::uuid,'fixture-worker',3);
select mizizi_private.record_recording_research_observation_v1(:'job'::uuid,'fixture-worker','apple_music','1846452662',
 'https://music.apple.com/ke/album/example/1846452660?i=1846452662',repeat('b',64),
 '{"title":"Fixture Song","artist":"Fixture Artist","isrc":"KEABC2600001","durationMs":200000}','candidate') as apple
\gset
select mizizi_private.record_recording_research_observation_v1(:'job'::uuid,'fixture-worker','spotify','0123456789ABCDEFGHIJKL',
 'https://open.spotify.com/track/0123456789ABCDEFGHIJKL',repeat('c',64),
 '{"title":"Fixture Song","artist":"Fixture Artist","isrc":"KEABC2600001","durationMs":201000}','candidate') as spotify
\gset
reset session authorization;
select public.mizizi_complete_recording_research_job_v1(:'job'::uuid,'fixture-worker',
 jsonb_build_object('contract','mizizi.read_only_research_result.v1','caseId',:'case_id',
  'status','evidence_recorded','sourceReferences',jsonb_build_array(:'apple',:'spotify')));
insert into auth.users(id,email) values('8bc70000-0000-4000-8000-000000000006','mizizi-chart-anchor-fixture@example.test');
insert into platform_private.system_actor_capability_grants(actor_key,capability_key,scope,status,valid_from,
 expires_at,granted_by_user_id,grant_reason)
values('mizizi','admit_recording_isrc_knowledge',
 '{"operation_key":"registry.recording.isrc.admit","operation_version":1,"subject_type":"recording","max_rows":1}',
 'active',now()-interval '1 minute',now()+interval '1 day','8bc70000-0000-4000-8000-000000000006',
 'Disposable chart-anchored acceptance');
insert into mizizi_private.recording_admin_dispatches_v1
 (id,edition_id,ranking_sha,policy_sha,requested_by,requested_session,admitted_at,cohort)
select '4df6e46e-a513-4df7-814d-f7fae4e4ef23','charts2-recording-'||repeat('d',64),repeat('d',64),
 '9ca4015af2d5b5e5e9031ede676cd21262f0733ec258d082898c49889f4a3011',
 '8bc70000-0000-4000-8000-000000000006','8bc70000-0000-4000-8000-000000000007',now(),
 jsonb_build_array(jsonb_build_object('jobId',:'job','recordingId','8bc70000-0000-4000-8000-000000000001')) ||
 (select jsonb_agg(jsonb_build_object('jobId',gen_random_uuid(),'recordingId',gen_random_uuid())) from generate_series(1,99));
do $test$ begin
 begin
  perform mizizi_private.admit_recording_chart_anchored_cohort_v1();
  raise exception 'Unrestricted session admitted cohort';
 exception when insufficient_privilege then null; end;
end $test$;
set session authorization mizizi_worker_a;
select mizizi_private.admit_recording_chart_anchored_cohort_v1() as result
\gset
select mizizi_private.admit_recording_chart_anchored_cohort_v1() as replay
\gset
reset session authorization;
select set_config('wk.anchor_result',:'result',true),set_config('wk.anchor_replay',:'replay',true);
do $test$ begin
 if current_setting('wk.anchor_result')::jsonb <> '{"eligible":1,"admitted":1,"deferred":99,"total":100}'::jsonb
 or current_setting('wk.anchor_result')::jsonb <> current_setting('wk.anchor_replay')::jsonb
 then raise exception 'Unexpected chart-anchored result'; end if;
 if (select count(*) from platform_private.registry_evidence_assertions
  where subject_id='8bc70000-0000-4000-8000-000000000001' and claim_key='registry.recording.isrc.admission'
   and claim_payload#>>'{assessment,ruleset}'='recording-isrc-chart-anchored-v1')<>1
 then raise exception 'Chart-anchored replay duplicated decision'; end if;
end $test$;

-- Duration uses its own standing capability. ISRC authority cannot authorize it.
set session authorization mizizi_worker_a;
select mizizi_private.admit_recording_duration_cohort_v1() as held
\gset
reset session authorization;
select set_config('wk.duration_held',:'held',true);
do $test$ begin
 if (current_setting('wk.duration_held')::jsonb->>'admitted')::int<>0
 then raise exception 'Duration admitted without standing authority'; end if;
end $test$;
insert into platform_private.system_actor_capability_grants(actor_key,capability_key,scope,status,valid_from,
 expires_at,granted_by_user_id,grant_reason)
values('mizizi','admit_recording_duration_knowledge',
 '{"operation_key":"registry.recording.duration.admit","operation_version":1,"subject_type":"recording","max_rows":1}',
 'active',now()-interval '1 minute',now()+interval '1 day','8bc70000-0000-4000-8000-000000000006',
 'Disposable duration acceptance');
set session authorization mizizi_worker_a;
select mizizi_private.admit_recording_duration_cohort_v1() as duration_result
\gset
select mizizi_private.admit_recording_duration_cohort_v1() as duration_replay
\gset
reset session authorization;
select set_config('wk.duration_result',:'duration_result',true),set_config('wk.duration_replay',:'duration_replay',true);
do $test$ begin
 if current_setting('wk.duration_result')::jsonb <> '{"eligible":1,"admitted":1,"deferred":99,"total":100}'::jsonb
 or current_setting('wk.duration_result')::jsonb <> current_setting('wk.duration_replay')::jsonb
 then raise exception 'Unexpected duration result'; end if;
 if (select count(*) from platform_private.registry_evidence_assertions
 where subject_id='8bc70000-0000-4000-8000-000000000001' and claim_key='registry.recording.duration.admission'
 and claim_payload#>>'{assessment,duration_ms}'='200000')<>1
 then raise exception 'Duration replay duplicated or changed decision'; end if;
end $test$;
set session authorization mizizi_worker_a;
select mizizi_private.read_recording_discography_cohort_v1() as disco
\gset
reset session authorization;
select set_config('wk.disco',:'disco',true);
do $test$ begin
 if jsonb_array_length(current_setting('wk.disco')::jsonb)<>100
  or not exists(select 1 from jsonb_array_elements(current_setting('wk.disco')::jsonb) x
    where x->>'recordingId'='8bc70000-0000-4000-8000-000000000001'
     and x->>'status'='inspect' and x->>'songId'='1846452662')
 then raise exception 'Unexpected discography read result'; end if;
end $test$;
rollback;
\echo RECORDING_DISCOGRAPHY_READ=PASS
\echo RECORDING_CHART_ANCHORED_ADMISSION=PASS
\echo RECORDING_DURATION_ADMISSION=PASS
