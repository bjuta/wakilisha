-- #1471: reporting refresh authority. No scheduler activation in this migration.
-- The previously tested period aggregation migration is deliberately unchanged.
-- Serialize claim decisions for one property; the existing run row is the durable
-- lease. A stale worker cannot complete a run after its lease is failed.
create function public.admin_gsc_claim_import_v1(
 p_site_url text,p_start_date date,p_end_date date,p_actor uuid,p_scheduled boolean
) returns jsonb language plpgsql security invoker set search_path=''
as $function$
declare v_run public.seo_search_console_sync_runs%rowtype;
begin
 if p_site_url is null or btrim(p_site_url)='' or length(p_site_url)>2048
 or p_start_date is null or p_end_date is null or p_end_date<p_start_date
 or p_end_date-p_start_date>27
 or p_end_date>(statement_timestamp() at time zone 'America/Los_Angeles')::date-3
 or p_scheduled is null or (p_scheduled and p_actor is not null) or (not p_scheduled and p_actor is null) then
  raise exception 'Invalid import claim' using errcode='22023';
 end if;
 if not pg_try_advisory_xact_lock(hashtextextended('wk:gsc:import:'||p_site_url,0)) then
  return jsonb_build_object('state','busy');
 end if;
 update public.seo_search_console_sync_runs set status='failed',
   completed_at=clock_timestamp(),error_message='Import lease expired.'
 where site_url=p_site_url and status in ('running','pending')
   and started_at<clock_timestamp()-interval '15 minutes';
 if exists(select 1 from public.seo_search_console_sync_runs where site_url=p_site_url and status in ('running','pending')) then
  return jsonb_build_object('state','busy');
 end if;
 if p_scheduled then
  select * into v_run from public.seo_search_console_sync_runs
  where site_url=p_site_url and start_date=p_start_date and end_date=p_end_date
    and status='succeeded' and dimensions=array['query','page']::text[]
  order by completed_at desc nulls last,id desc limit 1;
  if found then return jsonb_build_object('state','already_complete','runId',v_run.id); end if;
 end if;
 if exists(select 1 from public.seo_search_console_sync_runs where site_url=p_site_url
   and started_at>clock_timestamp()-interval '1 minute') then
  return jsonb_build_object('state','cooldown');
 end if;
 insert into public.seo_search_console_sync_runs(status,site_url,start_date,end_date,dimensions,created_by,started_at)
 values('running',p_site_url,p_start_date,p_end_date,array['query','page'],p_actor,clock_timestamp())
 returning * into v_run;
 return jsonb_build_object('state','claimed','runId',v_run.id);
