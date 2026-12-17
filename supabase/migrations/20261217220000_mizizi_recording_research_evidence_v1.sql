-- MIZIZI / Charts Stage 1: private Recording research evidence.
-- Chart ranks, frozen editions, canonical Registry Tracks and public projections
-- are deliberately outside this migration. No public or service-role RPC.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '90s';

do $preflight$
declare v_constraint text;
begin
  if to_regclass('mizizi_private.cases') is null
     or to_regclass('mizizi_private.case_receipt_links') is null
     or to_regclass('platform_private.registry_evidence_assertions') is null
     or to_regclass('platform_private.charts2_recording_determination_events_v1') is null
     or to_regprocedure('mizizi_private.assert_executor_v1()') is null
  then
    raise exception 'MIZIZI Recording evidence authority prerequisites missing';
  end if;
  select pg_get_constraintdef(oid) into v_constraint
    from pg_constraint
   where conrelid='platform_private.registry_evidence_assertions'::regclass
     and conname='registry_evidence_assertions_subject_type_check';
  if v_constraint is null or position('external_identifier_assertion' in v_constraint)=0
     or position('recording' in v_constraint)>0 then
    raise exception 'Registry evidence subject constraint differs from expected baseline';
  end if;
end
$preflight$;

-- This is an evidence subject only. It is NOT Registry Track admission.
alter table platform_private.registry_evidence_assertions
  drop constraint registry_evidence_assertions_subject_type_check;
alter table platform_private.registry_evidence_assertions
  add constraint registry_evidence_assertions_subject_type_check check (
    subject_type in (
      'artist','track','release','registry_relationship','track_artist_credit',
      'release_track_membership','release_artist_credit','work','track_work_link',
      'track_contribution','work_contribution','rights_claim',
      'external_identifier_assertion','recording'
    )
  );

-- Existing MIZIZI JIT executor only. Revalidate the latest private determination
-- at admission; never accept a chart appearance or provider ID as identity proof.
create function mizizi_private.open_recording_research_case_v1(
  p_workspace_id uuid, p_recording_id uuid,
  p_determination_event_id uuid, p_determination_revision integer,
  p_policy_version text
) returns uuid language plpgsql security definer
set search_path = pg_catalog
as $fn$
declare
  v_case mizizi_private.cases%rowtype;
  v_event platform_private.charts2_recording_determination_events_v1%rowtype;
  v_key text;
begin
  perform mizizi_private.assert_executor_v1();
  if session_user <> 'mizizi_executor' then
    raise exception 'MIZIZI Recording case requires approved JIT executor'
      using errcode='42501';
  end if;
  if p_workspace_id is null or p_recording_id is null
     or p_determination_event_id is null
     or coalesce(p_determination_revision,0)<1
     or p_policy_version is null
     or p_policy_version !~ '^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$' then
    raise exception 'Invalid Recording research case request' using errcode='22023';
  end if;
  perform 1 from mizizi_private.workspaces w
   where w.id=p_workspace_id and w.workspace_key='wakilisha-internal'
     and w.workspace_kind='internal' and w.status='active' for share;
  if not found then
    raise exception 'MIZIZI workspace not active' using errcode='42501';
  end if;

  select d.* into v_event
    from platform_private.charts2_recording_determination_events_v1 d
   where d.recording_id=p_recording_id
   order by d.revision desc limit 1 for share;
  if not found or v_event.id is distinct from p_determination_event_id
     or v_event.revision is distinct from p_determination_revision
     or v_event.state <> 'confirmed' then
    raise exception 'Recording determination is absent, stale or revoked'
      using errcode='55000';
  end if;
  v_key := 'recording:' || p_recording_id::text || ':research';
  insert into mizizi_private.cases (
    workspace_id,case_key,subject_type,subject_id,claim_family_key,claim_key,
    case_state,current_stage,epistemic_state,mutation_state,publication_state,
    delivery_state,policy_ruleset_version,risk_class,
    transition_actor_key,transition_reason
  ) values (
    p_workspace_id,v_key,'recording',p_recording_id,'recording_research',
    'registry.recording.identity','open','research','unknown','not_planned',
    'not_requested','not_requested',p_policy_version,'high',
    'system:mizizi',
    'Opened governed Recording research independently of canonical Registry admission.'
  ) on conflict (workspace_id,case_key) do nothing;

  select c.* into strict v_case from mizizi_private.cases c
    where c.workspace_id=p_workspace_id and c.case_key=v_key for update;
  if v_case.subject_type <> 'recording'
     or v_case.subject_id <> p_recording_id
     or v_case.claim_family_key <> 'recording_research'
     or v_case.claim_key <> 'registry.recording.identity'
     or v_case.policy_ruleset_version is distinct from p_policy_version
     or v_case.case_state not in ('open','in_progress')
     or v_case.current_stage <> 'research' then
    raise exception 'Existing Recording research case is no longer eligible'
      using errcode='55000';
  end if;
  return v_case.id;
