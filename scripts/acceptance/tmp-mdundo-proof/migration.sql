-- Mdundo first-party page intake. Preserve the existing 98-position release floor.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='120s';
DO $guard$
BEGIN
  IF md5(pg_get_functiondef('charts2_commit_verified_original_v1(jsonb)'::regprocedure)) <> '9fc97a69900536af20ca860df7ad11df' THEN RAISE EXCEPTION 'Mdundo preimage drift: charts2_commit_verified_original_v1(jsonb)'; END IF;
  IF md5(pg_get_functiondef('platform_private.charts2_compute_private_freeze_v1()'::regprocedure)) <> 'dfb77615078c09ca689f3a35786cf81f' THEN RAISE EXCEPTION 'Mdundo preimage drift: platform_private.charts2_compute_private_freeze_v1()'; END IF;
  IF md5(pg_get_functiondef('platform_private.charts2_determination_appearance_v1(jsonb)'::regprocedure)) <> '066733866192cbf329ff537ef5bc48cb' THEN RAISE EXCEPTION 'Mdundo preimage drift: platform_private.charts2_determination_appearance_v1(jsonb)'; END IF;
  IF md5(pg_get_functiondef('platform_private.charts2_compute_recording_freeze_v2(jsonb)'::regprocedure)) <> '582e7debd1c245aa6a9490222b9f6e9b' THEN RAISE EXCEPTION 'Mdundo preimage drift: platform_private.charts2_compute_recording_freeze_v2(jsonb)'; END IF;

END $guard$;
ALTER TABLE platform_private.charts2_capture_receipts_v1
 DROP CONSTRAINT charts2_capture_receipts_v1_capture_mode_check,
 ADD CONSTRAINT charts2_capture_receipts_v1_capture_mode_check
 CHECK (capture_mode IN ('research_original_upload','service_original','official_export_upload','mdundo_page_upload')),
 ADD CONSTRAINT charts2_mdundo_page_upload_v1 CHECK (
   capture_mode<>'mdundo_page_upload' OR (
     source_key='mdundo_ke' AND market='KE'
     AND source_endpoint='https://play.mdundo.com/top-charts/ke'
     AND method_revision IS NOT NULL AND method_revision>0 AND captured_by IS NOT NULL
     AND original_content_type='text/html' AND parser_version='charts2-mdundo-page-upload-v1'
     AND original_object_key='mdundo_ke/'||left(original_sha256,2)||'/'||original_sha256||'.html'
     AND expected_depth=100 AND observed_depth BETWEEN 98 AND 100
     AND native_period_authority='unknown' AND provider_updated_at IS NULL
     AND provider_week_ending_date IS NULL AND original_verified_at>=observed_at
   )
 );
