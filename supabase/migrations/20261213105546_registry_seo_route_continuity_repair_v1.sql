-- #1377 exact reviewed Track route continuity repair. No data mutation on migration.
-- Only the six pinned Track subjects can be acted on by the public adapter.
-- Existing typed grant, immutable evidence/review, write ledger and Artist materialization
-- primitives are reused; the Discography executor is intentionally not given fabricated
-- Discography plans. Credit changes preserve relation UUIDs, provenance and roles.

insert into platform_private.system_actors(actor_key,label,actor_kind,status,capability_profile)
values ('registry_seo_route_repair_admin','Registry SEO route continuity review broker','automation','active',
  '{"domain":"registry","authority_mode":"human_exact_grant","operation_family":"registry.seo_route_repair","operation_versions":{"registry.artist.create":1,"registry.track_artist_credit_set.replace":1},"required_user_capability":"manage_registry"}'::jsonb);
insert into platform_private.system_actor_executor_bindings(actor_key,executor_kind,executor_key,status)
values ('registry_seo_route_repair_admin','database_role','authenticator','active');

create table platform_private.registry_seo_route_repair_receipt_v1 (
  batch_key text primary key check (batch_key='issue-1377-six-tracks-v1'),
  reviewed_by uuid not null,
  receipt jsonb not null check (jsonb_typeof(receipt)='object'),
  created_at timestamptz not null default now()
);
alter table platform_private.registry_seo_route_repair_receipt_v1 enable row level security;
revoke all on table platform_private.registry_seo_route_repair_receipt_v1 from public,anon,authenticated,service_role;