end
$fn$;

-- The caller must already possess a current confirmed Recording, research
-- case and MIZIZI JIT identity. It supplies a checked provider observation
-- and documentation of source use, not a grant to publish or play media.
-- This does not contact any provider, certify source rights, or infer credits.
create function mizizi_private.record_recording_research_evidence_v1(
  p_workspace_id uuid, p_case_id uuid, p_case_revision integer,
  p_recording_id uuid, p_determination_event_id uuid,
  p_determination_revision integer,
  p_claim_key text, p_observation jsonb,
  p_provider text, p_provider_object_id text, p_territory text,
  p_source_ref text, p_source_payload_fingerprint text,
  p_observed_at timestamptz, p_lineage_key text,
  p_source_use_basis text, p_source_use_detail text,
  p_verification_ref text
) returns uuid language plpgsql security definer
set search_path = pg_catalog
set timezone = 'UTC'
as $fn$
declare
  v_case mizizi_private.cases%rowtype;
  v_event platform_private.charts2_recording_determination_events_v1%rowtype;
  v_claim jsonb;
  v_fingerprint text;
  v_evidence platform_private.registry_evidence_assertions%rowtype;
  v_link mizizi_private.case_receipt_links%rowtype;
begin
  perform mizizi_private.assert_executor_v1();
  if session_user <> 'mizizi_executor' then
    raise exception 'Recording evidence requires approved MIZIZI JIT executor'
      using errcode='42501';
  end if;
  if p_workspace_id is null or p_case_id is null or p_recording_id is null
     or p_determination_event_id is null or coalesce(p_case_revision,0)<1
     or coalesce(p_determination_revision,0)<1
     or p_claim_key is null or p_claim_key not in (
       'registry.recording.identity','registry.recording.release',
       'registry.recording.artwork','registry.recording.destination',
       'registry.recording.preview','registry.recording.credits'
     )
     or p_observation is null or jsonb_typeof(p_observation)<>'object'
     or octet_length(p_observation::text)>8192
     or p_provider is distinct from 'apple_music'
     or p_provider_object_id is null
     or p_provider_object_id !~ '^[0-9]{4,24}$'
     or p_territory is distinct from 'KE'
     or p_source_ref is null or length(btrim(p_source_ref))=0
     or p_source_ref <> 'apple_music:catalog:ke:songs:'||p_provider_object_id
     or p_source_payload_fingerprint is null
     or p_source_payload_fingerprint !~ '^[0-9a-f]{64}$'
     or p_observed_at is null or p_observed_at>clock_timestamp()
     or p_lineage_key is null or length(btrim(p_lineage_key))=0
     or p_lineage_key <> 'apple_music:catalog:ke:songs:'||p_provider_object_id
     or p_source_use_basis is null
     or p_source_use_basis not in (
       'first_party','documented_consent','documented_contract','open_license'
     )
     or p_source_use_detail is null
     or length(btrim(p_source_use_detail)) not between 12 and 4000
     or p_verification_ref is null
     or length(btrim(p_verification_ref)) not between 12 and 1000
  then
    raise exception 'Invalid or unproven Recording research evidence'
      using errcode='22023';
  end if;

  select c.* into v_case from mizizi_private.cases c
   where c.id=p_case_id and c.workspace_id=p_workspace_id for update;
  if not found or v_case.subject_type <> 'recording'
     or v_case.subject_id <> p_recording_id
     or v_case.claim_family_key <> 'recording_research'
     or v_case.revision <> p_case_revision
     or v_case.case_state not in ('open','in_progress')
     or v_case.current_stage <> 'research' then
    raise exception 'Recording case revision or stage is not authorised'
      using errcode='55000';
  end if;

  select d.* into v_event from
    platform_private.charts2_recording_determination_events_v1 d
   where d.recording_id=p_recording_id
   order by d.revision desc limit 1 for share;
  if not found or v_event.id is distinct from p_determination_event_id
     or v_event.revision is distinct from p_determination_revision
     or v_event.state <> 'confirmed' then
    raise exception 'Recording determination is stale or revoked'
      using errcode='55000';
  end if;

  -- Provider IDs are leads, not proof. This prevents unrelated Apple Music
  -- objects being attached to the Recording even through direct JIT SQL.
  if not exists (
    select 1 from pg_catalog.jsonb_array_elements(v_event.appearances) x(a)
    where a->>'provider_key'='apple_music'
      and a->>'source_key'='apple_ke'
      and a->>'provider_track_id'=p_provider_object_id
  ) then
    raise exception 'Apple Music object is not a current Recording lead'
      using errcode='55000';
  end if;

  v_claim := jsonb_build_object(
    'contract','mizizi.recording_research_evidence.v1',
    'determination_event_id',p_determination_event_id,
    'determination_revision',p_determination_revision,
    'case_id',p_case_id,'case_revision',p_case_revision,
    'provider',p_provider,'provider_object_id',p_provider_object_id,
    'territory',p_territory,'observation',p_observation,
    'verification_ref',p_verification_ref,
    'publication_state','held','playback_state','not_authorized'
  );
  if octet_length(v_claim::text)>16384 then
    raise exception 'Recording assertion exceeds private evidence limit'
      using errcode='22023';
  end if;
  v_fingerprint := encode(extensions.digest(convert_to(
    jsonb_build_object('subject',p_recording_id,'claim_key',p_claim_key,
      'claim',v_claim,'source_ref',p_source_ref,
      'source_payload_fingerprint',p_source_payload_fingerprint,
      'observed_at',p_observed_at,'lineage_key',p_lineage_key,
      'source_use_basis',p_source_use_basis,
      'source_use_detail',p_source_use_detail)::text,
    'UTF8'),'sha256'),'hex');

  insert into platform_private.registry_evidence_assertions (
    subject_type,subject_id,claim_key,claim_payload,trust_class,
    source_kind,source_ref,source_payload_fingerprint,observed_at,
    recorded_by_principal_key,assertion_fingerprint,originator_ref,
    upstream_source_ref,lineage_key,verification_method,
    source_use_basis,source_use_detail
  ) values (
    'recording',p_recording_id,p_claim_key,v_claim,'EXTERNAL_EVIDENCE',
    'provider_api',p_source_ref,p_source_payload_fingerprint,p_observed_at,
    'system:mizizi',v_fingerprint,
    'mizizi:recording_case:'||p_case_id::text,
    p_source_ref,p_lineage_key,'provider_object_review',
    p_source_use_basis,p_source_use_detail
  ) on conflict (assertion_fingerprint) do nothing;
  select e.* into strict v_evidence
    from platform_private.registry_evidence_assertions e
   where e.assertion_fingerprint=v_fingerprint for share;
  if v_evidence.subject_type<>'recording'
     or v_evidence.subject_id<>p_recording_id
     or v_evidence.claim_key<>p_claim_key
     or v_evidence.claim_payload<>v_claim
     or v_evidence.source_ref<>p_source_ref
     or v_evidence.source_payload_fingerprint<>p_source_payload_fingerprint
     or v_evidence.source_use_basis is distinct from p_source_use_basis
     or v_evidence.source_use_detail is distinct from p_source_use_detail then
    raise exception 'Existing immutable Recording assertion fingerprint drift'
      using errcode='23514';
  end if;

  insert into mizizi_private.case_receipt_links (
    workspace_id,case_id,relation_type,authority_schema,
    authority_object_type,authority_id,authority_fingerprint,
    linked_by_actor_key,link_reason
  ) values (
    p_workspace_id,p_case_id,'evidence','platform_private',
    'registry_evidence_assertions',v_evidence.id,v_fingerprint,
    'system:mizizi',
    'Linked immutable private Recording research evidence to exact governed MIZIZI case.'
  ) on conflict (case_id,relation_type,authority_schema,authority_object_type,authority_id)
    do nothing;
  select l.* into strict v_link from mizizi_private.case_receipt_links l
    where l.case_id=p_case_id and l.relation_type='evidence'
      and l.authority_schema='platform_private'
      and l.authority_object_type='registry_evidence_assertions'
      and l.authority_id=v_evidence.id for share;
  if v_link.workspace_id<>p_workspace_id
     or v_link.authority_fingerprint<>v_fingerprint
     or v_link.linked_by_actor_key<>'system:mizizi' then
    raise exception 'Existing Recording evidence receipt drift'
      using errcode='23514';
  end if;
  return v_evidence.id;
