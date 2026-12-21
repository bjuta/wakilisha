-- Read-only reuse of verified Admin discography snapshots for the retained cohort.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

create function mizizi_private.read_recording_discography_cohort_v1()
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
 b mizizi_private.recording_admin_dispatches_v1%rowtype;
 x jsonb; a jsonb; s jsonb; d platform_private.charts2_recording_determination_events_v1%rowtype;
 did uuid; n integer; e platform_private.registry_evidence_assertions%rowtype;
 album_id text; song_id text; links jsonb; snapshot jsonb; result jsonb:='[]'::jsonb;
begin
 if mizizi_private.is_recording_worker_login_v1() is not true then
  raise exception 'Restricted worker session required' using errcode='42501'; end if;
 select * into strict b from mizizi_private.recording_admin_dispatches_v1
 where id='4df6e46e-a513-4df7-814d-f7fae4e4ef23'
  and policy_sha='9ca4015af2d5b5e5e9031ede676cd21262f0733ec258d082898c49889f4a3011'
  and admitted_at is not null;
 if jsonb_array_length(b.cohort)<>100 or
  (select count(distinct q.value->>'jobId') from jsonb_array_elements(b.cohort) q)<>100 then
  raise exception 'Unexpected cohort' using errcode='55000'; end if;
 for x in select value from jsonb_array_elements(b.cohort) order by value->>'jobId' loop
  a:=mizizi_private.recording_isrc_chart_anchored_assessment_v1((x->>'jobId')::uuid);
  if a is null or a->>'recording_id' is distinct from x->>'recordingId' then
   result:=result||jsonb_build_array(jsonb_build_object('recordingId',x->>'recordingId','status','deferred')); continue;
  end if;
  select * into strict d from platform_private.charts2_recording_determination_events_v1
   where id=(a->>'determination_id')::uuid;
  s:=jsonb_build_object('recordingId',a->>'recording_id','caseId',a->>'case_id',
   'workspaceId',a->>'workspace_id','caseRevision',a->>'case_revision',
   'determinationEventId',a->>'determination_id','determinationRevision',a->>'determination_revision',
   'policySha',a->>'research_policy_sha');
  select count(*),(array_agg(v.id order by v.id))[1] into n,did
   from platform_private.registry_evidence_assertions v
   join platform_private.registry_mutation_operations o on o.id::text=v.claim_payload->>'operation_id'
   where v.subject_type='recording' and v.subject_id=(a->>'recording_id')::uuid
    and v.claim_key='registry.recording.isrc.admission' and v.claim_payload->'assessment'=a
    and o.status='succeeded' and o.verifier_status='passed' and o.result_payload->>'decision_id'=v.id::text;
  if n<>1 or mizizi_private.recording_isrc_decision_current_v1(s,did) is not true then
   result:=result||jsonb_build_array(jsonb_build_object('recordingId',x->>'recordingId','status','deferred')); continue;
  end if;
  select v.* into e from platform_private.registry_evidence_assertions v
   where v.id::text in (select q->>'id' from jsonb_array_elements(a->'evidence') q)
    and v.claim_payload->>'provider'='apple_music'
    and v.claim_payload->>'standing'='candidate';
  song_id:=e.claim_payload->>'provider_object_id';
  album_id:=substring(split_part(e.source_ref,'?',1) from '^https://music[.]apple[.]com/[a-zA-Z-]+/album/(?:[^/]+/)?([0-9]{4,24})$');
  if song_id is null or album_id is null or
    substring(e.source_ref from '[?&]i=([0-9]+)') is distinct from song_id then
   result:=result||jsonb_build_array(jsonb_build_object('recordingId',x->>'recordingId','status','deferred')); continue;
  end if;
  select coalesce(jsonb_agg(distinct jsonb_build_object('releaseId',r.id,'trackId',t.id,
    'appleAlbumId',album_id,'isrc',upper(t.isrc),'releaseActive',true,'trackActive',true,'membershipActive',true)),'[]'::jsonb)
   into links from public.registry_releases r
   join public.registry_release_tracks rt on rt.release_id=r.id and rt.status='active'
   join public.registry_tracks t on t.id=rt.track_id and t.status='active'
   where r.status='active' and r.metadata->>'apple_music_album_id'=album_id
    and upper(btrim(t.isrc))=a->>'isrc';
  -- Reuse only authenticated, immutable Admin snapshots with matching fingerprints.
  select jsonb_build_object('snapshotId',p.id,'fingerprint',p.observation_fingerprint,'album',al.value)
   into snapshot from platform_private.registry_discography_provider_snapshots p
   cross join lateral jsonb_array_elements(p.observation->'albums') al
   where p.provider='apple_music' and p.storefront='ke'
    and p.recorded_by_principal_key='user:'||p.recorded_by_user_id::text
    and al.value->>'apple_music_id'=album_id
    and p.observation_fingerprint=platform_private.registry_discography_observation_fingerprint_v1(p.observation)
   order by p.acquired_at desc,p.id desc limit 1;
  result:=result||jsonb_build_array(jsonb_build_object('recordingId',x->>'recordingId','status','inspect',
   'isrc',a->>'isrc','songId',song_id,'sourceRef',e.source_ref,'isrcDecisionId',did,
   'evidenceId',e.id,'registryLinks',links,'snapshot',snapshot));
  snapshot:=null;
 end loop;
 return result;
end $$;
revoke all on function mizizi_private.read_recording_discography_cohort_v1()
 from public,anon,authenticated,service_role,mizizi_executor,mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.read_recording_discography_cohort_v1() to mizizi_worker_a,mizizi_worker_b;
commit;
