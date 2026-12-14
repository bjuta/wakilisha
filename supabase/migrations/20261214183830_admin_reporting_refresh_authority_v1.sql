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
