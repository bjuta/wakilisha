-- #1068 / #1094: recognize an exact recorded semantic distinction in the existing slug operation.
-- This migration changes authority only, no catalogue data, grants, redirects or routes.
do $preflight$ begin
  if md5((select prosrc from pg_proc where oid= 'mizizi_private.track_slug_plan_v1(uuid)'::regprocedure)) is distinct from '4a8cc8fa5615be6315366bbc1ee22fdc' then raise exception 'Accepted function drift: mizizi_private.track_slug_plan_v1'; end if;
  if md5((select prosrc from pg_proc where oid= 'mizizi_private.issue_stewardship_execution_grant_v1(text,text,text)'::regprocedure)) is distinct from '56953dca861c3f8dcbd5dd8a970b7575' then raise exception 'Accepted function drift: mizizi_private.issue_stewardship_execution_grant_v1'; end if;
  if md5((select prosrc from pg_proc where oid= 'mizizi_private.execute_stewardship_operation_v2(uuid)'::regprocedure)) is distinct from '9ce8bef96ec577b7310373014f744f68' then raise exception 'Accepted function drift: mizizi_private.execute_stewardship_operation_v2'; end if;
  if md5((select prosrc from pg_proc where oid= 'public.admin_record_public_music_identity_track_review_decision_v1(uuid,text,jsonb,text,text)'::regprocedure)) is distinct from 'eaf73a8bde443b9e1f8819979ab8bcbb' then raise exception 'Accepted function drift: public.admin_record_public_music_identity_track_review_decision_v1'; end if;
end $preflight$;

-- Read-only evidence validator for the existing human-reviewed semantic slug lane.
-- A release is evidence, not a new public route or a new Track identity.
create or replace function platform_private.reviewed_distinct_track_slug_evidence_v1(
  p_review_id uuid, p_payload jsonb
) returns jsonb
language plpgsql stable security definer
set search_path=pg_catalog,public,platform_private,mizizi_private,extensions
as $reviewed_distinct$
declare
  v_review public.registry_review_items%rowtype;
  v_track public.registry_tracks%rowtype;
  v_release public.registry_releases%rowtype;
  v_candidate record;
  v_release_id uuid;
  v_slug text;
  v_expected_slug text;
  v_peers jsonb;
  v_peer_ids jsonb;
  v_live_peer_ids jsonb;
  v_credit_count integer;
  v_membership_count integer;
  v_same_slug_count integer;
  v_member_digest text;
  v_credit_digest text;
  v_peer_evidence jsonb;
begin
  if p_payload is null or jsonb_typeof(p_payload)<>'object'
     or nullif(btrim(p_payload->>'semanticDistinction'),'') is null
     or octet_length(p_payload->>'semanticDistinction')>2000 then
    raise exception using errcode='22023', message='Exact human recording distinction is required.';
  end if;
  v_slug:=p_payload->>'canonicalSlug';
  if v_slug is null or v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(v_slug)>200 then
    raise exception using errcode='22023', message='A reviewed canonical Track slug is required.';
  end if;
  begin
    v_release_id:=(p_payload->>'releaseId')::uuid;
  exception when others then
    raise exception using errcode='22023', message='Exact authoritative Release UUID is required.';
  end;
  select * into v_review from public.registry_review_items r
  where r.id=p_review_id and r.status='open'
    and r.review_type='mizizi_data_hygiene' and r.entity_type='track'
    and r.source_payload->>'ruleId'='track_recording_identity_conflict'
    and r.source_payload->>'ruleVersion'='1.3.0';
  if not found or v_review.entity_id::text is distinct from v_review.source_id
      or v_review.source_payload->>'currentValue' is distinct from v_review.source_id then
    raise exception using errcode='42501', message='Exact open recording-identity review is required.';
  end if;
  select * into v_track from public.registry_tracks t
    where t.id=v_review.entity_id and t.status='active';
  if not found then raise exception 'Reviewed Track is not active'; end if;
  select * into v_candidate from mizizi_private.track_slug_candidate_v1(v_track.id);
  select count(*) into v_credit_count from public.registry_track_artists c
    where c.track_id=v_track.id and c.status='active' and c.is_primary is true;
  if v_credit_count<>1 or nullif(v_candidate.primary_artist_slug,'') is null
     or v_candidate.current_slug is distinct from v_candidate.proposed_slug then
    raise exception using errcode='42501', message='Reviewed distinct lane requires one primary Artist and an existing clean-title collision.';
  end if;
  select count(*) into v_membership_count from public.registry_release_tracks m
    join public.registry_releases r on r.id=m.release_id and r.status='active'
    where m.track_id=v_track.id and m.status='active';
  select r.* into v_release from public.registry_releases r
    join public.registry_release_tracks m on m.release_id=r.id
    where r.id=v_release_id and r.status='active' and m.status='active' and m.track_id=v_track.id;
  if not found or v_membership_count<>1 or v_release.slug is null
     or v_release.slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' then
    raise exception using errcode='23514', message='Reviewed project evidence requires one exact active Release membership.';
  end if;
  -- Validate an explicitly chosen, project-backed slug. Do not automatically
  -- choose it or assign one to a Track. A source Single title may itself
  -- supply the exact distinction when the stored Release slug equals the base.
  v_expected_slug:=v_candidate.proposed_slug||'-'||v_release.slug;
  if v_release.slug=v_candidate.proposed_slug then
    if lower(coalesce(v_release.release_type,''))='single'
       and public.wk_slugify_text(v_release.title)=v_candidate.proposed_slug||'-single'
       and (select count(*) from public.registry_release_tracks m where m.release_id=v_release.id and m.status='active')=1 then
      v_expected_slug:=public.wk_slugify_text(v_release.title);
    else
      raise exception using errcode='23514', message='Release does not supply a unique reviewed semantic distinction.';
    end if;
  end if;
  if v_slug is distinct from v_expected_slug then
    raise exception using errcode='23514', message='Approved slug does not match the exact project-backed distinction.';
  end if;
  v_peers:=v_review.source_payload#>'{evidence,peers}';
  if jsonb_typeof(v_peers) is distinct from 'array' then raise exception 'Reviewed peer evidence missing'; end if;
  if jsonb_array_length(v_peers) not between 1 and 8 then raise exception 'Reviewed peer group exceeds bounded authority'; end if;
  select jsonb_agg(p->>'id' order by p->>'id') into v_peer_ids
    from jsonb_array_elements(v_peers) p;
  -- Bind every reviewed peer to the same primary Artist and clean semantic
  -- title, its current active Track, and a distinct project membership.
  select coalesce(jsonb_agg(peer.id::text order by peer.id::text),'[]'::jsonb),
         count(*) filter(where peer.slug=v_track.slug),
         coalesce(jsonb_agg(jsonb_build_object('trackId',peer.id,'state',platform_private.registry_subject_state_fingerprint('track',peer.id),
           'memberships',(select jsonb_agg(to_jsonb(pm) order by pm.id) from public.registry_release_tracks pm where pm.track_id=peer.id and pm.status='active')) order by peer.id),'[]'::jsonb)
    into v_live_peer_ids,v_same_slug_count,v_peer_evidence
    from (select distinct (p->>'id')::uuid as id from jsonb_array_elements(v_peers) p) expected
    join public.registry_tracks peer on peer.id=expected.id and peer.status='active' and peer.id<>v_track.id
    cross join lateral mizizi_private.track_slug_candidate_v1(peer.id) pc
    where pc.primary_artist_slug=v_candidate.primary_artist_slug
      and pc.proposed_slug=v_candidate.proposed_slug
      and (select count(*) from public.registry_track_artists c where c.track_id=peer.id and c.status='active' and c.is_primary is true)=1
      and exists(select 1 from public.registry_release_tracks pm join public.registry_releases pr on pr.id=pm.release_id and pr.status='active' where pm.track_id=peer.id and pm.status='active')
      and not exists(select 1 from public.registry_release_tracks pm where pm.track_id=peer.id and pm.release_id=v_release.id and pm.status='active');
  if v_live_peer_ids is distinct from v_peer_ids or v_same_slug_count<1 then
    raise exception using errcode='40001', message='Reviewed recording peer or project evidence drifted.';
  end if;
  -- No implicit new collision member. Compare the whole active same-slug scope.
  if exists(select 1 from public.registry_tracks t
       join public.registry_track_artists c on c.track_id=t.id and c.status='active' and c.is_primary is true
       where t.status='active' and t.id<>v_track.id and t.slug=v_track.slug
         and c.artist_slug=v_candidate.primary_artist_slug and not (v_peer_ids ? t.id::text)) then
    raise exception using errcode='40001', message='Unreviewed same-slug Track peer exists.';
  end if;
  select encode(extensions.digest(coalesce(jsonb_agg(to_jsonb(m) order by m.id),'[]'::jsonb)::text,'sha256'),'hex') into v_member_digest
    from public.registry_release_tracks m where m.track_id=v_track.id and m.status='active';
  select encode(extensions.digest(coalesce(jsonb_agg(to_jsonb(c) order by c.id),'[]'::jsonb)::text,'sha256'),'hex') into v_credit_digest
    from public.registry_track_artists c where c.track_id=v_track.id and c.status='active';
  return jsonb_build_object('reviewId',v_review.id,'trackId',v_track.id,'canonicalSlug',v_slug,
    'currentSlug',v_track.slug,'primaryArtistSlug',v_candidate.primary_artist_slug,'releaseId',v_release.id,
    'releaseSlug',v_release.slug,'releaseTitle',v_release.title,
    'releaseStateFingerprint',platform_private.registry_subject_state_fingerprint('release',v_release.id),
    'trackStateFingerprint',v_candidate.expected_state_fingerprint,'activeMembershipDigest',v_member_digest,
    'activeCreditDigest',v_credit_digest,'reviewedPeerIds',v_peer_ids,'peerEvidence',v_peer_evidence,
    'reviewEvidenceDigest',encode(extensions.digest(v_review.source_payload::text,'sha256'),'hex'));
end
$reviewed_distinct$;
revoke all on function platform_private.reviewed_distinct_track_slug_evidence_v1(uuid,jsonb) from public,anon,authenticated,service_role;

-- A private read-only planner binding. No new public mutation RPC or grant.
create or replace function mizizi_private.track_reviewed_distinct_slug_binding_v1(p_track_id uuid)
returns jsonb language plpgsql stable security definer
set search_path=pg_catalog,public,platform_private,mizizi_private
as $reviewed_binding$
declare
  v_decision public.registry_canonicalization_decisions%rowtype;
  v_count integer;
  v_fresh jsonb;
begin
  perform mizizi_private.assert_executor_v1();
  select count(*) into v_count
  from public.registry_canonicalization_decisions d join public.registry_review_items r on r.id=d.review_item_id
  where d.entity_type='track' and d.entity_id=p_track_id and d.status='recorded'
    and d.decision_type='public_music_identity_distinct_recording'
    and d.metadata->>'programmeKey'='public_music_identity_track_actual_zero_v1'
    and r.status='open' and r.source_payload->>'ruleId'='track_recording_identity_conflict'
    and r.source_payload->>'ruleVersion'='1.3.0';
  if v_count=0 then return null; end if;
  if v_count<>1 then raise exception 'Ambiguous reviewed distinct-recording decisions'; end if;
  select d.* into v_decision
  from public.registry_canonicalization_decisions d join public.registry_review_items r on r.id=d.review_item_id
  where d.entity_type='track' and d.entity_id=p_track_id and d.status='recorded'
    and d.decision_type='public_music_identity_distinct_recording'
    and d.metadata->>'programmeKey'='public_music_identity_track_actual_zero_v1'
    and r.status='open' and r.source_payload->>'ruleId'='track_recording_identity_conflict'
    and r.source_payload->>'ruleVersion'='1.3.0';
  if v_decision.decided_by is null or v_decision.metadata->>'decisionStage' is distinct from 'human_review_recorded'
     or v_decision.metadata->>'reviewResolved' is distinct from 'false'
     or v_decision.before_payload->>'relatedRecordingIdentityReviewId' is distinct from v_decision.review_item_id::text
     or v_decision.before_payload->>'trackStateFingerprint' is distinct from platform_private.registry_subject_state_fingerprint('track',p_track_id) then
    raise exception using errcode='40001', message='Reviewed distinct decision authority or Track state drifted.';
  end if;
  v_fresh:=platform_private.reviewed_distinct_track_slug_evidence_v1(v_decision.review_item_id,v_decision.after_payload);
  if v_decision.after_payload->'reviewedDistinctSlugEvidence' is distinct from v_fresh then
    raise exception using errcode='40001', message='Reviewed distinct Release, peer or credit evidence drifted.';
  end if;
  return jsonb_build_object('decisionId',v_decision.id,'evidence',v_fresh);