CREATE OR REPLACE FUNCTION public.charts2_commit_verified_original_v1(p_capture jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  src text;
  ep text;
  capture_mode text;
  sha text;
  storage_key text;
  row_data jsonb;
  row_depth integer;
  expected integer;
  receipt_id uuid;
  method_rev integer;
begin
  if p_capture is null or jsonb_typeof(p_capture) <> 'object' then
    raise exception 'charts2_receipt_payload_invalid';
  end if;
  if exists (
    select 1 from jsonb_object_keys(p_capture) as k(key)
    where k.key <> all(array[
      'source_key','source_endpoint','capture_mode','observed_at',
      'original_object_key','original_sha256','original_byte_length',
      'original_verified_at','original_content_type','expected_depth',
      'observations','parser_version','provider_updated_at',
      'provider_week_ending_date','native_period_authority',
      'method_revision','captured_by','verification_state','operator_export_acknowledgement'
    ])
  ) then
    raise exception 'charts2_receipt_extra_fields';
  end if;

  src := p_capture->>'source_key';
  ep := p_capture->>'source_endpoint';
  sha := p_capture->>'original_sha256';
  storage_key := p_capture->>'original_object_key';
  capture_mode := p_capture->>'capture_mode';
  row_data := p_capture->'observations';
  method_rev := nullif(p_capture->>'method_revision','')::integer;

  if (p_capture->>'verification_state') is distinct from 'server_sha256_storage_readback'
    or sha is null or sha !~ '^[a-f0-9]{64}$'
    or row_data is null or jsonb_typeof(row_data) <> 'array'
    or jsonb_array_length(row_data) not between 1 and 200
    or p_capture->>'captured_by' is null then
    raise exception 'charts2_receipt_unverified';
  end if;

  row_depth := jsonb_array_length(row_data);
  expected := case when src = 'shazam_ke' then 200
             when src in ('apple_ke','mdundo_ke','youtube_ke','audiomack_ke')
             then 100 else null end;
  if expected is null or p_capture->>'expected_depth' <> expected::text then
    raise exception 'charts2_receipt_source_depth_invalid';
  end if;

  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'charts2-evidence-private-v1'
      and o.name = storage_key
  ) then
    raise exception 'charts2_private_original_missing';
  end if;

  if capture_mode not in ('official_export_upload','mdundo_page_upload')
     and p_capture ? 'operator_export_acknowledgement' then
    raise exception using errcode='23514',message='charts2_export_acknowledgement_wrong_mode';
  end if;

  if capture_mode = 'mdundo_page_upload' then
    if src is distinct from 'mdundo_ke'
       or ep is distinct from 'https://play.mdundo.com/top-charts/ke'
       or p_capture->>'operator_export_acknowledgement' is distinct from
          'I confirm this is the unmodified Mdundo Kenya Top Songs page captured at the stated time.'
       or p_capture->>'parser_version' is distinct from 'charts2-mdundo-page-upload-v1'
       or p_capture->>'original_content_type' is distinct from 'text/html'
       or storage_key is distinct from 'mdundo_ke/'||left(sha,2)||'/'||sha||'.html'
       or row_depth not between 98 and 100
       or p_capture->>'native_period_authority' is distinct from 'unknown'
       or p_capture->>'provider_updated_at' is not null
       or p_capture->>'provider_week_ending_date' is not null
       or (p_capture->>'observed_at')::timestamptz > now()
       or (p_capture->>'observed_at')::timestamptz < now()-interval '24 hours'
       or (p_capture->>'original_verified_at')::timestamptz < (p_capture->>'observed_at')::timestamptz
    then raise exception using errcode='23514',message='charts2_mdundo_upload_unqualified'; end if;
    if not exists (
      select 1 from public.user_role_assignments ura
      join public.role_capabilities rc on rc.role_key=ura.role_key
      where ura.user_id=(p_capture->>'captured_by')::uuid and ura.status='active'
        and (ura.expires_at is null or ura.expires_at>now()) and rc.capability_key='manage_charts'
    ) then raise exception using errcode='42501',message='charts2_mdundo_upload_actor_not_authorized'; end if;
    if not exists (select 1 from storage.objects o
      where o.bucket_id='charts2-evidence-private-v1' and o.name=storage_key
        and o.metadata->>'size'=p_capture->>'original_byte_length'
        and o.metadata->>'mimetype'='text/html')
    then raise exception using errcode='23514',message='charts2_mdundo_upload_storage_mismatch'; end if;
    if exists (select 1 from jsonb_array_elements(row_data) with ordinality x(o,n)
      where jsonb_typeof(o) is distinct from 'object'
        or o->>'rank' is distinct from n::text
        or coalesce(o->>'provider_track_id','') !~ '^[a-zA-Z0-9_./-]{1,180}$'
        or jsonb_typeof(o->'title') is distinct from 'string'
        or length(btrim(coalesce(o->>'title',''))) not between 1 and 500
        or jsonb_typeof(o->'artist') is distinct from 'string'
        or length(btrim(coalesce(o->>'artist',''))) not between 1 and 500
    ) or (select count(distinct o->>'provider_track_id') from jsonb_array_elements(row_data) x(o))<>row_depth
    then raise exception using errcode='23514',message='charts2_mdundo_upload_rows_invalid'; end if;
  end if;

  if capture_mode in ('service_original','mdundo_page_upload') then
    if method_rev is null or not exists (
      select 1 from platform_private.charts2_source_methods_v1 m
      where m.source_key = src
        and m.exact_endpoint = ep
        and m.method_revision = method_rev
        and (
          (m.source_key <> 'youtube_ke' and m.reviewed_method = 'GET')
          or (m.source_key = 'youtube_ke'
              and m.reviewed_method = 'POST'
              and m.exact_endpoint = 'https://charts.youtube.com/youtubei/v1/browse?alt=json')
        )
        and m.review_state = 'collector_admitted'
        and m.authorization_expires_at > now()
        and m.access_evidence_sha256 is not null
    ) then
      raise exception 'charts2_source_method_not_admitted';
    end if;
  elsif capture_mode = 'official_export_upload' then
    -- Only the signed-in, explicitly attested first-party YouTube CSV path.
    -- The selected period is operator-confirmed, NOT embedded in CSV bytes.
    if src is distinct from 'youtube_ke'
       or ep is distinct from 'https://charts.youtube.com/charts/TopSongs/ke'
       or method_rev is not null
       or p_capture->>'operator_export_acknowledgement' is distinct from
          'I confirm this unmodified YouTube Charts CSV is Kenya Weekly Top Songs for the selected week.'
       or p_capture->>'native_period_authority' is distinct from 'operator_confirmed_official_export'
       or p_capture->>'parser_version' is distinct from 'charts2-youtube-official-export-v1'
       or p_capture->>'original_content_type' is distinct from 'text/csv'
       or storage_key is distinct from 'youtube_ke/'||left(sha,2)||'/'||sha||'.csv'
       or row_depth<>100
       or p_capture->>'provider_updated_at' is not null
       or p_capture->>'provider_week_ending_date' is null
       or p_capture->>'observed_at' is null
       or p_capture->>'original_verified_at' is null
       or (p_capture->>'original_verified_at')::timestamptz < (p_capture->>'observed_at')::timestamptz
       or extract(isodow from (p_capture->>'provider_week_ending_date')::date)<>4
       or (p_capture->>'provider_week_ending_date')::date >=
          ((p_capture->>'observed_at')::timestamptz at time zone 'UTC')::date
    then
      raise exception using errcode='23514',message='charts2_youtube_export_receipt_unqualified';
    end if;
    -- Recheck the same active, unexpired capability used by the Edge session.
    if not exists (
      select 1 from public.user_role_assignments ura
      join public.role_capabilities rc on rc.role_key=ura.role_key
      where ura.user_id=(p_capture->>'captured_by')::uuid
        and ura.status='active'
        and (ura.expires_at is null or ura.expires_at>now())
        and rc.capability_key='manage_charts'
    ) then
      raise exception using errcode='42501',message='charts2_youtube_export_actor_not_authorized';
    end if;
    if not exists (
      select 1 from storage.objects o
      where o.bucket_id='charts2-evidence-private-v1' and o.name=storage_key
        and o.metadata->>'size'=p_capture->>'original_byte_length'
        and o.metadata->>'mimetype'='text/csv'
    ) then
      raise exception using errcode='23514',message='charts2_youtube_export_storage_metadata_mismatch';
    end if;
    if exists (
      select 1 from jsonb_array_elements(row_data) with ordinality as x(o,n)
      where jsonb_typeof(o) is distinct from 'object'
        or jsonb_typeof(o->'rank') is distinct from 'number'
        or o->>'rank' is distinct from n::text
        or coalesce(o->>'provider_track_id','') !~ '^[A-Za-z0-9_-]{11}$'
        or o->>'provider_url' is distinct from 'https://www.youtube.com/watch?v='||(o->>'provider_track_id')
        or jsonb_typeof(o->'title') is distinct from 'string'
        or length(btrim(coalesce(o->>'title',''))) not between 1 and 500
        or coalesce(o->>'title','') ~ '[[:cntrl:]]'
        or jsonb_typeof(o->'artist') is distinct from 'string'
        or length(btrim(coalesce(o->>'artist',''))) not between 1 and 500
        or coalesce(o->>'artist','') ~ '[[:cntrl:]]'
        or jsonb_typeof(o->'view_count') is distinct from 'number'
        or coalesce(o->>'view_count','') !~ '^(0|[1-9][0-9]{0,14})$'
    ) or (select count(distinct o->>'provider_track_id') from jsonb_array_elements(row_data) x(o))<>100 then
      raise exception using errcode='23514',message='charts2_youtube_export_rows_unqualified';
    end if;
    if exists (
      select 1 from (
        select (o->>'view_count')::bigint as views,
          lag((o->>'view_count')::bigint) over(order by n) as previous_views
        from jsonb_array_elements(row_data) with ordinality x(o,n)
      ) v where views>previous_views
    ) then
      raise exception using errcode='23514',message='charts2_youtube_export_view_order_invalid';
    end if;
  elsif capture_mode = 'research_original_upload' then
    if method_rev is not null then
      raise exception 'charts2_unadmitted_original_must_have_null_method_revision';
    end if;
  else
    raise exception 'charts2_capture_mode_invalid';
  end if;

  insert into platform_private.charts2_capture_receipts_v1
    (source_key,source_endpoint,capture_mode,observed_at,
     original_object_key,original_byte_length,original_sha256,
     original_verified_at,original_content_type,
     expected_depth,observed_depth,observations,parser_version,
     provider_updated_at,provider_week_ending_date,
     native_period_authority,method_revision,captured_by)
  values
    (src,ep,capture_mode,(p_capture->>'observed_at')::timestamptz,
     storage_key,(p_capture->>'original_byte_length')::integer,sha,
     (p_capture->>'original_verified_at')::timestamptz,
     p_capture->>'original_content_type',
     expected,row_depth,row_data,p_capture->>'parser_version',
     (p_capture->>'provider_updated_at')::timestamptz,
     (p_capture->>'provider_week_ending_date')::date,
     coalesce(p_capture->>'native_period_authority','unknown'),
     method_rev,(p_capture->>'captured_by')::uuid)
  on conflict (source_key,original_sha256) do nothing
  returning id into receipt_id;

  if receipt_id is null then
    select id into receipt_id
    from platform_private.charts2_capture_receipts_v1 r
    where r.source_key = src and r.original_sha256 = sha
      and r.original_object_key = storage_key
      and r.original_byte_length = (p_capture->>'original_byte_length')::integer
      and (
        (r.capture_mode not in ('official_export_upload','mdundo_page_upload')
         and p_capture->>'capture_mode' not in ('official_export_upload','mdundo_page_upload'))
        or
        (r.capture_mode='mdundo_page_upload'
         and p_capture->>'capture_mode'='mdundo_page_upload'
         and r.source_endpoint=ep and r.parser_version=p_capture->>'parser_version'
         and r.observations=row_data)
        or
        (r.capture_mode='official_export_upload'
         and p_capture->>'capture_mode'='official_export_upload'
         and r.source_endpoint=ep
         and r.original_content_type=p_capture->>'original_content_type'
         and r.parser_version=p_capture->>'parser_version'
         and r.native_period_authority=p_capture->>'native_period_authority'
         and r.provider_week_ending_date=(p_capture->>'provider_week_ending_date')::date
         and r.observations=row_data)
      );
    if receipt_id is null then
      if p_capture->>'capture_mode' in ('official_export_upload','mdundo_page_upload') then
        raise exception using errcode='PT409',message='charts2_duplicate_original_provenance_conflict';
      end if;
      raise exception 'charts2_duplicate_original_provenance_conflict';
    end if;
  end if;
  return receipt_id;
