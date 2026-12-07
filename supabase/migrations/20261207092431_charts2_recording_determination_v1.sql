-- Filename minted by JB using Supabase CLI 2.107.0, 2026-12-07.
-- Gate 1 only: private reviewed recording identities, not Registry admission.
-- No public edition, source permission, autonomous research or freeze writes.
begin;
set local statement_timeout='120s';
set local lock_timeout='5s';

create table platform_private.charts2_recording_determination_events_v1 (
  id uuid primary key default gen_random_uuid(),
  recording_id uuid not null,
  revision integer not null check(revision>0),
  previous_event_id uuid references platform_private.charts2_recording_determination_events_v1(id) on delete restrict,
  request_id uuid not null,
  request_sha256 text not null check(request_sha256~'^[a-f0-9]{64}$'),
  actor_id uuid not null,
  canonical_track_id uuid, -- historical reference; checked against active Registry on save/read
  state text not null check(state in ('confirmed','revoked')),
  appearances jsonb not null check(jsonb_typeof(appearances)='array' and jsonb_array_length(appearances)<=600),
  assertions jsonb not null check(jsonb_typeof(assertions)='array' and jsonb_array_length(assertions)<=40),
  review_note text not null check(length(btrim(review_note)) between 40 and 2000),
  evidence_url text not null,
  recorded_at timestamptz not null default clock_timestamp(),
  unique(recording_id,revision),
  unique(request_id,recording_id),
  check((revision=1 and previous_event_id is null) or (revision>1 and previous_event_id is not null)),
  check((state='confirmed' and jsonb_array_length(appearances)>0)
     or (state='revoked' and jsonb_array_length(appearances)=0 and jsonb_array_length(assertions)=0 and canonical_track_id is null))
);
alter table platform_private.charts2_recording_determination_events_v1 enable row level security;
revoke all on platform_private.charts2_recording_determination_events_v1 from public,anon,authenticated,service_role;
create index charts2_determination_request_v1 on platform_private.charts2_recording_determination_events_v1(request_id);
create trigger charts2_determination_immutable_v1 before update or delete
on platform_private.charts2_recording_determination_events_v1
for each row execute function platform_private.charts2_reject_receipt_mutation_v1();
create trigger charts2_determination_no_truncate_v1 before truncate
on platform_private.charts2_recording_determination_events_v1
for each statement execute function platform_private.charts2_reject_receipt_mutation_v1();

create function platform_private.charts2_current_determinations_v1()
returns setof platform_private.charts2_recording_determination_events_v1
language sql stable set search_path=''
as $fn$
  select distinct on (e.recording_id) e.*
  from platform_private.charts2_recording_determination_events_v1 e
  order by e.recording_id,e.revision desc;
$fn$;
revoke all on function platform_private.charts2_current_determinations_v1() from public,anon,authenticated,service_role;

-- Exact observation coordinates are loaded from the immutable receipt, not
-- supplied as facts by the browser. No invented provider ID or rank.
create function platform_private.charts2_determination_appearance_v1(p_ref jsonb)
returns jsonb language plpgsql stable set search_path=''
as $fn$
declare
  r platform_private.charts2_capture_receipts_v1%rowtype;
  o jsonb;
  n integer;
  provider text;
