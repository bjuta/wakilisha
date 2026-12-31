-- Run only in disposable PostgreSQL. All fixture data is rolled back.
\set ON_ERROR_STOP on
begin;
do $test$
declare g uuid; rec uuid:='8bc40000-0000-4000-8000-000000000001';
 det uuid:='8bc40000-0000-4000-8000-000000000002';
 policy text:='2380b4c4029ec08a76754bd24af687a562120c4d7baf1e53527bc45b0e7a9ef7';
 reason text;
begin
 if has_function_privilege('anon','public.admin_admit_mizizi_recording_provider_link_v1(uuid,uuid,uuid,text)','execute')
  or has_function_privilege('mizizi_worker_a','public.admin_admit_mizizi_recording_provider_link_v1(uuid,uuid,uuid,text)','execute')
  or has_function_privilege('anon','public.admin_start_mizizi_recording_research_grant_v1(uuid)','execute')
  or not has_function_privilege('authenticated','public.admin_start_mizizi_recording_research_grant_v1(uuid)','execute')
  or has_table_privilege('authenticated','mizizi_private.recording_research_grants_v1','insert')
  or has_table_privilege('mizizi_worker_a','mizizi_private.recording_research_grants_v1','insert')
  or not has_function_privilege('mizizi_worker_a','mizizi_private.admit_recording_research_grant_v1(uuid,text)','execute')
  or has_function_privilege('authenticated','mizizi_private.admit_recording_research_grant_v1(uuid,text)','execute')
 then raise exception 'Grant privileges drifted'; end if;
 insert into mizizi_private.recording_research_grants_v1
  (target_mode,targets,dimensions,policy_sha,expires_at,reason,approved_by,approved_session)
 values('selection',jsonb_build_array(jsonb_build_object('recordingId',rec,'determinationEventId',det,
  'determinationRevision',1)),array['identity','isrc'],policy,now()+interval '1 hour',
  'Disposable research grant test','8bc40000-0000-4000-8000-000000000003',
  '8bc40000-0000-4000-8000-000000000004') returning id into g;
 reason:='charts.recording.research:'||det||':1:'||policy||':'||g;
 if mizizi_private.recording_research_grant_reason_v1(reason,rec,det,1) then
  raise exception 'Unstarted grant accepted'; end if;
 insert into mizizi_private.recording_research_grant_requests_v1(grant_id,requested_by)
 values(g,'8bc40000-0000-4000-8000-000000000003');
 if not mizizi_private.recording_research_grant_reason_v1(reason,rec,det,1)
  or mizizi_private.recording_research_grant_reason_v1(reason,rec,det,2)
  or mizizi_private.recording_research_grant_reason_v1(reason,det,det,1)
 then raise exception 'Grant target binding failed'; end if;
 insert into mizizi_private.recording_research_grant_revocations_v1(grant_id,revoked_by,reason)
 values(g,'8bc40000-0000-4000-8000-000000000003','Disposable revocation test');
 if mizizi_private.recording_research_grant_reason_v1(reason,rec,det,1) then
  raise exception 'Revoked grant accepted'; end if;
 if not mizizi_private.recording_research_media_ref_v1('apple_music','artworkRef','https://is1-ssl.mzstatic.com/image/thumb/example.jpg')
  or mizizi_private.recording_research_media_ref_v1('apple_music','artworkRef','https://evil.example/mzstatic.com/image')
  or mizizi_private.recording_research_media_ref_v1('spotify','previewRef','https://p.scdn.co/audio?token=secret')
 then raise exception 'Media reference boundary failed'; end if;
end $test$;
rollback;
\echo MIZIZI_RECORDING_GRANT_BOUNDARIES=PASS

-- Exercise the authenticated approval and restricted-worker admission path.
-- All identities, determinations, jobs and grants exist only in this transaction.
begin;
insert into auth.users(id,email,aud,role) values
 ('8bc41000-0000-4000-8000-000000000001','mizizi-grant-fixture@example.invalid','authenticated','authenticated');
insert into auth.sessions(id,user_id) values
 ('8bc41000-0000-4000-8000-000000000002','8bc41000-0000-4000-8000-000000000001');
insert into public.user_role_assignments(user_id,role_key,status)
 values('8bc41000-0000-4000-8000-000000000001','administrator','active');
