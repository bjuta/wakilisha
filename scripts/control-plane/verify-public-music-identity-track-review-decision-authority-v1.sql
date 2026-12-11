do $verify$
declare
  v_context_definition text;
  v_record_definition text;
  v_resolution_guard_definition text;
begin
  if to_regprocedure(
       'public.admin_get_public_music_identity_track_review_context_v1(uuid)'
     ) is null
     or to_regprocedure(
       'public.admin_record_public_music_identity_track_review_decision_v1(uuid,text,jsonb,text,text)'
     ) is null
  then
    raise exception
      'Public Music Identity Track review decision authority is missing';
  end if;

  select pg_get_functiondef(
    'public.admin_get_public_music_identity_track_review_context_v1(uuid)'::regprocedure
  )
  into v_context_definition;

  select pg_get_functiondef(
    'public.admin_record_public_music_identity_track_review_decision_v1(uuid,text,jsonb,text,text)'::regprocedure
  )
  into v_record_definition;

  if to_regprocedure(
       'platform_private.guard_public_music_identity_track_review_resolution_v1()'
     ) is null
     or not exists (
       select 1
       from pg_trigger trigger_row
       where trigger_row.tgrelid='public.registry_review_items'::regclass
         and trigger_row.tgname=
           'registry_review_items_public_music_identity_track_resolution_guard_v1'
         and not trigger_row.tgisinternal
     )
  then
    raise exception
      'Public Music Identity review-resolution guard is missing';
  end if;

  select pg_get_functiondef(
    'platform_private.guard_public_music_identity_track_review_resolution_v1()'::regprocedure
  )
  into v_resolution_guard_definition;

  if v_context_definition not like
       '%registry_subject_state_fingerprint%'
     or v_context_definition not like
       '%track_recording_identity_conflict%'
     or v_context_definition not like
       '%track.status=''needs_review''%'
     or v_record_definition not like
       '%registry_subject_state_fingerprint%'
     or v_record_definition not like
       '%Track state changed after review context was loaded%'
  then
    raise exception
      'Track-state compare-and-set boundary is missing';
  end if;

  if v_record_definition not like
       '%track_slug_identity_noise%'
     or v_record_definition not like
       '%track_slug_credit_evidence_gap%'
     or v_record_definition not like
       '%track_recording_identity_conflict%'
     or v_record_definition not like
       '%Recording-identity review target changed after review creation.%'
     or v_record_definition not like
       '%WK_1094_SYNTHETIC_DUPLICATE_DECISION_REVIEW_BINDING_DRIFT%'
  then
    raise exception
      'Public Music Identity review rule boundary drifted';
  end if;

  if v_context_definition not like
       '%recordingIdentityPeers%'
     or v_record_definition not like
       '%{evidence,peers}%'
     or v_record_definition not like
       '%canonicalTrackId must be one of the reviewed recording-identity peers.%'
  then
    raise exception
      'Duplicate decision is not bound to the reviewed recording-identity peer set';
  end if;

  if v_record_definition not like
       '%public_music_identity_safe_slug_repair%'
     or v_record_definition not like
       '%public_music_identity_distinct_recording%'
     or v_record_definition not like
       '%public_music_identity_true_duplicate%'
     or v_record_definition not like
       '%public_music_identity_retire_unresolvable%'
     or v_record_definition not like
       '%public_music_identity_credit_correction_required%'
     or v_record_definition not like
       '%public_music_identity_needs_more_research%'
  then
    raise exception
      'Human decision vocabulary drifted';
  end if;

  if v_resolution_guard_definition not like
       '%admin_finalize_public_music_identity_track_review_v1%'
     or v_resolution_guard_definition not like
       '%public_music_identity_track_review_terminal_evidence_v1%'
     or v_resolution_guard_definition not like
       '%decisionId%'
     or v_resolution_guard_definition not like
       '%verifiedOperationId%'
     or v_resolution_guard_definition not like
       '%archiveEventId%'
     or v_resolution_guard_definition not like
       '%stale Community thread pointers%'
     or v_resolution_guard_definition not like
       '%unhandled current-pointer surface on the source Track%'
  then
    raise exception
      'Review resolution guard drifted from governed finalizer and terminal-evidence authority';
  end if;

  if v_record_definition ~*
       'update[[:space:]]+public\.registry_review_items'
     or v_record_definition ~*
       'registry_review_items[^;]*status[[:space:]]*=[[:space:]]*''resolved'''
  then
    raise exception
      'Human decision capture must not resolve the review';
  end if;

  if v_record_definition ~*
       '(insert[[:space:]]+into|update|delete[[:space:]]+from)[^;]*public\.registry_tracks'
     or v_record_definition like '%wk_slug_redirects%'
  then
    raise exception
      'Human decision capture gained canonical Track or redirect mutation authority';
  end if;

  if not has_function_privilege(
       'authenticated',
       'public.admin_get_public_music_identity_track_review_context_v1(uuid)',
       'EXECUTE'
     )
     or not has_function_privilege(
       'authenticated',
       'public.admin_record_public_music_identity_track_review_decision_v1(uuid,text,jsonb,text,text)',
       'EXECUTE'
     )
  then
    raise exception
      'Authenticated Admin RPC execution privilege is missing';
  end if;

  raise notice
    'PUBLIC_MUSIC_IDENTITY_TRACK_REVIEW_DECISION_AUTHORITY_V1_PASS';
end
$verify$;