create function platform_private.registry_seo_route_repair_spec_v1() returns jsonb
language sql immutable set search_path=pg_catalog as $sql$
  select $manifest$[
  {
    "id": "300e9bbe-cd77-4706-addc-31ed83bdc940",
    "slug": "chocha",
    "title": "Chocha",
    "isrc": "QZPYN2373595",
    "provider": "1700663235",
    "updated_at": "2026-07-14 11:03:06.174124+00",
    "credit_pin": "6baef09479cf0eb76a4046b039e0a287deefdc25a15c6ed2409f8290a7126de1",
    "canonical_artist": "scooby-lincos",
    "new_artist": "Scooby Lincos",
    "provider_artist": "1420274109",
    "source_url": "https://music.apple.com/us/artist/scoobylincos/1420274109",
    "order": {
      "scooby-lincos": 1
    },
    "old_path": "/tracks/scooby-lincos/chocha"
  },
  {
    "id": "6842cec3-9a13-4647-8545-58f5a6fe82e0",
    "slug": "njoo",
    "title": "Njoo",
    "isrc": "GBLFP1572882",
    "provider": "1089286848",
    "updated_at": "2026-07-14 11:03:06.174124+00",
    "credit_pin": "c7b7f093c76e24fefea86b1d6f603cef4d236c845e8da4e509881b62d587ec70",
    "canonical_artist": "binti",
    "new_artist": "Binti",
    "provider_artist": null,
    "source_url": "https://music.apple.com/us/album/mahaba-swahili-love-story-vol-1/1089285433",
    "order": {
      "binti": 1
    },
    "old_path": "/tracks/binti/njoo"
  },
  {
    "id": "6b8c6cc3-e96d-434b-a1a1-945d7a5fd067",
    "slug": "boys-mamako-alikukanya-beat",
    "title": "Boys Mamako Alikukanya (Beat) [feat. Iphoolish]",
    "isrc": "USA2P2641180",
    "provider": "6783357511",
    "updated_at": "2026-10-04 16:42:41.21926+00",
    "credit_pin": "650f3a3e6ac8a0c403d1b6b686c0922ae47f17d9e052a5e1e2507c4c4f89c53c",
    "canonical_artist": "joefes",
    "new_artist": null,
    "source_url": "https://www.youtube.com/watch?v=VtoG7TwYCY4",
    "order": {
      "joefes": 1,
      "theluchi": 2,
      "unspoken-salaton": 3,
      "iphoolish": 4
    },
    "old_path": "/tracks/joefes/boys-mamako-alikukanya-beat"
  },
  {
    "id": "a0eafc8e-46d7-4f40-881e-e9b0991c7b8f",
    "slug": "gynecologue",
    "title": "Gynecologue",
    "isrc": "FR0Z50084665",
    "provider": "1615996390",
    "updated_at": "2026-07-14 11:03:06.174124+00",
    "credit_pin": "020fa0fa39357479d1e46557236b8a381cb47ece9e14a8f16d175c004cc1a4df",
    "canonical_artist": "dr-chimano",
    "new_artist": "Dr Chimano",
    "provider_artist": "1270789124",
    "source_url": "https://music.apple.com/us/artist/dr-chimano/1270789124",
    "order": {
      "dr-chimano": 1
    },
    "old_path": "/tracks/dr-chimano/gynecologue"
  },
  {
    "id": "bf07aeb7-8e7d-4092-b819-36cf7b43a1ff",
    "slug": "longo-longo",
    "title": "Longo Longo",
    "isrc": "QZHZ32655057",
    "provider": "6766945295",
    "updated_at": "2026-06-24 19:44:01.64694+00",
    "credit_pin": "96ff18e6000f83bbab33c6dcdd6f86278b790b26d367360d072558ce339d4608",
    "canonical_artist": "we-are-nubia",
    "new_artist": null,
    "source_url": "https://music.apple.com/us/album/longo-longo-single/6766945294",
    "order": {
      "we-are-nubia": 1,
      "xenia-manasseh": 2
    },
    "old_path": "/tracks/we-are-nubia/longo-longo"
  },
  {
    "id": "cfdd9175-1869-4767-af83-c5c55454119d",
    "slug": "boys-mamako-alikukanya-vocals",
    "title": "Boys Mamako Alikukanya (Vocals) [feat. Iphoolish]",
    "isrc": "USA2P2641179",
    "provider": "6783357510",
    "updated_at": "2026-10-04 16:42:41.21926+00",
    "credit_pin": "726ac2a7c53881c5d4913790a7a5191f75240210a759fdaf2db0c0a907240c41",
    "canonical_artist": "joefes",
    "new_artist": null,
    "source_url": "https://audiomack.com/joefes/album/boys-mamako-alikukanya-4148441",
    "order": {
      "joefes": 1,
      "theluchi": 2,
      "unspoken-salaton": 3,
      "iphoolish": 4
    },
    "old_path": "/tracks/joefes/boys-mamako-alikukanya-vocals"
  }
]$manifest$::jsonb;
$sql$;

-- Issue a caller-bound, exact-target grant using the existing typed operation and
-- review-event substrate. This helper is private and not a general RPC.
create function platform_private.registry_seo_route_repair_grant_v1(
  p_operation text, p_type text, p_id uuid, p_payload jsonb,
  p_claim jsonb, p_expected text, p_max integer
) returns uuid language plpgsql set search_path=pg_catalog as $fn$
declare
  v_user uuid:=auth.uid();
  v_actor constant text:='registry_seo_route_repair_admin';
  v_op platform_private.registry_operation_types%rowtype;
  v_evidence uuid; v_assertion text; v_source text; v_source_hash text;
  v_plan jsonb; v_grant uuid; v_case uuid; v_review uuid;
  v_target_hash text; v_policy text;
