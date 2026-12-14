-- Local disposable-only. Runner installs exact candidate migrations inside
-- the enclosing transaction, then invokes this proof. Never on a linked DB.
\set ON_ERROR_STOP on
\set timing on
do $acl$
declare f regprocedure; r text;
begin
 foreach f in array array[
 'public.admin_refresh_signal_os_rollups(date,date)'::regprocedure,
 'public.admin_signal_os_coverage_v1(date,date)'::regprocedure,
 'public.admin_signal_os_refresh_due_v1()'::regprocedure,
 'public.admin_gsc_claim_import_v1(text,date,date,uuid,boolean)'::regprocedure,
 'public.admin_gsc_complete_import_v1(uuid,integer)'::regprocedure,
 'public.admin_gsc_prune_failed_rows_v1()'::regprocedure,
 'private.reporting_gsc_reconcile_v1()'::regprocedure,
 'private.reporting_gsc_dispatch_due_v1(text)'::regprocedure
 ] loop
  foreach r in array array['anon','authenticated'] loop
   if has_function_privilege(r,f,'EXECUTE') then raise exception 'Browser can execute %: %',f,r; end if;
  end loop;
  if (select prosecdef from pg_proc where oid=f) then raise exception 'Unexpected definer: %',f; end if;
  if exists(select 1 from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    where p.oid=f and a.grantee=0 and a.privilege_type='EXECUTE') then raise exception 'PUBLIC execute %',f; end if;
 end loop;
 if has_function_privilege('service_role','private.reporting_gsc_dispatch_due_v1(text)','EXECUTE') then raise exception 'Dispatch credential boundary'; end if;
 if not has_function_privilege('service_role','public.admin_gsc_claim_import_v1(text,date,date,uuid,boolean)','EXECUTE')
 or not has_function_privilege('service_role','public.admin_refresh_signal_os_rollups(date,date)','EXECUTE') then raise exception 'Service RPC grant missing'; end if;
 if exists(select 1 from pg_class where oid in ('public.signal_os_refresh_runs_v1'::regclass,'private.reporting_gsc_dispatch_v1'::regclass) and not relrowsecurity)
 or has_table_privilege('authenticated','public.signal_os_refresh_runs_v1','SELECT') then raise exception 'Ledger ACL invalid'; end if;
 if exists(select 1 from cron.job where jobname like 'wk_reporting_%') then raise exception 'Scheduler unexpectedly activated'; end if;
 raise notice 'WK_1471_REFRESH_ACL_AND_HELD_SCHEDULE=PASS';
end $acl$;

set local role service_role;
-- Independent local backend holds both lock keys during this check.
do $concurrency$
declare d date:=(statement_timestamp() at time zone 'Africa/Nairobi')::date-1;
 p date:=(statement_timestamp() at time zone 'America/Los_Angeles')::date-4; a jsonb; b jsonb; i integer;
begin
 a:=public.admin_refresh_signal_os_rollups(d,d);
 b:=public.admin_gsc_claim_import_v1('https://wk1471-lock.invalid/',p,p,null,true);
 if a->>'code' is distinct from 'refresh_busy' or b->>'state' is distinct from 'busy' then raise exception 'Cross-backend lock failed: %, %',a,b; end if;
 raise notice 'WK_1471_REFRESH_CROSS_BACKEND_LOCK=PASS';
 for i in 1..400 loop
  if pg_try_advisory_xact_lock(hashtextextended('wk:signal-os:refresh-v1',0))
   and pg_try_advisory_xact_lock(hashtextextended('wk:gsc:import:https://wk1471-lock.invalid/',0)) then return; end if;
  perform pg_sleep(0.1);
 end loop;
 raise exception 'Independent lock holder did not release';
end $concurrency$;

do $gsc$
declare d date:=(statement_timestamp() at time zone 'America/Los_Angeles')::date-4;
 property text:='https://wk1471-fixture.invalid/'; stale_property text:='https://wk1471-stale.invalid/';
 a jsonb; b jsonb; id1 uuid; id2 uuid; stale_id uuid; duplicate_id uuid; pruned integer;
