\set ON_ERROR_STOP on
begin;
do $test$
begin
 if not exists(select 1 from platform_private.registry_operation_types where
  operation_key='registry.recording.enrichment.admit' and operation_version=1
  and capability_key='admit_recording_enrichment_knowledge' and enabled
  and requires_verifier and not requires_human_approval and requires_existing_target
  and max_targets=1 and max_rows_ceiling=1 and max_grant_ttl_seconds=300
  and allowed_subject_types=array['recording'])
 then raise exception 'Enrichment operation policy mismatch'; end if;
 if has_function_privilege('anon','mizizi_private.admit_recording_enrichment_job_v1(uuid,text)','execute')
  or has_function_privilege('authenticated','mizizi_private.admit_recording_enrichment_job_v1(uuid,text)','execute')
  or has_function_privilege('service_role','mizizi_private.admit_recording_enrichment_job_v1(uuid,text)','execute')
  or not has_function_privilege('mizizi_worker_a','mizizi_private.admit_recording_enrichment_job_v1(uuid,text)','execute')
  or not has_function_privilege('mizizi_worker_b','mizizi_private.admit_recording_enrichment_job_v1(uuid,text)','execute')
  or has_function_privilege('mizizi_worker_a','mizizi_private.execute_recording_enrichment_grant_v1(uuid,uuid,text)','execute')
 then raise exception 'Enrichment privileges mismatch'; end if;
end $test$;
set session authorization mizizi_worker_a;
do $test$
begin
 if mizizi_private.admit_recording_enrichment_job_v1('00000000-0000-0000-0000-000000000000','{}') is not null
 then raise exception 'Unbound job admitted'; end if;
end $test$;
reset session authorization;
rollback;
\echo MIZIZI_ENRICHMENT_BOUNDARIES=PASS
