-- Run only in disposable PostgreSQL. All fixture data is rolled back.
\set ON_ERROR_STOP on
begin;
do $test$
declare g uuid; rec uuid:='8bc40000-0000-4000-8000-000000000001';
 det uuid:='8bc40000-0000-4000-8000-000000000002';
 policy text:='9ca4015af2d5b5e5e9031ede676cd21262f0733ec258d082898c49889f4a3011';
 reason text;
begin
 if has_function_privilege('anon','public.admin_start_mizizi_recording_research_grant_v1(uuid)','execute')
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
