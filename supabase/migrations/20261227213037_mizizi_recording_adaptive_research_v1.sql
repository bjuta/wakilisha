-- Expose the already verified SQL disposition to the worker so its admission
-- contract matches the versioned assessment rather than re-guessing by count.
create or replace function mizizi_private.admit_recording_isrc_knowledge_v2(
 p_job uuid,p_worker text,p_policy text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare gid uuid; eid uuid; disposition text; evidence_ids jsonb;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 gid:=mizizi_private.issue_recording_isrc_grant_v2(p_job,p_worker,p_policy);
 if gid is null then return jsonb_build_object('status','deferred','reason','assessment_not_admissible'); end if;
 eid:=mizizi_private.execute_recording_isrc_grant_v2(p_job,p_worker,gid,p_policy);
 select claim_payload#>>'{assessment,disposition}',claim_payload#>'{assessment,evidence}'
 into strict disposition,evidence_ids
 from platform_private.registry_evidence_assertions where id=eid;
 if disposition not in ('direct','reviewed','corroborated') or jsonb_typeof(evidence_ids) is distinct from 'array'
 then raise exception 'ISRC decision assessment is incomplete'; end if;
 return jsonb_build_object('status','admitted','decisionId',eid,'grantId',gid,'disposition',disposition,
  'evidenceIds',(select jsonb_agg(x->>'id' order by x->>'id') from jsonb_array_elements(evidence_ids) x));
end $$;
revoke all on function mizizi_private.admit_recording_isrc_knowledge_v2(uuid,text,text)
 from public,anon,authenticated,service_role;
do $grant_admit_recording_isrc_knowledge_v2$
declare grantee text;
begin
 for grantee in
  select rolname from pg_roles
  where rolname in ('mizizi_executor','mizizi_worker_a','mizizi_worker_b')
  order by rolname
 loop
  execute format('grant execute on function %s to %I','mizizi_private.admit_recording_isrc_knowledge_v2(uuid,text,text)',grantee);
 end loop;
end
$grant_admit_recording_isrc_knowledge_v2$;

-- The request journal records why a source call was selected and the precise
-- factual fields it could add. A completed attempt is reusable only for this
-- exact bound subject, scope, policy and known-facts fingerprint.
create or replace function mizizi_private.record_recording_research_source_attempt_v2(
 p_job uuid,p_worker text,p_provider text,p_questions text[],p_expected_evidence text[],p_plan_fingerprint text,
 p_status text,p_actual integer,p_candidates integer)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb; payload jsonb; attempts jsonb; old jsonb; next_attempt jsonb; allowed_questions text[]:=array[
 'identity','isrc','registry','release','duration','artwork','credits','preview','destination'];
 allowed_fields text[]:=array['providerObjectId','title','artist','isrc','releaseTitle','releaseDate','releaseType',
 'releaseUpc','trackNumber','discNumber','label','distributor','durationMs','artworkAvailable','artworkRef',
 'composer','lyricist','producer','performer','previewAvailable','previewRef','destinationAvailable'];
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 s:=mizizi_private.recording_research_job_subject_v1(p_job,p_worker);
 if p_provider is null or p_provider not in ('apple_music','spotify','musicbrainz','web')
  or p_questions is null or cardinality(p_questions) not between 1 and 9
  or p_expected_evidence is null or cardinality(p_expected_evidence) not between 1 and 32
  or cardinality(p_questions)<>(select count(distinct x) from unnest(p_questions) x)
  or cardinality(p_expected_evidence)<>(select count(distinct x) from unnest(p_expected_evidence) x)
  or exists(select 1 from unnest(p_questions) q where q is null or q<>all(allowed_questions)
    or (jsonb_typeof(s->'grantDimensions')='array' and not (s->'grantDimensions' ? q)))
  or exists(select 1 from unnest(p_expected_evidence) f where f is null or f<>all(allowed_fields))
  or p_plan_fingerprint is null or p_plan_fingerprint !~ '^[a-f0-9]{64}$'
  or p_status is null or p_status not in ('planned','observed','no_evidence','unavailable','failed')
  or p_actual is null or p_actual not between 0 and 20 or p_candidates is null or p_candidates not between 0 and 20
  or (p_status='planned' and (p_actual<>0 or p_candidates<>0))
 then raise exception 'Invalid adaptive Recording research attempt' using errcode='22023'; end if;

 select coalesce(result_payload,'{}'::jsonb) into strict payload from platform_private.jobs where id=p_job for update;
 attempts:=coalesce(payload->'sourceAttempts','{}'::jsonb);
 old:=attempts->p_provider;
 if old ? 'planFingerprint' and old->>'planFingerprint'<>p_plan_fingerprint
    and old->>'status'='planned' then
   raise exception 'Adaptive research attempt context changed before completion' using errcode='55000';
 end if;
 next_attempt:=jsonb_build_object(
  'status',p_status,
  'actualRequests',coalesce((old->>'actualRequests')::integer,0)+p_actual,
  'candidates',p_candidates,
  'questions',to_jsonb(p_questions),
  'expectedEvidence',to_jsonb(p_expected_evidence),
  'planFingerprint',p_plan_fingerprint);
 update platform_private.jobs set result_payload=payload||jsonb_build_object('sourceAttempts',attempts||jsonb_build_object(p_provider,next_attempt))
  where id=p_job;
end $$;
revoke all on function mizizi_private.record_recording_research_source_attempt_v2(uuid,text,text,text[],text[],text,text,integer,integer)
 from public,anon,authenticated,service_role;
do $grant_record_recording_research_source_attempt_v2$
declare grantee text;
begin
 for grantee in
  select rolname from pg_roles
  where rolname in ('mizizi_executor','mizizi_worker_a','mizizi_worker_b')
  order by rolname
 loop
  execute format('grant execute on function %s to %I','mizizi_private.record_recording_research_source_attempt_v2(uuid,text,text,text[],text[],text,text,integer,integer)',grantee);
 end loop;
end
$grant_record_recording_research_source_attempt_v2$;

-- Version the retained observation envelope before accepting the extra fields
-- already parsed by source adapters. Media references remain private evidence.
create or replace function mizizi_private.record_recording_research_observation_v1(
 p_job uuid,p_worker text,p_provider text,p_object_id text,p_source_ref text,p_payload_sha text,
 p_fields jsonb,p_standing text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb; claim jsonb; fp text; eid uuid; kv record; v_case uuid; w uuid; media_host text;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 s:=mizizi_private.recording_research_job_subject_v1(p_job,p_worker);
 if (s->>'requestsReserved')::int<1 or p_provider is null or p_provider not in ('apple_music','spotify','musicbrainz','web')
  or p_object_id is null or p_object_id !~ '^[A-Za-z0-9:_-]{4,128}$'
  or p_source_ref is null or octet_length(p_source_ref)>500 or p_source_ref !~ '^https://[A-Za-z0-9][A-Za-z0-9.-]+(/|$)'
  or (p_provider='apple_music' and p_source_ref !~ '^https://music[.]apple[.]com/')
  or (p_provider='spotify' and p_source_ref !~ '^https://open[.]spotify[.]com/')
  or (p_provider='musicbrainz' and p_source_ref !~ '^https://musicbrainz[.]org/')
  or p_source_ref ~* '[.](mp3|m4a|mp4|wav|flac|jpg|jpeg|png|webp|gif)([?]|$)'
  or p_source_ref ~ '[[:space:]@#]' or p_source_ref ~* '[?&](token|secret|password|auth|signature|api.?key)='
  or p_payload_sha is null or p_payload_sha !~ '^[a-f0-9]{64}$'
  or p_standing is null or p_standing not in ('candidate','conflict')
  or jsonb_typeof(p_fields) is distinct from 'object' or p_fields='{}'::jsonb or octet_length(p_fields::text)>4096
 then raise exception 'Invalid factual research observation' using errcode='22023'; end if;
 for kv in select * from jsonb_each(p_fields) loop
   if kv.key not in ('title','artist','isrc','releaseTitle','releaseDate','releaseType','releaseUpc','trackNumber','discNumber',
       'durationMs','label','credit','composer','lyricist','producer','performer','distributor','context',
       'releaseDetailsChecked','creditsChecked','artworkAvailable','artworkRef','previewAvailable','previewRef','destinationAvailable')
    or (kv.key in ('artworkAvailable','previewAvailable','destinationAvailable','releaseDetailsChecked','creditsChecked') and jsonb_typeof(kv.value)<>'boolean')
    or (kv.key in ('durationMs','trackNumber','discNumber') and (jsonb_typeof(kv.value)<>'number' or kv.value::text !~ '^[1-9][0-9]{0,8}$'))
    or (kv.key='releaseUpc' and (jsonb_typeof(kv.value)<>'string' or kv.value#>>'{}' !~ '^[0-9]{8,14}$'))
    or (kv.key in ('artworkRef','previewRef') and (jsonb_typeof(kv.value)<>'string' or length(kv.value#>>'{}')>500
       or kv.value#>>'{}' !~ '^https://[A-Za-z0-9][A-Za-z0-9.-]+/' or kv.value#>>'{}' ~ '[[:space:]@?#]'))
    or (kv.key not in ('durationMs','trackNumber','discNumber','releaseUpc','artworkAvailable','previewAvailable','destinationAvailable',
       'releaseDetailsChecked','creditsChecked','artworkRef','previewRef') and
       (jsonb_typeof(kv.value)<>'string' or length(kv.value#>>'{}') not between 1 and 500 or kv.value#>>'{}' ~* 'https?://|<[^>]*>'))
   then raise exception 'Unapproved factual field or media claim' using errcode='22023'; end if;
   if kv.key in ('artworkRef','previewRef') then
     media_host:=lower(split_part(split_part(kv.value#>>'{}','/',3),':',1));
     if (p_provider='apple_music' and media_host not like '%.mzstatic.com' and media_host<>'mzstatic.com'
        and (kv.key<>'previewRef' or (media_host<>'apple.com' and media_host not like '%.apple.com')))
       or (p_provider='spotify' and media_host<>(case when kv.key='artworkRef' then 'i.scdn.co' else 'p.scdn.co' end))
       or p_provider not in ('apple_music','spotify')
     then raise exception 'Media reference host is not authorized for this provider' using errcode='22023'; end if;
   end if;
 end loop;
 v_case:=(s->>'caseId')::uuid; w:=(s->>'workspaceId')::uuid;
 claim:=jsonb_build_object('contract','mizizi.recording_research_observation.v1',
  'case_id',v_case,'case_revision',s->'caseRevision',
  'determination_event_id',s->'determinationEventId','determination_revision',s->'determinationRevision',
  'provider',p_provider,'provider_object_id',p_object_id,'territory','KE','policy_sha',s->>'policySha',
  'observation',p_fields,'standing',p_standing,
  'publication_state','held','playback_state','not_authorized');
 fp:=encode(extensions.digest(jsonb_build_object('subject',s->'recordingId','claim',claim,
   'source_ref',p_source_ref,'source_payload_fingerprint',p_payload_sha)::text,'sha256'),'hex');
 insert into platform_private.registry_evidence_assertions(subject_type,subject_id,claim_key,claim_payload,
  trust_class,source_kind,source_ref,source_payload_fingerprint,observed_at,recorded_by_principal_key,
  assertion_fingerprint,originator_ref,upstream_source_ref,lineage_key,verification_method,source_use_basis,source_use_detail)
 values('recording',(s->>'recordingId')::uuid,'registry.recording.research',claim,
  case when p_provider='web' then 'WEB_UNTRUSTED' else 'EXTERNAL_EVIDENCE' end,
  case when p_provider='web' then 'web_research' else 'provider_api' end,p_source_ref,p_payload_sha,clock_timestamp(),
  'system:mizizi',fp,'mizizi:recording_case:'||v_case,p_source_ref,p_source_ref,'candidate_observation',
  'research_observation',null)
 on conflict(assertion_fingerprint) do nothing;
 select id into strict eid from platform_private.registry_evidence_assertions where assertion_fingerprint=fp;
 insert into mizizi_private.case_receipt_links(workspace_id,case_id,relation_type,authority_schema,
  authority_object_type,authority_id,authority_fingerprint,linked_by_actor_key,link_reason)
 values(w,v_case,'evidence','platform_private','registry_evidence_assertions',eid,fp,'system:mizizi',
  'Linked current leased Recording factual research observation; no media or canonical authority.')
 on conflict on constraint mizizi_case_receipt_links_unique do nothing;
 return eid;
end $$;
revoke all on function mizizi_private.record_recording_research_observation_v1(uuid,text,text,text,text,text,jsonb,text)
 from public,anon,authenticated,service_role;
do $grant_record_recording_research_observation_v1$
declare grantee text;
begin
 for grantee in
  select rolname from pg_roles
  where rolname in ('mizizi_executor','mizizi_worker_a','mizizi_worker_b')
  order by rolname
 loop
  execute format('grant execute on function %s to %I','mizizi_private.record_recording_research_observation_v1(uuid,text,text,text,text,text,jsonb,text)',grantee);
 end loop;
end
$grant_record_recording_research_observation_v1$;

-- Keep deterministic decision reasons and capability checks in the private
-- job journal, including the final reason when the planner chooses no call.
create function mizizi_private.record_recording_research_decision_v2(p_job uuid,p_worker text,p_decision jsonb)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb; payload jsonb; q jsonb; c jsonb; a jsonb; fingerprint text;
 allowed_questions text[]:=array['identity','isrc','registry','release','duration','artwork','credits','preview','destination'];
 allowed_reasons text[]:=array['outside_scope','established','conflicting_evidence','stale_evidence','missing_capability',
  'no_additional_facts','out_of_budget','attempt_already_recorded','attempt_context_changed',
  'registry_reconciliation_required','source_selected'];
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 s:=mizizi_private.recording_research_job_subject_v1(p_job,p_worker);
 if jsonb_typeof(p_decision) is distinct from 'object' or octet_length(p_decision::text)>32768
  or p_decision->>'contract'<>'mizizi.recording_adaptive_plan.v2'
  or coalesce(p_decision->>'subjectFingerprint','') !~ '^[a-f0-9]{64}$'
  or not (p_decision ? 'stopReason') or jsonb_typeof(p_decision->'stopReason') not in ('null','string')
  or (jsonb_typeof(p_decision->'stopReason')='string' and p_decision->>'stopReason'<>all(allowed_reasons))
  or jsonb_typeof(p_decision->'questions') is distinct from 'array'
  or jsonb_typeof(p_decision->'capabilities') is distinct from 'array'
  or not (p_decision ? 'nextAction')
 then raise exception 'Invalid adaptive Recording decision journal' using errcode='22023'; end if;
 if jsonb_array_length(p_decision->'questions') not between 1 and 9
  or jsonb_array_length(p_decision->'capabilities') not between 3 and 7
  or jsonb_array_length(p_decision->'questions')<>(select count(distinct value->>'question') from jsonb_array_elements(p_decision->'questions'))
  or jsonb_array_length(p_decision->'capabilities')<>(select count(distinct value->>'action') from jsonb_array_elements(p_decision->'capabilities'))
 then raise exception 'Adaptive Recording decision cardinality is invalid' using errcode='22023'; end if;
 if p_decision->'nextAction'<>'null'::jsonb and
    (jsonb_typeof(p_decision->'nextAction') is distinct from 'object'
     or coalesce(p_decision#>>'{nextAction,inputFingerprint}','') !~ '^[a-f0-9]{64}$'
     or p_decision#>>'{nextAction,provider}' not in ('apple_music','spotify','musicbrainz','web'))
 then raise exception 'Adaptive Recording next action is invalid' using errcode='22023'; end if;
 for q in select value from jsonb_array_elements(p_decision->'questions') loop
  if coalesce(q->>'question','')<>all(allowed_questions)
   or coalesce(q->>'state','') not in ('outside_scope','established','contested','stale','open')
   or coalesce(q->>'reason','')<>all(allowed_reasons)
   or jsonb_typeof(q->'missing') is distinct from 'array'
   or jsonb_typeof(q->'evidenceIds') is distinct from 'array'
  then raise exception 'Invalid adaptive Recording question reason' using errcode='22023'; end if;
 end loop;
 for c in select value from jsonb_array_elements(p_decision->'capabilities') loop
  if coalesce(c->>'action','') not in ('registry','retained_evidence','discography','apple_music','spotify','musicbrainz','web')
   or coalesce(c->>'status','') not in ('available','not_configured','not_connected','reconciled')
  then raise exception 'Invalid adaptive Recording capability reason' using errcode='22023'; end if;
 end loop;
 fingerprint:=encode(extensions.digest(p_decision::text,'sha256'),'hex');
 select coalesce(result_payload,'{}'::jsonb) into strict payload from platform_private.jobs where id=p_job for update;
 if not exists(select 1 from jsonb_array_elements(coalesce(payload->'adaptiveDecisionHistory','[]'::jsonb)) h
      where h->>'fingerprint'=fingerprint) then
  if jsonb_array_length(coalesce(payload->'adaptiveDecisionHistory','[]'::jsonb))>=32 then
   raise exception 'Adaptive Recording decision history limit reached' using errcode='54000';
  end if;
  payload:=jsonb_set(payload,'{adaptiveDecisionHistory}',coalesce(payload->'adaptiveDecisionHistory','[]'::jsonb)||
    jsonb_build_array(jsonb_build_object('fingerprint',fingerprint,'decision',p_decision,'recordedAt',statement_timestamp())),true);
 end if;
 update platform_private.jobs set result_payload=payload||jsonb_build_object('adaptiveDecision',p_decision)
  where id=p_job;
end $$;
revoke all on function mizizi_private.record_recording_research_decision_v2(uuid,text,jsonb)
 from public,anon,authenticated,service_role;
do $grant_record_recording_research_decision_v2$
declare grantee text;
begin
 for grantee in
  select rolname from pg_roles
  where rolname in ('mizizi_executor','mizizi_worker_a','mizizi_worker_b')
  order by rolname
 loop
  execute format('grant execute on function %s to %I','mizizi_private.record_recording_research_decision_v2(uuid,text,jsonb)',grantee);
 end loop;
end
$grant_record_recording_research_decision_v2$;

-- Expose bounded decision reasons through the existing private batch reader.
-- A reduced legacy focused replay can omit the research-engine migration; the
-- exact Pass 1 + Pass 2 replay runs on the full accepted baseline and applies
-- this extension there.
do $patch$
declare d text; a text;
begin
 if to_regprocedure('mizizi_private.read_recording_research_batch_results_v1(uuid[])') is not null then
  select pg_get_functiondef('mizizi_private.read_recording_research_batch_results_v1(uuid[])'::regprocedure) into strict d;
  a := '''sourceAttempts'',coalesce(j.result_payload->''sourceAttempts'',''{}''::jsonb),';
  if strpos(d,a)=0 then raise exception 'Adaptive decision report anchor missing'; end if;
  execute replace(d,a,
   '''sourceAttempts'',coalesce(j.result_payload->''sourceAttempts'',''{}''::jsonb),
   ''adaptiveDecision'',coalesce(j.result_payload->''adaptiveDecision'',''null''::jsonb),
   ''adaptiveDecisionHistory'',coalesce(j.result_payload->''adaptiveDecisionHistory'',''[]''::jsonb),');
 end if;
end $patch$;

-- Pass 1 admission validation and private adaptive journals both survive completion.
create or replace function public.mizizi_complete_recording_research_job_v1(p_job_id uuid,p_worker_id text,p_result jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb; refs jsonb; n integer; journal jsonb;
begin
 if (case when session_user in ('mizizi_worker_a','mizizi_worker_b')
  then not mizizi_private.is_recording_worker_login_v1()
  else coalesce(auth.role(),'')<>'service_role' end)
 then raise exception 'Service-role or approved worker required' using errcode='42501'; end if;
 s:=mizizi_private.recording_research_job_subject_v1(p_job_id,p_worker_id);
 refs:=p_result->'sourceReferences';
 if p_result->>'contract' is distinct from 'mizizi.read_only_research_result.v1'
   or p_result->>'caseId' is distinct from s->>'caseId'
   or jsonb_typeof(refs) is distinct from 'array' or jsonb_array_length(refs)>20
   or p_result->>'status' is null or p_result->>'status' not in ('evidence_recorded','insufficient_evidence')
   or (p_result->>'status'='evidence_recorded')<>(jsonb_array_length(refs)>0)
 then raise exception 'Invalid Recording worker completion' using errcode='22023'; end if;
 if p_result ? 'admissionDecisionId' and (
   jsonb_typeof(p_result->'admissionDecisionId') is distinct from 'string'
   or coalesce(p_result->>'admissionDecisionId','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
 ) then raise exception 'Invalid admission receipt' using errcode='22023'; end if;
 if p_result ? 'admissionDecisionId' then
   if p_result->>'status'<>'evidence_recorded' or not mizizi_private.recording_isrc_decision_current_v1(
     s,(p_result->>'admissionDecisionId')::uuid) then
     raise exception 'Recording ISRC decision no longer current' using errcode='55000';
   end if;
 end if;
 select count(*) into n from mizizi_private.recording_research_receipts_v1(s) e
 where e.id::text in(select jsonb_array_elements_text(refs));
 if n<>jsonb_array_length(refs) then raise exception 'Recording receipts no longer current' using errcode='55000'; end if;
 select jsonb_strip_nulls(jsonb_build_object(
   'adaptiveDecision',j.result_payload->'adaptiveDecision',
   'adaptiveDecisionHistory',j.result_payload->'adaptiveDecisionHistory'))
 into strict journal
 from platform_private.jobs j where j.id=p_job_id;
 return public.mizizi_complete_case_research_job_v1(p_job_id,p_worker_id,
   jsonb_build_object('contract',p_result->>'contract','caseId',s->>'caseId','status',p_result->>'status',
    'sourceReferences',refs,'requestsReserved',s->'requestsReserved','sourceAttempts',s->'sourceAttempts')
    || case when p_result ? 'admissionDecisionId' then jsonb_build_object('admissionDecisionId',p_result->'admissionDecisionId') else '{}'::jsonb end || journal);
end $$;


-- Reuse only the one immutable Apple album snapshot bound to the exact
-- currently leased Recording job. The cohort reader remains an Admin
-- backfill/reporting surface; it is never worker planning input.
create index if not exists mizizi_recording_discography_album_ids_gin_v2_idx
 on platform_private.registry_discography_provider_snapshots
 using gin (jsonb_path_query_array(observation,'$.albums[*].apple_music_id') jsonb_path_ops)
 where provider='apple_music' and storefront='ke';

create function mizizi_private.recording_research_discography_context_v2(p_job uuid,p_worker text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb; anchor_count integer; anchor jsonb; album_id text; song_id text; isrc text;
 snapshot jsonb; links jsonb:='[]'::jsonb;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 s:=mizizi_private.recording_research_job_subject_v1(p_job,p_worker);

 -- The only usable anchor is an unrevoked, current-policy, current-revision
 -- Apple receipt already linked to this exact leased case. Conflicting anchors
 -- are deferred instead of choosing whichever row happens to sort first.
 select count(*),jsonb_agg(q.anchor order by q.anchor::text)->0
 into anchor_count,anchor
 from (
  select distinct jsonb_build_object('evidenceId',e.id,'isrc',upper(btrim(e.claim_payload#>>'{observation,isrc}')),
   'songId',e.claim_payload->>'provider_object_id','sourceRef',e.source_ref) as anchor
  from mizizi_private.recording_research_receipts_v1(s) e
  where e.recorded_by_principal_key='system:mizizi'
   and e.claim_payload->>'provider'='apple_music'
   and e.claim_payload->>'standing'='candidate'
   and e.claim_payload->>'case_revision'=s->>'caseRevision'
   and upper(btrim(e.claim_payload#>>'{observation,isrc}')) ~ '^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$'
   and e.claim_payload->>'provider_object_id' ~ '^[0-9]{4,24}$'
   and e.source_ref ~ '^https://music[.]apple[.]com/[^[:space:]#]+'
   and substring(e.source_ref from '[?&]i=([0-9]+)')=e.claim_payload->>'provider_object_id'
 ) q;
 if anchor_count=0 then
  return jsonb_build_object('contract','mizizi.recording_discography_job_context.v2','status','not_found',
   'jobId',s->'jobId','caseId',s->'caseId','workspaceId',s->'workspaceId','recordingId',s->'recordingId',
   'caseRevision',s->'caseRevision','determinationEventId',s->'determinationEventId',
   'determinationRevision',s->'determinationRevision','policySha',s->'policySha');
 end if;
 if anchor_count<>1 then
  return jsonb_build_object('contract','mizizi.recording_discography_job_context.v2','status','deferred',
   'reason','ambiguous_current_apple_anchor','jobId',s->'jobId','recordingId',s->'recordingId',
   'caseRevision',s->'caseRevision','determinationEventId',s->'determinationEventId',
   'determinationRevision',s->'determinationRevision','policySha',s->'policySha');
 end if;

 song_id:=anchor->>'songId';
 isrc:=anchor->>'isrc';
 album_id:=substring(split_part(anchor->>'sourceRef','?',1)
  from '^https://music[.]apple[.]com/[a-zA-Z-]+/album/(?:[^/]+/)?([0-9]{4,24})$');
 if album_id is null then
  return jsonb_build_object('contract','mizizi.recording_discography_job_context.v2','status','deferred',
   'reason','unbound_album_receipt','jobId',s->'jobId','recordingId',s->'recordingId',
   'caseRevision',s->'caseRevision','determinationEventId',s->'determinationEventId',
   'determinationRevision',s->'determinationRevision','policySha',s->'policySha');
 end if;

 select coalesce(jsonb_agg(distinct jsonb_build_object('releaseId',r.id,'trackId',t.id,
   'appleAlbumId',album_id,'isrc',upper(t.isrc),'releaseActive',true,'trackActive',true,'membershipActive',true)),'[]'::jsonb)
 into links
 from public.registry_releases r
 join public.registry_release_tracks rt on rt.release_id=r.id and rt.status='active'
 join public.registry_tracks t on t.id=rt.track_id and t.status='active'
 where r.status='active' and r.metadata->>'apple_music_album_id'=album_id
  and upper(btrim(t.isrc))=isrc;

 -- A matching track is returned, not the artist-wide observation. Recompute
 -- the immutable snapshot fingerprint before any album facts leave SQL.
 select jsonb_build_object('snapshotId',p.id,'fingerprint',p.observation_fingerprint,'album',al.value)
 into snapshot
 from platform_private.registry_discography_provider_snapshots p
 cross join lateral jsonb_array_elements(p.observation->'albums') al
 where p.provider='apple_music' and p.storefront='ke'
  and jsonb_path_query_array(p.observation,'$.albums[*].apple_music_id') @> jsonb_build_array(album_id)
  and p.recorded_by_principal_key='user:'||p.recorded_by_user_id::text
  and al.value->>'apple_music_id'=album_id
  and exists(select 1 from jsonb_array_elements(al.value->'tracks') tr
   where tr->>'apple_music_id'=song_id and upper(btrim(tr->>'isrc'))=isrc)
  and p.observation_fingerprint=platform_private.registry_discography_observation_fingerprint_v1(p.observation)
 order by p.acquired_at desc,p.id desc limit 1;
 if snapshot is null then
  return jsonb_build_object('contract','mizizi.recording_discography_job_context.v2','status','not_found',
   'jobId',s->'jobId','caseId',s->'caseId','workspaceId',s->'workspaceId','recordingId',s->'recordingId',
   'caseRevision',s->'caseRevision','determinationEventId',s->'determinationEventId',
   'determinationRevision',s->'determinationRevision','policySha',s->'policySha','anchor',anchor);
 end if;
 return jsonb_build_object('contract','mizizi.recording_discography_job_context.v2','status','matched',
  'jobId',s->'jobId','caseId',s->'caseId','workspaceId',s->'workspaceId','recordingId',s->'recordingId',
  'caseRevision',s->'caseRevision','determinationEventId',s->'determinationEventId',
  'determinationRevision',s->'determinationRevision','policySha',s->'policySha','anchor',anchor,
  'registryLinks',links,'snapshot',snapshot);
end $$;
revoke all on function mizizi_private.recording_research_discography_context_v2(uuid,text)
 from public,anon,authenticated,service_role,mizizi_executor;

-- The established bound reader remains the only worker-facing surface. It
-- exposes at most one exact snapshot and reruns the leased subject check.
create or replace function mizizi_private.read_recording_research_job_v1(p_job uuid,p_worker text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare s jsonb;
begin
 perform mizizi_private.assert_recording_research_executor_v1();
 s:=mizizi_private.recording_research_job_subject_v1(p_job,p_worker);
 return s||jsonb_build_object('registryKnowledge',mizizi_private.recording_knowledge_context_v1(s),
  'retained',(select coalesce(jsonb_agg(jsonb_build_object(
   'evidenceId',e.id,'provider',e.claim_payload->>'provider','sourceRef',e.source_ref,
   'fields',e.claim_payload->'observation','standing',e.claim_payload->>'standing')),'[]'::jsonb)
   from mizizi_private.recording_research_receipts_v1(s) e),
  'discographyContext',mizizi_private.recording_research_discography_context_v2(p_job,p_worker));
end $$;


-- Walk the full Recording research function graph. A SECURITY DEFINER reader
-- can enter an invoker helper, whose nested call still runs as the reader's
-- owner. Track that effective role across both kinds of function boundary.
do $recording_research_helper_owner_acl$
declare target record; exposed_owner boolean; ambiguous_helper boolean;
begin
 with recursive roots(proc_oid,effective_role,path) as (
  select p.oid,p.proowner,array[p.oid]::oid[]
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where p.prokind='f' and p.prosecdef
   and n.nspname not in ('pg_catalog','information_schema')
   and (strpos(p.prosrc,'mizizi_private.recording_research_')>0
     or strpos(p.prosrc,'mizizi_private.record_recording_research_')>0
     or strpos(p.prosrc,'mizizi_private.recording_knowledge_')>0
     or strpos(p.prosrc,'mizizi_private.recording_isrc_')>0)
 ), walk(proc_oid,effective_role,path) as (
  select proc_oid,effective_role,path from roots
  union all
  select helper.oid,
   case when helper.prosecdef then helper.proowner else w.effective_role end,
   w.path||helper.oid
  from walk w
  join pg_proc caller on caller.oid=w.proc_oid
  join pg_proc helper on helper.pronamespace='mizizi_private'::regnamespace
   and helper.prokind='f'
  where strpos(caller.prosrc,'mizizi_private.'||helper.proname||'(')>0
   and not helper.oid=any(w.path)
 ), helper_counts as (
  select proname,count(*) as overload_count
  from pg_proc where pronamespace='mizizi_private'::regnamespace and prokind='f'
  group by proname
 ), edges as (
  select w.proc_oid as caller_oid,w.effective_role,helper.oid as helper_oid,
   helper.proowner as helper_owner,helper.proname,counts.overload_count
  from walk w join pg_proc caller on caller.oid=w.proc_oid
  join pg_proc helper on helper.pronamespace='mizizi_private'::regnamespace
   and helper.prokind='f'
  join helper_counts counts on counts.proname=helper.proname
  where strpos(caller.prosrc,'mizizi_private.'||helper.proname||'(')>0
 )
 select exists (
   select 1 from walk w join pg_roles r on r.oid=w.effective_role
   where r.rolname in ('anon','authenticated','service_role',
    'mizizi_executor','mizizi_worker_a','mizizi_worker_b')
  ),
  exists(select 1 from edges where overload_count>1)
 into exposed_owner,ambiguous_helper;

 if exposed_owner then
  raise exception 'Restricted Recording research helper is called by an exposed SECURITY DEFINER owner';
 end if;
 if ambiguous_helper then
  raise exception 'Overloaded Recording research helper needs an explicit signature grant';
 end if;

 for target in
  with recursive roots(proc_oid,effective_role,path) as (
   select p.oid,p.proowner,array[p.oid]::oid[]
   from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where p.prokind='f' and p.prosecdef
    and n.nspname not in ('pg_catalog','information_schema')
    and (strpos(p.prosrc,'mizizi_private.recording_research_')>0
      or strpos(p.prosrc,'mizizi_private.record_recording_research_')>0
      or strpos(p.prosrc,'mizizi_private.recording_knowledge_')>0
      or strpos(p.prosrc,'mizizi_private.recording_isrc_')>0)
  ), walk(proc_oid,effective_role,path) as (
   select proc_oid,effective_role,path from roots
   union all
   select helper.oid,
    case when helper.prosecdef then helper.proowner else w.effective_role end,
    w.path||helper.oid
   from walk w join pg_proc caller on caller.oid=w.proc_oid
   join pg_proc helper on helper.pronamespace='mizizi_private'::regnamespace
    and helper.prokind='f'
   where strpos(caller.prosrc,'mizizi_private.'||helper.proname||'(')>0
    and not helper.oid=any(w.path)
  ), helper_counts as (
   select proname,count(*) as overload_count
   from pg_proc where pronamespace='mizizi_private'::regnamespace and prokind='f'
   group by proname
  ), edges as (
   select distinct w.effective_role,helper.oid as helper_oid,helper.proowner as helper_owner
   from walk w join pg_proc caller on caller.oid=w.proc_oid
   join pg_proc helper on helper.pronamespace='mizizi_private'::regnamespace
    and helper.prokind='f'
   join helper_counts counts on counts.proname=helper.proname
   where strpos(caller.prosrc,'mizizi_private.'||helper.proname||'(')>0
  )
  select distinct helper_oid,r.rolname as owner_name
  from edges e join pg_roles r on r.oid=e.effective_role
  join pg_proc helper on helper.oid=e.helper_oid
  where e.effective_role<>e.helper_owner
   and not exists (
    select 1 from aclexplode(coalesce(helper.proacl,acldefault('f',helper.proowner))) acl
    where acl.grantee=e.effective_role and acl.privilege_type='EXECUTE'
   )
 loop
  execute format('grant execute on function %s to %I',target.helper_oid::regprocedure,target.owner_name);
 end loop;
end
$recording_research_helper_owner_acl$;

-- Preserve the exact restricted-worker predicate boundary after this additive
-- migration introduces new SECURITY DEFINER callers. The reduced disposable CI
-- baseline may omit worker roles; production grants apply only when those roles
-- exist. Exposed API owners are rejected before any grant is issued.
do $adaptive_worker_login_guard_owners$
declare owner_name text;
begin
 if to_regprocedure('mizizi_private.is_recording_worker_login_v1()') is not null then
  for owner_name in
  select rolname
  from pg_roles
  where rolname in ('mizizi_executor','mizizi_worker_a','mizizi_worker_b')
  order by rolname
 loop
  execute format(
   'grant execute on function mizizi_private.is_recording_worker_login_v1() to %I',
   owner_name
  );
 end loop;

 for owner_name in
  select distinct r.rolname
  from pg_proc p
  join pg_namespace n on n.oid=p.pronamespace
  join pg_roles r on r.oid=p.proowner
  where p.prosecdef
   and n.nspname in ('mizizi_private','public')
   and position('mizizi_private.is_recording_worker_login_v1()' in p.prosrc)>0
  order by r.rolname
 loop
  if owner_name in ('anon','authenticated','service_role') then
   raise exception 'Unsafe SECURITY DEFINER owner for restricted worker predicate: %',owner_name;
  end if;
  execute format(
   'grant execute on function mizizi_private.is_recording_worker_login_v1() to %I',
   owner_name
  );
  end loop;
 end if;
end
$adaptive_worker_login_guard_owners$;
