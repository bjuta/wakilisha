-- Exact filename minted by pinned Supabase CLI 2.107.0 in unlinked GitHub Actions run 46455086569.
-- Second forward migration for G2 after 20261130130341_mizizi_g2_owner_attested_review.sql.
-- Source: previously tested Preview-only grant/journal hot repair; this is the clean replay candidate.
-- No Production migration, no paid model/provider authority, no chart publication.
-- Never apply to the already hot-repaired Preview as a clean migration.
CREATE TABLE mizizi_private.chart_zero_model_worker_grants_v1(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 job_id uuid NOT NULL UNIQUE REFERENCES platform_private.jobs(id),
 case_id uuid NOT NULL REFERENCES mizizi_private.cases(id),
 workspace_id uuid NOT NULL,case_revision integer NOT NULL,
 worker_id text NOT NULL,
 shortlist_id uuid NOT NULL REFERENCES mizizi_private.charts2_research_shortlist_manifests_v1(id),
 membership_sha256 text NOT NULL,observation_sha256 text NOT NULL,
 note_id uuid NOT NULL REFERENCES mizizi_private.desk_factual_notes_v1(note_id),
 note_sha256 text NOT NULL,granted_by uuid NOT NULL,
 granted_at timestamptz NOT NULL DEFAULT clock_timestamp(),valid_until timestamptz NOT NULL,
 CONSTRAINT g2_zero_model_scope CHECK(
 case_id='69e18345-e69b-43f8-a195-6121c013b1c4'::uuid
 AND workspace_id='70555b3d-07b6-41a2-b1b9-7d88f9a5a3ea'::uuid
 AND case_revision=2
 AND membership_sha256='b0bbe8e65f429a14457885c8b0c4fab66fefea0504037181c17759093b97e5a4'
 AND observation_sha256='96bdf6e4482c3fa0e4d14108a6c134837400c9edc6a69f6e4051612a9cc22d66'
 AND note_id='24185703-1edc-401a-b076-a109b0730bc5'::uuid
 AND note_sha256='68ce75e8ff235e256063db9c6e220fa7004b9804d8d09e0065d2a02a65846710'
 AND granted_by='4c7e2321-567b-4e0d-987c-38dd5917828f'::uuid
 AND worker_id~'^mizizi-chart:[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
 AND valid_until>granted_at AND valid_until<=granted_at+interval '7 minutes')
);
ALTER TABLE mizizi_private.chart_zero_model_worker_grants_v1 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE mizizi_private.chart_zero_model_worker_grants_v1 FROM PUBLIC,anon,authenticated,service_role,mizizi_executor;


-- Verified live Preview definition: mizizi_private.deny_g2_zero_model_grant_mutation_v1()
CREATE OR REPLACE FUNCTION mizizi_private.deny_g2_zero_model_grant_mutation_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$BEGIN RAISE EXCEPTION 'Immutable G2 zero-model grant' USING errcode='42501'; END $function$;
CREATE TRIGGER deny_zero_model_grant_mutation BEFORE UPDATE OR DELETE ON mizizi_private.chart_zero_model_worker_grants_v1 FOR EACH ROW EXECUTE FUNCTION mizizi_private.deny_g2_zero_model_grant_mutation_v1();
REVOKE ALL ON FUNCTION mizizi_private.deny_g2_zero_model_grant_mutation_v1() FROM PUBLIC,anon,authenticated,service_role,mizizi_executor;

