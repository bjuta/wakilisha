-- Catalog and permission checks. Run only against the disposable replay.
do $$
declare f regprocedure := 'mizizi_private.read_recording_discography_cohort_v1()'::regprocedure;
begin
 if not has_function_privilege('mizizi_worker_a',f,'execute')
    or not has_function_privilege('mizizi_worker_b',f,'execute')
    or has_function_privilege('anon',f,'execute')
    or has_function_privilege('authenticated',f,'execute')
    or has_function_privilege('service_role',f,'execute')
    or has_function_privilege('mizizi_executor',f,'execute') then
  raise exception 'Unexpected discography read privileges'; end if;
 begin
  perform mizizi_private.read_recording_discography_cohort_v1();
  raise exception 'Non-worker session unexpectedly accepted';
 exception when insufficient_privilege then null;
 end;
end $$;
select 'RECORDING_DISCOGRAPHY_READ_ACL=PASS';
