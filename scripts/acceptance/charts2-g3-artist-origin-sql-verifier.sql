-- G3 Artist-origin custody: permanent read-only SQL contract verification.
-- May run only after clean 318-migration replay; no mutations or fixtures.
begin read only;
set local statement_timeout='30s';
do $g3_verify$ declare
 table_notes oid;table_reviews oid;
 sig_note text:='public.admin_mizizi_submit_chart_artist_origin_note_v1(uuid,uuid,integer,text,text,text,text,text,text,text,text,text,timestamptz,text)';
 sig_review text:='public.admin_mizizi_review_chart_artist_origin_v1(uuid,integer,text,integer,uuid[],text,text,text,text,text)';
 sig_read text:='public.admin_mizizi_read_chart_artist_origin_v1(uuid,integer)';
 sig text;role_name text;
begin
 table_notes:=to_regclass('mizizi_private.chart_artist_origin_notes_v1');
 table_reviews:=to_regclass('mizizi_private.chart_artist_origin_reviews_v1');
 if table_notes is null or table_reviews is null then
  raise exception 'WK_G3_ORIGIN_MISSING_PRIVATE_TABLES';end if;
 if not exists(select 1 from pg_class where oid=table_notes and relrowsecurity and relforcerowsecurity)
    or not exists(select 1 from pg_class where oid=table_reviews and relrowsecurity and relforcerowsecurity)
 then raise exception 'WK_G3_ORIGIN_RLS_FORCE_MISSING';end if;
 if to_regprocedure('mizizi_private.selected_g1_research_case_v2(uuid,uuid)') is null
    or not platform_private.registry_is_valid_iso2('US')
    or not platform_private.registry_is_valid_iso2('KE')
    or platform_private.registry_is_valid_iso2('ZZ')
    or platform_private.registry_is_valid_iso2('us')
 then raise exception 'WK_G3_ORIGIN_SELECTED_CASE_OR_ISO2_GUARD_MISSING';end if;
 if position('from mizizi_private.chart_artist_origin_notes_v1 origin_source' in
    lower(pg_get_functiondef(sig_review::regprocedure)))=0
 then raise exception 'WK_G3_ORIGIN_REVIEW_AMBIGUOUS_ALIAS_RECURRED';end if;
 raise notice 'WK_G3_ARTIST_ORIGIN_REVIEW_ALIAS_RESOLVED=PASS';
 foreach sig in array array[sig_note,sig_review,sig_read] loop
  if to_regprocedure(sig) is null then
   raise exception 'WK_G3_ORIGIN_RPC_MISSING: %',sig;end if;
  if not has_function_privilege('authenticated',sig,'EXECUTE') then
   raise exception 'WK_G3_ORIGIN_AUTHENTICATED_STEWARD_ROUTE_MISSING: %',sig;end if;
  foreach role_name in array array['anon','service_role','mizizi_executor'] loop
   if has_function_privilege(role_name,sig,'EXECUTE') then
    raise exception 'WK_G3_ORIGIN_UNAUTHORIZED_RPC_GRANT: % %',role_name,sig;end if;
  end loop;
 end loop;
 foreach role_name in array array['anon','authenticated','service_role','mizizi_executor'] loop
  if has_table_privilege(role_name,table_notes,'SELECT,INSERT,UPDATE,DELETE')
     or has_table_privilege(role_name,table_reviews,'SELECT,INSERT,UPDATE,DELETE') then
   raise exception 'WK_G3_ORIGIN_UNAUTHORIZED_TABLE_GRANT: %',role_name;end if;
 end loop;
 if not exists(select 1 from pg_attribute a
     join pg_class t on t.oid=a.attrelid join pg_namespace n on n.oid=t.relnamespace
     where n.nspname='public' and t.relname='wk_chart_entries_v2'
       and a.attname='canonical_track_id' and a.attnum>0 and not a.attisdropped and not a.attnotnull)
 then raise exception 'WK_G3_ORIGIN_CHART_ONLY_NULL_CANONICAL_CONTRACT_LOST';end if;
 if not exists(select 1 from pg_trigger where tgrelid=table_notes and tgname='g3_artist_origin_note_immutable_v1' and tgenabled='O')
    or not exists(select 1 from pg_trigger where tgrelid=table_reviews and tgname='g3_artist_origin_review_immutable_v1' and tgenabled='O')
 then raise exception 'WK_G3_ORIGIN_IMMUTABILITY_TRIGGER_MISSING';end if;
 if exists(select 1 from mizizi_private.chart_artist_origin_notes_v1)
    or exists(select 1 from mizizi_private.chart_artist_origin_reviews_v1)
 then raise exception 'WK_G3_ORIGIN_UNEXPECTED_SEED_OR_MUTATION';end if;
 if not exists(select 1 from pg_attribute where attrelid=table_notes and attname='author_job_id'
    and attnum>0 and not attisdropped)
    or to_regprocedure('public.mizizi_persist_chart_artist_origin_worker_note_v1(uuid,text,uuid,text,uuid,text,text,text,text,text,text)') is null
    or has_function_privilege('anon',
      'public.mizizi_persist_chart_artist_origin_worker_note_v1(uuid,text,uuid,text,uuid,text,text,text,text,text,text)','EXECUTE')
    or has_function_privilege('authenticated',
      'public.mizizi_persist_chart_artist_origin_worker_note_v1(uuid,text,uuid,text,uuid,text,text,text,text,text,text)','EXECUTE')
    or not has_function_privilege('service_role',
      'public.mizizi_persist_chart_artist_origin_worker_note_v1(uuid,text,uuid,text,uuid,text,text,text,text,text,text)','EXECUTE')
 then raise exception 'WK_G3_MIZIZI_WORKER_NOTE_CUSTODY_MISSING';end if;
 raise notice 'WK_G3_MIZIZI_RESEARCHER_TO_FOUNDER_REVIEW_SQL=PASS';
 raise notice 'WK_G3_CHART_ONLY_ARTIST_ORIGIN_SQL_CUSTODY=PASS';
end $g3_verify$;
rollback;
