-- DRAFT ONLY: stage on an authorized non-production database first.
-- Generate the eventual tracked migration using the repository's Supabase CLI.
-- Preserve caller RLS; do not grant new table access or bypass label restrictions.
create function public.wk_public_release_catalogue_first_v1()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $catalogue$
with releases as materialized (
  select id, slug, title, release_date, release_type, artwork_url, label_id, metadata, description
  from public.registry_releases r where r.status = 'active'
    and exists(select 1 from public.registry_release_tracks m join public.registry_tracks t on t.id=m.track_id
               where m.release_id=r.id and m.status='active' and t.status='active')
  order by coalesce(extract(year from r.release_date),0) desc, r.release_date desc nulls first, r.id asc
  limit 30
), memberships as materialized (
  select m.release_id, m.track_id, m.track_number
  from public.registry_release_tracks m join releases r on r.id=m.release_id
  where m.status='active'
), tracks as materialized (
  select t.id,t.slug from public.registry_tracks t
  where t.status='active' and exists(select 1 from memberships m where m.track_id=t.id)
), release_credits as materialized (
  select a.release_id,a.artist_id,a.artist_name_text,a.artist_slug,a.is_primary,a.credit_order,a.confidence
  from public.registry_release_artists a join releases r on r.id=a.release_id
  where a.status='active'
), track_credits as materialized (
  select a.track_id,a.artist_name_text,a.display_credit,a.artist_slug,a.is_primary,a.is_featured,a.credit_order
  from public.registry_track_artists a
  where a.status='active' and exists(select 1 from memberships m where m.track_id=a.track_id)
), labels as materialized (
  select l.id,l.name from public.registry_labels l
  where exists(select 1 from releases r where r.label_id=l.id)
)
select jsonb_build_object(
  'version',1,
  'counts',jsonb_build_object('releases',(select count(*) from releases),'memberships',(select count(*) from memberships),'tracks',(select count(*) from tracks),'releaseArtists',(select count(*) from release_credits),'trackArtists',(select count(*) from track_credits),'labels',(select count(*) from labels)),
  'releases',coalesce((select jsonb_agg(to_jsonb(r) order by r.release_date desc nulls first, r.id asc) from releases r),'[]'::jsonb),
  'memberships',coalesce((select jsonb_agg(to_jsonb(m)) from memberships m),'[]'::jsonb),
  'tracks',coalesce((select jsonb_agg(to_jsonb(t)) from tracks t),'[]'::jsonb),
  'releaseArtists',coalesce((select jsonb_agg(to_jsonb(a) order by a.credit_order asc) from release_credits a),'[]'::jsonb),
  'trackArtists',coalesce((select jsonb_agg(to_jsonb(a) order by a.credit_order asc) from track_credits a),'[]'::jsonb),
  'labels',coalesce((select jsonb_agg(to_jsonb(l)) from labels l),'[]'::jsonb)
);
$catalogue$;
revoke all on function public.wk_public_release_catalogue_first_v1() from public, anon, authenticated;
grant execute on function public.wk_public_release_catalogue_first_v1() to anon, authenticated;