end
$reviewed_binding$;
revoke all on function mizizi_private.track_reviewed_distinct_slug_binding_v1(uuid) from public,anon,authenticated,service_role;
create or replace function
public.admin_record_public_music_identity_track_review_decision_v1(
  p_review_id uuid,
  p_decision_type text,
  p_decision_payload jsonb,
  p_expected_track_state_fingerprint text,
  p_notes text
)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,platform_private,auth
as $$
declare
  v_user_id uuid:=auth.uid();
  v_review public.registry_review_items%rowtype;
  v_track public.registry_tracks%rowtype;
  v_track_id uuid;
  v_rule_id text;
  v_rule_version text;
  v_state_fingerprint text;
  v_decision_type text:=nullif(btrim(coalesce(p_decision_type,'')),'');
  v_payload jsonb:=coalesce(p_decision_payload,'{}'::jsonb);
  v_notes text:=nullif(btrim(coalesce(p_notes,'')),'');
  v_existing public.registry_canonicalization_decisions%rowtype;
  v_decision_id uuid;
  v_related_identity_review_id uuid;
  v_related_identity_review public.registry_review_items%rowtype;
  v_target_track_id uuid;
begin
  if v_user_id is null
     or not (
       coalesce(
         public.current_user_has_capability('manage_registry'),
         false
       )
       or coalesce(
         public.current_user_is_administrator(),
         false
       )
     )
  then
    raise exception using errcode='42501',
      message='manage_registry is required.';
  end if;

  if p_review_id is null
     or v_decision_type is null
     or v_notes is null
     or nullif(
          btrim(coalesce(p_expected_track_state_fingerprint,'')),
          ''
        ) is null
  then
    raise exception using errcode='22023',
      message='Review ID, decision type, expected Track state fingerprint, and notes are required.';
  end if;

  if jsonb_typeof(v_payload)<>'object' then
    raise exception using errcode='22023',
      message='Decision payload must be a JSON object.';
  end if;

  if v_decision_type not in (
       'public_music_identity_safe_slug_repair',
       'public_music_identity_distinct_recording',
       'public_music_identity_true_duplicate',
       'public_music_identity_retire_unresolvable',
       'public_music_identity_credit_correction_required',
       'public_music_identity_needs_more_research'
     )
  then
    raise exception using errcode='22023',
      message='Unsupported Public Music Identity decision type.';
  end if;

  select review.*
  into v_review
  from public.registry_review_items review
  where review.id=p_review_id
    and review.review_type='mizizi_data_hygiene'
    and review.entity_type='track'
    and review.status='open'
  for update;

  if not found then
    raise exception using errcode='42501',
      message='Review is not an open Track MIZIZI review.';
  end if;

  v_rule_id:=v_review.source_payload->>'ruleId';
  v_rule_version:=v_review.source_payload->>'ruleVersion';

  if not (
       (
         v_rule_id='track_slug_identity_noise'
         and v_rule_version='1.1.0'
       )
       or
       (
         v_rule_id='track_slug_credit_evidence_gap'
         and v_rule_version='1.3.0'
       )
       or
       (
         v_rule_id='track_recording_identity_conflict'
         and v_rule_version='1.3.0'
         and v_decision_type in ('public_music_identity_true_duplicate','public_music_identity_distinct_recording')
       )
     )
  then
    raise exception using errcode='42501',
      message='Review is outside the #1094 public-music-identity Track decision boundary.';
  end if;

  begin
    v_track_id:=nullif(btrim(v_review.source_id),'')::uuid;
  exception
    when others then
      raise exception using errcode='23514',
        message='Review source_id is not a Track UUID.';
  end;

  select track.*
  into v_track
  from public.registry_tracks track
  where track.id=v_track_id
    and (
      track.status='active'
      or (
        v_rule_id='track_recording_identity_conflict'
        and v_rule_version='1.3.0'
        and v_decision_type='public_music_identity_true_duplicate'
        and track.status='needs_review'
      )
    )
  for update;

  if not found then
    raise exception using errcode='23514',
      message='Review Track is not eligible for this bounded Public Music Identity decision.';
  end if;

  v_state_fingerprint:=
    platform_private.registry_subject_state_fingerprint(
      'track',
      v_track.id
    );

  if v_state_fingerprint is distinct from
     p_expected_track_state_fingerprint
  then
    raise exception using errcode='40001',
      message='Track state changed after review context was loaded. Reload before deciding.';
  end if;

  if v_rule_id='track_recording_identity_conflict' then
    if v_review.source_payload->>'currentValue' is distinct from
       v_track.id::text
    then
      raise exception using errcode='40001',
        message='Recording-identity review target changed after review creation.';
    end if;
  elsif v_track.slug is distinct from
        v_review.source_payload->>'currentValue'
  then
    raise exception using errcode='40001',
      message='Track slug changed after the review was created. Re-audit before deciding.';
  end if;

  select identity_review.*
  into v_related_identity_review
  from public.registry_review_items identity_review
  where identity_review.review_type='mizizi_data_hygiene'
    and identity_review.entity_type='track'
    and identity_review.status='open'
    and identity_review.source_id=v_track.id::text
    and identity_review.source_payload->>'ruleId'=
      'track_recording_identity_conflict'
    and identity_review.source_payload->>'ruleVersion'='1.3.0'
  order by identity_review.created_at,identity_review.id
  limit 1;

  v_related_identity_review_id:=v_related_identity_review.id;

  if v_decision_type='public_music_identity_safe_slug_repair' then
    if nullif(btrim(coalesce(v_payload->>'proposedSlug','')),'') is null
       or v_payload->>'proposedSlug' is distinct from
          v_review.candidate_payload->>'proposedValue'
    then
      raise exception using errcode='23514',
        message='Safe slug repair must bind the exact reviewed proposed slug.';
    end if;
  elsif v_decision_type='public_music_identity_distinct_recording' then
    if v_related_identity_review_id is null then
      raise exception using errcode='23514',
        message='Distinct-recording decision requires an open recording-identity review.';
    end if;

    if nullif(
         btrim(coalesce(v_payload->>'semanticDistinction','')),
         ''
       ) is null
       or nullif(
            btrim(coalesce(v_payload->>'canonicalSlug','')),
            ''
          ) is null
    then
      raise exception using errcode='23514',
        message='Distinct-recording decision requires semanticDistinction and canonicalSlug.';
    end if;
    if v_rule_id='track_recording_identity_conflict' then
      if v_related_identity_review_id is distinct from v_review.id
         or (v_payload-array['canonicalSlug','semanticDistinction','releaseId']::text[])<>'{}'::jsonb then
        raise exception using errcode='23514', message='Distinct-recording decision must bind only the exact reviewed project and canonical slug.';
      end if;
      v_payload:=v_payload||jsonb_build_object('reviewedDistinctSlugEvidence',
        platform_private.reviewed_distinct_track_slug_evidence_v1(v_review.id,v_payload));
      -- Adapt the verified standalone decision to the existing terminal evidence
      -- vocabulary. Every field below is server-owned, not caller-supplied.
      v_payload:=v_payload||jsonb_build_object(
        'evidencePrimaryArtistSlug',v_payload#>>'{reviewedDistinctSlugEvidence,primaryArtistSlug}',
        'evidenceRecordingIdentityReviewId',v_review.id,
        'evidenceRecordingPeerIds',v_payload#>'{reviewedDistinctSlugEvidence,reviewedPeerIds}',
        'evidenceFeaturedArtistSlugs',(
          select coalesce(jsonb_agg(featured.artist_slug order by featured.artist_slug),'[]'::jsonb)
          from (select distinct credit.artist_slug
            from public.registry_track_artists credit
            where credit.track_id=v_track.id
              and coalesce(credit.status,'active')<>'archived'
              and credit.is_featured is true
              and nullif(btrim(credit.artist_slug),'') is not null) featured
        ),
        'canonicalEntitiesChanged',false,
        'reviewResolved',false,
        'redirectMutation',false
      );
    end if;
  elsif v_decision_type='public_music_identity_true_duplicate' then
    if v_rule_id='track_recording_identity_conflict'
       and v_related_identity_review_id is distinct from v_review.id
    then
      raise exception using errcode='23514',
        message='WK_1094_SYNTHETIC_DUPLICATE_DECISION_REVIEW_BINDING_DRIFT';
    end if;

    if v_related_identity_review_id is null then
      raise exception using errcode='23514',
        message='Duplicate decision requires an open recording-identity review.';
    end if;

    begin
      v_target_track_id:=
        nullif(btrim(coalesce(v_payload->>'canonicalTrackId','')),'')::uuid;
    exception
      when others then
        raise exception using errcode='23514',
          message='Duplicate decision requires a canonicalTrackId UUID.';
    end;

    if v_target_track_id is null
       or v_target_track_id=v_track.id
       or not exists (
         select 1
         from public.registry_tracks target
         where target.id=v_target_track_id
           and target.status='active'
       )
    then
      raise exception using errcode='23514',
        message='Duplicate decision requires a different active canonical Track.';
    end if;

    if not exists (
         select 1
         from jsonb_array_elements(
           coalesce(
             v_related_identity_review.source_payload#>'{evidence,peers}',
             '[]'::jsonb
           )
         ) peer
         where peer->>'id'=v_target_track_id::text
       )
    then
      raise exception using errcode='23514',
        message='canonicalTrackId must be one of the reviewed recording-identity peers.';
    end if;
  elsif v_decision_type='public_music_identity_credit_correction_required' then
    if v_rule_id<>'track_slug_credit_evidence_gap' then
      raise exception using errcode='23514',
        message='Credit-correction decision is only valid for credit-evidence-gap reviews.';
    end if;

    if nullif(
         btrim(coalesce(v_payload->>'creditEvidence','')),
         ''
       ) is null
    then
      raise exception using errcode='23514',
        message='Credit-correction decision requires creditEvidence.';
    end if;
  end if;

  select decision.*
  into v_existing
  from public.registry_canonicalization_decisions decision
  where decision.review_item_id=v_review.id
    and decision.metadata->>'programmeKey'=
      'public_music_identity_track_actual_zero_v1'
    and decision.status='recorded'
  order by decision.created_at desc,decision.id desc
  limit 1
  for update;

  if found then
    update public.registry_canonicalization_decisions
    set
      status='superseded',
      metadata=
        coalesce(metadata,'{}'::jsonb)||
        jsonb_build_object(
          'supersededAt',now(),
          'supersededByUserId',v_user_id
        )
    where id=v_existing.id;
  end if;

  insert into public.registry_canonicalization_decisions (
    review_item_id,
    decision_type,
    entity_type,
    entity_id,
    before_payload,
    after_payload,
    decision_notes,
    decided_by,
    status,
    metadata
  )
  values (
    v_review.id,
    v_decision_type,
    'track',
    v_track.id,
    jsonb_build_object(
      'reviewStatus',v_review.status,
      'ruleId',v_rule_id,
      'ruleVersion',v_rule_version,
      'currentSlug',v_track.slug,
      'title',v_track.title,
      'isrc',v_track.isrc,
      'trackStateFingerprint',v_state_fingerprint,
      'reviewUpdatedAt',v_review.updated_at,
      'relatedRecordingIdentityReviewId',
        v_related_identity_review_id
    ),
    v_payload,
    v_notes,
    v_user_id,
    'recorded',
    jsonb_build_object(
      'programmeKey',
        'public_music_identity_track_actual_zero_v1',
      'programmeIssue',1094,
      'decisionStage','human_review_recorded',
      'canonicalEntitiesChanged',false,
      'reviewResolved',false,
      'redirectMutation',false
    )
  )
  returning id into v_decision_id;

  return jsonb_build_object(
    'decisionId',v_decision_id,
    'reviewId',v_review.id,
    'trackId',v_track.id,
    'decisionType',v_decision_type,
    'trackStateFingerprint',v_state_fingerprint,
    'reviewStatus','open',
    'canonicalEntitiesChanged',false,
    'reviewResolved',false
  );
