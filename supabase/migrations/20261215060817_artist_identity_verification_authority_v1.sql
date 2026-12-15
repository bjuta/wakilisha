-- #1479: Public Artist identity verification, never music-work trust.
-- Existing active representation is the only authority. No data mutation.
-- Definer access is intentionally limited to the same public boolean already
-- exposed by community_get_artist_public_presentation(uuid), for bounded IDs.
create or replace function public.community_get_artist_verification_batch(
  p_artist_ids uuid[]
)
returns table(artist_id uuid, official boolean)
language plpgsql
stable
security definer
set search_path=pg_catalog
as $function$
begin
  if p_artist_ids is null or cardinality(p_artist_ids)>100
     or coalesce(array_ndims(p_artist_ids),1)<>1 then
    raise exception 'artist_verification_batch_invalid' using errcode='22023';
  end if;
  return query
    select artist.id, exists (
      select 1
      from public.artist_representations representation
      where representation.artist_id=artist.id
        and representation.status='active'
    )
    from public.registry_artists artist
    where artist.status='active' and artist.id=any(p_artist_ids)
    order by artist.id;
end;
$function$;

revoke all on function public.community_get_artist_verification_batch(uuid[])
from public,anon,authenticated,service_role;
grant execute on function public.community_get_artist_verification_batch(uuid[])
to anon,authenticated;

-- Keep the existing Post visibility and historical authorship semantics.
-- Only change the current representation signal; never hide a Post on revocation.
create or replace function private.community_present_post_actor(
  p_actor_type text,
  p_person_resource_id uuid,
  p_artist_id uuid
)
returns jsonb
language plpgsql
stable
security definer
set search_path=pg_catalog,public,editorial,private
as $$
declare
  v_type text:=lower(btrim(coalesce(p_actor_type,'')));
  v_actor jsonb;
begin
  if v_type='person' and p_person_resource_id is not null then
    select jsonb_build_object(
      'type','person',
      'id',person.resource_id,
      'slug',regexp_replace(alias.path,'^/people/',''),
      'name',presentation.value->>'display_name',
      'image_url',presentation.value->>'avatar_url',
      'canonical_path',alias.path,
      'official',false
    )
    into v_actor
    from editorial.people person
    join editorial.resources resource
      on resource.id=person.resource_id
     and resource.resource_kind='person'
    join editorial.person_identity_links link
      on link.person_resource_id=person.resource_id
     and link.link_state='active'
     and link.user_id is not null
    join public.user_profiles profile
      on profile.user_id=link.user_id
     and profile.status='active'
     and profile.is_public
    cross join lateral (
      select editorial.resolve_person_presentation(
        person.resource_id
      ) as value
    ) presentation
    join lateral (
      select candidate.path
      from editorial.resource_aliases candidate
      where candidate.resource_id=person.resource_id
        and candidate.is_canonical
        and candidate.retired_at is null
      order by candidate.created_at
      limit 1
    ) alias on true
    where person.resource_id=p_person_resource_id
      and person.person_state='active'
      and resource.lifecycle_state='active'
      and resource.visibility='public'
      and nullif(
        btrim(
          coalesce(
            presentation.value->>'display_name',
            ''
          )
        ),
        ''
      ) is not null
    limit 1;

    return v_actor;
  end if;

  if v_type='artist' and p_artist_id is not null then
    select jsonb_build_object(
      'type','artist',
      'id',artist.id,
      'slug',artist.slug,
      'name',artist.display_name,
      'image_url',coalesce(
        presentation.profile_image_url,
        artist.public_image_url
      ),
      'canonical_path','/artists/'||artist.slug,
      'official',exists (
        select 1
        from public.artist_representations representation
        where representation.artist_id=artist.id
          and representation.status='active'
      )
    )
    into v_actor
    from public.registry_artists artist
    left join public.artist_profile_presentations presentation
      on presentation.artist_id=artist.id
    where artist.id=p_artist_id
      and artist.status='active'
    limit 1;

    return v_actor;
  end if;

  return null;
end;
$$;

revoke all on function private.community_present_post_actor(text,uuid,uuid)
from public,anon,authenticated;