insert into mizizi_private.workspace_memberships
 (workspace_id,user_id,member_role,grant_source,granted_by,last_changed_by,change_reason)
 select id,'8bc41000-0000-4000-8000-000000000001','steward','internal_bootstrap',
  '8bc41000-0000-4000-8000-000000000001','8bc41000-0000-4000-8000-000000000001',
  'Disposable grant lifecycle verification'
 from mizizi_private.workspaces where workspace_key='wakilisha-internal' and status='active';
insert into public.registry_artists(id,slug,display_name,normalized_name,status)
 values('8bc41000-0000-4000-8000-000000000010','mizizi-fixture-artist','Fixture Artist','fixture artist','active');
insert into public.registry_releases(id,slug,title,normalized_title,status,release_date,release_date_precision)
 values('8bc41000-0000-4000-8000-000000000009','mizizi-grant-fixture-release','Fixture Album','fixture album','active','2021-01-02','day');
insert into public.registry_media_assets(id,slug,url,media_kind,status,asset_purpose,rights_status,country_code)
 values('8bc41000-0000-4000-8000-000000000011','mizizi-fixture-artwork',
  'https://is1-ssl.mzstatic.com/fixture.jpg','image','active','track_artwork','licensed','KE');
insert into public.registry_tracks(id,slug,title,normalized_title,status,release_id,artwork_url)
 values('8bc41000-0000-4000-8000-000000000008','mizizi-grant-fixture-track','Grant fixture','grant fixture','active','8bc41000-0000-4000-8000-000000000009','https://is1-ssl.mzstatic.com/fixture.jpg');
insert into platform_private.charts2_recording_determination_events_v1
 (id,recording_id,revision,previous_event_id,request_id,request_sha256,actor_id,canonical_track_id,
  state,appearances,assertions,review_note,evidence_url)
 values('8bc41000-0000-4000-8000-000000000004','8bc41000-0000-4000-8000-000000000003',1,null,
  '8bc41000-0000-4000-8000-000000000005',repeat('a',64),'8bc41000-0000-4000-8000-000000000001','8bc41000-0000-4000-8000-000000000008',
  'confirmed','[{"rank":1,"receipt_id":"8bc41000-0000-4000-8000-000000000006","source_key":"apple_ke","provider_key":"apple_music","provider_track_id":"1846452662","reuse":false}]',
  '[{"field":"title","value":"Grant fixture"},{"field":"artist_display","value":"Fixture Artist"}]',
  'Disposable grant lifecycle verification with exact target and actor','https://example.test/grant-fixture');
select set_config('request.jwt.claims','{"sub":"8bc41000-0000-4000-8000-000000000001","role":"authenticated","session_id":"8bc41000-0000-4000-8000-000000000002"}',true);
select set_config('request.jwt.claim.sub','8bc41000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claim.role','authenticated',true);
set local role authenticated;
select public.admin_approve_mizizi_recording_research_grant_v1(
 'selection',null,null,array['8bc41000-0000-4000-8000-000000000003'::uuid],
 array['identity','isrc','registry'],'2380b4c4029ec08a76754bd24af687a562120c4d7baf1e53527bc45b0e7a9ef7',
 now()+interval '1 hour','Disposable grant lifecycle verification') as grant_id
\gset
select public.admin_start_mizizi_recording_research_grant_v1(:'grant_id'::uuid);
reset role;
set session authorization mizizi_worker_a;
select set_config('wk.grant_id',:'grant_id',true);
select set_config('wk.cohort',coalesce(jsonb_agg(x.result),'[]'::jsonb)::text,true)
 from mizizi_private.admit_recording_research_grant_v1(:'grant_id'::uuid,
  '2380b4c4029ec08a76754bd24af687a562120c4d7baf1e53527bc45b0e7a9ef7') x(result);
do $test$
begin
 if jsonb_array_length(current_setting('wk.cohort')::jsonb)<>1
  or current_setting('wk.cohort')::jsonb->0->>'recordingId'<>'8bc41000-0000-4000-8000-000000000003'
 then raise exception 'Grant admitted an unexpected target'; end if;