end
$fn$;



-- A single bound revision number, not broad SELECT on MIZIZI case tables.
create function mizizi_private.read_recording_research_case_revision_v1(
  p_case_id uuid, p_workspace_id uuid, p_recording_id uuid
) returns integer language plpgsql stable security definer
set search_path = pg_catalog
as $fn$
declare v_revision integer;
begin
  perform mizizi_private.assert_executor_v1();
  if session_user <> 'mizizi_executor' then
    raise exception 'Recording case revision requires JIT MIZIZI executor'
      using errcode='42501';
  end if;
  select c.revision into v_revision from mizizi_private.cases c
    where c.id=p_case_id and c.workspace_id=p_workspace_id
      and c.subject_type='recording' and c.subject_id=p_recording_id
      and c.claim_family_key='recording_research'
      and c.case_state in ('open','in_progress')
      and c.current_stage='research';
  if v_revision is null then
    raise exception 'Recording case not current for research' using errcode='55000';
  end if;
  return v_revision;
end
$fn$;

-- Narrow, read-only lead lookup for the already approved MIZIZI JIT role.
-- Never exports receipt IDs, ranking, source scores or private evidence bodies.
create function mizizi_private.read_recording_research_lead_v1(
  p_workspace_id uuid, p_recording_id uuid,
  p_determination_event_id uuid, p_determination_revision integer
) returns jsonb language plpgsql stable security definer
set search_path = pg_catalog
as $fn$
declare
  v_event platform_private.charts2_recording_determination_events_v1%rowtype;
  v_title text;
  v_artist text;
  v_leads jsonb;
