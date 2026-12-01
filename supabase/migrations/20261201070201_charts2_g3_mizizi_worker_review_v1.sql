-- G3 MIZIZI researcher -> sole founder reviewer; forward-only 319 candidate.
-- Exact filename is minted by pinned Supabase CLI 2.107.0 in unlinked CI.
-- Existing human-authored notes and #318 signed reviewer remain intact.
-- This migration does NOT authorize research/source use/Registry/publication.
begin;
set local lock_timeout='5s';
set local statement_timeout='90s';
do $g3_machine_preflight$
begin
 if current_user<>'postgres'
  or to_regclass('mizizi_private.chart_artist_origin_notes_v1') is null
  or to_regclass('mizizi_private.chart_artist_origin_reviews_v1') is null
  or to_regprocedure('mizizi_private.read_leased_chart_research_context_v2(uuid,text)') is null
  or to_regprocedure('mizizi_private.desk_custody_receipt_current_v1(mizizi_private.desk_tool_receipts_v1,jsonb)') is null
  or to_regprocedure('public.admin_mizizi_review_chart_artist_origin_v1(uuid,integer,text,integer,uuid[],text,text,text,text,text)') is null
  or position('from mizizi_private.chart_artist_origin_notes_v1 origin_source' in
      lower(pg_get_functiondef('public.admin_mizizi_review_chart_artist_origin_v1(uuid,integer,text,integer,uuid[],text,text,text,text,text)'::regprocedure)))=0
  or to_regprocedure('public.mizizi_persist_chart_artist_origin_worker_note_v1(uuid,text,uuid,text,uuid,text,text,text,text,text,text)') is not null
 then raise exception 'STOP_G3_MIZIZI_WORKER_REVIEW_PREIMAGE' using errcode='55000';end if;
end $g3_machine_preflight$;

-- Original human Notes remain immutable. A NEW mutually exclusive worker
-- authorship mode references its real research lease, pass and Desk receipt.
alter table mizizi_private.chart_artist_origin_notes_v1
  drop constraint chart_artist_origin_notes_v1_consultation_method_check,
  alter column author_id drop not null,
  add column author_job_id uuid,
  add column author_worker_id text,
  add column origin_pass_fingerprint text,
  add column origin_source_id uuid,
  add constraint g3_origin_note_actor_custody_v2 check(
   (author_id is not null and author_job_id is null
    and author_worker_id is null and origin_pass_fingerprint is null
    and origin_source_id is null
    and consultation_method in ('manual_public_consultation','manual_first_party_consultation'))
   or
   (author_id is null and author_job_id is not null
    and author_worker_id ~ '^mizizi-chart:[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
    and origin_pass_fingerprint ~ '^[a-f0-9]{64}$'
    and origin_source_id is not null
    and consultation_method='autonomous_authorized_consultation')
  );

-- This is a signed MIZIZI *worker* evidence write, not a human Note.
-- The service-role call is scoped to one ACTIVE G1-selected research lease.
create function public.mizizi_persist_chart_artist_origin_worker_note_v1(
 p_job_id uuid,p_worker_id text,p_case_id uuid,p_pass_fingerprint text,
 p_source_id uuid,p_credit_key text,p_credit_role text,p_artist_display text,
 p_artist_identity_sha256 text,p_claimed_origin_iso2 text,p_note_text text
) returns jsonb language plpgsql security definer set search_path=pg_catalog as $g3_mizizi_note$
declare c jsonb;case_row mizizi_private.cases%rowtype;
 subject mizizi_private.chart_candidate_subjects_v1%rowtype;
 journal mizizi_private.research_passes%rowtype;
 body jsonb;src jsonb;receipt mizizi_private.desk_tool_receipts_v1%rowtype;
 n mizizi_private.chart_artist_origin_notes_v1%rowtype;
