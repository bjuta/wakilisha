-- CLI-minted filename authority: pinned Supabase CLI 2.107.0, GitHub Actions run #46424568175,
-- WK_G2_OWNER_CLI_MINTED_PATH=supabase/migrations/20261130130341_mizizi_g2_owner_attested_review.sql.
-- Candidate only: no Production deployment or G2 research-job authorization.
-- CLI-minted forward migration candidate; deployment requires independent replay proof.
-- disposable 315-migration replay, SQL/JWT/regression proof and reviewed promotion.
-- Preview already contains the owner-attest hot repair. Production is untouched.
-- Owner attestation is not independent review, verified identity, model consent or publication.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '180s';
do $preimage$
begin
 if to_regclass('mizizi_private.desk_factual_notes_v1') is null
 or to_regclass('mizizi_private.desk_factual_note_reviews_v1') is null
 or to_regprocedure('public.admin_mizizi_review_factual_note_v1(uuid,text,integer,text,boolean,text,timestamptz,text)') is null
 or to_regprocedure('mizizi_private.desk_custody_context_v1(jsonb)') is null
 or to_regprocedure('public.mizizi_read_desk_factual_notes_v1(jsonb,uuid[])') is null
 or to_regprocedure('public.mizizi_read_desk_owner_attestation_v1(jsonb)') is not null
 then raise exception 'STOP_G2_OWNER_ATTESTATION_PREIMAGE' using errcode='55000';end if;
 if not exists(select 1 from pg_constraint c
  where c.conrelid='mizizi_private.desk_factual_note_reviews_v1'::regclass
   and c.conname='desk_factual_note_reviews_v1_decision_check'
   and position('admitted' in pg_get_constraintdef(c.oid))>0
   and position('revoked' in pg_get_constraintdef(c.oid))>0
 ) then raise exception 'STOP_G2_OWNER_ATTESTATION_DECISION_CONSTRAINT' using errcode='55000';end if;
end $preimage$;
alter table mizizi_private.desk_factual_note_reviews_v1
 drop constraint desk_factual_note_reviews_v1_decision_check,
 add constraint desk_factual_note_reviews_v1_decision_check
 check (decision in ('admitted','revoked','owner_attested'));

-- Existing independent-review RPC stays completely unchanged.
-- A new, exact-case human attestation action is separate and non-model.
create or replace function public.admin_mizizi_owner_attest_factual_note_v1(
 p_note_id uuid,p_note_sha256 text,p_expected_review_revision integer,
 p_action text,p_acknowledgement text
) returns jsonb language plpgsql security definer set search_path=pg_catalog
as $owner$
declare actor uuid;n mizizi_private.desk_factual_notes_v1;
 c mizizi_private.cases%rowtype;
 prev mizizi_private.desk_factual_note_reviews_v1;
 d mizizi_private.desk_factual_note_reviews_v1;
begin
 actor:=mizizi_private.assert_headquarters_operator_v1('steward');
 if p_note_id is distinct from '24185703-1edc-401a-b076-a109b0730bc5'::uuid
 or p_note_sha256 is distinct from '68ce75e8ff235e256063db9c6e220fa7004b9804d8d09e0065d2a02a65846710'
 or p_action not in ('attest','revoke') or p_action is null
 or p_expected_review_revision not in (0,1) or p_expected_review_revision is null
 or p_acknowledgement is distinct from (case when p_action='attest' then
 'I personally rechecked the original first-party factual note I authored. This is owner attestation, not independent review, factual verification, publication or model-processing consent.'
 else 'I revoke my own owner-attested review of this exact original factual note.' end)
 then raise exception 'G2_OWNER_ATTESTATION_INVALID_REQUEST' using errcode='22023';end if;
 perform pg_advisory_xact_lock(214781521,61431);
 select * into n from mizizi_private.desk_factual_notes_v1 where note_id=p_note_id;
 if not found or n.note_sha256<>p_note_sha256
 or n.case_id<>'69e18345-e69b-43f8-a195-6121c013b1c4'::uuid
 or n.workspace_id<>'70555b3d-07b6-41a2-b1b9-7d88f9a5a3ea'::uuid
 or n.author_id is distinct from actor
 or actor is distinct from '4c7e2321-567b-4e0d-987c-38dd5917828f'::uuid
 then raise exception 'G2_OWNER_ATTESTATION_UNAUTHORIZED_NOTE' using errcode='42501';end if;
 perform mizizi_private.assert_chart_candidate_research_actor_v1(n.workspace_id,actor);
 select * into prev from mizizi_private.desk_factual_note_reviews_v1
 where note_id=n.note_id order by revision desc limit 1;
 if coalesce(prev.revision,0)<>p_expected_review_revision
 or (p_action='attest' and prev.revision is not null)
 or (p_action='revoke' and (prev.revision<>1 or prev.decision<>'owner_attested' or prev.reviewer_id<>actor))
 then raise exception 'G2_OWNER_ATTESTATION_REVIEW_CONFLICT' using errcode='PT409';end if;
 if p_action='attest' then
  select * into c from mizizi_private.cases where id=n.case_id and workspace_id=n.workspace_id for update;
  if not found or c.revision<>n.expected_revision or c.case_state<>'in_progress' or c.current_stage<>'research'
  then raise exception 'G2_OWNER_ATTESTATION_CASE_STALE' using errcode='PT409';end if;
  perform mizizi_private.assert_chart_candidate_current_v1(n.case_id,n.workspace_id,null);
 end if;
 d.note_id:=n.note_id;d.revision:=p_expected_review_revision+1;d.reviewer_id:=actor;
 d.note_sha256:=n.note_sha256;
 d.decision:=case when p_action='attest' then 'owner_attested' else 'revoked' end;
 d.model_processing_allowed:=false;
 d.review_ref:='owner-attested-g2:note:'||n.note_id::text;
 d.valid_until:=clock_timestamp()+interval '24 hours';
 d.recorded_at:=clock_timestamp();
 insert into mizizi_private.desk_factual_note_reviews_v1 select (d).*;
 return jsonb_build_object('contract','mizizi.g2.owner_attested_note_review.v1',
  'caseId',n.case_id,'noteId',n.note_id,'noteSha256',n.note_sha256,
  'reviewRevision',d.revision,'decision',d.decision,'authorId',n.author_id,
  'reviewerId',actor,'reviewMode','owner_attested','independent',false,
  'verified',false,'modelProcessingAllowed',false,'jobsDispatched',0,'canPublish',false);
