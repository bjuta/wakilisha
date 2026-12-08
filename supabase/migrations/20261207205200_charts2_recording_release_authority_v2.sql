-- Exact rollback-proven recording release authority; no runtime activation.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
SET LOCAL timezone='UTC';
-- Rollback candidate. Release authority remains ungranted; no actual publication.
CREATE FUNCTION platform_private.charts2_assert_release_fresh_v2(p_freeze uuid,p_now timestamptz)
RETURNS void LANGUAGE plpgsql STABLE SET search_path='' SET timezone='UTC'
AS $fresh$
DECLARE f platform_private.charts2_private_freezes_v1%rowtype; r jsonb; observed timestamptz; native_day date; n int:=0;
BEGIN
 SELECT * INTO STRICT f FROM platform_private.charts2_private_freezes_v1 WHERE id=p_freeze;
 IF p_now IS NULL OR f.frozen_at>p_now OR f.lifecycle IS DISTINCT FROM 'frozen_private' OR f.can_publish IS DISTINCT FROM false
 OR jsonb_array_length(f.source_receipts) IS DISTINCT FROM 5 THEN RAISE EXCEPTION 'charts2_release_freeze_invalid'; END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(f.source_receipts) LOOP
  observed:=(r->>'observed_at')::timestamptz;
  IF observed IS NULL OR observed>f.frozen_at OR observed>p_now OR observed<p_now-interval '7 days' THEN RAISE EXCEPTION 'charts2_release_stale_receipt'; END IF;
  native_day:=(r->>'provider_week_ending_date')::date;
  IF native_day IS NOT NULL AND (native_day>(observed AT TIME ZONE 'UTC')::date OR native_day<(p_now AT TIME ZONE 'UTC')::date-7) THEN RAISE EXCEPTION 'charts2_release_stale_native_period'; END IF;
  IF r->>'source_key'='youtube_ke' THEN
   n:=n+1;
   IF native_day IS NULL OR extract(isodow from native_day)<>4 OR observed<((native_day+1)::timestamp AT TIME ZONE 'UTC') THEN RAISE EXCEPTION 'charts2_release_youtube_period_invalid'; END IF;
  END IF;
 END LOOP;
 IF n<>1 THEN RAISE EXCEPTION 'charts2_release_youtube_period_invalid'; END IF;
 -- Each governed edition must be based on a new set of receipts, including after withdrawal.
 IF EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 e JOIN platform_private.charts2_private_freezes_v1 prior ON e.rule_set_snapshot->>'freeze_id'=prior.id::text
   CROSS JOIN LATERAL jsonb_array_elements(prior.source_receipts) x(a) CROSS JOIN LATERAL jsonb_array_elements(f.source_receipts) y(b)
   WHERE e.program_id='top100' AND e.scoring_policy_version='charts2-private-ordinal-determination-v2' AND e.status IN ('published','withdrawn') AND prior.id<>f.id
   AND (a->>'receipt_id'=b->>'receipt_id' OR (a->>'source_key'=b->>'source_key' AND (b->>'observed_at')::timestamptz<=(a->>'observed_at')::timestamptz)
   OR (a->>'source_key'='youtube_ke' AND b->>'source_key'='youtube_ke' AND (b->>'provider_week_ending_date')::date<=(a->>'provider_week_ending_date')::date)))
 THEN RAISE EXCEPTION 'charts2_release_receipt_reused'; END IF;