end;
$function$;
revoke all on function public.admin_gsc_claim_import_v1(text,date,date,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.admin_gsc_claim_import_v1(text,date,date,uuid,boolean) to service_role;

-- Also fence concurrent direct inserts from the previous transport during rollout.
create unique index seo_search_console_one_active_import_v1
 on public.seo_search_console_sync_runs(site_url)
 where status in ('running','pending');

-- Successful visibility requires exact persisted row membership and totals,
-- not merely a provider HTTP response or partial preview.
create function public.admin_gsc_complete_import_v1(p_run_id uuid,p_expected_rows integer)
returns jsonb language plpgsql security invoker set search_path=''
as $function$
declare v_run public.seo_search_console_sync_runs%rowtype;
 v_rows bigint; v_unique bigint; v_clicks numeric; v_impressions numeric; v_position numeric; v_invalid bigint;
begin
 if p_expected_rows is null or p_expected_rows not between 0 and 100000 then
  raise exception 'Invalid import count' using errcode='22023';
 end if;
 select * into v_run from public.seo_search_console_sync_runs where id=p_run_id for update;
 if not found or v_run.status<>'running' or v_run.started_at<clock_timestamp()-interval '15 minutes' then
  raise exception 'Import lease unavailable' using errcode='22023';
 end if;
 select count(*),count(distinct (query,page_url)),coalesce(sum(clicks),0),coalesce(sum(impressions),0),
 coalesce(sum(position*impressions),0),
 count(*) filter(where site_url is distinct from v_run.site_url or start_date is distinct from v_run.start_date
   or end_date is distinct from v_run.end_date or dimension_set is distinct from 'query_page'
   or query is null or page_url is null or clicks is null or impressions is null or position is null
   or clicks<0 or impressions<0 or clicks>impressions or position<0)
 into v_rows,v_unique,v_clicks,v_impressions,v_position,v_invalid
 from public.seo_search_console_rows where run_id=p_run_id;
 if v_rows<>p_expected_rows or v_unique<>v_rows or v_invalid<>0 then
  raise exception 'Persisted import coverage mismatch' using errcode='22023';
 end if;
 update public.seo_search_console_sync_runs set status='succeeded',completed_at=clock_timestamp(),
 row_count=v_rows,total_clicks=v_clicks,total_impressions=v_impressions,
 average_ctr=coalesce(v_clicks/nullif(v_impressions,0),0),
 average_position=coalesce(v_position/nullif(v_impressions,0),0),error_message=null
 where id=p_run_id returning * into v_run;
 return to_jsonb(v_run);
end;
$function$;
revoke all on function public.admin_gsc_complete_import_v1(uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_gsc_complete_import_v1(uuid,integer) to service_role;

-- Bounded failed-payload retention. Keep metadata and successful source
-- records, including records referenced by SEO decisions. Activation separate.
create function public.admin_gsc_prune_failed_rows_v1()
returns integer language plpgsql security invoker set search_path=''
as $function$
declare v_deleted integer;
begin
 delete from public.seo_search_console_rows where id in (
   select r.id from public.seo_search_console_rows r
   join public.seo_search_console_sync_runs s on s.id=r.run_id
   where s.status='failed' and s.completed_at<clock_timestamp()-interval '7 days'
   order by s.completed_at,r.id limit 1000
 );
 get diagnostics v_deleted=row_count;
 return v_deleted;
end;
$function$;
revoke all on function public.admin_gsc_prune_failed_rows_v1() from public,anon,authenticated,service_role;
grant execute on function public.admin_gsc_prune_failed_rows_v1() to service_role;


-- Signal OS: daily clean rebuild receipts. RLS and grants keep the run ledger
-- outside the browser data API. No job is activated by this migration.
create table public.signal_os_refresh_runs_v1 (
 id uuid primary key default gen_random_uuid(),
 metric_date date not null,
 status text not null check (status in ('running','succeeded','failed')),
 started_at timestamptz not null default clock_timestamp(),
 completed_at timestamptz,
 result jsonb,
 error_code text,
 check ((status='running' and completed_at is null) or
        (status<>'running' and completed_at is not null))
);
alter table public.signal_os_refresh_runs_v1 enable row level security;
revoke all on public.signal_os_refresh_runs_v1 from public,anon,authenticated,service_role;
grant select,insert,update on public.signal_os_refresh_runs_v1 to service_role;
create index signal_os_refresh_runs_v1_date_idx
 on public.signal_os_refresh_runs_v1(metric_date,started_at desc,id);

-- Retain the established score formulas. Rebuild exactly one Nairobi day
-- in a subtransaction; a failed rebuild preserves the previously committed
-- day and non-open editorial decisions. The Edge capability gate is required.
create or replace function public.admin_refresh_signal_os_rollups(
 p_start_date date default ((statement_timestamp() at time zone 'Africa/Nairobi')::date-1),
 p_end_date date default ((statement_timestamp() at time zone 'Africa/Nairobi')::date-1)
) returns jsonb language plpgsql security invoker set search_path=''
as $function$
declare
 v_start date:=p_start_date;
 v_end date:=p_end_date;
 v_entity_rows integer:=0;
 v_score_rows integer:=0;
 v_search_rows integer:=0;
 v_journey_rows integer:=0;
 v_opportunity_rows integer:=0;
 v_run uuid;
 v_result jsonb;
 v_error text;
begin
 if v_start is null or v_end is null or v_start<>v_end
 or v_end>(statement_timestamp() at time zone 'Africa/Nairobi')::date then
  raise exception 'Select exactly one Nairobi reporting day' using errcode='22023';
 end if;
 if not pg_try_advisory_xact_lock(hashtextextended('wk:signal-os:refresh-v1',0)) then
  return jsonb_build_object('ok',false,'code','refresh_busy');
 end if;
 insert into public.signal_os_refresh_runs_v1(metric_date,status)
 values(v_start,'running') returning id into v_run;
 begin
  delete from public.signal_os_entity_daily_metrics
  where metric_date between v_start and v_end;

  delete from public.signal_os_entity_signal_scores
  where score_date between v_start and v_end;

  delete from public.signal_os_journey_edges_daily
  where metric_date between v_start and v_end;

  delete from public.signal_os_search_demand_gaps
  where metric_date between v_start and v_end;

  delete from public.signal_os_content_opportunities
  where opportunity_date between v_start and v_end
    and status = 'open'
    and opportunity_type in ('rising_entity', 'search_gap');

  insert into public.signal_os_entity_daily_metrics (
    metric_date,
    entity_type,
    entity_slug,
    entity_title,
    page_path,
    page_views,
    unique_sessions,
    share_events,
    share_copy_events,
    share_click_events,
    newsletter_events,
    playback_events,
    video_events,
    scroll_events,
    search_mentions,
    referrer_domains,
    first_seen_at,
    last_seen_at,
    sample_context,
    updated_at
  )
  with normalized as (
    select
      id as event_id,
      (created_at at time zone 'Africa/Nairobi')::date as metric_date,
      coalesce(
        nullif(entity_type, ''),
        nullif(context->>'entity_type', ''),
        nullif(context->>'entityType', ''),
        nullif(page_type, ''),
        'page'
      ) as entity_type,
      coalesce(
        nullif(entity_slug, ''),
        nullif(context->>'entity_slug', ''),
        nullif(context->>'entitySlug', ''),
        nullif(context->>'target_slug', ''),
        public.signal_os_slug_from_path(coalesce(context->>'target_url', page_url))
      ) as entity_slug,
      coalesce(
        nullif(context->>'target_title', ''),
        nullif(context->>'entity_title', ''),
        nullif(context->>'entityTitle', ''),
        nullif(context->>'share_title', '')
      ) as entity_title,
      public.signal_os_path_from_url(coalesce(context->>'target_url', page_url)) as page_path,
      event_name,
      session_id,
      referrer,
      created_at,
      coalesce(context, '{}'::jsonb) as context
    from public.analytics_events e
    where created_at >= (v_start::timestamp at time zone 'Africa/Nairobi')
      and created_at < ((v_end + 1)::timestamp at time zone 'Africa/Nairobi')
      and not (coalesce(e.context->'analytics_is_internal'='true'::jsonb,false) or lower(case when jsonb_typeof(e.context->'analytics_traffic_type')='string' then btrim(e.context->'analytics_traffic_type' #>> '{}') else '' end)='internal' or exists(select 1 from unnest(array[case when jsonb_typeof(e.context->'analytics_hostname')='string' then btrim(e.context->'analytics_hostname' #>> '{}') else '' end,substring(btrim(e.page_url) from '(?i)^https?://(?:[^/?#]*@)?(\[[^]]+\]|[^:/?#]+)'),substring(btrim(case when jsonb_typeof(e.context->'raw_page_url')='string' then btrim(e.context->'raw_page_url' #>> '{}') else '' end) from '(?i)^https?://(?:[^/?#]*@)?(\[[^]]+\]|[^:/?#]+)'),substring(btrim(case when jsonb_typeof(e.context->'canonical_page_url')='string' then btrim(e.context->'canonical_page_url' #>> '{}') else '' end) from '(?i)^https?://(?:[^/?#]*@)?(\[[^]]+\]|[^:/?#]+)')]) h(host) where regexp_replace(regexp_replace(lower(btrim(h.host)), '^www\.', ''), '\.$', '') ~ '^(localhost|::1|\[::1\])$|\.local$|^127\.|^10\.|^192\.168\.|^172\.(1[6-9]|2[0-9]|3[01])\.'))
  ),
  filtered as (
    select *
    from normalized
    where entity_slug is not null
      and entity_slug <> ''
      and entity_type not in ('admin', 'auth', 'settings', 'profile')
      and page_path not like '/admin%'
      and page_path not like '/auth%'
      and page_path not like '/settings%'
      and page_path not like '/profile%'
      and page_path not like '/preview%'
  )
  select
    metric_date,
    entity_type,
    entity_slug,
    max(entity_title) filter (where entity_title is not null) as entity_title,
    max(page_path) as page_path,
    count(*) filter (where event_name = 'page_view')::integer as page_views,
    count(distinct nullif(session_id,''))::integer as unique_sessions,
    count(*) filter (where event_name in ('share_click', 'share_copy'))::integer as share_events,
    count(*) filter (where event_name = 'share_copy')::integer as share_copy_events,
    count(*) filter (where event_name = 'share_click')::integer as share_click_events,
    count(*) filter (where event_name in ('newsletter_signup', 'briefing_subscribe'))::integer as newsletter_events,
    count(*) filter (where event_name = 'player_play')::integer as playback_events,
    count(*) filter (where event_name = 'video_play')::integer as video_events,
    count(*) filter (where event_name = 'scroll_depth')::integer as scroll_events,
    count(*) filter (where event_name = 'search_query')::integer as search_mentions,
    count(distinct nullif(regexp_replace(coalesce(referrer, ''), '^https?://([^/]+).*$', '\1'), ''))::integer as referrer_domains,
    min(created_at) as first_seen_at,
    max(created_at) as last_seen_at,
    coalesce((array_agg(context order by created_at desc,event_id desc))[1], '{}'::jsonb) as sample_context,
    now()
  from filtered
  group by metric_date, entity_type, entity_slug;

  get diagnostics v_entity_rows = row_count;

  delete from public.signal_os_entity_daily_metrics
  where metric_date between v_start and v_end
    and (
      entity_type not in ('artist', 'track', 'release', 'article', 'guide', 'chart', 'chart_edition', 'genre', 'label', 'author')
      or entity_slug ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or page_path = '/'
      or page_path like '/admin%'
      or page_path like '/auth%'
      or page_path like '/settings%'
      or page_path like '/profile%'
      or page_path like '/preview%'
      or page_path like '/search%'
      or page_path like '/contact%'
      or page_path like '/about%'
      or page_path like '/privacy%'
      or page_path like '/terms%'
      or page_path like '/faqs%'
    );

  select count(*)::integer
  into v_entity_rows
  from public.signal_os_entity_daily_metrics
  where metric_date between v_start and v_end;

  insert into public.signal_os_entity_signal_scores (
    score_date,
    entity_type,
    entity_slug,
    entity_title,
    page_path,
    signal_score,
    signal_label,
    page_views,
    unique_sessions,
    share_events,
    search_mentions,
    newsletter_events,
    playback_events,
    referrer_domains,
    explanation,
    recommended_action,
    evidence,
    updated_at
  )
  select
    metric_date as score_date,
    entity_type,
    entity_slug,
    entity_title,
    page_path,
    least(100, greatest(0,
      page_views * 4
      + unique_sessions * 7
      + share_events * 16
      + search_mentions * 10
      + newsletter_events * 20
      + playback_events * 12
      + video_events * 8
      + referrer_domains * 6
    ))::integer as signal_score,
    public.signal_os_label_for_score(least(100, greatest(0,
      page_views * 4
      + unique_sessions * 7
      + share_events * 16
      + search_mentions * 10
      + newsletter_events * 20
      + playback_events * 12
      + video_events * 8
      + referrer_domains * 6
    ))::integer) as signal_label,
    page_views,
    unique_sessions,
    share_events,
    search_mentions,
    newsletter_events,
    playback_events,
    referrer_domains,
    concat_ws(
      ', ',
      case when page_views > 0 then page_views || ' page views' end,
      case when unique_sessions > 0 then unique_sessions || ' sessions' end,
      case when share_events > 0 then share_events || ' shares' end,
      case when search_mentions > 0 then search_mentions || ' search mentions' end,
      case when newsletter_events > 0 then newsletter_events || ' newsletter events' end,
      case when playback_events > 0 then playback_events || ' plays' end
    ) as explanation,
    case
      when share_events > 0 then 'Create or boost a tracked campaign around this signal.'
      when search_mentions > 0 then 'Turn this demand into search-friendly content.'
      when playback_events > 0 then 'Check track context, chart movement, and artist page links.'
      when newsletter_events > 0 then 'Feature this in the next relevant briefing.'
      else 'Open the entity and decide the next editorial move.'
    end as recommended_action,
    jsonb_build_array(
      jsonb_build_object('label', 'Page views', 'value', page_views),
      jsonb_build_object('label', 'Sessions', 'value', unique_sessions),
      jsonb_build_object('label', 'Shares', 'value', share_events),
      jsonb_build_object('label', 'Search mentions', 'value', search_mentions),
      jsonb_build_object('label', 'Newsletter events', 'value', newsletter_events),
      jsonb_build_object('label', 'Playback events', 'value', playback_events)
    ) as evidence,
    now()
  from public.signal_os_entity_daily_metrics
  where metric_date between v_start and v_end;

  get diagnostics v_score_rows = row_count;

  delete from public.signal_os_entity_signal_scores
  where score_date between v_start and v_end
    and (
      entity_type not in ('artist', 'track', 'release', 'article', 'guide', 'chart', 'chart_edition', 'genre', 'label', 'author')
      or entity_slug ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or page_path = '/'
      or page_path like '/admin%'
      or page_path like '/auth%'
      or page_path like '/settings%'
      or page_path like '/profile%'
      or page_path like '/preview%'
      or page_path like '/search%'
      or page_path like '/contact%'
      or page_path like '/about%'
      or page_path like '/privacy%'
      or page_path like '/terms%'
      or page_path like '/faqs%'
    );

  select count(*)::integer
  into v_score_rows
  from public.signal_os_entity_signal_scores
  where score_date between v_start and v_end;

  insert into public.signal_os_search_demand_gaps (
    metric_date,
    query,
    searches,
    unique_sessions,
    zero_result_events,
    matched_entity_type,
    matched_entity_slug,
    opportunity_score,
    recommended_action,
    sample_context,
    updated_at
  )
  with search_events as (
    select
      id as event_id,
      (created_at at time zone 'Africa/Nairobi')::date as metric_date,
      lower(trim(coalesce(context->>'search_query', context->>'query', ''))) as query,
      session_id,
      case when context->'results_count'='0'::jsonb or context->>'results_count'='0' then 0 else null end as results_count,
      coalesce(context->>'entity_type', entity_type) as matched_entity_type,
      coalesce(context->>'entity_slug', entity_slug) as matched_entity_slug,
      coalesce(context, '{}'::jsonb) as context,
      created_at
    from public.analytics_events e
    where created_at >= (v_start::timestamp at time zone 'Africa/Nairobi')
      and created_at < ((v_end + 1)::timestamp at time zone 'Africa/Nairobi')
      and not (coalesce(e.context->'analytics_is_internal'='true'::jsonb,false) or lower(case when jsonb_typeof(e.context->'analytics_traffic_type')='string' then btrim(e.context->'analytics_traffic_type' #>> '{}') else '' end)='internal' or exists(select 1 from unnest(array[case when jsonb_typeof(e.context->'analytics_hostname')='string' then btrim(e.context->'analytics_hostname' #>> '{}') else '' end,substring(btrim(e.page_url) from '(?i)^https?://(?:[^/?#]*@)?(\[[^]]+\]|[^:/?#]+)'),substring(btrim(case when jsonb_typeof(e.context->'raw_page_url')='string' then btrim(e.context->'raw_page_url' #>> '{}') else '' end) from '(?i)^https?://(?:[^/?#]*@)?(\[[^]]+\]|[^:/?#]+)'),substring(btrim(case when jsonb_typeof(e.context->'canonical_page_url')='string' then btrim(e.context->'canonical_page_url' #>> '{}') else '' end) from '(?i)^https?://(?:[^/?#]*@)?(\[[^]]+\]|[^:/?#]+)')]) h(host) where regexp_replace(regexp_replace(lower(btrim(h.host)), '^www\.', ''), '\.$', '') ~ '^(localhost|::1|\[::1\])$|\.local$|^127\.|^10\.|^192\.168\.|^172\.(1[6-9]|2[0-9]|3[01])\.'))
      and event_name = 'search_query'
  )
  select
    metric_date,
    query,
    count(*)::integer as searches,
    count(distinct nullif(session_id,''))::integer as unique_sessions,
    count(*) filter (where results_count = 0)::integer as zero_result_events,
    max(matched_entity_type) filter (where matched_entity_type is not null),
    max(matched_entity_slug) filter (where matched_entity_slug is not null),
    least(100, count(*) * 12 + count(*) filter (where results_count = 0) * 20)::integer as opportunity_score,
    case
      when count(*) filter (where results_count = 0) > 0 then 'Fix this demand gap: ingest entity, add alias, write content, or improve search mapping.'
      else 'Refresh the best answer and add stronger entity links.'
    end,
    coalesce((array_agg(context order by created_at desc,event_id desc))[1], '{}'::jsonb),
    now()
  from search_events
  where query <> ''
  group by metric_date, query;

  get diagnostics v_search_rows = row_count;

  insert into public.signal_os_journey_edges_daily (
    metric_date,
    from_type,
    from_slug,
    from_title,
    from_path,
    to_type,
    to_slug,
    to_title,
    to_path,
    sessions,
    transitions,
    updated_at
  )
  with page_events as (
    select
      id as event_id,
      (created_at at time zone 'Africa/Nairobi')::date as metric_date,
      session_id,
      created_at,
      coalesce(nullif(entity_type, ''), nullif(context->>'entity_type', ''), nullif(context->>'entityType', ''), nullif(page_type, ''), 'page') as entity_type,
      coalesce(nullif(entity_slug, ''), nullif(context->>'entity_slug', ''), nullif(context->>'entitySlug', ''), public.signal_os_slug_from_path(page_url)) as entity_slug,
      coalesce(nullif(context->>'target_title', ''), nullif(context->>'entity_title', ''), nullif(context->>'share_title', '')) as entity_title,
      public.signal_os_path_from_url(page_url) as page_path,
      lead(coalesce(nullif(entity_type, ''), nullif(context->>'entity_type', ''), nullif(context->>'entityType', ''), nullif(page_type, ''), 'page')) over (partition by session_id, (created_at at time zone 'Africa/Nairobi')::date order by created_at,id) as next_type,
      lead(coalesce(nullif(entity_slug, ''), nullif(context->>'entity_slug', ''), nullif(context->>'entitySlug', ''), public.signal_os_slug_from_path(page_url))) over (partition by session_id, (created_at at time zone 'Africa/Nairobi')::date order by created_at,id) as next_slug,
      lead(coalesce(nullif(context->>'target_title', ''), nullif(context->>'entity_title', ''), nullif(context->>'share_title', ''))) over (partition by session_id, (created_at at time zone 'Africa/Nairobi')::date order by created_at,id) as next_title,
      lead(public.signal_os_path_from_url(page_url)) over (partition by session_id, (created_at at time zone 'Africa/Nairobi')::date order by created_at,id) as next_path
    from public.analytics_events e
    where created_at >= (v_start::timestamp at time zone 'Africa/Nairobi')
      and created_at < ((v_end + 1)::timestamp at time zone 'Africa/Nairobi')
      and not (coalesce(e.context->'analytics_is_internal'='true'::jsonb,false) or lower(case when jsonb_typeof(e.context->'analytics_traffic_type')='string' then btrim(e.context->'analytics_traffic_type' #>> '{}') else '' end)='internal' or exists(select 1 from unnest(array[case when jsonb_typeof(e.context->'analytics_hostname')='string' then btrim(e.context->'analytics_hostname' #>> '{}') else '' end,substring(btrim(e.page_url) from '(?i)^https?://(?:[^/?#]*@)?(\[[^]]+\]|[^:/?#]+)'),substring(btrim(case when jsonb_typeof(e.context->'raw_page_url')='string' then btrim(e.context->'raw_page_url' #>> '{}') else '' end) from '(?i)^https?://(?:[^/?#]*@)?(\[[^]]+\]|[^:/?#]+)'),substring(btrim(case when jsonb_typeof(e.context->'canonical_page_url')='string' then btrim(e.context->'canonical_page_url' #>> '{}') else '' end) from '(?i)^https?://(?:[^/?#]*@)?(\[[^]]+\]|[^:/?#]+)')]) h(host) where regexp_replace(regexp_replace(lower(btrim(h.host)), '^www\.', ''), '\.$', '') ~ '^(localhost|::1|\[::1\])$|\.local$|^127\.|^10\.|^192\.168\.|^172\.(1[6-9]|2[0-9]|3[01])\.'))
      and event_name = 'page_view'
      and nullif(session_id,'') is not null
  )
  select
    metric_date,
    entity_type as from_type,
    entity_slug as from_slug,
    max(entity_title) as from_title,
    max(page_path) as from_path,
    next_type as to_type,
    next_slug as to_slug,
    max(next_title) as to_title,
    max(next_path) as to_path,
    count(distinct nullif(session_id,''))::integer as sessions,
    count(*)::integer as transitions,
    now()
  from page_events
  where entity_slug is not null
    and next_slug is not null
    and entity_slug <> next_slug
    and page_path not like '/admin%'
    and page_path not like '/preview%'
    and next_path not like '/admin%'
    and next_path not like '/preview%'
  group by metric_date, entity_type, entity_slug, next_type, next_slug;

  get diagnostics v_journey_rows = row_count;

  delete from public.signal_os_journey_edges_daily
  where metric_date between v_start and v_end
    and (
      from_type not in ('artist', 'track', 'release', 'article', 'guide', 'chart', 'chart_edition', 'genre', 'label', 'author')
      or to_type not in ('artist', 'track', 'release', 'article', 'guide', 'chart', 'chart_edition', 'genre', 'label', 'author')
      or from_slug ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or to_slug ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or from_path = '/'
      or to_path = '/'
      or from_path like '/admin%'
      or to_path like '/admin%'
      or from_path like '/auth%'
      or to_path like '/auth%'
      or from_path like '/settings%'
      or to_path like '/settings%'
      or from_path like '/profile%'
      or to_path like '/profile%'
      or from_path like '/preview%'
      or to_path like '/preview%'
      or from_path like '/search%'
      or to_path like '/search%'
      or from_path like '/contact%'
      or to_path like '/contact%'
      or from_path like '/about%'
      or to_path like '/about%'
      or from_path like '/privacy%'
      or to_path like '/privacy%'
      or from_path like '/terms%'
      or to_path like '/terms%'
      or from_path like '/faqs%'
      or to_path like '/faqs%'
    );

  select count(*)::integer
  into v_journey_rows
  from public.signal_os_journey_edges_daily
  where metric_date between v_start and v_end;

  insert into public.signal_os_content_opportunities (
    opportunity_date,
    opportunity_type,
    entity_type,
    entity_slug,
    entity_title,
    query,
    page_path,
    opportunity_score,
    title,
    reason,
    recommended_action,
    evidence,
    status,
    updated_at
  )
  select
    score_date,
    'rising_entity',
    entity_type,
    entity_slug,
    entity_title,
    null,
    page_path,
    signal_score,
    'Lean into ' || coalesce(entity_title, replace(entity_slug, '-', ' ')),
    signal_label || ' signal: ' || coalesce(explanation, 'activity is moving.'),
    recommended_action,
    evidence,
    'open',
    now()
  from public.signal_os_entity_signal_scores s
  where score_date between v_start and v_end
    and signal_score >= 50
    and not exists (
      select 1 from public.signal_os_content_opportunities o
      where o.opportunity_date=s.score_date and o.opportunity_type='rising_entity'
        and o.entity_type=s.entity_type and o.entity_slug=s.entity_slug and o.status<>'open'
    )
  order by signal_score desc,entity_type,entity_slug
  limit 50;

  insert into public.signal_os_content_opportunities (
    opportunity_date,
    opportunity_type,
    query,
    opportunity_score,
    title,
    reason,
    recommended_action,
    evidence,
    status,
    updated_at
  )
  select
    metric_date,
    'search_gap',
    query,
    opportunity_score,
    'Fix search demand for "' || query || '"',
    searches || ' searches' || case when zero_result_events > 0 then ', including zero-result events.' else '.' end,
    recommended_action,
    jsonb_build_array(
      jsonb_build_object('label', 'Searches', 'value', searches),
      jsonb_build_object('label', 'Sessions', 'value', unique_sessions),
      jsonb_build_object('label', 'Zero-result events', 'value', zero_result_events)
    ),
    'open',
    now()
  from public.signal_os_search_demand_gaps s
  where metric_date between v_start and v_end
    and opportunity_score >= 25
    and not exists (
      select 1 from public.signal_os_content_opportunities o
      where o.opportunity_date=s.metric_date and o.opportunity_type='search_gap'
        and o.query=s.query and o.status<>'open'
    )
  order by opportunity_score desc,query
  limit 50;

  select count(*)::integer
  into v_opportunity_rows
  from public.signal_os_content_opportunities
  where opportunity_date between v_start and v_end
    and status = 'open';

  v_result := jsonb_build_object(
    'ok', true,
    'startDate', v_start,
    'endDate', v_end,
    'entityMetricRows', v_entity_rows,
    'scoreRows', v_score_rows,
    'searchGapRows', v_search_rows,
    'journeyRows', v_journey_rows,
    'opportunityRows', v_opportunity_rows
  );
  update public.signal_os_refresh_runs_v1 set status='succeeded',
    completed_at=clock_timestamp(),result=v_result where id=v_run;
  return v_result||jsonb_build_object('runId',v_run);
 exception when others then
  get stacked diagnostics v_error=returned_sqlstate;
  update public.signal_os_refresh_runs_v1 set status='failed',
    completed_at=clock_timestamp(),error_code=v_error where id=v_run;
  return jsonb_build_object('ok',false,'code','refresh_failed','runId',v_run);
 end;
end;
$function$;
revoke all on function public.admin_refresh_signal_os_rollups(date,date) from public,anon,authenticated,service_role;
grant execute on function public.admin_refresh_signal_os_rollups(date,date) to service_role;

create function public.admin_signal_os_coverage_v1(p_start_date date,p_end_date date)
returns jsonb language plpgsql stable security invoker set search_path=''
as $function$
declare v_days jsonb; v_last timestamptz; v_attempt jsonb;
begin
 if p_start_date is null or p_end_date is null or p_start_date>p_end_date
 or p_end_date-p_start_date>365 or p_end_date>(statement_timestamp() at time zone 'Africa/Nairobi')::date then
  raise exception 'Invalid Signal OS coverage period' using errcode='22023';
 end if;
 select coalesce(jsonb_agg(d.metric_date order by d.metric_date),'[]'::jsonb),max(d.completed_at)
 into v_days,v_last from (
   select metric_date,max(completed_at) as completed_at
   from public.signal_os_refresh_runs_v1
   where status='succeeded' and metric_date between p_start_date and p_end_date
   group by metric_date
 ) d;
 select jsonb_build_object('date',metric_date,'status',status,'startedAt',started_at,'completedAt',completed_at)
 into v_attempt from public.signal_os_refresh_runs_v1
 where metric_date between p_start_date and p_end_date
 order by started_at desc,id desc limit 1;
 return jsonb_build_object('days',v_days,'lastSuccessAt',v_last,'latestAttempt',v_attempt);
end;
$function$;
revoke all on function public.admin_signal_os_coverage_v1(date,date) from public,anon,authenticated,service_role;
grant execute on function public.admin_signal_os_coverage_v1(date,date) to service_role;

-- Bounded catch-up: a scheduler invocation chooses at most one completed
-- Nairobi day. Revisit yesterday and the previous day once per calendar day
-- for late arrivals, then fill gaps in the trailing 30 completed days.
create function public.admin_signal_os_refresh_due_v1()
returns jsonb language plpgsql security invoker set search_path=''
as $function$
declare v_today date:=(statement_timestamp() at time zone 'Africa/Nairobi')::date;
 v_day date;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('wk:signal-os:refresh-v1',0)) then
  return jsonb_build_object('ok',false,'code','refresh_busy');
 end if;
 select d.metric_date into v_day
 from (select v_today-i as metric_date,i from generate_series(1,30) i) d
 where not exists (
  select 1 from public.signal_os_refresh_runs_v1 r
  where r.metric_date=d.metric_date and r.status='succeeded'
    and (d.i>2 or r.completed_at >= (v_today::timestamp at time zone 'Africa/Nairobi'))
 )
 order by d.i limit 1;
 if v_day is null then return jsonb_build_object('ok',true,'state','up_to_date'); end if;
 return public.admin_refresh_signal_os_rollups(v_day,v_day);
end;
$function$;
revoke all on function public.admin_signal_os_refresh_due_v1() from public,anon,authenticated,service_role;
grant execute on function public.admin_signal_os_refresh_due_v1() to service_role;

-- Scheduler transport evidence is separate from the provider import run.
-- Private, owner-only; no browser/service-role execution grant.
create table private.reporting_gsc_dispatch_v1 (
 id uuid primary key default gen_random_uuid(),
 attempt_day date not null,
 requested_at timestamptz not null default clock_timestamp(),
 request_id bigint,
 status text not null check(status in ('queued','accepted','failed','unconfirmed')),
 http_status integer,
 completed_at timestamptz,
 failure_code text,
 check ((status='queued' and request_id is not null and completed_at is null)
    or (status<>'queued' and completed_at is not null))
);
alter table private.reporting_gsc_dispatch_v1 enable row level security;
revoke all on private.reporting_gsc_dispatch_v1 from public,anon,authenticated,service_role;
create index reporting_gsc_dispatch_v1_day_idx on private.reporting_gsc_dispatch_v1(attempt_day,requested_at desc);

-- Read only HTTP status/error classes, never persist response bodies, headers,
-- bearer credentials or Vault values in the durable transport ledger.
create function private.reporting_gsc_reconcile_v1()
returns integer language plpgsql security invoker set search_path=''
as $function$
declare v_count integer; v_expired integer;
begin
 update private.reporting_gsc_dispatch_v1 d set
  status=case when r.status_code between 200 and 299 and not coalesce(r.timed_out,false) and r.error_msg is null then 'accepted' else 'failed' end,
  http_status=r.status_code,completed_at=clock_timestamp(),
  failure_code=case when r.status_code between 200 and 299 and not coalesce(r.timed_out,false) and r.error_msg is null then null
    when coalesce(r.timed_out,false) then 'transport_timeout' else 'transport_failed' end
 from net._http_response r where d.status='queued' and d.request_id=r.id;
 get diagnostics v_count=row_count;
 update private.reporting_gsc_dispatch_v1 set status='unconfirmed',
  completed_at=clock_timestamp(),failure_code='response_missing'
 where status='queued' and requested_at<clock_timestamp()-interval '15 minutes';
 get diagnostics v_expired=row_count;
 return v_count+v_expired;
end;
$function$;
revoke all on function private.reporting_gsc_reconcile_v1() from public,anon,authenticated,service_role;

-- Invoked only by the separately activated owner cron job. Project URL is
-- explicitly pinned at activation; no network call on missing/invalid config.
create function private.reporting_gsc_dispatch_due_v1(p_expected_url text)
returns jsonb language plpgsql security invoker set search_path=''
as $function$
declare v_today date:=(statement_timestamp() at time zone 'America/Los_Angeles')::date;
 v_url text; v_gateway text; v_token text; v_request bigint;
begin
 if not pg_try_advisory_xact_lock(hashtextextended('wk:gsc:dispatch-v1',0)) then
  return jsonb_build_object('state','busy');
 end if;
 perform private.reporting_gsc_reconcile_v1();
 if exists(select 1 from private.reporting_gsc_dispatch_v1
   where attempt_day=v_today and status in ('queued','accepted'))
 or (select count(*) from private.reporting_gsc_dispatch_v1 where attempt_day=v_today)>=2 then
  return jsonb_build_object('state','already_attempted');
 end if;
 select decrypted_secret into v_url from vault.decrypted_secrets where name='wk_reporting_project_url';
 select decrypted_secret into v_gateway from vault.decrypted_secrets where name='wk_reporting_gateway_anon_jwt';
 select decrypted_secret into v_token from vault.decrypted_secrets where name='wk_reporting_scheduler_token';
 if v_url is null or p_expected_url is null or v_url<>p_expected_url
    or v_url !~ '^https://[a-z0-9]+\.supabase\.co$'
    or coalesce(length(v_gateway),0)<20 or coalesce(length(v_token),0)<32 then
  insert into private.reporting_gsc_dispatch_v1(attempt_day,status,completed_at,failure_code)
   values(v_today,'failed',clock_timestamp(),'configuration_missing');
  return jsonb_build_object('state','configuration_missing');
 end if;
 begin
  select net.http_post(
    url:=v_url||'/functions/v1/search-console-sync',
    body:='{}'::jsonb,
    headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||v_gateway,
      'apikey',v_gateway,'x-wk-reporting-scheduler',v_token),
    timeout_milliseconds:=180000
  ) into v_request;
  if v_request is null then raise exception 'Request not queued'; end if;
  insert into private.reporting_gsc_dispatch_v1(attempt_day,request_id,status)
   values(v_today,v_request,'queued');
  return jsonb_build_object('state','queued','requestId',v_request);
 exception when others then
  insert into private.reporting_gsc_dispatch_v1(attempt_day,status,completed_at,failure_code)
   values(v_today,'failed',clock_timestamp(),'queue_failed');
  return jsonb_build_object('state','queue_failed');
 end;
end;
$function$;
revoke all on function private.reporting_gsc_dispatch_due_v1(text) from public,anon,authenticated,service_role;