end
$$;

create or replace function mizizi_private.track_slug_plan_v1(
  p_track_id uuid
)
returns table (
  track_id uuid,
  current_slug text,
  proposed_slug text,
  primary_artist_slug text,
  expected_state_fingerprint text
)
language plpgsql
security definer
stable
set search_path = pg_catalog, public, platform_private, mizizi_private
as $$
declare
  v_candidate record;
  v_reviewed_distinct jsonb;
begin
  perform mizizi_private.assert_executor_v1();

  select *
  into v_candidate
  from mizizi_private.track_slug_candidate_v1(p_track_id);

  if not found then raise exception 'Active Track candidate missing'; end if;
  v_reviewed_distinct:=mizizi_private.track_reviewed_distinct_slug_binding_v1(p_track_id);
  if v_reviewed_distinct is not null then
    v_candidate.proposed_slug:=v_reviewed_distinct#>>'{evidence,canonicalSlug}';
  end if;
  if (v_reviewed_distinct is null and not v_candidate.strong_noise)
     or nullif(v_candidate.proposed_slug,'') is null
     or v_candidate.current_slug=v_candidate.proposed_slug
  then
    raise exception using errcode='42501',
      message='Track is not an eligible MIZIZI slug canonicalization target.';
  end if;

  if nullif(v_candidate.primary_artist_slug,'') is not null
     and exists (
       select 1
       from public.registry_track_artists credit
       join public.registry_tracks other
         on other.id=credit.track_id
        and other.status='active'
       where credit.status='active'
         and credit.is_primary is true
         and credit.artist_slug=v_candidate.primary_artist_slug
         and other.id<>p_track_id
         and other.slug=v_candidate.proposed_slug
     )
  then
    raise exception using errcode='40001',
      message='Track slug target collides inside the current primary-Artist scope.';
  end if;

  if exists (
    select 1
    from public.registry_release_tracks target
    join public.registry_release_tracks sibling
      on sibling.release_id=target.release_id
     and sibling.status='active'
    join public.registry_tracks other
      on other.id=sibling.track_id
     and other.status='active'
    where target.track_id=p_track_id
      and target.status='active'
      and other.id<>p_track_id
      and other.slug=v_candidate.proposed_slug
  ) then
    raise exception using errcode='40001',
      message='Track slug target collides inside a current Release scope.';
  end if;

  track_id := v_candidate.track_id;
  current_slug := v_candidate.current_slug;
  proposed_slug := v_candidate.proposed_slug;
  primary_artist_slug := v_candidate.primary_artist_slug;
  expected_state_fingerprint :=
    v_candidate.expected_state_fingerprint;
  return next;
end
$$;

create or replace function mizizi_private.issue_stewardship_execution_grant_v1(
  p_operation_key text,
  p_target_ref text,
  p_idempotency_key text
)
returns table (
  execution_grant_id uuid,
  plan_payload jsonb,
  plan_fingerprint text,
  target_set_fingerprint text,
  expires_at timestamptz
)
language plpgsql
security definer
set search_path = pg_catalog, public, platform_private, mizizi_private, extensions
as $$
declare
  v_existing platform_private.registry_execution_grants%rowtype;
  v_operation_type platform_private.registry_operation_types%rowtype;
  v_standing platform_private.system_actor_capability_grants%rowtype;
  v_standing_count integer;
  v_plan jsonb;
  v_plan_fingerprint text;
  v_target_fingerprint text;
  v_expected_state_fingerprint text;
  v_subject_type text;
  v_subject_id uuid;
  v_capability_key text;
  v_execution_grant_id uuid;
  v_expires_at timestamptz;
  v_track_plan record;
  v_reviewed_distinct jsonb;
  v_release_taxonomy_plan record;
  v_release_slug_plan record;
  v_chart_plan record;
begin
  perform mizizi_private.assert_executor_v1();

  if p_operation_key not in (
       'registry.track_slug.canonicalize',
       'registry.release_taxonomy.repair',
       'registry.release_slug.canonicalize',
       'registry.chart_track_slug.synchronize'
     )
     or nullif(btrim(p_target_ref),'') is null
     or p_idempotency_key is null
     or p_idempotency_key !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$'
  then
    raise exception using errcode='22023',
      message='Invalid bounded MIZIZI stewardship grant request.';
  end if;

  select grant_row.*
  into v_existing
  from platform_private.registry_execution_grants grant_row
  where grant_row.actor_key='mizizi'
    and grant_row.operation_key=p_operation_key
    and grant_row.operation_version=1
    and grant_row.idempotency_key=p_idempotency_key;

  if found then
    if v_existing.plan_payload->>'target_ref'
       is distinct from p_target_ref
    then
      raise exception using errcode='23505',
        message='Idempotency key is already bound to another stewardship target.';
    end if;

    execution_grant_id := v_existing.id;
    plan_payload := v_existing.plan_payload;
    plan_fingerprint := v_existing.plan_fingerprint;
    target_set_fingerprint := v_existing.target_set_fingerprint;
    expires_at := v_existing.expires_at;
    return next;
    return;
  end if;

  select operation_type.*
  into v_operation_type
  from platform_private.registry_operation_types operation_type
  where operation_type.operation_key=p_operation_key
    and operation_type.operation_version=1;

  if not found
     or not v_operation_type.enabled
  then
    raise exception using errcode='42501',
      message='Requested MIZIZI stewardship operation is disabled.';
  end if;

  v_capability_key := v_operation_type.capability_key;

  if p_operation_key='registry.track_slug.canonicalize' then
    begin
      v_subject_id := p_target_ref::uuid;
    exception when others then
      raise exception using errcode='22023',
        message='Track stewardship target must be a UUID.';
    end;

    select *
    into v_track_plan
    from mizizi_private.track_slug_plan_v1(v_subject_id);

    v_subject_type := 'track';
    v_expected_state_fingerprint :=
      v_track_plan.expected_state_fingerprint;
    v_plan := jsonb_build_object(
      'operation_key',p_operation_key,
      'operation_version',1,
      'target_ref',p_target_ref,
      'track_id',v_subject_id::text,
      'current_slug',v_track_plan.current_slug,
      'proposed_slug',v_track_plan.proposed_slug,
      'primary_artist_slug',coalesce(v_track_plan.primary_artist_slug,''),
      'expected_state_fingerprint',v_expected_state_fingerprint,
      'rule_id','track_slug_identity_noise',
      'rule_version','1.2.0',
      'policy_ruleset_version','mizizi-cultural-data-steward-1.2.0'
    );

    v_reviewed_distinct:=mizizi_private.track_reviewed_distinct_slug_binding_v1(v_subject_id);
    if v_reviewed_distinct is not null then
      v_plan:=v_plan||jsonb_build_object('rule_id','track_recording_identity_conflict',
        'rule_version','1.3.0','reviewed_distinct',v_reviewed_distinct);
    end if;

  elsif p_operation_key='registry.release_taxonomy.repair' then
    begin
      v_subject_id := p_target_ref::uuid;
    exception when others then
      raise exception using errcode='22023',
        message='Release stewardship target must be a UUID.';
    end;

    select *
    into v_release_taxonomy_plan
    from mizizi_private.release_taxonomy_plan_v1(v_subject_id);

    if nullif(v_release_taxonomy_plan.proposed_release_type,'') is null
       or lower(
         coalesce(v_release_taxonomy_plan.current_release_type,'')
       )=v_release_taxonomy_plan.proposed_release_type
    then
      raise exception using errcode='42501',
        message='Release has no deterministic taxonomy repair.';
    end if;

    v_subject_type := 'release';
    v_expected_state_fingerprint :=
      v_release_taxonomy_plan.expected_state_fingerprint;
    v_plan := jsonb_build_object(
      'operation_key',p_operation_key,
      'operation_version',1,
      'target_ref',p_target_ref,
      'release_id',v_subject_id::text,
      'current_release_type',
        coalesce(v_release_taxonomy_plan.current_release_type,''),
      'active_track_count',
        v_release_taxonomy_plan.active_track_count,
      'proposed_release_type',
        v_release_taxonomy_plan.proposed_release_type,
      'expected_state_fingerprint',v_expected_state_fingerprint,
      'rule_id','release_taxonomy_drift',
      'rule_version','1.2.0',
      'policy_ruleset_version','mizizi-cultural-data-steward-1.2.0'
    );

  elsif p_operation_key='registry.release_slug.canonicalize' then
    begin
      v_subject_id := p_target_ref::uuid;
    exception when others then
      raise exception using errcode='22023',
        message='Release stewardship target must be a UUID.';
    end;

    select *
    into v_release_slug_plan
    from mizizi_private.release_slug_plan_v1(v_subject_id);

    v_subject_type := 'release';
    v_expected_state_fingerprint :=
      v_release_slug_plan.expected_state_fingerprint;
    v_plan := jsonb_build_object(
      'operation_key',p_operation_key,
      'operation_version',1,
      'target_ref',p_target_ref,
      'release_id',v_subject_id::text,
      'artist_id',v_release_slug_plan.artist_id::text,
      'artist_slug',v_release_slug_plan.artist_slug,
      'current_slug',v_release_slug_plan.current_slug,
      'base_slug',v_release_slug_plan.base_slug,
      'proposed_slug',v_release_slug_plan.proposed_slug,
      'uses_date_fallback',v_release_slug_plan.uses_date_fallback,
      'expected_state_fingerprint',v_expected_state_fingerprint,
      'rule_id','release_slug_provider_packaging',
      'rule_version','1.2.0',
      'policy_ruleset_version','mizizi-cultural-data-steward-1.2.0'
    );

  else
    select *
    into v_chart_plan
    from mizizi_private.chart_track_slug_plan_v1(p_target_ref);

    v_subject_type := 'track';
    v_subject_id := v_chart_plan.canonical_track_id;
    v_expected_state_fingerprint :=
      v_chart_plan.expected_track_state_fingerprint;
    v_plan := jsonb_build_object(
      'operation_key',p_operation_key,
      'operation_version',1,
      'target_ref',p_target_ref,
      'chart_entry_id',v_chart_plan.chart_entry_id,
      'canonical_track_id',v_chart_plan.canonical_track_id::text,
      'current_track_slug',v_chart_plan.current_track_slug,
      'canonical_track_slug',v_chart_plan.canonical_track_slug,
      'expected_state_fingerprint',v_expected_state_fingerprint,
      'rule_id','chart_track_slug_drift',
      'rule_version','1.2.0',
      'policy_ruleset_version','mizizi-cultural-data-steward-1.2.0'
    );
  end if;

  select count(*)::integer
  into v_standing_count
  from platform_private.system_actor_capability_grants standing
  where standing.actor_key='mizizi'
    and standing.capability_key=v_capability_key
    and standing.status='active'
    and standing.valid_from <= now()
    and standing.expires_at > now()
    and standing.revoked_at is null;

  if v_standing_count<>1 then
    raise exception using errcode='42501',
      message='Exactly one active standing MIZIZI stewardship capability grant is required.';
  end if;

  select standing.*
  into v_standing
  from platform_private.system_actor_capability_grants standing
  where standing.actor_key='mizizi'
    and standing.capability_key=v_capability_key
    and standing.status='active'
    and standing.valid_from <= now()
    and standing.expires_at > now()
    and standing.revoked_at is null
  limit 1;

  if not (
    v_standing.scope @>
      jsonb_build_object(
        'operation_key',p_operation_key,
        'operation_version',1,
        'subject_type',v_subject_type,
        'max_rows',1
      )
  ) then
    raise exception using errcode='42501',
      message='Standing capability scope does not authorize this exact stewardship operation.';
  end if;

  v_plan_fingerprint :=
    platform_private.registry_plan_fingerprint(v_plan);

  v_target_fingerprint := encode(
    extensions.digest(
      jsonb_build_array(
        jsonb_build_object(
          'subject_type',v_subject_type,
          'subject_id',v_subject_id::text,
          'expected_state_fingerprint',v_expected_state_fingerprint
        )
      )::text,
      'sha256'
    ),
    'hex'
  );

  v_expires_at :=
    least(
      now()+interval '5 minutes',
      v_standing.expires_at
    );

  insert into platform_private.registry_execution_grants (
    actor_key,
    capability_key,
    system_actor_capability_grant_id,
    operation_key,
    operation_version,
    plan_payload,
    plan_fingerprint,
    target_set_fingerprint,
    max_rows,
    idempotency_key,
    status,
    issued_by_user_id,
    issued_by_principal_key,
    policy_ruleset_version,
    issued_at,
    expires_at
  )
  values (
    'mizizi',
    v_capability_key,
    v_standing.id,
    p_operation_key,
    1,
    v_plan,
    v_plan_fingerprint,
    v_target_fingerprint,
    1,
    p_idempotency_key,
    'active',
    null,
    'policy:mizizi-cultural-data-steward-1.2.0',
    'mizizi-cultural-data-steward-1.2.0',
    now(),
    v_expires_at
  )
  returning id into v_execution_grant_id;

  insert into platform_private.registry_execution_grant_targets (
    execution_grant_id,
    subject_type,
    subject_id,
    expected_state_fingerprint
  )
  values (
    v_execution_grant_id,
    v_subject_type,
    v_subject_id,
    v_expected_state_fingerprint
  );

  execution_grant_id := v_execution_grant_id;
  plan_payload := v_plan;
  plan_fingerprint := v_plan_fingerprint;
  target_set_fingerprint := v_target_fingerprint;
  expires_at := v_expires_at;
  return next;