END $fresh$;
REVOKE ALL ON FUNCTION platform_private.charts2_assert_release_fresh_v2(uuid,timestamptz) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION platform_private.charts2_release_recording_edition_v2(p_id text,p_input text,p_ranking text,p_date date,p_action text,p_ack text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET timezone='UTC'
AS $release$
DECLARE actor uuid:=auth.uid(); e public.wk_chart_editions_v2%rowtype; f platform_private.charts2_private_freezes_v1%rowtype; prior_marker text; changed int; expected_ack text; target text;
BEGIN
 IF actor IS NULL OR NOT coalesce(public.current_user_has_capability('publish_charts'),false) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_release_actor_denied'; END IF;
 CASE p_action WHEN 'publish' THEN expected_ack:='I approve publishing this exact Kenya Top 100 edition.'; target:='published';
 WHEN 'withdraw' THEN expected_ack:='I approve withdrawing this exact Kenya Top 100 edition.'; target:='withdrawn';
 ELSE RAISE EXCEPTION 'charts2_release_action_invalid'; END CASE;
 IF p_ack IS DISTINCT FROM expected_ack THEN RAISE EXCEPTION 'charts2_release_approval_required'; END IF;
 IF p_id IS NULL OR p_id NOT LIKE 'charts2-recording-%' OR p_date IS NULL OR NOT coalesce(p_input ~ '^[a-f0-9]{64}$',false) OR NOT coalesce(p_ranking ~ '^[a-f0-9]{64}$',false) THEN RAISE EXCEPTION 'charts2_release_request_invalid'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('charts2-recording-stage-v2',0));
 LOCK TABLE public.registry_tracks IN SHARE MODE;
 LOCK TABLE public.wk_chart_editions_v2,public.wk_chart_entries_v2,public.wk_chart_source_coverage_v2 IN SHARE ROW EXCLUSIVE MODE;
 SELECT * INTO STRICT e FROM public.wk_chart_editions_v2 WHERE id=p_id;
 SELECT * INTO STRICT f FROM platform_private.charts2_private_freezes_v1 WHERE id=(e.rule_set_snapshot->>'freeze_id')::uuid;
 IF e.program_id IS DISTINCT FROM 'top100' OR p_id IS DISTINCT FROM 'charts2-recording-'||f.id::text OR e.edition_date IS DISTINCT FROM p_date
 OR e.scoring_policy_version IS DISTINCT FROM 'charts2-private-ordinal-determination-v2' OR e.methodology_version IS DISTINCT FROM 'consumption_led_cultural_presence_v1'
 OR f.input_sha256 IS DISTINCT FROM p_input OR f.ranking_sha256 IS DISTINCT FROM p_ranking
 OR e.rule_set_snapshot->>'input_sha256' IS DISTINCT FROM p_input OR e.rule_set_snapshot->>'ranking_sha256' IS DISTINCT FROM p_ranking
 OR encode(extensions.digest(f.closure_manifest::text,'sha256'),'hex') IS DISTINCT FROM p_input OR encode(extensions.digest(f.ranking::text,'sha256'),'hex') IS DISTINCT FROM p_ranking
 THEN RAISE EXCEPTION 'charts2_release_exact_candidate_required'; END IF;
 IF e.status=target THEN
   IF p_action='publish' AND e.published_by IS DISTINCT FROM actor::text THEN RAISE EXCEPTION 'charts2_release_replay_actor_conflict'; END IF;
   RETURN jsonb_build_object('id',p_id,'status',target,'idempotent',true);
 END IF;
 IF p_action='publish' THEN
   IF e.status IS DISTINCT FROM 'draft' THEN RAISE EXCEPTION 'charts2_release_transition_invalid'; END IF;
   PERFORM platform_private.charts2_assert_recording_draft_v2(p_id);
   PERFORM platform_private.charts2_assert_release_fresh_v2(f.id,clock_timestamp());
   IF EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 z WHERE z.program_id='top100' AND z.id<>p_id AND z.status IN ('published','withdrawn') AND z.edition_date>=p_date) THEN RAISE EXCEPTION 'charts2_release_date_conflict'; END IF;
 ELSE
   IF e.status IS DISTINCT FROM 'published' THEN RAISE EXCEPTION 'charts2_release_transition_invalid'; END IF;
 END IF;
 prior_marker:=current_setting('wakilisha.charts2_release_id',true);
 PERFORM set_config('wakilisha.charts2_release_id',p_id,true);
 IF p_action='publish' THEN
  UPDATE public.wk_chart_editions_v2 SET status='published',edition_label='Kenya Top 100',published_at=clock_timestamp(),published_by=actor::text,updated_at=clock_timestamp() WHERE id=p_id AND status='draft';
 ELSE
  UPDATE public.wk_chart_editions_v2 SET status='withdrawn',updated_at=clock_timestamp() WHERE id=p_id AND status='published';
 END IF;
 GET DIAGNOSTICS changed=ROW_COUNT;
 IF changed<>1 THEN RAISE EXCEPTION 'charts2_release_write_conflict'; END IF;
 PERFORM set_config('wakilisha.charts2_release_id',coalesce(prior_marker,''),true);
 RETURN jsonb_build_object('id',p_id,'status',target,'idempotent',false);