begin
  perform mizizi_private.assert_executor_v1();
  if session_user <> 'mizizi_executor' then
    raise exception 'Recording research leads require the JIT MIZIZI executor'
      using errcode='42501';
  end if;
  perform 1 from mizizi_private.workspaces w
    where w.id=p_workspace_id and w.workspace_key='wakilisha-internal'
      and w.workspace_kind='internal' and w.status='active';
  if not found then
    raise exception 'Recording research workspace denied' using errcode='42501';
  end if;
  select d.* into v_event
    from platform_private.charts2_recording_determination_events_v1 d
    where d.recording_id=p_recording_id
    order by d.revision desc limit 1;
  if not found or v_event.id is distinct from p_determination_event_id
     or v_event.revision is distinct from p_determination_revision
     or v_event.state <> 'confirmed' then
    raise exception 'Recording research determination is stale or revoked'
      using errcode='55000';
  end if;
  select a->>'value' into v_title
    from pg_catalog.jsonb_array_elements(v_event.assertions) x(a)
    where a->>'field'='title' limit 1;
  select a->>'value' into v_artist
    from pg_catalog.jsonb_array_elements(v_event.assertions) x(a)
    where a->>'field'='artist_display' limit 1;
  if nullif(pg_catalog.btrim(v_title),'') is null or
     nullif(pg_catalog.btrim(v_artist),'') is null then
    raise exception 'Recording research lacks reviewed title or artist labels'
      using errcode='55000';
  end if;
  select coalesce(pg_catalog.jsonb_agg(distinct
    pg_catalog.jsonb_build_object(
      'provider','apple_music',
      'objectId',a->>'provider_track_id'
    )),'[]'::jsonb)
    into v_leads
    from pg_catalog.jsonb_array_elements(v_event.appearances) x(a)
    where a->>'provider_key'='apple_music'
      and a->>'source_key'='apple_ke'
      and nullif(a->>'provider_track_id','') is not null;
  return pg_catalog.jsonb_build_object(
    'recordingId',p_recording_id,
    'determinationEventId',v_event.id,
    'determinationRevision',v_event.revision,
    'title',v_title,'artist',v_artist,'leads',v_leads
  );
