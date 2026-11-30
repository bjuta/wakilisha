-- Issue #1441 / PR #1451. Exact filename minted with Supabase CLI 2.107.0,
-- GitHub Actions #46474754415, 2026-11-30T17:34:50Z.
-- G3 Chart-only Artist origin factual-note custody, independent review and readback.
-- Source-country research is INFORMATIONAL, not chart eligibility, Registry intake,
-- a source-acquisition grant, a provider call, or publication authority.
-- This prospective migration requires accepted clean G2/316 head before promotion.
begin;
set local lock_timeout='5s';
set local statement_timeout='90s';

do $g3_preflight$ begin
 if current_user<>'postgres'
  or to_regclass('mizizi_private.chart_artist_origin_notes_v1') is not null
  or to_regclass('mizizi_private.chart_artist_origin_reviews_v1') is not null
  or to_regprocedure('mizizi_private.selected_g1_research_case_v2(uuid,uuid)') is null
  or to_regprocedure('mizizi_private.assert_chart_candidate_research_actor_v1(uuid,uuid)') is null
  or to_regprocedure('mizizi_private.assert_headquarters_operator_v1(text)') is null
  or to_regprocedure('mizizi_private.desk_custody_url_host_v1(text)') is null
  or to_regprocedure('platform_private.registry_is_valid_iso2(text)') is null
  or to_regprocedure('mizizi_private.guard_desk_resource_event_v1()') is null
  or to_regprocedure('public.admin_mizizi_submit_chart_artist_origin_note_v1(uuid,uuid,integer,text,text,text,text,text,text,text,text,text,timestamptz,text)') is not null
  or to_regprocedure('public.admin_mizizi_review_chart_artist_origin_v1(uuid,integer,text,integer,uuid[],text,text,text,text,text)') is not null
 then raise exception 'STOP_CHART_G3_ARTIST_ORIGIN_PREIMAGE' using errcode='55000';
 end if;
end $g3_preflight$;

create table mizizi_private.chart_artist_origin_notes_v1 (
 note_id uuid primary key,
 case_id uuid not null,
 workspace_id uuid not null,
 expected_revision integer not null check(expected_revision>0),
 membership_sha256 text not null check(membership_sha256 ~ '^[a-f0-9]{64}$'),
 observation_sha256 text not null check(observation_sha256 ~ '^[a-f0-9]{64}$'),
 credit_key text not null check(credit_key ~ '^[a-f0-9]{64}$'),
 credit_role text not null check(credit_role in ('lead','featured','collaborator','unresolved')),
 artist_display text not null check(length(artist_display) between 1 and 256 and btrim(artist_display)=artist_display),
 artist_identity_sha256 text check(artist_identity_sha256 ~ '^[a-f0-9]{64}$'),
 claimed_origin_iso2 text check(claimed_origin_iso2 ~ '^[A-Z]{2}$'),
 consultation_method text not null check(consultation_method in ('manual_public_consultation','manual_first_party_consultation')),
 source_locator text not null check(length(source_locator) between 12 and 1000),
 source_payload_sha256 text not null check(source_payload_sha256 ~ '^[a-f0-9]{64}$'),
 note_text text not null check(length(note_text) between 24 and 1200 and btrim(note_text)=note_text and note_text !~ '[[:cntrl:]]'),
 note_sha256 text not null check(note_sha256 ~ '^[a-f0-9]{64}$'),
 observed_at timestamptz not null,
 author_id uuid not null,
 recorded_at timestamptz not null default clock_timestamp(),
 foreign key(workspace_id,case_id) references mizizi_private.cases(workspace_id,id) on delete restrict,
 constraint g3_origin_unresolved_no_claim check (
  (credit_role='unresolved' and artist_identity_sha256 is null and claimed_origin_iso2 is null) or
  (credit_role<>'unresolved' and artist_identity_sha256 is not null)),
 check(observed_at <= recorded_at),
 unique(case_id,note_sha256)
);

create table mizizi_private.chart_artist_origin_reviews_v1 (
 case_id uuid not null,
 workspace_id uuid not null,
 credit_key text not null check(credit_key ~ '^[a-f0-9]{64}$'),
 review_revision integer not null check(review_revision>0),
 expected_case_revision integer not null check(expected_case_revision>0),
 membership_sha256 text not null check(membership_sha256 ~ '^[a-f0-9]{64}$'),
 observation_sha256 text not null check(observation_sha256 ~ '^[a-f0-9]{64}$'),
 artist_identity_sha256 text check(artist_identity_sha256 ~ '^[a-f0-9]{64}$'),
 credit_role text not null check(credit_role in ('lead','featured','collaborator','unresolved')),
 artist_display text not null,
 note_ids uuid[] not null check(cardinality(note_ids) between 1 and 8),
 disposition text not null check(disposition in ('supported','conflicted','unknown')),
 origin_iso2 text check(origin_iso2 ~ '^[A-Z]{2}$'),
 reviewer_id uuid not null,
 review_ref text not null check(length(review_ref) between 8 and 500 and btrim(review_ref)=review_ref),
 review_note text not null check(length(review_note) between 40 and 1000 and btrim(review_note)=review_note and review_note !~ '[[:cntrl:]]'),
 recorded_at timestamptz not null default clock_timestamp(),
 primary key(case_id,credit_key,review_revision),
 foreign key(workspace_id,case_id) references mizizi_private.cases(workspace_id,id) on delete restrict,
 check((disposition='supported' and origin_iso2 is not null) or
       (disposition in ('unknown','conflicted') and origin_iso2 is null))
);

