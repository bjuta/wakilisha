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

  if not has_function_privilege(
      'service_role','public.charts2_get_mdundo_upload_method_context_v1()','EXECUTE'
    ) or has_function_privilege(
      'anon','public.charts2_get_mdundo_upload_method_context_v1()','EXECUTE'
    ) or has_function_privilege(
      'authenticated','public.charts2_get_mdundo_upload_method_context_v1()','EXECUTE'
    ) then
    raise exception 'charts2_mdundo_upload_context_rpc_grant_invalid';
  end if;
  if (select count(*) from public.charts2_get_mdundo_upload_method_context_v1()
      where method_revision=0) <> 1 then
    raise exception 'charts2_held_mdundo_upload_context_missing';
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
    or has_function_privilege('authenticated',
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
-- First prove the real installed guard denies direct legacy/new Top 100 inserts.
do $charts2_direct_write_denial$
begin
  begin
    insert into public.wk_chart_editions_v2(id,program_id,status)
    values('charts2-ci-bypass-draft','top100','draft');
    raise exception 'charts2_ci_direct_draft_allowed';
  exception when insufficient_privilege then
    if sqlerrm is distinct from 'charts2_draft_direct_write_denied' then raise; end if;
  end;
  begin
    insert into public.wk_chart_editions_v2(id,program_id,status)
    values('charts2-ci-bypass-published','top100','published');
    raise exception 'charts2_ci_direct_publication_allowed';
  exception when insufficient_privilege then
    if sqlerrm is distinct from 'charts2_draft_direct_write_denied' then raise; end if;
  end;
  raise notice 'WK_CHARTS2_CI_DIRECT_TOP100_INSERT_DENIAL=PASS';
end $charts2_direct_write_denial$;
-- Historical legacy-report fixtures predate the new guard. Seed ONLY these
-- draft headers under the enclosing disposable transaction, then immediately
-- restore the guard BEFORE reading reports or exercising the new workflow.
alter table public.wk_chart_editions_v2 disable trigger charts2_recording_draft_guard_v2;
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
alter table public.wk_chart_editions_v2 enable trigger charts2_recording_draft_guard_v2;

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


-- Cumulative Gate 3: the browser cannot execute private writers. The service
-- gateway is the only workflow transport. This is the same existing verifier.
SAVEPOINT wk_projection_fixture;
-- Default preserves the existing full-depth proof; optional local acceptance
-- repeats the same guarded stage/publish/read/withdraw path at depths 98/99.
\if :{?wkcharts_mdundo_depth}
SELECT set_config('charts2.ci_mdundo_depth', :'wkcharts_mdundo_depth', true);
\endif
-- Rollback-only synthetic rows. Run only inside caller's outer transaction.
-- Both synthetic editions are published through the actual guarded workflow.
-- Neither is evidence of a real public release outside this rollback-only proof.
CREATE FUNCTION pg_temp.wk_projection_fixture_freeze(p_actor uuid,p_obs timestamptz,p_variant integer,p_prior uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SET search_path='' AS $fixture$
DECLARE r jsonb; receipts jsonb; sources jsonb; ranks jsonb; manifest jsonb; fid uuid; native_day date;
 mdundo_depth int:=CASE WHEN p_variant=1 THEN coalesce(nullif(current_setting('charts2.ci_mdundo_depth',true),''),'100')::int ELSE 100 END;
BEGIN
 IF mdundo_depth NOT BETWEEN 98 AND 100 THEN RAISE EXCEPTION 'projection_fixture_invalid_mdundo_depth'; END IF;
 native_day:=(p_obs AT TIME ZONE 'UTC')::date-((extract(isodow from p_obs AT TIME ZONE 'UTC')::int+3)%7);
 IF native_day=(p_obs AT TIME ZONE 'UTC')::date THEN native_day:=native_day-7; END IF;
 SELECT jsonb_agg(jsonb_build_object('source_key',src,'receipt_id',gen_random_uuid(),'observed_at',p_obs,
    'provider_week_ending_date',CASE WHEN src='youtube_ke' THEN to_jsonb(native_day) ELSE 'null'::jsonb END,
    'provider_updated_at',null,'native_period_authority',CASE WHEN src='youtube_ke' THEN 'provider_native' ELSE 'unknown' END) ORDER BY src)
 INTO r FROM unnest(ARRAY['apple_ke','audiomack_ke','mdundo_ke','shazam_ke','youtube_ke']) x(src);
 SELECT jsonb_agg(jsonb_build_object('id',v->>'receipt_id','expected_depth',CASE WHEN v->>'source_key'='shazam_ke' THEN 200 ELSE 100 END,'observed_depth',CASE WHEN v->>'source_key'='shazam_ke' THEN 200 WHEN v->>'source_key'='mdundo_ke' THEN mdundo_depth ELSE 100 END,
 'observed_status',CASE WHEN v->>'source_key'='mdundo_ke' AND mdundo_depth<100 THEN 'partial_depth' ELSE 'succeeded' END) ORDER BY v->>'source_key'),
 jsonb_agg(jsonb_build_object('source_key',v->>'source_key','resolved',CASE WHEN v->>'source_key'='apple_ke' THEN 100 ELSE 0 END,'excluded',0,'unresolved',CASE WHEN v->>'source_key'='apple_ke' THEN 0 WHEN v->>'source_key'='shazam_ke' THEN 200 WHEN v->>'source_key'='mdundo_ke' THEN mdundo_depth ELSE 100 END) ORDER BY v->>'source_key') INTO receipts,sources FROM jsonb_array_elements(r) x(v);
 WITH identity_at_rank AS (SELECT n,CASE WHEN p_variant=1 AND n=1 THEN 2 WHEN p_variant=1 AND n=2 THEN 1 WHEN p_variant=1 AND n=99 THEN 101 WHEN p_variant=1 AND n=100 THEN 102 ELSE n END rid FROM generate_series(1,100) x(n))
 SELECT jsonb_agg(jsonb_build_object('position',n,'recording_id',md5('wk-local-projection-synthetic-'||rid)::uuid,'track_id',null,'score_units',(101-n)*40,'source_count',1,
 'recording',jsonb_build_object('recording_id',md5('wk-local-projection-synthetic-'||rid)::uuid,'assertions',jsonb_build_array(jsonb_build_object('field','title','value','Synthetic recording '||rid),jsonb_build_object('field','artist_display','value','Synthetic, reviewed artist credit')))) ORDER BY n) INTO ranks FROM identity_at_rank;
 manifest:=jsonb_build_object('closure_policy_version','charts2-governed-editorial-closure-v1','can_publish',false,'source_receipts',r,'ranking',ranks,'receipts',receipts,
 'methodology',jsonb_build_object('rule_set',jsonb_build_object('weights',jsonb_build_object('youtube_ke',30,'mdundo_ke',25,'apple_ke',20,'audiomack_ke',15,'shazam_ke',10))),
 'disclosure',jsonb_build_object('conflicts',0,'unresolved_appearances',400+mdundo_depth,'sources',sources));
 INSERT INTO platform_private.charts2_private_freezes_v1(methodology_version,scoring_policy_version,input_sha256,ranking_sha256,source_receipts,ranking,unresolved_observations,frozen_by,closure_manifest,previous_freeze_id)
 VALUES('consumption_led_cultural_presence_v1','charts2-private-ordinal-determination-v2',encode(extensions.digest(manifest::text,'sha256'),'hex'),encode(extensions.digest(ranks::text,'sha256'),'hex'),r,ranks,400+mdundo_depth,p_actor,manifest,p_prior) RETURNING id INTO fid;
 RETURN fid;
END $fixture$;

DO $proof$
DECLARE owner_id uuid:=gen_random_uuid(); owner_session uuid:=gen_random_uuid(); other_id uuid:=gen_random_uuid(); other_session uuid:=gen_random_uuid(); reader_id uuid:=gen_random_uuid();
 f platform_private.charts2_private_freezes_v1%rowtype; prior_f platform_private.charts2_private_freezes_v1%rowtype;
 current_id uuid; prior_id uuid; duplicate_id uuid; duplicate_f platform_private.charts2_private_freezes_v1%rowtype; eid text; prior_eid text; result jsonb; p jsonb; report jsonb; tbl text; edition_day date; old_obs timestamptz; obs timestamptz:=transaction_timestamp()-interval '1 minute';
 mdundo_depth int:=coalesce(nullif(current_setting('charts2.ci_mdundo_depth',true),''),'100')::int;
BEGIN
 IF EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 WHERE program_id='top100' AND status IN ('published','withdrawn')) THEN RAISE EXCEPTION 'projection_fixture_expected_empty_top100'; END IF;
 IF has_function_privilege('anon','public.charts2_public_recording_projection_v2(text)','EXECUTE') OR has_function_privilege('authenticated','public.charts2_public_recording_projection_v2(text)','EXECUTE') OR NOT has_function_privilege('service_role','public.charts2_public_recording_projection_v2(text)','EXECUTE') THEN RAISE EXCEPTION 'projection_acl_invalid'; END IF;
 INSERT INTO auth.users(id) VALUES(owner_id),(other_id),(reader_id);
 INSERT INTO auth.sessions(id,user_id,created_at,updated_at) VALUES(owner_session,owner_id,transaction_timestamp(),transaction_timestamp()),(other_session,other_id,transaction_timestamp(),transaction_timestamp());
 INSERT INTO public.user_role_assignments(user_id,role_key,status) VALUES(owner_id,'super_admin','active'),(owner_id,'chart_editor_global','active'),(other_id,'chart_editor_global','active');
 current_id:=pg_temp.wk_projection_fixture_freeze(owner_id,obs,1);
 SELECT * INTO STRICT f FROM platform_private.charts2_private_freezes_v1 WHERE id=current_id;
 eid:=platform_private.charts2_public_edition_id_v2(current_id);
 IF eid LIKE '%'||current_id::text||'%' OR eid NOT LIKE 'charts2-recording-%' THEN RAISE EXCEPTION 'projection_public_identifier_invalid'; END IF;
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);PERFORM set_config('request.jwt.claim.sub','',true);
 EXECUTE 'SET LOCAL ROLE service_role';
 result:=public.charts2_recording_workflow_v2(owner_id,owner_session,'stage',current_id,f.input_sha256,f.ranking_sha256,NULL,NULL,NULL);
 IF result->>'id' IS DISTINCT FROM eid OR result->>'status' IS DISTINCT FROM 'draft' OR public.charts2_public_recording_projection_v2(eid) IS NOT NULL THEN RAISE EXCEPTION 'projection_draft_hold_invalid'; END IF;
 EXECUTE 'RESET ROLE';
 SELECT edition_date INTO STRICT edition_day FROM public.wk_chart_editions_v2 WHERE id=eid;
 EXECUTE 'SET LOCAL ROLE service_role';
 BEGIN
  PERFORM public.charts2_recording_workflow_v2(other_id,other_session,'publish',current_id,f.input_sha256,f.ranking_sha256,NULL,edition_day,'I approve publishing this exact Kenya Top 100 edition.');
  RAISE EXCEPTION 'projection_expected_inaugural_denial';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'charts2_inaugural_accountable_approval_required' THEN RAISE;END IF;END;
 result:=public.charts2_recording_workflow_v2(owner_id,owner_session,'publish',current_id,f.input_sha256,f.ranking_sha256,NULL,edition_day,'I approve publishing this exact Kenya Top 100 edition.');
 IF result->>'status' IS DISTINCT FROM 'published' THEN RAISE EXCEPTION 'projection_publish_invalid'; END IF;
 p:=public.charts2_public_recording_projection_v2(eid);
 IF (SELECT sum((v->>'observedDepth')::int) FROM jsonb_array_elements(p#>'{edition,sourceCoverage}') x(v)) IS DISTINCT FROM (500+mdundo_depth)::bigint
 OR (SELECT v->'observedDepth' FROM jsonb_array_elements(p#>'{edition,sourceCoverage}') x(v) WHERE v->>'sourceKey'='mdundo_ke') IS DISTINCT FROM to_jsonb(mdundo_depth)
 OR (SELECT v->'expectedDepth' FROM jsonb_array_elements(p#>'{edition,sourceCoverage}') x(v) WHERE v->>'sourceKey'='mdundo_ke') IS DISTINCT FROM '100'::jsonb
 THEN RAISE EXCEPTION 'projection_qualified_coverage_invalid'; END IF;
 IF p#>'{edition,comparisonAvailable}' IS DISTINCT FROM 'false'::jsonb OR jsonb_array_length(p->'entries') IS DISTINCT FROM 100 OR jsonb_array_length(p#>'{edition,sourceCoverage}') IS DISTINCT FROM 5
 OR p#>>'{entries,0,trackTitle}' IS DISTINCT FROM 'Synthetic recording 2' OR p#>>'{entries,0,artistNames,0}' IS DISTINCT FROM 'Synthetic, reviewed artist credit'
 OR p#>'{entries,0,score}' IS DISTINCT FROM '20'::jsonb OR p#>'{entries,0,previousRank}' IS DISTINCT FROM 'null'::jsonb
 OR p#>'{edition,periodStart}' IS DISTINCT FROM 'null'::jsonb OR p#>'{edition,periodEnd}' IS DISTINCT FROM 'null'::jsonb
 OR p::text LIKE '%'||f.id::text||'%' OR p::text LIKE '%'||f.input_sha256||'%' OR p::text LIKE '%'||f.ranking_sha256||'%' OR p::text LIKE '%'||(f.ranking#>>'{0,recording_id}')||'%'
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(f.source_receipts) x(r) WHERE p::text LIKE '%'||(r->>'receipt_id')||'%')
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(p->'entries') x(e) WHERE e->>'trackSlug'<>'' OR e->'canonicalTrackId' IS DISTINCT FROM 'null'::jsonb OR jsonb_array_length(e->'artistSlugs')<>0 OR e->'comparisonAvailable' IS DISTINCT FROM 'false'::jsonb)
 THEN RAISE EXCEPTION 'projection_first_public_read_invalid'; END IF;
 EXECUTE 'RESET ROLE';
 IF (SELECT coverage_status FROM public.wk_chart_source_coverage_v2 WHERE edition_id=eid AND source_name='mdundo_ke') IS DISTINCT FROM (CASE WHEN mdundo_depth<100 THEN 'partial_depth' ELSE 'succeeded' END)
 OR (SELECT source_count FROM public.wk_chart_source_coverage_v2 WHERE edition_id=eid AND source_name='mdundo_ke') IS DISTINCT FROM mdundo_depth
 THEN RAISE EXCEPTION 'projection_qualified_coverage_persistence_invalid'; END IF;
 RAISE NOTICE 'WK_1472_GUARDED_PUBLIC_PROJECTION_DEPTH=% PASS',mdundo_depth;
 -- Real Data API roles must see only safe public rows. No private freeze/receipt/digest in the published raw row.
 PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
 PERFORM set_config('request.jwt.claim.sub','',true);
 EXECUTE 'SET LOCAL ROLE anon';
 IF EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 WHERE id=eid) OR EXISTS(SELECT 1 FROM public.wk_chart_entries_v2 WHERE edition_id=eid) OR EXISTS(SELECT 1 FROM public.wk_chart_source_coverage_v2 WHERE edition_id=eid) THEN RAISE EXCEPTION 'projection_raw_row_privacy_invalid'; END IF;
 IF has_table_privilege('anon','public.admin_audit_events','SELECT') THEN
  IF EXISTS(SELECT 1 FROM public.admin_audit_events WHERE target_record_id=eid) THEN RAISE EXCEPTION 'projection_audit_privacy_invalid'; END IF;
 END IF;
 BEGIN PERFORM public.charts2_public_recording_projection_v2(eid);RAISE EXCEPTION 'projection_expected_anon_rpc_denial';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 EXECUTE 'RESET ROLE';
 -- A normal registered reader may not use either the direct tables or the report.
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',reader_id)::text,true);
 PERFORM set_config('request.jwt.claim.sub',reader_id::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 WHERE id=eid) OR EXISTS(SELECT 1 FROM public.wk_chart_entries_v2 WHERE edition_id=eid) OR EXISTS(SELECT 1 FROM public.wk_chart_source_coverage_v2 WHERE edition_id=eid) THEN RAISE EXCEPTION 'projection_raw_row_privacy_invalid'; END IF;
 IF public.chart_get_edition_integrity_report(eid) IS NOT NULL THEN RAISE EXCEPTION 'projection_ordinary_report_leak'; END IF;
 EXECUTE 'RESET ROLE';
 -- The existing chart editor (not the founder) retains the authorized review reads.
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',other_id,'session_id',other_session)::text,true);
 PERFORM set_config('request.jwt.claim.sub',other_id::text,true);
 EXECUTE 'SET LOCAL ROLE authenticated';
 IF (SELECT count(*) FROM public.wk_chart_editions_v2 WHERE id=eid)<>1 OR (SELECT count(*) FROM public.wk_chart_entries_v2 WHERE edition_id=eid)<>100 OR (SELECT count(*) FROM public.wk_chart_source_coverage_v2 WHERE edition_id=eid)<>5 OR public.chart_get_edition_integrity_report(eid) IS NULL THEN RAISE EXCEPTION 'projection_authorized_editor_read_invalid'; END IF;
 EXECUTE 'RESET ROLE';
 RAISE NOTICE 'WK_CHART_DISCLOSURE_FIXTURE_ROLES=PASS';
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);
 PERFORM set_config('request.jwt.claim.sub','',true);
 report:=public.chart_get_edition_integrity_report(eid);
 IF report->>'releaseAuthority' IS DISTINCT FROM 'recording_workflow_v2' OR report->>'releaseStatus' IS DISTINCT FROM 'published' OR report->'publishable' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'projection_generic_report_invalid';END IF;
 -- Statement-level protection is tested under actual API role, with FK-safe individual tables.
 FOREACH tbl IN ARRAY ARRAY['wk_chart_entries_v2','wk_chart_source_coverage_v2','admin_audit_events'] LOOP
  EXECUTE 'SET LOCAL ROLE service_role';
  BEGIN EXECUTE format('TRUNCATE TABLE public.%I',tbl); RAISE EXCEPTION 'projection_expected_truncate_denial';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'RESET ROLE';
 END LOOP;
 -- Historical publication is exercised through the real transport and row guards.
 old_obs:=obs-interval '14 days'; prior_id:=pg_temp.wk_projection_fixture_freeze(owner_id,old_obs,0);
 SELECT * INTO STRICT prior_f FROM platform_private.charts2_private_freezes_v1 WHERE id=prior_id;
 prior_eid:=platform_private.charts2_public_edition_id_v2(prior_id);
 PERFORM set_config('request.jwt.claims','{"role":"service_role"}',true);PERFORM set_config('request.jwt.claim.sub','',true);
 EXECUTE 'SET LOCAL ROLE service_role';
 BEGIN
  PERFORM public.charts2_recording_workflow_v2(owner_id,owner_session,'stage',prior_id,prior_f.input_sha256,prior_f.ranking_sha256,NULL,NULL,NULL);
  RAISE EXCEPTION 'projection_expected_normal_stale_denial';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM IS DISTINCT FROM 'charts2_release_stale_receipt' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.charts2_recording_workflow_v2(owner_id,owner_session,'stage_history',prior_id,prior_f.input_sha256,prior_f.ranking_sha256,NULL,(old_obs AT TIME ZONE 'Africa/Nairobi')::date-1,NULL);
  RAISE EXCEPTION 'projection_expected_historical_date_denial';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM IS DISTINCT FROM 'charts2_retrospective_date_invalid' THEN RAISE; END IF; END;
 result:=public.charts2_recording_workflow_v2(owner_id,owner_session,'stage_history',prior_id,prior_f.input_sha256,prior_f.ranking_sha256,NULL,(old_obs AT TIME ZONE 'Africa/Nairobi')::date+6,NULL);
 IF result->>'id' IS DISTINCT FROM prior_eid OR result->>'status' IS DISTINCT FROM 'draft' OR public.charts2_public_recording_projection_v2(prior_eid) IS NOT NULL THEN RAISE EXCEPTION 'projection_historical_stage_invalid'; END IF;
 result:=public.charts2_recording_workflow_v2(owner_id,owner_session,'read',prior_id,NULL,NULL,NULL,NULL,NULL);
 IF result->'historical_ready' IS DISTINCT FROM 'true'::jsonb OR result->'historical_snapshot' IS DISTINCT FROM 'true'::jsonb OR result->'fresh' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'projection_historical_read_invalid'; END IF;
 BEGIN
  PERFORM public.charts2_recording_workflow_v2(owner_id,owner_session,'publish_history',prior_id,prior_f.input_sha256,prior_f.ranking_sha256,NULL,(old_obs AT TIME ZONE 'Africa/Nairobi')::date+6,'I approve publishing this exact Kenya Top 100 edition.');
  RAISE EXCEPTION 'projection_expected_historical_approval_denial';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM IS DISTINCT FROM 'charts2_release_approval_required' THEN RAISE; END IF; END;
 result:=public.charts2_recording_workflow_v2(owner_id,owner_session,'publish_history',prior_id,prior_f.input_sha256,prior_f.ranking_sha256,NULL,(old_obs AT TIME ZONE 'Africa/Nairobi')::date+6,'I approve publishing this exact retrospective Kenya Top 100 edition using the disclosed historical evidence dates.');
 IF result->>'status' IS DISTINCT FROM 'published' THEN RAISE EXCEPTION 'projection_historical_publish_invalid'; END IF;
 result:=public.charts2_recording_workflow_v2(owner_id,owner_session,'publish_history',prior_id,prior_f.input_sha256,prior_f.ranking_sha256,NULL,(old_obs AT TIME ZONE 'Africa/Nairobi')::date+6,'I approve publishing this exact retrospective Kenya Top 100 edition using the disclosed historical evidence dates.');
 IF result->'idempotent' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'projection_historical_replay_invalid'; END IF;
 p:=public.charts2_public_recording_projection_v2(prior_eid);
 IF p#>'{edition,historicalSnapshot}' IS DISTINCT FROM 'true'::jsonb OR p#>'{edition,comparisonAvailable}' IS DISTINCT FROM 'false'::jsonb OR p#>>'{edition,date}' IS DISTINCT FROM ((old_obs AT TIME ZONE 'Africa/Nairobi')::date+6)::text
 OR p#>'{edition,periodEnd}' IS DISTINCT FROM 'null'::jsonb OR p#>>'{edition,publishedAt}' IS NULL OR jsonb_array_length(p->'entries') IS DISTINCT FROM 100 THEN RAISE EXCEPTION 'projection_historical_public_read_invalid'; END IF;
 p:=public.charts2_public_recording_projection_v2(eid);
 IF p#>'{edition,comparisonAvailable}' IS DISTINCT FROM 'true'::jsonb OR p#>>'{entries,0,movement}' IS DISTINCT FROM 'up' OR p#>'{entries,0,previousRank}' IS DISTINCT FROM '2'::jsonb
 OR p#>>'{entries,1,movement}' IS DISTINCT FROM 'down' OR p#>'{entries,1,previousRank}' IS DISTINCT FROM '1'::jsonb
 OR p#>>'{entries,2,movement}' IS DISTINCT FROM 'same' OR p#>>'{entries,98,movement}' IS DISTINCT FROM 'new' OR p#>'{entries,98,previousRank}' IS DISTINCT FROM 'null'::jsonb
 OR p#>'{edition,newCount}' IS DISTINCT FROM '2'::jsonb OR p#>'{edition,droppedCount}' IS DISTINCT FROM '2'::jsonb OR p#>'{entries,0,editionAppearances}' IS DISTINCT FROM '2'::jsonb THEN RAISE EXCEPTION 'projection_prior_comparison_invalid'; END IF;
 -- A different freeze with the same source chronology cannot be inserted before the backfill.
 EXECUTE 'RESET ROLE';
 duplicate_id:=pg_temp.wk_projection_fixture_freeze(owner_id,old_obs,0);
 SELECT * INTO STRICT duplicate_f FROM platform_private.charts2_private_freezes_v1 WHERE id=duplicate_id;
 EXECUTE 'SET LOCAL ROLE service_role';
 BEGIN
  PERFORM public.charts2_recording_workflow_v2(owner_id,owner_session,'stage_history',duplicate_id,duplicate_f.input_sha256,duplicate_f.ranking_sha256,NULL,(old_obs AT TIME ZONE 'Africa/Nairobi')::date+5,NULL);
  RAISE EXCEPTION 'projection_expected_receipt_chronology_denial';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM IS DISTINCT FROM 'charts2_retrospective_receipt_chronology_invalid' THEN RAISE; END IF; END;
 result:=public.charts2_recording_workflow_v2(owner_id,owner_session,'withdraw',current_id,f.input_sha256,f.ranking_sha256,NULL,edition_day,'I approve withdrawing this exact Kenya Top 100 edition.');
 IF result->>'status' IS DISTINCT FROM 'withdrawn' OR public.charts2_public_recording_projection_v2(eid) IS NOT NULL THEN RAISE EXCEPTION 'projection_withdrawal_invalid';END IF;
 EXECUTE 'RESET ROLE';
 RAISE NOTICE 'WK_GATE3_PUBLIC_PROJECTION_ROLLBACK=PASS (synthetic first release, exact movement, privacy, withdrawal)';
END $proof$;

ROLLBACK TO SAVEPOINT wk_projection_fixture;
RELEASE SAVEPOINT wk_projection_fixture;

do $charts2_recording_release_acl$
declare sig text; role_name text;
begin
  if not has_function_privilege('service_role','public.charts2_recording_workflow_v2(uuid,uuid,text,uuid,text,text,uuid,date,text)','EXECUTE')
     or not has_function_privilege('service_role','public.charts2_recording_freeze_preflight_v2()','EXECUTE') then
    raise exception 'charts2_ci_service_workflow_missing';
  end if;
  foreach role_name in array array['anon','authenticated'] loop
    foreach sig in array array['public.charts2_recording_workflow_v2(uuid,uuid,text,uuid,text,text,uuid,date,text)',
        'public.charts2_recording_freeze_preflight_v2()'] loop
      if has_function_privilege(role_name,sig,'EXECUTE') then raise exception 'charts2_ci_workflow_exposed'; end if;
    end loop;
  end loop;
  foreach role_name in array array['anon','authenticated','service_role'] loop
    foreach sig in array array['public.charts2_freeze_private_candidate_v1(text,uuid,text)',
      'public.charts2_freeze_recording_candidate_v2(text,text,uuid,text)',
      'platform_private.charts2_compute_recording_freeze_v2(jsonb)',
      'platform_private.charts2_stage_recording_draft_v2(uuid,text,text)',
      'platform_private.charts2_assert_recording_draft_v2(text)',
      'platform_private.charts2_assert_release_fresh_v2(uuid,timestamp with time zone)',
      'platform_private.charts2_release_recording_edition_v2(text,text,text,date,text,text)',
      'platform_private.charts2_release_audit_guard_v2()'] loop
      if has_function_privilege(role_name,sig,'EXECUTE') then raise exception 'charts2_ci_private_writer_exposed'; end if;
    end loop;
  end loop;
  if (select count(*) from pg_catalog.pg_trigger where tgrelid in
      ('public.wk_chart_editions_v2'::regclass,'public.wk_chart_entries_v2'::regclass,'public.wk_chart_source_coverage_v2'::regclass)
       and tgname='charts2_recording_draft_guard_v2' and tgenabled='O' and not tgisinternal)<>3
     or not exists(select 1 from pg_catalog.pg_trigger where tgrelid='public.admin_audit_events'::regclass
       and tgname='charts2_release_audit_guard_v2' and tgenabled='O' and not tgisinternal)
  then raise exception 'charts2_ci_release_guard_missing'; end if;
  raise notice 'WK_CHARTS2_CI_RECORDING_WORKFLOW_ACL=PASS';
end $charts2_recording_release_acl$;

-- Build a fully synthetic 100-recording snapshot from the existing synthetic
-- five-source reader. No actual historical rows or provider bytes are copied.
-- The current SQL authority computes the immutable candidate, not the fixture.
do $charts2_release_fixture_setup$
declare
  s jsonb; receipts jsonb; apple jsonb; recs jsonb:='[]'::jsonb; resolutions jsonb:='[]'::jsonb;
  expected jsonb; r_id uuid; ev_id uuid; i integer; title text; actor uuid:=gen_random_uuid();
  sid uuid:=gen_random_uuid(); fid uuid; candidate jsonb; material jsonb;
  obs timestamptz:=transaction_timestamp()-interval '8 days'; native_day date;
  matrix_case record; matrix_receipts jsonb; matrix_s jsonb; matrix_m jsonb; matrix_mdundo jsonb; matrix_rank jsonb;
begin
  s:=public.charts2_studio_private_snapshot_v1();
  native_day:=(obs AT TIME ZONE 'UTC')::date-((extract(isodow from obs AT TIME ZONE 'UTC')::int+3)%7);
  if native_day=(obs AT TIME ZONE 'UTC')::date then native_day:=native_day-7;end if;
  select jsonb_agg(v||jsonb_build_object('observed_at',obs,'original_verified_at',obs+interval '1 minute',
    'provider_week_ending_date',case when v->>'source_key'='youtube_ke' then to_jsonb(native_day) else 'null'::jsonb end,
    'provider_updated_at',null) order by (v->>'source_key') collate "C") into receipts
    from jsonb_array_elements(s->'receipts') x(v);
  select v into strict apple from jsonb_array_elements(receipts) x(v) where v->>'source_key'='apple_ke';
  select jsonb_agg(jsonb_build_object('receipt_id',v->>'id','original_sha256',v->>'original_sha256') order by (v->>'source_key') collate "C") into expected
    from jsonb_array_elements(receipts) x(v);
  for i in 1..100 loop
    r_id:=gen_random_uuid(); ev_id:=gen_random_uuid(); title:='Fixture Track '||i;
    recs:=recs||jsonb_build_array(jsonb_build_object('recording_id',r_id,'id',ev_id,'revision',1,'state','confirmed','canonical_track_id',null,
      'assertions',jsonb_build_array(jsonb_build_object('field','title','value',title),jsonb_build_object('field','artist_display','value','Fixture Artist'))));
    resolutions:=resolutions||jsonb_build_array(jsonb_build_object('source_key','apple_ke','receipt_id',apple->>'id','original_sha256',apple->>'original_sha256',
      'rank',i,'provider_track_id',apple->'observations'->(i-1)->>'provider_track_id','state','resolved','recording_id',r_id,'canonical_track_id',null,
      'determination_event_id',ev_id,'revision',1,'binding_kind','receipt_review'));
  end loop;
  s:=s||jsonb_build_object('receipts',receipts,'registry_links','[]'::jsonb,'determination_snapshot',jsonb_build_object(
    'contract','charts2-recording-determination-snapshot/v1','recordings',recs,'resolutions',resolutions,
    'eligibility_decisions','[]'::jsonb,'expected_receipts',expected));
  candidate:=platform_private.charts2_compute_recording_freeze_v2(s); material:=candidate->'manifest';
  if jsonb_array_length(material->'ranking') is distinct from 100
     or material#>>'{disclosure,confirmed_candidates}' is distinct from '100'
     or material#>>'{disclosure,resolved_appearances}' is distinct from '100'
     or material#>>'{disclosure,unresolved_appearances}' is distinct from '500'
     or material#>>'{disclosure,conflicts}' is distinct from '0'
     or material#>>'{ranking,0,score_units}' is distinct from '4000'
     or material#>>'{ranking,99,score_units}' is distinct from '40'
     or candidate->>'input_sha256' is distinct from encode(extensions.digest(material::text,'sha256'),'hex')
     or candidate->>'ranking_sha256' is distinct from encode(extensions.digest((material->'ranking')::text,'sha256'),'hex')
  then raise exception 'charts2_ci_recording_rank_failed';end if;

  -- Actual SQL scorer, not a duplicate implementation of the policy.
  -- Source bytes are synthetic; receipt IDs, hashes and CAS order stay fixed.
  FOR matrix_case IN SELECT * FROM (VALUES
    ('mdundo98','mdundo_ke',98,'partial_depth','normal',NULL::text),
    ('mdundo99','mdundo_ke',99,'partial_depth','normal',NULL::text),
    ('mdundo100','mdundo_ke',100,'succeeded','normal',NULL::text),
    ('mdundo97','mdundo_ke',97,'partial_depth','normal','charts2_freeze_receipt_unqualified'),
    ('mdundo98_success','mdundo_ke',98,'succeeded','normal','charts2_freeze_receipt_unqualified'),
    ('mdundo100_partial','mdundo_ke',100,'partial_depth','normal','charts2_freeze_receipt_unqualified'),
    ('fake_full','mdundo_ke',100,'succeeded','short_array','charts2_freeze_receipt_unqualified'),
    ('internal_gap','mdundo_ke',98,'partial_depth','gap','charts2_freeze_duplicate_or_invalid_rank'),
    ('duplicate_rank','mdundo_ke',98,'partial_depth','duplicate','charts2_freeze_duplicate_or_invalid_rank'),
    ('apple99','apple_ke',99,'partial_depth','normal','charts2_freeze_receipt_unqualified'),
    ('audiomack99','audiomack_ke',99,'partial_depth','normal','charts2_freeze_receipt_unqualified'),
    ('youtube99','youtube_ke',99,'partial_depth','normal','charts2_freeze_receipt_unqualified'),
    ('shazam199','shazam_ke',199,'partial_depth','normal','charts2_freeze_receipt_unqualified')
  ) x(label,source_key,observed_depth,receipt_status,variant,expected_error)
  LOOP
    SELECT jsonb_agg(CASE WHEN v->>'source_key'=matrix_case.source_key THEN
      v||jsonb_build_object('observed_depth',matrix_case.observed_depth,'observed_status',matrix_case.receipt_status,
       'observations',(SELECT jsonb_agg(CASE
          WHEN matrix_case.variant='gap' AND n=98 THEN jsonb_set(o,'{rank}','99'::jsonb)
          WHEN matrix_case.variant='duplicate' AND n=98 THEN jsonb_set(o,'{rank}','97'::jsonb)
          ELSE o END ORDER BY n)
         FROM jsonb_array_elements(v->'observations') WITH ORDINALITY a(o,n)
         WHERE n<=CASE WHEN matrix_case.variant='short_array' THEN 98 ELSE matrix_case.observed_depth END))
      ELSE v END ORDER BY rn) INTO matrix_receipts
    FROM jsonb_array_elements(receipts) WITH ORDINALITY q(v,rn);
    matrix_s:=jsonb_set(s,'{receipts}',matrix_receipts);
    IF matrix_case.expected_error IS NULL THEN
      SELECT v INTO STRICT matrix_mdundo FROM jsonb_array_elements(matrix_receipts) q(v) WHERE v->>'source_key'='mdundo_ke';
      -- Rank 98 is an independently reviewed occurrence of the same synthetic
      -- recording as Apple rank 98. Its score must use declared depth 100.
      matrix_s:=jsonb_set(matrix_s,'{determination_snapshot,resolutions}',
        resolutions||jsonb_build_array((resolutions->97)||jsonb_build_object(
         'source_key','mdundo_ke','receipt_id',matrix_mdundo->>'id','original_sha256',matrix_mdundo->>'original_sha256',
         'provider_track_id',matrix_mdundo#>>'{observations,97,provider_track_id}')));
      matrix_m:=platform_private.charts2_compute_recording_freeze_v2(matrix_s)->'manifest';
      SELECT v INTO STRICT matrix_rank FROM jsonb_array_elements(matrix_m->'ranking') q(v)
       WHERE v->>'recording_id'=resolutions->97->>'recording_id';
      IF jsonb_array_length(matrix_m->'ranking') IS DISTINCT FROM 100
       OR matrix_m#>'{disclosure,resolved_appearances}' IS DISTINCT FROM '101'::jsonb
       OR matrix_m#>'{disclosure,unresolved_appearances}' IS DISTINCT FROM to_jsonb(399+matrix_case.observed_depth)
       OR matrix_rank->'score_units' IS DISTINCT FROM '270'::jsonb
       OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(matrix_rank->'source_contributions') q(v)
          WHERE v->>'source_key'='mdundo_ke' AND v->'rank'='98'::jsonb AND v->'depth'='100'::jsonb AND v->'credit_units'='150'::jsonb)
      THEN RAISE EXCEPTION 'charts2_ci_qualified_depth_matrix_invalid: %',matrix_case.label; END IF;
    ELSE
      BEGIN
        PERFORM platform_private.charts2_compute_recording_freeze_v2(matrix_s);
        RAISE EXCEPTION 'charts2_ci_qualified_depth_expected_denial: %',matrix_case.label;
      EXCEPTION WHEN raise_exception THEN
        IF SQLERRM IS DISTINCT FROM matrix_case.expected_error THEN RAISE; END IF;
      END;
    END IF;
    RAISE NOTICE 'WK_1472_SQL_DEPTH_CASE=% PASS',matrix_case.label;
  END LOOP;
  RAISE NOTICE 'WK_1472_SQL_DEPTH_MATRIX=PASS';
  insert into auth.users(id) values(actor);
  insert into public.user_role_assignments(user_id,role_key,status) values(actor,'chart_editor_global','active'),(actor,'registry_editor','active'),(actor,'super_admin','active');
  -- Emulated disposable auth session, not a genuine JWT or actual founder approval.
  insert into auth.sessions(id,user_id,created_at,updated_at) values(sid,actor,transaction_timestamp(),transaction_timestamp());
  insert into platform_private.charts2_private_freezes_v1(methodology_version,scoring_policy_version,input_sha256,ranking_sha256,source_receipts,ranking,unresolved_observations,frozen_by,closure_manifest)
    values('consumption_led_cultural_presence_v1','charts2-private-ordinal-determination-v2',candidate->>'input_sha256',candidate->>'ranking_sha256',material->'source_receipts',material->'ranking',500,actor,material)
    returning id into fid;
  perform set_config('charts2.ci_actor',actor::text,true);
  perform set_config('charts2.ci_session',sid::text,true);
  perform set_config('charts2.ci_freeze',fid::text,true);
  raise notice 'WK_CHARTS2_CI_RECORDING_FREEZE_100=PASS (synthetic snapshot)';
end $charts2_release_fixture_setup$;

DO $charts2_ci_release$
DECLARE f platform_private.charts2_private_freezes_v1%rowtype; m jsonb; recs jsonb; obs timestamptz:=transaction_timestamp(); native_day date; synthetic uuid; bad_id uuid; ih text; bad_hash text; result jsonb; e_id text; expected_e_id text; roles text; n int; edition_day date;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM auth.sessions WHERE id=current_setting('charts2.ci_session')::uuid::uuid AND user_id=current_setting('charts2.ci_actor')::uuid::uuid) THEN RAISE EXCEPTION 'fixture_session_missing'; END IF;
 SELECT * INTO STRICT f FROM platform_private.charts2_private_freezes_v1 WHERE id=current_setting('charts2.ci_freeze')::uuid;
 IF NOT has_function_privilege('service_role','public.charts2_recording_workflow_v2(uuid,uuid,text,uuid,text,text,uuid,date,text)','EXECUTE') OR has_function_privilege('authenticated','public.charts2_recording_workflow_v2(uuid,uuid,text,uuid,text,text,uuid,date,text)','EXECUTE') OR has_function_privilege('anon','public.charts2_recording_workflow_v2(uuid,uuid,text,uuid,text,text,uuid,date,text)','EXECUTE') THEN RAISE EXCEPTION 'fixture_acl_invalid'; END IF;
 -- The server gateway is restricted to service_role. The synthetic session ID is used in this rolled-back fixture, not a real REST call.
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true); PERFORM set_config('request.jwt.claim.sub','',true);
 EXECUTE 'SET LOCAL ROLE service_role';
 result:=public.charts2_recording_workflow_v2(current_setting('charts2.ci_actor')::uuid,current_setting('charts2.ci_session')::uuid,'read',f.id,NULL,NULL,NULL,NULL,NULL);
 IF result#>>'{freeze,id}' IS DISTINCT FROM f.id::text OR result->'fresh' IS DISTINCT FROM 'false'::jsonb OR result->>'hold' IS DISTINCT FROM 'charts2_release_stale_receipt' THEN RAISE EXCEPTION 'fixture_historical_read_invalid'; END IF;
 IF auth.jwt()->>'role' IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'fixture_claim_restore_invalid'; END IF;
 BEGIN
  PERFORM public.charts2_recording_workflow_v2(current_setting('charts2.ci_actor')::uuid,'00000000-0000-4000-8000-000000000000','read',NULL,NULL,NULL,NULL,NULL,NULL); RAISE EXCEPTION 'fixture_expected_session_denial';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'charts2_workflow_session_denied' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.charts2_recording_workflow_v2(current_setting('charts2.ci_actor')::uuid,current_setting('charts2.ci_session')::uuid,'stage',f.id,f.input_sha256,f.ranking_sha256,NULL,NULL,NULL); RAISE EXCEPTION 'fixture_expected_historical_denial';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM IS DISTINCT FROM 'charts2_release_stale_receipt' THEN RAISE; END IF; END;
 BEGIN
  PERFORM public.charts2_recording_workflow_v2(current_setting('charts2.ci_actor')::uuid,current_setting('charts2.ci_session')::uuid,'publish',f.id,f.input_sha256,f.ranking_sha256,NULL,(clock_timestamp() AT TIME ZONE 'UTC')::date,'I approve publishing this exact Kenya Top 100 edition.'); RAISE EXCEPTION 'fixture_expected_release_hold';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM IS DISTINCT FROM 'charts2_release_stale_receipt' THEN RAISE; END IF; END;
 EXECUTE 'RESET ROLE';
 -- Synthetic fresh-date manifest copies, never committed. The bad copy has one explicitly stale known provider update.
 native_day:=(obs AT TIME ZONE 'UTC')::date-((extract(isodow from obs AT TIME ZONE 'UTC')::int+3)%7);
 IF native_day=(obs AT TIME ZONE 'UTC')::date THEN native_day:=native_day-7; END IF;
 SELECT jsonb_agg(r||jsonb_build_object('observed_at',obs,'provider_week_ending_date',CASE WHEN r->>'source_key'='youtube_ke' THEN to_jsonb(native_day) ELSE 'null'::jsonb END,'provider_updated_at',CASE WHEN r->>'source_key'='apple_ke' THEN to_jsonb(obs-interval '8 days') WHEN r->>'provider_updated_at' IS NOT NULL THEN to_jsonb(obs) ELSE 'null'::jsonb END) ORDER BY r->>'source_key') INTO recs FROM jsonb_array_elements(f.source_receipts) x(r);
 m:=jsonb_set(f.closure_manifest,'{source_receipts}',recs); bad_hash:=encode(extensions.digest(m::text,'sha256'),'hex');
 INSERT INTO platform_private.charts2_private_freezes_v1(methodology_version,scoring_policy_version,input_sha256,ranking_sha256,source_receipts,ranking,unresolved_observations,frozen_by,closure_manifest,previous_freeze_id) VALUES(f.methodology_version,f.scoring_policy_version,bad_hash,f.ranking_sha256,recs,f.ranking,f.unresolved_observations,current_setting('charts2.ci_actor')::uuid,m,f.id) RETURNING id INTO bad_id;
 SELECT jsonb_agg(r||CASE WHEN r->>'source_key'='apple_ke' THEN jsonb_build_object('provider_updated_at',obs) ELSE '{}'::jsonb END ORDER BY r->>'source_key') INTO recs FROM jsonb_array_elements(recs) x(r);
 m:=jsonb_set(f.closure_manifest,'{source_receipts}',recs); ih:=encode(extensions.digest(m::text,'sha256'),'hex');
 INSERT INTO platform_private.charts2_private_freezes_v1(methodology_version,scoring_policy_version,input_sha256,ranking_sha256,source_receipts,ranking,unresolved_observations,frozen_by,closure_manifest,previous_freeze_id) VALUES(f.methodology_version,f.scoring_policy_version,ih,f.ranking_sha256,recs,f.ranking,f.unresolved_observations,current_setting('charts2.ci_actor')::uuid,m,bad_id) RETURNING id INTO synthetic;
 expected_e_id:=platform_private.charts2_public_edition_id_v2(synthetic);
 EXECUTE 'SET LOCAL ROLE service_role';
 BEGIN
  PERFORM public.charts2_recording_workflow_v2(current_setting('charts2.ci_actor')::uuid,current_setting('charts2.ci_session')::uuid,'stage',bad_id,bad_hash,f.ranking_sha256,NULL,NULL,NULL); RAISE EXCEPTION 'fixture_expected_provider_update_denial';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM IS DISTINCT FROM 'charts2_release_provider_update_stale' THEN RAISE; END IF; END;
 result:=public.charts2_recording_workflow_v2(current_setting('charts2.ci_actor')::uuid,current_setting('charts2.ci_session')::uuid,'stage',synthetic,ih,f.ranking_sha256,NULL,NULL,NULL); e_id:=result->>'id';
 IF result->>'status' IS DISTINCT FROM 'draft' OR e_id IS DISTINCT FROM expected_e_id THEN RAISE EXCEPTION 'fixture_stage_result_invalid'; END IF;
 IF public.charts2_recording_workflow_v2(current_setting('charts2.ci_actor')::uuid,current_setting('charts2.ci_session')::uuid,'stage',synthetic,ih,f.ranking_sha256,NULL,NULL,NULL) IS DISTINCT FROM result THEN RAISE EXCEPTION 'fixture_stage_replay_invalid'; END IF;
 EXECUTE 'RESET ROLE';
 IF (SELECT count(*) FROM public.wk_chart_entries_v2 WHERE edition_id=e_id)<>100 OR (SELECT count(*) FROM public.wk_chart_source_coverage_v2 WHERE edition_id=e_id)<>5 THEN RAISE EXCEPTION 'fixture_stage_count_invalid'; END IF;
 IF EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 WHERE id=platform_private.charts2_public_edition_id_v2(f.id) OR id=platform_private.charts2_public_edition_id_v2(bad_id)) THEN RAISE EXCEPTION 'fixture_unapproved_draft'; END IF;
 EXECUTE 'SET LOCAL ROLE anon';
 IF EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 WHERE id=e_id) OR EXISTS(SELECT 1 FROM public.wk_chart_entries_v2 WHERE edition_id=e_id) OR EXISTS(SELECT 1 FROM public.wk_chart_source_coverage_v2 WHERE edition_id=e_id) THEN RAISE EXCEPTION 'fixture_draft_visible'; END IF;
 EXECUTE 'RESET ROLE';
 SELECT edition_date INTO STRICT edition_day FROM public.wk_chart_editions_v2 WHERE id=e_id;
 EXECUTE 'SET LOCAL ROLE service_role';
 BEGIN
  PERFORM public.charts2_recording_workflow_v2(current_setting('charts2.ci_actor')::uuid,current_setting('charts2.ci_session')::uuid,'publish',synthetic,ih,f.ranking_sha256,NULL,edition_day,'incorrect'); RAISE EXCEPTION 'fixture_expected_approval_denial';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM IS DISTINCT FROM 'charts2_release_approval_required' THEN RAISE; END IF; END;
 result:=public.charts2_recording_workflow_v2(current_setting('charts2.ci_actor')::uuid,current_setting('charts2.ci_session')::uuid,'publish',synthetic,ih,f.ranking_sha256,NULL,edition_day,'I approve publishing this exact Kenya Top 100 edition.');
 IF result->>'status' IS DISTINCT FROM 'published' OR result->'idempotent' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'fixture_publish_result_invalid'; END IF;
 result:=public.charts2_recording_workflow_v2(current_setting('charts2.ci_actor')::uuid,current_setting('charts2.ci_session')::uuid,'publish',synthetic,ih,f.ranking_sha256,NULL,edition_day,'I approve publishing this exact Kenya Top 100 edition.');
 IF result->'idempotent' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'fixture_publish_replay_invalid'; END IF;
 EXECUTE 'RESET ROLE';
 EXECUTE 'SET LOCAL ROLE anon';
 IF EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 WHERE id=e_id) OR EXISTS(SELECT 1 FROM public.wk_chart_entries_v2 WHERE edition_id=e_id) OR EXISTS(SELECT 1 FROM public.wk_chart_source_coverage_v2 WHERE edition_id=e_id) THEN RAISE EXCEPTION 'fixture_public_read_invalid'; END IF;
 EXECUTE 'RESET ROLE';
 EXECUTE 'SET LOCAL ROLE service_role';
 result:=public.charts2_recording_workflow_v2(current_setting('charts2.ci_actor')::uuid,current_setting('charts2.ci_session')::uuid,'withdraw',synthetic,ih,f.ranking_sha256,NULL,edition_day,'I approve withdrawing this exact Kenya Top 100 edition.');
 IF result->>'status' IS DISTINCT FROM 'withdrawn' OR result->'idempotent' IS DISTINCT FROM 'false'::jsonb THEN RAISE EXCEPTION 'fixture_withdraw_result_invalid'; END IF;
 result:=public.charts2_recording_workflow_v2(current_setting('charts2.ci_actor')::uuid,current_setting('charts2.ci_session')::uuid,'withdraw',synthetic,ih,f.ranking_sha256,NULL,edition_day,'I approve withdrawing this exact Kenya Top 100 edition.');
 IF result->'idempotent' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'fixture_withdraw_replay_invalid'; END IF;
 -- Service role cannot manufacture a chart-specific audit receipt, even with the same marker.
 PERFORM set_config('wakilisha.charts2_release_audit_id',e_id,true);
 BEGIN
  INSERT INTO public.admin_audit_events(actor_user_id,event_type,target_table,target_record_id,metadata) VALUES(current_setting('charts2.ci_actor')::uuid,'charts2_recording_withdrawn_v2','wk_chart_editions_v2',e_id,'{}'); RAISE EXCEPTION 'fixture_expected_audit_forge_denial';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 PERFORM set_config('wakilisha.charts2_release_audit_id','',true);
 EXECUTE 'RESET ROLE';
 IF (SELECT count(*) FROM public.admin_audit_events WHERE target_record_id=e_id AND event_type IN ('charts2_recording_published_v2','charts2_recording_withdrawn_v2') AND actor_user_id=current_setting('charts2.ci_actor')::uuid::uuid)<>2 THEN RAISE EXCEPTION 'fixture_release_audit_invalid'; END IF;
 BEGIN
  DELETE FROM public.admin_audit_events WHERE target_record_id=e_id AND event_type='charts2_recording_withdrawn_v2'; RAISE EXCEPTION 'fixture_expected_audit_denial';
 EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM IS DISTINCT FROM 'charts2_release_audit_immutable' THEN RAISE; END IF; END;
 EXECUTE 'SET LOCAL ROLE anon';
 IF EXISTS(SELECT 1 FROM public.wk_chart_editions_v2 WHERE id=e_id) OR EXISTS(SELECT 1 FROM public.wk_chart_entries_v2 WHERE edition_id=e_id) OR EXISTS(SELECT 1 FROM public.wk_chart_source_coverage_v2 WHERE edition_id=e_id) THEN RAISE EXCEPTION 'fixture_withdrawn_visible'; END IF;
 PERFORM set_config('request.jwt.claims',jsonb_build_object('role','anon')::text,true); PERFORM set_config('request.jwt.claim.sub','',true);
 IF has_table_privilege('anon','public.admin_audit_events','SELECT') THEN
  IF EXISTS(SELECT 1 FROM public.admin_audit_events WHERE target_record_id=e_id) THEN RAISE EXCEPTION 'fixture_audit_visible'; END IF;
 END IF;
 EXECUTE 'RESET ROLE';
