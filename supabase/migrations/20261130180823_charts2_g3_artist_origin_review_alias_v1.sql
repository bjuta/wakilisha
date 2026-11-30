-- G3 forward-only qualification repair. Filename minted by pinned Supabase CLI
-- 2.107.0 in GitHub Actions #46480891625; NEVER rewrite sealed #317.
-- Genuine signed JWT review exposed PL/pgSQL record-variable and table-alias
-- collision ("n") in the country-source aggregation. This replaces ONLY that
-- ambiguous query alias. No new grant, change to Registry admission,
-- provider cost, chart scoring, source policy or publication rights.
begin;
set local lock_timeout='5s';
set local statement_timeout='90s';
do $g3_alias_preflight$
begin
 if current_user<>'postgres'
    or to_regprocedure('public.admin_mizizi_review_chart_artist_origin_v1(uuid,integer,text,integer,uuid[],text,text,text,text,text)') is null
    or to_regclass('mizizi_private.chart_artist_origin_notes_v1') is null
    or to_regclass('mizizi_private.chart_artist_origin_reviews_v1') is null
    or position('from mizizi_private.chart_artist_origin_notes_v1 n' in
       lower(pg_get_functiondef('public.admin_mizizi_review_chart_artist_origin_v1(uuid,integer,text,integer,uuid[],text,text,text,text,text)'::regprocedure)))=0
 then raise exception 'STOP_G3_ORIGIN_REVIEW_317_PREIMAGE_MISMATCH' using errcode='55000';
 end if;
end $g3_alias_preflight$;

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
 select count(distinct origin_source.claimed_origin_iso2),count(distinct mizizi_private.desk_custody_url_host_v1(origin_source.source_locator))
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

do $g3_alias_postflight$
begin
 if position('from mizizi_private.chart_artist_origin_notes_v1 origin_source' in
    lower(pg_get_functiondef('public.admin_mizizi_review_chart_artist_origin_v1(uuid,integer,text,integer,uuid[],text,text,text,text,text)'::regprocedure)))=0
    or has_function_privilege('anon','public.admin_mizizi_review_chart_artist_origin_v1(uuid,integer,text,integer,uuid[],text,text,text,text,text)','EXECUTE')
    or has_function_privilege('service_role','public.admin_mizizi_review_chart_artist_origin_v1(uuid,integer,text,integer,uuid[],text,text,text,text,text)','EXECUTE')
    or not has_function_privilege('authenticated','public.admin_mizizi_review_chart_artist_origin_v1(uuid,integer,text,integer,uuid[],text,text,text,text,text)','EXECUTE')
 then raise exception 'STOP_G3_ORIGIN_REVIEW_ALIAS_OR_ACL_POSTFLIGHT' using errcode='42501';
 end if;
end $g3_alias_postflight$;
commit;