create index chart_artist_origin_notes_case_v1 on mizizi_private.chart_artist_origin_notes_v1(case_id,credit_key,recorded_at);
create index chart_artist_origin_reviews_case_v1 on mizizi_private.chart_artist_origin_reviews_v1(case_id,review_revision);
alter table mizizi_private.chart_artist_origin_notes_v1 enable row level security;
alter table mizizi_private.chart_artist_origin_notes_v1 force row level security;
alter table mizizi_private.chart_artist_origin_reviews_v1 enable row level security;
alter table mizizi_private.chart_artist_origin_reviews_v1 force row level security;
revoke all on mizizi_private.chart_artist_origin_notes_v1,mizizi_private.chart_artist_origin_reviews_v1
 from public,anon,authenticated,service_role,mizizi_executor;
create trigger g3_artist_origin_note_immutable_v1 before update or delete on mizizi_private.chart_artist_origin_notes_v1
 for each row execute function mizizi_private.guard_desk_resource_event_v1();
create trigger g3_artist_origin_review_immutable_v1 before update or delete on mizizi_private.chart_artist_origin_reviews_v1
 for each row execute function mizizi_private.guard_desk_resource_event_v1();

-- The author records what they PERSONALLY consulted, without claiming that a
-- hash alone establishes source truth, country identity or source-use rights.
-- Independent reviewer accepts/unknown/conflicts in a separate signed call.
create function public.admin_mizizi_submit_chart_artist_origin_note_v1(
 p_note_id uuid,p_case_id uuid,p_expected_revision integer,
 p_credit_key text,p_credit_role text,p_artist_display text,
 p_artist_identity_sha256 text,p_claimed_origin_iso2 text,
 p_consultation_method text,p_source_locator text,p_source_payload_sha256 text,
 p_note_text text,p_observed_at timestamptz,p_acknowledgement text
) returns jsonb language plpgsql security definer set search_path=pg_catalog as $g3_note$
declare actor uuid;c mizizi_private.cases%rowtype;s mizizi_private.chart_candidate_subjects_v1%rowtype;
 n mizizi_private.chart_artist_origin_notes_v1;
