-- #1471: existing admin Edge authorization remains authoritative.
-- Filename minted by Supabase CLI 2.107.0 on the accepted Mac.
create or replace function public.admin_reporting_period_aggregation_v1(p_start_date date,p_end_date date,p_clean boolean)
returns jsonb language plpgsql stable security invoker set search_path=''
as $fn$
declare v_start date; v_result jsonb;
begin
 if p_end_date is null or p_clean is null or p_end_date>(statement_timestamp() at time zone 'Africa/Nairobi')::date then
  raise exception 'Invalid reporting date or traffic mode' using errcode='22023';
 end if;
 v_start:=p_start_date;
 if v_start is null then
  select coalesce((min(created_at) at time zone 'Africa/Nairobi')::date,p_end_date) into v_start
  from public.analytics_events where created_at<((p_end_date+1)::timestamp at time zone 'Africa/Nairobi');
 end if;
 if v_start>p_end_date or p_end_date-v_start>365 then
  raise exception 'Select a reporting period of 366 days or fewer' using errcode='22023';
 end if;
 select x.report into v_result from (with bounds as (
 select v_start::date as start_date,p_end_date::date as end_date,(statement_timestamp() at time zone 'Africa/Nairobi')::date as today
), period_rows as materialized (
 select e.id,e.created_at,(e.created_at at time zone 'Africa/Nairobi')::date as event_day,e.event_name,
 e.page_url as original_url,coalesce(nullif(e.page_url,''),'unknown') as page_url,
 coalesce(nullif(e.page_type,''),'unknown') as page_type,e.entity_type,e.entity_slug,e.context,
 nullif(e.session_id,'') as session_id,e.referrer,
 case when p_clean then coalesce(case when jsonb_typeof(e.context->'analytics_hostname')='string' then btrim(e.context->'analytics_hostname' #>> '{}') end,'') else '' end as hostname,
 case when p_clean then coalesce(case when jsonb_typeof(e.context->'raw_page_url')='string' then btrim(e.context->'raw_page_url' #>> '{}') end,'') else '' end as raw_url,
 case when p_clean then coalesce(case when jsonb_typeof(e.context->'canonical_page_url')='string' then btrim(e.context->'canonical_page_url' #>> '{}') end,'') else '' end as canonical_url
 from public.analytics_events e cross join bounds b
 where e.created_at >= (b.start_date::timestamp at time zone 'Africa/Nairobi')
 and e.created_at < ((b.end_date+1)::timestamp at time zone 'Africa/Nairobi')
 and (not p_clean or not (coalesce(e.context->'analytics_is_internal'='true'::jsonb,false)
   or lower(coalesce(case when jsonb_typeof(e.context->'analytics_traffic_type')='string' then btrim(e.context->'analytics_traffic_type' #>> '{}') end,''))='internal'))
), traffic_keys as materialized (
 -- Known external HTTPS authorities with a literal path delimiter cannot
 -- match the private-host classifier. All other forms use the existing parser.
 select distinct original_url,hostname,raw_url,canonical_url from period_rows where p_clean
 and not (hostname in ('','wakilisha.africa','www.wakilisha.africa')
 and (starts_with(btrim(original_url),'https://wakilisha.africa/') or starts_with(btrim(original_url),'https://www.wakilisha.africa/'))
 and (raw_url='' or (starts_with(raw_url,'https://wakilisha.africa/') or starts_with(raw_url,'https://www.wakilisha.africa/')))
 and (canonical_url='' or (starts_with(canonical_url,'https://wakilisha.africa/') or starts_with(canonical_url,'https://www.wakilisha.africa/'))))
), internal_keys as materialized (
 select k.* from traffic_keys k
 where exists(select 1 from unnest(array[k.hostname,substring(btrim(k.original_url) from '(?i)^https?://(?:[^/?#]*@)?(\[[^]]+\]|[^:/?#]+)'),
 substring(btrim(k.raw_url) from '(?i)^https?://(?:[^/?#]*@)?(\[[^]]+\]|[^:/?#]+)'),substring(btrim(k.canonical_url) from '(?i)^https?://(?:[^/?#]*@)?(\[[^]]+\]|[^:/?#]+)')]) h(host)
 where regexp_replace(regexp_replace(lower(btrim(h.host)), '^www\.', ''), '\.$', '') ~ '^(localhost|::1|\[::1\])$|\.local$|^127\.|^10\.|^192\.168\.|^172\.(1[6-9]|2[0-9]|3[01])\.')
), events as materialized (
 select e.id,e.created_at,e.event_day,e.event_name,e.page_url,e.page_type,e.entity_type,e.entity_slug,e.context,e.session_id,e.referrer
 from period_rows e
 where not exists(select 1 from internal_keys k where k.original_url=e.original_url
 and k.hostname=e.hostname and k.raw_url=e.raw_url and k.canonical_url=e.canonical_url)
), totals as (
 select count(*) as total_events,count(*) filter(where event_name='page_view') as views,count(distinct session_id) filter(where event_name='page_view') as sessions,count(*) filter(where event_name in ('newsletter_signup','briefing_subscribe')) as signups,
 count(*) filter(where event_name='search_query') as searches,count(*) filter(where event_name in ('video_play','player_play')) as videos,count(*) filter(where event_name='scroll_depth') as scrolls,count(*) filter(where event_name in ('share_click','share_copy')) as shares,
 count(*) filter(where event_name='page_view' and event_day=b.today) as today_views,count(distinct session_id) filter(where event_name='page_view' and event_day=b.today) as today_sessions,
 count(*) filter(where event_name in ('newsletter_signup','briefing_subscribe') and event_day=b.today) as today_signups,count(*) filter(where event_name='search_query' and event_day=b.today) as today_searches,count(*) filter(where event_name in ('video_play','player_play') and event_day=b.today) as today_videos from events cross join bounds b
), page_types as (select page_type,count(*) as count from events where event_name='page_view' group by 1 order by count desc,1 limit 100),
 event_types as (select coalesce(nullif(event_name,''),'unknown') as event_name,count(*) as count from events group by 1 order by count desc,1 limit 100),
 top_pages as (select page_url,(array_agg(page_type order by created_at,id))[1] as page_type,count(*) as views from events where event_name='page_view' group by 1 order by views desc,1 limit 20),
 top_entities as (select entity_type,entity_slug,count(*) as views from events where event_name='page_view' and nullif(entity_type,'') is not null and nullif(entity_slug,'') is not null group by 1,2 order by views desc,1,2 limit 20),
 search_rows as (select lower(btrim(context->>'search_query')) as query,count(*) as count,coalesce(bool_or(context->'results_count'='0'::jsonb),false) as zero_results from events where event_name='search_query' and nullif(btrim(context->>'search_query'),'') is not null group by 1 order by count desc,1 limit 20),
 newsletter as (select page_type,coalesce(nullif(context->>'source_section',''),nullif(context->>'source',''),'unknown') as source_section,count(*) as count from events where event_name in ('newsletter_signup','briefing_subscribe') group by 1,2),
 video as (select coalesce(nullif(context->>'platform',''),nullif(context->>'provider',''),'unknown') as platform,count(*) as count from events where event_name in ('video_play','player_play') group by 1 order by count desc,1 limit 20),
 scroll_buckets as (select coalesce(context->>'scroll_percent',context->>'depth','unknown') as label,count(*) as count from events where event_name='scroll_depth' group by 1 order by count desc,1 limit 20),
 scroll_depth as (select case when label ~ '^[+-]?[0-9]{1,6}(\.[0-9]{1,6})?$' then label::numeric else 0 end as scroll_percent,count from scroll_buckets),
 timeline_types as (select unnest(array['home','article','artist_detail','artist_listing','release_detail','genre_detail','label_detail','track_detail','charts_edition','charts_directory','guide_detail','guides_listing','search','magazine_issue','category_detail','tag_detail','author_detail','other']) as type),
 daily as (select event_day,case when page_type in(select type from timeline_types) then page_type else 'other' end as type,count(*) as count from events where event_name='page_view' group by 1,2),
 timeline as (select d.dt::date as dt,jsonb_build_object('date',d.dt::date)||jsonb_object_agg(t.type,coalesce(x.count,0)) as point from bounds b cross join lateral generate_series(b.start_date::timestamp,b.end_date::timestamp,interval '1 day') d(dt) cross join timeline_types t left join daily x on x.event_day=d.dt::date and x.type=t.type where exists(select 1 from daily) group by d.dt),
 referrer_domains as materialized (
 select referrer,coalesce(nullif(regexp_replace(lower(substring(btrim(referrer) from '(?i)^https?://(?:[^/?#]*@)?(\[[^]]+\]|[^:/?#]+)')), '^www\.', ''),''),nullif(btrim(referrer),''),'') as domain from (select distinct referrer from events where referrer is not null) distinct_referrers
), attribution_rows as materialized (
 select id,created_at,event_name,page_url,session_id,coalesce(nullif(case when jsonb_typeof(context #> '{attribution,current,utm_source}')='string' then btrim(context #> '{attribution,current,utm_source}' #>> '{}') else '' end,''),nullif(case when jsonb_typeof(context #> '{attribution,first_touch,utm_source}')='string' then btrim(context #> '{attribution,first_touch,utm_source}' #>> '{}') else '' end,''),'') as source,coalesce(nullif(case when jsonb_typeof(context #> '{attribution,current,utm_medium}')='string' then btrim(context #> '{attribution,current,utm_medium}' #>> '{}') else '' end,''),nullif(case when jsonb_typeof(context #> '{attribution,first_touch,utm_medium}')='string' then btrim(context #> '{attribution,first_touch,utm_medium}' #>> '{}') else '' end,''),'') as medium,coalesce(nullif(case when jsonb_typeof(context #> '{attribution,current,utm_campaign}')='string' then btrim(context #> '{attribution,current,utm_campaign}' #>> '{}') else '' end,''),nullif(case when jsonb_typeof(context #> '{attribution,first_touch,utm_campaign}')='string' then btrim(context #> '{attribution,first_touch,utm_campaign}' #>> '{}') else '' end,''),'') as campaign,coalesce(nullif(case when jsonb_typeof(context #> '{attribution,current,utm_content}')='string' then btrim(context #> '{attribution,current,utm_content}' #>> '{}') else '' end,''),nullif(case when jsonb_typeof(context #> '{attribution,first_touch,utm_content}')='string' then btrim(context #> '{attribution,first_touch,utm_content}' #>> '{}') else '' end,''),'') as content,
 coalesce(nullif(coalesce(nullif(case when jsonb_typeof(context #> '{attribution,current,referrer_domain}')='string' then btrim(context #> '{attribution,current,referrer_domain}' #>> '{}') else '' end,''),nullif(case when jsonb_typeof(context #> '{attribution,first_touch,referrer_domain}')='string' then btrim(context #> '{attribution,first_touch,referrer_domain}' #>> '{}') else '' end,''),''),''),coalesce(r.domain,'')) as referrer_domain,
 coalesce(nullif(coalesce(nullif(case when jsonb_typeof(context #> '{attribution,current,landing_url}')='string' then btrim(context #> '{attribution,current,landing_url}' #>> '{}') else '' end,''),nullif(case when jsonb_typeof(context #> '{attribution,first_touch,landing_url}')='string' then btrim(context #> '{attribution,first_touch,landing_url}' #>> '{}') else '' end,''),''),''),nullif(case when jsonb_typeof(context->'raw_page_url')='string' then btrim(context->'raw_page_url' #>> '{}') else '' end,''),page_url) as landing_url,coalesce(r.domain,'') as raw_referrer_domain from events e left join referrer_domains r on r.referrer=e.referrer
), attribution_totals as (
 select count(*) filter(where source<>'' or medium<>'' or campaign<>'' or referrer_domain<>'') as attributed_events,count(*) filter(where event_name='page_view' and (source<>'' or medium<>'' or campaign<>'' or referrer_domain<>'')) as attributed_views,count(distinct session_id) filter(where source<>'' or medium<>'' or campaign<>'' or referrer_domain<>'') as attributed_sessions from attribution_rows
), bucket_groups as (
 -- Group each dimension directly; no fivefold lateral row expansion or
 -- six-column session tuple sort. Distinct sessions remain exact per bucket.
 select 'sources'::text as kind,coalesce(nullif(source,''),'unknown') as label,
 count(*) as events,count(*) filter(where event_name='page_view') as "pageViews",
 count(*) filter(where event_name in ('newsletter_signup','briefing_subscribe')) as signups,
 count(*) filter(where event_name in ('share_click','share_copy')) as "shareEvents",count(distinct session_id) as sessions
 from attribution_rows group by 2
 union all
 select 'mediums'::text as kind,coalesce(nullif(medium,''),'unknown') as label,
 count(*) as events,count(*) filter(where event_name='page_view') as "pageViews",
 count(*) filter(where event_name in ('newsletter_signup','briefing_subscribe')) as signups,
 count(*) filter(where event_name in ('share_click','share_copy')) as "shareEvents",count(distinct session_id) as sessions
 from attribution_rows group by 2
 union all
 select 'campaigns'::text as kind,coalesce(nullif(campaign,''),'unknown') as label,
 count(*) as events,count(*) filter(where event_name='page_view') as "pageViews",
 count(*) filter(where event_name in ('newsletter_signup','briefing_subscribe')) as signups,
 count(*) filter(where event_name in ('share_click','share_copy')) as "shareEvents",count(distinct session_id) as sessions
 from attribution_rows group by 2
 union all
 select 'contents'::text as kind,coalesce(nullif(content,''),'unknown') as label,
 count(*) as events,count(*) filter(where event_name='page_view') as "pageViews",
 count(*) filter(where event_name in ('newsletter_signup','briefing_subscribe')) as signups,
 count(*) filter(where event_name in ('share_click','share_copy')) as "shareEvents",count(distinct session_id) as sessions
 from attribution_rows group by 2
 union all
 select 'referrers'::text as kind,coalesce(nullif(referrer_domain,''),'direct') as label,
 count(*) as events,count(*) filter(where event_name='page_view') as "pageViews",
 count(*) filter(where event_name in ('newsletter_signup','briefing_subscribe')) as signups,
 count(*) filter(where event_name in ('share_click','share_copy')) as "shareEvents",count(distinct session_id) as sessions
 from attribution_rows group by 2
), bucket_ranked as (select g.*,coalesce(round(g.events*100.0/nullif(c.total_events,0)),0) as percentage,row_number() over(partition by kind order by g.events desc,label) as rn from bucket_groups g cross join totals c),
 bucket_json as (select kind,jsonb_agg(to_jsonb(r)-'kind'-'rn' order by events desc,label) as rows from bucket_ranked r where rn<=20 group by kind),
 landing as (select landing_url as page_url,coalesce(nullif((array_agg(source order by created_at,id))[1],''),'unknown') as source,coalesce(nullif((array_agg(campaign order by created_at,id))[1],''),'unknown') as campaign,count(*) as "pageViews",count(distinct session_id) as sessions from attribution_rows where event_name='page_view' group by 1 order by "pageViews" desc,1 limit 20),
 referrers as (select coalesce(nullif(raw_referrer_domain,''),'direct') as referrer,count(*) as count from attribution_rows where event_name='page_view' group by 1 order by count desc,1 limit 20)
select jsonb_build_object(
 'today',jsonb_build_object('pageViews',today_views,'uniqueSessions',today_sessions,'newsletterSignups',today_signups,'searchQueries',today_searches,'videoPlays',today_videos),
 'kpis',jsonb_build_object('totalPageViews',views,'uniqueSessions',sessions,'newsletterSignups',signups,'searchQueries',searches,'avgDailyViews',ceil(views::numeric/(b.end_date-b.start_date+1)),'topPageType',coalesce((select page_type from page_types order by count desc,page_type limit 1),'—'),'totalVideoPlays',videos,'totalScrollEvents',scrolls),
 'timeline',coalesce((select jsonb_agg(point order by dt) from timeline),'[]'::jsonb),
 'topPages',coalesce((select jsonb_agg(to_jsonb(z) order by views desc,page_url) from top_pages z),'[]'::jsonb),'topEntities',coalesce((select jsonb_agg(to_jsonb(z) order by views desc,entity_type,entity_slug) from top_entities z),'[]'::jsonb),
 'eventDistribution',coalesce((select jsonb_agg(to_jsonb(z) order by count desc,event_name) from event_types z),'[]'::jsonb),'pageTypeDistribution',coalesce((select jsonb_agg(to_jsonb(z) order by count desc,page_type) from page_types z),'[]'::jsonb),
 'searchQueries',coalesce((select jsonb_agg(to_jsonb(z) order by count desc,query) from search_rows z),'[]'::jsonb),'newsletterSources',coalesce((select jsonb_agg(to_jsonb(z) order by count desc,page_type,source_section) from newsletter z),'[]'::jsonb),
 'videoEngagement',coalesce((select jsonb_agg(to_jsonb(z) order by count desc,platform) from video z),'[]'::jsonb),'scrollDepth',coalesce((select jsonb_agg(to_jsonb(z) order by scroll_percent,count desc) from scroll_depth z),'[]'::jsonb),'referrerBreakdown',coalesce((select jsonb_agg(to_jsonb(z) order by count desc,referrer) from referrers z),'[]'::jsonb),
 'attribution',jsonb_build_object('totalEvents',total_events,'totalPageViews',views,'attributedEvents',attributed_events,'attributedPageViews',attributed_views,'unattributedPageViews',views-attributed_views,'attributedSessions',attributed_sessions,
 'sources',coalesce((select rows from bucket_json where kind='sources'),'[]'::jsonb),'mediums',coalesce((select rows from bucket_json where kind='mediums'),'[]'::jsonb),'campaigns',coalesce((select rows from bucket_json where kind='campaigns'),'[]'::jsonb),'contents',coalesce((select rows from bucket_json where kind='contents'),'[]'::jsonb),'referrers',coalesce((select rows from bucket_json where kind='referrers'),'[]'::jsonb),
 'landingPages',coalesce((select jsonb_agg(to_jsonb(z) order by "pageViews" desc,page_url) from landing z),'[]'::jsonb),'shareOutbounds','[]'::jsonb),
 'funnel',jsonb_build_array(jsonb_build_object('step','Page Views','count',views),jsonb_build_object('step','Search Queries','count',searches),jsonb_build_object('step','Share Events','count',shares),jsonb_build_object('step','Newsletter Signups','count',signups))
) as report from totals cross join bounds b cross join attribution_totals) x;
 return v_result;
end;
$fn$;
revoke all on function public.admin_reporting_period_aggregation_v1(date,date,boolean) from public,anon,authenticated,service_role;
grant execute on function public.admin_reporting_period_aggregation_v1(date,date,boolean) to service_role;
-- Retained 150k-event HTTP proof: keep the existing 8s statement timeout.
alter function public.admin_reporting_period_aggregation_v1(date,date,boolean) set jit to off;
alter function public.admin_reporting_period_aggregation_v1(date,date,boolean) set work_mem to '32MB';

-- Fixed ID high-water mark, not a transaction snapshot across requests.
create or replace function public.admin_reporting_export_page_v1(p_start_date date,p_end_date date,p_clean boolean,p_after_id bigint,p_watermark bigint,p_limit integer)
returns jsonb language plpgsql stable security invoker set search_path=''
as $fn$
declare v_start date; v_watermark bigint; v_result jsonb;
begin
 if p_end_date is null or p_clean is null or p_end_date>(statement_timestamp() at time zone 'Africa/Nairobi')::date then
  raise exception 'Invalid reporting date or traffic mode' using errcode='22023';
 end if;
 v_start:=p_start_date;
 if v_start is null then
  select coalesce((min(created_at) at time zone 'Africa/Nairobi')::date,p_end_date) into v_start
  from public.analytics_events where created_at<((p_end_date+1)::timestamp at time zone 'Africa/Nairobi');
 end if;
 if v_start>p_end_date or p_end_date-v_start>365 then
  raise exception 'Select a reporting period of 366 days or fewer' using errcode='22023';
 end if;
 if p_after_id is null or p_after_id<0 or p_limit is null or p_limit not between 1 and 500
 or (p_watermark is null and p_after_id<>0) or (p_watermark is not null and p_watermark<p_after_id) then
  raise exception 'Invalid export cursor' using errcode='22023';
 end if;
 select coalesce(p_watermark,(select coalesce(max(id),0) from public.analytics_events)) into v_watermark;
 with candidates as materialized (
  select e.id,e.event_name,e.page_url,e.page_type,e.entity_slug,e.entity_type,e.context,e.session_id,e.referrer,e.created_at
  from public.analytics_events e where e.id>p_after_id and e.id<=v_watermark
   and e.created_at >= (v_start::timestamp at time zone 'Africa/Nairobi')
   and e.created_at < ((p_end_date+1)::timestamp at time zone 'Africa/Nairobi')
   and (not p_clean or not (coalesce(e.context->'analytics_is_internal'='true'::jsonb,false) or lower(case when jsonb_typeof(e.context->'analytics_traffic_type')='string' then btrim(e.context->'analytics_traffic_type' #>> '{}') else '' end)='internal' or exists(select 1 from unnest(array[case when jsonb_typeof(e.context->'analytics_hostname')='string' then btrim(e.context->'analytics_hostname' #>> '{}') else '' end,substring(btrim(e.page_url) from '(?i)^https?://(?:[^/?#]*@)?(\[[^]]+\]|[^:/?#]+)'),substring(btrim(case when jsonb_typeof(e.context->'raw_page_url')='string' then btrim(e.context->'raw_page_url' #>> '{}') else '' end) from '(?i)^https?://(?:[^/?#]*@)?(\[[^]]+\]|[^:/?#]+)'),substring(btrim(case when jsonb_typeof(e.context->'canonical_page_url')='string' then btrim(e.context->'canonical_page_url' #>> '{}') else '' end) from '(?i)^https?://(?:[^/?#]*@)?(\[[^]]+\]|[^:/?#]+)')]) h(host) where regexp_replace(regexp_replace(lower(btrim(h.host)), '^www\.', ''), '\.$', '') ~ '^(localhost|::1|\[::1\])$|\.local$|^127\.|^10\.|^192\.168\.|^172\.(1[6-9]|2[0-9]|3[01])\.')))
  order by e.id limit p_limit+1
 ), page as (select * from candidates order by id limit p_limit)
 select jsonb_build_object('rows',coalesce((select jsonb_agg(to_jsonb(p)||jsonb_build_object('id',p.id::text) order by id) from page p),'[]'::jsonb),
 'watermark',v_watermark::text,'nextAfterId',coalesce((select max(id) from page),p_after_id)::text,
 'startDate',v_start,'endDate',p_end_date,'hasMore',(select count(*)>p_limit from candidates))
 into v_result;
 return v_result;
end;
$fn$;
revoke all on function public.admin_reporting_export_page_v1(date,date,boolean,bigint,bigint,integer) from public,anon,authenticated,service_role;
grant execute on function public.admin_reporting_export_page_v1(date,date,boolean,bigint,bigint,integer) to service_role;