-- Reviewed distinct-recording planner remains within the existing authority.
do $distinct_verify$
declare
  v_planner text:=pg_get_functiondef('mizizi_private.track_slug_plan_v1(uuid)'::regprocedure);
  v_grant text:=pg_get_functiondef('mizizi_private.issue_stewardship_execution_grant_v1(text,text,text)'::regprocedure);
  v_execute text:=pg_get_functiondef('mizizi_private.execute_stewardship_operation_v2(uuid)'::regprocedure);
  v_record text:=pg_get_functiondef('public.admin_record_public_music_identity_track_review_decision_v1(uuid,text,jsonb,text,text)'::regprocedure);
  v_evidence text:=pg_get_functiondef('platform_private.reviewed_distinct_track_slug_evidence_v1(uuid,jsonb)'::regprocedure);
  v_role text;
begin
  if v_planner not like '%v_reviewed_distinct is null and not v_candidate.strong_noise%'
     or v_planner not like '%Track slug target collides inside the current primary-Artist scope.%'
     or v_planner not like '%Track slug target collides inside a current Release scope.%'
     or v_grant not like '%''reviewed_distinct'',v_reviewed_distinct%'
     or v_execute not like '%Exact reviewed distinct-recording grant binding drifted.%'
     or v_execute not like '%community_threads%'
     or v_execute not like '%canonical_track_id=v_track_id::text%'
     or v_record not like '%reviewedDistinctSlugEvidence%'
     or v_evidence not like '%v_live_peer_ids is distinct from v_peer_ids%'
     or v_evidence not like '%v_slug is distinct from v_expected_slug%'
     or v_evidence not like '%Unreviewed same-slug Track peer exists.%' then
    raise exception 'Reviewed distinct-recording planner authority drift';
  end if;
  foreach v_role in array array['anon','authenticated','service_role'] loop
    if has_function_privilege(v_role,'platform_private.reviewed_distinct_track_slug_evidence_v1(uuid,jsonb)','EXECUTE')
       or has_function_privilege(v_role,'mizizi_private.track_reviewed_distinct_slug_binding_v1(uuid)','EXECUTE') then
      raise exception 'Private reviewed distinct evidence exposed to %',v_role;
    end if;
  end loop;
  -- Negative behavior: nonexistent review must never yield evidence.
  begin
    perform platform_private.reviewed_distinct_track_slug_evidence_v1('00000000-0000-0000-0000-000000000000',
      '{"canonicalSlug":"fake-project","semanticDistinction":"Unreviewed","releaseId":"00000000-0000-0000-0000-000000000000"}'::jsonb);
    raise exception 'UNREVIEWED_EVIDENCE_ACCEPTED';
  exception when insufficient_privilege then null;
  end;
  raise notice 'REVIEWED_DISTINCT_TRACK_SLUG_PLANNER_CONTRACT_PASS';
end
$distinct_verify$;

-- Keep the historical distinct/no-write and duplicate finalization paths intact.
do $reviewed_distinct_terminal_verify$
declare
  e text:=pg_get_functiondef('platform_private.public_music_identity_track_review_terminal_evidence_v1(uuid,uuid,uuid,uuid)'::regprocedure);
  f text:=pg_get_functiondef('public.admin_finalize_public_music_identity_track_review_v1(uuid,uuid,uuid,uuid,text)'::regprocedure);
  g text:=pg_get_functiondef('platform_private.guard_public_music_identity_track_review_resolution_v1()'::regprocedure);
  x text:=pg_get_functiondef('mizizi_private.execute_stewardship_operation_v2(uuid)'::regprocedure);
begin
  if e not like '%Reviewed distinct finalization Track state drifted.%'
     or e not like '%Exact verified reviewed distinct operation is required.%'
     or e not like '%Distinct-recording finalization preserves canonical identity and accepts no mutation receipt.%'
     or f not like '%v_decision.after_payload ? ''reviewedDistinctSlugEvidence''%'
     or g not like '%reviewedDistinctSlugEvidence%'
     or x not like '%post_track_state_fingerprint%' then
    raise exception 'Reviewed distinct terminal authority drift';
  end if;
  raise notice 'REVIEWED_DISTINCT_TRACK_TERMINAL_CONTRACT_PASS';
end $reviewed_distinct_terminal_verify$;

-- Standalone distinct decisions must supply the existing terminal vocabulary
-- from validated Registry evidence, never from additional caller fields.
do $reviewed_distinct_payload_verify$
declare
  d text:=pg_get_functiondef('public.admin_record_public_music_identity_track_review_decision_v1(uuid,text,jsonb,text,text)'::regprocedure);
begin
  if d not like '%v_payload#>>''{reviewedDistinctSlugEvidence,primaryArtistSlug}''%'
     or d not like '%''evidenceRecordingIdentityReviewId'',v_review.id%'
     or d not like '%v_payload#>''{reviewedDistinctSlugEvidence,reviewedPeerIds}''%'
     or d not like '%''evidenceFeaturedArtistSlugs'',(%'
     or d not like '%''canonicalEntitiesChanged'',false%'
     or d not like '%''reviewResolved'',false%'
     or d not like '%''redirectMutation'',false%'
     or d not like '%v_payload-array[''canonicalSlug'',''semanticDistinction'',''releaseId'']%'
  then raise exception 'Standalone distinct terminal payload adapter drift'; end if;
  raise notice 'REVIEWED_DISTINCT_TERMINAL_PAYLOAD_ADAPTER_PASS';
end $reviewed_distinct_payload_verify$;