begin
 actor:=mizizi_private.assert_headquarters_operator_v1('steward');
 if not coalesce(public.current_user_has_capability('manage_charts'),false)
 then raise exception 'Charts steward required' using errcode='42501';end if;
 if p_note_id is null or p_case_id is null or p_expected_revision is null or p_expected_revision<1
  or coalesce(p_credit_key,'') !~ '^[a-f0-9]{64}$'
  or coalesce(p_credit_role,'') not in ('lead','featured','collaborator','unresolved')
  or p_artist_display is null or length(p_artist_display) not between 1 and 256
  or btrim(p_artist_display)<>p_artist_display or p_artist_display ~ '[[:cntrl:]]'
  or (p_credit_role='unresolved' and (p_artist_identity_sha256 is not null or p_claimed_origin_iso2 is not null))
  or (p_credit_role<>'unresolved' and coalesce(p_artist_identity_sha256,'') !~ '^[a-f0-9]{64}$')
  or (p_claimed_origin_iso2 is not null and
       (p_claimed_origin_iso2 !~ '^[A-Z]{2}$' or not platform_private.registry_is_valid_iso2(p_claimed_origin_iso2)))
  or coalesce(p_consultation_method,'') not in ('manual_public_consultation','manual_first_party_consultation')
  or p_source_locator is null or length(p_source_locator) not between 12 and 1000
  or p_source_locator !~ '^https://[a-z0-9.-]+/[A-Za-z0-9_./~%-]+$'
  or mizizi_private.desk_custody_url_host_v1(p_source_locator) is null
  or p_source_locator ~ '/[.]{1,2}(/|$)' or p_source_locator ~* '%(2e|2f|5c|25|00)'
  or coalesce(p_source_payload_sha256,'') !~ '^[a-f0-9]{64}$'
  or p_note_text is null or length(p_note_text) not between 24 and 1200
  or btrim(p_note_text)<>p_note_text or p_note_text ~ '[[:cntrl:]]'
  or p_observed_at is null or not isfinite(p_observed_at) or p_observed_at>clock_timestamp()
  or p_acknowledgement is distinct from
   'I personally consulted a permitted source and wrote this original Artist-origin note; source metadata alone does not establish the Artist country of origin.'
 then raise exception 'Invalid chart Artist-origin original note' using errcode='22023';end if;
 perform pg_catalog.pg_advisory_xact_lock(214781521,69931);
 select * into c from mizizi_private.cases where id=p_case_id for update;
 if not found or c.revision<>p_expected_revision or c.case_state<>'in_progress'
    or c.current_stage<>'research' or c.claim_family_key<>'charts2_recording_investigation_v1'
 then raise exception 'Current selected research case required' using errcode='42501';end if;
 perform mizizi_private.assert_chart_candidate_research_actor_v1(c.workspace_id,actor);
 perform mizizi_private.selected_g1_research_case_v2(c.id,c.workspace_id);
 select * into strict s from mizizi_private.chart_candidate_subjects_v1
  where case_id=c.id and workspace_id=c.workspace_id;
 n.note_id:=p_note_id;n.case_id:=c.id;n.workspace_id:=c.workspace_id;
 n.expected_revision:=c.revision;n.membership_sha256:=s.membership_sha256;
 n.observation_sha256:=s.observation_sha256;
 n.credit_key:=p_credit_key;n.credit_role:=p_credit_role;n.artist_display:=p_artist_display;
 n.artist_identity_sha256:=p_artist_identity_sha256;n.claimed_origin_iso2:=p_claimed_origin_iso2;
 n.consultation_method:=p_consultation_method;n.source_locator:=p_source_locator;
 n.source_payload_sha256:=p_source_payload_sha256;n.note_text:=p_note_text;
 n.observed_at:=p_observed_at;n.author_id:=actor;
 n.note_sha256:=encode(sha256(convert_to(jsonb_build_array(n.case_id,n.workspace_id,n.expected_revision,
  n.membership_sha256,n.observation_sha256,n.credit_key,n.credit_role,n.artist_display,
  n.artist_identity_sha256,n.claimed_origin_iso2,n.consultation_method,n.source_locator,
  n.source_payload_sha256,n.note_text,to_char(n.observed_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
  n.author_id)::text,'UTF8')),'hex');
 n.recorded_at:=clock_timestamp();
 insert into mizizi_private.chart_artist_origin_notes_v1 select (n).*;
 return jsonb_build_object('contract','charts2.g3.artist_origin_original_note.v1',
  'noteId',n.note_id,'noteSha256',n.note_sha256,'caseId',n.case_id,
  'creditKey',n.credit_key,'membershipSha256',n.membership_sha256,
  'observationSha256',n.observation_sha256,'verified',false,'registryWrites',0);
end $g3_note$;

-- Independently evaluate the exact original note(s) and credited Artist.
-- One credit may have multiple genuinely independent consulted sources.
-- The review is an immutable event: correction means a NEW revision.
create function public.admin_mizizi_review_chart_artist_origin_v1(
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
 select count(distinct n.claimed_origin_iso2),count(distinct mizizi_private.desk_custody_url_host_v1(n.source_locator))
 into distinct_codes,distinct_hosts
 from mizizi_private.chart_artist_origin_notes_v1 n
 where n.note_id=any(p_note_ids) and n.claimed_origin_iso2 is not null;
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

-- Private steward readback, including original note custody. No anonymous,
-- service-role, canonical Registry, chart-scoring or public read path.
create function public.admin_mizizi_read_chart_artist_origin_v1(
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
  'noteSha256',n.note_sha256,'observedAt',n.observed_at,'authorId',n.author_id)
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

revoke all on function public.admin_mizizi_submit_chart_artist_origin_note_v1(
 uuid,uuid,integer,text,text,text,text,text,text,text,text,text,timestamptz,text)
 from public,anon,authenticated,service_role,mizizi_executor;
revoke all on function public.admin_mizizi_review_chart_artist_origin_v1(
 uuid,integer,text,integer,uuid[],text,text,text,text,text)
 from public,anon,authenticated,service_role,mizizi_executor;
revoke all on function public.admin_mizizi_read_chart_artist_origin_v1(uuid,integer)
 from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function public.admin_mizizi_submit_chart_artist_origin_note_v1(
 uuid,uuid,integer,text,text,text,text,text,text,text,text,text,timestamptz,text) to authenticated;
grant execute on function public.admin_mizizi_review_chart_artist_origin_v1(
 uuid,integer,text,integer,uuid[],text,text,text,text,text) to authenticated;
grant execute on function public.admin_mizizi_read_chart_artist_origin_v1(uuid,integer) to authenticated;

commit;