END $charts2_ci_release$;
\echo WK_CHARTS2_CI_RECORDING_STAGE_PUBLISH_WITHDRAW=PASS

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
  -- Week-to-week knowledge and full qualified partial lifecycle, on the same
  -- rollback-only persisted fixture. No provider network or genuine JWT claim.
  DECLARE
    first_event platform_private.charts2_recording_determination_events_v1%rowtype;
    after_event platform_private.charts2_recording_determination_events_v1%rowtype;
    old_receipt platform_private.charts2_capture_receipts_v1%rowtype;
    current_youtube jsonb; current_apple jsonb; incoming jsonb; kept_refs jsonb; kept_assertions jsonb;
    changeset jsonb; snap jsonb; gate jsonb; frozen jsonb; release jsonb; projected jsonb; rank_row jsonb;
    expected_set jsonb:='[]'::jsonb; new_rows jsonb; new_hash text; new_id uuid; depth_now integer;
    active_time timestamptz:=transaction_timestamp()-interval '2 minutes';
    native_day date; k integer; actor_session uuid:=gen_random_uuid(); freeze_id uuid; edition_id text; release_day date;
  BEGIN
    SELECT * INTO STRICT first_event FROM platform_private.charts2_current_determinations_v1() e WHERE e.recording_id=recording;
    native_day:=(active_time AT TIME ZONE 'UTC')::date-((extract(isodow FROM active_time AT TIME ZONE 'UTC')::int+3)%7);
    IF native_day=(active_time AT TIME ZONE 'UTC')::date THEN native_day:=native_day-7; END IF;
    FOR old_receipt IN SELECT DISTINCT ON (source_key) * FROM platform_private.charts2_capture_receipts_v1
      ORDER BY source_key,created_at,id
    LOOP
      new_hash:=encode(extensions.digest('retention-fixture-week-2:'||old_receipt.source_key,'sha256'),'hex');
      depth_now:=CASE WHEN old_receipt.source_key='mdundo_ke' THEN 98 ELSE old_receipt.expected_depth END;
      SELECT jsonb_agg(CASE WHEN old_receipt.source_key='apple_ke' AND ord=1 THEN
        jsonb_set(o,'{artist}','"  FIXTURE  ARTIST  "'::jsonb)
        WHEN old_receipt.source_key='youtube_ke' AND ord=1 THEN
        jsonb_set(o,'{artist}','"Fixture Changed Credit"'::jsonb)
        ELSE o END ORDER BY ord) INTO new_rows
      FROM jsonb_array_elements(old_receipt.observations) WITH ORDINALITY x(o,ord) WHERE ord<=depth_now;
      INSERT INTO platform_private.charts2_capture_receipts_v1(
        source_key,source_endpoint,capture_mode,observed_at,original_object_key,
        original_byte_length,original_sha256,original_verified_at,original_content_type,
        expected_depth,observed_depth,observations,parser_version,method_revision,
        native_period_authority,provider_week_ending_date,created_at)
      VALUES(old_receipt.source_key,old_receipt.source_endpoint,old_receipt.capture_mode,active_time,
        old_receipt.source_key||'/'||left(new_hash,2)||'/'||new_hash||substring(old_receipt.original_object_key from '\.[^.]+$'),
        old_receipt.original_byte_length,new_hash,active_time+interval '1 minute',old_receipt.original_content_type,
        old_receipt.expected_depth,depth_now,
        new_rows,old_receipt.parser_version,old_receipt.method_revision,old_receipt.native_period_authority,
        CASE WHEN old_receipt.source_key='youtube_ke' THEN native_day ELSE NULL END,active_time+interval '1 minute')
      RETURNING id INTO new_id;
      expected_set:=expected_set||jsonb_build_array(jsonb_build_object('receipt_id',new_id,'original_sha256',new_hash));
      IF old_receipt.source_key='youtube_ke' THEN current_youtube:=jsonb_build_object('receipt_id',new_id,'original_sha256',new_hash,'rank',1,'reuse',true); END IF;
      IF old_receipt.source_key='apple_ke' THEN current_apple:=jsonb_build_object('receipt_id',new_id,'original_sha256',new_hash,'rank',1,'reuse',true); END IF;
    END LOOP;
    snap:=public.charts2_recording_determination_snapshot_v1();
    IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(snap#>'{determination_snapshot,resolutions}') q(v)
      WHERE v->>'receipt_id'=current_apple->>'receipt_id' AND v->>'recording_id'=recording::text
       AND v->>'binding_kind'='provider_reuse' AND v->>'state'='resolved')
     OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(snap#>'{determination_snapshot,resolutions}') q(v)
      WHERE v->>'receipt_id'=current_youtube->>'receipt_id' AND v->>'state'='conflict' AND v->>'recording_id' IS NULL)
    THEN RAISE EXCEPTION 'charts2_retention_label_equivalence_invalid'; END IF;
    SELECT jsonb_agg(jsonb_build_object('receipt_id',v->'receipt_id','original_sha256',v->'original_sha256',
      'rank',v->'rank','reuse',v->'reuse') ORDER BY ord) INTO kept_refs FROM jsonb_array_elements(first_event.appearances) WITH ORDINALITY q(v,ord);
    SELECT jsonb_agg(v-'status' ORDER BY ord) INTO kept_assertions FROM jsonb_array_elements(first_event.assertions) WITH ORDINALITY q(v,ord);
    changeset:=jsonb_build_array(jsonb_build_object('recording_id',recording,'expected_event_id',first_event.id,
      'canonical_track_id',first_event.canonical_track_id,'state','confirmed','appearances',kept_refs||jsonb_build_array(current_youtube),
      'assertions',kept_assertions,'review_note','Synthetic reviewer checked the changed source credit against the same recording and retained all earlier evidence.',
      'evidence_url','https://example.org/fixture-recording'));
    EXECUTE 'SET LOCAL ROLE authenticated';
    BEGIN
      PERFORM public.admin_save_charts2_recording_determination_v1(gen_random_uuid(),expected_set,
       jsonb_build_array(jsonb_set(changeset->0,'{appearances}',
         (changeset->0->'appearances')||jsonb_build_array(jsonb_set(current_youtube,'{rank}','2'::jsonb)))));
      RAISE EXCEPTION 'charts2_retention_competing_position_allowed';
    EXCEPTION WHEN raise_exception THEN
      IF SQLERRM IS DISTINCT FROM 'charts2_determination_receipt_position_conflict' THEN RAISE; END IF;
    END;
    result:=public.admin_save_charts2_recording_determination_v1(gen_random_uuid(),expected_set,changeset);
    EXECUTE 'RESET ROLE';
    SELECT * INTO STRICT after_event FROM platform_private.charts2_current_determinations_v1() e WHERE e.recording_id=recording;
    IF after_event.previous_event_id IS DISTINCT FROM first_event.id OR after_event.revision<>first_event.revision+1
      OR after_event.appearances IS DISTINCT FROM first_event.appearances||jsonb_build_array(platform_private.charts2_determination_appearance_v1(current_youtube))
      OR after_event.assertions IS DISTINCT FROM first_event.assertions
      OR NOT EXISTS(SELECT 1 FROM platform_private.charts2_recording_determination_events_v1 e WHERE e.id=first_event.id AND e.appearances=first_event.appearances AND e.assertions=first_event.assertions)
    THEN RAISE EXCEPTION 'charts2_retention_history_or_provenance_lost'; END IF;
    snap:=public.charts2_recording_determination_snapshot_v1();
    IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(snap#>'{determination_snapshot,resolutions}') q(v)
      WHERE v->>'receipt_id'=current_youtube->>'receipt_id' AND v->>'recording_id'=recording::text
       AND v->>'binding_kind'='receipt_review' AND v->>'state'='resolved')
      OR EXISTS(SELECT 1 FROM jsonb_array_elements(snap#>'{determination_snapshot,resolutions}') q(v) WHERE v->>'state'='conflict')
    THEN RAISE EXCEPTION 'charts2_retention_exact_review_failed'; END IF;
    -- Fill the remaining 99 confirmed identities through the authorized writer,
    -- not by fabricating a determination snapshot or private freeze.
    changeset:='[]'::jsonb;
    FOR k IN 2..100 LOOP
      incoming:=jsonb_set(current_apple,'{rank}',to_jsonb(k));
      changeset:=changeset||jsonb_build_array(jsonb_build_object('recording_id',NULL,'expected_event_id',NULL,'canonical_track_id',NULL,
        'state','confirmed','appearances',jsonb_build_array(incoming),'assertions',jsonb_build_array(
          jsonb_build_object('field','title','value','Fixture Recording '||k,'evidence',(incoming-'reuse')||jsonb_build_object('kind','receipt_observation')),
          jsonb_build_object('field','artist_display','value','Fixture Artist','evidence',(incoming-'reuse')||jsonb_build_object('kind','receipt_observation'))),
        'review_note','Synthetic reviewer confirmed this exact source recording and its observed title and artist.',
        'evidence_url','https://example.org/fixture-recording'));
      IF jsonb_array_length(changeset)=10 OR k=100 THEN
        EXECUTE 'SET LOCAL ROLE authenticated';
        PERFORM public.admin_save_charts2_recording_determination_v1(gen_random_uuid(),expected_set,changeset);
        EXECUTE 'RESET ROLE';
        changeset:='[]'::jsonb;
      END IF;
    END LOOP;
    INSERT INTO public.user_role_assignments(user_id,role_key,status) VALUES(actor,'super_admin','active');
    INSERT INTO auth.sessions(id,user_id,created_at,updated_at) VALUES(actor_session,actor,transaction_timestamp(),transaction_timestamp());
    PERFORM set_config('request.jwt.claims',jsonb_build_object('role','service_role')::text,true);
    PERFORM set_config('request.jwt.claim.sub','',true);
    EXECUTE 'SET LOCAL ROLE service_role';
    gate:=public.charts2_recording_freeze_preflight_v2();
    SELECT v INTO STRICT rank_row FROM jsonb_array_elements(gate#>'{manifest,ranking}') q(v) WHERE v->>'recording_id'=recording::text;
    IF gate#>>'{manifest,disclosure,confirmed_candidates}' IS DISTINCT FROM '100'
      OR gate#>>'{manifest,disclosure,resolved_appearances}' IS DISTINCT FROM '103'
      OR gate#>>'{manifest,disclosure,unresolved_appearances}' IS DISTINCT FROM '495'
      OR rank_row->>'source_count' IS DISTINCT FROM '4' OR rank_row->>'score_units' IS DISTINCT FROM '18000'
      OR EXISTS(SELECT 1 FROM jsonb_array_elements(rank_row->'source_contributions') q(v)
         WHERE NOT EXISTS(SELECT 1 FROM jsonb_array_elements(expected_set) r(e) WHERE e->>'receipt_id'=v->>'receipt_id'))
    THEN RAISE EXCEPTION 'charts2_retention_current_only_score_invalid'; END IF;
    frozen:=public.charts2_recording_workflow_v2(actor,actor_session,'freeze',NULL,gate->>'input_sha256',gate->>'ranking_sha256',
      (gate->>'latest_freeze_id')::uuid,NULL,'I approve freezing this exact 100-recording private chart candidate under Governed Editorial Closure v1. It will not publish.');
    freeze_id:=(frozen->>'id')::uuid;
    IF freeze_id IS NULL OR frozen->>'can_publish' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'charts2_retention_freeze_failed'; END IF;
    release:=public.charts2_recording_workflow_v2(actor,actor_session,'stage',freeze_id,gate->>'input_sha256',gate->>'ranking_sha256',NULL,NULL,NULL);
    edition_id:=release->>'id'; release_day:=(release->>'date')::date;
    IF release->>'status' IS DISTINCT FROM 'draft' THEN RAISE EXCEPTION 'charts2_retention_stage_failed'; END IF;
    release:=public.charts2_recording_workflow_v2(actor,actor_session,'publish',freeze_id,gate->>'input_sha256',gate->>'ranking_sha256',NULL,release_day,'I approve publishing this exact Kenya Top 100 edition.');
    projected:=public.charts2_public_recording_projection_v2(edition_id);
    IF release->>'status' IS DISTINCT FROM 'published' OR jsonb_array_length(projected->'entries') IS DISTINCT FROM 100
      OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(projected#>'{edition,sourceCoverage}') q(v)
        WHERE v->>'sourceKey'='mdundo_ke' AND v->>'expectedDepth'='100' AND v->>'observedDepth'='98')
      OR projected::text ~ '"(receipt_id|receiptId|original_sha256|originalSha256|recording_id|recordingId|determination_event_id)"'
    THEN RAISE EXCEPTION 'charts2_retention_partial_publication_invalid'; END IF;
    release:=public.charts2_recording_workflow_v2(actor,actor_session,'withdraw',freeze_id,gate->>'input_sha256',gate->>'ranking_sha256',NULL,release_day,'I approve withdrawing this exact Kenya Top 100 edition.');
    IF release->>'status' IS DISTINCT FROM 'withdrawn' OR public.charts2_public_recording_projection_v2(edition_id) IS NOT NULL
    THEN RAISE EXCEPTION 'charts2_retention_withdraw_failed'; END IF;
    EXECUTE 'RESET ROLE';
    -- After the newly reviewed changed credit, the provider can return to the
    -- original approved label. Both observations still support one identity.
    SELECT * INTO STRICT old_receipt FROM platform_private.charts2_capture_receipts_v1 r
      WHERE r.id=(current_youtube->>'receipt_id')::uuid;
    new_hash:=encode(extensions.digest('retention-fixture-week-3:youtube_ke','sha256'),'hex');
    INSERT INTO platform_private.charts2_capture_receipts_v1(
      source_key,source_endpoint,capture_mode,observed_at,original_object_key,
      original_byte_length,original_sha256,original_verified_at,original_content_type,
      expected_depth,observed_depth,observations,parser_version,method_revision,
      native_period_authority,provider_week_ending_date,created_at)
    VALUES(old_receipt.source_key,old_receipt.source_endpoint,old_receipt.capture_mode,active_time+interval '30 seconds',
      'youtube_ke/'||left(new_hash,2)||'/'||new_hash||'.json',
      old_receipt.original_byte_length,new_hash,active_time+interval '1 minute 30 seconds',old_receipt.original_content_type,
      old_receipt.expected_depth,old_receipt.observed_depth,jsonb_set(old_receipt.observations,'{0,artist}','"Fixture Artist"'::jsonb),
      old_receipt.parser_version,old_receipt.method_revision,old_receipt.native_period_authority,native_day,
      active_time+interval '1 minute 30 seconds') RETURNING id INTO new_id;
    snap:=public.charts2_recording_determination_snapshot_v1();
    IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(snap#>'{determination_snapshot,resolutions}') q(v)
      WHERE v->>'receipt_id'=new_id::text AND v->>'recording_id'=recording::text
       AND v->>'binding_kind'='provider_reuse' AND v->>'state'='resolved')
    THEN RAISE EXCEPTION 'charts2_retention_known_label_return_failed'; END IF;
    -- A deliberate opt-out on the newest reviewed receipt must still prevent
    -- later reuse; earlier positive evidence remains attached, not reactivated.
    expected_set:=jsonb_set(expected_set,'{4}',jsonb_build_object('receipt_id',new_id,'original_sha256',new_hash));
    changeset:=jsonb_build_array((jsonb_build_object('recording_id',recording,'expected_event_id',after_event.id,
      'canonical_track_id',after_event.canonical_track_id,'state','confirmed',
      'appearances',kept_refs||jsonb_build_array(jsonb_set(current_youtube,'{reuse}','false'::jsonb)),
      'assertions',kept_assertions,'review_note','Synthetic reviewer deliberately disabled future automatic reuse while preserving both exact source appearances.',
      'evidence_url','https://example.org/fixture-recording')));
    PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
    PERFORM set_config('request.jwt.claim.sub',actor::text,true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    PERFORM public.admin_save_charts2_recording_determination_v1(gen_random_uuid(),expected_set,changeset);
    EXECUTE 'RESET ROLE';
    snap:=public.charts2_recording_determination_snapshot_v1();
    IF EXISTS(SELECT 1 FROM jsonb_array_elements(snap#>'{determination_snapshot,resolutions}') q(v)
      WHERE v->>'receipt_id'=new_id::text AND v->>'rank'='1')
    THEN RAISE EXCEPTION 'charts2_retention_opt_out_ignored'; END IF;
    RAISE NOTICE 'WK_CHARTS2_RETENTION_REVIEWED_PARTIAL_LIFECYCLE=PASS (synthetic persisted reviews; rollback only)';
  END;

end
$determination$;
\if :{?charts2_determination_fixture_output}
\pset format unaligned
\pset tuples_only on
select 'WK_CHARTS2_DETERMINATION_FIXTURE_JSON='||current_setting('charts2.determination_fixture_snapshot');
\endif
rollback;
\echo WK_CHARTS2_DETERMINATION_ROLLBACK=PASS