end $owner$;
revoke all on function public.admin_mizizi_owner_attest_factual_note_v1(uuid,text,integer,text,text)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function public.admin_mizizi_owner_attest_factual_note_v1(uuid,text,integer,text,text) to authenticated;

-- A separate lease-bound *metadata only* readback. The original agent/model
-- note reader remains unchanged and must continue rejecting self-review.
create function public.mizizi_read_desk_owner_attestation_v1(p_scope jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog
as $readback$
declare c jsonb;n mizizi_private.desk_factual_notes_v1;
 d mizizi_private.desk_factual_note_reviews_v1;
 expiry timestamptz;
begin
 if coalesce(auth.role(),'')<>'service_role'
 then raise exception 'Service-role required' using errcode='42501';end if;
 perform pg_advisory_xact_lock(214781521,61431);
 c:=mizizi_private.desk_custody_context_v1(p_scope);
 if c is null or c->>'caseId' is distinct from '69e18345-e69b-43f8-a195-6121c013b1c4'
 or c->>'workspaceId' is distinct from '70555b3d-07b6-41a2-b1b9-7d88f9a5a3ea'
 then return null;end if;
 select * into n from mizizi_private.desk_factual_notes_v1
 where note_id='24185703-1edc-401a-b076-a109b0730bc5'::uuid
  and case_id=(c->>'caseId')::uuid and workspace_id=(c->>'workspaceId')::uuid
  and expected_revision=(c->>'expectedRevision')::integer
  and membership_sha256=c->>'membershipSha256'
  and observation_sha256=c->>'observationSha256'
  and note_sha256='68ce75e8ff235e256063db9c6e220fa7004b9804d8d09e0065d2a02a65846710'
  and author_id='4c7e2321-567b-4e0d-987c-38dd5917828f'::uuid
  and note_kind='direct_observation' and consultation_method='manual_first_party_consultation';
 if not found then return null;end if;
 select * into d from mizizi_private.desk_factual_note_reviews_v1
 where note_id=n.note_id order by revision desc limit 1;
 if not found or d.revision<>1 or d.decision<>'owner_attested'
 or d.note_sha256<>n.note_sha256 or d.reviewer_id<>n.author_id
 or d.model_processing_allowed<>false or d.valid_until<=clock_timestamp()
 then return null;end if;
 expiry:=least(d.valid_until,(c->>'leaseExpiresAt')::timestamptz);
 if expiry<=clock_timestamp() then return null;end if;
 return jsonb_build_object(
  'contract','mizizi.desk.owner_attestation_readback.v1','scope',p_scope,
  'caseId',n.case_id,'workspaceId',n.workspace_id,'expectedRevision',n.expected_revision,
  'membershipSha256',n.membership_sha256,'observationSha256',n.observation_sha256,
  'noteId',n.note_id,'noteSha256',n.note_sha256,'reviewRevision',d.revision,
  'authorId',n.author_id,'reviewerId',d.reviewer_id,'reviewMode','owner_attested',
  'independent',false,'verified',false,'modelUseEligible',false,
  'modelProcessingAllowed',false,'canPublish',false,'validUntil',expiry);
end $readback$;
revoke all on function public.mizizi_read_desk_owner_attestation_v1(jsonb)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function public.mizizi_read_desk_owner_attestation_v1(jsonb) to service_role;
commit;