end
$fn$;

revoke all on function
  mizizi_private.read_recording_research_case_revision_v1(uuid,uuid,uuid),
  mizizi_private.read_recording_research_lead_v1(uuid,uuid,uuid,integer),
  mizizi_private.open_recording_research_case_v1(uuid,uuid,uuid,integer,text),
  mizizi_private.record_recording_research_evidence_v1(
    uuid,uuid,integer,uuid,uuid,integer,text,jsonb,text,text,text,text,
    text,timestamptz,text,text,text,text
  )
  from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function
  mizizi_private.open_recording_research_case_v1(uuid,uuid,uuid,integer,text),
  mizizi_private.record_recording_research_evidence_v1(
    uuid,uuid,integer,uuid,uuid,integer,text,jsonb,text,text,text,text,
    text,timestamptz,text,text,text,text
  )
  to mizizi_executor;
commit;

     or p_territory is null or p_territory !~ '^[A-Z]{2}$'
     or p_source_ref is null or length(btrim(p_source_ref))=0
     or octet_length(p_source_ref)>2000
     or p_source_payload_fingerprint is null
     or p_source_payload_fingerprint !~ '^[0-9a-f]{64}$'
     or p_observed_at is null or p_observed_at>clock_timestamp()
     or p_lineage_key is null or length(btrim(p_lineage_key))=0
     or octet_length(p_lineage_key)>500
     or p_source_use_basis is null
     or p_source_use_basis not in (
       'first_party','documented_consent','documented_contract','open_license'
     )
     or p_source_use_detail is null
     or length(btrim(p_source_use_detail)) not between 12 and 4000
     or p_verification_ref is null
     or length(btrim(p_verification_ref)) not between 12 and 1000
  then
    raise exception 'Invalid or unproven Recording research evidence'
      using errcode='22023';
  end if;

  select c.* into v_case from mizizi_private.cases c
   where c.id=p_case_id and c.workspace_id=p_workspace_id for update;
  if not found or v_case.subject_type <> 'recording'
     or v_case.subject_id <> p_recording_id
     or v_case.claim_family_key <> 'recording_research'
     or v_case.revision <> p_case_revision
     or v_case.case_state not in ('open','in_progress')
     or v_case.current_stage <> 'research' then
    raise exception 'Recording case revision or stage is not authorised'
      using errcode='55000';
  end if;

  select d.* into v_event from
    platform_private.charts2_recording_determination_events_v1 d
   where d.recording_id=p_recording_id
   order by d.revision desc limit 1 for share;
  if not found or v_event.id is distinct from p_determination_event_id
     or v_event.revision is distinct from p_determination_revision
     or v_event.state <> 'confirmed' then
    raise exception 'Recording determination is stale or revoked'
      using errcode='55000';
  end if;

  v_claim := jsonb_build_object(
    'contract','mizizi.recording_research_evidence.v1',
    'determination_event_id',p_determination_event_id,
    'determination_revision',p_determination_revision,
    'case_id',p_case_id,'case_revision',p_case_revision,
    'provider',p_provider,'provider_object_id',p_provider_object_id,
    'territory',p_territory,'observation',p_observation,
    'verification_ref',p_verification_ref,
    'publication_state','held','playback_state','not_authorized'
  );
  if octet_length(v_claim::text)>16384 then
    raise exception 'Recording assertion exceeds private evidence limit'
      using errcode='22023';
  end if;
  v_fingerprint := encode(extensions.digest(convert_to(
    jsonb_build_object('subject',p_recording_id,'claim_key',p_claim_key,
      'claim',v_claim,'source_ref',p_source_ref,
      'source_payload_fingerprint',p_source_payload_fingerprint,
      'observed_at',p_observed_at,'lineage_key',p_lineage_key,
      'source_use_basis',p_source_use_basis,
      'source_use_detail',p_source_use_detail)::text,
    'UTF8'),'sha256'),'hex');

  insert into platform_private.registry_evidence_assertions (
    subject_type,subject_id,claim_key,claim_payload,trust_class,
    source_kind,source_ref,source_payload_fingerprint,observed_at,
    recorded_by_principal_key,assertion_fingerprint,originator_ref,
    upstream_source_ref,lineage_key,verification_method,
    source_use_basis,source_use_detail
  ) values (
    'recording',p_recording_id,p_claim_key,v_claim,'EXTERNAL_EVIDENCE',
    'provider_api',p_source_ref,p_source_payload_fingerprint,p_observed_at,
    'system:mizizi',v_fingerprint,
    'mizizi:recording_case:'||p_case_id::text,
    p_source_ref,p_lineage_key,'provider_object_review',
    p_source_use_basis,p_source_use_detail
  ) on conflict (assertion_fingerprint) do nothing;
  select e.* into strict v_evidence
    from platform_private.registry_evidence_assertions e
   where e.assertion_fingerprint=v_fingerprint for share;
  if v_evidence.subject_type<>'recording'
     or v_evidence.subject_id<>p_recording_id
     or v_evidence.claim_key<>p_claim_key
     or v_evidence.claim_payload<>v_claim
     or v_evidence.source_ref<>p_source_ref
     or v_evidence.source_payload_fingerprint<>p_source_payload_fingerprint
     or v_evidence.source_use_basis is distinct from p_source_use_basis
     or v_evidence.source_use_detail is distinct from p_source_use_detail then
    raise exception 'Existing immutable Recording assertion fingerprint drift'
      using errcode='23514';
  end if;

  insert into mizizi_private.case_receipt_links (
    workspace_id,case_id,relation_type,authority_schema,
    authority_object_type,authority_id,authority_fingerprint,
    linked_by_actor_key,link_reason
  ) values (
    p_workspace_id,p_case_id,'evidence','platform_private',
    'registry_evidence_assertions',v_evidence.id,v_fingerprint,
    'system:mizizi',
    'Linked immutable private Recording research evidence to exact governed MIZIZI case.'
  ) on conflict (case_id,relation_type,authority_schema,authority_object_type,authority_id)
    do nothing;
  select l.* into strict v_link from mizizi_private.case_receipt_links l
    where l.case_id=p_case_id and l.relation_type='evidence'
      and l.authority_schema='platform_private'
      and l.authority_object_type='registry_evidence_assertions'
      and l.authority_id=v_evidence.id for share;
  if v_link.workspace_id<>p_workspace_id
     or v_link.authority_fingerprint<>v_fingerprint
     or v_link.linked_by_actor_key<>'system:mizizi' then
    raise exception 'Existing Recording evidence receipt drift'
      using errcode='23514';
  end if;
  return v_evidence.id;