end;
$function$;

CREATE OR REPLACE FUNCTION platform_private.charts2_compute_private_freeze_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog,public,platform_private,extensions'
AS $function$
declare
  s jsonb;
  r jsonb;
  o jsonb;
  l jsonb;
  p jsonb;
  links jsonb;
  scores jsonb:='{}'::jsonb;
  seen_tracks jsonb:='{}'::jsonb;
  seen_ranks jsonb;
  source_receipts jsonb:='[]'::jsonb;
  input jsonb;
  ranking jsonb;
  input_sha text;
  rank_sha text;
  source_key text;
  provider_key text;
  expected_endpoint text;
  original_sha text;
  expected_depth integer;
  source_weight integer;
  observed_rank integer;
  rank_count integer;
  credit_units integer;
  receipt_id text;
  provider_id text;
  track_uuid text;
  eligible integer;
  source_count integer:=0;
  unresolved integer:=0;
  conflicts integer:=0;
  matches integer;
  existing jsonb;
  max_sources integer;
  required_weights constant jsonb :=
    '{"youtube_ke":30,"mdundo_ke":25,"apple_ke":20,"audiomack_ke":15,"shazam_ke":10}'::jsonb;
begin
  s:=public.charts2_studio_private_snapshot_v1();
  if s->>'contract' is distinct from 'charts2-private-studio/v1'
     or s->'methodology'->>'version' is distinct from
        'consumption_led_cultural_presence_v1'
     or s->'methodology'->>'scoring_policy_version' is distinct from
        'charts2-private-ordinal-v1'
     or s->'methodology'->'rule_set'->'weights' is distinct from required_weights
     or (s->'methodology'->'rule_set'->>'unit_denominator')::integer
          is distinct from 200
  then raise exception 'charts2_freeze_methodology_drift'; end if;
  if jsonb_typeof(s->'receipts') is distinct from 'array'
     or jsonb_array_length(s->'receipts')<>5
  then raise exception 'charts2_freeze_requires_five_receipts'; end if;
  links:=coalesce(s->'registry_links','[]'::jsonb);
  if jsonb_typeof(links)<>'array'
  then raise exception 'charts2_freeze_registry_snapshot_invalid'; end if;
  for r in select value from jsonb_array_elements(s->'receipts')
             order by value->>'source_key' loop
    source_count:=source_count+1;
    source_key:=r->>'source_key';
    case source_key
      when 'youtube_ke' then
        provider_key:='youtube';expected_depth:=100;source_weight:=30;
        expected_endpoint:='https://charts.youtube.com/youtubei/v1/browse?alt=json';
      when 'mdundo_ke' then
        provider_key:='mdundo';expected_depth:=100;source_weight:=25;
        expected_endpoint:='https://play.mdundo.com/top-charts/ke';
      when 'apple_ke' then
        provider_key:='apple_music';expected_depth:=100;source_weight:=20;
        expected_endpoint:='https://music.apple.com/ke/playlist/top-100-kenya/pl.0b36ea82865d4adeb9d1d62207aab172';
      when 'audiomack_ke' then
        provider_key:='audiomack';expected_depth:=100;source_weight:=15;
        expected_endpoint:='https://audiomack.com/geo-charts/playlist/kenya';
      when 'shazam_ke' then
        provider_key:='shazam';expected_depth:=200;source_weight:=10;
        expected_endpoint:='https://www.shazam.com/services/charts/csv/top-200/kenya';
      else raise exception 'charts2_freeze_source_invalid';
    end case;
    if (source_receipts @> jsonb_build_array(jsonb_build_object('source_key',source_key)))
    then raise exception 'charts2_freeze_duplicate_source'; end if;
    receipt_id:=r->>'id';
    original_sha:=r->>'original_sha256';
    if r->>'receipt_schema' is distinct from 'charts2-original-receipt/v1'
       or r->>'source_endpoint' is distinct from expected_endpoint
       or r->>'market' is distinct from 'KE'
       or (r->>'capture_mode' is distinct from 'service_original'
           and not (source_key='mdundo_ke' and r->>'capture_mode'='mdundo_page_upload'
             and r->>'parser_version'='charts2-mdundo-page-upload-v1'))
       or r->>'original_bucket' is distinct from 'charts2-evidence-private-v1'
       or original_sha !~ '^[a-f0-9]{64}$'
       or r->>'original_object_key' is distinct from
         source_key||'/'||left(original_sha,2)||'/'||original_sha||
         (case when source_key='youtube_ke' then '.json'
               when source_key='shazam_ke' then '.csv' else '.html' end)
       or coalesce((r->>'original_byte_length')::integer,0) not between 1 and 4000000
       or coalesce((r->>'method_revision')::integer,0)<1
       or coalesce((r->>'expected_depth')::integer,0)<>expected_depth
       or coalesce((r->>'observed_depth')::integer,0)<>expected_depth
       or r->>'observed_status' is distinct from 'succeeded'
       or (r->>'candidate_only')::boolean is distinct from true
       or (r->>'can_score')::boolean is distinct from false
       or (r->>'can_publish')::boolean is distinct from false
       or nullif(r->>'observed_at','') is null
       or nullif(r->>'original_verified_at','') is null
       or (r->>'observed_at')::timestamptz >
           (r->>'original_verified_at')::timestamptz
       or jsonb_typeof(r->'observations') is distinct from 'array'
       or jsonb_array_length(r->'observations')<>expected_depth
    then raise exception 'charts2_freeze_receipt_unqualified_%',source_key; end if;
    if source_key='youtube_ke' and (
       r->>'native_period_authority' is distinct from 'provider_declared_end_date'
       or nullif(r->>'provider_week_ending_date','') is null
    ) then raise exception 'charts2_freeze_youtube_week_unqualified'; end if;
    source_receipts:=source_receipts||jsonb_build_array(jsonb_build_object(
      'source_key',source_key,'receipt_id',receipt_id,'original_sha256',original_sha,
      'native_period_authority',r->>'native_period_authority',
      'observed_at',r->>'observed_at',
      'provider_updated_at',r->>'provider_updated_at',
      'provider_week_ending_date',r->>'provider_week_ending_date'));
    seen_ranks:='{}'::jsonb;
    for o in select value from jsonb_array_elements(r->'observations') loop
      if coalesce((o->>'rank') ~ '^[0-9]+$',false) is false
      then raise exception 'charts2_freeze_rank_invalid'; end if;
      observed_rank:=(o->>'rank')::integer;
      if observed_rank<1 or observed_rank>expected_depth or
         seen_ranks ? observed_rank::text or nullif(o->>'title','') is null
      then raise exception 'charts2_freeze_rank_or_title_invalid'; end if;
      seen_ranks:=seen_ranks||jsonb_build_object(observed_rank::text,true);
      provider_id:=nullif(o->>'provider_track_id','');
      if provider_id is null then unresolved:=unresolved+1;continue; end if;
      matches:=0;l:=null;
      for p in select value from jsonb_array_elements(links) loop
        if p->>'provider_key' is distinct from provider_key or
           p->>'provider_track_id' is distinct from provider_id
        then continue; end if;
        -- The actual Registry admits only manual, isrc and title/artist
        -- methods. A mere label claiming exact ID is NOT accepted authority.
        if p->>'track_status' is distinct from 'active'
           or p->>'match_status' is distinct from 'matched'
           or p->>'match_method' is distinct from 'manual'
           or (p->>'match_confidence')::numeric is distinct from 1
        then continue; end if;
        -- Exact provenance, reviewed by the existing Registry broker.
        if p->'review_evidence'->>'charts2_studio_review_v1' is distinct from 'true'
           or p->'review_evidence'->>'source_key' is distinct from source_key
           or p->'review_evidence'->>'receipt_id' is distinct from receipt_id
           or p->'review_evidence'->>'original_sha256' is distinct from original_sha
           or p->'review_evidence'->>'provider_track_id' is distinct from provider_id
           or length(btrim(coalesce(p->'review_evidence'->>'review_note','')))<40
           or coalesce(p->'review_evidence'->>'evidence_url','') not like 'https://%'
        then continue; end if;
        matches:=matches+1;l:=p;
      end loop;
      if matches=0 then unresolved:=unresolved+1;continue; end if;
      if matches<>1 then conflicts:=conflicts+1;continue; end if;
      track_uuid:=l->>'track_id';
      if track_uuid is null then conflicts:=conflicts+1;continue; end if;
      if seen_tracks ? (source_key||'/'||track_uuid) then
        conflicts:=conflicts+1;continue;
      end if;
      seen_tracks:=seen_tracks||jsonb_build_object(source_key||'/'||track_uuid,true);
      credit_units:=source_weight*(200/expected_depth)*
        (expected_depth-observed_rank+1);
      existing:=coalesce(scores->track_uuid,
        jsonb_build_object('track_id',track_uuid,'score_units',0,
          'source_contributions','[]'::jsonb));
      scores:=jsonb_set(scores,array[track_uuid],
        jsonb_build_object('track_id',track_uuid,
          'score_units',(existing->>'score_units')::integer+credit_units,
          'source_contributions',existing->'source_contributions'||
            jsonb_build_array(jsonb_build_object(
              'source_key',source_key,'receipt_id',receipt_id,
              'original_sha256',original_sha,'rank',observed_rank,
              'source_weight_points',source_weight,
              'credit_units',credit_units,'registry_provider_link_id',l->>'id'))),
        true);
    end loop;
    select count(*) into rank_count from jsonb_object_keys(seen_ranks);
    if rank_count<>expected_depth
    then raise exception 'charts2_freeze_rank_depth_gap'; end if;
  end loop;
  if source_count<>5 then raise exception 'charts2_freeze_source_count_invalid';end if;
  select count(*) into eligible from jsonb_each(scores);
  select coalesce(jsonb_agg(jsonb_build_object(
        'position',pos,'track_id',track_id,'score_units',units,
        'score_points',to_char(units::numeric/200,'FM999990.00'),
        'source_contributions',contributions) order by pos),'[]'::jsonb)
  into ranking
  from (
    select row_number() over (order by units desc,track_id asc)::integer as pos,
      track_id,units,contributions
    from (
      select key as track_id,(value->>'score_units')::integer as units,
        value->'source_contributions' as contributions
      from jsonb_each(scores)
    ) ordered_scores
  ) numbered
  where pos<=100;
  input:=jsonb_build_object(
    'methodology',s->'methodology','receipts',s->'receipts',
    'registry_links',s->'registry_links','review_policy','exact_manual_receipt_v1');
  input_sha:=encode(extensions.digest(input::text,'sha256'),'hex');
  rank_sha:=encode(extensions.digest(ranking::text,'sha256'),'hex');
  return jsonb_build_object('contract','charts2-private-freeze-preflight/v1',
    'methodology_version','consumption_led_cultural_presence_v1',
    'scoring_policy_version','charts2-private-ordinal-v1',
    'input_sha256',input_sha,'ranking_sha256',rank_sha,
    'eligible_count',eligible,'unresolved_count',unresolved,'conflict_count',conflicts,
    'source_receipts',source_receipts,'ranking',ranking,
    'freeze_ready',eligible>=100 and conflicts=0,
    'can_publish',false);
