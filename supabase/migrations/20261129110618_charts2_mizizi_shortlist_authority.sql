-- CANDIDATE ONLY. Not approved/applied; destined for the exact CLI-minted file
-- supabase/migrations/20261129110618_charts2_mizizi_shortlist_authority.sql
-- WAKILISHA Charts2 G1: immutable, zero-spend, server-verified candidate selection.
-- Chart length is read from the existing chart program. Reserve=ceil(length/4).
-- This migration DOES NOT authorize research, capture, Registry writes, or publication.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '180s';
select pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('charts2-mizizi-shortlist-authority-v1',0));

do $preimage$
begin
  if pg_catalog.to_regclass('mizizi_private.charts2_research_shortlist_manifests_v1') is not null
     or pg_catalog.to_regprocedure('public.admin_charts2_record_research_shortlist_v1(text,text)') is not null
     or pg_catalog.to_regprocedure('mizizi_private.reject_charts2_shortlist_mutation_v1()') is not null then
    raise exception 'STOP: Charts2 shortlist authority already exists';
  end if;
  if pg_catalog.to_regclass('mizizi_private.chart_candidate_subjects_v1') is null
     or pg_catalog.to_regclass('mizizi_private.chart_candidate_positions_v1') is null
     or pg_catalog.to_regclass('public.wk_chart_programs_v2') is null
     or pg_catalog.to_regprocedure('platform_private.charts2_compute_private_freeze_v1(boolean)') is null
     or pg_catalog.to_regprocedure('mizizi_private.assert_headquarters_operator_v1(text)') is null
     or pg_catalog.to_regprocedure('public.current_user_has_capability(text)') is null then
    raise exception 'STOP: expected Charts2 or MIZIZI authority missing';
  end if;
end
$preimage$;

create table mizizi_private.charts2_research_shortlist_manifests_v1 (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  chart_program_id text not null references public.wk_chart_programs_v2(id) on update restrict on delete restrict,
  chart_length integer not null check(chart_length between 1 and 600),
  reserve_allowance integer not null check(reserve_allowance = (chart_length+3)/4),
  primary_count integer not null check(primary_count = chart_length),
  reserve_count integer not null check(reserve_count between 0 and reserve_allowance),
  max_distinct_research_subjects integer not null
    check(max_distinct_research_subjects=chart_length+reserve_allowance),
  input_sha256 text not null check(input_sha256 ~ '^[a-f0-9]{64}$'),
  membership_sha256 text not null unique check(membership_sha256 ~ '^[a-f0-9]{64}$'),
  -- Store precisely the UTF-8 JSON bytes hashed by the server's JS selection.
  -- SQL validates the parsed object and independently recomputes every rank.
  manifest_json_text text not null,
  -- The G1 shortlist never grants spending or execution. A later, separately
  -- reviewed forward contract must reference this immutable snapshot.
  research_authorized boolean not null default false check(research_authorized = false),
  approved_spend_usd numeric(14,2) not null default 0 check(approved_spend_usd = 0),
  approved_provider_calls integer not null default 0 check(approved_provider_calls = 0),
  confirmed_by uuid not null,
  confirmed_at timestamptz not null default pg_catalog.now(),
  unique (chart_program_id,input_sha256)
);
alter table mizizi_private.charts2_research_shortlist_manifests_v1 enable row level security;
revoke all on mizizi_private.charts2_research_shortlist_manifests_v1
  from public,anon,authenticated,service_role,mizizi_executor;

create function mizizi_private.reject_charts2_shortlist_mutation_v1()
returns trigger language plpgsql security invoker set search_path = pg_catalog
as $immutable$
begin
  raise exception 'Charts2 shortlist manifests are immutable' using errcode='42501';
end
$immutable$;
revoke all on function mizizi_private.reject_charts2_shortlist_mutation_v1()
  from public,anon,authenticated,service_role,mizizi_executor;
create trigger charts2_research_shortlist_immutable_v1
before update or delete on mizizi_private.charts2_research_shortlist_manifests_v1
for each row execute function mizizi_private.reject_charts2_shortlist_mutation_v1();

