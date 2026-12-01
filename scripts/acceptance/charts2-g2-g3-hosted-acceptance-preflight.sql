-- WAKILISHA G2 / G3 hosted acceptance preflight, revised 1 December 2026.
-- READ ONLY. One SELECT statement, with custody and active-lease inventory.
-- Intended ONLY for the authorized Supabase hosted Preview.
-- This is a diagnosis, not approval to migrate, deploy, research, spend, or publish.
-- Never call this proof of clean hosted migration replay or source permissions.
-- The report exports no Note text, source contents, private URLs, or actor IDs.
-- Exact pass references, named object presence and worker-writer ACL flags
-- are diagnostics, not proof of equivalent migration definitions, current
-- source-use authority, real Artist evidence or signed review.

with
migration_history as (
  select count(*)::integer as migration_count,
         max(version)::text as migration_head,
         (count(*) filter(where version='20261130130341')>0) as migration_315_recorded,
         (count(*) filter(where version='20261130155124')>0) as migration_316_recorded
  from supabase_migrations.schema_migrations
),
-- A hot-repaired Preview can carry future objects without their canonical
-- migration history. Presence is NOT a check of migration-definition equality.
g2_unrecorded_object_drift as (
  select
    (not m.migration_315_recorded and
     to_regprocedure('public.admin_mizizi_owner_attest_factual_note_v1(uuid,text,integer,text,text)') is not null)
       as unrecorded_315_owner_attestation_writer,
    (not m.migration_316_recorded and
     to_regclass('mizizi_private.chart_zero_model_worker_grants_v1') is not null)
       as unrecorded_316_zero_model_grant_table
  from migration_history m
),
g3_schema as (
  select
    (to_regclass('mizizi_private.chart_artist_origin_notes_v1') is not null) as notes_present,
    (to_regclass('mizizi_private.chart_artist_origin_reviews_v1') is not null) as reviews_present,
    (to_regprocedure('public.mizizi_persist_chart_artist_origin_worker_note_v1(uuid,text,uuid,text,uuid,text,text,text,text,text,text)') is not null) as mizizi_machine_note_writer_present,
    coalesce(has_function_privilege('service_role',to_regprocedure('public.mizizi_persist_chart_artist_origin_worker_note_v1(uuid,text,uuid,text,uuid,text,text,text,text,text,text)'),'EXECUTE'),false) as machine_note_service_role_execute_granted,
    ((to_regprocedure('public.mizizi_persist_chart_artist_origin_worker_note_v1(uuid,text,uuid,text,uuid,text,text,text,text,text,text)') is not null)
      and not coalesce(has_function_privilege('anon',to_regprocedure('public.mizizi_persist_chart_artist_origin_worker_note_v1(uuid,text,uuid,text,uuid,text,text,text,text,text,text)'),'EXECUTE'),false)
      and not coalesce(has_function_privilege('authenticated',to_regprocedure('public.mizizi_persist_chart_artist_origin_worker_note_v1(uuid,text,uuid,text,uuid,text,text,text,text,text,text)'),'EXECUTE'),false)) as machine_note_anon_authenticated_execute_denied,
    (to_regprocedure('public.admin_mizizi_submit_chart_artist_origin_note_v1(uuid,uuid,integer,text,text,text,text,text,text,text,text,text,timestamptz,text)') is not null) as steward_note_writer_present,
    (to_regprocedure('public.admin_mizizi_review_chart_artist_origin_v1(uuid,integer,text,integer,uuid[],text,text,text,text,text)') is not null) as independent_review_rpc_present,
    (to_regprocedure('public.admin_mizizi_read_chart_artist_origin_v1(uuid,integer)') is not null) as steward_private_readback_present
),
-- Effective Desk custody is the LATEST revision PER workspace/host, not
-- any historically enabled version. The canonical live predicate also
-- requires metadata retention and external model processing permission.
-- These counts NEVER prove authorization for a particular case or Artist.
latest_desk_source_policies as (
  select distinct on (workspace_id,host) p.*
  from mizizi_private.desk_custody_policy_versions_v1 p
  order by workspace_id,host,revision desc
),
desk_source_custody_summary as (
  select
    (select count(*)::integer from mizizi_private.desk_custody_policy_versions_v1) as historical_policy_versions,
    count(*)::integer as latest_host_policies,
    (count(*) filter(where p.valid_until<=clock_timestamp()))::integer as expired_latest_host_policies,
    (count(*) filter(where mizizi_private.desk_custody_policy_live_v1(p)))::integer as effective_live_desk_host_policies,
    (select count(*)::integer from mizizi_private.desk_tool_receipts_v1) as desk_source_receipt_count
  from latest_desk_source_policies p
),
chart_worker_summary as (
  select count(*)::integer as chart_research_jobs,
         (count(*) filter(where j.status='running'
           and j.locked_by like 'mizizi-chart:%'
           and j.lease_expires_at>clock_timestamp()))::integer as active_chart_worker_leases
  from platform_private.jobs j
  join mizizi_private.cases c on c.id=j.resource_id
  where j.command_type='mizizi.case_research_v1'
    and c.claim_family_key='charts2_recording_investigation_v1'
),
chart_credit_inventory as (
  select
    (select count(*)::integer from mizizi_private.chart_candidate_subjects_v1) as candidate_case_count,
    (select count(*)::integer
     from mizizi_private.case_observations o
     join mizizi_private.cases c on c.id=o.case_id and c.workspace_id=o.workspace_id
     where c.claim_family_key='charts2_recording_investigation_v1') as case_observation_count,
    false as independent_artist_credit_attestation_proven
),
research_pass_summary as (
  select count(*)::integer as chart_research_passes,
         (count(*) filter (
           where case when jsonb_typeof(p.body_text::jsonb->'sourceReceipts') = 'array'
             then jsonb_array_length(p.body_text::jsonb->'sourceReceipts') > 0
             else false end
         ))::integer as source_receipt_passes,
         (count(*) filter (
           where case when jsonb_typeof(p.body_text::jsonb->'findings') = 'array'
             then jsonb_array_length(p.body_text::jsonb->'findings') > 0
             else false end
         ))::integer as finding_passes
  from mizizi_private.research_passes p
  join mizizi_private.cases c on c.id=p.case_id and c.workspace_id=p.workspace_id
  where c.claim_family_key='charts2_recording_investigation_v1'
),
latest_note_review as (
  select distinct on (note_id)
    note_id, revision, reviewer_id, note_sha256, decision, valid_until
  from mizizi_private.desk_factual_note_reviews_v1
  order by note_id, revision desc
),
-- A populated origin_pass_fingerprint and author_job_id are only
-- structural claims, and they belong to machine-authored Notes ONLY.
-- Exact pass custody requires a real immutable pass row
-- in the SAME job, case and workspace, and current case/subject digests.
-- A sourced pass further requires a nonempty journaled sourceReceipts array.
-- Neither test independently proves legal source rights or signed authorship.
note_pass_reference as (
  select n.note_id,
    exists(
      select 1
      from mizizi_private.research_passes p
      join mizizi_private.cases c
        on c.id=p.case_id and c.workspace_id=p.workspace_id
      join mizizi_private.chart_candidate_subjects_v1 s
        on s.case_id=p.case_id and s.workspace_id=p.workspace_id
      where p.case_id=n.case_id and p.workspace_id=n.workspace_id
        and p.job_id=n.author_job_id
        and p.fingerprint=n.origin_pass_fingerprint
        and p.recorded_at<=n.recorded_at
        and n.expected_revision=c.revision
        and n.membership_sha256=s.membership_sha256
        and n.observation_sha256=s.observation_sha256
        and p.body_text::jsonb->>'caseId'=n.case_id::text
        and p.body_text::jsonb->>'workspaceId'=n.workspace_id::text
    ) as exact_immutable_pass_reference,
    exists(
      select 1
      from mizizi_private.research_passes p
      join mizizi_private.cases c
        on c.id=p.case_id and c.workspace_id=p.workspace_id
      join mizizi_private.chart_candidate_subjects_v1 s
        on s.case_id=p.case_id and s.workspace_id=p.workspace_id
      where p.case_id=n.case_id and p.workspace_id=n.workspace_id
        and p.job_id=n.author_job_id
        and p.fingerprint=n.origin_pass_fingerprint
        and p.recorded_at<=n.recorded_at
        and n.expected_revision=c.revision
        and n.membership_sha256=s.membership_sha256
        and n.observation_sha256=s.observation_sha256
        and p.body_text::jsonb->>'caseId'=n.case_id::text
        and p.body_text::jsonb->>'workspaceId'=n.workspace_id::text
        and case when jsonb_typeof(p.body_text::jsonb->'sourceReceipts')='array'
          then jsonb_array_length(p.body_text::jsonb->'sourceReceipts')>0
          else false end
    ) as exact_sourced_pass_reference
  from mizizi_private.desk_factual_notes_v1 n
),
-- A journal with some sources is not necessarily the source of this Note.
-- Verify the exact finding index and cited Desk receipt identities, including
-- immutable call/result digests. This remains a historical SHAPE and linkage
-- diagnostic: it does NOT reauthorize expired receipt custody or source use.
note_cited_receipt_lineage as (
  select n.note_id,
    exists (
      select 1
      from mizizi_private.research_passes p
      cross join lateral (select p.body_text::jsonb as body) pass
      cross join lateral (select pass.body->'findings'->n.origin_claim_index as claim) finding
      where p.case_id=n.case_id and p.workspace_id=n.workspace_id
        and p.job_id=n.author_job_id
        and p.fingerprint=n.origin_pass_fingerprint
        and encode(sha256(convert_to(p.body_text,'UTF8')),'hex')=p.fingerprint
        and n.author_job_id is not null and n.author_worker_id is not null
        and n.origin_claim_index is not null and n.origin_claim_index>=0
        and jsonb_typeof(finding.claim)='object'
        and finding.claim->>'statement'=n.note_text
        and finding.claim->>'fieldKey'=n.field_key
        and finding.claim->>'noteKind'=n.note_kind
        and jsonb_typeof(finding.claim->'sourceIds')='array'
        and jsonb_typeof(finding.claim->'consultationIds')='array'
        and case when jsonb_typeof(finding.claim->'sourceIds')='array'
          then jsonb_array_length(finding.claim->'sourceIds')>0 else false end
        and (finding.claim->'sourceIds'||finding.claim->'consultationIds')=to_jsonb(n.source_receipt_ids)
        and n.note_sha256=encode(sha256(convert_to(jsonb_build_array(
          n.case_id,n.workspace_id,n.expected_revision,n.membership_sha256,
          n.observation_sha256,n.author_job_id,n.author_worker_id,
          n.origin_pass_fingerprint,n.origin_claim_index,n.source_receipt_ids,
          n.field_key,n.note_kind,n.consultation_method,n.source_locator,
          n.note_text)::text,'UTF8')),'hex')
        and not exists (
          select 1 from jsonb_array_elements_text(
            case when jsonb_typeof(finding.claim->'sourceIds')='array'
              then finding.claim->'sourceIds' else '[]'::jsonb end
          ) as cited(receipt_id)
          where not exists (
            select 1 from mizizi_private.desk_tool_receipts_v1 r
            where r.id::text=cited.receipt_id
              and r.source_id=r.id
              and r.job_id=n.author_job_id
              and r.case_id=n.case_id and r.workspace_id=n.workspace_id
              and r.expected_revision=n.expected_revision
              and r.worker_id=n.author_worker_id
              and r.membership_sha256=n.membership_sha256
              and r.observation_sha256=n.observation_sha256
              and exists (
                select 1 from jsonb_array_elements(
                  case when jsonb_typeof(pass.body->'deskToolReceipts')='array'
                    then pass.body->'deskToolReceipts' else '[]'::jsonb end
                ) d
                where d->>'receiptId'=r.id::text
                  and d->>'callSha256'=r.call_sha256
                  and d->>'resultSha256'=r.result_sha256
              )
              and exists (
                select 1 from jsonb_array_elements(
                  case when jsonb_typeof(pass.body->'sourceReceipts')='array'
                    then pass.body->'sourceReceipts' else '[]'::jsonb end
                ) src
                where src->>'sourceId'=r.id::text
                  and src->'modelDisclosed'='true'::jsonb
                  and src->>'citation'=r.result_text::jsonb->'sources'->0->>'citation'
                  and src->>'excerpt'=r.result_text::jsonb->'sources'->0->>'excerpt'
              )
          )
        )
    ) as exact_original_note_cited_receipt_lineage
  from mizizi_private.desk_factual_notes_v1 n
),
note_review_summary as (
  select
    (select count(*)::integer from mizizi_private.desk_factual_notes_v1) as note_count,
    (select count(*)::integer from mizizi_private.desk_factual_note_reviews_v1) as review_event_count,
    -- The live G2 Note table enforces TWO DISJOINT authorship lanes:
    -- human-authored => author_id IS NOT NULL and NO author_job_id/pass;
    -- machine-authored => author_id IS NULL and job/pass must exist.
    -- Combining human author/reviewer separation with machine job/pass
    -- bindings is impossible by database CHECK, so v5's combined metrics
    -- have been REMOVED, not relabeled as verified admissions.
    (count(*) filter (where n.author_id is not null))::integer as human_authored_notes,
    (count(*) filter (where n.author_id is null))::integer as machine_authored_notes,
    (count(*) filter (where n.author_id is not null
      and r.decision='admitted'
      and r.valid_until>clock_timestamp()
      and r.reviewer_id<>n.author_id
      and r.note_sha256=n.note_sha256))::integer as independent_current_admissions,
    -- Worker lane: historical immutable storage linkage ONLY.
    -- Does not recheck current lease, grants, rights, source use, or
    -- signed independent human review of a particular machine Note.
    (count(*) filter (where n.author_id is null
      and b.exact_immutable_pass_reference))::integer as machine_exact_pass_reference_notes,
    (count(*) filter (where n.author_id is null
      and b.exact_sourced_pass_reference))::integer as machine_exact_sourced_pass_reference_notes,
    (count(*) filter (where n.author_id is null
      and b.exact_sourced_pass_reference
      and cited.exact_original_note_cited_receipt_lineage))::integer as machine_exact_note_cited_receipt_lineage_notes
  from mizizi_private.desk_factual_notes_v1 n
  left join latest_note_review r on r.note_id=n.note_id
  left join note_pass_reference b on b.note_id=n.note_id
  left join note_cited_receipt_lineage cited on cited.note_id=n.note_id
),
shortlist as (
  select chart_program_id, primary_count, reserve_count,
         max_distinct_research_subjects, research_authorized,
         approved_spend_usd, approved_provider_calls
  from mizizi_private.charts2_research_shortlist_manifests_v1
  where chart_program_id='top100'
  order by confirmed_at desc
  limit 1
)
select jsonb_build_object(
 'report', 'wakilisha.g2_g3.hosted_acceptance_read_only.v8',
 'migration', jsonb_build_object(
   'observed_count',m.migration_count,
   'observed_head',m.migration_head,
   'matches_319_count_and_head_only', m.migration_count=319 and m.migration_head='20261201070201',
   'unrecorded_315_owner_attestation_writer', d.unrecorded_315_owner_attestation_writer,
   'unrecorded_316_zero_model_grant_table', d.unrecorded_316_zero_model_grant_table,
   'named_g2_objects_outside_migration_history_detected',
      (d.unrecorded_315_owner_attestation_writer or d.unrecorded_316_zero_model_grant_table),
   'clean_migration_replay_proven', false
 ),
 'g3_custody',to_jsonb(g),
 'desk_source_custody',to_jsonb(source_rights),
 'chart_worker_leases',to_jsonb(workers),
 'artist_credit_inventory',to_jsonb(credits),
 'g2_journal',to_jsonb(p),
 'g2_review',to_jsonb(n),
 'g1_authority', (select to_jsonb(s) from shortlist s),
 'hosted_g3_live_acceptance_proven',false
) as acceptance_preflight
from migration_history m cross join g2_unrecorded_object_drift d cross join g3_schema g
cross join desk_source_custody_summary source_rights
cross join chart_worker_summary workers
cross join chart_credit_inventory credits
cross join research_pass_summary p cross join note_review_summary n;