END $release$;
REVOKE ALL ON FUNCTION platform_private.charts2_release_recording_edition_v2(text,text,text,date,text,text) FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION platform_private.charts2_recording_draft_guard_v2()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $guard$
DECLARE v_old text; v_new text; v_governed boolean; v_top boolean; v_id text;
BEGIN
 IF TG_TABLE_NAME='wk_chart_editions_v2' THEN
  IF TG_OP<>'INSERT' THEN v_old:=OLD.id; END IF;
  IF TG_OP<>'DELETE' THEN v_new:=NEW.id; END IF;
  IF TG_OP='INSERT' THEN
   IF NEW.program_id='top100' OR coalesce(v_new LIKE 'charts2-recording-%',false) THEN
    IF current_user<>'postgres' OR NEW.status IS DISTINCT FROM 'draft' OR NEW.program_id IS DISTINCT FROM 'top100' OR coalesce(v_new LIKE 'charts2-recording-%',false) IS NOT TRUE OR current_setting('wakilisha.charts2_stage_id',true) IS DISTINCT FROM v_new
    THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_draft_direct_write_denied'; END IF;
   END IF;
  ELSIF TG_OP='UPDATE' THEN
   IF OLD.id LIKE 'charts2-recording-%' AND NEW.id=OLD.id AND OLD.program_id='top100' AND NEW.program_id='top100'
      AND current_user='postgres' AND current_setting('wakilisha.charts2_release_id',true)=OLD.id
      AND ((OLD.status='draft' AND NEW.status='published' AND NEW.published_by=auth.uid()::text AND NEW.published_at IS NOT NULL AND NEW.edition_label='Kenya Top 100')
        OR (OLD.status='published' AND NEW.status='withdrawn' AND NEW.published_by IS NOT DISTINCT FROM OLD.published_by AND NEW.published_at IS NOT DISTINCT FROM OLD.published_at AND NEW.edition_label=OLD.edition_label))
      AND (to_jsonb(NEW)-ARRAY['status','published_at','published_by','edition_label','updated_at'])=(to_jsonb(OLD)-ARRAY['status','published_at','published_by','edition_label','updated_at'])
   THEN RETURN NEW; END IF;
   IF coalesce(v_old LIKE 'charts2-recording-%',false) OR coalesce(v_new LIKE 'charts2-recording-%',false)
    OR ((OLD.program_id='top100' OR NEW.program_id='top100') AND (NEW.program_id IS DISTINCT FROM OLD.program_id OR NEW.status IS DISTINCT FROM OLD.status AND NEW.status='published'))
    THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_draft_direct_write_denied'; END IF;
  ELSIF coalesce(v_old LIKE 'charts2-recording-%',false) THEN
   RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_draft_direct_write_denied';
  END IF;
 ELSE
  IF TG_OP<>'INSERT' THEN v_old:=OLD.edition_id; END IF;
  IF TG_OP<>'DELETE' THEN v_new:=NEW.edition_id; END IF;
  v_governed:=coalesce(v_old LIKE 'charts2-recording-%',false) OR coalesce(v_new LIKE 'charts2-recording-%',false);
  IF v_governed THEN
   IF TG_OP<>'INSERT' OR current_user<>'postgres' OR current_setting('wakilisha.charts2_stage_id',true) IS DISTINCT FROM v_new
     OR NOT EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 WHERE id=v_new AND program_id='top100' AND status='draft' AND scoring_policy_version='charts2-private-ordinal-determination-v2')
   THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='charts2_draft_direct_write_denied'; END IF;
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $guard$;

CREATE OR REPLACE FUNCTION public.wk_chart_editions_publish_integrity_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if new.status = 'published'
     and old.status is distinct from new.status then
    if old.program_id='top100' and old.id like 'charts2-recording-%' and old.scoring_policy_version='charts2-private-ordinal-determination-v2' then
      if current_setting('wakilisha.charts2_release_id',true) is distinct from old.id
        or not coalesce(public.current_user_has_capability('publish_charts'),false) then
        raise exception using errcode='42501',message='charts2_release_guard_denied';
      end if;
      perform platform_private.charts2_assert_recording_draft_v2(old.id);
      perform platform_private.charts2_assert_release_fresh_v2((old.rule_set_snapshot->>'freeze_id')::uuid,clock_timestamp());
    else
      perform public.chart_assert_publishable_edition(new.id);
    end if;
  end if;

  return new;
end;
$function$
;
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
        case when s.charts2_origin_neutral then 'charts2_publisher_not_enabled' end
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
  )
  from blockers b, invalid_rows;
$function$
;
CREATE POLICY charts2_published_recording_coverage_read_v2 ON public.wk_chart_source_coverage_v2 FOR SELECT TO anon,authenticated
 USING (EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 e WHERE e.id=edition_id AND e.program_id='top100' AND e.status='published' AND e.scoring_policy_version='charts2-private-ordinal-determination-v2'));

COMMIT;
