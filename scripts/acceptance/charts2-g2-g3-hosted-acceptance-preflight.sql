-- WAKILISHA G2 / G3 live acceptance preflight, revised 30 November 2026.
-- READ ONLY. One SELECT statement, with all five gates in one result.
-- Intended ONLY for the authorized Supabase hosted Preview.
-- This is a diagnosis, not approval to migrate, deploy, research, spend, or publish.
-- Never call this proof of clean hosted migration replay or source permissions.
-- The report exports no Note text, source contents, private URLs, or actor IDs.

with
migration_history as (
  select count(*)::integer as migration_count,
         max(version)::text as migration_head
  from supabase_migrations.schema_migrations
),
g3_schema as (
  select
    (to_regclass('mizizi_private.chart_artist_origin_notes_v1') is not null) as notes_present,
    (to_regclass('mizizi_private.chart_artist_origin_reviews_v1') is not null) as reviews_present,
    (to_regprocedure('public.admin_mizizi_submit_chart_artist_origin_note_v1(uuid,uuid,integer,text,text,text,text,text,text,text,text,text,timestamptz,text)') is not null) as steward_note_writer_present,
    (to_regprocedure('public.admin_mizizi_review_chart_artist_origin_v1(uuid,integer,text,integer,uuid[],text,text,text,text,text)') is not null) as independent_review_rpc_present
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
note_review_summary as (
  select
    (select count(*)::integer from mizizi_private.desk_factual_notes_v1) as note_count,
    (select count(*)::integer from mizizi_private.desk_factual_note_reviews_v1) as review_event_count,
    (count(*) filter (where r.decision='admitted'
      and r.valid_until>clock_timestamp()
      and r.reviewer_id<>n.author_id
      and r.note_sha256=n.note_sha256))::integer as independent_current_admissions,
    (count(*) filter (where r.decision='admitted'
      and r.valid_until>clock_timestamp()
      and r.reviewer_id<>n.author_id
      and r.note_sha256=n.note_sha256
      and n.origin_pass_fingerprint is not null
      and n.author_job_id is not null))::integer as independent_job_bound_admissions
  from mizizi_private.desk_factual_notes_v1 n
  left join latest_note_review r on r.note_id=n.note_id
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
 'report', 'wakilisha.g2_g3.hosted_acceptance_read_only.v2',
 'migration', jsonb_build_object(
   'observed_count',m.migration_count,
   'observed_head',m.migration_head,
   'matches_318_count_and_head_only', m.migration_count=318 and m.migration_head='20261130180823',
   'clean_migration_replay_proven', false
 ),
 'g3_custody',to_jsonb(g),
 'g2_journal',to_jsonb(p),
 'g2_review',to_jsonb(n),
 'g1_authority', (select to_jsonb(s) from shortlist s),
 'hosted_g3_live_acceptance_proven',false
) as acceptance_preflight
from migration_history m cross join g3_schema g
cross join research_pass_summary p cross join note_review_summary n;
