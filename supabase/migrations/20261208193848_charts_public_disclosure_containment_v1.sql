-- Engineering Software: governed chart reads. Public applications use the existing reader.
-- Preserve historical data, publication guards, service access and independent executor ACLs.
ALTER TABLE public.wk_chart_editions_v2 ENABLE ROW LEVEL SECURITY;
CREATE POLICY wk_chart_editions_v2_disclosure_anon_v1 ON public.wk_chart_editions_v2
 AS RESTRICTIVE FOR SELECT TO anon USING (false);
CREATE POLICY wk_chart_editions_v2_disclosure_auth_v1 ON public.wk_chart_editions_v2
 AS RESTRICTIVE FOR SELECT TO authenticated USING ((coalesce(public.current_user_has_capability('view_charts_admin'),false) OR coalesce(public.current_user_is_administrator(),false)));
ALTER TABLE public.wk_chart_entries_v2 ENABLE ROW LEVEL SECURITY;
CREATE POLICY wk_chart_entries_v2_disclosure_anon_v1 ON public.wk_chart_entries_v2
 AS RESTRICTIVE FOR SELECT TO anon USING (false);
CREATE POLICY wk_chart_entries_v2_disclosure_auth_v1 ON public.wk_chart_entries_v2
 AS RESTRICTIVE FOR SELECT TO authenticated USING ((coalesce(public.current_user_has_capability('view_charts_admin'),false) OR coalesce(public.current_user_is_administrator(),false)));
ALTER TABLE public.wk_chart_source_coverage_v2 ENABLE ROW LEVEL SECURITY;
CREATE POLICY wk_chart_source_coverage_v2_disclosure_anon_v1 ON public.wk_chart_source_coverage_v2
 AS RESTRICTIVE FOR SELECT TO anon USING (false);
CREATE POLICY wk_chart_source_coverage_v2_disclosure_auth_v1 ON public.wk_chart_source_coverage_v2
 AS RESTRICTIVE FOR SELECT TO authenticated USING ((coalesce(public.current_user_has_capability('view_charts_admin'),false) OR coalesce(public.current_user_is_administrator(),false)));
DO $check$ BEGIN
 IF (SELECT encode(extensions.digest(p.prosrc,'sha256'),'hex') FROM pg_catalog.pg_proc p WHERE p.oid=to_regprocedure('public.chart_get_edition_integrity_report(text)')) IS DISTINCT FROM '4dd75edec83133858c500d9d534b14e96cb1adcdc28be2ce09bfdaa3dfa61bac' THEN RAISE EXCEPTION 'chart_integrity_report_preimage_mismatch'; END IF;