begin
 a:=public.admin_gsc_claim_import_v1(property,d,d,null,true);
 if a->>'state' is distinct from 'claimed' then raise exception 'Claim failed %',a; end if;
 id1:=(a->>'runId')::uuid;
 b:=public.admin_gsc_claim_import_v1(property,d,d,null,true);
 if b->>'state' is distinct from 'busy' then raise exception 'Overlapping claim admitted %',b; end if;
 begin
  insert into public.seo_search_console_sync_runs(status,site_url,start_date,end_date) values('running',property,d,d);
  raise exception 'Direct overlapping insert admitted';
 exception when unique_violation then null;
 end;
 insert into public.seo_search_console_rows(run_id,site_url,start_date,end_date,query,page_url,clicks,impressions,ctr,position)
 values(id1,property,d,d,'fixture a','https://wk1471-fixture.invalid/a',2,10,.2,3),
       (id1,property,d,d,'fixture b','https://wk1471-fixture.invalid/b',3,20,.15,6);
 begin
  perform public.admin_gsc_complete_import_v1(id1,1);
  raise exception 'Partial completion admitted';
 exception when invalid_parameter_value then null;
 end;
 insert into public.seo_search_console_rows(run_id,site_url,start_date,end_date,query,page_url,clicks,impressions,ctr,position)
 values(id1,property,d,d,'fixture a','https://wk1471-fixture.invalid/a',2,10,.2,3) returning id into duplicate_id;
 begin
  perform public.admin_gsc_complete_import_v1(id1,3);
  raise exception 'Duplicate provider row admitted';
 exception when invalid_parameter_value then null;
 end;
 delete from public.seo_search_console_rows where id=duplicate_id;
 a:=public.admin_gsc_complete_import_v1(id1,2);
 if a->>'status' is distinct from 'succeeded' or (a->>'row_count')::int<>2
  or (a->>'total_clicks')::numeric<>5 or (a->>'total_impressions')::numeric<>30
  or abs((a->>'average_position')::numeric-5)>0.00001
  or abs((a->>'average_ctr')::numeric-5.0/30)>0.00001 then raise exception 'Persisted totals incorrect %',a; end if;
 b:=public.admin_gsc_claim_import_v1(property,d,d,null,true);
 if b->>'state' is distinct from 'already_complete' or (b->>'runId')::uuid<>id1 then raise exception 'Scheduled replay not idempotent %',b; end if;
 insert into public.seo_search_console_sync_runs(status,site_url,start_date,end_date,started_at)
 values('running',stale_property,d,d,clock_timestamp()-interval '20 minutes') returning id into stale_id;
 a:=public.admin_gsc_claim_import_v1(stale_property,d,d,null,true);
 if a->>'state' is distinct from 'claimed' or not exists(select 1 from public.seo_search_console_sync_runs where id=stale_id and status='failed') then raise exception 'Stale lease not recovered %',a; end if;
 id2:=(a->>'runId')::uuid;
 begin
  perform public.admin_gsc_complete_import_v1(stale_id,0);
  raise exception 'Stale lease completed';
 exception when invalid_parameter_value then null;
 end;
 a:=public.admin_gsc_complete_import_v1(id2,0);
 if a->>'status' is distinct from 'succeeded' or (a->>'row_count')::int<>0 then raise exception 'Valid empty import not accepted'; end if;
 update public.seo_search_console_sync_runs set completed_at=clock_timestamp()-interval '8 days' where id=stale_id;
 insert into public.seo_search_console_rows(run_id,site_url,start_date,end_date,query,page_url)
 values(stale_id,stale_property,d,d,'failed fixture','https://wk1471-stale.invalid/');
 pruned:=public.admin_gsc_prune_failed_rows_v1();
 if pruned<1 or pruned>1000 or exists(select 1 from public.seo_search_console_rows where run_id=stale_id)
  or (select count(*) from public.seo_search_console_rows where run_id=id1)<>2
  or not exists(select 1 from public.seo_search_console_sync_runs where id=stale_id and status='failed') then raise exception 'Failed retention invalid'; end if;
 begin
  perform public.admin_gsc_claim_import_v1(property,d,d,null,false);
  raise exception 'Manual import without actor admitted';
 exception when invalid_parameter_value then null;
 end;
 raise notice 'WK_1471_GSC_CLAIM_COMPLETION_RETENTION=PASS';
end $gsc$;
reset role;

-- Exact Nairobi midnight bounds, three independent clean source scans,
-- session journey, malformed search context, and retained editorial decision.
with d as (select (statement_timestamp() at time zone 'Africa/Nairobi')::date-1 as day)
insert into public.analytics_events(event_name,page_url,page_type,entity_slug,entity_type,context,session_id,referrer,created_at)
select v.event_name,'https://wakilisha.africa/artists/'||v.slug,'artist_detail',v.slug,'artist',
 v.context,v.session_id,'https://www.google.com/',
 (d.day::timestamp + v.offset_time) at time zone 'Africa/Nairobi'
