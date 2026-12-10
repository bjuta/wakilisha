-- Filename minted by JB with Supabase CLI 2.107.0, 2026-12-07.
-- A negative association is evidence about a specific saved recording, not a score.
begin;
set local statement_timeout='120s';
set local lock_timeout='5s';
alter table platform_private.charts2_recording_determination_events_v1
  add column rejected_appearances jsonb not null default '[]'::jsonb
  check(jsonb_typeof(rejected_appearances)='array' and jsonb_array_length(rejected_appearances)<=600);

create function platform_private.charts2_same_reviewed_appearance_v1(a jsonb,b jsonb)
returns boolean language sql immutable set search_path='' as $fn$
  select coalesce(a->>'source_key'=b->>'source_key' and a->>'title'=b->>'title'
    and (a->>'artist' is not distinct from b->>'artist')
    and (a->>'provider_track_id' is not distinct from b->>'provider_track_id')
    and ((a->>'receipt_id'=b->>'receipt_id' and a->>'rank'=b->>'rank')
      or (a->>'receipt_id'<>b->>'receipt_id' and
        (nullif(a->>'provider_track_id','') is not null or nullif(btrim(a->>'artist'),'') is not null))),false);
$fn$;
revoke all on function platform_private.charts2_same_reviewed_appearance_v1(jsonb,jsonb) from public,anon,authenticated,service_role;

create or replace function public.admin_save_charts2_recording_determination_v1(
  p_request_id uuid,p_expected_receipts jsonb,p_changes jsonb
) returns jsonb language plpgsql security definer
set search_path=pg_catalog,public,platform_private,extensions,auth
as $fn$
declare
  actor uuid:=auth.uid();
  fingerprint text;
  receipts jsonb;
  change jsonb;
  ref jsonb;
  a jsonb;
  appearances jsonb;
  assertion jsonb;
  assertions jsonb;
  evidence jsonb;
  field_key text;
  source_field text;
  observed_value jsonb;
  previous platform_private.charts2_recording_determination_events_v1%rowtype;
  recording uuid;
  canonical uuid;
  seen uuid[]:='{}';
  next_state text;
  review_url text;
  review_note text;
  prior_request record;
  result jsonb;
  rejected jsonb;
  rejected_entry jsonb;
