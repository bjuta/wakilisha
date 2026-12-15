-- #1479: exact canonical Artist slug presentation adapter. No Registry writes.
-- Older public identity collections have slugs, not directly readable UUIDs.
-- Reuse the existing bounded UUID authority; never resolve names or aliases.
create or replace function public.community_get_artist_verification_slug_batch(
  p_artist_slugs text[]
)
returns table(artist_slug text, official boolean)
language plpgsql
stable
security definer
set search_path=pg_catalog
as $function$
begin
  if p_artist_slugs is null or cardinality(p_artist_slugs)>100
     or coalesce(array_ndims(p_artist_slugs),1)<>1
     or exists(select 1 from unnest(p_artist_slugs) as input(slug) where octet_length(input.slug)>1024) then
    raise exception 'artist_verification_slug_batch_invalid' using errcode='22023';
  end if;
  return query
    with matched as materialized (
      select artist.id, artist.slug
      from public.registry_artists artist
      where artist.status='active' and artist.slug=any(p_artist_slugs)
        and artist.slug<>''
    )
    select matched.slug::text, status.official
    from matched
    join public.community_get_artist_verification_batch(array(select m.id from matched m)) status
      on status.artist_id=matched.id
    order by matched.slug;
end;
$function$;

revoke all on function public.community_get_artist_verification_slug_batch(text[])
from public,anon,authenticated,service_role;
grant execute on function public.community_get_artist_verification_slug_batch(text[])
to anon,authenticated;