begin
  if v_user is null or session_user<>'authenticator'
     or not coalesce(public.current_user_has_capability('manage_registry'),false) then
    raise exception using errcode='42501',message='Authenticated Registry admin required';
  end if;
  if not ((p_operation='registry.artist.create' and p_type='artist' and p_expected is null and p_max=1)
    or (p_operation='registry.track_artist_credit_set.replace' and p_type='track' and p_expected is not null and p_max between 1 and 4)) then
    raise exception 'Route repair grant outside reviewed contract';
  end if;
  if not exists (select 1 from platform_private.system_actors a where a.actor_key=v_actor and a.status='active')
    or not exists (select 1 from platform_private.system_actor_executor_bindings b where b.actor_key=v_actor and b.executor_kind='database_role' and b.executor_key=session_user and b.status='active') then
    raise exception using errcode='42501',message='Route repair broker disabled';
  end if;
  select * into strict v_op from platform_private.registry_operation_types
    where operation_key=p_operation and operation_version=1 and enabled;
  if not v_op.requires_human_approval or not v_op.requires_verifier or v_op.max_targets<>1
     or p_max>v_op.max_rows_ceiling or v_op.max_grant_ttl_seconds<300
     or not (p_type=any(v_op.allowed_subject_types))
     or v_op.requires_existing_target is distinct from (p_expected is not null)
     or (p_expected is not null and p_expected is distinct from platform_private.registry_subject_state_fingerprint(p_type,p_id)) then
    raise exception 'Route repair typed operation/state drift';
  end if;
  v_source:='github:bjuta/wakilisha#1377:route-repair-v1:'||p_id::text;
  v_source_hash:=platform_private.registry_plan_fingerprint(p_claim);
  v_assertion:=platform_private.registry_plan_fingerprint(jsonb_build_object(
    'subject_type',p_type,'subject_id',p_id,'claim_key',p_operation,
    'claim_payload',p_claim,'trust_class','INTERNAL_FACT','source_kind','registry_seo_route_review',
    'source_ref',v_source,'source_payload_fingerprint',v_source_hash,'recorded_by_principal_key','user:'||v_user));
  insert into platform_private.registry_evidence_assertions(
    subject_type,subject_id,claim_key,claim_payload,trust_class,source_kind,source_ref,
    source_payload_fingerprint,observed_at,recorded_by_principal_key,assertion_fingerprint
  ) values (p_type,p_id,p_operation,p_claim,'INTERNAL_FACT','registry_seo_route_review',v_source,
    v_source_hash,now(),'user:'||v_user,v_assertion) returning id into v_evidence;
  v_policy:=case when p_type='artist' then 'registry-materialization-v1' else 'registry-seo-route-repair-v1' end;
  v_plan:=p_payload||jsonb_build_object('operation_key',p_operation,'operation_version',1,
    'evidence_assertion_id',v_evidence,'evidence_assertion_fingerprint',v_assertion,
    'trust_class','INTERNAL_FACT','policy_ruleset_version',v_policy);
  v_target_hash:=platform_private.registry_plan_fingerprint(jsonb_build_array(jsonb_build_object(
    'subject_type',p_type,'subject_id',p_id::text,'expected_state_fingerprint',p_expected)));
  insert into platform_private.registry_execution_grants(
    actor_key,capability_key,system_actor_capability_grant_id,operation_key,operation_version,
    plan_payload,plan_fingerprint,target_set_fingerprint,max_rows,idempotency_key,status,
    issued_by_user_id,issued_by_principal_key,policy_ruleset_version,required_user_capability_key,issued_at,expires_at
  ) values (v_actor,v_op.capability_key,null,p_operation,1,v_plan,
    platform_private.registry_plan_fingerprint(v_plan),v_target_hash,p_max,
    'seo-route-repair-v1:'||p_id::text||':'||v_source_hash,'active',v_user,'user:'||v_user,
    v_policy,'manage_registry',now(),now()+interval '5 minutes') returning id into v_grant;
  insert into platform_private.registry_execution_grant_targets(execution_grant_id,subject_type,subject_id,expected_state_fingerprint)
  values(v_grant,p_type,p_id,p_expected);
  if platform_private.registry_execution_target_set_fingerprint(v_grant) is distinct from v_target_hash then
    raise exception 'Route repair target fingerprint drift';
  end if;
  v_case:=platform_private.ensure_registry_review_case_v1(p_type,p_id,p_operation,1,v_evidence);
  v_review:=platform_private.record_registry_review_decision_v1(v_case,'approved',
    'Authenticated explicit approval of the fixed #1377 route continuity evidence; preserve active recording identities and all credited Artists.',
    'user:'||v_user,v_grant);
  if v_review is null then raise exception 'Route repair approval receipt missing'; end if;
  return v_grant;
end
$fn$;

