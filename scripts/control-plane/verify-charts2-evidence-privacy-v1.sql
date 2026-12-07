-- Phase 1 evidence privacy gate for unlinked local migrations.
-- All fixtures live in a rolled-back transaction; never target Production.
\set ON_ERROR_STOP on
begin;

do $charts2_verify$
declare
  v_receipt uuid;
  v_rows integer;
begin
  select count(*) into v_rows from platform_private.charts2_source_methods_v1;
  if v_rows <> 5 then
    raise exception 'charts2_method_registry_expected_five_got_%',v_rows;
  end if;
  if exists (
    select 1 from platform_private.charts2_source_methods_v1
    where review_state <> 'held' or reviewed_by is not null
       or authorization_expires_at is not null or method_revision <> 0
       or expected_depth <> case when source_key = 'shazam_ke' then 200 else 100 end
  ) then
    raise exception 'charts2_method_registry_unreviewed_admission_or_depth';
  end if;

  if has_schema_privilege('anon','platform_private','USAGE')
     or has_schema_privilege('authenticated','platform_private','USAGE')
     or has_table_privilege('anon','platform_private.charts2_capture_receipts_v1','SELECT')
     or has_table_privilege('authenticated','platform_private.charts2_capture_receipts_v1','SELECT')
     or has_table_privilege('anon','platform_private.charts2_source_methods_v1','INSERT')
     or has_table_privilege('authenticated','platform_private.charts2_source_methods_v1','UPDATE')
  then
    raise exception 'charts2_private_schema_exposed';
  end if;

  if not exists (
    select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='platform_private'
      and c.relname='charts2_capture_receipts_v1' and c.relrowsecurity
  ) then
    raise exception 'charts2_capture_rls_disabled';
  end if;

  if (select count(*) from storage.buckets where id='charts2-evidence-private-v1'
    and name='charts2-evidence-private-v1' and public=false
    and file_size_limit=4000000) <> 1
  then
    raise exception 'charts2_bucket_not_private_or_missing';
  end if;

  if exists (select 1 from pg_policies where schemaname='storage'
    and tablename='objects' and
    (coalesce(qual,'') like '%charts2-evidence-private-v1%' or
     coalesce(with_check,'') like '%charts2-evidence-private-v1%'))
  then
    raise exception 'charts2_storage_policy_granted';
  end if;

  insert into platform_private.charts2_capture_receipts_v1
    (source_key, source_endpoint, capture_mode, observed_at,
     original_object_key, original_byte_length, original_sha256,
     original_verified_at, original_content_type,
     expected_depth, observed_depth, observations, parser_version)
  values
    ('mdundo_ke','https://mdundo.com/top-charts/ke',
     'research_original_upload','2026-11-18 12:00:00+00',
     'disposable-ci/sha256/a01','100',
     repeat('a',64), now(),'text/html',100,1,
     '[{"rank":1,"provider_track_id":"fixture-1"}]'::jsonb,
     'charts2-ci-1')
  returning id into v_receipt;

  if not exists (
    select 1 from platform_private.charts2_capture_receipts_v1
    where id=v_receipt and observed_status='partial_depth'
      and candidate_only=true and can_score=false and can_publish=false
  ) then
    raise exception 'charts2_candidate_receipt_not_held';
  end if;

  begin
    update platform_private.charts2_capture_receipts_v1
    set original_byte_length=101 where id=v_receipt;
    raise exception 'charts2_unexpected_update_allowed';
  exception when others then
    if sqlerrm <> 'charts2_evidence_is_immutable' then raise; end if;
  end;

  begin
    delete from platform_private.charts2_capture_receipts_v1 where id=v_receipt;
    raise exception 'charts2_unexpected_delete_allowed';
  exception when others then
    if sqlerrm <> 'charts2_evidence_is_immutable' then raise; end if;
  end;

  begin
    insert into platform_private.charts2_capture_receipts_v1
      (source_key, source_endpoint, capture_mode, observed_at,
       original_object_key, original_byte_length, original_sha256,
       original_verified_at, original_content_type,
       expected_depth, observed_depth, observations, parser_version)
    values
      ('mdundo_ke','https://mdundo.com/top-charts/ke',
       'research_original_upload','2026-11-18 12:00:00+00',
       'disposable-ci/sha256/a02',100,repeat('b',64),now(),'text/html',
       100,1,'[{"rank":2,"provider_track_id":"fixture-2"}]'::jsonb,
       'charts2-ci-1');
    raise exception 'charts2_unexpected_invalid_rank_allowed';
  exception when others then
    if sqlerrm <> 'charts2_capture_rank_sequence_invalid' then raise; end if;
  end;


  if not has_function_privilege(
      'service_role','public.charts2_get_collector_method_v1(text)','EXECUTE'
    ) or not has_function_privilege(
      'service_role','public.charts2_commit_verified_original_v1(jsonb)','EXECUTE'
    ) or has_function_privilege(
      'anon','public.charts2_get_collector_method_v1(text)','EXECUTE'
    ) or has_function_privilege(
      'authenticated','public.charts2_commit_verified_original_v1(jsonb)','EXECUTE'
    ) or has_function_privilege(
      'anon','public.charts2_commit_verified_original_v1(jsonb)','EXECUTE'
    ) then
    raise exception 'charts2_capture_service_only_rpc_grant_invalid';
  end if;

  if exists(select 1 from public.charts2_get_collector_method_v1('apple_ke')) then
    raise exception 'charts2_held_source_unexpectedly_collectable';
  end if;

  begin
    perform public.charts2_commit_verified_original_v1(
      jsonb_build_object(
        'source_key','mdundo_ke',
        'captured_by','00000000-0000-4000-8000-000000000001',
        'original_sha256',repeat('b',64),
        'observations',jsonb_build_array(jsonb_build_object('rank',1))
      )
    );
    raise exception 'charts2_unverified_rpc_should_reject';
  exception when others then
    if sqlerrm <> 'charts2_receipt_unverified' then raise; end if;
  end;

  -- Local transaction only: prove that a reviewed first-party YouTube POST
  -- becomes retrievable while a separately reviewed Apple POST cannot.
  -- Both review changes are discarded by the enclosing rollback.
  update platform_private.charts2_source_methods_v1
  set exact_endpoint='https://charts.youtube.com/youtubei/v1/browse?alt=json',
      reviewed_method='POST',
      review_state='collector_admitted',
      reviewed_by='00000000-0000-4000-8000-000000000001'::uuid,
      reviewed_at=now()-interval '1 minute',
      authorization_expires_at=now()+interval '1 hour',
      access_evidence_sha256=repeat('a',64),
      method_revision=1
  where source_key='youtube_ke';

  if (select count(*) from public.charts2_get_collector_method_v1('youtube_ke')
      where reviewed_method='POST'
        and exact_endpoint='https://charts.youtube.com/youtubei/v1/browse?alt=json'
        and method_revision=1) <> 1 then
    raise exception 'charts2_youtube_native_post_method_gate_invalid';
  end if;

  update platform_private.charts2_source_methods_v1
  set exact_endpoint='https://music.apple.com/ke/playlist/top-100-kenya/pl.0b36ea82865d4adeb9d1d62207aab172',
      reviewed_method='POST',
      review_state='collector_admitted',
      reviewed_by='00000000-0000-4000-8000-000000000001'::uuid,
      reviewed_at=now()-interval '1 minute',
      authorization_expires_at=now()+interval '1 hour',
      access_evidence_sha256=repeat('b',64),
      method_revision=1
  where source_key='apple_ke';

  if exists (select 1 from public.charts2_get_collector_method_v1('apple_ke')) then
    raise exception 'charts2_non_youtube_post_unexpectedly_admitted';
  end if;
  raise notice 'WK_CHARTS2_LOCAL_YOUTUBE_POST_ONLY=PASS';

  raise notice 'WK_CHARTS2_LOCAL_SERVICE_RPC_HELD_AND_PRIVATE=PASS';

  raise notice 'WK_CHARTS2_LOCAL_PRIVATE_EVIDENCE_DB_SECURITY=PASS';