end
$$;

create or replace function mizizi_private.execute_stewardship_operation_v2(
  p_execution_grant_id uuid
)
returns table (
  operation_id uuid,
  operation_status text,
  verifier_status text,
  idempotent_replay boolean,
  result_payload jsonb
)
language plpgsql
security definer
set search_path = pg_catalog, public, platform_private, mizizi_private
as $$
declare
  v_begin record;
  v_operation platform_private.registry_mutation_operations%rowtype;
  v_grant platform_private.registry_execution_grants%rowtype;
  v_plan jsonb;
  v_event_id uuid;
  v_rows integer;
  v_track_plan record;
  v_reviewed_distinct jsonb;
  v_release_taxonomy_plan record;
  v_release_slug_plan record;
  v_chart_plan record;
  v_track_id uuid;
  v_release_id uuid;
  v_old_slug text;
  v_new_slug text;
  v_primary_artist_slug text;
  v_paths jsonb := '[]'::jsonb;
  v_path jsonb;
  v_release_path record;
  v_thread record;
  v_matched_path jsonb;
  v_chart_rows integer := 0;
  v_save_rows integer := 0;
  v_save_url_rows integer := 0;
  v_thread_rows integer := 0;
  v_interest_rows integer := 0;
  v_activity_rows integer := 0;
  v_contribution_rows integer := 0;
  v_notification_rows integer := 0;
  v_opportunity_rows integer := 0;
  v_old_path text;
  v_new_path text;
  v_result jsonb;