begin
  if jsonb_typeof(p_ref) is distinct from 'object'
     or (p_ref->>'receipt_id') is null
     or coalesce(p_ref->>'original_sha256','') !~ '^[a-f0-9]{64}$'
     or jsonb_typeof(p_ref->'rank') is distinct from 'number'
     or coalesce(p_ref->>'rank','') !~ '^[1-9][0-9]{0,2}$'
     or jsonb_typeof(p_ref->'reuse') is distinct from 'boolean'
     or (p_ref-array['receipt_id','original_sha256','rank','reuse'])<>'{}'::jsonb
  then raise exception 'charts2_determination_bad_appearance'; end if;
  n:=(p_ref->>'rank')::integer;
  select * into r from platform_private.charts2_capture_receipts_v1
    where id=(p_ref->>'receipt_id')::uuid and original_sha256=p_ref->>'original_sha256'
      and market='KE' and candidate_only and not can_score and not can_publish
      and original_verified_at>=observed_at
      and capture_mode in ('service_original','official_export_upload')
      and observed_status in ('succeeded','partial_depth');
  if not found or n>r.observed_depth then
    raise exception 'charts2_determination_receipt_mismatch';
  end if;
  o:=r.observations->(n-1);
  provider:=case r.source_key when 'youtube_ke' then 'youtube'
    when 'mdundo_ke' then 'mdundo' when 'apple_ke' then 'apple_music'
    when 'audiomack_ke' then 'audiomack' when 'shazam_ke' then 'shazam' end;
  if provider is null or o->>'rank' is distinct from n::text
     or nullif(btrim(o->>'title'),'') is null
     or ((p_ref->>'reuse')::boolean and nullif(o->>'provider_track_id','') is null)
  then raise exception 'charts2_determination_observation_invalid';end if;
  return jsonb_build_object('receipt_id',r.id,'original_sha256',r.original_sha256,'rank',n,
    'reuse',(p_ref->>'reuse')::boolean,'source_key',r.source_key,'provider_key',provider,
    'provider_track_id',nullif(o->>'provider_track_id',''),'title',o->>'title',
    'artist',nullif(o->>'artist',''),'observed_at',r.observed_at);
end
$fn$;
revoke all on function platform_private.charts2_determination_appearance_v1(jsonb) from public,anon,authenticated,service_role;

-- A single transaction appends a full revision for each affected recording.
-- Multiple changes allow an atomic split/reassignment without an intermediate
-- duplicate owner. New IDs are generated by SQL, existing ones need exact CAS.
-- Explicit evidence references are human assertions, not automated verification.
create function public.admin_save_charts2_recording_determination_v1(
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
          'appearances','assertions','review_note','evidence_url'])<>'{}'::jsonb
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
    insert into platform_private.charts2_recording_determination_events_v1(
      recording_id,revision,previous_event_id,request_id,request_sha256,actor_id,
      canonical_track_id,state,appearances,assertions,review_note,evidence_url)
    values(recording,coalesce(previous.revision,0)+1,previous.id,p_request_id,fingerprint,actor,
      canonical,next_state,appearances,assertions,review_note,review_url);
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
revoke all on function public.admin_save_charts2_recording_determination_v1(uuid,jsonb,jsonb)
  from public,anon,authenticated,service_role;
grant execute on function public.admin_save_charts2_recording_determination_v1(uuid,jsonb,jsonb) to authenticated;