-- Operator confirmation of an independently calculated, zero-spend shortlist.
-- Input is an exact JSON.stringify() serialization of the 12-key membership
-- object from buildCharts2ShortlistProposalV1, NOT the whole response.
-- It is explicitly not an execution permit. This SECDEF RPC is necessary to
-- evaluate private receipt and case custody; the actor must pass live capability
-- and steward membership checks under the caller's actual JWT.
create function public.admin_charts2_record_research_shortlist_v1(
  p_membership_json_text text, p_expected_membership_sha256 text
)
returns jsonb language plpgsql security definer set search_path = pg_catalog
as $record$
declare
  actor uuid;
  ws uuid;
  m jsonb;
  material jsonb;
  chart_n integer;
  reserve_n integer;
  actual_reserves integer;
  expected_sources jsonb;
  submitted_sources jsonb;
  member jsonb;
  pos jsonb;
  actual_position jsonb;
  canonical jsonb;
  expected_position_list jsonb;
  slot_no integer;
  expected_slot integer:=1;
  member_score integer;
  computed_score integer;
  weight integer;
  depth integer;
  member_type text;
  member_key text;
  candidate_case_id uuid;
  bound_case_id uuid;
  case_subject mizizi_private.chart_candidate_subjects_v1%rowtype;
  key_map jsonb:='{}'::jsonb;
  coordinate_map jsonb:='{}'::jsonb;
  seen jsonb:='{}'::jsonb;
  seen_tracks jsonb:='{}'::jsonb;
  seen_cases jsonb:='{}'::jsonb;
  sample_key text;
  expected_key text;
  qualified_count integer;
  subjects_count integer;
  positions_count integer;
  matched_positions_count integer;
  research_primary_count integer:=0;
  existing_row mizizi_private.charts2_research_shortlist_manifests_v1%rowtype;
  inserted_id uuid;
  actual_slots jsonb;
  expected_slots jsonb;