end
$function$;

CREATE OR REPLACE FUNCTION platform_private.charts2_compute_recording_freeze_v2(s jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
#variable_conflict use_column
DECLARE
 d jsonb:=s->'determination_snapshot'; r jsonb; o jsonb; src text; depth int; endpoint text; ext text;
 export_mode boolean; sha text; seen text[]:='{}'; ids text[]:='{}'; hashes text[]:='{}'; ranks int[]; native_ids text[];
 rank_no int; observed int; expected_total int:=0; previous_views numeric; views numeric; material jsonb; result jsonb;
BEGIN
 IF s->>'contract' IS DISTINCT FROM 'charts2-private-studio/v1'
 OR d->>'contract' IS DISTINCT FROM 'charts2-recording-determination-snapshot/v1'
 OR s->'methodology'->>'version' IS DISTINCT FROM 'consumption_led_cultural_presence_v1'
 OR s->'methodology'->>'scoring_policy_version' IS DISTINCT FROM 'charts2-private-ordinal-v1'
 OR s->'methodology'->'rule_set'->'weights' IS DISTINCT FROM '{"youtube_ke":30,"mdundo_ke":25,"apple_ke":20,"audiomack_ke":15,"shazam_ke":10}'::jsonb
 OR s->'methodology'->'rule_set'->'unit_denominator' IS DISTINCT FROM '200'::jsonb
 OR jsonb_typeof(s->'receipts') IS DISTINCT FROM 'array' OR jsonb_array_length(s->'receipts')<>5
 OR jsonb_typeof(d->'recordings') IS DISTINCT FROM 'array'
 OR jsonb_typeof(d->'resolutions') IS DISTINCT FROM 'array'
 OR jsonb_typeof(d->'eligibility_decisions') IS DISTINCT FROM 'array'
 OR jsonb_typeof(d->'expected_receipts') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'charts2_freeze_snapshot_unqualified'; END IF;
 FOR r IN SELECT value FROM jsonb_array_elements(s->'receipts') LOOP
   src:=r->>'source_key'; sha:=r->>'original_sha256'; export_mode:=r->>'capture_mode'='official_export_upload';
   CASE src
    WHEN 'youtube_ke' THEN depth:=100; endpoint:='https://charts.youtube.com/youtubei/v1/browse?alt=json'; ext:='.json';
    WHEN 'mdundo_ke' THEN depth:=100; endpoint:='https://play.mdundo.com/top-charts/ke'; ext:='.html';
    WHEN 'apple_ke' THEN depth:=100; endpoint:='https://music.apple.com/ke/playlist/top-100-kenya/pl.0b36ea82865d4adeb9d1d62207aab172'; ext:='.html';
    WHEN 'audiomack_ke' THEN depth:=100; endpoint:='https://audiomack.com/geo-charts/playlist/kenya'; ext:='.html';
    WHEN 'shazam_ke' THEN depth:=200; endpoint:='https://www.shazam.com/services/charts/csv/top-200/kenya'; ext:='.csv';
    ELSE RAISE EXCEPTION 'charts2_freeze_source_unqualified';
   END CASE;
   IF export_mode THEN
     IF src<>'youtube_ke' OR r->>'source_endpoint' IS DISTINCT FROM 'https://charts.youtube.com/charts/TopSongs/ke'
       OR r->'method_revision' IS DISTINCT FROM 'null'::jsonb OR r->>'original_content_type' IS DISTINCT FROM 'text/csv'
       OR r->>'parser_version' IS DISTINCT FROM 'charts2-youtube-official-export-v1'
       OR r->>'native_period_authority' IS DISTINCT FROM 'operator_confirmed_official_export'
       OR r->>'provider_updated_at' IS NOT NULL
       OR NOT coalesce(r->>'provider_week_ending_date' ~ '^\d{4}-\d{2}-\d{2}$',false)
       OR extract(isodow FROM (r->>'provider_week_ending_date')::date)<>4
       OR (r->>'observed_at')::timestamptz < (((r->>'provider_week_ending_date')::date+1)::timestamp AT TIME ZONE 'UTC')
     THEN RAISE EXCEPTION 'charts2_freeze_export_unqualified'; END IF;
     ext:='.csv';
   ELSE
     IF r->>'source_endpoint' IS DISTINCT FROM endpoint OR (r->>'capture_mode' IS DISTINCT FROM 'service_original'
       AND NOT (src='mdundo_ke' AND r->>'capture_mode'='mdundo_page_upload'
         AND r->>'parser_version'='charts2-mdundo-page-upload-v1'))
       OR coalesce((r->>'method_revision')::int,0)<1
       OR r->>'native_period_authority'='operator_confirmed_official_export'
       OR (r->>'native_period_authority'='provider_declared_end_date' AND r->>'provider_week_ending_date' IS NULL)
       OR (src='youtube_ke' AND (r->>'native_period_authority' IS DISTINCT FROM 'provider_declared_end_date' OR r->>'provider_week_ending_date' IS NULL))
     THEN RAISE EXCEPTION 'charts2_freeze_source_method_unqualified'; END IF;
   END IF;
   IF src=ANY(seen) OR r->>'id'=ANY(ids) OR sha=ANY(hashes)
     OR NOT coalesce(r->>'id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$',false)
     OR NOT coalesce(sha ~ '^[0-9a-f]{64}$',false)
     OR r->>'receipt_schema' IS DISTINCT FROM 'charts2-original-receipt/v1' OR r->>'market' IS DISTINCT FROM 'KE'
     OR r->>'original_bucket' IS DISTINCT FROM 'charts2-evidence-private-v1'
     OR r->>'original_object_key' IS DISTINCT FROM src||'/'||left(sha,2)||'/'||sha||ext
     OR coalesce((r->>'original_byte_length')::int,0) NOT BETWEEN 1 AND 4000000
     OR r->>'observed_at' IS NULL OR r->>'original_verified_at' IS NULL
     OR (r->>'observed_at')::timestamptz>(r->>'original_verified_at')::timestamptz
     OR r->'candidate_only' IS DISTINCT FROM 'true'::jsonb OR r->'can_score' IS DISTINCT FROM 'false'::jsonb
     OR r->'can_publish' IS DISTINCT FROM 'false'::jsonb
     OR r->'expected_depth' IS DISTINCT FROM to_jsonb(depth)
     OR NOT coalesce((r->'observed_depth'=to_jsonb(depth) AND r->>'observed_status'='succeeded')
       OR (src='mdundo_ke' AND r->'observed_depth' IN ('98'::jsonb,'99'::jsonb) AND r->>'observed_status'='partial_depth'),false)
     OR jsonb_typeof(r->'observations') IS DISTINCT FROM 'array' OR jsonb_array_length(r->'observations') IS DISTINCT FROM (r->>'observed_depth')::int
   THEN RAISE EXCEPTION 'charts2_freeze_receipt_unqualified'; END IF;
   observed:=(r->>'observed_depth')::int; expected_total:=expected_total+observed;
   seen:=array_append(seen,src); ids:=array_append(ids,r->>'id'); hashes:=array_append(hashes,sha);
   ranks:='{}'; native_ids:='{}'; previous_views:=1000000000000000;
   FOR o IN SELECT value FROM jsonb_array_elements(r->'observations') LOOP
     IF NOT coalesce(o->>'rank' ~ '^[0-9]+$',false) OR jsonb_typeof(o->'rank') IS DISTINCT FROM 'number'
       OR jsonb_typeof(o->'title') IS DISTINCT FROM 'string' OR nullif(btrim(o->>'title'),'') IS NULL
       OR (o->>'provider_track_id' IS NOT NULL AND (jsonb_typeof(o->'provider_track_id') IS DISTINCT FROM 'string' OR nullif(btrim(o->>'provider_track_id'),'') IS NULL))
     THEN RAISE EXCEPTION 'charts2_freeze_observation_unqualified'; END IF;
     rank_no:=(o->>'rank')::int;
     IF rank_no NOT BETWEEN 1 AND observed OR rank_no=ANY(ranks) THEN RAISE EXCEPTION 'charts2_freeze_duplicate_or_invalid_rank'; END IF;
     IF export_mode THEN
       views:=(o->>'view_count')::numeric;
       IF rank_no<>cardinality(ranks)+1 OR NOT coalesce(o->>'provider_track_id' ~ '^[A-Za-z0-9_-]{11}$',false)
         OR o->>'provider_track_id'=ANY(native_ids) OR o->>'provider_url' IS DISTINCT FROM 'https://www.youtube.com/watch?v='||(o->>'provider_track_id')
         OR jsonb_typeof(o->'artist') IS DISTINCT FROM 'string' OR nullif(btrim(o->>'artist'),'') IS NULL
         OR length(o->>'artist')>500 OR length(o->>'title')>500 OR ((o->>'artist')||(o->>'title')) ~ '[[:cntrl:]]'
         OR jsonb_typeof(o->'view_count') IS DISTINCT FROM 'number' OR views IS NULL OR views<>trunc(views)
         OR views NOT BETWEEN 0 AND 999999999999999 OR views>previous_views
       THEN RAISE EXCEPTION 'charts2_freeze_export_row_unqualified'; END IF;
       native_ids:=array_append(native_ids,o->>'provider_track_id');previous_views:=views;
     END IF;
     ranks:=array_append(ranks,rank_no);
   END LOOP;
 END LOOP;
 IF d->'expected_receipts' IS DISTINCT FROM (SELECT jsonb_agg(jsonb_build_object('receipt_id',v->>'id','original_sha256',v->>'original_sha256') ORDER BY (v->>'source_key') COLLATE "C") FROM jsonb_array_elements(s->'receipts') x(v))
 THEN RAISE EXCEPTION 'charts2_freeze_receipt_cas_invalid'; END IF;
 -- Independent SQL ranking, based on exactly the persisted determination projection.
 WITH policy(source_key,weight,depth) AS (VALUES ('youtube_ke',30,100),('mdundo_ke',25,100),('apple_ke',20,100),('audiomack_ke',15,100),('shazam_ke',10,200)),
 receipts AS MATERIALIZED (SELECT v FROM jsonb_array_elements(s->'receipts') x(v)),
 obs AS MATERIALIZED (SELECT p.*,r.v->>'id' receipt_id,r.v->>'original_sha256' original_sha256,
  (o.v->>'rank')::int rank,o.v->>'title' title,nullif(o.v->>'artist','') artist,o.v->>'provider_track_id' provider_id,
  p.weight*(200/p.depth)*(p.depth-(o.v->>'rank')::int+1) units FROM receipts r JOIN policy p ON p.source_key=r.v->>'source_key' CROSS JOIN LATERAL jsonb_array_elements(r.v->'observations') o(v)),
 res AS MATERIALIZED (SELECT v FROM jsonb_array_elements(d->'resolutions') x(v)),
 elig AS MATERIALIZED (SELECT v,v->'appearance' a FROM jsonb_array_elements(d->'eligibility_decisions') x(v)),
 rec AS MATERIALIZED (SELECT v FROM jsonb_array_elements(d->'recordings') x(v)),
 matched AS MATERIALIZED (SELECT o.*,r.v resolution,e.v decision,e.a appearance,
  r.v->>'recording_id' recording_id,r.v->>'canonical_track_id' track_id,r.v->>'determination_event_id' event_id,
  (r.v->>'revision')::int revision,r.v->>'binding_kind' binding_kind,
  CASE WHEN e.v->>'state'='excluded' THEN 'excluded' WHEN r.v IS NULL THEN 'unresolved' ELSE r.v->>'state' END disposition
  FROM obs o LEFT JOIN res r ON r.v->>'source_key'=o.source_key AND r.v->>'receipt_id'=o.receipt_id AND r.v->>'original_sha256'=o.original_sha256 AND (r.v->>'rank')::int=o.rank
  LEFT JOIN elig e ON e.a->>'source_key'=o.source_key AND e.a->>'receipt_id'=o.receipt_id AND e.a->>'original_sha256'=o.original_sha256 AND (e.a->>'rank')::int=o.rank),
 validated AS MATERIALIZED (SELECT m.*,rec.v recording FROM matched m LEFT JOIN rec ON rec.v->>'recording_id'=m.recording_id),
 scores AS (SELECT recording_id,track_id,event_id,revision,recording,sum(units)::int score_units,count(*)::int source_count,
  array_agg(source_key ORDER BY source_key COLLATE "C") source_keys,
  jsonb_agg(jsonb_build_object('source_key',source_key,'receipt_id',receipt_id,'rank',rank,'depth',depth,'weight_points',weight,'credit_units',units,
   'credit_points',to_char(units::numeric/200,'FM999990.00'),'original_sha256',original_sha256,'determination_event_id',event_id,'determination_revision',revision,'binding_kind',binding_kind) ORDER BY source_key COLLATE "C") source_contributions
  FROM validated WHERE disposition='resolved' GROUP BY recording_id,track_id,event_id,revision,recording),
 ordered AS MATERIALIZED (SELECT *,row_number() OVER (ORDER BY score_units DESC,recording_id COLLATE "C")::int position FROM scores),
 ranking AS MATERIALIZED (SELECT position,recording_id,track_id,event_id AS determination_event_id,revision AS determination_revision,score_units,to_char(score_units::numeric/200,'FM999990.00') score_points,source_count,source_contributions,recording FROM ordered),
 cutoff AS (SELECT max(score_units) FILTER(WHERE position=100) boundary,max(score_units) FILTER(WHERE position=101) next_boundary FROM ordered),
 sources AS (SELECT source_key,count(*) FILTER(WHERE disposition='resolved') resolved,count(*) FILTER(WHERE disposition='excluded') excluded,
  count(*) FILTER(WHERE disposition='unresolved') unresolved,count(*) FILTER(WHERE disposition='conflict') conflict,
  coalesce(max(units) FILTER(WHERE disposition='unresolved'),0) max_remaining_units,
  count(*) FILTER(WHERE disposition='unresolved' AND units>=(SELECT boundary FROM cutoff)) individual_at_or_above_cutoff FROM validated GROUP BY source_key),
 bounds AS (SELECT o.position,o.score_units,o.score_units+coalesce((SELECT sum(x.max_remaining_units) FROM sources x WHERE NOT x.source_key=ANY(o.source_keys)),0) upper_units FROM ordered o),
 disclosure AS (SELECT jsonb_build_object('confirmed_candidates',(SELECT count(*) FROM scores),'resolved_appearances',count(*) FILTER(WHERE disposition='resolved'),
  'excluded_appearances',count(*) FILTER(WHERE disposition='excluded'),'unresolved_appearances',count(*) FILTER(WHERE disposition='unresolved'),
  'conflicts',count(*) FILTER(WHERE disposition='conflict'),'rank_100_cutoff_units',(SELECT boundary FROM cutoff),'rank_101_units',(SELECT next_boundary FROM cutoff),
  'boundary_gap_units',(SELECT boundary-next_boundary FROM cutoff),
  'individual_at_or_above_cutoff_count',count(*) FILTER(WHERE disposition='unresolved' AND units>=(SELECT boundary FROM cutoff)),
  'new_unassigned_only_upper_bound_units',(SELECT sum(max_remaining_units) FROM sources),
  'outside_top100_candidates_with_upper_bound_at_or_above_cutoff',(SELECT count(*) FROM bounds WHERE position>100 AND upper_units>=(SELECT boundary FROM cutoff)),
  'top100_candidates_with_possible_additional_units',(SELECT count(*) FROM bounds WHERE position<=100 AND upper_units>score_units),
  'sources',(SELECT jsonb_agg(to_jsonb(x) ORDER BY source_key COLLATE "C") FROM sources x),
  'exclusion_reasons',coalesce((SELECT jsonb_object_agg(reason,n) FROM (SELECT decision->>'reason' reason,count(*) n FROM validated WHERE disposition='excluded' GROUP BY 1) q),'{}'::jsonb),
  'bounds_are_not_identity_or_eligibility_evidence',true,'mathematical_completeness_claimed',false) j FROM validated),
 checks AS (SELECT
   (SELECT count(*) FROM validated)=expected_total AND (SELECT count(*) FROM obs)=expected_total
   AND (SELECT count(*) FROM res)=(SELECT count(*) FROM matched WHERE resolution IS NOT NULL)
   AND (SELECT count(*) FROM elig)=(SELECT count(*) FROM matched WHERE decision IS NOT NULL)
   AND NOT EXISTS(SELECT 1 FROM validated WHERE disposition NOT IN ('resolved','excluded','unresolved') OR disposition IS NULL
     OR (decision->>'state'='excluded' AND resolution IS NOT NULL)
     OR (resolution IS NOT NULL AND (resolution->>'provider_track_id' IS DISTINCT FROM provider_id OR binding_kind NOT IN ('receipt_review','provider_reuse') OR binding_kind IS NULL OR (binding_kind='provider_reuse' AND provider_id IS NULL)))
     OR (decision IS NOT NULL AND (decision->>'state' NOT IN ('excluded','reopened') OR decision->>'state' IS NULL OR appearance->'reuse' IS DISTINCT FROM 'false'::jsonb OR appearance->>'title' IS DISTINCT FROM title OR appearance->>'artist' IS DISTINCT FROM artist OR appearance->>'provider_track_id' IS DISTINCT FROM provider_id OR (decision->>'state'='excluded' AND (decision->>'reason' NOT IN ('non_musical_sound','nonqualifying_reproduction','misattributed_or_misleading','other_ineligible') OR decision->>'reason' IS NULL)) OR (decision->>'state'='reopened' AND decision->>'reason' IS DISTINCT FROM 'reconsidered')))
     OR (disposition='resolved' AND (recording IS NULL OR recording->>'state' IS DISTINCT FROM 'confirmed' OR recording->>'id' IS DISTINCT FROM event_id OR recording->>'canonical_track_id' IS DISTINCT FROM track_id OR recording->'revision' IS DISTINCT FROM to_jsonb(revision) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(recording->'assertions') a(v) WHERE v->>'field'='title' AND nullif(btrim(v->>'value'),'') IS NOT NULL) OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(recording->'assertions') a(v) WHERE v->>'field'='artist_display' AND nullif(btrim(v->>'value'),'') IS NOT NULL))))
   AND NOT EXISTS(SELECT 1 FROM validated GROUP BY source_key,receipt_id,rank HAVING count(*)<>1)
   AND NOT EXISTS(SELECT 1 FROM validated WHERE disposition='resolved' GROUP BY source_key,recording_id HAVING count(*)>1)
   AND NOT EXISTS(SELECT 1 FROM validated WHERE disposition='resolved' AND provider_id IS NOT NULL GROUP BY source_key,provider_id HAVING count(DISTINCT recording_id)>1)
   AND NOT EXISTS(SELECT 1 FROM scores GROUP BY recording_id HAVING count(*)>1)
   AND NOT EXISTS(SELECT 1 FROM scores WHERE track_id IS NOT NULL GROUP BY track_id HAVING count(*)>1)
   AND NOT EXISTS(SELECT 1 FROM scores GROUP BY event_id HAVING count(*)>1)
   AND (SELECT count(*) FROM scores)>=100 ok)
 SELECT jsonb_build_object('valid',(SELECT ok FROM checks),'closure_policy_version','charts2-governed-editorial-closure-v1','scoring_policy_version','charts2-private-ordinal-determination-v2',
   'methodology',s->'methodology','receipts',s->'receipts','determination_snapshot',d,'registry_links',s->'registry_links',
   'source_receipts',(SELECT jsonb_agg(jsonb_build_object('source_key',v->>'source_key','receipt_id',v->>'id','original_sha256',v->>'original_sha256','native_period_authority',v->>'native_period_authority','observed_at',v->>'observed_at','provider_updated_at',v->>'provider_updated_at','provider_week_ending_date',v->>'provider_week_ending_date') ORDER BY (v->>'source_key') COLLATE "C") FROM receipts),
   'ranking',(SELECT jsonb_agg(to_jsonb(r) ORDER BY position) FROM ranking r WHERE position<=100),
   'all_candidates',(SELECT jsonb_agg(to_jsonb(r) ORDER BY position) FROM ranking r),'disclosure',(SELECT j FROM disclosure),'can_publish',false) INTO material;
 IF material->'valid' IS DISTINCT FROM 'true'::jsonb THEN RAISE EXCEPTION 'charts2_freeze_recording_authority_invalid'; END IF;
 material:=material-'valid';
 result:=jsonb_build_object('manifest',material,'input_sha256',encode(extensions.digest(material::text,'sha256'),'hex'),'ranking_sha256',encode(extensions.digest((material->'ranking')::text,'sha256'),'hex'),'can_publish',false);
 RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION platform_private.charts2_determination_appearance_v1(p_ref jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  r platform_private.charts2_capture_receipts_v1%rowtype;
  o jsonb;
  n integer;
  provider text;
begin
  if jsonb_typeof(p_ref) is distinct from 'object'
     or (p_ref->>'receipt_id') is null
     or coalesce(p_ref->>'original_sha256','') !~ '^[a-f0-9]{64}$'
     or jsonb_typeof(p_ref->'rank') is distinct from 'number'
     or coalesce(p_ref->>'rank','') !~ '^[1-9][0-9]{0,2}$'
     or jsonb_typeof(p_ref->'reuse') is distinct from 'boolean'
     or (p_ref-array['receipt_id','original_sha256','rank','reuse'])<>'{}'::jsonb
  then raise exception 'charts2_determination_bad_appearance'; end if;
  n:=(p_ref->>'rank')::integer;
  select * into r from platform_private.charts2_capture_receipts_v1
    where id=(p_ref->>'receipt_id')::uuid and original_sha256=p_ref->>'original_sha256'
      and market='KE' and candidate_only and not can_score and not can_publish
      and original_verified_at>=observed_at
      and (capture_mode in ('service_original','official_export_upload')
        or (source_key='mdundo_ke' and capture_mode='mdundo_page_upload'
          and parser_version='charts2-mdundo-page-upload-v1'))
      and observed_status in ('succeeded','partial_depth');
  if not found or n>r.observed_depth then
    raise exception 'charts2_determination_receipt_mismatch';
  end if;
  o:=r.observations->(n-1);
  provider:=case r.source_key when 'youtube_ke' then 'youtube'
    when 'mdundo_ke' then 'mdundo' when 'apple_ke' then 'apple_music'
    when 'audiomack_ke' then 'audiomack' when 'shazam_ke' then 'shazam' end;
  if provider is null or o->>'rank' is distinct from n::text
     or nullif(btrim(o->>'title'),'') is null
     or ((p_ref->>'reuse')::boolean and nullif(o->>'provider_track_id','') is null)
  then raise exception 'charts2_determination_observation_invalid';end if;
  return jsonb_build_object('receipt_id',r.id,'original_sha256',r.original_sha256,'rank',n,
    'reuse',(p_ref->>'reuse')::boolean,'source_key',r.source_key,'provider_key',provider,
    'provider_track_id',nullif(o->>'provider_track_id',''),'title',o->>'title',
    'artist',nullif(o->>'artist',''),'observed_at',r.observed_at);
end
$function$;
COMMIT;