-- Service-only read: the existing Studio snapshot and the new sparse identity
-- projection come from one PostgreSQL statement snapshot. Never trust browser
-- claims about current resolutions. A changed source label or Registry binding
-- holds reuse; a no-ID appearance is exact-receipt-only.
create function public.charts2_recording_determination_snapshot_v1()
returns jsonb language sql stable security definer set search_path=''
as $fn$
with base as materialized (
  select public.charts2_studio_private_snapshot_v1() as snapshot
), current_events as materialized (
  select * from platform_private.charts2_current_determinations_v1()
), active as materialized (
  select e.id,e.recording_id,e.revision,e.canonical_track_id,a.v as appearance
  from current_events e cross join lateral pg_catalog.jsonb_array_elements(e.appearances) a(v)
  where e.state='confirmed'
), observations as (
  select r.v->>'source_key' source_key,r.v->>'id' receipt_id,
    r.v->>'original_sha256' original_sha256,(o.v->>'rank')::integer rank,
    nullif(o.v->>'provider_track_id','') provider_track_id,o.v->>'title' title,
    nullif(o.v->>'artist','') artist,(r.v->>'observed_at')::timestamptz observed_at,
    case r.v->>'source_key' when 'youtube_ke' then 'youtube' when 'mdundo_ke' then 'mdundo'
      when 'apple_ke' then 'apple_music' when 'audiomack_ke' then 'audiomack'
      when 'shazam_ke' then 'shazam' end provider_key
  from base cross join lateral pg_catalog.jsonb_array_elements(base.snapshot->'receipts') r(v)
    cross join lateral pg_catalog.jsonb_array_elements(r.v->'observations') o(v)
), matched as (
  select o.*,m.id event_id,m.recording_id,m.revision,m.canonical_track_id,m.appearance,m.exact,
    case when m.exact then false else
      m.appearance->>'title' is distinct from o.title or
      nullif(m.appearance->>'artist','') is distinct from o.artist
    end labels_changed
  from observations o
  join lateral (
    select a.*,a.appearance->>'receipt_id'=o.receipt_id and
        (a.appearance->>'rank')::integer=o.rank as exact
    from active a
    where (a.appearance->>'receipt_id'=o.receipt_id and
           a.appearance->>'original_sha256'=o.original_sha256 and
           (a.appearance->>'rank')::integer=o.rank)
      or (o.provider_track_id is not null and a.appearance->>'provider_key'=o.provider_key
          and a.appearance->>'provider_track_id'=o.provider_track_id
          and (a.appearance->>'observed_at')::timestamptz<=o.observed_at
          -- A previously reviewed then removed exact position must not revive.
          and not exists(select 1 from platform_private.charts2_recording_determination_events_v1 h
            cross join lateral pg_catalog.jsonb_array_elements(h.appearances) ha(v)
            where ha.v->>'receipt_id'=o.receipt_id and (ha.v->>'rank')::integer=o.rank))
    order by (a.appearance->>'receipt_id'=o.receipt_id and (a.appearance->>'rank')::integer=o.rank) desc,
      (a.appearance->>'observed_at')::timestamptz desc,a.appearance->>'receipt_id',a.appearance->>'rank'
    limit 1
  ) m on true
  where m.exact or (m.appearance->>'reuse')::boolean
), resolved as (
  select m.*, (m.labels_changed or
      (m.canonical_track_id is not null and not exists(select 1 from public.registry_tracks t
         where t.id=m.canonical_track_id and t.status='active')) or
      exists(select 1 from public.registry_track_provider_links l
        join public.registry_tracks t on t.id=l.track_id and t.status='active'
        where l.provider_key=m.provider_key and l.provider_track_id=m.provider_track_id
          and l.match_status='matched' and l.track_id is distinct from m.canonical_track_id)
    ) as conflict
  from matched m
)
select base.snapshot||pg_catalog.jsonb_build_object(
  'determination_snapshot',pg_catalog.jsonb_build_object(
    'contract','charts2-recording-determination-snapshot/v1',
    'resolutions',coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'source_key',r.source_key,'receipt_id',r.receipt_id,'original_sha256',r.original_sha256,
      'rank',r.rank,'provider_track_id',r.provider_track_id,
      'state',case when r.conflict then 'conflict' else 'resolved' end,
      'recording_id',case when not r.conflict then r.recording_id end,
      'canonical_track_id',case when not r.conflict then r.canonical_track_id end,
      'determination_event_id',r.event_id,'revision',r.revision,
      'binding_kind',case when r.exact then 'receipt_review' else 'provider_reuse' end
    ) order by r.source_key,r.rank) from resolved r),'[]'::jsonb),
    'recordings',coalesce((select pg_catalog.jsonb_agg(
      pg_catalog.to_jsonb(e)-'actor_id'-'request_sha256'-'request_id' order by e.recording_id)
      from current_events e),'[]'::jsonb),
    'expected_receipts',coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
      'receipt_id',r.v->>'id','original_sha256',r.v->>'original_sha256') order by r.v->>'source_key')
      from pg_catalog.jsonb_array_elements(base.snapshot->'receipts') r(v)),'[]'::jsonb)
  ),'can_publish',false,'freeze_ready',false)
from base;
$fn$;
revoke all on function public.charts2_recording_determination_snapshot_v1()
  from public,anon,authenticated,service_role;
grant execute on function public.charts2_recording_determination_snapshot_v1() to service_role;
comment on table platform_private.charts2_recording_determination_events_v1 is
  'Private immutable Charts recording determination revisions; not canonical Registry tracks, claims or public catalogue.';
commit;