begin
  actor:=mizizi_private.assert_headquarters_operator_v1('steward');
  if not coalesce(public.current_user_has_capability('manage_charts'),false)
     or not coalesce(public.current_user_has_capability('manage_registry'),false) then
    raise exception 'Charts2 shortlist confirmation requires Charts and Registry capabilities'
      using errcode='42501';
  end if;
  if pg_catalog.length(p_membership_json_text) is null
     or pg_catalog.octet_length(p_membership_json_text) not between 100 and 400000
     or p_expected_membership_sha256 is null
     or p_expected_membership_sha256 !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid shortlist payload or expected digest' using errcode='22023';
  end if;
  if pg_catalog.encode(extensions.digest(pg_catalog.convert_to(p_membership_json_text,'UTF8'),'sha256'),'hex')
     is distinct from p_expected_membership_sha256 then
    raise exception 'Shortlist membership digest mismatch' using errcode='PT409';
  end if;
  m:=p_membership_json_text::jsonb;
  if jsonb_typeof(m) is distinct from 'object'
     or (select pg_catalog.count(*) from pg_catalog.jsonb_object_keys(m))<>12
     or not (m ?& array['contract','algorithm_version','chart_program_id','chart_length',
       'reserve_allowance','reserve_rule','input_sha256','methodology_version',
       'scoring_policy_version','sources','primaries','reserves']) then
    raise exception 'Shortlist manifest schema invalid' using errcode='22023';
  end if;
  if m->>'contract' is distinct from 'charts2-research-shortlist/v1'
     or m->>'algorithm_version' is distinct from 'weighted-case-groups-chart-size-v2'
     or m->>'chart_program_id' is distinct from 'top100'
     or m->>'reserve_rule' is distinct from 'ceil(chart_length/4)'
     or m->>'methodology_version' is distinct from 'consumption_led_cultural_presence_v1'
     or m->>'scoring_policy_version' is distinct from 'charts2-private-ordinal-v1'
     or coalesce(m->>'input_sha256','')!~'^[a-f0-9]{64}$'
     or jsonb_typeof(m->'primaries') is distinct from 'array'
     or jsonb_typeof(m->'reserves') is distinct from 'array'
     or jsonb_typeof(m->'sources') is distinct from 'array'
     or jsonb_typeof(m->'chart_length') is distinct from 'number'
     or jsonb_typeof(m->'reserve_allowance') is distinct from 'number' then
    raise exception 'Shortlist methodology or shape invalid' using errcode='22023';
  end if;
  select p.chart_size into strict chart_n from public.wk_chart_programs_v2 p
    where p.id=m->>'chart_program_id' and p.series_slug=p.id and p.market_slug='KE';
  if chart_n not between 1 and 600 or (m->>'chart_length')<>chart_n::text then
    raise exception 'Shortlist chart size drifted' using errcode='PT409';
  end if;
  reserve_n:=(chart_n+3)/4;
  if (m->>'reserve_allowance')<>reserve_n::text
     or jsonb_array_length(m->'primaries')<>chart_n
     or jsonb_array_length(m->'reserves')>reserve_n then
    raise exception 'Shortlist exceeds chart-derived membership cap' using errcode='22023';
  end if;
  actual_reserves:=jsonb_array_length(m->'reserves');
  select id into strict ws from mizizi_private.workspaces
    where workspace_key='wakilisha-internal' and workspace_kind='internal' and status='active'
    for update;
  -- Serialize all shortlist confirmation/replays for the same chart.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('charts2-mizizi-shortlist:'||(m->>'chart_program_id'),0));
  material:=platform_private.charts2_compute_private_freeze_v1(true);
  if material->>'contract' is distinct from 'charts2-private-freeze-preflight/v1'
     or material->>'can_publish' is distinct from 'false'
     or material->>'input_sha256' is distinct from m->>'input_sha256'
     or material->>'methodology_version' is distinct from m->>'methodology_version'
     or material->>'scoring_policy_version' is distinct from m->>'scoring_policy_version'
     or jsonb_typeof(material->'ranking') is distinct from 'array'
     or jsonb_typeof(material->'investigation_positions') is distinct from 'array' then
    raise exception 'Shortlist SQL receipt input or version drift' using errcode='PT409';
  end if;
  qualified_count:=jsonb_array_length(material->'ranking');
  if qualified_count>chart_n
     or jsonb_array_length(material->'investigation_positions')+(
       select coalesce(sum(jsonb_array_length(x->'source_contributions')),0)
       from jsonb_array_elements(material->'ranking') x)<>600 then
    raise exception 'Shortlist complete 600-position partition invalid' using errcode='PT409';
  end if;

  -- Independently derive the exact source manifest from locked private receipt
  -- rows. No claimed source method expiry is refreshed by this operation.
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
    'source_key',r.source_key,'receipt_id',r.id,
    'original_sha256',r.original_sha256,'observed_depth',r.observed_depth)
    order by r.source_key) into expected_sources
  from platform_private.charts2_capture_receipts_v1 r
  join pg_catalog.jsonb_array_elements(material->'source_receipts') s
    on r.id=(s->>'receipt_id')::uuid
   and r.source_key=s->>'source_key'
   and r.original_sha256=s->>'original_sha256';
  submitted_sources:=m->'sources';
  if jsonb_array_length(submitted_sources)<>5
     or expected_sources is distinct from submitted_sources
     or (select count(distinct r.source_key) from platform_private.charts2_capture_receipts_v1 r
         join pg_catalog.jsonb_array_elements(material->'source_receipts') s
           on r.id=(s->>'receipt_id')::uuid)<>5 then
    raise exception 'Shortlist original source receipt mismatch' using errcode='PT409';
  end if;

  select pg_catalog.jsonb_object_agg((v->>'receipt_id')||':'||(v->>'rank'),v)
    into coordinate_map from pg_catalog.jsonb_array_elements(material->'investigation_positions') v;
  if (select count(*) from pg_catalog.jsonb_object_keys(coordinate_map))<>
      jsonb_array_length(material->'investigation_positions') then
    raise exception 'Shortlist duplicate input coordinate' using errcode='PT409';
  end if;
  -- Existing cases have already been admitted from this exact input. Refuse
  -- stale/partial case partitions; never auto-admit the other 497 cases here.
  select count(*) into subjects_count from mizizi_private.chart_candidate_subjects_v1 s
    where s.workspace_id=ws;
  select count(*) into positions_count from mizizi_private.chart_candidate_positions_v1 p
    where p.workspace_id=ws;
  select count(*) into matched_positions_count
    from mizizi_private.chart_candidate_subjects_v1 s
    join mizizi_private.chart_candidate_positions_v1 p
      on p.case_id=s.case_id and p.workspace_id=s.workspace_id
    join pg_catalog.jsonb_array_elements(material->'investigation_positions') o(value)
      on o.value->>'receipt_id'=p.receipt_id::text
     and (o.value->>'rank')::integer=p.rank
     and o.value->>'source_key'=p.source_key
     and o.value->>'original_sha256'=p.original_sha256
     and o.value->>'disposition'=s.initial_disposition
    where s.workspace_id=ws;
  if positions_count<>jsonb_array_length(material->'investigation_positions')
     or matched_positions_count<>positions_count
     or subjects_count<1
     or exists(select 1 from mizizi_private.chart_candidate_subjects_v1 s
         where s.workspace_id=ws and s.admission_input_sha256<>m->>'input_sha256') then
    raise exception 'Shortlist cases not admitted against current five-receipt input'
      using errcode='PT409';
  end if;

  -- Validate each claimed slot against independent private SQL evidence and
  -- existing immutable case membership. Every source/coordinate is disjoint.
  for member in select value from pg_catalog.jsonb_array_elements((m->'primaries')||(m->'reserves')) loop
    if jsonb_typeof(member) is distinct from 'object'
       or jsonb_typeof(member->'positions') is distinct from 'array'
       or jsonb_typeof(member->'slot') is distinct from 'number'
       or jsonb_typeof(member->'score_units') is distinct from 'number'
       or jsonb_typeof(member->'source_count') is distinct from 'number'
       or jsonb_typeof(member->'qualified_existing') is distinct from 'boolean'
       or jsonb_typeof(member->'research_required') is distinct from 'boolean'
       or (select count(*) from pg_catalog.jsonb_object_keys(member)) not in (8,9) then
      raise exception 'Invalid shortlist slot shape' using errcode='22023';
    end if;
    if coalesce(member->>'slot','') !~ '^[1-9][0-9]{0,2}$'
       or coalesce(member->>'score_units','') !~ '^[1-9][0-9]{0,8}$'
       or coalesce(member->>'source_count','') !~ '^[1-5]$' then
      raise exception 'Invalid shortlist numeric value' using errcode='22023';
    end if;
    slot_no:=(member->>'slot')::integer;
    member_score:=(member->>'score_units')::integer;
    member_type:=member->>'identity_type';
    member_key:=member->>'identity_key';
    if slot_no<>expected_slot
       or jsonb_array_length(member->'positions')<>(member->>'source_count')::integer
       or member_key is null or member_key=''
       or seen ? (member_type||':'||member_key) then
      raise exception 'Shortlist duplicate, unordered or inconsistent slot' using errcode='22023';
    end if;
    seen:=seen||jsonb_build_object(member_type||':'||member_key,true);
    if member_type='canonical_track' then
      if slot_no>chart_n or member->>'research_required'<>'false'
         or member->>'qualified_existing' is distinct from 'true'
         or member->>'track_id' is distinct from member_key
         or coalesce(member_key,'') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
         or (select count(*) from pg_catalog.jsonb_object_keys(member))<>9 then
        raise exception 'Invalid already-qualified Track slot' using errcode='22023';
      end if;
      select value into canonical from pg_catalog.jsonb_array_elements(material->'ranking')
        where value->>'track_id'=member_key;
      if canonical is null or (canonical->>'score_units')::integer<>member_score then
        raise exception 'Shortlist canonical recording not independently qualified'
          using errcode='PT409';
      end if;
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
         'source_key',x->>'source_key','receipt_id',x->>'receipt_id',
         'original_sha256',x->>'original_sha256','rank',(x->>'rank')::integer)
         order by x->>'source_key',(x->>'rank')::integer)
         into expected_position_list
      from pg_catalog.jsonb_array_elements(canonical->'source_contributions') x;
      if member->'positions' is distinct from expected_position_list then
        raise exception 'Shortlist canonical source credit disagrees with SQL'
          using errcode='PT409';
      end if;
      seen_tracks:=seen_tracks||jsonb_build_object(member_key,true);
    elsif member_type='hypothesis' then
      if member->>'research_required' is distinct from 'true'
         or member->>'qualified_existing' is distinct from 'false'
         or (select count(*) from pg_catalog.jsonb_object_keys(member))<>8 then
        raise exception 'Invalid research hypothesis slot' using errcode='22023';
      end if;
      if slot_no<=chart_n then research_primary_count:=research_primary_count+1; end if;
      candidate_case_id:=null;
      computed_score:=0;
      for pos in select value from pg_catalog.jsonb_array_elements(member->'positions') loop
        if jsonb_typeof(pos) is distinct from 'object'
           or (select count(*) from pg_catalog.jsonb_object_keys(pos))<>4
           or not (pos ?& array['source_key','receipt_id','original_sha256','rank'])
           or coalesce(pos->>'receipt_id','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
           or coalesce(pos->>'rank','') !~ '^[1-9][0-9]{0,2}$' then
          raise exception 'Invalid research position payload' using errcode='22023';
        end if;
        sample_key:=(pos->>'receipt_id')||':'||(pos->>'rank');
        actual_position:=coordinate_map->sample_key;
        if actual_position is null
           or actual_position->>'disposition'<>'research'
           or actual_position->>'source_key' is distinct from pos->>'source_key'
           or actual_position->>'original_sha256' is distinct from pos->>'original_sha256'
           or key_map ? sample_key then
          raise exception 'Research position not unique, current or eligible'
            using errcode='PT409';
        end if;
        key_map:=key_map||jsonb_build_object(sample_key,true);
        select p.case_id into bound_case_id
          from mizizi_private.chart_candidate_positions_v1 p
          where p.workspace_id=ws and p.receipt_id=(pos->>'receipt_id')::uuid
            and p.rank=(pos->>'rank')::integer
            and p.source_key=pos->>'source_key'
            and p.original_sha256=pos->>'original_sha256';
        if bound_case_id is null then
          raise exception 'Research position absent from admitted case' using errcode='PT409';
        end if;
        if candidate_case_id is null then candidate_case_id:=bound_case_id;
        elsif candidate_case_id<>bound_case_id then
          raise exception 'Research hypothesis crosses case identities' using errcode='PT409';
        end if;
        if pos->>'source_key'='youtube_ke' then weight:=30;depth:=100;
        elsif pos->>'source_key'='mdundo_ke' then weight:=25;depth:=100;
        elsif pos->>'source_key'='apple_ke' then weight:=20;depth:=100;
        elsif pos->>'source_key'='audiomack_ke' then weight:=15;depth:=100;
        elsif pos->>'source_key'='shazam_ke' then weight:=10;depth:=200;
        else raise exception 'Unknown source key' using errcode='22023'; end if;
        if (pos->>'rank')::integer>depth then
          raise exception 'Source rank outside native depth' using errcode='22023';
        end if;
        computed_score:=computed_score+weight*(200/depth)*(depth-(pos->>'rank')::integer+1);
      end loop;
      select * into case_subject from mizizi_private.chart_candidate_subjects_v1 s
        where s.workspace_id=ws and s.case_id=candidate_case_id
          and s.initial_disposition='research' and s.admission_input_sha256=m->>'input_sha256';
      if case_subject.case_id is null
         or case_subject.member_count<>jsonb_array_length(member->'positions')
         or seen_cases ? candidate_case_id::text
         or computed_score<>member_score then
        raise exception 'Research hypothesis case or score disagreement' using errcode='PT409';
      end if;
      seen_cases:=seen_cases||jsonb_build_object(candidate_case_id::text,true);
      select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object(
        'source_key',p.source_key,'receipt_id',p.receipt_id,
        'original_sha256',p.original_sha256,'rank',p.rank)
        order by p.source_key,p.rank)
        into expected_position_list
      from mizizi_private.chart_candidate_positions_v1 p
      where p.workspace_id=ws and p.case_id=candidate_case_id;
      if member->'positions' is distinct from expected_position_list then
        raise exception 'Research hypothesis differs from immutable case grouping'
          using errcode='PT409';
      end if;
      select pg_catalog.string_agg(
        (x->>'source_key')||':'||(x->>'receipt_id')||':'||(x->>'rank'), '|'
        order by case when coalesce(x->>'provider_track_id','')<>'' then 0 else 1 end,
          x->>'source_key',(x->>'rank')::integer)
        into expected_key
      from pg_catalog.jsonb_array_elements(material->'investigation_positions') x
      join pg_catalog.jsonb_array_elements(member->'positions') p
        on p->>'receipt_id'=x->>'receipt_id' and p->>'rank'=x->>'rank';
      if expected_key is distinct from member_key then
        raise exception 'Research group key not generated from original receipt order'
          using errcode='PT409';
      end if;
    else
      raise exception 'Unknown shortlist member type' using errcode='22023';
    end if;
    expected_slot:=expected_slot+1;
  end loop;
  if expected_slot<>chart_n+actual_reserves+1
     or (select count(*) from pg_catalog.jsonb_object_keys(seen_tracks))<>qualified_count then
    raise exception 'Shortlist omits independently qualified Tracks or slots'
      using errcode='PT409';
  end if;

  -- Independent ranked-choice parity: score all admitted cases and all verified
  -- qualified Tracks. Compare complete slot/type/key/score order to the JS
  -- proposal, not merely the selected count or digest. Existing immutable cases
  -- remain the data source; title resemblance NEVER promotes Registry identity.
  with group_candidates as (
    select s.case_id,
      pg_catalog.sum(case p.source_key
        when 'youtube_ke' then 30*2*(101-p.rank)
        when 'mdundo_ke' then 25*2*(101-p.rank)
        when 'apple_ke' then 20*2*(101-p.rank)
        when 'audiomack_ke' then 15*2*(101-p.rank)
        when 'shazam_ke' then 10*(201-p.rank)
        else 0 end)::integer as score_units,
      pg_catalog.string_agg(p.source_key||':'||p.receipt_id::text||':'||p.rank::text, '|'
        order by case when coalesce(o.pos->>'provider_track_id','')<>'' then 0 else 1 end,
          p.source_key,p.rank) as identity_key
    from mizizi_private.chart_candidate_subjects_v1 s
    join mizizi_private.chart_candidate_positions_v1 p
      on p.workspace_id=s.workspace_id and p.case_id=s.case_id
    join lateral pg_catalog.jsonb_array_elements(material->'investigation_positions') o(pos)
      on o.pos->>'receipt_id'=p.receipt_id::text
     and (o.pos->>'rank')::integer=p.rank
     and o.pos->>'source_key'=p.source_key
     and o.pos->>'original_sha256'=p.original_sha256
     and o.pos->>'disposition'='research'
    where s.workspace_id=ws and s.initial_disposition='research'
      and s.admission_input_sha256=m->>'input_sha256'
    group by s.case_id
  ),
  ordered_research as (
    select identity_key,score_units,
      row_number() over (order by score_units desc,identity_key asc) as research_rank
    from group_candidates
  ),
  expected_primary as (
    select 'hypothesis'::text identity_type,identity_key,score_units
    from ordered_research where research_rank<=chart_n-qualified_count
    union all
    select 'canonical_track'::text,x->>'track_id',(x->>'score_units')::integer
      from pg_catalog.jsonb_array_elements(material->'ranking') x
  ),
  ranked_primary as (
    select identity_type,identity_key,score_units,
      row_number() over(order by score_units desc,identity_type asc,identity_key asc) as slot
    from expected_primary
  ),
  ranked_reserve as (
    select 'hypothesis'::text as identity_type,identity_key,score_units,
      chart_n+(research_rank-(chart_n-qualified_count)) as slot
    from ordered_research
    where research_rank>chart_n-qualified_count
      and research_rank<=chart_n-qualified_count+reserve_n
  ),
  all_ranked as (
    select * from ranked_primary
    union all
    select * from ranked_reserve
  )
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(
    slot,identity_type,identity_key,score_units) order by slot)
  into expected_slots from all_ranked;
  select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(
    (x->>'slot')::integer,x->>'identity_type',x->>'identity_key',
    (x->>'score_units')::integer) order by (x->>'slot')::integer)
    into actual_slots
    from pg_catalog.jsonb_array_elements((m->'primaries')||(m->'reserves')) x;
  -- If fewer research candidates exist than the reserve allowance, allow only
  -- the actually available trailing slots; the expected ranking determines it.
  if actual_slots is distinct from expected_slots then
    raise exception 'Shortlist is not the independent weighted SQL top-N plus quarter reserve'
      using errcode='PT409';
  end if;
  if (platform_private.charts2_compute_private_freeze_v1(true)->>'input_sha256')
       is distinct from m->>'input_sha256' then
    raise exception 'Source input changed during shortlist confirmation' using errcode='PT409';
  end if;
  select * into existing_row from mizizi_private.charts2_research_shortlist_manifests_v1 a
    where a.chart_program_id=m->>'chart_program_id' and a.input_sha256=m->>'input_sha256';
  if found then
    if existing_row.membership_sha256 is distinct from p_expected_membership_sha256
       or existing_row.manifest_json_text is distinct from p_membership_json_text
       or existing_row.chart_length<>chart_n then
      raise exception 'Existing immutable shortlist differs; explicit reviewed supersession required'
        using errcode='PT409';
    end if;
    return pg_catalog.jsonb_build_object('contract','charts2-research-shortlist-record/v1',
      'id',existing_row.id,'input_sha256',existing_row.input_sha256,
      'membership_sha256',existing_row.membership_sha256,'replayed',true,
      'chart_length',existing_row.chart_length,'primary_count',existing_row.primary_count,
      'reserve_count',existing_row.reserve_count,'max_distinct_research_subjects',existing_row.max_distinct_research_subjects,
      'research_authorized',false,'approved_spend_usd',0,'approved_provider_calls',0,
      'jobs_dispatched',0,'can_publish',false);
  end if;
  insert into mizizi_private.charts2_research_shortlist_manifests_v1 (
    chart_program_id,chart_length,reserve_allowance,primary_count,reserve_count,
    max_distinct_research_subjects,input_sha256,membership_sha256,
    manifest_json_text,confirmed_by)
  values (m->>'chart_program_id',chart_n,reserve_n,chart_n,actual_reserves,
    chart_n+reserve_n,m->>'input_sha256',p_expected_membership_sha256,
    p_membership_json_text,actor)
  returning id into inserted_id;
  return pg_catalog.jsonb_build_object('contract','charts2-research-shortlist-record/v1',
    'id',inserted_id,'input_sha256',m->>'input_sha256',
    'membership_sha256',p_expected_membership_sha256,'replayed',false,
    'chart_length',chart_n,'primary_count',chart_n,'reserve_count',actual_reserves,
    'max_distinct_research_subjects',chart_n+reserve_n,
    'research_authorized',false,'approved_spend_usd',0,'approved_provider_calls',0,
    'jobs_dispatched',0,'can_publish',false);
end
$record$;
revoke all on function public.admin_charts2_record_research_shortlist_v1(text,text)
  from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function public.admin_charts2_record_research_shortlist_v1(text,text)
  to authenticated;
comment on function public.admin_charts2_record_research_shortlist_v1(text,text) is
  'Authenticated MIZIZI steward with Charts and Registry authority confirms server-derived immutable top-N plus ceil(N/4) shortlist. Always zero research spend, dispatch and publication.';
commit;
