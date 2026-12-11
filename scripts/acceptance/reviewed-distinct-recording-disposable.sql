-- Local disposable behavioral acceptance only. Never execute on a linked DB.
-- All fixture state, JWT claim simulation, operation authority and data changes
-- live in one transaction that is rolled back before the container is removed.
\set ON_ERROR_STOP on
\set VERBOSITY verbose
begin;
set local session authorization postgres;
set local statement_timeout = '60s';
set local lock_timeout = '3s';
do $fixture$
declare
  u uuid := gen_random_uuid(); a uuid := gen_random_uuid();
  t uuid := gen_random_uuid(); p uuid := gen_random_uuid();
  r uuid := gen_random_uuid(); pr uuid := gen_random_uuid();
  rv uuid := gen_random_uuid(); standing uuid; grant_id uuid; op uuid;
  old_peer text; old_track jsonb; old_members jsonb; old_credits jsonb;
  old_redirects jsonb; old_release jsonb;
  cap text; receipt jsonb; payload jsonb; plan jsonb; execution record; verification record;
  fp text; key text := 'wk-reviewed-fixture-'||gen_random_uuid()::text;
  target_slug constant text := 'wk-fixture-intro-project-a';
  base_slug constant text := 'wk-fixture-intro';
begin
  if session_user <> 'postgres' then raise exception 'Fixture requires the local postgres executor session'; end if;
  if exists(select 1 from platform_private.registry_operation_types where operation_key='registry.track_slug.canonicalize' and operation_version=1 and enabled)
    or exists(select 1 from platform_private.system_actor_capability_grants where actor_key='mizizi' and status='active' and revoked_at is null and expires_at>now())
    or exists(select 1 from platform_private.registry_execution_grants where actor_key='mizizi' and status='active' and consumed_at is null and revoked_at is null and expires_at>now()) then
    raise exception 'Fixture requires disabled operation and zero live MIZIZI grants at rest';
  end if;
  -- The accepted broker requires an explicit executor binding. Enable only the
  -- local fixture's postgres binding if necessary, inside this rollback.
  if not exists(select 1 from platform_private.system_actor_executor_bindings where actor_key='mizizi' and executor_kind='database_role' and executor_key='postgres' and status='active') then
    update platform_private.system_actor_executor_bindings set status='active' where actor_key='mizizi' and executor_kind='database_role' and executor_key='postgres';
    if not found then raise exception 'Expected postgres executor binding is absent'; end if;
  end if;
  perform mizizi_private.assert_executor_v1();
  insert into auth.users(id,is_sso_user,is_anonymous) values(u,false,false);
  insert into public.user_role_assignments(user_id,role_key,status,notes)
    values(u,'registry_editor','active','Rollback-only distinct recording fixture');
  perform set_config('request.jwt.claim.sub',u::text,true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',u::text,'role','authenticated')::text,true);
  if auth.uid() is distinct from u or not public.current_user_has_capability('manage_registry') then raise exception 'Fixture caller lacks manage_registry'; end if;
  insert into public.registry_artists(id,slug,display_name,normalized_name,status)
    values(a,'wk-fixture-distinct-artist','WK Fixture Distinct Artist',platform_private.registry_identity_normalize_text_v1('WK Fixture Distinct Artist'),'active');
  insert into public.registry_releases(id,slug,title,normalized_title,release_type,status) values
    (r,'project-a','Project A',platform_private.registry_identity_normalize_text_v1('Project A'),'album','active'),
    (pr,'project-b','Project B',platform_private.registry_identity_normalize_text_v1('Project B'),'album','active');
  insert into public.registry_release_artists(release_id,artist_id,artist_slug,artist_name_text,role,is_primary,is_featured,credit_order,source,confidence,status,metadata)
    select id,a,'wk-fixture-distinct-artist','WK Fixture Distinct Artist','primary',true,false,1,'fixture',100,'active','{}'::jsonb from public.registry_releases where id in(r,pr);
  insert into public.registry_tracks(id,slug,title,normalized_title,isrc,release_id,duration_ms,status) values
    (t,base_slug,'WK Fixture Intro',platform_private.registry_identity_normalize_text_v1('WK Fixture Intro'),'KEWAK2699101',r,12000,'active'),
    (p,base_slug,'WK Fixture Intro',platform_private.registry_identity_normalize_text_v1('WK Fixture Intro'),'KEWAK2699102',pr,60000,'active');
  insert into public.registry_track_artists(track_id,artist_id,artist_slug,artist_name_text,role,is_primary,is_featured,credit_order,source,confidence,status,metadata)
    select id,a,'wk-fixture-distinct-artist','WK Fixture Distinct Artist','primary',true,false,1,'fixture',100,'active','{}'::jsonb from public.registry_tracks where id in(t,p);
  insert into public.registry_release_tracks(release_id,track_id,disc_number,track_number,source,confidence,status,metadata) values
    (r,t,1,1,'fixture',100,'active','{}'),(pr,p,1,1,'fixture',100,'active','{}');
  insert into public.registry_review_items(id,review_key,entity_type,entity_id,review_type,status,title,source_table,source_id,source_payload,candidate_payload) values
    (rv,key,'track',t,'mizizi_data_hygiene','open','Rollback-only reviewed distinct recording','registry_tracks',t::text,
      jsonb_build_object('ruleId','track_recording_identity_conflict','ruleVersion','1.3.0','currentValue',t::text,'evidence',jsonb_build_object('peers',jsonb_build_array(jsonb_build_object('id',p,'slug',base_slug,'title','WK Fixture Intro','sharedPrimaryArtistSlug','wk-fixture-distinct-artist')))),
      jsonb_build_object('proposedValue','human_review_required'));
  old_peer:=platform_private.registry_subject_state_fingerprint('track',p);
  select to_jsonb(x) into old_track from public.registry_tracks x where id=t;
  select jsonb_agg(to_jsonb(m) order by m.id) into old_members from public.registry_release_tracks m where track_id in(t,p);
  select jsonb_agg(to_jsonb(c) order by c.id) into old_credits from public.registry_track_artists c where track_id in(t,p);
  select jsonb_agg(to_jsonb(x) order by x.id) into old_release from public.registry_releases x where id in(r,pr);
  select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text),'[]'::jsonb) into old_redirects from public.wk_slug_redirects x;
  fp:=platform_private.registry_subject_state_fingerprint('track',t);
  payload:=jsonb_build_object('canonicalSlug',target_slug,'semanticDistinction','Fixture owner confirms distinct recordings on Project A and Project B.','releaseId',r);
  begin
    perform * from mizizi_private.track_slug_plan_v1(t);
    raise exception 'FAIL: unreviewed collision was eligible';
  exception when insufficient_privilege then
    if sqlerrm <> 'Track is not an eligible MIZIZI slug canonicalization target.' then raise; end if;
  end;
  raise notice 'REGISTRY_BEHAVIOR_UNREVIEWED_REFUSED=PASS';
  begin
    perform public.admin_record_public_music_identity_track_review_decision_v1(rv,'public_music_identity_distinct_recording',payload||jsonb_build_object('releaseId',pr),fp,'Wrong project test');
    raise exception 'FAIL: wrong Release accepted';
  exception when check_violation then
    if sqlerrm <> 'Reviewed project evidence requires one exact active Release membership.' then raise; end if;
  end;
  begin
    perform public.admin_record_public_music_identity_track_review_decision_v1(rv,'public_music_identity_distinct_recording',payload||jsonb_build_object('canonicalSlug','wk-fixture-intro-random'),fp,'Unsupported slug test');
    raise exception 'FAIL: unsupported slug accepted';
  exception when check_violation then
    if sqlerrm <> 'Approved slug does not match the exact project-backed distinction.' then raise; end if;
  end;
  begin
    perform public.admin_record_public_music_identity_track_review_decision_v1(rv,'public_music_identity_distinct_recording',payload||jsonb_build_object('evidenceRecordingPeerIds',jsonb_build_array(t::text)),fp,'Caller evidence injection test');
    raise exception 'FAIL: caller-supplied terminal evidence accepted';
  exception when check_violation then
    if sqlerrm <> 'Distinct-recording decision must bind only the exact reviewed project and canonical slug.' then raise; end if;
  end;
  if exists(select 1 from public.registry_canonicalization_decisions where review_item_id=rv) then raise exception 'Rejected decisions left records'; end if;
  raise notice 'REGISTRY_BEHAVIOR_PROJECT_AND_SLUG_DENIAL=PASS';
  receipt:=public.admin_record_public_music_identity_track_review_decision_v1(rv,'public_music_identity_distinct_recording',payload,fp,'Rollback-only approved distinct recording');
  if receipt->>'reviewStatus' is distinct from 'open' or receipt->>'canonicalEntitiesChanged' is distinct from 'false' or receipt->>'decisionId' is null then raise exception 'Decision receipt drift'; end if;
  if platform_private.registry_subject_state_fingerprint('track',t) is distinct from fp then raise exception 'Decision unexpectedly changed Track'; end if;
  -- Check the actual stored decision before creating any execution authority.
  if not exists(select 1 from public.registry_canonicalization_decisions d
     where d.id=(receipt->>'decisionId')::uuid and d.review_item_id=rv
       and d.after_payload->>'evidencePrimaryArtistSlug'='wk-fixture-distinct-artist'
       and d.after_payload->>'evidenceRecordingIdentityReviewId'=rv::text
       and d.after_payload->'evidenceRecordingPeerIds'=jsonb_build_array(p::text)
       and d.after_payload->'evidenceFeaturedArtistSlugs'='[]'::jsonb
       and d.after_payload->'canonicalEntitiesChanged'='false'::jsonb
       and d.after_payload->'reviewResolved'='false'::jsonb
       and d.after_payload->'redirectMutation'='false'::jsonb
       and d.after_payload#>'{reviewedDistinctSlugEvidence,reviewedPeerIds}'=d.after_payload->'evidenceRecordingPeerIds') then
    raise exception 'Recorded distinct decision terminal evidence payload is incomplete';
  end if;
  raise notice 'REGISTRY_BEHAVIOR_TERMINAL_PAYLOAD=PASS';
  select capability_key into strict cap from platform_private.registry_operation_types where operation_key='registry.track_slug.canonicalize' and operation_version=1;
  perform public.admin_set_mizizi_stewardship_operation_enabled_v1('registry.track_slug.canonicalize',true,'Rollback-only fixture');
  standing:=public.admin_issue_mizizi_stewardship_capability_grant_v1(cap,now()+interval '10 minutes','Rollback-only fixture');
  select g.execution_grant_id,g.plan_payload into strict grant_id,plan from mizizi_private.issue_stewardship_execution_grant_v1('registry.track_slug.canonicalize',t::text,key) g;
  if plan->>'proposed_slug' is distinct from target_slug or plan->>'track_id' is distinct from t::text or plan#>>'{reviewed_distinct,decisionId}' is distinct from receipt->>'decisionId' or plan#>>'{reviewed_distinct,evidence,releaseId}' is distinct from r::text or plan->>'rule_id' is distinct from 'track_recording_identity_conflict' then raise exception 'Exact grant binding mismatch'; end if;
  raise notice 'REGISTRY_BEHAVIOR_RECORDED_DECISION_AND_GRANT=PASS';
  -- The inner exception block rolls back the evidence change and any attempted
  -- operation state, allowing the exact original grant to be used afterward.
  begin
    update public.registry_releases set title='Changed Fixture Project',updated_at=clock_timestamp() where id=r;
    perform * from mizizi_private.execute_stewardship_operation_v2(grant_id);
    raise exception 'FAIL: stale Release evidence executed';
  exception when serialization_failure then
    if sqlerrm not in ('Reviewed distinct Release, peer or credit evidence drifted.','Exact reviewed distinct-recording grant binding drifted.') then raise; end if;
  end;
  if platform_private.registry_subject_state_fingerprint('track',t) is distinct from fp then raise exception 'Stale grant altered Track'; end if;
  raise notice 'REGISTRY_BEHAVIOR_STALE_EVIDENCE_REFUSED=PASS';
  select * into strict execution from mizizi_private.execute_stewardship_operation_v2(grant_id);
  op:=execution.operation_id;
  if op is null or execution.operation_status is distinct from 'succeeded' or execution.idempotent_replay then raise exception 'Initial executor receipt invalid'; end if;
  select * into strict verification from mizizi_private.verify_stewardship_operation_v2(op);
  if verification.verifier_status is distinct from 'passed' then raise exception 'Independent verifier did not pass'; end if;
  if (select to_jsonb(x)-array['slug','updated_at']::text[] from public.registry_tracks x where id=t) is distinct from (old_track-array['slug','updated_at']::text[])
    or (select slug from public.registry_tracks where id=t) is distinct from target_slug
    or platform_private.registry_subject_state_fingerprint('track',p) is distinct from old_peer
    or (select jsonb_agg(to_jsonb(m) order by m.id) from public.registry_release_tracks m where track_id in(t,p)) is distinct from old_members
    or (select jsonb_agg(to_jsonb(c) order by c.id) from public.registry_track_artists c where track_id in(t,p)) is distinct from old_credits
    or (select jsonb_agg(to_jsonb(x) order by x.id) from public.registry_releases x where id in(r,pr)) is distinct from old_release
    or (select coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text),'[]'::jsonb) from public.wk_slug_redirects x) is distinct from old_redirects then raise exception 'Preserved recording/Release/credit/redirect boundary violated'; end if;
  if (select count(*) from public.registry_tracks x join public.registry_track_artists c on c.track_id=x.id and c.is_primary and c.status='active' where x.status='active' and c.artist_slug='wk-fixture-distinct-artist' and x.slug=base_slug)<>1
    or (select count(*) from public.registry_tracks x join public.registry_track_artists c on c.track_id=x.id and c.is_primary and c.status='active' where x.status='active' and c.artist_slug='wk-fixture-distinct-artist' and x.slug=target_slug)<>1 then raise exception 'Exact stored slug scopes did not become unique'; end if;
  raise notice 'REGISTRY_BEHAVIOR_EXECUTOR_VERIFIER_AND_PRESERVATION=PASS';
  select * into strict execution from mizizi_private.execute_stewardship_operation_v2(grant_id);
  if execution.operation_id is distinct from op or not coalesce(execution.idempotent_replay,false) or execution.operation_status is distinct from 'succeeded' then raise exception 'Exact execution replay failed'; end if;
  if (select count(*) from platform_private.registry_operation_write_events where operation_id=op)<>1 then raise exception 'Duplicate canonical write event'; end if;
  if (select status from public.registry_review_items where id=rv) is distinct from 'open' then raise exception 'Execution improperly finalized review'; end if;
  -- A verified mutation is necessary, but not sufficient if evidence has drifted.
  begin
    perform public.admin_finalize_public_music_identity_track_review_v1(rv,(receipt->>'decisionId')::uuid,null,null,'Missing operation test');
    raise exception 'FAIL: missing verified operation accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    update public.registry_tracks set duration_ms=duration_ms+1 where id=t;
    perform public.admin_finalize_public_music_identity_track_review_v1(rv,(receipt->>'decisionId')::uuid,op,null,'Stale Track test');
    raise exception 'FAIL: changed Track accepted';
  exception when check_violation then
    if sqlerrm <> 'Reviewed distinct finalization Track state drifted.' then raise; end if;
  end;
  begin
    update public.registry_releases set title='Changed Fixture Project A' where id=r;
    perform public.admin_finalize_public_music_identity_track_review_v1(rv,(receipt->>'decisionId')::uuid,op,null,'Stale Release test');
    raise exception 'FAIL: changed Release accepted';
  exception when check_violation then
    if sqlerrm <> 'Reviewed distinct finalization Release, credit or review evidence drifted.' then raise; end if;
  end;
  begin
    update public.registry_review_items set status='resolved' where id=rv;
    raise exception 'FAIL: standalone review resolved outside finalizer';
  exception when insufficient_privilege then null;
  end;
  if (select status from public.registry_review_items where id=rv) is distinct from 'open' then raise exception 'Failed finalization closed review'; end if;
  receipt:=public.admin_finalize_public_music_identity_track_review_v1(rv,(receipt->>'decisionId')::uuid,op,null,'Rollback-only verified distinct slug finalization');
  if receipt->>'reviewStatus' is distinct from 'resolved' or receipt->>'verifiedOperationId' is distinct from op::text
     or (select status from public.registry_review_items where id=rv) is distinct from 'resolved'
     or (select resolution_payload->>'verifiedOperationId' from public.registry_review_items where id=rv) is distinct from op::text
     or (select metadata->>'reviewResolved' from public.registry_canonicalization_decisions where id=(receipt->>'decisionId')::uuid) is distinct from 'true'
     or (select slug from public.registry_tracks where id=t) is distinct from target_slug
     or platform_private.registry_subject_state_fingerprint('track',p) is distinct from old_peer then
    raise exception 'Exact reviewed distinct finalization postcondition failed';
  end if;
  raise notice 'REGISTRY_BEHAVIOR_REVIEW_FINALIZATION=PASS';
  perform public.admin_revoke_mizizi_stewardship_capability_grant_v1(standing,'Rollback-only fixture complete');
  perform public.admin_set_mizizi_stewardship_operation_enabled_v1('registry.track_slug.canonicalize',false,'Rollback-only fixture complete');
  raise notice 'REGISTRY_BEHAVIOR_IDEMPOTENT_REPLAY=PASS';
end
$fixture$;
rollback;
-- Check actual rollback, not just that the successful path returned.
do $rollback_verify$
begin
  if exists(select 1 from public.registry_artists where slug='wk-fixture-distinct-artist') or exists(select 1 from public.registry_tracks where slug in ('wk-fixture-intro','wk-fixture-intro-project-a')) or exists(select 1 from platform_private.registry_operation_types where operation_key='registry.track_slug.canonicalize' and operation_version=1 and enabled) or exists(select 1 from platform_private.system_actor_capability_grants where actor_key='mizizi' and status='active' and revoked_at is null and expires_at>now()) or exists(select 1 from platform_private.registry_execution_grants where actor_key='mizizi' and status='active' and consumed_at is null and revoked_at is null and expires_at>now()) then raise exception 'Rollback fixture residue or authority window remains'; end if;
  raise notice 'REGISTRY_BEHAVIOR_ROLLBACK=PASS';
end
$rollback_verify$;
