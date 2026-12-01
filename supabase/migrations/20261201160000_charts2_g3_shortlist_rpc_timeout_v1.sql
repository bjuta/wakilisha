-- Charts 2.0 G3: bounded, function-scoped timeout for canonical shortlist confirmation.
-- A confirmed 125-slot private shortlist with 497 admitted cases exceeded
-- Supabase/PostgREST's default 8s authenticated timeout in isolated Preview.
-- This migration changes no user, grant, data, worker lease, budget or publication.
-- The function retains its original SECURITY DEFINER, search_path, and SQL body.
--
-- IMPORTANT: Keep this forward migration with G3. A Preview-only configuration
-- change must not be used as Production migration or release authority.

begin;
set local lock_timeout = '5s';

do $guard$
begin
  if to_regprocedure('public.admin_charts2_record_research_shortlist_v1(text,text)') is null then
    raise exception 'G3_SHORTLIST_CONFIRMATION_RPC_MISSING';
  end if;

  if not exists (
    select 1 from pg_proc p
    where p.oid = 'public.admin_charts2_record_research_shortlist_v1(text,text)'::regprocedure
      and p.prosecdef
      and 'search_path=pg_catalog' = any (p.proconfig)
  ) then
    raise exception 'G3_SHORTLIST_CONFIRMATION_SECURITY_BASELINE_CHANGED';
  end if;
end
$guard$;

-- PostgREST hoists function settings for this RPC transaction only. The generic
-- authenticated/anon/authenticator statement timeouts remain unchanged.
alter function public.admin_charts2_record_research_shortlist_v1(text,text)
  set statement_timeout to '45s';

-- Refresh the function configuration known to PostgREST.
notify pgrst, 'reload schema';

commit;
