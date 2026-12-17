-- Registry Discography catalogue discovery and bounded acquisition.
-- Existing observation limits and reviewed admission authority are retained.
begin;

set local statement_timeout = '180s';
set local lock_timeout = '5s';

select pg_catalog.pg_advisory_xact_lock(
  pg_catalog.hashtextextended(
    'mizizi-registry-discography-reviewed-evidence-v1', 0
  )
);

do $preflight$
declare
  v_digest text;
begin
  select md5(prosrc)
  into v_digest
  from pg_catalog.pg_proc
  where oid = to_regprocedure(
    'platform_private.registry_discography_validate_observation_v1(uuid,jsonb,text)'
  );

  if v_digest is distinct from 'e3dc5ae08721375c1be1c7fa65876318' then
    raise exception
      'STOP: Existing Discography observation authority differs from the accepted baseline.';
  end if;
end
$preflight$;

create function platform_private.registry_discography_catalogue_ids_v1(
  p_ids jsonb,
  p_max integer
)
returns text[]
language plpgsql
immutable
security definer
set search_path = pg_catalog
as $$
declare
  v_ids text[];
begin
  if jsonb_typeof(p_ids) is distinct from 'array' then
    raise exception using
      errcode = '22023',
      message = 'Invalid Discography catalogue ID set.';
  end if;

  if jsonb_array_length(p_ids) > p_max
     or exists (
       select 1
       from jsonb_array_elements(p_ids) as item(value)
       where jsonb_typeof(value) is distinct from 'string'
         or coalesce(value #>> '{}', '') !~ '^[0-9]+$'
     )
  then
    raise exception using
      errcode = '22023',
      message = 'Invalid or oversized Discography catalogue ID set.';
  end if;

  select coalesce(
    array_agg(distinct value order by value),
    array[]::text[]
  )
  into v_ids
  from jsonb_array_elements_text(p_ids) as item(value);

  if cardinality(v_ids) <> jsonb_array_length(p_ids) then
    raise exception using
      errcode = '22023',
      message = 'Duplicate Discography catalogue IDs.';
  end if;

  return v_ids;
end
$$;

create function platform_private.registry_discography_acquisition_storefront_v1(
  p_artist_id uuid,
  p_discovery_evidence_assertion_id uuid,
  p_album_ids jsonb
)
returns text
language plpgsql
stable
security definer
set search_path = pg_catalog, public, platform_private
as $$
declare
  v_user_id uuid;
  v_snapshot platform_private.registry_discography_provider_snapshots%rowtype;
  v_requested text[];
  v_pending text[];
begin
  v_user_id :=
    platform_private.registry_discography_current_admin_v1();

  v_requested :=
    platform_private.registry_discography_catalogue_ids_v1(
      p_album_ids, 25
    );

  if cardinality(v_requested) = 0 then
    raise exception using
      errcode = '22023',
      message = 'A nonempty acquisition batch is required.';
  end if;

  select snapshot.*
  into v_snapshot
  from platform_private.registry_evidence_assertions assertion
  join platform_private.registry_discography_provider_snapshots snapshot
    on snapshot.id = (assertion.claim_payload->>'snapshot_id')::uuid
  where assertion.id = p_discovery_evidence_assertion_id
    and assertion.subject_type = 'artist'
    and assertion.subject_id = p_artist_id
    and assertion.claim_key =
      'registry.artist.discography.provider_snapshot'
    and assertion.trust_class = 'EXTERNAL_EVIDENCE'
    and assertion.source_kind = 'apple_music_discography_snapshot'
    and assertion.recorded_by_principal_key =
      'user:' || v_user_id::text
    and snapshot.artist_id = p_artist_id
    and snapshot.recorded_by_user_id = v_user_id
    and snapshot.provider = 'apple_music'
    and snapshot.source_payload_fingerprint =
      assertion.source_payload_fingerprint
    and snapshot.observation_fingerprint =
      assertion.claim_payload->>'observation_fingerprint'
    and snapshot.observation#>'{discovery,discovery_only}' =
      'true'::jsonb
    and snapshot.observation#>'{discovery,discovery_exhausted}' =
      'true'::jsonb;

  if not found
     or platform_private.registry_discography_observation_fingerprint_v1(
       v_snapshot.observation
     ) is distinct from v_snapshot.observation_fingerprint
  then
    raise exception using
      errcode = '42501',
      message = 'Discography discovery evidence is unavailable.';
  end if;

  if v_snapshot.acquired_at < now() - interval '30 days'
     or v_snapshot.acquired_at > now() + interval '5 minutes'
  then
    raise exception using
      errcode = 'PT409',
      message = 'Discography discovery evidence is stale.';
  end if;

  v_pending :=
    platform_private.registry_discography_catalogue_ids_v1(
      v_snapshot.observation#>'{discovery,pending_album_ids}',
      1000
    );

  if not (v_requested <@ v_pending) then
    raise exception using
      errcode = 'PT409',
      message = 'Requested Releases are outside the discovered pending catalogue.';
  end if;

  return v_snapshot.storefront;
end
$$;

create function public.admin_validate_registry_discography_acquisition_v1(
  p_artist_id uuid,
  p_discovery_evidence_assertion_id uuid,
  p_album_ids jsonb
)
returns text
language sql
stable
security definer
set search_path = pg_catalog, platform_private
as $$
  select platform_private.registry_discography_acquisition_storefront_v1(
    p_artist_id,
    p_discovery_evidence_assertion_id,
    p_album_ids
  );
$$;

create function platform_private.registry_discography_validate_catalogue_v1(
  p_artist_id uuid,
  p_observation jsonb
)
returns void
language plpgsql
stable
security definer
set search_path = pg_catalog, platform_private
as $$
declare
  v_discovery jsonb := p_observation->'discovery';
  v_discovered text[];
  v_pending text[];
  v_skipped text[];
  v_requested text[];
  v_fetched text[];
  v_observed text[];
  v_failed text[];
  v_storefront text;
begin
  -- Preserve compatibility with legacy observations.
  if v_discovery->'discovery_only' is distinct from 'true'::jsonb
     and not (p_observation ? 'discovery_evidence_assertion_id')
  then
    return;
  end if;

  if jsonb_typeof(v_discovery) is distinct from 'object'
     or v_discovery->'discovery_exhausted' is distinct from 'true'::jsonb
     or v_discovery->'search_page_size' is distinct from '25'::jsonb
     or v_discovery->'discovery_safety_limit' is distinct from '1000'::jsonb
  then
    raise exception using
      errcode = '22023',
      message = 'Invalid Discography discovery contract.';
  end if;

  v_observed :=
    platform_private.registry_discography_catalogue_ids_v1(
      (
        select coalesce(
          jsonb_agg(to_jsonb(album->>'apple_music_id')),
          '[]'::jsonb
        )
        from jsonb_array_elements(p_observation->'albums') album
      ),
      25
    );

  v_failed :=
    platform_private.registry_discography_catalogue_ids_v1(
      p_observation->'failed_album_ids', 25
    );

  if v_discovery->'discovery_only' = 'true'::jsonb then
    v_discovered :=
      platform_private.registry_discography_catalogue_ids_v1(
        v_discovery->'discovered_album_ids', 1000
      );

    v_pending :=
      platform_private.registry_discography_catalogue_ids_v1(
        v_discovery->'pending_album_ids', 1000
      );

    v_skipped :=
      platform_private.registry_discography_catalogue_ids_v1(
        v_discovery->'skipped_existing_album_ids', 1000
      );

    v_fetched :=
      platform_private.registry_discography_catalogue_ids_v1(
        v_discovery->'fetched_album_ids', 25
      );

    if p_observation ? 'discovery_evidence_assertion_id'
       or v_discovery->'targeted' is distinct from 'false'::jsonb
       or cardinality(v_observed) <> 0
       or cardinality(v_failed) <> 0
       or cardinality(v_fetched) <> 0
       or not (v_pending <@ v_discovered)
       or not (v_skipped <@ v_discovered)
       or v_pending && v_skipped
       or cardinality(v_pending) + cardinality(v_skipped)
          <> cardinality(v_discovered)
    then
      raise exception using
        errcode = '22023',
        message = 'Discovery evidence does not account for its complete catalogue.';
    end if;

    return;
  end if;

  if jsonb_typeof(
       p_observation->'discovery_evidence_assertion_id'
     ) is distinct from 'string'
     or v_discovery->'targeted' is distinct from 'true'::jsonb
  then
    raise exception using
      errcode = '22023',
      message = 'Invalid Discography acquisition evidence.';
  end if;

  v_requested :=
    platform_private.registry_discography_catalogue_ids_v1(
      v_discovery->'discovered_album_ids', 25
    );

  v_fetched :=
    platform_private.registry_discography_catalogue_ids_v1(
      v_discovery->'fetched_album_ids', 25
    );

  v_skipped :=
    platform_private.registry_discography_catalogue_ids_v1(
      v_discovery->'skipped_existing_album_ids', 25
    );

  v_storefront :=
    platform_private.registry_discography_acquisition_storefront_v1(
      p_artist_id,
      (p_observation->>'discovery_evidence_assertion_id')::uuid,
      to_jsonb(v_requested)
    );

  if v_storefront is distinct from p_observation->>'storefront'
     or v_requested is distinct from v_fetched
     or cardinality(v_skipped) <> 0
     or not (v_observed <@ v_requested)
     or not (v_failed <@ v_requested)
     or v_observed && v_failed
     or cardinality(v_observed) + cardinality(v_failed)
        <> cardinality(v_requested)
  then
    raise exception using
      errcode = '22023',
      message = 'Acquisition evidence does not account for its exact requested Releases.';
  end if;
end
$$;

revoke all on function
  platform_private.registry_discography_catalogue_ids_v1(jsonb,integer),
  platform_private.registry_discography_acquisition_storefront_v1(uuid,uuid,jsonb),
  platform_private.registry_discography_validate_catalogue_v1(uuid,jsonb),
  public.admin_validate_registry_discography_acquisition_v1(uuid,uuid,jsonb)
from public, anon, authenticated, service_role;

grant execute on function
  public.admin_validate_registry_discography_acquisition_v1(uuid,uuid,jsonb)
to authenticated;

create or replace function platform_private.registry_discography_validate_observation_v1(
  p_artist_id uuid,
  p_observation jsonb,
  p_source_payload_fingerprint text
)
returns void
language plpgsql
stable
security definer
set search_path = pg_catalog, public, platform_private
as $$
declare
  v_artist public.registry_artists%rowtype;
  v_acquired_at timestamptz;
  v_album_count integer;
  v_distinct_album_count integer;
begin
  if p_artist_id is null
     or p_observation is null
     or jsonb_typeof(p_observation) <> 'object'
     or p_source_payload_fingerprint !~ '^[0-9a-f]{64}$'
     or octet_length(p_observation::text) > 2097152
  then
    raise exception using errcode='22023',
      message='Discography provider observation is malformed or exceeds the V1 boundary.';
  end if;

  select artist.*
  into v_artist
  from public.registry_artists artist
  where artist.id=p_artist_id
    and artist.status <> 'archived';

  if not found then
    raise exception using errcode='P0002',
      message='Discography Artist does not exist.';
  end if;

  if p_observation->>'provider' <> 'apple_music'
     or coalesce(p_observation->>'storefront','') !~ '^[a-z]{2}$'
     or p_observation#>>'{artist,id}' is distinct from p_artist_id::text
     or p_observation#>>'{artist,slug}' is distinct from v_artist.slug
     or p_observation#>>'{artist,display_name}' is distinct from v_artist.display_name
     or jsonb_typeof(p_observation->'albums') <> 'array'
     or jsonb_typeof(p_observation->'failed_album_ids') <> 'array'
  then
    raise exception using errcode='22023',
      message='Discography provider observation is outside the exact Artist/provider V1 contract.';
  end if;

  begin
    v_acquired_at := (p_observation->>'acquired_at')::timestamptz;
  exception when others then
    raise exception using errcode='22023',
      message='Discography provider acquisition time is invalid.';
  end;

  if v_acquired_at < now() - interval '30 days'
     or v_acquired_at > now() + interval '5 minutes'
  then
    raise exception using errcode='22023',
      message='Discography provider observation is outside the V1 freshness window.';
  end if;

  v_album_count := jsonb_array_length(p_observation->'albums');
  if v_album_count > 25 then
    raise exception using errcode='22023',
      message='Discography provider observation exceeds the 25-Album V1 ceiling.';
  end if;

  select count(distinct album->>'apple_music_id')::integer
  into v_distinct_album_count
  from jsonb_array_elements(p_observation->'albums') album
  where nullif(btrim(album->>'apple_music_id'),'') is not null;

  if v_distinct_album_count <> v_album_count
     or exists (
       select 1
       from jsonb_array_elements(p_observation->'albums') album
       where jsonb_typeof(album) <> 'object'
          or nullif(btrim(album->>'title'),'') is null
          or album->>'release_type' not in ('album','ep','single')
          or jsonb_typeof(album->'tracks') <> 'array'
          or jsonb_typeof(album->'related_artists') <> 'array'
     )
     or exists (
       select 1
       from jsonb_array_elements(p_observation->'albums') album,
            lateral jsonb_array_elements(album->'tracks') track
       where jsonb_typeof(track) <> 'object'
          or nullif(btrim(track->>'apple_music_id'),'') is null
          or nullif(btrim(track->>'title'),'') is null
     )
     or exists (
       select 1
       from jsonb_array_elements(p_observation->'albums') album
       where (
         select count(*)
         from jsonb_array_elements(album->'tracks') track
       ) <> (
         select count(distinct track->>'apple_music_id')
         from jsonb_array_elements(album->'tracks') track
       )
     )
  then
    raise exception using errcode='22023',
      message='Discography provider observation contains malformed or duplicate Album/Track identity.';
  end if;
  perform platform_private.registry_discography_validate_catalogue_v1(
    p_artist_id,
    p_observation
  );
end
$$;

commit;