begin
 if coalesce(auth.role(),'')<>'service_role'
 then raise exception 'MIZIZI service-role worker required' using errcode='42501';end if;
 if p_job_id is null or p_case_id is null or p_source_id is null
  or coalesce(p_worker_id,'') !~ '^mizizi-chart:[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
  or coalesce(p_pass_fingerprint,'') !~ '^[a-f0-9]{64}$'
  or coalesce(p_credit_key,'') !~ '^[a-f0-9]{64}$'
  or coalesce(p_credit_role,'') not in ('lead','featured','collaborator')
  or p_artist_display is null or length(p_artist_display) not between 1 and 256
  or btrim(p_artist_display)<>p_artist_display or p_artist_display ~ '[[:cntrl:]]'
  or (p_credit_role='unresolved' and (p_artist_identity_sha256 is not null or p_claimed_origin_iso2 is not null))
  or (p_credit_role<>'unresolved' and coalesce(p_artist_identity_sha256,'') !~ '^[a-f0-9]{64}$')
  or (p_claimed_origin_iso2 is not null and
    (p_claimed_origin_iso2 !~ '^[A-Z]{2}$'
     or not platform_private.registry_is_valid_iso2(p_claimed_origin_iso2)))
  or p_note_text is null or length(p_note_text) not between 24 and 1200
  or btrim(p_note_text)<>p_note_text or p_note_text ~ '[[:cntrl:]]'
 then raise exception 'Invalid machine Artist-origin evidence' using errcode='22023';end if;

 perform pg_catalog.pg_advisory_xact_lock(214781521,69931);
 -- Acquire the exact case lock, then check the lease again in this transaction.
 select * into case_row from mizizi_private.cases where id=p_case_id for update;
 if not found or case_row.case_state<>'in_progress'
  or case_row.current_stage<>'research'
  or case_row.claim_family_key<>'charts2_recording_investigation_v1'
 then raise exception 'Current G1-selected case required' using errcode='42501';end if;
 c:=mizizi_private.read_leased_chart_research_context_v2(p_job_id,p_worker_id);
 if c is null or c->>'contract' is distinct from 'mizizi.charts.research_context.v1'
  or c->>'caseId' is distinct from p_case_id::text
  or c->>'workspaceId' is distinct from case_row.workspace_id::text
  or (c->>'expectedRevision')::integer is distinct from case_row.revision
 then raise exception 'MIZIZI worker lease and case mismatch' using errcode='42501';end if;
 perform mizizi_private.selected_g1_research_case_v2(case_row.id,case_row.workspace_id);
 select * into strict subject from mizizi_private.chart_candidate_subjects_v1
  where case_id=case_row.id and workspace_id=case_row.workspace_id;
 if subject.membership_sha256 is distinct from c->>'membershipSha256'
  or subject.observation_sha256 is distinct from c->>'observationSha256'
 then raise exception 'MIZIZI evidence membership drift' using errcode='42501';end if;

 select * into journal from mizizi_private.research_passes p
  where p.case_id=case_row.id and p.workspace_id=case_row.workspace_id
   and p.job_id=p_job_id and p.fingerprint=p_pass_fingerprint
   and encode(sha256(convert_to(p.body_text,'UTF8')),'hex')=p.fingerprint;
 if not found then raise exception 'Immutable research pass missing' using errcode='42501';end if;
 body:=journal.body_text::jsonb;
 if body->>'contract' is distinct from 'mizizi.adaptive_investigation.v1'
  or body->>'caseId' is distinct from case_row.id::text
  or body->>'workspaceId' is distinct from case_row.workspace_id::text
  or (body->>'ordinal')::integer is distinct from journal.ordinal
  or body->>'predecessorFingerprint' is distinct from journal.predecessor_fingerprint
  or jsonb_typeof(body->'sourceReceipts') is distinct from 'array'
  or jsonb_typeof(body->'deskToolReceipts') is distinct from 'array'
 then raise exception 'Research pass custody mismatch' using errcode='42501';end if;
 if (select count(*) from jsonb_array_elements(body->'sourceReceipts') x
  where x->>'sourceId'=p_source_id::text)<>1
 then raise exception 'Source not uniquely journaled' using errcode='42501';end if;
 select value into src from jsonb_array_elements(body->'sourceReceipts')
  where value->>'sourceId'=p_source_id::text;
 select * into receipt from mizizi_private.desk_tool_receipts_v1 r where r.id=p_source_id;
 if not found or receipt.source_id is distinct from receipt.id
  or receipt.job_id is distinct from p_job_id or receipt.worker_id is distinct from p_worker_id
  or receipt.case_id is distinct from case_row.id
  or receipt.workspace_id is distinct from case_row.workspace_id
  or receipt.expected_revision is distinct from case_row.revision
  or receipt.membership_sha256 is distinct from subject.membership_sha256
  or receipt.observation_sha256 is distinct from subject.observation_sha256
  or receipt.lease_expires_at is distinct from (c->>'leaseExpiresAt')::timestamptz
  or not coalesce(mizizi_private.desk_custody_receipt_current_v1(receipt,c),false)
  or not exists(select 1 from jsonb_array_elements(body->'deskToolReceipts') d
     where d->>'receiptId'=p_source_id::text
       and d->>'callSha256'=receipt.call_sha256
       and d->>'resultSha256'=receipt.result_sha256)
  or src->'modelDisclosed' is distinct from 'true'::jsonb
  or coalesce(src->>'payloadFingerprint','') !~ '^[a-f0-9]{64}$'
  or src->>'citation' is distinct from receipt.result_text::jsonb->'sources'->0->>'citation'
  or src->>'excerpt' is distinct from receipt.result_text::jsonb->'sources'->0->>'excerpt'
  or coalesce(src->>'excerpt','')='Visual derivative for examination; no textual claim is verified.'
  or src->>'citation' is null or src->>'excerpt' is null
  or mizizi_private.desk_custody_url_host_v1(split_part(src->>'citation','#',1)) is null
  or src->>'citation' !~ '^https://[a-z0-9.-]+/[A-Za-z0-9_./~%-]+(#[A-Za-z0-9_./~%-]+)?$'
  or src->>'citation' ~ '/[.]{1,2}(/|$)' or src->>'citation' ~* '%(2e|2f|5c|25|00)'
 then raise exception 'Current source and journal receipt custody denied' using errcode='42501';end if;

 -- One exact Artist-specific finding MUST already be in the immutable
 -- journal. A caller may not attach an arbitrary country or statement to
 -- real MIZIZI source receipts. No generic G2 Note field is implied.
 if jsonb_typeof(body->'findings') is distinct from 'array'
   or (select count(*) from jsonb_array_elements(body->'findings') finding
    where finding->>'evidenceKind'='artist_country_of_origin'
      and finding->>'statement'=p_note_text
      and finding->>'creditKey'=p_credit_key
      and finding->>'creditRole'=p_credit_role
      and finding->>'artistDisplay'=p_artist_display
      and finding->>'artistIdentitySha256'=p_artist_identity_sha256
      and finding->>'claimedOriginIso2' is not distinct from p_claimed_origin_iso2
      and finding->'sourceIds'=jsonb_build_array(p_source_id::text)
      and coalesce(finding->'consultationIds','[]'::jsonb)='[]'::jsonb
      and not(finding ? 'fieldKey' or finding ? 'noteKind'))<>1
 then raise exception 'Exact Artist-origin finding absent from immutable MIZIZI pass'
   using errcode='42501';end if;

 -- MIZIZI must author a bounded original finding, not duplicate source text.
 if length(lower(regexp_replace(btrim(p_note_text),'[[:space:]]+',' ','g')))>=80
  and strpos(lower(regexp_replace(btrim(src->>'excerpt'),'[[:space:]]+',' ','g')),
    lower(regexp_replace(btrim(p_note_text),'[[:space:]]+',' ','g')))>0
 then raise exception 'Machine source text copied verbatim' using errcode='42501';end if;

 n.note_id:=gen_random_uuid();n.case_id:=case_row.id;n.workspace_id:=case_row.workspace_id;
 n.expected_revision:=case_row.revision;n.membership_sha256:=subject.membership_sha256;
 n.observation_sha256:=subject.observation_sha256;
 n.credit_key:=p_credit_key;n.credit_role:=p_credit_role;n.artist_display:=p_artist_display;
 n.artist_identity_sha256:=p_artist_identity_sha256;n.claimed_origin_iso2:=p_claimed_origin_iso2;
 n.consultation_method:='autonomous_authorized_consultation';
 n.source_locator:=src->>'citation';n.source_payload_sha256:=src->>'payloadFingerprint';
 n.note_text:=p_note_text;n.observed_at:=(src->>'observedAt')::timestamptz;
 n.author_id:=null;n.author_job_id:=p_job_id;n.author_worker_id:=p_worker_id;
 n.origin_pass_fingerprint:=p_pass_fingerprint;n.origin_source_id:=p_source_id;
 n.recorded_at:=clock_timestamp();
 if n.observed_at is null or not isfinite(n.observed_at)
  or n.observed_at>n.recorded_at
 then raise exception 'Machine source observation time invalid' using errcode='42501';end if;
 n.note_sha256:=encode(sha256(convert_to(jsonb_build_array(
  n.case_id,n.workspace_id,n.expected_revision,n.membership_sha256,n.observation_sha256,
  n.credit_key,n.credit_role,n.artist_display,n.artist_identity_sha256,n.claimed_origin_iso2,
  n.consultation_method,n.source_locator,n.source_payload_sha256,n.note_text,
  to_char(n.observed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  n.author_job_id,n.author_worker_id,n.origin_pass_fingerprint,n.origin_source_id
 )::text,'UTF8')),'hex');
 insert into mizizi_private.chart_artist_origin_notes_v1 select (n).*;
 return jsonb_build_object('contract','charts2.g3.artist_origin_worker_note.v1',
  'noteId',n.note_id,'noteSha256',n.note_sha256,'caseId',n.case_id,
  'creditKey',n.credit_key,'researcherKind','mizizi_worker',
  'researchJobId',n.author_job_id,'researchWorkerId',n.author_worker_id,
  'researchPassFingerprint',n.origin_pass_fingerprint,'sourceId',n.origin_source_id,
  'founderReviewRequired',true,'founderReviewCompleted',false,
  'registryWrites',0,'chartEligibilityChanged',false,'canPublish',false);
end $g3_mizizi_note$;

-- Preserve the sole existing per-credit signed review/revision authority.
-- The human-review SQL #318 already permits machine note author_id=NULL,
-- because it denies only author_id equal to the signed reviewer.
-- Private readback adds the real worker provenance; legacy human fields remain.
create or replace function public.admin_mizizi_read_chart_artist_origin_v1(
 p_case_id uuid,p_expected_revision integer
) returns jsonb language plpgsql security definer set search_path=pg_catalog as $g3_read$
declare actor uuid;c mizizi_private.cases%rowtype;s mizizi_private.chart_candidate_subjects_v1%rowtype;
 out_reviews jsonb;out_notes jsonb;
begin
 actor:=mizizi_private.assert_headquarters_operator_v1('steward');
 if not coalesce(public.current_user_has_capability('manage_charts'),false)
 then raise exception 'Charts steward required' using errcode='42501';end if;
 select * into c from mizizi_private.cases where id=p_case_id;
 if not found or c.revision<>p_expected_revision then
  raise exception 'Artist origin case/revision not current' using errcode='PT409';end if;
 perform mizizi_private.assert_chart_candidate_research_actor_v1(c.workspace_id,actor);
 perform mizizi_private.selected_g1_research_case_v2(c.id,c.workspace_id);
 select * into strict s from mizizi_private.chart_candidate_subjects_v1
 where case_id=c.id and workspace_id=c.workspace_id;
 select coalesce(jsonb_agg(jsonb_build_object(
  'creditKey',v.credit_key,'reviewRevision',v.review_revision,
  'artistDisplay',v.artist_display,'creditRole',v.credit_role,
  'artistIdentitySha256',v.artist_identity_sha256,'disposition',v.disposition,
  'originIso2',v.origin_iso2,'noteIds',v.note_ids,'reviewerId',v.reviewer_id,
  'reviewRef',v.review_ref,'reviewNote',v.review_note,'recordedAt',v.recorded_at)
  order by v.credit_key),'[]'::jsonb) into out_reviews
 from (select distinct on (credit_key) *
       from mizizi_private.chart_artist_origin_reviews_v1
       where case_id=c.id and expected_case_revision=c.revision
       order by credit_key,review_revision desc) v;
 select coalesce(jsonb_agg(jsonb_build_object(
  'noteId',n.note_id,'caseId',n.case_id,'creditKey',n.credit_key,
  'creditRole',n.credit_role,'artistDisplay',n.artist_display,
  'artistIdentitySha256',n.artist_identity_sha256,'claimedOriginIso2',n.claimed_origin_iso2,
  'consultationMethod',n.consultation_method,'sourceLocator',n.source_locator,
  'sourcePayloadSha256',n.source_payload_sha256,'originalNote',n.note_text,
  'noteSha256',n.note_sha256,'observedAt',n.observed_at,'authorId',n.author_id,
  'authorJobId',n.author_job_id,'authorWorkerId',n.author_worker_id,
  'originPassFingerprint',n.origin_pass_fingerprint,'originSourceId',n.origin_source_id)
  order by n.credit_key,n.recorded_at),'[]'::jsonb) into out_notes
 from mizizi_private.chart_artist_origin_notes_v1 n
 where n.case_id=c.id and n.expected_revision=c.revision
   and n.membership_sha256=s.membership_sha256 and n.observation_sha256=s.observation_sha256;
 return jsonb_build_object('contract','charts2.g3.artist_origin_private_readback.v1',
  'caseId',c.id,'workspaceId',c.workspace_id,'expectedRevision',c.revision,
  'membershipSha256',s.membership_sha256,'observationSha256',s.observation_sha256,
  'originPolicy','informational_non_blocking','notes',out_notes,'reviews',out_reviews,
  'registryWrites',0,'publicExposure',false);
end $g3_read$;

-- Retain the ONE signed per-credit review history; MIZIZI source anchors
-- are stripped only for host comparison, NOT for original source custody.
create or replace function public.admin_mizizi_review_chart_artist_origin_v1(
 p_case_id uuid,p_expected_revision integer,p_credit_key text,p_expected_review_revision integer,
 p_note_ids uuid[],p_disposition text,p_origin_iso2 text,p_review_ref text,
 p_review_note text,p_acknowledgement text
) returns jsonb language plpgsql security definer set search_path=pg_catalog as $g3_review$
declare actor uuid;c mizizi_private.cases%rowtype;
 s mizizi_private.chart_candidate_subjects_v1%rowtype;
 n mizizi_private.chart_artist_origin_notes_v1%rowtype;
 first_note mizizi_private.chart_artist_origin_notes_v1%rowtype;
 previous_revision integer;seen_count integer:=0;matching_count integer:=0;
 different_count integer:=0;distinct_codes integer:=0;distinct_hosts integer:=0;
 credit_text text;v_review mizizi_private.chart_artist_origin_reviews_v1%rowtype;
begin
 actor:=mizizi_private.assert_headquarters_operator_v1('steward');
 if not coalesce(public.current_user_has_capability('manage_charts'),false)
 then raise exception 'Charts steward required' using errcode='42501';end if;
 if p_case_id is null or p_expected_revision is null or p_expected_revision<1
  or coalesce(p_credit_key,'') !~ '^[a-f0-9]{64}$'
  or p_expected_review_revision is null or p_expected_review_revision<0
  or p_note_ids is null or cardinality(p_note_ids) not between 1 and 8
  or array_position(p_note_ids,null) is not null
  or (select count(distinct id) from unnest(p_note_ids) id)<>cardinality(p_note_ids)
  or coalesce(p_disposition,'') not in ('supported','conflicted','unknown')
  or (p_disposition='supported' and
      (p_origin_iso2 is null or p_origin_iso2 !~ '^[A-Z]{2}$' or not platform_private.registry_is_valid_iso2(p_origin_iso2)))
  or (p_disposition<>'supported' and p_origin_iso2 is not null)
  or p_review_ref is null or length(p_review_ref) not between 8 and 500
  or btrim(p_review_ref)<>p_review_ref or p_review_ref ~ '[[:cntrl:]]'
  or p_review_note is null or length(p_review_note) not between 40 and 1000
  or btrim(p_review_note)<>p_review_note or p_review_note ~ '[[:cntrl:]]'
  or p_acknowledgement is distinct from
    'I independently checked this Artist credit, origin evidence, source permissions and exact notes; I did not author these notes and I authorize no Registry changes.'
 then raise exception 'Invalid independent Artist-origin review' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('g3-artist-origin:'||p_case_id::text||':'||p_credit_key,0));
 select * into c from mizizi_private.cases where id=p_case_id for update;
 if not found or c.revision<>p_expected_revision or c.case_state<>'in_progress'
  or c.current_stage<>'research' or c.claim_family_key<>'charts2_recording_investigation_v1'
 then raise exception 'Selected case revision is not current' using errcode='42501';end if;
 perform mizizi_private.assert_chart_candidate_research_actor_v1(c.workspace_id,actor);
 perform mizizi_private.selected_g1_research_case_v2(c.id,c.workspace_id);
 select * into strict s from mizizi_private.chart_candidate_subjects_v1
 where case_id=c.id and workspace_id=c.workspace_id;
 select coalesce(max(review_revision),0) into previous_revision
 from mizizi_private.chart_artist_origin_reviews_v1
 where case_id=c.id and credit_key=p_credit_key;
 if previous_revision<>p_expected_review_revision
 then raise exception 'Artist-origin review revision conflict' using errcode='PT409';end if;
 for n in select * from mizizi_private.chart_artist_origin_notes_v1 where note_id=any(p_note_ids) loop
  if n.case_id<>c.id or n.workspace_id<>c.workspace_id or n.credit_key<>p_credit_key
   or n.expected_revision<>c.revision or n.membership_sha256<>s.membership_sha256
   or n.observation_sha256<>s.observation_sha256 or n.author_id=actor
  then raise exception 'Artist-origin source or reviewer separation denied' using errcode='42501';end if;
  seen_count:=seen_count+1;
  if seen_count=1 then first_note:=n;
  elsif n.credit_role is distinct from first_note.credit_role
    or n.artist_identity_sha256 is distinct from first_note.artist_identity_sha256
    or n.artist_display is distinct from first_note.artist_display
  then raise exception 'Mixed Artist credits cannot be reviewed as one subject' using errcode='42501';end if;
  if n.claimed_origin_iso2 is not null then
   if not platform_private.registry_is_valid_iso2(n.claimed_origin_iso2)
   then raise exception 'Invalid source country code' using errcode='22023';end if;
   if n.claimed_origin_iso2=p_origin_iso2 then matching_count:=matching_count+1;
   else different_count:=different_count+1;end if;
  end if;
 end loop;
 if seen_count<>cardinality(p_note_ids) then
  raise exception 'Missing exact Artist-origin source note' using errcode='42501';end if;
 if (first_note.artist_identity_sha256 is null or first_note.credit_role='unresolved')
   and (p_disposition<>'unknown' or p_origin_iso2 is not null)
 then raise exception 'Unresolved Artist identity cannot receive a country code' using errcode='42501';end if;
 select count(distinct origin_source.claimed_origin_iso2),count(distinct mizizi_private.desk_custody_url_host_v1(split_part(origin_source.source_locator,'#',1)))
 into distinct_codes,distinct_hosts
 from mizizi_private.chart_artist_origin_notes_v1 origin_source
 where origin_source.note_id=any(p_note_ids) and origin_source.claimed_origin_iso2 is not null;
 if (p_disposition='supported' and (matching_count<1 or different_count>0))
  or (p_disposition='conflicted' and (distinct_codes<2 or distinct_hosts<2))
  or (p_disposition='unknown' and distinct_codes>=2)
 then raise exception 'Origin disposition not supported by source note set' using errcode='42501';end if;
 v_review.case_id:=c.id;v_review.workspace_id:=c.workspace_id;
 v_review.credit_key:=p_credit_key;v_review.review_revision:=previous_revision+1;
 v_review.expected_case_revision:=c.revision;
 v_review.membership_sha256:=s.membership_sha256;
 v_review.observation_sha256:=s.observation_sha256;
 v_review.artist_identity_sha256:=first_note.artist_identity_sha256;
 v_review.credit_role:=first_note.credit_role;v_review.artist_display:=first_note.artist_display;
 v_review.note_ids:=p_note_ids;v_review.disposition:=p_disposition;
 v_review.origin_iso2:=p_origin_iso2;v_review.reviewer_id:=actor;
 v_review.review_ref:=p_review_ref;v_review.review_note:=p_review_note;
 v_review.recorded_at:=clock_timestamp();
 insert into mizizi_private.chart_artist_origin_reviews_v1 select (v_review).*;
 return jsonb_build_object('contract','charts2.g3.artist_origin_review.v1',
  'caseId',c.id,'creditKey',p_credit_key,'reviewRevision',v_review.review_revision,
  'disposition',p_disposition,'originIso2',p_origin_iso2,
  'reviewerId',actor,'registryWrites',0,'chartEligibilityChanged',false);
