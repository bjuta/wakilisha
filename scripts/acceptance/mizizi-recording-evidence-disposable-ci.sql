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
\\gset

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
