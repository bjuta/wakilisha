-- Restricted Recording worker logins. Passwords are provisioned separately.
begin;
set local lock_timeout='5s';
set local statement_timeout='120s';

do $roles$
declare n text;
begin
  foreach n in array array['mizizi_worker_a','mizizi_worker_b'] loop
    if exists(select 1 from pg_roles where rolname=n) then
      raise exception 'Worker role already exists: %',n;
    end if;
    execute format('create role %I login noinherit nocreatedb nocreaterole nosuperuser nobypassrls',n);
  end loop;
end $roles$;

insert into platform_private.system_actor_executor_bindings(actor_key,executor_kind,executor_key,status)
values ('mizizi','database_role','mizizi_worker_a','active'),
       ('mizizi','database_role','mizizi_worker_b','active');

create function mizizi_private.is_recording_worker_login_v1()
returns boolean language sql stable security definer set search_path=pg_catalog as $fn$
  select session_user in ('mizizi_worker_a','mizizi_worker_b') and exists (
    select 1 from platform_private.system_actor_executor_bindings b
    join platform_private.system_actors a on a.actor_key=b.actor_key
    where b.actor_key='mizizi' and b.executor_kind='database_role'
      and b.executor_key=session_user and b.status='active' and a.status='active'
  )
$fn$;
revoke all on function mizizi_private.is_recording_worker_login_v1() from public,anon,authenticated,service_role;
grant usage on schema mizizi_private to mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.is_recording_worker_login_v1() to mizizi_worker_a,mizizi_worker_b;

-- Preserve the original functions and their checks. Fail closed if any body
-- differs from the reviewed baseline; replace only the executor/auth guard.
do $patch$
declare r record; f regprocedure; d text; original text; actual text; old text; replacement text;
begin
  for r in select * from (values
    ('public.admin_mizizi_recording_dispatch_v1(uuid,uuid,text,text,text,text,text)','1d6974391dda8dae460d5b33071e9f38'),
    ('public.mizizi_claim_recording_research_jobs_v1(uuid[],text,integer,integer)','153dfec449a5db52af97ec5f1c7d1eb4'),
    ('public.mizizi_complete_recording_research_job_v1(uuid,text,jsonb)','04919ab8019c0203efceaae6ffc8f2e2'),
    ('public.mizizi_fail_case_research_job_v1(uuid,text,text,boolean,integer)','3250aae61058464518b1976a901d4fe5'),
    ('mizizi_private.admit_case_research_job_v1(uuid,uuid,integer,text,text,text,text)','bac6a814e8052572a68a89ae76d3ca1a'),
    ('mizizi_private.assert_executor_v1()','8c6796831ca2908ea5018270b9e5cc39'),
    ('mizizi_private.assert_recording_research_executor_v1()','9d8c6651f5461b1e1b856f975841ce82'),
    ('mizizi_private.guard_case_resource_identity_v1()','e06bd3871aede5d1b9fa8639860cd7ca'),
    ('mizizi_private.open_recording_research_case_v1(uuid,uuid,uuid,integer,text)','d77d211fa91ca692e0407b75277578d4'),
    ('mizizi_private.read_recording_research_case_revision_v1(uuid,uuid,uuid)','2bc195d6706f5ed60d6fd4ed18b20d96'),
    ('mizizi_private.read_recording_research_lead_v1(uuid,uuid,uuid,integer)','fcf5f7506a47cfe5a1303b13712f3b69'),
    ('mizizi_private.record_recording_research_evidence_v1(uuid,uuid,integer,uuid,uuid,integer,text,jsonb,text,text,text,text,text,timestamp with time zone,text,text,text,text)','888a608d13b05445a510bf25af067a0e'),
    ('public.mizizi_recover_recording_research_jobs_v1(uuid[],integer,integer)','93c317aaf6452cd5ab01b61055b176da')
  ) as v(signature,expected_md5) loop
    f:=to_regprocedure(r.signature);
    if f is null then raise exception 'Missing reviewed function %',r.signature; end if;
    select pg_get_functiondef(oid),md5(prosrc) into d,actual from pg_proc where oid=f;
    if actual is distinct from r.expected_md5 then
      raise exception 'Reviewed function changed: %',r.signature;
    end if;
    original:=d;
    if r.signature='mizizi_private.assert_executor_v1()' then
      old:=$old$if session_user not in ('postgres','mizizi_executor') then$old$;
      replacement:=$new$if session_user not in ('postgres','mizizi_executor') and not mizizi_private.is_recording_worker_login_v1() then$new$;
    elsif r.signature like 'mizizi_private.%' then
      old:=$old$if session_user <> 'mizizi_executor' then$old$;
      replacement:=$new$if session_user <> 'mizizi_executor' and not mizizi_private.is_recording_worker_login_v1() then$new$;
    elsif r.signature like 'public.admin_mizizi_recording_dispatch_v1(%' then
      old:=$old$coalesce(auth.role(),'')<>'service_role'$old$;
      replacement:=$new$(case when session_user in ('mizizi_worker_a','mizizi_worker_b')
        then (not mizizi_private.is_recording_worker_login_v1() or p_action is distinct from 'server_list')
        else coalesce(auth.role(),'')<>'service_role' end)$new$;
    else
      old:=$old$coalesce(auth.role(),'') <> 'service_role'$old$;
      replacement:=$new$(case when session_user in ('mizizi_worker_a','mizizi_worker_b')
        then not mizizi_private.is_recording_worker_login_v1()
        else coalesce(auth.role(),'') <> 'service_role' end)$new$;
      if strpos(d,old)=0 then
        old:=$old$coalesce(auth.role(),'')<>'service_role'$old$;
        replacement:=$new$(case when session_user in ('mizizi_worker_a','mizizi_worker_b')
          then not mizizi_private.is_recording_worker_login_v1()
          else coalesce(auth.role(),'')<>'service_role' end)$new$;
      end if;
    end if;
    d:=replace(d,old,replacement);
    if d=original then raise exception 'Reviewed guard missing: %',r.signature; end if;
    execute d;
  end loop;