end $test$;
-- The worker must be able to claim and read the exact bound job, including
-- dimension restrictions. This exercises the leased subject guard, not just
-- the grant admission function.
select set_config('wk.job_id',current_setting('wk.cohort')::jsonb->0->>'jobId',true);
do $test$
declare claimed uuid; subject jsonb;
begin
 select job_id into strict claimed from public.mizizi_claim_recording_research_jobs_v1(
  array[current_setting('wk.job_id')::uuid],'fixture-worker',1,600);
 subject:=mizizi_private.read_recording_research_job_v1(claimed,'fixture-worker');
 if subject->'grantDimensions' is distinct from '["identity","isrc","registry"]'::jsonb
   or subject->>'recordingId' is distinct from '8bc41000-0000-4000-8000-000000000003'
 then raise exception 'Worker subject differs from grant'; end if;
 if subject ? 'registryKnowledge' then
  if subject#>>'{registryKnowledge,lookupStatus}'<>'confirmed'
    or jsonb_array_length(subject#>'{registryKnowledge,dimensions}')<>9
    or not (subject#>'{registryKnowledge,satisfiedDimensions}') ? 'registry'
    or subject#>>'{registryKnowledge,mutationAllowed}'<>'false'
  then raise exception 'Bound Registry knowledge missing'; end if;
  begin
   perform mizizi_private.record_recording_research_source_attempt_v1(claimed,'fixture-worker','apple_music','registry_satisfied',0,0);
   raise exception 'Incomplete grant incorrectly marked Registry satisfied';
  exception when sqlstate '42501' then null;
  end;
 end if;
end $test$;
reset session authorization;
set local role authenticated;
select public.admin_revoke_mizizi_recording_research_grant_v1(:'grant_id'::uuid,'Disposable grant revocation verification');
do $test$
begin
 begin
  perform public.admin_admit_mizizi_recording_provider_link_v1(current_setting('wk.grant_id')::uuid,
   '8bc41000-0000-4000-8000-000000000003','8bc41000-0000-4000-8000-000000000007',
   'Disposable revoked grant verification');
  raise exception 'Revoked provider review was accepted';
 exception when sqlstate '42501' then null;
 end;
end $test$;
reset role;
set session authorization mizizi_worker_a;
do $test$
begin
 begin
  perform mizizi_private.read_recording_research_job_v1(current_setting('wk.job_id')::uuid,'fixture-worker');
  raise exception 'Revoked running subject was accepted';
 exception when sqlstate '55000' then null;
 end;
 begin
  perform * from mizizi_private.admit_recording_research_grant_v1(current_setting('wk.grant_id')::uuid,
    '2380b4c4029ec08a76754bd24af687a562120c4d7baf1e53527bc45b0e7a9ef7');
  raise exception 'Revoked grant was accepted';
 exception when sqlstate '55000' then null;
 end;
end $test$;
reset session authorization;
-- A running revoked job must terminate even when the worker requests a retry.
set session authorization mizizi_worker_a;
select public.mizizi_fail_case_research_job_v1(current_setting('wk.job_id')::uuid,
 'fixture-worker','Grant revoked',true,60);
reset session authorization;
do $test$
begin
 if (select status from platform_private.jobs where id=current_setting('wk.job_id')::uuid)<>'dead_letter'
 then raise exception 'Revoked job did not terminate'; end if;
end $test$;
-- A second scoped grant exercises an actual provider observation through the
-- existing Registry provider-link authority. The entire fixture rolls back.
set local role authenticated;
select public.admin_approve_mizizi_recording_research_grant_v1(
 'selection',null,null,array['8bc41000-0000-4000-8000-000000000003'::uuid],
 array['identity','registry','release','credits','artwork'],'2380b4c4029ec08a76754bd24af687a562120c4d7baf1e53527bc45b0e7a9ef7',
 now()+interval '1 hour','Disposable provider review verification') as grant_two
\gset
select public.admin_start_mizizi_recording_research_grant_v1(:'grant_two'::uuid);
reset role;
set session authorization mizizi_worker_a;
select set_config('wk.grant_two',:'grant_two',true);
select set_config('request.jwt.claims','{}',true),set_config('request.jwt.claim.role','',true);
do $test$
declare cohort jsonb; job uuid; eid uuid; sid uuid; rid uuid; completion jsonb;
begin
 select jsonb_agg(x.result) into cohort from mizizi_private.admit_recording_research_grant_v1(
  current_setting('wk.grant_two')::uuid,'2380b4c4029ec08a76754bd24af687a562120c4d7baf1e53527bc45b0e7a9ef7') x(result);
 job:=(cohort->0->>'jobId')::uuid;
 rid:=(cohort->0->>'recordingId')::uuid;
 perform * from public.mizizi_claim_recording_research_jobs_v1(array[job],'fixture-worker-two',1,600);
 perform mizizi_private.reserve_recording_research_requests_v1(job,'fixture-worker-two',1);
 eid:=mizizi_private.record_recording_research_observation_v1(job,'fixture-worker-two','apple_music',
  '99999999999999','https://music.apple.com/ke/song/99999999999999',repeat('b',64),
  '{"title":"Grant fixture","artist":"Fixture Artist","releaseTitle":"Fixture Album","releaseDate":"2020-01-02","trackNumber":2,"artworkAvailable":true,"artworkRef":"https://is1-ssl.mzstatic.com/fixture.jpg"}'::jsonb,'candidate');
 sid:=(cohort->0->>'caseId')::uuid;
 perform set_config('request.jwt.claims','{}',true);
 perform set_config('request.jwt.claim.role','',true);
 if coalesce(current_setting('request.jwt.claim.role',true),'')='service_role' then
  raise exception 'Worker role resolved as service_role after explicit claim reset';
 end if;
 completion:=public.mizizi_complete_recording_research_job_v1(job,'fixture-worker-two',
  jsonb_build_object('contract','mizizi.read_only_research_result.v1','caseId',sid,
   'status','evidence_recorded','sourceReferences',jsonb_build_array(eid)));
 if completion->>'job_status' is distinct from 'succeeded' then
  raise exception 'Verified worker completion failed'; end if;
 perform set_config('wk.grant_two_job',job::text,true);
 perform set_config('wk.grant_two_case',sid::text,true);
 perform set_config('wk.grant_two_recording',rid::text,true);
 perform set_config('wk.evidence_two',eid::text,true);
end $test$;
\echo RECORDING_WORKER_COMPLETION=PASS
reset session authorization;
select set_config('request.jwt.claims','{}',true),set_config('request.jwt.claim.role','',true);
set session authorization mizizi_worker_a;
do $test$
declare reconciled jsonb;
begin
 select x into reconciled from mizizi_private.read_recording_research_batch_results_v1(
  array[current_setting('wk.grant_two_job')::uuid]) x;
 if reconciled is null
  or not (reconciled ? 'registryContext')
  or reconciled#>>'{registryContext,trackId}' is distinct from '8bc41000-0000-4000-8000-000000000008'
  or reconciled#>>'{registryContext,trackStatus}' is distinct from 'active'
  or jsonb_typeof(reconciled#>'{registryContext,releases}') is distinct from 'array'
  or not (reconciled ? 'initialKnowledge')
 then raise exception 'Completed exact Registry context reconciliation missing'; end if;
end $test$;
reset session authorization;
set session authorization authenticator;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"8bc41000-0000-4000-8000-000000000001","role":"authenticated","session_id":"8bc41000-0000-4000-8000-000000000002"}',true),set_config('request.jwt.claim.role','authenticated',true);
select public.admin_admit_mizizi_recording_provider_link_v1(:'grant_two'::uuid,
 '8bc41000-0000-4000-8000-000000000003',current_setting('wk.evidence_two')::uuid,
 'Disposable independently reviewed provider match');
select set_config('wk.review_grant',:'grant_two',true);
select public.admin_review_mizizi_recording_artwork_v1(:'grant_two'::uuid,
 '8bc41000-0000-4000-8000-000000000003',current_setting('wk.evidence_two')::uuid,
 '8bc41000-0000-4000-8000-000000000011','Disposable independently cleared artwork verification');
select public.admin_review_mizizi_recording_profile_v1(:'grant_two'::uuid,
 '8bc41000-0000-4000-8000-000000000003',current_setting('wk.evidence_two')::uuid,
 array['releaseTitle','trackNumber','primaryArtist'],'Disposable reviewed profile verification','8bc41000-0000-4000-8000-000000000010');
select public.admin_review_mizizi_recording_profile_v1(:'grant_two'::uuid,
 '8bc41000-0000-4000-8000-000000000003',current_setting('wk.evidence_two')::uuid,
 array['trackNumber','releaseTitle','primaryArtist'],'Disposable reviewed profile verification','8bc41000-0000-4000-8000-000000000010');
reset role;
reset session authorization;
select set_config('wk.release_fingerprint',platform_private.registry_subject_state_fingerprint(
 'release','8bc41000-0000-4000-8000-000000000009'),true);
set session authorization authenticator;
set local role authenticated;
do $test$
begin
 begin
  perform public.admin_review_mizizi_recording_profile_v1(current_setting('wk.review_grant')::uuid,
   '8bc41000-0000-4000-8000-000000000003',current_setting('wk.evidence_two')::uuid,
   array['releaseDate'],'Disposable conflicting date verification',null);
  raise exception 'Unreviewed conflict accepted';
 exception when check_violation then null; end;
 begin
  perform public.admin_review_mizizi_recording_profile_v1(current_setting('wk.review_grant')::uuid,
   '8bc41000-0000-4000-8000-000000000003',current_setting('wk.evidence_two')::uuid,
   array['releaseDate'],'Disposable stale correction verification',null,repeat('0',64));
  raise exception 'Stale correction accepted';
 exception when sqlstate '55000' then null; end;
end $test$;
select public.admin_review_mizizi_recording_profile_v1(:'grant_two'::uuid,
 '8bc41000-0000-4000-8000-000000000003',current_setting('wk.evidence_two')::uuid,
 array['releaseDate'],'Disposable reviewed date correction',null,current_setting('wk.release_fingerprint'));
select public.admin_review_mizizi_recording_profile_v1(:'grant_two'::uuid,
 '8bc41000-0000-4000-8000-000000000003',current_setting('wk.evidence_two')::uuid,
 array['releaseDate'],'Disposable reviewed date correction',null,current_setting('wk.release_fingerprint'));
do $test$
begin
 if not exists(select 1 from public.registry_releases where id='8bc41000-0000-4000-8000-000000000009'
   and release_date='2020-01-02' and release_date_precision='day')
  or not exists(select 1 from public.registry_tracks where id='8bc41000-0000-4000-8000-000000000008' and track_number=2)
 then raise exception 'Reviewed profile was not applied'; end if;
 if not exists(select 1 from public.registry_tracks where id='8bc41000-0000-4000-8000-000000000008'
  and artwork_image_id='8bc41000-0000-4000-8000-000000000011')
 then raise exception 'Reviewed artwork binding missing'; end if;
 if not exists(select 1 from public.registry_track_artists where track_id='8bc41000-0000-4000-8000-000000000008'
  and artist_id='8bc41000-0000-4000-8000-000000000010' and role='primary_artist' and status='active')
 then raise exception 'Reviewed primary credit was not applied'; end if;
 begin
  perform public.admin_review_mizizi_recording_profile_v1(
   current_setting('wk.review_grant')::uuid,
   '8bc41000-0000-4000-8000-000000000003',current_setting('wk.evidence_two')::uuid,
   array['durationMs'],'Disposable out of scope verification',null);
  raise exception 'Out of scope profile accepted';
 exception when insufficient_privilege then null; end;
end $test$;
do $test$
begin
 if not exists(select 1 from public.registry_track_provider_links where
  track_id='8bc41000-0000-4000-8000-000000000008' and provider_key='apple_music'
  and provider_track_id='99999999999999' and match_status='matched') then
  raise exception 'Reviewed provider link missing'; end if;
end $test$;
reset session authorization;
-- A queued revoked grant is retired by the worker polling cleanup.
set session authorization authenticator;
set local role authenticated;
select public.admin_approve_mizizi_recording_research_grant_v1(
 'selection',null,null,array['8bc41000-0000-4000-8000-000000000003'::uuid],
 array['identity'],'2380b4c4029ec08a76754bd24af687a562120c4d7baf1e53527bc45b0e7a9ef7',
 now()+interval '1 hour','Disposable queued revocation verification') as grant_three
\gset
select public.admin_start_mizizi_recording_research_grant_v1(:'grant_three'::uuid);
reset role;
reset session authorization;
set session authorization mizizi_worker_a;
select set_config('wk.grant_three',:'grant_three',true);
do $test$
declare cohort jsonb;
begin
 select jsonb_agg(x.result) into cohort from mizizi_private.admit_recording_research_grant_v1(
  current_setting('wk.grant_three')::uuid,'2380b4c4029ec08a76754bd24af687a562120c4d7baf1e53527bc45b0e7a9ef7') x(result);
 perform set_config('wk.job_three',cohort->0->>'jobId',true);
end $test$;
reset session authorization;
set session authorization authenticator;
set local role authenticated;
select public.admin_revoke_mizizi_recording_research_grant_v1(:'grant_three'::uuid,'Disposable queued revocation verification');
reset role;
reset session authorization;
set session authorization mizizi_worker_a;
select set_config('request.jwt.claims','{}',true),set_config('request.jwt.claim.role','',true);
select mizizi_private.retire_inactive_recording_grant_jobs_v1();
reset session authorization;
do $test$
begin
 if (select status from platform_private.jobs where id=current_setting('wk.job_three')::uuid)<>'dead_letter'
 then raise exception 'Queued revoked job did not terminate'; end if;
end $test$;
rollback;
\echo MIZIZI_RECORDING_GRANT_LIFECYCLE=PASS