END $check$;
CREATE OR REPLACE FUNCTION public.chart_get_edition_integrity_report(p_edition_id text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with edition as (
    select
      e.id,
      e.program_id,
      e.edition_slug,
      e.status,
      e.entry_count,
      case when e.program_id='top100'
        and p.public_slug='top100' and p.market_slug='KE'
        and e.methodology_version='consumption_led_cultural_presence_v1'
        and e.scoring_policy_version in ('charts2-private-ordinal-v1','charts2-private-ordinal-determination-v2')
      then true else false end as charts2_origin_neutral,
      upper(coalesce(nullif(p.market_slug, ''), '')) as target_iso2,
      p.public_slug,
      p.source_family_slug,
      p.market_slug
    from public.wk_chart_editions_v2 e
    join public.wk_chart_programs_v2 p on p.id = e.program_id
    where e.id = p_edition_id
      and (
        current_setting('role',true) = 'service_role'
        OR (current_setting('role',true) IN ('none','postgres','supabase_admin') AND session_user IN ('postgres','supabase_admin'))
        OR (auth.uid() IS NOT NULL AND (coalesce(public.current_user_has_capability('view_charts_admin'),false) OR coalesce(public.current_user_is_administrator(),false)))
      )
    limit 1
  ),
  entries as (
    select
      ce.id,
      ce.rank,
      ce.track_title,
      ce.artist_name,
      ce.artist_slug,
      ce.track_slug,
      coalesce(ce.total_score, 0)::numeric as total_score
    from public.wk_chart_entries_v2 ce
    join edition e on e.id = ce.edition_id
  ),
  entry_tokens as (
    select
      en.id as entry_id,
      t.token_slug
    from entries en
    cross join lateral public.chart_entry_artist_token_slugs(en.artist_slug, en.artist_name) t
  ),
  token_resolution as (
    select
      et.entry_id,
      et.token_slug,
      coalesce(alias_artist.id, direct_artist.id) as artist_id,
      coalesce(alias_artist.slug, direct_artist.slug) as canonical_slug,
      coalesce(alias_artist.display_name, direct_artist.display_name) as canonical_name,
      coalesce(alias_artist.origin_iso2, direct_artist.origin_iso2) as origin_iso2,
      case
        when alias_artist.id is not null then 'alias'
        when direct_artist.id is not null then 'direct'
        else 'unresolved'
      end as resolved_via
    from entry_tokens et
    left join public.registry_artist_aliases a
      on lower(a.alias_slug) = et.token_slug
     and coalesce(a.status, 'active') = 'active'
    left join public.registry_artists alias_artist
      on alias_artist.id = a.canonical_artist_id
     and alias_artist.status = 'active'
    left join public.registry_artists direct_artist
      on lower(direct_artist.slug) = et.token_slug
     and direct_artist.status = 'active'
  ),
  entry_origin_state as (
    select
      en.id,
      en.rank,
      en.track_title,
      en.artist_name,
      en.artist_slug,
      en.track_slug,
      en.total_score,
      coalesce(count(tr.artist_id) filter (where tr.artist_id is not null), 0) as resolved_artist_count,
      coalesce(count(*) filter (where tr.artist_id is null), 0) as unresolved_artist_count,
      coalesce(count(*) filter (where upper(coalesce(tr.origin_iso2, '')) = ed.target_iso2), 0) as matching_origin_count,
      coalesce(jsonb_agg(
        distinct jsonb_build_object(
          'sourceSlug', tr.token_slug,
          'canonicalSlug', tr.canonical_slug,
          'canonicalName', tr.canonical_name,
          'originIso2', tr.origin_iso2,
          'resolvedVia', tr.resolved_via
        )
      ) filter (where tr.token_slug is not null), '[]'::jsonb) as artists
    from entries en
    cross join edition ed
    left join token_resolution tr on tr.entry_id = en.id
    group by en.id, en.rank, en.track_title, en.artist_name, en.artist_slug, en.track_slug, en.total_score
  ),
  summary as (
    select
      ed.*,
      count(eos.id)::integer as total_entries,
      count(eos.id) filter (where eos.total_score > 0)::integer as scored_entries,
      coalesce(max(eos.total_score), 0)::numeric as max_score,
      count(eos.id) filter (where eos.resolved_artist_count = 0)::integer as unresolved_origin_entries,
      count(eos.id) filter (
        where eos.resolved_artist_count > 0
          and eos.matching_origin_count = 0
      )::integer as country_ineligible_entries
    from edition ed
    left join entry_origin_state eos on true
    group by ed.id, ed.program_id, ed.edition_slug, ed.status, ed.entry_count, ed.target_iso2, ed.public_slug, ed.source_family_slug, ed.market_slug, ed.charts2_origin_neutral
  ),
  blockers as (
    select
      s.*,
      array_remove(array[
        case when s.total_entries = 0 then 'empty_edition' end,
        case when s.scored_entries = 0 or s.max_score = 0 then 'unscored_edition' end,
        case when s.unresolved_origin_entries > 0 and not s.charts2_origin_neutral
          then 'unresolved_artist_origins' end,
        case when s.country_ineligible_entries > 0 and not s.charts2_origin_neutral
          then 'country_ineligible_entries' end,
        case when s.charts2_origin_neutral
          and (s.total_entries<>100 or s.entry_count is distinct from 100)
          then 'charts2_requires_exact_100' end,
        -- A future actor-authorized publisher must replace this HOLD with
        -- verified immutable freeze, revised-method and actor-release proof.
        case when s.charts2_origin_neutral and s.id like 'charts2-recording-%' then 'charts2_requires_governed_release'
             when s.charts2_origin_neutral then 'charts2_publisher_not_enabled' end
      ], null) as blocker_codes
    from summary s
  ),
  invalid_rows as (
    select coalesce(jsonb_agg(
      jsonb_build_object(
        'id', eos.id,
        'rank', eos.rank,
        'trackTitle', eos.track_title,
        'artistName', eos.artist_name,
        'artistSlug', eos.artist_slug,
        'trackSlug', eos.track_slug,
        'totalScore', eos.total_score,
        'resolvedArtistCount', eos.resolved_artist_count,
        'matchingOriginCount', eos.matching_origin_count,
        'artists', eos.artists,
        'reason',
          case
            when eos.total_score <= 0 then 'unscored'
            when eos.resolved_artist_count = 0 then 'unresolved_artist_origin'
            when eos.matching_origin_count = 0 then 'no_artist_matches_target_country'
            else 'ok'
          end
      )
      order by eos.rank
    ) filter (
      where eos.total_score <= 0
         or (not ed.charts2_origin_neutral
           and (eos.resolved_artist_count = 0
             or eos.matching_origin_count = 0))
    ), '[]'::jsonb) as rows
    from entry_origin_state eos
    cross join edition ed
  )
  select jsonb_build_object(
    'editionId', p_edition_id,
    'programSlug', b.public_slug,
    'familySlug', coalesce(b.source_family_slug, b.public_slug),
    'marketSlug', b.market_slug,
    'targetIso2', b.target_iso2,
    'totalEntries', coalesce(b.total_entries, 0),
    'entryCount', coalesce(b.entry_count, 0),
    'scoredEntries', coalesce(b.scored_entries, 0),
    'maxScore', coalesce(b.max_score, 0),
    'unresolvedOriginEntries', coalesce(b.unresolved_origin_entries, 0),
    'countryIneligibleEntries', coalesce(b.country_ineligible_entries, 0),
    'blockers', to_jsonb(coalesce(b.blocker_codes, array[]::text[])),
    'publishable', coalesce(array_length(b.blocker_codes, 1), 0) = 0,
    'invalidRows', invalid_rows.rows
  ) || case when b.charts2_origin_neutral and b.id like 'charts2-recording-%' then jsonb_build_object('releaseAuthority','recording_workflow_v2','releaseStatus',b.status) else '{}'::jsonb end
  from blockers b, invalid_rows;
$function$
;
REVOKE EXECUTE ON FUNCTION public.chart_get_edition_integrity_report(text) FROM PUBLIC, anon;
