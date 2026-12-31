-- Run only against disposable PostgreSQL after the repository migrations.
\set ON_ERROR_STOP on
do $test$
declare assessment text; admission text; attempt text; observation text; decision text; report text; completion text;
 job_reader text; discography_reader text;
begin
 if has_function_privilege('anon','mizizi_private.admit_recording_isrc_knowledge_v2(uuid,text,text)','execute')
  or has_function_privilege('authenticated','mizizi_private.admit_recording_isrc_knowledge_v2(uuid,text,text)','execute')
  or not has_function_privilege('mizizi_worker_a','mizizi_private.admit_recording_isrc_knowledge_v2(uuid,text,text)','execute')
  or not has_function_privilege('mizizi_worker_b','mizizi_private.admit_recording_isrc_knowledge_v2(uuid,text,text)','execute')
 then raise exception 'ISRC admission execution boundary drifted'; end if;
 if not has_function_privilege('service_role','public.mizizi_complete_recording_research_job_v1(uuid,text,jsonb)','execute')
  or has_function_privilege('anon','public.mizizi_complete_recording_research_job_v1(uuid,text,jsonb)','execute')
  or has_function_privilege('authenticated','public.mizizi_complete_recording_research_job_v1(uuid,text,jsonb)','execute')
  or has_function_privilege('mizizi_executor','public.mizizi_complete_recording_research_job_v1(uuid,text,jsonb)','execute')
  or not has_function_privilege('mizizi_worker_a','public.mizizi_complete_recording_research_job_v1(uuid,text,jsonb)','execute')
  or not has_function_privilege('mizizi_worker_b','public.mizizi_complete_recording_research_job_v1(uuid,text,jsonb)','execute')
 then raise exception 'Recording completion execution boundary drifted'; end if;
 select pg_get_functiondef('mizizi_private.recording_isrc_assessment_v2(uuid,text,text)'::regprocedure) into strict assessment;
 select pg_get_functiondef('mizizi_private.admit_recording_isrc_knowledge_v2(uuid,text,text)'::regprocedure) into strict admission;
 select pg_get_functiondef('mizizi_private.record_recording_research_source_attempt_v2(uuid,text,text,text[],text[],text,text,integer,integer)'::regprocedure) into strict attempt;
 select pg_get_functiondef('mizizi_private.record_recording_research_observation_v1(uuid,text,text,text,text,text,jsonb,text)'::regprocedure) into strict observation;
 select pg_get_functiondef('mizizi_private.record_recording_research_decision_v2(uuid,text,jsonb)'::regprocedure) into strict decision;
 select pg_get_functiondef('mizizi_private.read_recording_research_batch_results_v1(uuid[])'::regprocedure) into strict report;
 select pg_get_functiondef('public.mizizi_complete_recording_research_job_v1(uuid,text,jsonb)'::regprocedure) into strict completion;
 select pg_get_functiondef('mizizi_private.read_recording_research_job_v1(uuid,text)'::regprocedure) into strict job_reader;
 select pg_get_functiondef('mizizi_private.recording_research_discography_context_v2(uuid,text)'::regprocedure) into strict discography_reader;
 if position('primary_authority' in assessment)=0 or position('reviewed' in assessment)=0
  or position('corroborated' in assessment)=0 or position('count(*) from origins' in assessment)=0
  or position('disposition' in admission)=0 or position('evidenceIds' in admission)=0
  or position('expectedEvidence' in attempt)=0 or position('planFingerprint' in attempt)=0
  or position('p_provider=''youtube''' in attempt)=0
  or position('p_questions is distinct from array' in attempt)=0
  or position('p_expected_evidence is distinct from array' in attempt)=0
  or position('array[''isrc'']::text[]' in attempt)=0
  or position('youtube' in observation)>0
  or position('providerObjectId' in attempt)=0 or position('releaseUpc' in observation)=0
  or position('composer' in observation)=0 or position('artworkRef' in observation)=0
  or position('playback_state' in observation)=0
  or position('adaptiveDecisionHistory' in report)=0 or position('stopReason' in decision)=0
  or position('adaptiveDecision' in completion)=0 or position('adaptiveDecisionHistory' in completion)=0 or position('recording_isrc_decision_current_v1' in completion)=0
  or position('admissionDecisionId' in completion)=0
  or position('is_recording_worker_login_v1' in completion)=0
  or position('session_user' in completion)=0
  or position('missing_capability' in decision)=0 or position('subjectFingerprint' in decision)=0
  or position('recording_research_discography_context_v2(p_job,p_worker)' in job_reader)=0
  or position('read_recording_discography_cohort_v1' in job_reader)>0
  or position('assert_recording_research_executor_v1' in discography_reader)=0
  or position('recording_research_job_subject_v1(p_job,p_worker)' in discography_reader)=0
  or position('recording_research_receipts_v1(s)' in discography_reader)=0
  or position('jsonb_path_query_array(p.observation' in discography_reader)=0
  or position(' @> jsonb_build_array(album_id)' in discography_reader)=0
  or position('registry_discography_observation_fingerprint_v1(p.observation)' in discography_reader)=0
  or position('registry_discography_provider_snapshots' in discography_reader)=0
  or position('status' in discography_reader)=0
 then raise exception 'Adaptive Recording source, ISRC, or discography contract drifted'; end if;
 if to_regclass('platform_private.mizizi_recording_discography_album_ids_gin_v2_idx') is null
 then raise exception 'Job-scoped discography lookup lost the album-ID index'; end if;
 if has_function_privilege('anon','mizizi_private.recording_research_discography_context_v2(uuid,text)','execute')
  or has_function_privilege('authenticated','mizizi_private.recording_research_discography_context_v2(uuid,text)','execute')
  or has_function_privilege('service_role','mizizi_private.recording_research_discography_context_v2(uuid,text)','execute')
  or has_function_privilege('mizizi_executor','mizizi_private.recording_research_discography_context_v2(uuid,text)','execute')
  or has_function_privilege('mizizi_worker_a','mizizi_private.recording_research_discography_context_v2(uuid,text)','execute')
  or has_function_privilege('mizizi_worker_b','mizizi_private.recording_research_discography_context_v2(uuid,text)','execute')
 then raise exception 'Job-scoped discography helper must remain behind the bound reader'; end if;
 if not has_function_privilege('mizizi_worker_a','mizizi_private.read_recording_research_job_v1(uuid,text)','execute')
  or not has_function_privilege('mizizi_worker_b','mizizi_private.read_recording_research_job_v1(uuid,text)','execute')
  or has_function_privilege('anon','mizizi_private.read_recording_research_job_v1(uuid,text)','execute')
  or has_function_privilege('authenticated','mizizi_private.read_recording_research_job_v1(uuid,text)','execute')
  or has_function_privilege('service_role','mizizi_private.read_recording_research_job_v1(uuid,text)','execute')
 then raise exception 'Bound worker reader execution boundary drifted'; end if;
 if has_function_privilege('anon','mizizi_private.record_recording_research_source_attempt_v2(uuid,text,text,text[],text[],text,text,integer,integer)','execute')
  or has_function_privilege('authenticated','mizizi_private.record_recording_research_source_attempt_v2(uuid,text,text,text[],text[],text,text,integer,integer)','execute')
  or has_function_privilege('service_role','mizizi_private.record_recording_research_source_attempt_v2(uuid,text,text,text[],text[],text,text,integer,integer)','execute')
  or not has_function_privilege('mizizi_worker_a','mizizi_private.record_recording_research_source_attempt_v2(uuid,text,text,text[],text[],text,text,integer,integer)','execute')
  or not has_function_privilege('mizizi_worker_b','mizizi_private.record_recording_research_source_attempt_v2(uuid,text,text,text[],text[],text,text,integer,integer)','execute')
 then raise exception 'Adaptive attempt execution boundary drifted'; end if;
 if has_function_privilege('anon','mizizi_private.record_recording_research_decision_v2(uuid,text,jsonb)','execute')
  or has_function_privilege('authenticated','mizizi_private.record_recording_research_decision_v2(uuid,text,jsonb)','execute')
  or has_function_privilege('service_role','mizizi_private.record_recording_research_decision_v2(uuid,text,jsonb)','execute')
  or not has_function_privilege('mizizi_worker_a','mizizi_private.record_recording_research_decision_v2(uuid,text,jsonb)','execute')
  or not has_function_privilege('mizizi_worker_b','mizizi_private.record_recording_research_decision_v2(uuid,text,jsonb)','execute')
 then raise exception 'Adaptive decision journal execution boundary drifted'; end if;
end $test$;
\echo MIZIZI_RECORDING_ADAPTIVE_RESEARCH_CONTRACT=PASS