end $g3_review$;

revoke all on function public.mizizi_persist_chart_artist_origin_worker_note_v1(
 uuid,text,uuid,text,uuid,text,text,text,text,text,text)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function public.mizizi_persist_chart_artist_origin_worker_note_v1(
 uuid,text,uuid,text,uuid,text,text,text,text,text,text) to service_role;

do $g3_machine_postflight$
begin
 if not exists(select 1 from pg_attribute where attrelid='mizizi_private.chart_artist_origin_notes_v1'::regclass
  and attname='author_job_id' and attnum>0 and not attisdropped)
  or has_function_privilege('anon','public.mizizi_persist_chart_artist_origin_worker_note_v1(uuid,text,uuid,text,uuid,text,text,text,text,text,text)','EXECUTE')
  or has_function_privilege('authenticated','public.mizizi_persist_chart_artist_origin_worker_note_v1(uuid,text,uuid,text,uuid,text,text,text,text,text,text)','EXECUTE')
  or not has_function_privilege('service_role','public.mizizi_persist_chart_artist_origin_worker_note_v1(uuid,text,uuid,text,uuid,text,text,text,text,text,text)','EXECUTE')
  or position('desk_custody_receipt_current_v1' in lower(pg_get_functiondef(
    'public.mizizi_persist_chart_artist_origin_worker_note_v1(uuid,text,uuid,text,uuid,text,text,text,text,text,text)'::regprocedure)))=0
 then raise exception 'STOP_G3_MIZIZI_WORKER_REVIEW_POSTFLIGHT' using errcode='42501';end if;
end $g3_machine_postflight$;
commit;