-- Independent verifier reads the persisted complete set and linked write event.
-- No caller-provided PASS or arbitrary approval paths.
create function platform_private.registry_seo_route_repair_verify_credit_v1(p_operation_id uuid)
returns text language plpgsql set search_path=pg_catalog as $fn$
declare
  o platform_private.registry_mutation_operations%rowtype;
  g platform_private.registry_execution_grants%rowtype;
  t platform_private.registry_execution_grant_targets%rowtype;
  a jsonb;
begin
  select * into strict o from platform_private.registry_mutation_operations where id=p_operation_id for update;
  select * into strict g from platform_private.registry_execution_grants where id=o.execution_grant_id;
  select * into strict t from platform_private.registry_execution_grant_targets where execution_grant_id=g.id;
  if o.actor_key<>'registry_seo_route_repair_admin' or g.actor_key<>o.actor_key
     or o.operation_key<>'registry.track_artist_credit_set.replace' or o.operation_version<>1
     or g.policy_ruleset_version<>'registry-seo-route-repair-v1'
     or g.issued_by_user_id is distinct from auth.uid() or t.subject_type<>'track'
     or o.status<>'succeeded' or o.affected_rows<>g.max_rows
     or o.plan_fingerprint is distinct from g.plan_fingerprint
     or g.plan_fingerprint is distinct from platform_private.registry_plan_fingerprint(g.plan_payload)
     or platform_private.registry_subject_state_fingerprint('track',t.subject_id) is distinct from t.expected_state_fingerprint then
    raise exception 'Route repair verifier authority mismatch';
  end if;
  a:=platform_private.registry_track_artist_credit_set_v1(t.subject_id);
  if a is distinct from g.plan_payload->'final_set'
    or platform_private.registry_discography_set_fingerprint_v1(a) is distinct from g.plan_payload->>'final_set_fingerprint' then
    raise exception 'Route repair independent credit set mismatch';
  end if;
  if (select count(*) from platform_private.registry_operation_write_events l
       join public.registry_canonical_write_events e on e.id=l.canonical_write_event_id
       where l.operation_id=o.id and e.registry_entity_type='track'
         and e.registry_entity_id=t.subject_id::text and e.source_table='platform_private.registry_evidence_assertions'
         and e.source_suggestion_id=g.plan_payload->>'evidence_assertion_id'
         and e.actor='system:registry_seo_route_repair_admin' and e.status='succeeded'
         and e.before_value=g.plan_payload->'current_set' and e.after_value=g.plan_payload->'final_set')<>1 then
    raise exception 'Route repair write-event causality mismatch';
  end if;
  update platform_private.registry_mutation_operations set verifier_status='passed',
    result_payload=result_payload||jsonb_build_object('verification',jsonb_build_object('status','passed','verified_at',now())),
    updated_at=now() where id=o.id;
  return 'passed';
end
$fn$;

-- Keep exact SQL route verification aligned with public-music-route.ts. The local
-- acceptance additionally runs the actual TypeScript buildCanonicalTrackRoutes.
create function platform_private.registry_seo_route_repair_slug_v1(p text) returns text
language sql immutable set search_path=pg_catalog as $sql$
  select left(trim(both '-' from regexp_replace(lower(coalesce(p,'')),'[^a-z0-9]+','-','g')),200);
$sql$;
create function platform_private.registry_seo_route_repair_semantic_v1(p_slug text,p_title text,p_artist text) returns text
language sql immutable set search_path=pg_catalog as $sql$
  with s as (select platform_private.registry_seo_route_repair_slug_v1(p_slug) stored,
    platform_private.registry_seo_route_repair_slug_v1(p_title) title,
    platform_private.registry_seo_route_repair_slug_v1(p_artist) artist)
  select case when stored='' then title when title='' or artist='' then stored
    when stored=title or stored=title||'-'||artist or starts_with(stored,title||'-'||artist||'-')
       or stored=artist||'-'||title or starts_with(stored,artist||'-'||title||'-') then title else stored end from s;
