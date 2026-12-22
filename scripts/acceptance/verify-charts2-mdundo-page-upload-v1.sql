\set ON_ERROR_STOP on
BEGIN;
DO $proof$
DECLARE
  receipt text:=pg_get_functiondef('public.charts2_commit_verified_original_v1(jsonb)'::regprocedure);
  freeze_def text:=pg_get_functiondef('platform_private.charts2_compute_recording_freeze_v2(jsonb)'::regprocedure);
  appearance text:=pg_get_functiondef('platform_private.charts2_determination_appearance_v1(jsonb)'::regprocedure);
BEGIN
  IF position('mdundo_page_upload' in receipt)=0 OR position('charts2_mdundo_upload_actor_not_authorized' in receipt)=0
     OR position('charts2_mdundo_upload_rows_invalid' in receipt)=0
     OR position('charts2-mdundo-page-upload-v1' in freeze_def)=0
     OR position('charts2-mdundo-page-upload-v1' in appearance)=0
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='platform_private.charts2_capture_receipts_v1'::regclass
       AND conname='charts2_mdundo_page_upload_v1' AND pg_get_constraintdef(oid) LIKE '%98%')
     OR has_function_privilege('anon','public.charts2_commit_verified_original_v1(jsonb)','EXECUTE')
     OR has_function_privilege('authenticated','public.charts2_commit_verified_original_v1(jsonb)','EXECUTE')
     OR NOT has_function_privilege('service_role','public.charts2_commit_verified_original_v1(jsonb)','EXECUTE')
  THEN RAISE EXCEPTION 'Mdundo receipt contract failed'; END IF;
END $proof$;
ROLLBACK;
SELECT 'MDUNDO_RECEIPT_CONTRACT=PASS';