end
$fn$;



-- A single bound revision number, not broad SELECT on MIZIZI case tables.
create function mizizi_private.read_recording_research_case_revision_v1(
  p_case_id uuid, p_workspace_id uuid, p_recording_id uuid
) returns integer language plpgsql stable security definer
set search_path = pg_catalog
as $fn$
declare v_revision integer;
begin
  perform mizizi_private.assert_executor_v1();
  if session_user <> 'mizizi_executor' then
    raise exception 'Recording case revision requires JIT MIZIZI executor'
      using errcode='42501';
  end if;
  select c.revision into v_revision from mizizi_private.cases c
    where c.id=p_case_id and c.workspace_id=p_workspace_id
      and c.subject_type='recording' and c.subject_id=p_recording_id
      and c.claim_family_key='recording_research'
      and c.case_state in ('open','in_progress')
      and c.current_stage='research';
  if v_revision is null then
    raise exception 'Recording case not current for research' using errcode='55000';
  end if;
  return v_revision;
end
$fn$;

-- Narrow, read-only lead lookup for the already approved MIZIZI JIT role.
-- Never exports receipt IDs, ranking, source scores or private evidence bodies.
create function mizizi_private.read_recording_research_lead_v1(
  p_workspace_id uuid, p_recording_id uuid,
  p_determination_event_id uuid, p_determination_revision integer
) returns jsonb language plpgsql stable security definer
set search_path = pg_catalog
as $fn$
declare
  v_event platform_private.charts2_recording_determination_events_v1%rowtype;
  v_title text;
  v_artist text;
  v_leads jsonb;