$sql$;
create function platform_private.registry_seo_route_repair_verify_routes_v1() returns jsonb
language plpgsql set search_path=pg_catalog as $fn$
declare c jsonb; r record; v_count integer; v_result jsonb:='[]';
begin
  for c in select value from jsonb_array_elements(platform_private.registry_seo_route_repair_spec_v1()) loop
    select a.artist_id,a.artist_slug,t.slug,t.title,t.id into r
    from public.registry_tracks t join public.registry_track_artists a on a.track_id=t.id
    where t.id=(c->>'id')::uuid and t.status='active' and a.status='active' and a.is_primary
      and a.artist_id is not null and nullif(a.artist_slug,'') is not null
    order by a.credit_order,a.artist_id limit 1;
    if not found or r.artist_slug is distinct from c->>'canonical_artist'
      or '/tracks/'||r.artist_slug||'/'||platform_private.registry_seo_route_repair_semantic_v1(r.slug,r.title,r.artist_slug)
         is distinct from c->>'old_path' then raise exception 'Route repair canonical route mismatch: %',c->>'id'; end if;
    if (select count(*) from public.registry_track_artists a where a.artist_slug=r.artist_slug and a.status='active' and a.is_primary)>500 then
      raise exception 'Route repair scoped lookup exceeds reader bound: %',r.artist_slug;
    end if;
    select count(distinct t.id) into v_count from public.registry_tracks t join public.registry_track_artists a on a.track_id=t.id
      where a.artist_slug=r.artist_slug and a.status='active' and a.is_primary and t.status='active'
        and (platform_private.registry_seo_route_repair_slug_v1(t.slug)=c->>'slug'
          or platform_private.registry_seo_route_repair_semantic_v1(t.slug,t.title,r.artist_slug)=c->>'slug');
    if v_count<>1 then raise exception 'Route repair canonical route ambiguous: %',c->>'old_path'; end if;
    if not exists (select 1 from public.registry_artists a where a.id=r.artist_id and a.slug=r.artist_slug and a.status='active') then
      raise exception 'Route repair canonical Artist not active'; end if;
    v_result:=v_result||jsonb_build_array(jsonb_build_object('track_id',r.id,'path',c->>'old_path','artist_id',r.artist_id,
      'credit_fingerprint',platform_private.registry_discography_set_fingerprint_v1(platform_private.registry_track_artist_credit_set_v1(r.id))));
  end loop;
  return v_result;
end
$fn$;

create function public.admin_reconcile_seo_route_continuity_v1(p_approval text) returns jsonb
language plpgsql security definer set search_path=pg_catalog as $fn$
declare
  v_user uuid:=auth.uid();
  c jsonb; row_old jsonb; row_new jsonb; current_set jsonb; final_set jsonb;
  v_track public.registry_tracks%rowtype; v_artist public.registry_artists%rowtype;
  v_artist_id uuid; v_track_id uuid; v_normal text; v_collision jsonb;
  v_grant uuid; v_begin record; v_execute record; v_verify record; v_event uuid;
  v_rows integer; v_changed integer; v_expected integer;
  v_track_hash text; v_claim jsonb; v_plan jsonb; v_receipt jsonb; v_routes jsonb;
  v_operations jsonb:='[]'; v_artists jsonb:='[]';
  v_actor constant text:='registry_seo_route_repair_admin';