from d cross join (values
 ('page_view','wk1471-a','{}'::jsonb,'wk1471-session',interval '0 second'),
 ('page_view','wk1471-b','{}','wk1471-session',interval '1 minute'),
 ('page_view','wk1471-a','{}','wk1471-session-2',interval '2 minutes'),
 ('share_click','wk1471-a','{}','wk1471-session-2',interval '3 minutes'),
 ('share_copy','wk1471-a','{}','wk1471-session-2',interval '4 minutes'),
 ('page_view','wk1471-a','{"analytics_is_internal":true}','wk1471-internal',interval '5 minutes'),
 ('page_view','wk1471-a','{"raw_page_url":"http://127.0.0.1/"}','wk1471-internal2',interval '6 minutes'),
 ('search_query','wk1471-a','{"search_query":" WK1471 Demand ","results_count":0}','wk1471-session-2',interval '7 minutes'),
 ('search_query','wk1471-a','{"search_query":"WK1471 Demand","results_count":"not-a-number"}','wk1471-session-2',interval '8 minutes'),
 ('search_query','wk1471-a','{"search_query":"WK1471 Demand","results_count":0,"analytics_hostname":"localhost"}','wk1471-internal',interval '9 minutes'),
 ('page_view','wk1471-a','{}','wk1471-outside',interval '-1 microsecond'),
 ('page_view','wk1471-a','{}','wk1471-outside',interval '1 day')
) v(event_name,slug,context,session_id,offset_time);
insert into public.signal_os_content_opportunities(opportunity_date,opportunity_type,entity_type,entity_slug,title,status)
 values((statement_timestamp() at time zone 'Africa/Nairobi')::date-1,'rising_entity','artist','wk1471-a','Retained decision','dismissed');
set local role service_role;
do $signal$
declare d date:=(statement_timestamp() at time zone 'Africa/Nairobi')::date-1; a jsonb; b jsonb; decision_id uuid;
begin
 begin
  perform public.admin_refresh_signal_os_rollups(d-1,d);
  raise exception 'Multiday refresh admitted';
 exception when invalid_parameter_value then null;
 end;
 a:=public.admin_signal_os_coverage_v1(d,d);
 if a->'days' is distinct from '[]'::jsonb then raise exception 'Unrefreshed coverage admitted'; end if;
 select id into decision_id from public.signal_os_content_opportunities where opportunity_date=d and entity_slug='wk1471-a' and status='dismissed';
 a:=public.admin_refresh_signal_os_rollups(d,d);
 if a->>'ok' is distinct from 'true' then raise exception 'Daily refresh failed %',a; end if;
 if not exists(select 1 from public.signal_os_entity_daily_metrics where metric_date=d and entity_type='artist' and entity_slug='wk1471-a' and page_views=2 and unique_sessions=2 and share_events=2)
 or not exists(select 1 from public.signal_os_entity_daily_metrics where metric_date=d and entity_type='artist' and entity_slug='wk1471-b' and page_views=1)
 or not exists(select 1 from public.signal_os_search_demand_gaps where metric_date=d and query='wk1471 demand' and searches=2 and zero_result_events=1)
 or not exists(select 1 from public.signal_os_journey_edges_daily where metric_date=d and from_slug='wk1471-a' and to_slug='wk1471-b' and sessions=1 and transitions=1) then raise exception 'Daily clean measurement mismatch'; end if;
 if not exists(select 1 from public.signal_os_content_opportunities where id=decision_id and status='dismissed')
 or exists(select 1 from public.signal_os_content_opportunities where opportunity_date=d and opportunity_type='rising_entity' and entity_slug='wk1471-a' and status='open') then raise exception 'Decision overwritten or reopened'; end if;
 a:=public.admin_signal_os_coverage_v1(d-1,d);
 if a->'days' is distinct from jsonb_build_array(d) or a->>'lastSuccessAt' is null then raise exception 'Coverage mismatch %',a; end if;
 b:=public.admin_refresh_signal_os_rollups(d,d);
 if b->>'ok' is distinct from 'true' or (select count(*) from public.signal_os_entity_daily_metrics where metric_date=d and entity_slug='wk1471-a')<>1
 or (select count(*) from public.signal_os_content_opportunities where opportunity_date=d and opportunity_type='search_gap' and query='wk1471 demand' and status='open')<>1 then raise exception 'Refresh not idempotent'; end if;
 raise notice 'WK_1471_SIGNAL_NAIROBI_CLEAN_DECISIONS=PASS';