-- Verified live Preview definition: admin_mizizi_grant_chart_zero_model_execution_v1(uuid,uuid,integer,text,timestamp with time zone,text)
CREATE OR REPLACE FUNCTION public.admin_mizizi_grant_chart_zero_model_execution_v1(p_job_id uuid, p_case_id uuid, p_expected_revision integer, p_worker_id text, p_valid_until timestamp with time zone, p_acknowledgement text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE actor uuid;c mizizi_private.cases%rowtype;j platform_private.jobs%rowtype;
 s mizizi_private.chart_candidate_subjects_v1%rowtype;
 n mizizi_private.desk_factual_notes_v1;r mizizi_private.desk_factual_note_reviews_v1;
 shortlist uuid; grant_id uuid;
BEGIN
 actor:=mizizi_private.assert_headquarters_operator_v1('steward');
 IF actor IS DISTINCT FROM '4c7e2321-567b-4e0d-987c-38dd5917828f'::uuid
 OR NOT public.current_user_has_capability('manage_charts')
 OR p_case_id IS DISTINCT FROM '69e18345-e69b-43f8-a195-6121c013b1c4'::uuid
 OR p_expected_revision IS DISTINCT FROM 2 OR p_job_id IS NULL
 OR p_worker_id IS NULL OR p_worker_id !~ '^mizizi-chart:[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
 OR p_valid_until IS NULL OR NOT isfinite(p_valid_until)
 OR p_valid_until<=clock_timestamp()+interval '30 seconds'
 OR p_valid_until>clock_timestamp()+interval '7 minutes'
 OR p_acknowledgement IS DISTINCT FROM
 'I authorize one exact G2 zero-model worker lease with no provider calls, no model processing and no publication.'
 THEN RAISE EXCEPTION 'G2_ZERO_MODEL_GRANT_REQUEST_DENIED' USING errcode='42501';END IF;
 PERFORM pg_advisory_xact_lock(214781521,61431);
 SELECT * INTO c FROM mizizi_private.cases WHERE id=p_case_id FOR UPDATE;
 IF NOT FOUND OR c.workspace_id<>'70555b3d-07b6-41a2-b1b9-7d88f9a5a3ea'::uuid
 OR c.revision<>2 OR c.case_state<>'in_progress' OR c.current_stage<>'research'
 OR c.claim_family_key<>'charts2_recording_investigation_v1'
 OR c.transition_actor_key<>'user:4c7e2321-567b-4e0d-987c-38dd5917828f'
 THEN RAISE EXCEPTION 'G2_ZERO_MODEL_CASE_CHANGED' USING errcode='42501';END IF;
 PERFORM mizizi_private.assert_chart_candidate_research_actor_v1(c.workspace_id,actor);
 PERFORM mizizi_private.assert_chart_candidate_current_v1(c.id,c.workspace_id,NULL);
 SELECT * INTO STRICT s FROM mizizi_private.chart_candidate_subjects_v1 WHERE case_id=c.id AND workspace_id=c.workspace_id;
 IF s.membership_sha256<>'b0bbe8e65f429a14457885c8b0c4fab66fefea0504037181c17759093b97e5a4'
 OR s.observation_sha256<>'96bdf6e4482c3fa0e4d14108a6c134837400c9edc6a69f6e4051612a9cc22d66'
 THEN RAISE EXCEPTION 'G2_ZERO_MODEL_SUBJECT_CHANGED';END IF;
 shortlist:=mizizi_private.selected_g1_research_case_v2(c.id,c.workspace_id);
 IF EXISTS(select 1 from mizizi_private.desk_operational_policy_versions_v1 where case_id=c.id)
 THEN RAISE EXCEPTION 'G2_ZERO_MODEL_EXTERNAL_POLICY_COLLISION';END IF;
 SELECT * INTO n FROM mizizi_private.desk_factual_notes_v1
 WHERE note_id='24185703-1edc-401a-b076-a109b0730bc5'::uuid;
 SELECT * INTO r FROM mizizi_private.desk_factual_note_reviews_v1
 WHERE note_id=n.note_id ORDER BY revision DESC LIMIT 1;
 IF NOT FOUND OR n.author_id IS DISTINCT FROM actor
 OR n.note_sha256<>'68ce75e8ff235e256063db9c6e220fa7004b9804d8d09e0065d2a02a65846710'
 OR r.revision<>1 OR r.decision<>'owner_attested' OR r.reviewer_id IS DISTINCT FROM actor
 OR r.note_sha256 IS DISTINCT FROM n.note_sha256 OR r.model_processing_allowed IS DISTINCT FROM false
 OR r.valid_until<=p_valid_until
 THEN RAISE EXCEPTION 'G2_ZERO_MODEL_OWNER_REVIEW_CHANGED' USING errcode='42501';END IF;
 SELECT * INTO j FROM platform_private.jobs WHERE id=p_job_id AND resource_id=c.id
 AND command_type='mizizi.case_research_v1' AND job_type='mizizi.case_research_v1'
 AND status IN ('queued','retry_wait') AND locked_by IS NULL AND attempt_count<max_attempts FOR UPDATE;
 IF NOT FOUND OR j.input_payload->>'workspace_id' IS DISTINCT FROM c.workspace_id::text
 OR j.input_payload->>'case_id' IS DISTINCT FROM c.id::text
 OR j.input_payload->>'expected_case_revision' IS DISTINCT FROM '2'
 OR j.input_payload->>'operation' IS DISTINCT FROM 'read_only_research'
 OR j.input_payload->>'reason' IS DISTINCT FROM 'Investigate receipt-bound chart recording identity.'
 THEN RAISE EXCEPTION 'G2_ZERO_MODEL_JOB_UNAUTHORIZED' USING errcode='42501';END IF;
 INSERT INTO mizizi_private.chart_zero_model_worker_grants_v1(
 job_id,case_id,workspace_id,case_revision,worker_id,shortlist_id,
 membership_sha256,observation_sha256,note_id,note_sha256,granted_by,valid_until)
 VALUES(j.id,c.id,c.workspace_id,c.revision,p_worker_id,shortlist,
 s.membership_sha256,s.observation_sha256,n.note_id,n.note_sha256,actor,p_valid_until)
 RETURNING id INTO grant_id;
 RETURN jsonb_build_object('contract','mizizi.chart_zero_model_worker_grant.v1',
 'grantId',grant_id,'jobId',j.id,'caseId',c.id,'workerId',p_worker_id,
 'validUntil',p_valid_until,'modelProcessingAllowed',false,
 'providerCallsApproved',false,'publicationApproved',false);
END $function$;
REVOKE ALL ON FUNCTION public.admin_mizizi_grant_chart_zero_model_execution_v1(uuid,uuid,integer,text,timestamptz,text) FROM PUBLIC,anon,authenticated,service_role,mizizi_executor;
GRANT EXECUTE ON FUNCTION public.admin_mizizi_grant_chart_zero_model_execution_v1(uuid,uuid,integer,text,timestamptz,text) TO authenticated;

-- Verified live Preview definition: mizizi_private.assert_chart_research_worker_grant_current_v2(uuid,text,uuid,uuid,integer,text,text)
CREATE OR REPLACE FUNCTION mizizi_private.assert_chart_research_worker_grant_current_v2(p_job_id uuid, p_worker_id text, p_case_id uuid, p_workspace_id uuid, p_revision integer, p_membership_sha256 text, p_observation_sha256 text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare g mizizi_private.chart_research_worker_grants_v2%rowtype;
 o mizizi_private.desk_operational_policy_versions_v1;
 scope jsonb;
 z mizizi_private.chart_zero_model_worker_grants_v1%rowtype;
 r mizizi_private.desk_factual_note_reviews_v1;
begin

 select * into z from mizizi_private.chart_zero_model_worker_grants_v1
 where job_id=p_job_id and worker_id=p_worker_id and case_id=p_case_id
 and workspace_id=p_workspace_id and case_revision=p_revision
 and membership_sha256=p_membership_sha256 and observation_sha256=p_observation_sha256
 and valid_until>clock_timestamp();
 if found then
  if z.shortlist_id is distinct from mizizi_private.selected_g1_research_case_v2(p_case_id,p_workspace_id)
  then raise exception 'G2 zero-model shortlist changed' using errcode='42501';end if;
  if exists(select 1 from mizizi_private.desk_operational_policy_versions_v1 where case_id=p_case_id and workspace_id=p_workspace_id)
  then raise exception 'G2 zero-model external policy collision' using errcode='42501';end if;
  select * into r from mizizi_private.desk_factual_note_reviews_v1 where note_id=z.note_id order by revision desc limit 1;
  if not found or r.revision<>1 or r.decision<>'owner_attested'
  or r.reviewer_id is distinct from z.granted_by
  or r.model_processing_allowed is distinct from false
  or r.note_sha256 is distinct from z.note_sha256
  or r.valid_until<=clock_timestamp()
  then raise exception 'G2 zero-model owner review changed' using errcode='42501';end if;
  return;
 end if;
  select * into g from mizizi_private.chart_research_worker_grants_v2
 where job_id=p_job_id and worker_id=p_worker_id and case_id=p_case_id
  and workspace_id=p_workspace_id and case_revision=p_revision
  and membership_sha256=p_membership_sha256
  and observation_sha256=p_observation_sha256 and revoked_at is null
  and valid_until>clock_timestamp();
 if not found then raise exception 'G2 current bounded worker grant required' using errcode='42501';end if;
 if g.shortlist_id is distinct from mizizi_private.selected_g1_research_case_v2(p_case_id,p_workspace_id)
 then raise exception 'G1 shortlist membership changed' using errcode='42501';end if;
 scope:=pg_catalog.jsonb_build_object('caseId',p_case_id,'workspaceId',p_workspace_id,
  'expectedRevision',p_revision,'membershipSha256',p_membership_sha256,
  'observationSha256',p_observation_sha256);
 o:=mizizi_private.current_desk_operational_policy_v1(scope);
 if not coalesce(mizizi_private.desk_operational_policy_live_v1(o,scope),false)
  or o.revision<>g.policy_revision or g.valid_until>o.valid_until
 then raise exception 'G2 operational policy revoked or changed' using errcode='42501';end if;
end $function$;

-- Verified live Preview definition: mizizi_private.assert_g2_zero_model_journal_v1(uuid,text,jsonb)
CREATE OR REPLACE FUNCTION mizizi_private.assert_g2_zero_model_journal_v1(p_job_id uuid, p_worker_id text, p_body jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE g mizizi_private.chart_zero_model_worker_grants_v1; expected jsonb;
BEGIN
 SELECT * INTO g FROM mizizi_private.chart_zero_model_worker_grants_v1
 WHERE job_id=p_job_id AND worker_id=p_worker_id AND valid_until>clock_timestamp();
 IF NOT FOUND THEN RETURN; END IF;
 expected:=jsonb_build_object('noteId',g.note_id,'noteSha256',g.note_sha256,
 'reviewRevision',1,'authorId',g.granted_by,'reviewerId',g.granted_by,
 'independent',false,'verified',false,'modelProcessingAllowed',false,'canPublish',false,
 'admissionInputSha256','176c64929132e6335890a3b3a1b839a00a952440693c73eadc80fd934976489d',
 'membershipSha256',g.membership_sha256,'observationSha256',g.observation_sha256);
 IF p_body->>'modelVersion' IS DISTINCT FROM 'mizizi.owner_attested_zero_model.v1'
 OR p_body->'ownerAttestedNote' IS DISTINCT FROM expected
 OR p_body->>'caseId' IS DISTINCT FROM g.case_id::text
 OR p_body->>'workspaceId' IS DISTINCT FROM g.workspace_id::text
 OR p_body->>'ordinal' IS DISTINCT FROM '1'
 OR p_body->'predecessorFingerprint' IS DISTINCT FROM 'null'::jsonb
 OR p_body->'costUnits' IS DISTINCT FROM '0'::jsonb
 OR p_body->'sourceReceipts' IS DISTINCT FROM '[]'::jsonb
 OR p_body->'findings' IS DISTINCT FROM '[]'::jsonb
 OR p_body->'proposedLeads' IS DISTINCT FROM '[]'::jsonb
 OR p_body->'decision'->>'action' IS DISTINCT FROM 'pause'
 OR p_body->'decision'->'nextQuestion' IS DISTINCT FROM 'null'::jsonb
 OR p_body ?| ARRAY['factualNoteReferences','deskToolReceipts',
 'deskConsultationReceipts','deskBatchReceipt','reopenEvent','interruptionCode']
 THEN RAISE EXCEPTION 'G2_ZERO_MODEL_JOURNAL_NOT_SOURCE_OR_MODEL_AUTHORITY' USING errcode='42501';END IF;
END $function$;
REVOKE ALL ON FUNCTION mizizi_private.assert_g2_zero_model_journal_v1(uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role,mizizi_executor;

-- Verified live Preview definition: mizizi_private.assert_desk_journal_current_v1(uuid,text,uuid,jsonb)
CREATE OR REPLACE FUNCTION mizizi_private.assert_desk_journal_current_v1(p_job_id uuid, p_worker_id text, p_case_id uuid, p_pending jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
declare c jsonb;b jsonb;ref jsonb;r mizizi_private.desk_tool_receipts_v1;
 s jsonb;a jsonb;seen uuid[];sid uuid;o mizizi_private.desk_operational_policy_versions_v1;deps uuid[];dep_sources uuid[];batch_bound boolean;consultations jsonb;consultation_ids uuid[];finding jsonb;
begin
 -- Same lock order as the existing custody RPCs: policy lock, then exact
 -- job/case locks. Public chart RPCs take the policy lock before row locks.
 perform pg_advisory_xact_lock(214781521,61431);
 c:=mizizi_private.read_leased_chart_research_context_v1(p_job_id,p_worker_id);
 if c is null or c->>'caseId' is distinct from p_case_id::text then
  raise exception 'Desk journal scope denied' using errcode='42501';end if;
 if p_pending is not null and not mizizi_private.desk_reopening_pending_pass_v1(p_job_id,p_case_id,p_pending) then
  raise exception 'Desk reopening event journal binding denied' using errcode='42501';end if;
 o:=mizizi_private.current_desk_operational_policy_v1(c);
 if o.revision is not null and not mizizi_private.desk_operational_policy_live_v1(o,c) then
  raise exception 'Desk operational policy revoked or expired' using errcode='42501';end if;
 for b in
  select p.body_text::jsonb from mizizi_private.research_passes p
   where p.case_id=p_case_id
  union all select p_pending where p_pending is not null
 loop
  perform mizizi_private.assert_g2_zero_model_journal_v1(p_job_id,p_worker_id,b);
  if b->>'caseId' is distinct from c->>'caseId'
   or b->>'workspaceId' is distinct from c->>'workspaceId'
   or jsonb_typeof(b->'sourceReceipts') is distinct from 'array'
   or jsonb_array_length(b->'sourceReceipts')>30 then
   raise exception 'Desk journal source shape denied' using errcode='42501';end if;
  if b ? 'factualNoteReferences' and not coalesce(mizizi_private.desk_factual_note_references_current_v1(c||jsonb_build_object('workerId',p_worker_id),b),false) then
   raise exception 'Desk original factual note context denied' using errcode='42501';end if;
  batch_bound:=false;
  if b ? 'deskBatchReceipt' then
   batch_bound:=mizizi_private.desk_retained_batch_journal_current_v1(c,b);
   if not batch_bound then raise exception 'Desk batch journal binding denied' using errcode='42501';end if;
  end if;
  consultations:='[]'::jsonb;consultation_ids:=array[]::uuid[];
  seen:=array[]::uuid[];
  for ref in select value from jsonb_array_elements(b->'sourceReceipts')
  loop
   if jsonb_typeof(ref) is distinct from 'object'
    or coalesce(ref->>'sourceId','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    or ref->'modelDisclosed' is distinct from 'true'::jsonb then
    raise exception 'Desk journal source denied' using errcode='42501';end if;
   sid:=(ref->>'sourceId')::uuid;
   if sid=any(seen) then raise exception 'Desk journal duplicate source denied' using errcode='42501';end if;
   seen:=array_append(seen,sid);
   select * into r from mizizi_private.desk_tool_receipts_v1 where id=sid and source_id=sid;
   if not found or not coalesce(mizizi_private.desk_custody_receipt_current_v1(r,c),false) then
    raise exception 'Desk journal custody denied' using errcode='42501';end if;
   s:=null;
   select value into s from jsonb_array_elements(r.result_text::jsonb->'sources')
    where value->'source'->>'sourceId'=sid::text;
   a:=s->'source';
   if s is null or a->>'caseId' is distinct from c->>'caseId'
    or a->>'workspaceId' is distinct from c->>'workspaceId'
    or ref->'originKey' is distinct from a->'originKey'
    or ref->'lineageKey' is distinct from a->'lineageKey'
    or ref->'payloadFingerprint' is distinct from a->'fingerprint'
    or ref->'useBasis' is distinct from a->'useBasis'
    or ref->'authorityRef' is distinct from a->'authorityRef'
    or ref->'observedAt' is distinct from a->'observedAt'
    or ref->'citation' is distinct from s->'citation'
    or ref->'excerpt' is distinct from s->'excerpt'
    or a->'privateResearchAllowed' is distinct from 'true'::jsonb
    or a->'externalModelProcessingAllowed' is distinct from 'true'::jsonb
    or a->'privateEvidenceRetentionAllowed' is distinct from 'true'::jsonb
    or a->'revokedAt' is distinct from 'null'::jsonb
    or coalesce((a->>'expiresAt')::timestamptz<=clock_timestamp(),true) then
    raise exception 'Desk journal source projection denied' using errcode='42501';end if;
  end loop;
  if o.revision is not null or b ? 'deskToolReceipts' then
   if jsonb_typeof(b->'deskToolReceipts') is distinct from 'array' or jsonb_array_length(b->'deskToolReceipts')>4 then
    raise exception 'Desk journal dependency shape denied' using errcode='42501';end if;
   deps:=array[]::uuid[];dep_sources:=array[]::uuid[];
   for ref in select value from jsonb_array_elements(b->'deskToolReceipts') loop
    if jsonb_typeof(ref) is distinct from 'object' or coalesce(ref->>'receiptId','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     then raise exception 'Desk journal dependency denied' using errcode='42501';end if;
    sid:=(ref->>'receiptId')::uuid;
    if sid=any(deps) then raise exception 'Duplicate desk dependency' using errcode='42501';end if;
    select * into r from mizizi_private.desk_tool_receipts_v1 where id=sid;
    if not found or r.call_sha256 is distinct from ref->>'callSha256' or r.result_sha256 is distinct from ref->>'resultSha256'
     or not mizizi_private.desk_custody_receipt_current_v1(r,c) then
     raise exception 'Desk journal dependency custody denied' using errcode='42501';end if;
    if o.revision is not null and p_pending is not null and b=p_pending and not batch_bound and
     (r.job_id is distinct from p_job_id or r.worker_id is distinct from p_worker_id
      or r.lease_expires_at is distinct from (c->>'leaseExpiresAt')::timestamptz) then
     raise exception 'Desk journal pending dependency lease denied' using errcode='42501';end if;
    if r.provenance->'detail' ? 'localBrowser' and not exists(
     select 1 from mizizi_private.desk_resource_events_v1 e
     where e.reservation_id=(r.provenance->'detail'->'localBrowser'->>'reservationId')::uuid
      and e.state='close_acknowledged' and e.detail->>'sessionId'=r.provenance->'detail'->'localBrowser'->>'sessionId')
    then raise exception 'Desk local browser cleanup unconfirmed' using errcode='42501';end if;
    deps:=array_append(deps,sid);
    if r.source_id is not null then dep_sources:=array_append(dep_sources,r.source_id);end if;
    if r.result_text::jsonb ? 'consultation' then
     consultations:=consultations||jsonb_build_array(r.result_text::jsonb->'consultation');
     consultation_ids:=array_append(consultation_ids,r.id);
    end if;
   end loop;
   if not(seen @> dep_sources and dep_sources @> seen) then
    raise exception 'Desk journal dependency source set denied' using errcode='42501';end if;
   if o.revision is not null and p_pending is not null and b=p_pending and exists(
    select 1 from mizizi_private.desk_tool_receipts_v1 q where q.job_id=p_job_id
     and q.lease_expires_at=(c->>'leaseExpiresAt')::timestamptz and not(q.id=any(deps))) then
    raise exception 'Desk journal missing lease dependency' using errcode='42501';end if;
  end if;
  if coalesce(b->'deskConsultationReceipts','[]'::jsonb) is distinct from consultations then
   raise exception 'Desk transient consultation dependency denied' using errcode='42501';end if;
  for finding in select value from jsonb_array_elements(b->'findings') loop
   if exists(select 1 from jsonb_array_elements_text(finding->'sourceIds') v where v=any(consultation_ids::text[])) then
    raise exception 'Desk consultation is not retained evidence' using errcode='42501';end if;
   if finding ? 'consultationIds' then
    if jsonb_typeof(finding->'consultationIds') is distinct from 'array' or exists(
     select 1 from jsonb_array_elements_text(finding->'consultationIds') v where not(v=any(consultation_ids::text[])))
     or (jsonb_array_length(finding->'consultationIds')>0 and
      (not(finding ? 'fieldKey' and finding ? 'noteKind') or finding->>'interpretation'='supported'
       or finding->'independentlyVerified' is distinct from 'false'::jsonb or finding->>'verificationRef' is not null))
    then raise exception 'Desk consultation cannot be an independent finding' using errcode='42501';end if;
   end if;
  end loop;
 end loop;
 if (c->>'leaseExpiresAt')::timestamptz<=clock_timestamp() then
  raise exception 'Desk journal lease expired' using errcode='55000';end if;
end $function$;