begin
  perform mizizi_private.assert_executor_v1();
  if session_user <> 'mizizi_executor' then
    raise exception 'Recording research leads require the JIT MIZIZI executor'
      using errcode='42501';
  end if;
  perform 1 from mizizi_private.workspaces w
    where w.id=p_workspace_id and w.workspace_key='wakilisha-internal'
      and w.workspace_kind='internal' and w.status='active';
  if not found then
    raise exception 'Recording research workspace denied' using errcode='42501';
  end if;
  select d.* into v_event
    from platform_private.charts2_recording_determination_events_v1 d
    where d.recording_id=p_recording_id
    order by d.revision desc limit 1;
  if not found or v_event.id is distinct from p_determination_event_id
     or v_event.revision is distinct from p_determination_revision
     or v_event.state <> 'confirmed' then
    raise exception 'Recording research determination is stale or revoked'
      using errcode='55000';
  end if;
  select a->>'value' into v_title
    from pg_catalog.jsonb_array_elements(v_event.assertions) x(a)
    where a->>'field'='title' limit 1;
  select a->>'value' into v_artist
    from pg_catalog.jsonb_array_elements(v_event.assertions) x(a)
    where a->>'field'='artist_display' limit 1;
  if nullif(pg_catalog.btrim(v_title),'') is null or
     nullif(pg_catalog.btrim(v_artist),'') is null then
    raise exception 'Recording research lacks reviewed title or artist labels'
      using errcode='55000';
  end if;
  select coalesce(pg_catalog.jsonb_agg(distinct
    pg_catalog.jsonb_build_object(
      'provider','apple_music',
      'objectId',a->>'provider_track_id'
    )),'[]'::jsonb)
    into v_leads
    from pg_catalog.jsonb_array_elements(v_event.appearances) x(a)
    where a->>'provider_key'='apple_music'
      and a->>'source_key'='apple_ke'
      and nullif(a->>'provider_track_id','') is not null;
  return pg_catalog.jsonb_build_object(
    'recordingId',p_recording_id,
    'determinationEventId',v_event.id,
    'determinationRevision',v_event.revision,
    'title',v_title,'artist',v_artist,'leads',v_leads
  );
end
$fn$;

revoke all on function
  mizizi_private.read_recording_research_case_revision_v1(uuid,uuid,uuid),
  mizizi_private.read_recording_research_lead_v1(uuid,uuid,uuid,integer),
  mizizi_private.open_recording_research_case_v1(uuid,uuid,uuid,integer,text),
  mizizi_private.record_recording_research_evidence_v1(
    uuid,uuid,integer,uuid,uuid,integer,text,jsonb,text,text,text,text,
    text,timestamptz,text,text,text,text
  )
  from public,anon,authenticated,service_role,mizizi_executor;
grant execute on function
  mizizi_private.open_recording_research_case_v1(uuid,uuid,uuid,integer,text),
  mizizi_private.record_recording_research_evidence_v1(
    uuid,uuid,integer,uuid,uuid,integer,text,jsonb,text,text,text,text,
    text,timestamptz,text,text,text,text
  )
  to mizizi_executor;
commit;
