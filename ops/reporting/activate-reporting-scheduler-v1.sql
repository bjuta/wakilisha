-- HOLD: explicit founder-approved post-deployment activation only.
-- Run as the owning database operator AFTER new Edge and migration acceptance.
-- No secrets are placed in this file, cron.command, or the execution receipt.
-- Vault wk_reporting_scheduler_token must match the Edge secret of that name
-- (Edge name REPORTING_SCHEDULER_TOKEN); gateway uses the existing ANON JWT.
begin;
do $preflight$
declare v_url text;
begin
 if current_user not in ('postgres','supabase_admin') then raise exception 'Owner required'; end if;
 if to_regprocedure('private.reporting_gsc_dispatch_due_v1(text)') is null
 or to_regprocedure('public.admin_signal_os_refresh_due_v1()') is null then
  raise exception 'Reporting migration missing';
 end if;
 if exists(select 1 from cron.job where jobname in ('wk_reporting_signal_hourly_v1','wk_reporting_gsc_daily_v1','wk_reporting_gsc_reconcile_v1','wk_reporting_gsc_failed_retention_v1')) then
  raise exception 'Existing reporting job requires reconciliation';
 end if;
 select decrypted_secret into v_url from vault.decrypted_secrets where name='wk_reporting_project_url';
 if v_url is distinct from 'https://pgzizndxdyhqmtyywjmt.supabase.co'
 or (select count(*) from vault.secrets where name in ('wk_reporting_gateway_anon_jwt','wk_reporting_scheduler_token'))<>2
 or coalesce((select length(decrypted_secret) from vault.decrypted_secrets where name='wk_reporting_scheduler_token'),0)<32
 or coalesce((select length(decrypted_secret) from vault.decrypted_secrets where name='wk_reporting_gateway_anon_jwt'),0)<20 then
  raise exception 'Reporting scheduler credentials or project pin unavailable';
 end if;
 if current_setting('cron.timezone',true) is distinct from 'GMT' and current_setting('cron.timezone',true) is distinct from 'UTC' then
  raise exception 'Review cron timezone before activation';
 end if;
end
$preflight$;
-- Hourly bounded backlog and late-arrival refresh; no current-day rebuild.
select cron.schedule('wk_reporting_signal_hourly_v1','17 * * * *',
  $job$select public.admin_signal_os_refresh_due_v1()$job$);
-- One completed Pacific window per day; second slot only if first failed.
select cron.schedule('wk_reporting_gsc_daily_v1','12 12,19 * * *',
  $job$select private.reporting_gsc_dispatch_due_v1('https://pgzizndxdyhqmtyywjmt.supabase.co')$job$);
select cron.schedule('wk_reporting_gsc_reconcile_v1','42 * * * *',
  $job$select private.reporting_gsc_reconcile_v1()$job$);
select cron.schedule('wk_reporting_gsc_failed_retention_v1','52 * * * *',
  $job$select public.admin_gsc_prune_failed_rows_v1()$job$);
commit;
-- Read back names/schedules only. No credential-bearing response or job text.
select jobname,schedule,active from cron.job
where jobname in ('wk_reporting_signal_hourly_v1','wk_reporting_gsc_daily_v1','wk_reporting_gsc_reconcile_v1','wk_reporting_gsc_failed_retention_v1')
order by jobname;