end
$charts2_verify$;
-- Governed method admission, revocation, stale revision, private proof,
-- and append-only review records. Synthetic fixture, unlinked local DB only.
do $charts2_method_review$
declare
  fake_actor uuid := '00000000-0000-4000-8000-000000009991'::uuid;
  sample_sha text := repeat('c',64);
  sample_key text := 'youtube_ke/cc/' || repeat('c',64) || '.json';
  sample_probe uuid;
  result jsonb;
begin
  if not has_function_privilege('service_role',
      'public.charts2_record_youtube_method_probe_v1(uuid,text,date,text,text,integer,integer)',
      'EXECUTE') or
     has_function_privilege('authenticated',
      'public.charts2_record_youtube_method_probe_v1(uuid,text,date,text,text,integer,integer)',
      'EXECUTE') or
     has_function_privilege('anon',
      'public.charts2_decide_youtube_method_v1(text,uuid,integer,text)','EXECUTE') or
     not has_function_privilege('authenticated',
      'public.charts2_decide_youtube_method_v1(text,uuid,integer,text)','EXECUTE') or
     has_table_privilege('authenticated',
      'platform_private.charts2_source_method_probes_v1','SELECT') or
     has_table_privilege('authenticated',
      'platform_private.charts2_source_method_decisions_v1','INSERT')
  then raise exception 'charts2_review_privileges_broadened'; end if;
  begin
    perform public.charts2_decide_youtube_method_v1(
      'hold',null,0,'Unauthenticated caller must not approve or hold source');
    raise exception 'charts2_method_unauthorized_review_allowed';
  exception when others then
    if sqlerrm <> 'charts2_method_review_not_authorized' then raise; end if;
  end;
  begin
    perform public.charts2_record_youtube_method_probe_v1(
      fake_actor,'weekly:20261106:20261112:ke','2026-11-12'::date,
      sample_sha,sample_key,700,100);
    raise exception 'charts2_method_unverified_object_allowed';
  exception when others then
    if sqlerrm <> 'charts2_method_probe_original_unverified' then raise; end if;
  end;
  -- Only disposable schema metadata; no actual original provider data is
  -- manufactured or treated as Production success.
  insert into storage.objects(bucket_id,name)
  values ('charts2-evidence-private-v1',sample_key);
  update platform_private.charts2_source_methods_v1
  set review_state='held',reviewed_method=null,exact_endpoint=null,
      reviewed_by=null,reviewed_at=null,authorization_expires_at=null,
      access_evidence_sha256=null,method_revision=0
  where source_key='youtube_ke';
  insert into auth.users(id) values(fake_actor);
  insert into public.user_role_assignments(user_id,role_key,status)
  values(fake_actor,'chart_editor_global','active');
  perform set_config('request.jwt.claim.sub',fake_actor::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  insert into platform_private.charts2_source_method_probes_v1
    (target_period_key,provider_week_ending_date,actor_id,
     expected_method_revision,original_sha256,original_object_key,
     original_byte_length,observed_depth)
  values ('weekly:20261106:20261112:ke','2026-11-12',fake_actor,
          0,sample_sha,sample_key,700,100)
  returning id into sample_probe;
  execute 'set local role authenticated';
  result:=public.charts2_decide_youtube_method_v1(
    'admit',sample_probe,0,
    'I approve first-party YouTube Kenya Top Songs POST for evidence-only manual collection.');
  if result->>'review_state' <> 'collector_admitted' or
     result->>'method_revision' <> '1' then
    raise exception 'charts2_review_approved_state_invalid';
  end if;
  -- The GET collector RPC is service-only: never grant it to an actor.
  execute 'reset role';
  if (select count(*) from public.charts2_get_collector_method_v1('youtube_ke')) <> 1 then
    raise exception 'charts2_review_approved_method_unavailable';
  end if;
  execute 'set local role authenticated';
  begin
    perform public.charts2_decide_youtube_method_v1(
      'admit',sample_probe,0,
      'I approve first-party YouTube Kenya Top Songs POST for evidence-only manual collection.');
    raise exception 'charts2_review_stale_revision_allowed';
  exception when others then
    if sqlerrm <> 'charts2_method_review_revision_conflict' then raise; end if;
  end;
  result:=public.charts2_decide_youtube_method_v1(
    'hold',null,1,'Revocation of the synthetic local source-method admission.');
  if result->>'review_state' <> 'held' or result->>'method_revision' <> '2' then
    raise exception 'charts2_method_revocation_failed';
  end if;
  execute 'reset role';
  if exists(select 1 from public.charts2_get_collector_method_v1('youtube_ke')) then
    raise exception 'charts2_method_revocation_failed';
  end if;
  if (select count(*) from platform_private.charts2_source_method_decisions_v1
      where actor_id=fake_actor) <> 2 then
    raise exception 'charts2_review_audit_not_append_only';
  end if;
  begin
    delete from platform_private.charts2_source_method_probes_v1
    where id=sample_probe;
    raise exception 'charts2_review_probe_deleted';
  exception when others then
    if sqlerrm <> 'charts2_evidence_is_immutable' then raise; end if;
  end;
  begin
    update platform_private.charts2_source_method_decisions_v1
    set acknowledged_scope='unauthorized change' where actor_id=fake_actor;
    raise exception 'charts2_review_audit_mutable';
  exception when others then
    if sqlerrm <> 'charts2_evidence_is_immutable' then raise; end if;
  end;
  raise notice 'WK_CHARTS2_LOCAL_GOVERNED_METHOD_REVIEW_AND_REVOCATION=PASS';
end
$charts2_method_review$;

-- Four non-YouTube source methods: identical signed-in approval and
-- revocation boundary, tested with local-only synthetic Storage metadata.
-- No first-party network success is implied by fixture-only acceptance.
do $charts2_four_get_review$
declare
  fake_actor uuid := '00000000-0000-4000-8000-000000009991'::uuid;
  src text; provider_name text; endpoint text; extension text;
  mark text; sha text; keyname text; probe jsonb; decided jsonb;
  current_method text;
begin
  if not has_function_privilege('service_role',
       'public.charts2_record_get_method_probe_v1(text,uuid,text,text,integer,integer)','EXECUTE')
     or has_function_privilege('authenticated',
       'public.charts2_record_get_method_probe_v1(text,uuid,text,text,integer,integer)','EXECUTE')
     or has_function_privilege('anon',
       'public.charts2_decide_get_method_v1(text,text,uuid,integer,text)','EXECUTE')
     or not has_function_privilege('authenticated',
       'public.charts2_decide_get_method_v1(text,text,uuid,integer,text)','EXECUTE')
  then raise exception 'charts2_get_review_acl_failure'; end if;
  for src,provider_name,endpoint,extension,mark in
    select * from (values
      ('apple_ke','Apple Music Kenya Top 100',
       'https://music.apple.com/ke/playlist/top-100-kenya/pl.0b36ea82865d4adeb9d1d62207aab172','.html','d'),
      ('mdundo_ke','Mdundo Kenya Top Songs',
       'https://play.mdundo.com/top-charts/ke','.html','e'),
      ('audiomack_ke','Audiomack Kenya Weekly 100',
       'https://audiomack.com/geo-charts/playlist/kenya','.html','f'),
      ('shazam_ke','Shazam Kenya Top 200',
       'https://www.shazam.com/services/charts/csv/top-200/kenya','.csv','9')
    ) as fixed(source_key,title,source_endpoint,file_extension,sha_character)
  loop
    update platform_private.charts2_source_methods_v1
    set review_state='held',reviewed_method=null,exact_endpoint=null,
        reviewed_by=null,reviewed_at=null,authorization_expires_at=null,
        access_evidence_sha256=null,method_revision=0
    where source_key=src;
    sha:=repeat(mark,64);
    keyname:=src||'/'||substring(sha,1,2)||'/'||sha||extension;
    begin
      perform public.charts2_record_get_method_probe_v1(src,fake_actor,sha,keyname,700,
        case when src='shazam_ke' then 200 else 100 end);
      raise exception 'charts2_get_probe_missing_original_allowed';
    exception when others then
      if sqlerrm <> 'charts2_get_probe_original_unverified' then raise; end if;
    end;
    insert into storage.objects(bucket_id,name,metadata)
    values('charts2-evidence-private-v1',keyname,
           jsonb_build_object('size',700,'mimetype',
             case when src='shazam_ke' then 'text/csv' else 'text/html' end));
    probe:=public.charts2_record_get_method_probe_v1(src,fake_actor,sha,keyname,700,
      case when src='shazam_ke' then 200 else 100 end);
    if probe->>'source_key' <> src or probe->>'expected_revision' <> '0' or
       (probe->>'probe_id')::uuid is null then
      raise exception 'charts2_get_probe_revision_invalid_%',src;
    end if;
    perform set_config('request.jwt.claim.sub',fake_actor::text,true);
    perform set_config('request.jwt.claim.role','authenticated',true);
    execute 'set local role authenticated';
    decided:=public.charts2_decide_get_method_v1(src,'admit',
      (probe->>'probe_id')::uuid,0,
      'I approve first-party '||provider_name||' GET for evidence-only manual collection.');
    if decided->>'review_state'<>'collector_admitted' or
       decided->>'method_revision'<>'1' then
      raise exception 'charts2_get_review_admission_failed_%',src;
    end if;
    begin
      perform public.charts2_decide_get_method_v1(src,'admit',
        (probe->>'probe_id')::uuid,0,
        'I approve first-party '||provider_name||' GET for evidence-only manual collection.');
      raise exception 'charts2_get_stale_review_allowed';
    exception when others then
      if sqlerrm <> 'charts2_method_review_revision_conflict' then raise; end if;
    end;
    execute 'reset role';
    if (select count(*) from public.charts2_get_collector_method_v1(src)
        where reviewed_method='GET' and exact_endpoint=endpoint and method_revision=1) <> 1
    then raise exception 'charts2_get_collector_method_missing_%',src; end if;
    execute 'set local role authenticated';
    decided:=public.charts2_decide_get_method_v1(src,'hold',null,1,
      'Revocation of the disposable four-source GET method admission.');
    if decided->>'review_state'<>'held' or decided->>'method_revision'<>'2'
    then raise exception 'charts2_get_revocation_failed_%',src; end if;
    execute 'reset role';
    if exists(select 1 from public.charts2_get_collector_method_v1(src)) then
      raise exception 'charts2_get_revocation_leaked_%',src;
    end if;
  end loop;
  if (select count(*) from platform_private.charts2_source_method_decisions_v1
      where source_key <> 'youtube_ke') <> 8 then
    raise exception 'charts2_four_get_decision_audit_missing';
  end if;
  begin
    insert into platform_private.charts2_source_method_probes_v1
      (source_key,exact_endpoint,reviewed_method,
       actor_id,expected_method_revision,original_sha256,
       original_object_key,original_byte_length,observed_depth)
    values
      ('apple_ke','https://play.mdundo.com/top-charts/ke','GET',fake_actor,0,
       repeat('b',64),'apple_ke/bb/'||repeat('b',64)||'.html',700,100);
    raise exception 'charts2_get_cross_source_endpoint_allowed';
  exception when check_violation then null;
  end;
  -- Widening the probe table must never make a native YouTube week optional.
  begin
    insert into platform_private.charts2_source_method_probes_v1
      (source_key,exact_endpoint,reviewed_method,
       target_period_key,provider_week_ending_date,
       actor_id,expected_method_revision,original_sha256,
       original_object_key,original_byte_length,observed_depth)
    values
      ('youtube_ke','https://charts.youtube.com/youtubei/v1/browse?alt=json',
       'POST',null,'2026-11-12'::date,fake_actor,0,repeat('a',64),
       'youtube_ke/aa/'||repeat('a',64)||'.json',700,100);
    raise exception 'charts2_youtube_null_provider_week_key_allowed';
  exception when check_violation then null;
  end;
  raise notice 'WK_CHARTS2_LOCAL_FOUR_FIRST_PARTY_GET_REVIEW_AND_REVOCATION=PASS';
end
$charts2_four_get_review$;

-- Charts 2.0 Studio service-only read contract and versioned, private-only weights.
do $charts2_studio_snapshot$
declare
  snap jsonb;
  weights jsonb;
begin
  if not has_function_privilege('service_role',
       'public.charts2_studio_private_snapshot_v1()','EXECUTE')
     or has_function_privilege('authenticated',
       'public.charts2_studio_private_snapshot_v1()','EXECUTE')
     or has_function_privilege('anon',
       'public.charts2_studio_private_snapshot_v1()','EXECUTE')
  then raise exception 'charts2_studio_acl_broadened'; end if;
  select rule_set->'weights' into weights
  from public.wk_chart_methodologies_v2
  where methodology_version='consumption_led_cultural_presence_v1'
    and scoring_policy_version='charts2-private-ordinal-v1';
  if weights is null or
     weights <> '{"youtube_ke":30,"mdundo_ke":25,"apple_ke":20,"audiomack_ke":15,"shazam_ke":10}'::jsonb
  then raise exception 'charts2_studio_weights_invalid'; end if;
  snap:=public.charts2_studio_private_snapshot_v1();
  if snap->>'contract'<>'charts2-private-studio/v1' or
     pg_catalog.jsonb_typeof(snap->'receipts')<>'array' or
     pg_catalog.jsonb_typeof(snap->'registry_links')<>'array' or
     pg_catalog.jsonb_typeof(snap->'source_methods')<>'array' or
     pg_catalog.jsonb_typeof(snap->'history')<>'array' or
     snap->'methodology'->>'version'<>'consumption_led_cultural_presence_v1'
  then raise exception 'charts2_studio_snapshot_invalid'; end if;
  raise notice 'WK_CHARTS2_LOCAL_PRIVATE_STUDIO_SERVICE_READER=PASS';
end
$charts2_studio_snapshot$;

-- Phase 2 private freeze stays immutable, actor-authorized, and invisible to Data API.
do $charts2_freeze_authority$
begin
  if to_regclass('platform_private.charts2_private_freezes_v1') is null
    or to_regprocedure('public.charts2_private_freeze_preflight_v1()') is null
    or to_regprocedure('public.charts2_freeze_private_candidate_v1(text,uuid,text)') is null
    or to_regprocedure('platform_private.charts2_compute_private_freeze_v1()') is null
  then raise exception 'charts2_private_freeze_missing';end if;

  if not exists (
    select 1 from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where n.nspname='platform_private'
      and c.relname='charts2_private_freezes_v1' and c.relrowsecurity
  ) or has_schema_privilege('anon','platform_private','USAGE')
    or has_schema_privilege('authenticated','platform_private','USAGE')
    or has_table_privilege('anon','platform_private.charts2_private_freezes_v1','SELECT')
    or has_table_privilege('authenticated','platform_private.charts2_private_freezes_v1','SELECT')
    or has_table_privilege('service_role','platform_private.charts2_private_freezes_v1','INSERT')
  then raise exception 'charts2_freeze_table_privacy_failure'; end if;

  if not has_function_privilege('service_role',
    'public.charts2_private_freeze_preflight_v1()','EXECUTE')
    or has_function_privilege('anon',
      'public.charts2_private_freeze_preflight_v1()','EXECUTE')
    or has_function_privilege('authenticated',
      'public.charts2_private_freeze_preflight_v1()','EXECUTE')
    or not has_function_privilege('authenticated',
      'public.charts2_freeze_private_candidate_v1(text,uuid,text)','EXECUTE')
    or has_function_privilege('anon',
      'public.charts2_freeze_private_candidate_v1(text,uuid,text)','EXECUTE')
    or has_function_privilege('service_role',
      'public.charts2_freeze_private_candidate_v1(text,uuid,text)','EXECUTE')
    or has_function_privilege('authenticated',
      'platform_private.charts2_compute_private_freeze_v1()','EXECUTE')
  then raise exception 'charts2_freeze_rpc_grant_boundary_failure'; end if;

  if not exists (
    select 1 from pg_catalog.pg_trigger t
    join pg_catalog.pg_class c on c.oid=t.tgrelid
    join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where n.nspname='platform_private'
      and c.relname='charts2_private_freezes_v1'
      and t.tgname='charts2_private_freezes_immutable_v1'
      and not t.tgisinternal
  ) then raise exception 'charts2_freeze_immutable_trigger_missing';end if;

  if exists (select 1 from platform_private.charts2_private_freezes_v1)
  then raise exception 'charts2_freeze_local_fixture_leak';end if;

  raise notice 'WK_CHARTS2_LOCAL_PRIVATE_FREEZE_AUTHORITY=PASS';
end
$charts2_freeze_authority$;

-- Replace ONLY the SQL reader inside the disposable verifier transaction.
-- This exercise never creates Production originals or canonical Registry links.
create or replace function public.charts2_studio_private_snapshot_v1()
returns jsonb language plpgsql stable security definer
set search_path=''
as $synthetic$
declare
  spec record;
  i integer;
  receipts jsonb:='[]'::jsonb;
  links jsonb:='[]'::jsonb;
  observations jsonb;
  method jsonb;
  sha text;
  rid text;
  track_uuid text;
  provider_key text;
  native_period text;
  ending text;
  ext text;
begin
  select jsonb_build_object(
    'version','consumption_led_cultural_presence_v1',
    'scoring_policy_version','charts2-private-ordinal-v1',
    'rule_set',rule_set) into method
  from public.wk_chart_methodologies_v2
  where methodology_version='consumption_led_cultural_presence_v1';

  for spec in
    select * from (values
      ('youtube_ke','youtube','a',100,1,'application/json','.json',
        'https://charts.youtube.com/youtubei/v1/browse?alt=json'),
      ('mdundo_ke','mdundo','b',100,2,'text/html','.html',
        'https://play.mdundo.com/top-charts/ke'),
      ('apple_ke','apple_music','c',100,3,'text/html','.html',
        'https://music.apple.com/ke/playlist/top-100-kenya/pl.0b36ea82865d4adeb9d1d62207aab172'),
      ('audiomack_ke','audiomack','d',100,4,'text/html','.html',
        'https://audiomack.com/geo-charts/playlist/kenya'),
      ('shazam_ke','shazam','e',200,5,'text/csv','.csv',
        'https://www.shazam.com/services/charts/csv/top-200/kenya')
    ) v(source_key,provider_key,sha_letter,depth,receipt_number,mime,extension,endpoint)
  loop
    sha:=repeat(spec.sha_letter,64);
    rid:='00000000-0000-4000-8000-'||lpad(spec.receipt_number::text,12,'0');
    select coalesce(jsonb_agg(
      jsonb_build_object('rank',num,'title','Fixture Track '||num,
        'artist','Fixture Artist',
        'provider_track_id',case when spec.source_key='shazam_ke' then null
             else spec.source_key||':'||num end)
      order by num),'[]'::jsonb)
    into observations
    from generate_series(1,spec.depth) num;
    native_period:=case when spec.source_key='youtube_ke'
      then 'provider_declared_end_date' else 'unknown' end;
    ending:=case when spec.source_key='youtube_ke' then '2026-11-12'
      else null end;
    receipts:=receipts||jsonb_build_array(jsonb_build_object(
      'id',rid,
      'receipt_schema','charts2-original-receipt/v1',
      'source_key',spec.source_key,'market','KE',
      'source_endpoint',spec.endpoint,'method_revision',1,
      'capture_mode','service_original',
      'original_bucket','charts2-evidence-private-v1',
      'original_object_key',spec.source_key||'/'||
        left(sha,2)||'/'||sha||spec.extension,
      'original_sha256',sha,'original_byte_length',1024,
      'original_content_type',spec.mime,
      'observed_at','2026-11-19T10:00:00Z',
      'original_verified_at','2026-11-19T10:01:00Z',
      'native_period_authority',native_period,
      'provider_week_ending_date',ending,
      'expected_depth',spec.depth,'observed_depth',spec.depth,
      'observed_status','succeeded',
      'candidate_only',true,'can_score',false,'can_publish',false,
      'observations',observations));

    if spec.source_key='apple_ke' then
      for i in 1..100 loop
        track_uuid:='00000000-0000-4000-8000-'||lpad(i::text,12,'0');
        links:=links||jsonb_build_array(jsonb_build_object(
          'id','00000000-0000-4000-8000-'||lpad((1000+i)::text,12,'0'),
          'track_id',track_uuid,
          'provider_key',spec.provider_key,
          'provider_track_id','apple_ke:'||i,
          'match_method','manual','match_status','matched',
          'match_confidence',1,'track_status','active',
          'review_evidence',jsonb_build_object(
            'charts2_studio_review_v1',true,'source_key','apple_ke',
            'receipt_id',rid,'original_sha256',sha,
            'provider_track_id','apple_ke:'||i,
            'review_note','Independently reviewed exact version-specific recording evidence for this native chart track.',
            'evidence_url','https://example.org/fixture-evidence/'||i)));
      end loop;
    end if;
  end loop;
  return jsonb_build_object(
    'contract','charts2-private-studio/v1',
    'methodology',method,'receipts',receipts,'registry_links',links,
    'history','[]'::jsonb,'source_methods','[]'::jsonb);
end
$synthetic$;

do $charts2_freeze_actual_100$
declare
  a jsonb;
  b jsonb;
begin
  a:=public.charts2_private_freeze_preflight_v1();
  b:=public.charts2_private_freeze_preflight_v1();
  if a->>'contract' is distinct from 'charts2-private-freeze-preflight/v1'
     or (a->>'freeze_ready')::boolean is distinct from true
     or (a->>'eligible_count')::integer is distinct from 100
     or (a->>'unresolved_count')::integer is distinct from 500
     or (a->>'conflict_count')::integer is distinct from 0
     or jsonb_array_length(a->'ranking')<>100
     or a->'ranking'->0->>'track_id' is distinct from
        '00000000-0000-4000-8000-000000000001'
     or (a->'ranking'->0->>'score_units')::integer<>4000
     or a->'ranking'->0->>'score_points' is distinct from '20.00'
     or (a->'ranking'->99->>'score_units')::integer<>40
     or a->>'input_sha256' is distinct from b->>'input_sha256'
     or a->>'ranking_sha256' is distinct from b->>'ranking_sha256'
     or length(a->>'input_sha256')<>64
     or length(a->>'ranking_sha256')<>64
  then raise exception 'charts2_private_freeze_100_rank_replay_failed';end if;
  raise notice 'WK_CHARTS2_LOCAL_PRIVATE_FREEZE_100_EXACT_REPLAY=PASS';
end
$charts2_freeze_actual_100$;

-- Charts 2.0 origin-neutrality uses the retained Chart V2 integrity RPC.
-- All three draft rows are disposable, in this verifier's outer transaction.
insert into public.wk_chart_editions_v2
(id,program_id,edition_slug,edition_label,entry_count,status,
 methodology_version,scoring_policy_version,chart_size)
values
('charts2-ci-origin-new','top100','ci-origin-new','CI new origin',1,'draft',
 'consumption_led_cultural_presence_v1','charts2-private-ordinal-v1',100),
('charts2-ci-origin-legacy','top100','ci-origin-legacy','CI legacy origin',1,'draft',
 'weighted_streaming_v1','legacy_policy',100),
('charts2-ci-origin-rnb','toprnb','ci-origin-rnb','CI RnB origin',1,'draft',
 'consumption_led_cultural_presence_v1','charts2-private-ordinal-v1',20);

insert into public.wk_chart_entries_v2
(id,edition_id,rank,track_title,artist_slug,artist_name,total_score)
values
('charts2-ci-origin-entry-new','charts2-ci-origin-new',1,
 'CI Recording','no-such-origin-ci-fixture','No Such CI Artist',1),
('charts2-ci-origin-entry-legacy','charts2-ci-origin-legacy',1,
 'CI Recording','no-such-origin-ci-fixture','No Such CI Artist',1),
('charts2-ci-origin-entry-rnb','charts2-ci-origin-rnb',1,
 'CI Recording','no-such-origin-ci-fixture','No Such CI Artist',1);

do $charts2_origin_neutral_acceptance$
declare v_new jsonb;v_legacy jsonb;v_rnb jsonb;
begin
  v_new:=public.chart_get_edition_integrity_report('charts2-ci-origin-new');
  v_legacy:=public.chart_get_edition_integrity_report('charts2-ci-origin-legacy');
  v_rnb:=public.chart_get_edition_integrity_report('charts2-ci-origin-rnb');

  if v_new->'blockers' ? 'unresolved_artist_origins'
     or v_new->'blockers' ? 'country_ineligible_entries'
     or not (v_new->'blockers' ? 'charts2_publisher_not_enabled')
     or not (v_new->'blockers' ? 'charts2_requires_exact_100')
     or v_new->>'publishable' <> 'false'
     or jsonb_array_length(v_new->'invalidRows') <> 0
  then raise exception 'charts2_origin_neutral_new_guard_failed: %',v_new;
  end if;

  if not (v_legacy->'blockers' ? 'unresolved_artist_origins')
     or v_legacy->'blockers' ? 'charts2_publisher_not_enabled'
  then raise exception 'charts2_origin_neutral_legacy_changed: %',v_legacy;
  end if;

  if not (v_rnb->'blockers' ? 'unresolved_artist_origins')
     or v_rnb->'blockers' ? 'charts2_publisher_not_enabled'
  then raise exception 'charts2_origin_neutral_toprnb_changed: %',v_rnb;
  end if;

  raise notice 'WK_CHARTS2_ORIGIN_NEUTRAL_LEGACY_AND_RNB_PRESERVED=PASS';
end
$charts2_origin_neutral_acceptance$;

rollback;
\echo WK_CHARTS2_LOCAL_PRIVATE_EVIDENCE_ROLLBACK=PASS


-- Gate 1: actual persistence and private SQL projection, synthetic local
-- receipts only. No authentic provider capture or real JWT claimed here.
begin;
do $determination$
declare
  actor uuid:=gen_random_uuid();
  outsider uuid:=gen_random_uuid();
  spec record;
  receipt_id uuid;
  receipts jsonb:='[]'::jsonb;
  appearances jsonb:='[]'::jsonb;
  assertions jsonb;
  changes jsonb;
  snapshot jsonb;
  result jsonb;
  replay jsonb;
  request_id uuid:=gen_random_uuid();
  recording uuid;
  event_id uuid;
  split_event uuid;
  split_recording uuid;
  split_appearance jsonb;
  apple_appearance jsonb;
  evidence jsonb;
  canonical uuid:=gen_random_uuid();
  sample_sha text;
  sample_rows jsonb;
  n integer;
begin
  if not exists(select 1 from pg_class where oid='platform_private.charts2_recording_determination_events_v1'::regclass and relrowsecurity)
     or has_table_privilege('authenticated','platform_private.charts2_recording_determination_events_v1','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
     or has_table_privilege('service_role','platform_private.charts2_recording_determination_events_v1','SELECT,INSERT,UPDATE,DELETE,TRUNCATE')
     or has_function_privilege('anon','public.admin_save_charts2_recording_determination_v1(uuid,jsonb,jsonb)','EXECUTE')
     or has_function_privilege('service_role','public.admin_save_charts2_recording_determination_v1(uuid,jsonb,jsonb)','EXECUTE')
     or not has_function_privilege('authenticated','public.admin_save_charts2_recording_determination_v1(uuid,jsonb,jsonb)','EXECUTE')
     or has_function_privilege('authenticated','public.charts2_recording_determination_snapshot_v1()','EXECUTE')
     or not has_function_privilege('service_role','public.charts2_recording_determination_snapshot_v1()','EXECUTE')
  then raise exception 'charts2_determination_acl_failure';end if;
  if exists(select 1 from platform_private.charts2_recording_determination_events_v1)
     or exists(select 1 from platform_private.charts2_capture_receipts_v1)
  then raise exception 'charts2_determination_verifier_requires_empty_disposable_db';end if;
  insert into auth.users(id) values(actor),(outsider);
  insert into public.user_role_assignments(user_id,role_key,status)
    values(actor,'chart_editor_global','active');

  for spec in select * from (values
    ('apple_ke','a',100,'text/html','.html','https://music.apple.com/ke/playlist/top-100-kenya/pl.0b36ea82865d4adeb9d1d62207aab172'),
    ('audiomack_ke','b',100,'text/html','.html','https://audiomack.com/geo-charts/playlist/kenya'),
    ('mdundo_ke','c',100,'text/html','.html','https://play.mdundo.com/top-charts/ke'),
    ('shazam_ke','d',200,'text/csv','.csv','https://www.shazam.com/services/charts/csv/top-200/kenya'),
    ('youtube_ke','e',100,'application/json','.json','https://charts.youtube.com/youtubei/v1/browse?alt=json')
  ) v(source_key,sha_letter,depth,mime,extension,endpoint) order by source_key loop
    sample_sha:=repeat(spec.sha_letter,64);
    select jsonb_agg(jsonb_build_object('rank',i,'title','Fixture Recording '||i,
      'artist','Fixture Artist','provider_track_id',case when spec.source_key='shazam_ke' then null else 'wk-fixture:'||spec.source_key||':'||i end) order by i)
    into sample_rows from generate_series(1,spec.depth) i;
    insert into platform_private.charts2_capture_receipts_v1(
      source_key,source_endpoint,capture_mode,observed_at,original_object_key,
      original_byte_length,original_sha256,original_verified_at,original_content_type,
      expected_depth,observed_depth,observations,parser_version,method_revision,
      native_period_authority,provider_week_ending_date,created_at)
    values(spec.source_key,spec.endpoint,'service_original','2026-11-19T10:00:00Z',
      spec.source_key||'/'||left(sample_sha,2)||'/'||sample_sha||spec.extension,
      1024,sample_sha,'2026-11-19T10:01:00Z',spec.mime,spec.depth,spec.depth,
      sample_rows,'charts2-fixture-only',1,
      case when spec.source_key='youtube_ke' then 'provider_declared_end_date' else 'unknown' end,
      case when spec.source_key='youtube_ke' then '2026-11-12'::date else null end,
      '2026-11-19T10:01:00Z')
    returning id into receipt_id;
    receipts:=receipts||jsonb_build_array(jsonb_build_object('receipt_id',receipt_id,'original_sha256',sample_sha));
    appearances:=appearances||jsonb_build_array(jsonb_build_object('receipt_id',receipt_id,
      'original_sha256',sample_sha,'rank',1,'reuse',spec.source_key<>'shazam_ke'));
  end loop;
  apple_appearance:=appearances->0;
  -- Use the Shazam title/Artist observation for display fields; no invented ID.
  evidence:=(appearances->3)-'reuse'||jsonb_build_object('kind','receipt_observation');
  assertions:=jsonb_build_array(
    jsonb_build_object('field','title','value','Fixture Recording 1','evidence',evidence),
    jsonb_build_object('field','artist_display','value','Fixture Artist','evidence',evidence),
    jsonb_build_object('field','duration_ms','value',123000,'evidence',jsonb_build_object(
      'kind','reviewed_reference','url','https://example.org/fixture-recording',
      'note','Synthetic reviewed reference, not an observed provider field.')));
  changes:=jsonb_build_array(jsonb_build_object(
    'recording_id',null,'expected_event_id',null,'canonical_track_id',null,'state','confirmed',
    'appearances',appearances,'assertions',assertions,
    'review_note','Synthetic exact version identity for local rollback-only verification.',
    'evidence_url','https://example.org/fixture-recording'));
  perform set_config('request.jwt.claim.sub',outsider::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  execute 'set local role authenticated';
  begin
    perform public.admin_save_charts2_recording_determination_v1(request_id,receipts,changes);
    raise exception 'charts2_unprivileged_determination_allowed';
  exception when insufficient_privilege then
    if sqlerrm<>'charts2_determination_not_authorized' then raise;end if;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claim.sub',actor::text,true);
  execute 'set local role authenticated';
  result:=public.admin_save_charts2_recording_determination_v1(request_id,receipts,changes);
  replay:=public.admin_save_charts2_recording_determination_v1(request_id,receipts,changes);
  if replay->'events' is distinct from result->'events' or replay->>'idempotent_replay'<>'true'
  then raise exception 'charts2_determination_idempotency_failed';end if;
  recording:=(result->'events'->0->>'recording_id')::uuid;
  event_id:=(result->'events'->0->>'event_id')::uuid;
  begin
    perform public.admin_save_charts2_recording_determination_v1(gen_random_uuid(),receipts,changes);
    raise exception 'charts2_duplicate_determination_allowed';
  exception when others then
    if sqlerrm<>'charts2_determination_appearance_conflict' then raise;end if;
  end;
  begin
    perform public.admin_save_charts2_recording_determination_v1(gen_random_uuid(),'[]'::jsonb,changes);
    raise exception 'charts2_stale_receipts_allowed';
  exception when others then
    if sqlerrm<>'charts2_determination_stale_receipts' then raise;end if;
  end;
  begin
    perform public.admin_save_charts2_recording_determination_v1(gen_random_uuid(),receipts,
      jsonb_build_array(jsonb_set(changes->0,'{assertions,0,value}','"invented title"'::jsonb)));
    raise exception 'charts2_invented_source_title_allowed';
  exception when others then
    if sqlerrm<>'charts2_determination_field_value_not_observed' then raise;end if;
  end;
  begin
    perform public.admin_save_charts2_recording_determination_v1(gen_random_uuid(),receipts,
      jsonb_build_array(jsonb_set(changes->0,'{appearances,0,original_sha256}',to_jsonb(repeat('9',64)))));
    raise exception 'charts2_wrong_receipt_hash_allowed';
  exception when others then
    if sqlerrm<>'charts2_determination_receipt_mismatch' then raise;end if;
  end;
  begin
    perform public.admin_save_charts2_recording_determination_v1(gen_random_uuid(),receipts,
      jsonb_build_array((changes->0)||jsonb_build_object('recording_id',recording,'expected_event_id',gen_random_uuid())));
    raise exception 'charts2_stale_revision_allowed';
  exception when others then
    if sqlerrm<>'charts2_determination_stale_revision' then raise;end if;
  end;
  execute 'reset role';
  execute 'set local role service_role';
  snapshot:=public.charts2_recording_determination_snapshot_v1();
  execute 'reset role';
  if jsonb_array_length(snapshot->'determination_snapshot'->'resolutions')<>5
     or exists(select 1 from jsonb_array_elements(snapshot->'determination_snapshot'->'resolutions') x(v)
       where x.v->>'state'<>'resolved' or x.v->>'recording_id'<>recording::text
          or x.v->>'canonical_track_id' is not null)
     or (select count(*) from platform_private.charts2_recording_determination_events_v1)<>1
     or snapshot->'determination_snapshot'->'recordings'->0->'assertions'->2->>'status'<>'reviewer_asserted'
  then raise exception 'charts2_determination_persisted_projection_failure';end if;
  -- Optional actual SQL-output-to-JS check uses only synthetic data.
  perform set_config('charts2.determination_fixture_snapshot',snapshot::text,true);
  begin
    update platform_private.charts2_recording_determination_events_v1 set review_note='attempted rewrite' where id=event_id;
    raise exception 'charts2_determination_rewrite_allowed';
  exception when others then
    if sqlerrm<>'charts2_evidence_is_immutable' then raise;end if;
  end;

  -- Next week's exact Apple ID, unchanged labels. No new determination.
  insert into platform_private.charts2_capture_receipts_v1(
    source_key,source_endpoint,capture_mode,observed_at,original_object_key,
    original_byte_length,original_sha256,original_verified_at,original_content_type,
    expected_depth,observed_depth,observations,parser_version,method_revision,
    native_period_authority,provider_week_ending_date,created_at)
  select source_key,source_endpoint,capture_mode,'2026-11-26T10:00:00Z',
    'apple_ke/ff/'||repeat('f',64)||'.html',original_byte_length,repeat('f',64),
    '2026-11-26T10:01:00Z',original_content_type,expected_depth,observed_depth,observations,
    parser_version,method_revision,native_period_authority,provider_week_ending_date,'2026-11-26T10:01:00Z'
  from platform_private.charts2_capture_receipts_v1 where source_key='apple_ke'
  returning id into receipt_id;
  receipts:=jsonb_set(receipts,'{0}',jsonb_build_object('receipt_id',receipt_id,'original_sha256',repeat('f',64)));
  snapshot:=public.charts2_recording_determination_snapshot_v1();
  if not exists(select 1 from jsonb_array_elements(snapshot->'determination_snapshot'->'resolutions') x(v)
    where x.v->>'source_key'='apple_ke' and x.v->>'receipt_id'=receipt_id::text
      and x.v->>'binding_kind'='provider_reuse' and x.v->>'recording_id'=recording::text)
  then raise exception 'charts2_determination_reuse_failed';end if;

  -- A changed label must HOLD reuse even with the same native ID.
  insert into platform_private.charts2_capture_receipts_v1(
    source_key,source_endpoint,capture_mode,observed_at,original_object_key,
    original_byte_length,original_sha256,original_verified_at,original_content_type,
    expected_depth,observed_depth,observations,parser_version,method_revision,
    native_period_authority,provider_week_ending_date,created_at)
  select source_key,source_endpoint,capture_mode,'2026-12-03T10:00:00Z',
    'apple_ke/99/'||repeat('9',64)||'.html',original_byte_length,repeat('9',64),
    '2026-12-03T10:01:00Z',original_content_type,expected_depth,observed_depth,
    jsonb_set(observations,'{0,title}','"Fixture Different Version"'::jsonb),
    parser_version,method_revision,native_period_authority,provider_week_ending_date,'2026-12-03T10:01:00Z'
  from platform_private.charts2_capture_receipts_v1 where id=receipt_id
  returning id into receipt_id;
  receipts:=jsonb_set(receipts,'{0}',jsonb_build_object('receipt_id',receipt_id,'original_sha256',repeat('9',64)));
  snapshot:=public.charts2_recording_determination_snapshot_v1();
  if not exists(select 1 from jsonb_array_elements(snapshot->'determination_snapshot'->'resolutions') x(v)
    where x.v->>'source_key'='apple_ke' and x.v->>'state'='conflict' and x.v->>'recording_id' is null)
  then raise exception 'charts2_determination_changed_label_not_held';end if;

  -- Atomic split: move one exact no-ID source appearance from old to new
  -- recording. Each revision has its own display assertions and provenance.
  split_appearance:=appearances->3;
  evidence:=(appearances->1)-'reuse'||jsonb_build_object('kind','receipt_observation');
  execute 'set local role authenticated';
  result:=public.admin_save_charts2_recording_determination_v1(gen_random_uuid(),receipts,
    jsonb_build_array(
      (changes->0)||jsonb_build_object('recording_id',recording,'expected_event_id',event_id,
        'appearances',appearances-3,'assertions',jsonb_set(jsonb_set(assertions,'{0,evidence}',evidence),'{1,evidence}',evidence)),
      (changes->0)||jsonb_build_object('appearances',jsonb_build_array(split_appearance),'assertions',assertions)
    ));
  execute 'reset role';
  select (v->>'recording_id')::uuid,(v->>'event_id')::uuid into split_recording,split_event
    from jsonb_array_elements(result->'events') x(v) where v->>'recording_id'<>recording::text;
  select (v->>'event_id')::uuid into event_id from jsonb_array_elements(result->'events') x(v) where v->>'recording_id'=recording::text;
  snapshot:=public.charts2_recording_determination_snapshot_v1();
  if split_recording is null or not exists(select 1 from jsonb_array_elements(snapshot->'determination_snapshot'->'resolutions') x(v)
    where x.v->>'source_key'='shazam_ke' and x.v->>'recording_id'=split_recording::text)
  then raise exception 'charts2_determination_atomic_split_failed';end if;
  -- Registry association is optional and separately permissioned; it changes
  -- the existing stable recording's revision, never inserts a Registry Track.
  -- This Track exists only as an explicit verifier fixture.
  insert into public.registry_tracks(id,slug,title,normalized_title,isrc,status)
  values(canonical,'wk-charts2-determination-fixture','Fixture Recording 1',
    'fixture recording 1','ZZAAA2600001','active');
  evidence:=(appearances->1)-'reuse'||jsonb_build_object('kind','receipt_observation');
  changes:=jsonb_build_array((changes->0)||jsonb_build_object('recording_id',recording,
    'expected_event_id',event_id,'canonical_track_id',canonical,'appearances',appearances-3,
    'assertions',jsonb_set(jsonb_set(assertions,'{0,evidence}',evidence),'{1,evidence}',evidence)));
  execute 'set local role authenticated';
  begin
    perform public.admin_save_charts2_recording_determination_v1(gen_random_uuid(),receipts,changes);
    raise exception 'charts2_registry_association_without_authority_allowed';
  exception when insufficient_privilege then
    if sqlerrm<>'charts2_determination_registry_authority_required' then raise;end if;
  end;
  execute 'reset role';
  insert into public.user_role_assignments(user_id,role_key,status)
    values(actor,'registry_editor','active');
  execute 'set local role authenticated';
  result:=public.admin_save_charts2_recording_determination_v1(gen_random_uuid(),receipts,changes);
  execute 'reset role';
  if result->'events'->0->>'recording_id' is distinct from recording::text
     or result->'events'->0->>'revision' is distinct from '3'
  then raise exception 'charts2_determination_registry_adoption_identity_changed';end if;
  snapshot:=public.charts2_recording_determination_snapshot_v1();
  if not exists(select 1 from jsonb_array_elements(snapshot->'determination_snapshot'->'resolutions') x(v)
       where x.v->>'recording_id'=recording::text and x.v->>'canonical_track_id'=canonical::text)
     or exists(select 1 from jsonb_array_elements(snapshot->'determination_snapshot'->'resolutions') x(v)
       where x.v->>'recording_id'=recording::text and x.v->>'canonical_track_id' is distinct from canonical::text)
  then raise exception 'charts2_determination_registry_adoption_projection_failed';end if;
  -- Revoke the independently split recording; the original fixture remains.
  execute 'set local role authenticated';
  perform public.admin_save_charts2_recording_determination_v1(gen_random_uuid(),receipts,
    jsonb_build_array((changes->0)||jsonb_build_object('recording_id',split_recording,'expected_event_id',split_event,
      'canonical_track_id',null,'state','revoked','appearances','[]'::jsonb,'assertions','[]'::jsonb)));
  execute 'reset role';
  snapshot:=public.charts2_recording_determination_snapshot_v1();
  if exists(select 1 from jsonb_array_elements(snapshot->'determination_snapshot'->'resolutions') x(v)
    where x.v->>'source_key'='shazam_ke')
  then raise exception 'charts2_determination_revocation_not_applied';end if;
  if (select count(*) from platform_private.charts2_recording_determination_events_v1)<>5
  then raise exception 'charts2_determination_revision_count_wrong';end if;
  raise notice 'WK_CHARTS2_DETERMINATION_SQL_PERSISTENCE=PASS (synthetic rollback-only, role emulation)';
end
$determination$;
\if :{?charts2_determination_fixture_output}
\pset format unaligned
\pset tuples_only on
select 'WK_CHARTS2_DETERMINATION_FIXTURE_JSON='||current_setting('charts2.determination_fixture_snapshot');
\endif
rollback;
\echo WK_CHARTS2_DETERMINATION_ROLLBACK=PASS
