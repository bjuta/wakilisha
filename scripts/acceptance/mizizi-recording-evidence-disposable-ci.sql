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
select (clock_timestamp()+interval '30 days')::text as engine_valid_until
\gset
select mizizi_private.record_recording_research_observation_v1(
  :'engine_job'::uuid,'disposable-recording-worker','web','fixture-source-1','https://example.test/recording',
  repeat('f',64),'{"credit":"Fixture producer credit","artworkAvailable":true}'::jsonb,
  'candidate','Disposable factual research permission; not a media licence.',:'engine_valid_until'::timestamptz) as engine_evidence
\gset
select mizizi_private.record_recording_research_observation_v1(
  :'engine_job'::uuid,'disposable-recording-worker','web','fixture-source-1','https://example.test/recording',
  repeat('f',64),'{"credit":"Fixture producer credit","artworkAvailable":true}'::jsonb,
  'candidate','Disposable factual research permission; not a media licence.',:'engine_valid_until'::timestamptz)=:'engine_evidence'::uuid as engine_replay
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
     'fixture-source-2','https://example.test/recording',repeat('a',64),f,'candidate',
     'Disposable negative test permission.',clock_timestamp()+interval '1 day');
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
