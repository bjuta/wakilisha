-- Permit the documented Mdundo researcher-origin fallback when the
-- autonomous GET method is shallow, held, or expired. This never admits GET.
BEGIN;

CREATE OR REPLACE FUNCTION public.charts2_get_mdundo_upload_method_context_v1()
RETURNS TABLE(method_revision integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT m.method_revision
  FROM platform_private.charts2_source_methods_v1 m
  WHERE m.source_key = 'mdundo_ke';
$function$;

REVOKE ALL ON FUNCTION public.charts2_get_mdundo_upload_method_context_v1()
  FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.charts2_get_mdundo_upload_method_context_v1()
  TO service_role;

ALTER TABLE platform_private.charts2_capture_receipts_v1
  DROP CONSTRAINT charts2_mdundo_page_upload_v1,
  ADD CONSTRAINT charts2_mdundo_page_upload_v1 CHECK (
    capture_mode<>'mdundo_page_upload' OR (
      source_key='mdundo_ke' AND market='KE'
      AND source_endpoint='https://play.mdundo.com/top-charts/ke'
      AND method_revision IS NOT NULL AND method_revision >= 0 AND captured_by IS NOT NULL
      AND original_content_type='text/html' AND parser_version='charts2-mdundo-page-upload-v1'
      AND original_object_key='mdundo_ke/'||left(original_sha256,2)||'/'||original_sha256||'.html'
      AND expected_depth=100 AND observed_depth BETWEEN 98 AND 100
      AND native_period_authority='unknown' AND provider_updated_at IS NULL
      AND provider_week_ending_date IS NULL AND original_verified_at>=observed_at
    )
  );

DO $mdundo_function_patch$
DECLARE
  v_definition text;
  v_before text := $expected$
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
$expected$;
  v_after text := $replacement$
  if capture_mode = 'service_original' then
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
  elsif capture_mode = 'mdundo_page_upload' then
    -- This is a signed-in operator-origin upload, not unattended collection.
    -- Bind the receipt to the current method revision without requiring that
    -- the GET collector be admitted or unexpired.
    if src is distinct from 'mdundo_ke'
       or ep is distinct from 'https://play.mdundo.com/top-charts/ke'
       or method_rev is null
       or not exists (
         select 1 from platform_private.charts2_source_methods_v1 m
         where m.source_key = 'mdundo_ke'
           and m.method_revision = method_rev
       )
    then
      raise exception using errcode='23514',message='charts2_mdundo_upload_method_context_invalid';
    end if;
$replacement$;
BEGIN
  v_definition := pg_get_functiondef(
    'public.charts2_commit_verified_original_v1(jsonb)'::regprocedure
  );
  IF length(v_definition)-length(replace(v_definition,v_before,'')) <> length(v_before) THEN
    RAISE EXCEPTION 'Mdundo upload method-gate preimage drift';
  END IF;
  v_definition := replace(v_definition,v_before,v_after);
  EXECUTE v_definition;
END
$mdundo_function_patch$;

COMMIT;