end $patch$;

-- Only the entry points used by the Recording worker are granted. No table
-- grants and no membership in service_role or mizizi_executor are added.
grant execute on function mizizi_private.admit_recording_admin_dispatch_v1(uuid,text) to mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.admit_chart_recording_research_batch_v1(integer,text) to mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.admit_recording_isrc_knowledge_v1(uuid,text) to mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.read_recording_research_batch_results_v1(uuid[]) to mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.read_recording_research_job_v1(uuid,text) to mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.record_recording_research_observation_v1(uuid,text,text,text,text,text,jsonb,text,text,timestamptz) to mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.record_recording_research_source_attempt_v1(uuid,text,text,text,integer,integer) to mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.reserve_recording_research_requests_v1(uuid,text,integer) to mizizi_worker_a,mizizi_worker_b;
grant execute on function mizizi_private.verify_recording_research_sources_v1(uuid,text,uuid[]) to mizizi_worker_a,mizizi_worker_b;
grant execute on function public.admin_mizizi_recording_dispatch_v1(uuid,uuid,text,text,text,text,text) to mizizi_worker_a,mizizi_worker_b;
grant execute on function public.mizizi_claim_recording_research_jobs_v1(uuid[],text,integer,integer) to mizizi_worker_a,mizizi_worker_b;
grant execute on function public.mizizi_recover_recording_research_jobs_v1(uuid[],integer,integer) to mizizi_worker_a,mizizi_worker_b;
grant execute on function public.mizizi_complete_recording_research_job_v1(uuid,text,jsonb) to mizizi_worker_a,mizizi_worker_b;
grant execute on function public.mizizi_fail_case_research_job_v1(uuid,text,text,boolean,integer) to mizizi_worker_a,mizizi_worker_b;

-- The worker needs these provider values, never general Vault/table access.
create function mizizi_private.read_recording_worker_credentials_v1()
returns jsonb language plpgsql security definer set search_path=pg_catalog as $fn$
declare result jsonb;
begin
  if not mizizi_private.is_recording_worker_login_v1() then
    raise exception 'Recording worker login required' using errcode='42501';
  end if;
  select coalesce(jsonb_object_agg(k,v) filter (where v is not null and v<>''),'{}'::jsonb)
    into result from (
      select 'MIZIZI_BRAVE_SEARCH_API_KEY'::text k, decrypted_secret::text v
        from vault.decrypted_secrets where name='mizizi_brave_search_api_key'
      union all
      select m.k,s.setting_value::text from (values
        ('APPLE_MUSIC_TEAM_ID','apple_music_team_id'),
        ('APPLE_MUSIC_KEY_ID','apple_music_key_id'),
        ('APPLE_MUSIC_PRIVATE_KEY','apple_music_private_key'),
        ('SPOTIFY_CLIENT_ID','spotify_client_id'),
        ('SPOTIFY_CLIENT_SECRET','spotify_client_secret')
      ) m(k,n) join public.admin_settings_secrets s on s.setting_key=m.n
    ) permitted;
  return result;
end $fn$;
revoke all on function mizizi_private.read_recording_worker_credentials_v1() from public,anon,authenticated,service_role;
grant execute on function mizizi_private.read_recording_worker_credentials_v1() to mizizi_worker_a,mizizi_worker_b;
commit;