begin
  perform mizizi_private.assert_executor_v1();

  select *
  into v_begin
  from platform_private.begin_registry_mutation_operation(
    'mizizi',
    p_execution_grant_id
  );

  select operation.*
  into v_operation
  from platform_private.registry_mutation_operations operation
  where operation.id=v_begin.operation_id
  for update;

  if v_begin.idempotent_replay
     and v_operation.status='succeeded'
  then
    operation_id := v_operation.id;
    operation_status := v_operation.status;
    verifier_status := v_operation.verifier_status;
    idempotent_replay := true;
    result_payload := v_operation.result_payload;
    return next;
    return;
  end if;

  if v_operation.status<>'authorized' then
    raise exception using errcode='42501',
      message='Stewardship operation is not in an executable state.';
  end if;

  select grant_row.*
  into v_grant
  from platform_private.registry_execution_grants grant_row
  where grant_row.id=p_execution_grant_id;

  if not found
     or v_grant.actor_key<>'mizizi'
     or v_grant.operation_version<>1
     or v_grant.max_rows<>1
     or v_grant.policy_ruleset_version<>
       'mizizi-cultural-data-steward-1.2.0'
     or v_grant.operation_key not in (
       'registry.track_slug.canonicalize',
       'registry.release_taxonomy.repair',
       'registry.release_slug.canonicalize',
       'registry.chart_track_slug.synchronize'
     )
  then
    raise exception using errcode='42501',
      message='Execution grant is not a Stage B MIZIZI stewardship grant.';
  end if;

  v_plan := v_grant.plan_payload;

  update platform_private.registry_mutation_operations
  set
    status='executing',
    started_at=coalesce(started_at,now()),
    updated_at=now()
  where id=v_operation.id;

  if v_grant.operation_key='registry.track_slug.canonicalize' then
    if (
      v_plan - array[
        'operation_key','operation_version','target_ref','track_id',
        'current_slug','proposed_slug','primary_artist_slug',
        'expected_state_fingerprint','rule_id','rule_version',
        'policy_ruleset_version','reviewed_distinct'
      ]::text[]
    )<>'{}'::jsonb
    then
      raise exception using errcode='42501',
        message='Track slug plan contains fields outside V1.';
    end if;

    begin
      v_track_id := (v_plan->>'track_id')::uuid;
    exception when others then
      raise exception using errcode='22023',
        message='Track slug plan contains malformed typed values.';
    end;

    perform pg_advisory_xact_lock(
      hashtextextended(
        'mizizi:track-scope:' ||
        coalesce(v_plan->>'primary_artist_slug',''),
        0
      )
    );

    -- Serialize the human decision writer (which also locks the Track) before
    -- checking the recorded exact decision and the normal deterministic plan.
    perform 1 from public.registry_tracks t where t.id=v_track_id for update;
    v_reviewed_distinct:=mizizi_private.track_reviewed_distinct_slug_binding_v1(v_track_id);
    if v_reviewed_distinct is not null then
      perform 1 from public.registry_releases r where r.id=(v_reviewed_distinct#>>'{evidence,releaseId}')::uuid for share;
      perform 1 from public.registry_release_tracks m where m.track_id=v_track_id and m.status='active' for share;
      perform 1 from public.registry_track_artists c where c.track_id=v_track_id and c.status='active' for share;
      v_reviewed_distinct:=mizizi_private.track_reviewed_distinct_slug_binding_v1(v_track_id);
    end if;
    if v_plan->'reviewed_distinct' is distinct from v_reviewed_distinct then
      raise exception using errcode='40001', message='Exact reviewed distinct-recording grant binding drifted.';
    end if;
    select *
    into v_track_plan
    from mizizi_private.track_slug_plan_v1(v_track_id);

    if v_plan->>'operation_key'<>'registry.track_slug.canonicalize'
       or (v_plan->>'operation_version')::integer<>1
       or v_plan->>'rule_id' is distinct from (case when v_reviewed_distinct is null then 'track_slug_identity_noise' else 'track_recording_identity_conflict' end)
       or v_plan->>'rule_version' is distinct from (case when v_reviewed_distinct is null then '1.2.0' else '1.3.0' end)
       or v_plan->>'policy_ruleset_version'<>
          'mizizi-cultural-data-steward-1.2.0'
       or v_plan->>'current_slug'
          is distinct from v_track_plan.current_slug
       or v_plan->>'proposed_slug'
          is distinct from v_track_plan.proposed_slug
       or v_plan->>'expected_state_fingerprint'
          is distinct from v_track_plan.expected_state_fingerprint
    then
      raise exception using errcode='42501',
        message='Track slug execution plan drifted from current deterministic policy.';
    end if;

    v_old_slug := v_track_plan.current_slug;
    v_new_slug := v_track_plan.proposed_slug;
    v_primary_artist_slug :=
      coalesce(v_track_plan.primary_artist_slug,'');

    if nullif(v_primary_artist_slug,'') is null then
      raise exception using errcode='55000',
        message='Track slug V2 requires explicit primary Artist scope.';
    end if;

    v_old_path :=
      '/tracks/' ||
      v_primary_artist_slug ||
      '/' ||
      v_old_slug;

    v_new_path :=
      '/tracks/' ||
      v_primary_artist_slug ||
      '/' ||
      v_new_slug;

    v_paths := jsonb_build_array(
      jsonb_build_object(
        'scope_slug',v_primary_artist_slug,
        'old_path',v_old_path,
        'new_path',v_new_path
      )
    );

    update public.registry_tracks
    set
      slug=v_new_slug,
      updated_at=now()
    where id=v_track_id
      and status='active'
      and slug=v_old_slug;

    get diagnostics v_rows=row_count;

    if v_rows<>1 then
      raise exception using errcode='40001',
        message='Track slug V2 compare-and-set lost its one-row boundary.';
    end if;

    update public.wk_chart_entries_v2
    set
      track_slug=v_new_slug,
      updated_at=now()
    where canonical_track_id=v_track_id::text
      and track_slug is distinct from v_new_slug;

    get diagnostics v_chart_rows=row_count;

    update public.community_saves
    set entity_slug=v_new_slug
    where entity_type='track'
      and entity_id=v_track_id::text
      and entity_slug is distinct from v_new_slug;

    get diagnostics v_save_rows=row_count;

    update public.community_saves
    set entity_url=
      'https://wakilisha.africa' || v_new_path
    where entity_type='track'
      and entity_id=v_track_id::text
      and entity_url is not null
      and entity_url is distinct from
        'https://wakilisha.africa' || v_new_path;

    get diagnostics v_save_url_rows=row_count;

    update public.community_threads
    set
      entity_id=v_track_id::text,
      entity_slug=v_new_slug,
      entity_url=
        'https://wakilisha.africa' || v_new_path,
      updated_at=now()
    where entity_type='track'
      and entity_id=v_track_id::text
      and (
        entity_slug is distinct from v_new_slug
        or entity_url is distinct from
          'https://wakilisha.africa' || v_new_path
      );

    get diagnostics v_thread_rows=row_count;

    insert into public.registry_canonical_write_events (
      registry_entity_type,
      registry_entity_id,
      source_suggestion_id,
      source_table,
      field_name,
      target_path,
      before_value,
      after_value,
      action,
      status,
      actor
    )
    values (
      'track',
      v_track_id::text,
      v_grant.idempotency_key,
      'mizizi_private.track_slug_plan_v1',
      'slug',
      'public.registry_tracks.slug',
      jsonb_build_object('value',v_old_slug),
      jsonb_build_object(
        'value',v_new_slug,
        'policy_ruleset_version',
          'mizizi-cultural-data-steward-1.2.0',
        'public_identity_version',
          'artist_scoped_track_v2',
        'downstream_impact',
          jsonb_build_object(
            'chart_entries_updated',v_chart_rows,
            'community_saves_updated',v_save_rows,
            'community_save_urls_updated',v_save_url_rows,
            'community_threads_updated',v_thread_rows
          )
      ),
      'canonicalize_track_slug',
      'succeeded',
      'system:mizizi'
    )
    returning id into v_event_id;

    v_result := jsonb_build_object(
      'track_id',v_track_id,
      'old_slug',v_old_slug,
      'new_slug',v_new_slug,
      'post_track_state_fingerprint',platform_private.registry_subject_state_fingerprint('track',v_track_id),
      'old_path',v_old_path,
      'new_path',v_new_path,
      'chart_entries_updated',v_chart_rows,
      'community_saves_updated',v_save_rows,
      'community_save_urls_updated',v_save_url_rows,
      'community_threads_updated',v_thread_rows,
      'paths',v_paths,
      'canonical_write_event_id',v_event_id
    );

  elsif v_grant.operation_key='registry.release_taxonomy.repair' then
    begin
      v_release_id := (v_plan->>'release_id')::uuid;
    exception when others then
      raise exception using errcode='22023',
        message='Release taxonomy plan contains malformed typed values.';
    end;

    perform pg_advisory_xact_lock(
      hashtextextended(
        'mizizi:release-taxonomy:' || v_release_id::text,
        0
      )
    );

    select *
    into v_release_taxonomy_plan
    from mizizi_private.release_taxonomy_plan_v1(v_release_id);

    if v_plan->>'rule_id'<>'release_taxonomy_drift'
       or v_plan->>'rule_version'<>'1.2.0'
       or v_plan->>'current_release_type'
          is distinct from
          coalesce(v_release_taxonomy_plan.current_release_type,'')
       or v_plan->>'proposed_release_type'
          is distinct from
          v_release_taxonomy_plan.proposed_release_type
       or (v_plan->>'active_track_count')::integer
          is distinct from
          v_release_taxonomy_plan.active_track_count
       or v_plan->>'expected_state_fingerprint'
          is distinct from
          v_release_taxonomy_plan.expected_state_fingerprint
    then
      raise exception using errcode='42501',
        message='Release taxonomy execution plan drifted from current deterministic policy.';
    end if;

    update public.registry_releases
    set
      release_type=v_release_taxonomy_plan.proposed_release_type,
      updated_at=now()
    where id=v_release_id
      and status='active'
      and coalesce(btrim(release_type),'')=
          coalesce(v_release_taxonomy_plan.current_release_type,'');

    get diagnostics v_rows=row_count;
    if v_rows<>1 then
      raise exception using errcode='40001',
        message='Release taxonomy compare-and-set lost its one-row boundary.';
    end if;

    insert into public.registry_canonical_write_events (
      registry_entity_type,
      registry_entity_id,
      source_suggestion_id,
      source_table,
      field_name,
      target_path,
      before_value,
      after_value,
      action,
      status,
      actor
    )
    values (
      'release',
      v_release_id::text,
      v_grant.idempotency_key,
      'mizizi_private.release_taxonomy_plan_v1',
      'release_type',
      'public.registry_releases.release_type',
      jsonb_build_object(
        'value',
        v_release_taxonomy_plan.current_release_type
      ),
      jsonb_build_object(
        'value',
        v_release_taxonomy_plan.proposed_release_type,
        'resolvable_active_track_count',
        v_release_taxonomy_plan.active_track_count,
        'policy_ruleset_version',
        'mizizi-cultural-data-steward-1.2.0'
      ),
      'repair_release_taxonomy',
      'succeeded',
      'system:mizizi'
    )
    returning id into v_event_id;

    v_result := jsonb_build_object(
      'release_id',v_release_id,
      'old_release_type',
        v_release_taxonomy_plan.current_release_type,
      'new_release_type',
        v_release_taxonomy_plan.proposed_release_type,
      'resolvable_active_track_count',
        v_release_taxonomy_plan.active_track_count,
      'canonical_write_event_id',v_event_id
    );

  elsif v_grant.operation_key='registry.release_slug.canonicalize' then
    begin
      v_release_id := (v_plan->>'release_id')::uuid;
    exception when others then
      raise exception using errcode='22023',
        message='Release slug plan contains malformed typed values.';
    end;

    perform pg_advisory_xact_lock(
      hashtextextended(
        'mizizi:release-slug:' ||
        coalesce(v_plan->>'artist_id',''),
        0
      )
    );

    select *
    into v_release_slug_plan
    from mizizi_private.release_slug_plan_v1(v_release_id);

    if v_plan->>'rule_id'<>'release_slug_provider_packaging'
       or v_plan->>'rule_version'<>'1.2.0'
       or v_plan->>'current_slug'
          is distinct from v_release_slug_plan.current_slug
       or v_plan->>'proposed_slug'
          is distinct from v_release_slug_plan.proposed_slug
       or v_plan->>'artist_id'
          is distinct from v_release_slug_plan.artist_id::text
       or v_plan->>'artist_slug'
          is distinct from v_release_slug_plan.artist_slug
       or v_plan->>'expected_state_fingerprint'
          is distinct from v_release_slug_plan.expected_state_fingerprint
    then
      raise exception using errcode='42501',
        message='Release slug execution plan drifted from current deterministic policy.';
    end if;

    v_old_slug := v_release_slug_plan.current_slug;
    v_new_slug := v_release_slug_plan.proposed_slug;
    v_old_path :=
      '/releases/' ||
      v_release_slug_plan.artist_slug ||
      '/' ||
      v_old_slug;
    v_new_path :=
      '/releases/' ||
      v_release_slug_plan.artist_slug ||
      '/' ||
      v_new_slug;

    update public.registry_releases
    set
      slug=v_new_slug,
      updated_at=now()
    where id=v_release_id
      and status='active'
      and slug=v_old_slug;
    get diagnostics v_rows=row_count;

    if v_rows<>1 then
      raise exception using errcode='40001',
        message='Release slug compare-and-set lost its one-row boundary.';
    end if;

    update public.community_saves
    set
      entity_slug=v_new_slug,
      entity_url='https://wakilisha.africa' || v_new_path
    where entity_type='release'
      and entity_id=v_release_id::text;
    get diagnostics v_save_rows=row_count;

    update public.community_threads
    set
      entity_id=v_release_id::text,
      entity_slug=v_new_slug,
      entity_url='https://wakilisha.africa' || v_new_path,
      updated_at=now()
    where entity_type='release'
      and (
        entity_id=v_release_id::text
        or (
          entity_slug=v_old_slug
          and entity_url is not null
          and position(v_old_path in entity_url)>0
        )
        or (
          entity_slug=v_old_slug
          and entity_id=v_old_slug
          and entity_url is not null
          and position('/releases/' in entity_url)>0
          and not exists (
            select 1
            from public.registry_releases other
            where other.status='active'
              and other.id<>v_release_id
              and other.slug=v_old_slug
          )
        )
      );
    get diagnostics v_thread_rows=row_count;

    update public.audience_interests
    set
      entity_slug=v_new_slug,
      updated_at=now()
    where entity_type='release'
      and entity_id=v_release_id;
    get diagnostics v_interest_rows=row_count;

    update public.community_activity
    set entity_slug=v_new_slug
    where entity_type='release'
      and entity_id=v_release_id::text;
    get diagnostics v_activity_rows=row_count;

    update public.community_contributions
    set
      entity_slug=v_new_slug,
      updated_at=now()
    where entity_type='release'
      and entity_id=v_release_id::text;
    get diagnostics v_contribution_rows=row_count;

    update public.community_notifications
    set entity_slug=v_new_slug
    where entity_type='release'
      and entity_id=v_release_id::text;
    get diagnostics v_notification_rows=row_count;

    update public.signal_os_content_opportunities
    set
      entity_slug=v_new_slug,
      page_path=v_new_path,
      updated_at=now()
    where entity_type='release'
      and entity_slug=v_old_slug
      and (
        (
          page_path is not null
          and position(v_old_path in page_path)>0
        )
        or not exists (
          select 1
          from public.registry_releases other
          where other.status='active'
            and other.id<>v_release_id
            and other.slug=v_old_slug
        )
      );
    get diagnostics v_opportunity_rows=row_count;

    insert into public.registry_canonical_write_events (
      registry_entity_type,
      registry_entity_id,
      source_suggestion_id,
      source_table,
      field_name,
      target_path,
      before_value,
      after_value,
      action,
      status,
      actor
    )
    values (
      'release',
      v_release_id::text,
      v_grant.idempotency_key,
      'mizizi_private.release_slug_plan_v1',
      'slug',
      'public.registry_releases.slug',
      jsonb_build_object('value',v_old_slug),
      jsonb_build_object(
        'value',v_new_slug,
        'policy_ruleset_version','mizizi-cultural-data-steward-1.2.0',
        'downstream_impact',jsonb_build_object(
          'community_saves_updated',v_save_rows,
          'community_threads_updated',v_thread_rows,
          'audience_interests_updated',v_interest_rows,
          'community_activity_updated',v_activity_rows,
          'community_contributions_updated',v_contribution_rows,
          'community_notifications_updated',v_notification_rows,
          'signal_opportunities_updated',v_opportunity_rows
        )
      ),
      'canonicalize_release_slug',
      'succeeded',
      'system:mizizi'
    )
    returning id into v_event_id;

    v_result := jsonb_build_object(
      'release_id',v_release_id,
      'old_slug',v_old_slug,
      'new_slug',v_new_slug,
      'old_path',v_old_path,
      'new_path',v_new_path,
      'community_saves_updated',v_save_rows,
      'community_threads_updated',v_thread_rows,
      'audience_interests_updated',v_interest_rows,
      'community_activity_updated',v_activity_rows,
      'community_contributions_updated',v_contribution_rows,
      'community_notifications_updated',v_notification_rows,
      'signal_opportunities_updated',v_opportunity_rows,
      'canonical_write_event_id',v_event_id
    );

  else
    perform pg_advisory_xact_lock(
      hashtextextended(
        'mizizi:chart-track-slug:' ||
        coalesce(v_plan->>'chart_entry_id',''),
        0
      )
    );

    select *
    into v_chart_plan
    from mizizi_private.chart_track_slug_plan_v1(
      v_plan->>'chart_entry_id'
    );

    if v_plan->>'rule_id'<>'chart_track_slug_drift'
       or v_plan->>'rule_version'<>'1.2.0'
       or v_plan->>'current_track_slug'
          is distinct from v_chart_plan.current_track_slug
       or v_plan->>'canonical_track_slug'
          is distinct from v_chart_plan.canonical_track_slug
       or v_plan->>'canonical_track_id'
          is distinct from v_chart_plan.canonical_track_id::text
       or v_plan->>'expected_state_fingerprint'
          is distinct from v_chart_plan.expected_track_state_fingerprint
    then
      raise exception using errcode='42501',
        message='Chart Track-slug execution plan drifted from current deterministic policy.';
    end if;

    update public.wk_chart_entries_v2
    set
      track_slug=v_chart_plan.canonical_track_slug,
      updated_at=now()
    where id=v_chart_plan.chart_entry_id
      and track_slug=v_chart_plan.current_track_slug
      and canonical_track_id=
        v_chart_plan.canonical_track_id::text;
    get diagnostics v_rows=row_count;

    if v_rows<>1 then
      raise exception using errcode='40001',
        message='Chart Track-slug compare-and-set lost its one-row boundary.';
    end if;

    insert into public.registry_canonical_write_events (
      registry_entity_type,
      registry_entity_id,
      source_suggestion_id,
      source_table,
      field_name,
      target_path,
      before_value,
      after_value,
      action,
      status,
      actor
    )
    values (
      'chart_entry',
      v_chart_plan.chart_entry_id,
      v_grant.idempotency_key,
      'mizizi_private.chart_track_slug_plan_v1',
      'track_slug',
      'public.wk_chart_entries_v2.track_slug',
      jsonb_build_object(
        'value',v_chart_plan.current_track_slug
      ),
      jsonb_build_object(
        'value',v_chart_plan.canonical_track_slug,
        'canonical_track_id',v_chart_plan.canonical_track_id,
        'policy_ruleset_version','mizizi-cultural-data-steward-1.2.0'
      ),
      'synchronize_chart_track_slug',
      'succeeded',
      'system:mizizi'
    )
    returning id into v_event_id;

    v_result := jsonb_build_object(
      'chart_entry_id',v_chart_plan.chart_entry_id,
      'canonical_track_id',v_chart_plan.canonical_track_id,
      'old_track_slug',v_chart_plan.current_track_slug,
      'new_track_slug',v_chart_plan.canonical_track_slug,
      'canonical_write_event_id',v_event_id
    );
  end if;

  insert into platform_private.registry_operation_write_events (
    operation_id,
    canonical_write_event_id
  )
  values (
    v_operation.id,
    v_event_id
  );

  update platform_private.registry_mutation_operations
  set
    affected_rows=1,
    status='succeeded',
    verifier_status='pending',
    result_payload=v_result,
    completed_at=now(),
    updated_at=now()
  where id=v_operation.id;

  operation_id := v_operation.id;
  operation_status := 'succeeded';
  verifier_status := 'pending';
  idempotent_replay := v_begin.idempotent_replay;
  result_payload := v_result;
  return next;
end
$$;

-- #1068/#1094: exact verified terminal receipt, same existing finalizer.
do $terminal_preflight$ begin
  if md5((select prosrc from pg_proc where oid='platform_private.public_music_identity_track_review_terminal_evidence_v1(uuid,uuid,uuid,uuid)'::regprocedure)) is distinct from '10e21721bef284be611e5f10339a2899' then raise exception 'Accepted terminal function drift: platform_private.public_music_identity_track_review_terminal_evidence_v1'; end if;
  if md5((select prosrc from pg_proc where oid='public.admin_finalize_public_music_identity_track_review_v1(uuid,uuid,uuid,uuid,text)'::regprocedure)) is distinct from 'd290c815a38d7d5c42a42d72e7578669' then raise exception 'Accepted terminal function drift: public.admin_finalize_public_music_identity_track_review_v1'; end if;
  if md5((select prosrc from pg_proc where oid='platform_private.guard_public_music_identity_track_review_resolution_v1()'::regprocedure)) is distinct from '8286ba59ff03906ea46b73f454404900' then raise exception 'Accepted terminal function drift: platform_private.guard_public_music_identity_track_review_resolution_v1'; end if;
end $terminal_preflight$;
create or replace function
platform_private.public_music_identity_track_review_terminal_evidence_v1(
  p_review_id uuid,
  p_decision_id uuid,
  p_verified_operation_id uuid,
  p_archive_event_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path=pg_catalog,public,platform_private
as $evidence$
declare
  v_review public.registry_review_items%rowtype;
  v_decision public.registry_canonicalization_decisions%rowtype;
  v_track public.registry_tracks%rowtype;
  v_operation platform_private.registry_mutation_operations%rowtype;
  v_grant platform_private.registry_execution_grants%rowtype;
  v_archive public.registry_canonical_write_events%rowtype;
  v_track_id uuid;
  v_canonical_track_id uuid;
  v_route_track_id uuid;
  v_expected_slug text;
  v_primary_artist_slug text;
  v_primary_artist_count integer;
  v_decision_type text;
  v_decision_track_state_fingerprint text;
  v_current_track_state_fingerprint text;
  v_expected_primary_artist_slug text;
  v_recording_identity_review_id uuid;
  v_recording_identity_review public.registry_review_items%rowtype;
  v_expected_featured_artist_slugs jsonb;
  v_current_featured_artist_slugs jsonb;
  v_expected_recording_peer_ids jsonb;
  v_current_recording_peer_ids jsonb;
  v_reviewed_slug_change boolean:=false;
  v_reviewed_evidence jsonb;
  v_member_digest text;
  v_credit_digest text;
begin
  if p_review_id is null or p_decision_id is null then
    raise exception using errcode='22023',
      message='Review ID and decision ID are required for finalization evidence.';
  end if;

  select review.*
  into v_review
  from public.registry_review_items review
  where review.id=p_review_id
    and review.review_type='mizizi_data_hygiene'
    and review.entity_type='track'
    and review.status='open';

  if not found
     or not (
       (
         v_review.source_payload->>'ruleId'='track_slug_identity_noise'
         and v_review.source_payload->>'ruleVersion'='1.1.0'
       )
       or
       (
         v_review.source_payload->>'ruleId'='track_slug_credit_evidence_gap'
         and v_review.source_payload->>'ruleVersion'='1.3.0'
       )
       or
       (
         v_review.source_payload->>'ruleId'='track_recording_identity_conflict'
         and v_review.source_payload->>'ruleVersion'='1.3.0'
       )
     )
  then
    raise exception using errcode='42501',
      message='Review is not one open #1094 Track identity review.';
  end if;

  begin
    v_track_id:=nullif(btrim(coalesce(v_review.source_id,'')),'')::uuid;
  exception when others then
    raise exception using errcode='23514',
      message='Review source Track UUID is malformed.';
  end;

  select decision.*
  into v_decision
  from public.registry_canonicalization_decisions decision
  where decision.id=p_decision_id
    and decision.review_item_id=v_review.id
    and decision.entity_type='track'
    and decision.entity_id=v_track_id
    and decision.status='recorded'
    and decision.metadata->>'programmeKey'=
      'public_music_identity_track_actual_zero_v1'
    and decision.metadata->>'decisionStage'=
      'human_review_recorded';

  if not found then
    raise exception using errcode='23514',
      message='Finalization is not bound to the exact recorded #1094 human decision.';
  end if;

  v_decision_type:=v_decision.decision_type;
  v_reviewed_slug_change:=v_review.source_payload->>'ruleId'='track_recording_identity_conflict'
    and v_decision_type='public_music_identity_distinct_recording'
    and v_decision.after_payload ? 'reviewedDistinctSlugEvidence';
  v_reviewed_evidence:=v_decision.after_payload->'reviewedDistinctSlugEvidence';

  if v_review.source_payload->>'ruleId'='track_recording_identity_conflict'
     and v_decision_type<>'public_music_identity_true_duplicate'
     and not v_reviewed_slug_change
  then
    raise exception using errcode='42501',
      message='WK_1094_RECORDING_REVIEW_ONLY_FINALIZES_TRUE_DUPLICATE';
  end if;

  if v_decision_type in (
       'public_music_identity_credit_correction_required',
       'public_music_identity_needs_more_research'
     )
  then
    raise exception using errcode='42501',
      message='This human decision is intentionally non-terminal and cannot resolve the review.';
  end if;

  if v_decision_type not in (
       'public_music_identity_safe_slug_repair',
       'public_music_identity_distinct_recording',
       'public_music_identity_true_duplicate',
       'public_music_identity_retire_unresolvable'
     )
  then
    raise exception using errcode='42501',
      message='Unsupported terminal Public Music Identity decision.';
  end if;

  if v_decision_type in (
       'public_music_identity_safe_slug_repair',
       'public_music_identity_true_duplicate'
     ) or v_reviewed_slug_change
  then
    if p_verified_operation_id is null or p_archive_event_id is not null then
      raise exception using errcode='22023',
        message='This decision requires exactly one verified canonical operation receipt.';
    end if;

    select operation.*
    into v_operation
    from platform_private.registry_mutation_operations operation
    where operation.id=p_verified_operation_id
      and operation.status='succeeded'
      and operation.verifier_status='passed'
      and operation.completed_at is not null
      and operation.completed_at>=v_decision.created_at;

    if not found then
      raise exception using errcode='23514',
        message='Verified canonical operation receipt is missing, stale, or predates the human decision.';
    end if;

    select execution_grant.*
    into v_grant
    from platform_private.registry_execution_grants execution_grant
    where execution_grant.id=v_operation.execution_grant_id;

    if not found then
      raise exception using errcode='23514',
        message='Verified canonical operation has no execution grant.';
    end if;
  end if;

  if v_decision_type='public_music_identity_safe_slug_repair' then
    v_expected_slug:=
      nullif(btrim(coalesce(v_decision.after_payload->>'proposedSlug','')),'');
    v_route_track_id:=v_track_id;

    if v_expected_slug is null
       or v_operation.actor_key<>'mizizi'
       or v_operation.operation_key<>'registry.track_slug.canonicalize'
       or v_operation.operation_version<>1
       or v_grant.plan_payload->>'track_id'<>v_track_id::text
       or v_grant.plan_payload->>'proposed_slug'<>v_expected_slug
    then
      raise exception using errcode='23514',
        message='Safe-slug decision is not proven by the exact verified Track slug operation.';
    end if;

    select track.*
    into v_track
    from public.registry_tracks track
    where track.id=v_track_id
      and track.status='active'
      and track.slug=v_expected_slug;

    if not found then
      raise exception using errcode='23514',
        message='Safe-slug finalization postcondition is not current.';
    end if;

  elsif v_decision_type='public_music_identity_distinct_recording' then
    v_expected_slug:=
      nullif(btrim(coalesce(v_decision.after_payload->>'canonicalSlug','')),'');
    v_expected_primary_artist_slug:=
      nullif(
        btrim(
          coalesce(
            v_decision.after_payload->>'evidencePrimaryArtistSlug',
            ''
          )
        ),
        ''
      );
    v_decision_track_state_fingerprint:=
      nullif(
        btrim(
          coalesce(
            v_decision.before_payload->>'trackStateFingerprint',
            ''
          )
        ),
        ''
      );
    v_route_track_id:=v_track_id;

    begin
      v_recording_identity_review_id:=
        nullif(
          btrim(
            coalesce(
              v_decision.after_payload->>'evidenceRecordingIdentityReviewId',
              ''
            )
          ),
          ''
        )::uuid;
    exception when others then
      raise exception using errcode='23514',
        message='Distinct-recording evidence review UUID is malformed.';
    end;

    if v_reviewed_slug_change then
      if p_verified_operation_id is null or p_archive_event_id is not null
         or v_operation.actor_key is distinct from 'mizizi'
         or v_operation.operation_key is distinct from 'registry.track_slug.canonicalize'
         or v_operation.operation_version is distinct from 1
         or v_operation.affected_rows is distinct from 1
         or v_grant.plan_payload->>'track_id' is distinct from v_track_id::text
         or v_grant.plan_payload->>'proposed_slug' is distinct from v_expected_slug
         or v_grant.plan_payload#>>'{reviewed_distinct,decisionId}' is distinct from v_decision.id::text
         or v_grant.plan_payload#>'{reviewed_distinct,evidence}' is distinct from v_reviewed_evidence
         or v_reviewed_evidence->>'reviewId' is distinct from v_review.id::text
         or v_reviewed_evidence->>'trackStateFingerprint' is distinct from v_decision_track_state_fingerprint
         or v_operation.result_payload->>'track_id' is distinct from v_track_id::text
         or v_operation.result_payload->>'new_slug' is distinct from v_expected_slug
         or v_operation.result_payload->>'post_track_state_fingerprint' is null
         or (select count(*) from platform_private.registry_operation_write_events l where l.operation_id=v_operation.id)<>1
      then
        raise exception using errcode='23514', message='Exact verified reviewed distinct operation is required.';
      end if;
    elsif p_verified_operation_id is not null or p_archive_event_id is not null then
      raise exception using errcode='22023',
        message='Distinct-recording finalization preserves canonical identity and accepts no mutation receipt.';
    end if;

    if v_expected_slug is null
       or nullif(
            btrim(coalesce(v_decision.after_payload->>'semanticDistinction','')),
            ''
          ) is null
       or v_expected_primary_artist_slug is null
       or v_recording_identity_review_id is null
       or v_decision_track_state_fingerprint is null
       or jsonb_typeof(
            v_decision.after_payload->'evidenceFeaturedArtistSlugs'
          ) is distinct from 'array'
       or jsonb_typeof(
            v_decision.after_payload->'evidenceRecordingPeerIds'
          ) is distinct from 'array'
       or jsonb_array_length(
            v_decision.after_payload->'evidenceRecordingPeerIds'
          )=0
       or coalesce(v_decision.after_payload->>'canonicalEntitiesChanged','')<>
          'false'
       or coalesce(v_decision.after_payload->>'reviewResolved','')<>'false'
       or coalesce(v_decision.after_payload->>'redirectMutation','')<>'false'
    then
      raise exception using errcode='23514',
        message='Distinct-recording decision lacks exact preserved-identity evidence.';
    end if;

    select track.*
    into v_track
    from public.registry_tracks track
    where track.id=v_track_id
      and track.status='active'
      and track.slug=v_expected_slug;

    if not found then
      raise exception using errcode='23514',
        message='Distinct-recording preserved Track identity is not current.';
    end if;

    v_current_track_state_fingerprint:=
      platform_private.registry_subject_state_fingerprint(
        'track',
        v_track_id
      );

    if v_reviewed_slug_change then
      if v_current_track_state_fingerprint is distinct from v_operation.result_payload->>'post_track_state_fingerprint' then
        raise exception using errcode='23514', message='Reviewed distinct finalization Track state drifted.';
      end if;
      select encode(extensions.digest(coalesce(jsonb_agg(to_jsonb(m) order by m.id),'[]'::jsonb)::text,'sha256'),'hex')
        into v_member_digest from public.registry_release_tracks m where m.track_id=v_track_id and m.status='active';
      select encode(extensions.digest(coalesce(jsonb_agg(to_jsonb(c) order by c.id),'[]'::jsonb)::text,'sha256'),'hex')
        into v_credit_digest from public.registry_track_artists c where c.track_id=v_track_id and c.status='active';
      if v_member_digest is distinct from v_reviewed_evidence->>'activeMembershipDigest'
         or v_credit_digest is distinct from v_reviewed_evidence->>'activeCreditDigest'
         or platform_private.registry_subject_state_fingerprint('release',(v_reviewed_evidence->>'releaseId')::uuid) is distinct from v_reviewed_evidence->>'releaseStateFingerprint'
         or encode(extensions.digest(v_review.source_payload::text,'sha256'),'hex') is distinct from v_reviewed_evidence->>'reviewEvidenceDigest'
      then raise exception using errcode='23514', message='Reviewed distinct finalization Release, credit or review evidence drifted.'; end if;
      if exists(select 1 from public.registry_tracks t join public.registry_track_artists c on c.track_id=t.id and c.status='active' and c.is_primary
          where t.status='active' and t.id<>v_track_id and t.slug=v_expected_slug and c.artist_slug=v_expected_primary_artist_slug)
      then raise exception using errcode='23514', message='Reviewed distinct finalization route is no longer unique.'; end if;
    elsif v_current_track_state_fingerprint is distinct from
         v_decision_track_state_fingerprint
    then
      raise exception using errcode='23514',
        message='Distinct-recording Track state drifted after the human decision.';
    end if;

    select review.*
    into v_recording_identity_review
    from public.registry_review_items review
    where review.id=v_recording_identity_review_id
      and review.review_type='mizizi_data_hygiene'
      and review.entity_type='track'
      and review.status='open'
      and review.source_id=v_track_id::text
      and review.source_payload->>'ruleId'=
        'track_recording_identity_conflict'
      and review.source_payload->>'ruleVersion'='1.3.0';

    if not found then
      raise exception using errcode='23514',
        message='Distinct-recording evidence is not bound to the exact open recording-identity review.';
    end if;

    select
      count(*)::integer,
      min(credit.artist_slug)
    into
      v_primary_artist_count,
      v_primary_artist_slug
    from public.registry_track_artists credit
    where credit.track_id=v_track_id
      and coalesce(credit.status,'active')<>'archived'
      and credit.is_primary is true
      and nullif(btrim(credit.artist_slug),'') is not null;

    if v_primary_artist_count<>1
       or v_primary_artist_slug is distinct from
          v_expected_primary_artist_slug
    then
      raise exception using errcode='23514',
        message='Distinct-recording primary-Artist evidence drifted after the human decision.';
    end if;

    select
      coalesce(
        jsonb_agg(featured.artist_slug order by featured.artist_slug),
        '[]'::jsonb
      )
    into v_current_featured_artist_slugs
    from (
      select distinct credit.artist_slug
      from public.registry_track_artists credit
      where credit.track_id=v_track_id
        and coalesce(credit.status,'active')<>'archived'
        and credit.is_featured is true
        and nullif(btrim(credit.artist_slug),'') is not null
    ) featured;

    select
      coalesce(
        jsonb_agg(expected.artist_slug order by expected.artist_slug),
        '[]'::jsonb
      )
    into v_expected_featured_artist_slugs
    from (
      select distinct featured_slug.value as artist_slug
      from jsonb_array_elements_text(
        v_decision.after_payload->'evidenceFeaturedArtistSlugs'
      ) featured_slug(value)
      where nullif(btrim(featured_slug.value),'') is not null
    ) expected;

    if v_current_featured_artist_slugs is distinct from
         v_expected_featured_artist_slugs
    then
      raise exception using errcode='23514',
        message='Distinct-recording featured-Artist evidence drifted after the human decision.';
    end if;

    select
      coalesce(
        jsonb_agg(peer.peer_id order by peer.peer_id),
        '[]'::jsonb
      )
    into v_current_recording_peer_ids
    from (
      select distinct evidence_peer.value->>'id' as peer_id
      from jsonb_array_elements(
        coalesce(
          v_recording_identity_review.source_payload#>'{evidence,peers}',
          '[]'::jsonb
        )
      ) evidence_peer(value)
      where nullif(btrim(evidence_peer.value->>'id'),'') is not null
    ) peer;

    select
      coalesce(
        jsonb_agg(expected.peer_id order by expected.peer_id),
        '[]'::jsonb
      )
    into v_expected_recording_peer_ids
    from (
      select distinct peer_id.value as peer_id
      from jsonb_array_elements_text(
        v_decision.after_payload->'evidenceRecordingPeerIds'
      ) peer_id(value)
      where nullif(btrim(peer_id.value),'') is not null
    ) expected;

    if v_current_recording_peer_ids is distinct from
         v_expected_recording_peer_ids
    then
      raise exception using errcode='23514',
        message='Distinct-recording reviewed peer evidence drifted after the human decision.';
    end if;

    if exists (
      select 1
      from public.wk_chart_entries_v2 chart_entry
      where chart_entry.canonical_track_id=v_track_id::text
        and chart_entry.track_slug is distinct from v_expected_slug
    ) then
      raise exception using errcode='23514',
        message='Distinct-recording Chart projection is stale for the preserved canonical slug.';
    end if;

  elsif v_decision_type='public_music_identity_true_duplicate' then
    begin
      v_canonical_track_id:=
        nullif(
          btrim(coalesce(v_decision.after_payload->>'canonicalTrackId','')),
          ''
        )::uuid;
    exception when others then
      raise exception using errcode='23514',
        message='Duplicate decision canonical Track UUID is malformed.';
    end;

    v_route_track_id:=v_canonical_track_id;

    if v_canonical_track_id is null
       or v_canonical_track_id=v_track_id
       or v_operation.actor_key<>'registry_track_duplicate_admin'
       or v_operation.operation_key<>'registry.track.duplicate_repair'
       or v_operation.operation_version<>1
       or v_grant.plan_payload->>'canonical_track_id'<>
          v_canonical_track_id::text
       or not exists (
         select 1
         from jsonb_array_elements_text(
           coalesce(v_grant.plan_payload->'duplicate_track_ids','[]'::jsonb)
         ) duplicate_id(value)
         where duplicate_id.value=v_track_id::text
       )
    then
      raise exception using errcode='23514',
        message='Duplicate decision is not proven by the exact verified duplicate-repair operation.';
    end if;

    if not exists (
         select 1
         from public.registry_tracks source_track
         where source_track.id=v_track_id
           and source_track.status='archived'
       )
       or not exists (
         select 1
         from public.registry_tracks canonical_track
         where canonical_track.id=v_canonical_track_id
           and canonical_track.status='active'
       )
    then
      raise exception using errcode='23514',
        message='Duplicate-repair Track lifecycle postcondition is not current.';
    end if;

    select canonical_track.slug
    into v_expected_slug
    from public.registry_tracks canonical_track
    where canonical_track.id=v_canonical_track_id;

  else
    if p_archive_event_id is null or p_verified_operation_id is not null then
      raise exception using errcode='22023',
        message='Retire-unresolvable finalization requires exactly one archive receipt.';
    end if;

    select event.*
    into v_archive
    from public.registry_canonical_write_events event
    where event.id=p_archive_event_id
      and event.registry_entity_type='track'
      and event.registry_entity_id=v_track_id::text
      and event.source_table='public.admin_archive_registry_music_entity_v1'
      and event.field_name='status'
      and event.target_path='public.registry_tracks.status'
      and event.action='archive'
      and event.status='succeeded'
      and event.after_value->>'value'='archived'
      and event.actor='user:'||v_decision.decided_by::text
      and event.created_at>=v_decision.created_at;

    if not found
       or not exists (
         select 1
         from public.registry_tracks source_track
         where source_track.id=v_track_id
           and source_track.status='archived'
       )
    then
      raise exception using errcode='23514',
        message='Retire-unresolvable decision is not proven by the exact reviewed archive receipt.';
    end if;

    v_route_track_id:=null;
    v_expected_slug:=null;
  end if;

  if v_route_track_id is not null then
    select
      count(*)::integer,
      min(credit.artist_slug)
    into
      v_primary_artist_count,
      v_primary_artist_slug
    from public.registry_track_artists credit
    where credit.track_id=v_route_track_id
      and coalesce(credit.status,'active')<>'archived'
      and credit.is_primary is true
      and nullif(btrim(credit.artist_slug),'') is not null;

    if v_primary_artist_count<>1
       or nullif(v_primary_artist_slug,'') is null
    then
      raise exception using errcode='23514',
        message='Finalization target lacks exact one-primary-Artist public route authority.';
    end if;
  end if;

  return jsonb_build_object(
    'reviewId',v_review.id,
    'decisionId',v_decision.id,
    'decisionType',v_decision_type,
    'sourceTrackId',v_track_id,
    'canonicalTrackId',v_canonical_track_id,
    'routeTrackId',v_route_track_id,
    'expectedSlug',v_expected_slug,
    'primaryArtistSlug',v_primary_artist_slug,
    'verifiedOperationId',p_verified_operation_id,
    'archiveEventId',p_archive_event_id,
    'decisionCreatedAt',v_decision.created_at
  );
end
$evidence$;

create or replace function
public.admin_finalize_public_music_identity_track_review_v1(
  p_review_id uuid,
  p_decision_id uuid,
  p_verified_operation_id uuid default null,
  p_archive_event_id uuid default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path=pg_catalog,public,platform_private,auth
as $finalize$
declare
  v_user_id uuid:=auth.uid();
  v_review public.registry_review_items%rowtype;
  v_decision public.registry_canonicalization_decisions%rowtype;
  v_evidence jsonb;
  v_source_track_id uuid;
  v_canonical_track_id uuid;
  v_expected_slug text;
  v_primary_artist_slug text;
  v_canonical_url text;
  v_source_thread_count integer;
  v_canonical_thread_count integer;
  v_linked_review_id uuid;
  v_linked_review public.registry_review_items%rowtype;
  v_now timestamptz:=now();
  v_note text:=nullif(btrim(coalesce(p_note,'')),'');
begin
  if v_user_id is null
     or not (
       coalesce(public.current_user_has_capability('manage_registry'),false)
       or coalesce(public.current_user_is_administrator(),false)
     )
  then
    raise exception using errcode='42501',
      message='manage_registry is required.';
  end if;

  if octet_length(coalesce(v_note,''))>4000 then
    raise exception using errcode='22023',
      message='Finalization note exceeds 4000 bytes.';
  end if;

  select review.*
  into v_review
  from public.registry_review_items review
  where review.id=p_review_id
    and review.status='open'
  for update;

  if not found then
    raise exception using errcode='42501',
      message='Review is not open for finalization.';
  end if;

  select decision.*
  into v_decision
  from public.registry_canonicalization_decisions decision
  where decision.id=p_decision_id
    and decision.review_item_id=v_review.id
    and decision.status='recorded'
  for update;

  if not found then
    raise exception using errcode='23514',
      message='Exact recorded human decision is missing.';
  end if;

  v_evidence:=
    platform_private.public_music_identity_track_review_terminal_evidence_v1(
      p_review_id,
      p_decision_id,
      p_verified_operation_id,
      p_archive_event_id
    );

  v_source_track_id:=(v_evidence->>'sourceTrackId')::uuid;
  v_expected_slug:=nullif(v_evidence->>'expectedSlug','');
  v_primary_artist_slug:=nullif(v_evidence->>'primaryArtistSlug','');

  if v_evidence->>'decisionType'='public_music_identity_true_duplicate' then
    v_canonical_track_id:=(v_evidence->>'canonicalTrackId')::uuid;
    v_canonical_url:=
      'https://wakilisha.africa/tracks/'||
      v_primary_artist_slug||'/'||v_expected_slug;

    select count(*)::integer
    into v_source_thread_count
    from public.community_threads thread
    where thread.entity_type='track'
      and thread.entity_id=v_source_track_id::text;

    select count(*)::integer
    into v_canonical_thread_count
    from public.community_threads thread
    where thread.entity_type='track'
      and thread.entity_id=v_canonical_track_id::text;

    if v_source_thread_count>1
       or (v_source_thread_count>0 and v_canonical_thread_count>0)
    then
      raise exception using errcode='23514',
        message='Duplicate finalization has ambiguous Community thread ownership.';
    end if;

    if exists (
      select 1 from public.community_saves save
      where save.entity_type='track'
        and save.entity_id=v_source_track_id::text
    )
    or exists (
      select 1 from public.community_activity activity
      where activity.entity_type='track'
        and activity.entity_id=v_source_track_id::text
    )
    or exists (
      select 1 from public.community_contributions contribution
      where contribution.entity_type='track'
        and contribution.entity_id=v_source_track_id::text
    )
    or exists (
      select 1 from public.audience_interests interest
      where interest.entity_type='track'
        and interest.entity_id=v_source_track_id
    )
    or exists (
      select 1
      from public.signal_os_content_opportunities opportunity
      join public.registry_tracks source_track
        on source_track.id=v_source_track_id
      where opportunity.entity_type='track'
        and opportunity.entity_slug=source_track.slug
    )
    then
      raise exception using errcode='23514',
        message='Duplicate finalization found a current-pointer surface outside the reviewed Community-thread boundary.';
    end if;

    if v_source_thread_count=1 then
      update public.community_threads
      set
        entity_id=v_canonical_track_id::text,
        entity_slug=v_expected_slug,
        entity_url=v_canonical_url,
        updated_at=v_now
      where entity_type='track'
        and entity_id=v_source_track_id::text;
    end if;
  end if;

  update public.registry_review_items
  set
    status='resolved',
    resolution_payload=jsonb_build_object(
      'decisionId',p_decision_id,
      'verifiedOperationId',p_verified_operation_id,
      'archiveEventId',p_archive_event_id,
      'finalizerAuthority',
        'admin_finalize_public_music_identity_track_review_v1',
      'finalizedByUserId',v_user_id,
      'finalizerNote',v_note,
      'sourceTrackId',v_source_track_id,
      'canonicalTrackId',
        nullif(v_evidence->>'canonicalTrackId',''),
      'decisionType',v_evidence->>'decisionType',
      'resolvedAt',v_now
    ),
    resolved_at=v_now,
    updated_at=v_now
  where id=v_review.id
    and status='open';

  if not found then
    raise exception using errcode='40001',
      message='Review finalization lost its one-row compare-and-set boundary.';
  end if;

  -- A distinct-recording decision preserves the canonical Track unchanged.
  -- The same verified terminal-evidence contract must close its exact linked
  -- recording-identity review; otherwise #1094 can never reach actual-zero.
  if v_evidence->>'decisionType'='public_music_identity_distinct_recording'
     and not (v_decision.after_payload ? 'reviewedDistinctSlugEvidence') then
    begin
      v_linked_review_id:=
        nullif(v_decision.after_payload->>'evidenceRecordingIdentityReviewId','')::uuid;
    exception when others then
      raise exception using errcode='23514',
        message='WK_1094_LINKED_RECORDING_REVIEW_ID_INVALID';
    end;

    if v_linked_review_id is null or v_linked_review_id=v_review.id then
      raise exception using errcode='23514',
        message='WK_1094_LINKED_RECORDING_REVIEW_ID_MISSING';
    end if;

    select recording.*
    into v_linked_review
    from public.registry_review_items recording
    where recording.id=v_linked_review_id
      and recording.status='open'
      and recording.review_type='mizizi_data_hygiene'
      and recording.entity_type='track'
      and recording.entity_id=v_source_track_id
      and recording.source_id=v_source_track_id::text
      and recording.source_payload->>'ruleId'='track_recording_identity_conflict'
      and recording.source_payload->>'ruleVersion'='1.3.0'
    for update;

    if not found then
      raise exception using errcode='23514',
        message='WK_1094_LINKED_RECORDING_REVIEW_DRIFT';
    end if;

    update public.registry_review_items
    set status='resolved',
        resolution_payload=jsonb_build_object(
          'decisionId',p_decision_id,
          'sourceSlugReviewId',v_review.id,
          'finalizerAuthority','admin_finalize_public_music_identity_track_review_v1',
          'decisionType','public_music_identity_distinct_recording',
          'sourceTrackId',v_source_track_id,
          'finalizedByUserId',v_user_id,
          'finalizerNote',v_note,
          'resolvedAt',v_now
        ),
        resolved_at=v_now,
        updated_at=v_now
    where id=v_linked_review_id
      and status='open';

    if not found then
      raise exception using errcode='40001',
        message='WK_1094_LINKED_RECORDING_REVIEW_CAS_FAILED';
    end if;
  end if;

  update public.registry_canonicalization_decisions
  set
    metadata=
      coalesce(metadata,'{}'::jsonb)||
      jsonb_build_object(
        'finalizedAt',v_now,
        'finalizedByUserId',v_user_id,
        'reviewResolved',true,
        'finalizerAuthority',
          'admin_finalize_public_music_identity_track_review_v1',
        'verifiedOperationId',p_verified_operation_id,
        'archiveEventId',p_archive_event_id
      )
  where id=v_decision.id
    and status='recorded';

  return jsonb_build_object(
    'reviewId',v_review.id,
    'decisionId',v_decision.id,
    'decisionType',v_evidence->>'decisionType',
    'sourceTrackId',v_source_track_id,
    'canonicalTrackId',nullif(v_evidence->>'canonicalTrackId',''),
    'verifiedOperationId',p_verified_operation_id,
    'archiveEventId',p_archive_event_id,
    'reviewStatus','resolved',
    'linkedRecordingReviewId',v_linked_review_id,
    'resolvedAt',v_now
  );
end
$finalize$;

create or replace function
platform_private.guard_public_music_identity_track_review_resolution_v1()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,public,platform_private
as $guard$
declare
  v_decision_id uuid;
  v_operation_id uuid;
  v_archive_event_id uuid;
  v_evidence jsonb;
  v_source_track_id uuid;
  v_route_track_id uuid;
  v_expected_slug text;
  v_primary_artist_slug text;
  v_canonical_url text;
begin
  if old.status='resolved'
     or new.status is distinct from 'resolved'
     or new.review_type<>'mizizi_data_hygiene'
     or new.entity_type<>'track'
     or not (
       (
         new.source_payload->>'ruleId'='track_slug_identity_noise'
         and new.source_payload->>'ruleVersion'='1.1.0'
       )
       or
       (
         new.source_payload->>'ruleId'='track_slug_credit_evidence_gap'
         and new.source_payload->>'ruleVersion'='1.3.0'
       )
       or (
         new.source_payload->>'ruleId'='track_recording_identity_conflict'
         and new.source_payload->>'ruleVersion'='1.3.0'
         and exists(select 1 from public.registry_canonicalization_decisions d
           where d.review_item_id=new.id and d.status='recorded'
             and d.decision_type='public_music_identity_distinct_recording'
             and d.after_payload ? 'reviewedDistinctSlugEvidence')
       )
     )
  then
    return new;
  end if;

  if new.resolution_payload->>'finalizerAuthority' is distinct from
       'admin_finalize_public_music_identity_track_review_v1'
  then
    raise exception using errcode='42501',
      message='Public Music Identity Track reviews may resolve only through the governed finalizer.';
  end if;

  begin
    v_decision_id:=
      nullif(btrim(coalesce(new.resolution_payload->>'decisionId','')),'')::uuid;
    v_operation_id:=
      nullif(
        btrim(coalesce(new.resolution_payload->>'verifiedOperationId','')),
        ''
      )::uuid;
    v_archive_event_id:=
      nullif(
        btrim(coalesce(new.resolution_payload->>'archiveEventId','')),
        ''
      )::uuid;
  exception when others then
    raise exception using errcode='23514',
      message='Finalization resolution receipt contains malformed UUID authority.';
  end;

  v_evidence:=
    platform_private.public_music_identity_track_review_terminal_evidence_v1(
      new.id,
      v_decision_id,
      v_operation_id,
      v_archive_event_id
    );

  v_source_track_id:=(v_evidence->>'sourceTrackId')::uuid;
  v_expected_slug:=nullif(v_evidence->>'expectedSlug','');
  v_primary_artist_slug:=nullif(v_evidence->>'primaryArtistSlug','');

  if nullif(v_evidence->>'routeTrackId','') is not null then
    v_route_track_id:=(v_evidence->>'routeTrackId')::uuid;
    v_canonical_url:=
      'https://wakilisha.africa/tracks/'||
      v_primary_artist_slug||'/'||v_expected_slug;
  end if;

  if v_evidence->>'decisionType' in (
       'public_music_identity_safe_slug_repair',
       'public_music_identity_distinct_recording'
     )
  then
    if exists (
      select 1
      from public.community_threads thread
      where thread.entity_type='track'
        and thread.entity_id=v_source_track_id::text
        and (
          thread.entity_slug is distinct from v_expected_slug
          or thread.entity_url is null
          or rtrim(thread.entity_url,'/')<>v_canonical_url
        )
    ) then
      raise exception using errcode='23514',
        message='Track slug finalization has stale Community thread pointers.';
    end if;

    if exists (
      select 1
      from public.community_saves save
      where save.entity_type='track'
        and save.entity_id=v_source_track_id::text
        and (
          save.entity_slug is distinct from v_expected_slug
          or (
            save.entity_url is not null
            and rtrim(save.entity_url,'/')<>v_canonical_url
          )
        )
    ) then
      raise exception using errcode='23514',
        message='Track slug finalization has stale Community save pointers.';
    end if;

  elsif v_evidence->>'decisionType'='public_music_identity_true_duplicate' then
    if exists (
      select 1
      from public.community_threads thread
      where thread.entity_type='track'
        and thread.entity_id=v_source_track_id::text
    ) then
      raise exception using errcode='23514',
        message='Duplicate finalization left a Community thread on the archived Track.';
    end if;

    if exists (
      select 1
      from public.community_threads thread
      where thread.entity_type='track'
        and thread.entity_id=v_route_track_id::text
        and (
          thread.entity_slug is distinct from v_expected_slug
          or thread.entity_url is null
          or rtrim(thread.entity_url,'/')<>v_canonical_url
        )
    ) then
      raise exception using errcode='23514',
        message='Duplicate finalization canonical Community thread is stale.';
    end if;
  end if;

  if v_evidence->>'decisionType' in (
       'public_music_identity_true_duplicate',
       'public_music_identity_retire_unresolvable'
     )
  then
    if exists (
      select 1
      from public.community_saves save
      where save.entity_type='track'
        and save.entity_id=v_source_track_id::text
    )
    or exists (
      select 1
      from public.community_activity activity
      where activity.entity_type='track'
        and activity.entity_id=v_source_track_id::text
    )
    or exists (
      select 1
      from public.community_contributions contribution
      where contribution.entity_type='track'
        and contribution.entity_id=v_source_track_id::text
    )
    or exists (
      select 1
      from public.audience_interests interest
      where interest.entity_type='track'
        and interest.entity_id=v_source_track_id
    )
    or exists (
      select 1
      from public.signal_os_content_opportunities opportunity
      join public.registry_tracks source_track
        on source_track.id=v_source_track_id
      where opportunity.entity_type='track'
        and opportunity.entity_slug=source_track.slug
    )
    then
      raise exception using errcode='23514',
        message='Finalization detected an unhandled current-pointer surface on the source Track.';
    end if;

    if v_evidence->>'decisionType'='public_music_identity_retire_unresolvable'
       and exists (
         select 1
         from public.community_threads thread
         where thread.entity_type='track'
           and thread.entity_id=v_source_track_id::text
       )
    then
      raise exception using errcode='23514',
        message='Retired Track still owns a Community thread and cannot be finalized.';
    end if;
  end if;

  return new;
end
$guard$;