end $signal$;
reset role;

create function public.wk1471_fixture_reject_rollup() returns trigger language plpgsql as $trigger$
begin raise exception 'Synthetic fixture failure'; end
$trigger$;
create trigger wk1471_fixture_reject_rollup before insert on public.signal_os_entity_daily_metrics
 for each row when (new.entity_slug='wk1471-a') execute function public.wk1471_fixture_reject_rollup();
set local role service_role;
do $rollback$
declare d date:=(statement_timestamp() at time zone 'Africa/Nairobi')::date-1; a jsonb; b jsonb;
begin
 a:=public.admin_refresh_signal_os_rollups(d,d);
 if a->>'code' is distinct from 'refresh_failed' then raise exception 'Failure not surfaced %',a; end if;
 b:=public.admin_signal_os_coverage_v1(d,d);
 if b->'days' is distinct from jsonb_build_array(d) or b#>>'{latestAttempt,status}' is distinct from 'failed'
 or not exists(select 1 from public.signal_os_entity_daily_metrics where metric_date=d and entity_slug='wk1471-a' and page_views=2)
 or not exists(select 1 from public.signal_os_refresh_runs_v1 where id=(a->>'runId')::uuid and status='failed' and error_code='P0001') then raise exception 'Failed rebuild did not preserve data or ledger'; end if;
 raise notice 'WK_1471_SIGNAL_FAILURE_PRESERVES_DAY=PASS';
end $rollback$;
reset role;
drop trigger wk1471_fixture_reject_rollup on public.signal_os_entity_daily_metrics;
drop function public.wk1471_fixture_reject_rollup();
set local role service_role;
do $due$
declare d date:=(statement_timestamp() at time zone 'Africa/Nairobi')::date; a jsonb; b jsonb;
begin
 a:=public.admin_signal_os_refresh_due_v1();
 if a->>'ok' is distinct from 'true' or a->>'startDate' is distinct from (d-2)::text then raise exception 'Due work not bounded to next completed day %',a; end if;
 b:=public.admin_signal_os_refresh_due_v1();
 if b->>'ok' is distinct from 'true' or b->>'startDate' is distinct from (d-3)::text then raise exception 'Backlog progression invalid %',b; end if;
 if exists(select 1 from public.signal_os_refresh_runs_v1 where metric_date>=d) then raise exception 'Scheduler admitted current/future day'; end if;
 raise notice 'WK_1471_SIGNAL_DUE_BACKLOG=PASS';
end $due$;
reset role;

-- No HTTP call: exercise only synthetic response metadata and an invalid
-- project pin. pg_net must be available on the disposable image.
create extension if not exists pg_net;
do $dispatch$
declare d date:=(statement_timestamp() at time zone 'America/Los_Angeles')::date-2; a integer; b jsonb;
begin
 insert into private.reporting_gsc_dispatch_v1(attempt_day,request_id,status,requested_at)
 values(d,-147101,'queued',clock_timestamp()-interval '2 minutes'),
       (d,-147102,'queued',clock_timestamp()-interval '2 minutes'),
       (d,-147103,'queued',clock_timestamp()-interval '16 minutes');
 insert into net._http_response(id,status_code,timed_out,error_msg,created)
 values(-147101,200,false,null,clock_timestamp()),(-147102,504,true,'synthetic timeout',clock_timestamp());
 a:=private.reporting_gsc_reconcile_v1();
 if a<>3 or (select status from private.reporting_gsc_dispatch_v1 where request_id=-147101) is distinct from 'accepted'
 or (select failure_code from private.reporting_gsc_dispatch_v1 where request_id=-147102) is distinct from 'transport_timeout'
 or (select status from private.reporting_gsc_dispatch_v1 where request_id=-147103) is distinct from 'unconfirmed' then raise exception 'Dispatch reconciliation mismatch'; end if;
 b:=private.reporting_gsc_dispatch_due_v1(null);
 if b->>'state' is distinct from 'configuration_missing' then raise exception 'Unpinned dispatch not refused %',b; end if;
 raise notice 'WK_1471_GSC_DISPATCH_NO_NETWORK=PASS';
end $dispatch$;
\echo WK_1471_REFRESH_AUTHORITY_SQL=PASS