begin
  if actor is null or not coalesce(public.current_user_has_capability('manage_charts'),false)
  then raise exception using errcode='42501',message='charts2_determination_not_authorized';end if;
  if p_request_id is null or jsonb_typeof(p_expected_receipts) is distinct from 'array'
     or jsonb_array_length(p_expected_receipts)>5
     or octet_length(p_expected_receipts::text)>2048
     or jsonb_typeof(p_changes) is distinct from 'array'
     or jsonb_array_length(p_changes) not between 1 and 10
     or octet_length(p_changes::text)>262144
  then raise exception 'charts2_determination_bad_request';end if;
  fingerprint:=encode(extensions.digest(jsonb_build_object('receipts',p_expected_receipts,
    'changes',p_changes)::text,'sha256'),'hex');
  perform pg_advisory_xact_lock(hashtextextended('charts2-recording-determination-v1',0));
  select e.actor_id,e.request_sha256 into prior_request
    from platform_private.charts2_recording_determination_events_v1 e
    where e.request_id=p_request_id limit 1;
  if found then
    if prior_request.actor_id<>actor or prior_request.request_sha256<>fingerprint
    then raise exception 'charts2_determination_request_conflict';end if;
    select jsonb_agg(jsonb_build_object('recording_id',e.recording_id,'event_id',e.id,
      'revision',e.revision) order by e.recording_id) into result
    from platform_private.charts2_recording_determination_events_v1 e where e.request_id=p_request_id;
    return jsonb_build_object('events',result,'idempotent_replay',true,'can_publish',false);
  end if;
  -- Serialize against receipt insertion while checking the selected source set.
  lock table platform_private.charts2_capture_receipts_v1 in share mode;
  select coalesce(jsonb_agg(jsonb_build_object('receipt_id',r.id,
    'original_sha256',r.original_sha256) order by r.source_key),'[]'::jsonb) into receipts
  from (select distinct on (source_key) id,source_key,original_sha256
        from platform_private.charts2_capture_receipts_v1
        order by source_key,created_at desc,id desc) r;
  if receipts is distinct from p_expected_receipts
  then raise exception using errcode='PT409',message='charts2_determination_stale_receipts';end if;

  for change in select value from jsonb_array_elements(p_changes) loop
    if jsonb_typeof(change) is distinct from 'object'
       or (change-array['recording_id','expected_event_id','canonical_track_id','state',
          'appearances','assertions','review_note','evidence_url','rejected_appearance'])<>'{}'::jsonb
       or not (change ?& array['recording_id','expected_event_id','canonical_track_id','state',
          'appearances','assertions','review_note','evidence_url'])
       or coalesce(change->>'state','') not in ('confirmed','revoked')
       or jsonb_typeof(change->'appearances') is distinct from 'array'
       or jsonb_array_length(change->'appearances')>600
       or jsonb_typeof(change->'assertions') is distinct from 'array'
       or jsonb_array_length(change->'assertions')>40
    then raise exception 'charts2_determination_bad_change';end if;
    review_url:=change->>'evidence_url';review_note:=btrim(change->>'review_note');
    if jsonb_typeof(change->'review_note') is distinct from 'string'
       or jsonb_typeof(change->'evidence_url') is distinct from 'string'
       or coalesce(length(review_note),0) not between 40 and 2000
       or coalesce(review_url,'') !~ '^https://[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}([/?#][^[:space:]@]*)?$'
       or length(review_url)>2000
    then raise exception 'charts2_determination_evidence_required';end if;
    recording:=(change->>'recording_id')::uuid;
    canonical:=(change->>'canonical_track_id')::uuid;
    next_state:=change->>'state';
    previous:=null;
    if recording is null then
      if change->>'expected_event_id' is not null or next_state<>'confirmed'
      then raise exception 'charts2_determination_bad_new_recording';end if;
      recording:=gen_random_uuid();
    else
      select * into previous from platform_private.charts2_recording_determination_events_v1 e
        where e.recording_id=recording order by e.revision desc limit 1;
      if not found or previous.id is distinct from (change->>'expected_event_id')::uuid
      then raise exception using errcode='PT409',message='charts2_determination_stale_revision';end if;
    end if;
    if recording=any(seen) then raise exception 'charts2_determination_duplicate_change';end if;
    seen:=array_append(seen,recording);
    if canonical is not null then
      if canonical is distinct from previous.canonical_track_id and
         not coalesce(public.current_user_has_capability('manage_registry'),false)
      then raise exception using errcode='42501',message='charts2_determination_registry_authority_required';end if;
      if not exists(select 1 from public.registry_tracks t where t.id=canonical and t.status='active')
      then raise exception 'charts2_determination_registry_track_ineligible';end if;
    end if;
    appearances:='[]'::jsonb;assertions:='[]'::jsonb;
    for ref in select value from jsonb_array_elements(change->'appearances') loop
      a:=platform_private.charts2_determination_appearance_v1(ref);
      if exists(select 1 from jsonb_array_elements(appearances) x(v)
        where x.v->>'receipt_id'=a->>'receipt_id' and x.v->>'rank'=a->>'rank')
      then raise exception 'charts2_determination_duplicate_appearance';end if;
      appearances:=appearances||jsonb_build_array(a);
    end loop;
    for assertion in select value from jsonb_array_elements(change->'assertions') loop
      field_key:=assertion->>'field';evidence:=assertion->'evidence';
      if jsonb_typeof(assertion) is distinct from 'object'
         or (assertion-array['field','value','evidence'])<>'{}'::jsonb
         or coalesce(field_key,'') not in ('title','artist_display','version','release_title',
           'duration_ms','isrc','release_date','artwork_url','credit')
         or assertion->'value' is null or assertion->'value'='null'::jsonb
         or jsonb_typeof(evidence) is distinct from 'object'
      then raise exception 'charts2_determination_bad_assertion';end if;
      if field_key='duration_ms' then
        if jsonb_typeof(assertion->'value')<>'number'
           or coalesce(assertion->>'value','') !~ '^[1-9][0-9]{0,6}$'
           or (assertion->>'value')::integer>3600000
        then raise exception 'charts2_determination_bad_duration';end if;
      elsif field_key='credit' then
        if jsonb_typeof(assertion->'value')<>'object'
           or (assertion->'value'-array['name','role'])<>'{}'::jsonb
           or coalesce(length(btrim(assertion->'value'->>'name')),0) not between 1 and 300
           or coalesce(assertion->'value'->>'role','') not in ('primary','featured','unresolved')
        then raise exception 'charts2_determination_bad_credit';end if;
      elsif jsonb_typeof(assertion->'value')<>'string'
         or coalesce(length(btrim(assertion->>'value')),0) not between 1 and 2000
      then raise exception 'charts2_determination_bad_field_value';end if;
      if field_key='isrc' and (assertion->>'value') !~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$'
      then raise exception 'charts2_determination_bad_isrc';end if;
      if field_key='release_date' and ((assertion->>'value') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
         or to_char((assertion->>'value')::date,'YYYY-MM-DD')<>assertion->>'value')
      then raise exception 'charts2_determination_bad_date';end if;
      if field_key='artwork_url' and (assertion->>'value') !~ '^https://[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}([/?#][^[:space:]@]*)?$'
      then raise exception 'charts2_determination_bad_artwork';end if;
      if field_key<>'credit' and exists(select 1 from jsonb_array_elements(assertions) x(v)
          where x.v->>'field'=field_key)
      then raise exception 'charts2_determination_duplicate_field';end if;

      if evidence->>'kind'='receipt_observation' then
        if (evidence-array['kind','receipt_id','rank','original_sha256'])<>'{}'::jsonb
        then raise exception 'charts2_determination_bad_field_evidence';end if;
        select x.v into a from jsonb_array_elements(appearances) x(v)
          where x.v->>'receipt_id'=evidence->>'receipt_id'
            and x.v->>'rank'=evidence->>'rank'
            and x.v->>'original_sha256'=evidence->>'original_sha256';
        if not found then raise exception 'charts2_determination_field_receipt_mismatch';end if;
        source_field:=case field_key when 'artist_display' then 'artist' else field_key end;
        if field_key in ('credit','version') then
          raise exception 'charts2_determination_field_requires_reviewed_reference';end if;
        select (r.observations->((a->>'rank')::integer-1))->source_field into observed_value
        from platform_private.charts2_capture_receipts_v1 r where r.id=(a->>'receipt_id')::uuid;
        if observed_value is distinct from assertion->'value'
        then raise exception 'charts2_determination_field_value_not_observed';end if;
        assertion:=assertion||jsonb_build_object('status','source_observed');
      elsif evidence->>'kind'='reviewed_reference' then
        if (evidence-array['kind','url','note'])<>'{}'::jsonb
           or coalesce(evidence->>'url','') !~ '^https://[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}([/?#][^[:space:]@]*)?$'
           or coalesce(length(evidence->>'url'),0)>2000
           or coalesce(length(btrim(evidence->>'note')),0) not between 20 and 2000
        then raise exception 'charts2_determination_bad_field_evidence';end if;
        assertion:=assertion||jsonb_build_object('status','reviewer_asserted');
      else raise exception 'charts2_determination_bad_field_evidence';end if;
      assertions:=assertions||jsonb_build_array(assertion);
    end loop;
    if next_state='confirmed' and
      (not exists(select 1 from jsonb_array_elements(assertions) x(v) where x.v->>'field'='title')
       or not exists(select 1 from jsonb_array_elements(assertions) x(v) where x.v->>'field'='artist_display'))
    then raise exception 'charts2_determination_title_artist_required';end if;
    -- Rejections inherit the current positive decision without modifying it.
    rejected:=coalesce(previous.rejected_appearances,'[]'::jsonb);
    if next_state='revoked' or canonical is distinct from previous.canonical_track_id or
      (select coalesce(jsonb_agg(x.v order by x.v->>'field'),'[]'::jsonb) from jsonb_array_elements(assertions) x(v)
        where x.v->>'field' in ('title','artist_display','version','isrc')) is distinct from
      (select coalesce(jsonb_agg(x.v order by x.v->>'field'),'[]'::jsonb) from jsonb_array_elements(previous.assertions) x(v)
        where x.v->>'field' in ('title','artist_display','version','isrc'))
    then rejected:='[]'::jsonb;end if;
    if change ? 'rejected_appearance' then
      if jsonb_array_length(p_changes)<>1 or previous.id is null or previous.state<>'confirmed'
        or next_state<>'confirmed' or canonical is distinct from previous.canonical_track_id
        or appearances is distinct from previous.appearances or assertions is distinct from previous.assertions
      then raise exception 'charts2_determination_rejection_changes_identity';end if;
      rejected_entry:=platform_private.charts2_determination_appearance_v1(change->'rejected_appearance');
      if (rejected_entry->>'reuse')::boolean or not exists(select 1 from jsonb_array_elements(receipts) r(v)
        where r.v->>'receipt_id'=rejected_entry->>'receipt_id' and r.v->>'original_sha256'=rejected_entry->>'original_sha256')
        or exists(select 1 from jsonb_array_elements(appearances) x(v)
          where platform_private.charts2_same_reviewed_appearance_v1(x.v,rejected_entry))
        or exists(select 1 from jsonb_array_elements(public.charts2_recording_determination_snapshot_v1()->'determination_snapshot'->'resolutions') x(v)
          where x.v->>'receipt_id'=rejected_entry->>'receipt_id' and x.v->>'rank'=rejected_entry->>'rank')
      then raise exception 'charts2_determination_rejection_not_unresolved';end if;
      if exists(select 1 from jsonb_array_elements(rejected) x(v)
        where platform_private.charts2_same_reviewed_appearance_v1(x.v,rejected_entry))
      then raise exception 'charts2_determination_rejection_already_reviewed';end if;
      rejected:=rejected||jsonb_build_array(rejected_entry||jsonb_build_object('review_note',review_note,'evidence_url',review_url));
      review_note:=previous.review_note;review_url:=previous.evidence_url;
    else
      -- A later explicit positive decision supersedes a matching negative entry.
      -- All prior events remain immutable. No rejection is transferred by consolidation.
      select coalesce(jsonb_agg(n.v order by n.ord),'[]'::jsonb) into rejected
      from jsonb_array_elements(rejected) with ordinality n(v,ord)
      where not exists(select 1 from jsonb_array_elements(appearances) x(v)
        where platform_private.charts2_same_reviewed_appearance_v1(x.v,n.v));
    end if;
    insert into platform_private.charts2_recording_determination_events_v1(
      recording_id,revision,previous_event_id,request_id,request_sha256,actor_id,
      canonical_track_id,state,appearances,assertions,review_note,evidence_url,rejected_appearances)
    values(recording,coalesce(previous.revision,0)+1,previous.id,p_request_id,fingerprint,actor,
      canonical,next_state,appearances,assertions,review_note,review_url,rejected);
  end loop;

  -- Validate final state atomically, not each intermediate state of a split.
  if exists(select 1 from platform_private.charts2_current_determinations_v1() e
      where e.state='confirmed' and e.canonical_track_id is not null
      group by e.canonical_track_id having count(*)>1)
  then raise exception 'charts2_determination_duplicate_canonical';end if;
  if exists(select 1 from platform_private.charts2_current_determinations_v1() e
      cross join lateral jsonb_array_elements(e.appearances) a(v)
      where e.state='confirmed'
      group by a.v->>'receipt_id',a.v->>'rank' having count(*)>1)
  then raise exception 'charts2_determination_appearance_conflict';end if;
  if exists(select 1 from platform_private.charts2_current_determinations_v1() e
      cross join lateral jsonb_array_elements(e.appearances) a(v)
      where e.state='confirmed' and a.v->>'provider_track_id' is not null
      group by a.v->>'provider_key',a.v->>'provider_track_id'
      having count(distinct e.recording_id)>1)
  then raise exception 'charts2_determination_provider_conflict';end if;
  -- Existing active matched Registry identities must not be silently bypassed.
  if exists(select 1 from platform_private.charts2_current_determinations_v1() e
      cross join lateral jsonb_array_elements(e.appearances) a(v)
      join public.registry_track_provider_links l on l.provider_key=a.v->>'provider_key'
        and l.provider_track_id=a.v->>'provider_track_id' and l.match_status='matched'
      join public.registry_tracks t on t.id=l.track_id and t.status='active'
      where e.state='confirmed' and e.request_id=p_request_id
        and e.canonical_track_id is distinct from l.track_id)
  then raise exception 'charts2_determination_registry_conflict';end if;
  select jsonb_agg(jsonb_build_object('recording_id',e.recording_id,'event_id',e.id,
    'revision',e.revision) order by e.recording_id) into result
    from platform_private.charts2_recording_determination_events_v1 e where e.request_id=p_request_id;
  return jsonb_build_object('events',result,'idempotent_replay',false,'can_publish',false);
end
$fn$;
commit;