begin
  if v_user is null or session_user<>'authenticator'
    or not coalesce(public.current_user_has_capability('manage_registry'),false) then
    raise exception using errcode='42501',message='Authenticated Registry admin required';
  end if;
  if p_approval is distinct from 'APPROVE ISSUE 1377 SIX TRACKS' then
    raise exception using errcode='22023',message='Explicit exact-batch approval required';
  end if;
  if not pg_try_advisory_xact_lock(hashtextextended('issue-1377-six-tracks-v1',0)) then
    raise exception using errcode='55P03',message='Route repair already running';
  end if;
  -- Short, fail-fast locks prevent new competing scoped credits or Artist identities
  -- appearing between the preimage and postimage. No network calls inside this RPC.
  lock table public.registry_artists,public.registry_artist_aliases,public.registry_tracks,public.registry_track_artists in share row exclusive mode nowait;
  select receipt into v_receipt from platform_private.registry_seo_route_repair_receipt_v1 where batch_key='issue-1377-six-tracks-v1';
  if found then
    v_routes:=platform_private.registry_seo_route_repair_verify_routes_v1();
    if v_routes is distinct from v_receipt->'routes' then raise exception 'Completed route repair has drifted; do not replay'; end if;
    return v_receipt||jsonb_build_object('idempotent_replay',true);
  end if;
  -- All six identity and complete credit-set preimages must be current before ANY write.
  for c in select value from jsonb_array_elements(platform_private.registry_seo_route_repair_spec_v1()) loop
    select * into strict v_track from public.registry_tracks where id=(c->>'id')::uuid for update;
    if v_track.slug is distinct from c->>'slug' or v_track.title is distinct from c->>'title'
      or v_track.isrc is distinct from c->>'isrc' or v_track.status<>'active'
      or v_track.metadata->>'apple_music_track_id' is distinct from c->>'provider'
      or v_track.updated_at is distinct from (c->>'updated_at')::timestamptz then
      raise exception using errcode='40001',message='Track identity preimage drift: '||(c->>'id');
    end if;
    current_set:=platform_private.registry_track_artist_credit_set_v1(v_track.id);
    if platform_private.registry_discography_set_fingerprint_v1(current_set) is distinct from c->>'credit_pin' then
      raise exception using errcode='40001',message='Track credit preimage drift: '||(c->>'id');
    end if;
    if c->>'new_artist' is not null then
      v_artist_id:=platform_private.registry_discography_deterministic_uuid_v1('seo.route.repair.artist',c->>'canonical_artist');
      if platform_private.registry_artist_creation_collision_state_v1(v_artist_id,c->>'new_artist')<>'[]'::jsonb
        or exists(select 1 from public.registry_artist_aliases a where a.alias_slug=c->>'canonical_artist'
          or lower(a.alias_display_name)=lower(c->>'new_artist')) then
        raise exception using errcode='40001',message='New Artist identity collision: '||(c->>'canonical_artist');
      end if;
    end if;
    if exists (select 1 from jsonb_array_elements(current_set) x where x->>'artist_id' is not null
      and not exists (select 1 from public.registry_artists a where a.id=(x->>'artist_id')::uuid
        and a.slug=x->>'artist_slug' and a.status='active')) then
      raise exception 'Existing Artist binding no longer current: %',c->>'id';
    end if;
  end loop;
  -- Materialize three distinct, minimal reviewed Artist identities. The standard
  -- materialization verifier must pass before existing audited profile activation.
  for c in select value from jsonb_array_elements(platform_private.registry_seo_route_repair_spec_v1()) where value->>'new_artist' is not null loop
    v_artist_id:=platform_private.registry_discography_deterministic_uuid_v1('seo.route.repair.artist',c->>'canonical_artist');
    v_normal:=platform_private.registry_identity_normalize_text_v1(c->>'new_artist');
    v_collision:=platform_private.registry_artist_creation_collision_state_v1(v_artist_id,c->>'new_artist');
    if platform_private.registry_artist_creation_slug_v1(c->>'new_artist') is distinct from c->>'canonical_artist' or v_collision<>'[]'::jsonb then
      raise exception 'Artist materialization slug or collision drift'; end if;
    v_claim:=jsonb_build_object('case',c,'decision','distinct_minimal_artist_identity','issue',1377);
    v_grant:=platform_private.registry_seo_route_repair_grant_v1('registry.artist.create','artist',v_artist_id,
      jsonb_build_object('artist_id',v_artist_id,'display_name',c->>'new_artist','normalized_name',v_normal,'slug',c->>'canonical_artist',
        'collision_state_fingerprint',platform_private.registry_identity_creation_collision_fingerprint_v1(v_collision)),v_claim,null,1);
    select * into strict v_execute from platform_private.execute_registry_materialization_v1(v_actor,v_grant);
    select * into strict v_verify from platform_private.verify_registry_materialization_v1(v_execute.operation_id);
    if v_execute.operation_status<>'succeeded' or v_verify.verifier_status<>'passed' then raise exception 'Artist creation verification failed'; end if;
    select * into strict v_artist from public.registry_artists where id=v_artist_id;
    if v_artist.status<>'draft' or v_artist.slug is distinct from c->>'canonical_artist' or v_artist.display_name is distinct from c->>'new_artist' then
      raise exception 'Artist materialization postimage mismatch'; end if;
    perform public.admin_patch_registry_artist_profile_v1(v_artist.id,jsonb_build_object('status','active'),v_artist.updated_at);
    select * into strict v_artist from public.registry_artists where id=v_artist_id;
    if v_artist.status<>'active' or v_artist.slug is distinct from c->>'canonical_artist' then raise exception 'Artist activation not verified'; end if;
    v_artists:=v_artists||jsonb_build_array(jsonb_build_object('artist_id',v_artist_id,'slug',v_artist.slug,'creation_operation_id',v_execute.operation_id));
  end loop;
  -- Six independently authorized, complete exact-set reconciliations in the same
  -- transaction. Only artist_id (null->reviewed binding) and credit_order can change.
  for c in select value from jsonb_array_elements(platform_private.registry_seo_route_repair_spec_v1()) loop
    v_track_id:=(c->>'id')::uuid;
    v_track_hash:=platform_private.registry_subject_state_fingerprint('track',v_track_id);
    current_set:=platform_private.registry_track_artist_credit_set_v1(v_track_id);
    if platform_private.registry_discography_set_fingerprint_v1(current_set) is distinct from c->>'credit_pin' then raise exception 'Credit set changed after preflight'; end if;
    final_set:='[]'; v_expected:=0;
    for row_old in select value from jsonb_array_elements(current_set) loop
      if not (c->'order' ? (row_old->>'artist_slug')) then raise exception 'Unreviewed credit in exact set'; end if;
      row_new:=row_old||jsonb_build_object('credit_order',(c->'order'->>(row_old->>'artist_slug'))::integer);
      if row_old->>'artist_id' is null then
        if c->>'new_artist' is null or row_old->>'artist_slug' is distinct from c->>'canonical_artist' then raise exception 'Unreviewed null Artist binding'; end if;
        v_artist_id:=platform_private.registry_discography_deterministic_uuid_v1('seo.route.repair.artist',c->>'canonical_artist');
        row_new:=row_new||jsonb_build_object('artist_id',v_artist_id);
      end if;
      if row_new is distinct from row_old then v_expected:=v_expected+1; end if;
      final_set:=final_set||jsonb_build_array(row_new);
    end loop;
    if v_expected not between 1 and 4 or jsonb_array_length(final_set)<>jsonb_array_length(current_set) then raise exception 'Route repair row budget drift'; end if;
    v_claim:=jsonb_build_object('case',c,'current_set',current_set,'final_set',final_set,'decision','preserve_active_track_route');
    v_plan:=jsonb_build_object('track_id',v_track_id,'current_set',current_set,'final_set',final_set,
      'current_set_fingerprint',c->>'credit_pin','final_set_fingerprint',platform_private.registry_discography_set_fingerprint_v1(final_set),
      'expected_state_fingerprint',v_track_hash,'total_rows',v_expected);
    v_grant:=platform_private.registry_seo_route_repair_grant_v1('registry.track_artist_credit_set.replace','track',v_track_id,v_plan,v_claim,v_track_hash,v_expected);
    select * into strict v_begin from platform_private.begin_registry_mutation_operation(v_actor,v_grant);
    if v_begin.operation_status<>'authorized' or v_begin.idempotent_replay then raise exception 'Unexpected credit operation state'; end if;
    update platform_private.registry_mutation_operations set status='executing',started_at=now(),updated_at=now() where id=v_begin.operation_id;
    v_changed:=0;
    for row_new in select value from jsonb_array_elements(final_set) loop
      select value into strict row_old from jsonb_array_elements(current_set) where value->>'id'=row_new->>'id';
      if row_new is distinct from row_old then
        if (row_new-array['artist_id','credit_order']) is distinct from (row_old-array['artist_id','credit_order']) then raise exception 'Unreviewed credit field change'; end if;
        update public.registry_track_artists a set artist_id=(row_new->>'artist_id')::uuid,
          credit_order=(row_new->>'credit_order')::integer,updated_at=now()
        where a.id=(row_new->>'id')::uuid and a.track_id=v_track_id
          and a.artist_id is not distinct from (row_old->>'artist_id')::uuid and a.credit_order=(row_old->>'credit_order')::integer;
        get diagnostics v_rows=row_count;
        if v_rows<>1 then raise exception 'Exact credit update did not affect one row'; end if;
        v_changed:=v_changed+v_rows;
      end if;
    end loop;
    if v_changed<>v_expected then raise exception 'Route repair row budget mismatch'; end if;
    insert into public.registry_canonical_write_events(registry_entity_type,registry_entity_id,source_suggestion_id,source_table,
      field_name,target_path,before_value,after_value,action,status,actor)
    select 'track',v_track_id::text,g.plan_payload->>'evidence_assertion_id','platform_private.registry_evidence_assertions',
      'artist_credit_set','public.registry_track_artists',current_set,final_set,'replace_exact_set','succeeded','system:'||v_actor
    from platform_private.registry_execution_grants g where g.id=v_grant returning id into v_event;
    insert into platform_private.registry_operation_write_events(operation_id,canonical_write_event_id) values(v_begin.operation_id,v_event);
    update platform_private.registry_mutation_operations set status='succeeded',affected_rows=v_changed,verifier_status='pending',
      result_payload=jsonb_build_object('subject_type','track','subject_id',v_track_id,'canonical_write_event_id',v_event,
        'final_set_fingerprint',v_plan->>'final_set_fingerprint'),completed_at=now(),updated_at=now() where id=v_begin.operation_id;
    if platform_private.registry_seo_route_repair_verify_credit_v1(v_begin.operation_id)<>'passed' then raise exception 'Credit verifier failed'; end if;
    v_operations:=v_operations||jsonb_build_array(jsonb_build_object('track_id',v_track_id,'operation_id',v_begin.operation_id,'affected_rows',v_changed,'verifier_status','passed'));
  end loop;
  v_routes:=platform_private.registry_seo_route_repair_verify_routes_v1();
  if jsonb_array_length(v_routes)<>6 or jsonb_array_length(v_operations)<>6 or jsonb_array_length(v_artists)<>3 then raise exception 'Route repair batch incomplete'; end if;
  v_receipt:=jsonb_build_object('batch','issue-1377-six-tracks-v1','status','verified','reviewed_by',v_user,
    'artists',v_artists,'operations',v_operations,'routes',v_routes,'idempotent_replay',false,'publication_activation_authority',false);
  insert into platform_private.registry_seo_route_repair_receipt_v1(batch_key,reviewed_by,receipt)
  values('issue-1377-six-tracks-v1',v_user,v_receipt);
  return v_receipt;
end
$fn$;

revoke all on function platform_private.registry_seo_route_repair_spec_v1() from public,anon,authenticated,service_role;
revoke all on function platform_private.registry_seo_route_repair_grant_v1(text,text,uuid,jsonb,jsonb,text,integer) from public,anon,authenticated,service_role;
revoke all on function platform_private.registry_seo_route_repair_verify_credit_v1(uuid) from public,anon,authenticated,service_role;
revoke all on function platform_private.registry_seo_route_repair_slug_v1(text) from public,anon,authenticated,service_role;
revoke all on function platform_private.registry_seo_route_repair_semantic_v1(text,text,text) from public,anon,authenticated,service_role;
revoke all on function platform_private.registry_seo_route_repair_verify_routes_v1() from public,anon,authenticated,service_role;
revoke all on function public.admin_reconcile_seo_route_continuity_v1(text) from public,anon,authenticated,service_role;
grant execute on function public.admin_reconcile_seo_route_continuity_v1(text) to authenticated;
