-- Preview only. Migration FILENAME must be generated via Mac Supabase CLI.
-- Requires the previously verified YouTube all-method deny and quota resource migration.
-- Adds a model tool gate and a dedicated, metadata-only API receipt append path.
-- DOES NOT issue source, provider, quota, or case-policy grants.
-- No raw Google API data, description text, key, or cross-channel feed is persisted.

ALTER TABLE mizizi_private.desk_tool_receipts_v1 DROP CONSTRAINT desk_tool_receipts_v1_operation_check;
ALTER TABLE mizizi_private.desk_tool_receipts_v1 ADD CONSTRAINT desk_tool_receipts_v1_operation_check
  CHECK (operation IN ('search_web','search_news','read_page','read_document','render_page',
  'inspect_visual','browse_page','recall_evidence','query_provider'));

DO $tool_patch$
DECLARE f text;
 old_guard text := $$if coalesce(v,'') not in ('search_web','search_news','read_page','read_document','browse_page','inspect_visual','recall_evidence')$$;
 new_guard text := $$if coalesce(v,'') not in ('search_web','search_news','read_page','read_document','browse_page','inspect_visual','recall_evidence','query_provider')$$;
 old_allow text := $$coalesce(op,'') not in ('search_web','search_news','read_page','read_document','render_page','inspect_visual','browse_page','recall_evidence')$$;
 new_allow text := $$coalesce(op,'') not in ('search_web','search_news','read_page','read_document','render_page','inspect_visual','browse_page','recall_evidence','query_provider')$$;
 old_branch text := $$  elsif op in ('search_web','search_news') then$$;
 new_branch text := $$  elsif op='query_provider' then
   -- No user-defined query, URL or vendor parameters can reach the provider adapter.
   -- Title/artist/video IDs are derived by the trusted worker from its current chart observation.
   if i is distinct from jsonb_build_object('query','case video metadata') then return null;end if;
  elsif op in ('search_web','search_news') then$$;
BEGIN
 f:=pg_get_functiondef('mizizi_private.guard_desk_operational_policy_v1()'::regprocedure);
 IF position(old_guard IN f)=0 OR (length(f)-length(replace(f,old_guard,'')))<>length(old_guard)
 THEN RAISE EXCEPTION 'MIZIZI_YOUTUBE_ISSUER_GUARD_DRIFT';END IF;
 EXECUTE replace(f,old_guard,new_guard);
 f:=pg_get_functiondef('public.mizizi_authorize_desk_model_operation_v1(jsonb,text,text,text)'::regprocedure);
 IF position(old_allow IN f)=0 OR position(old_branch IN f)=0
 OR (length(f)-length(replace(f,old_allow,'')))<>length(old_allow)
 OR (length(f)-length(replace(f,old_branch,'')))<>length(old_branch)
 THEN RAISE EXCEPTION 'MIZIZI_YOUTUBE_MODEL_GUARD_DRIFT';END IF;
 EXECUTE replace(replace(f,old_allow,new_allow),old_branch,new_branch);
END $tool_patch$;

-- Dedicated receipt RPC: existing desk_tool_receipts_v1 table, no new persistence framework.
-- Persist metadata only. Exact tool call proof, source custody policy, and the consumed
-- Google quota resource must all be current and case/lease/observation-bound.
CREATE OR REPLACE FUNCTION public.mizizi_record_desk_youtube_api_receipt_v1(
 p_call_text text, p_call_sha256 text, p_result_text text, p_result_sha256 text,
 p_quota_reservation_id uuid, p_api_metadata jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog'
AS $fn$
DECLARE
 c jsonb; b jsonb; s jsonb; result_body jsonb; meta jsonb;
 p mizizi_private.desk_custody_policy_versions_v1;
 o mizizi_private.desk_operational_policy_versions_v1;
 q mizizi_private.desk_resource_reservations_v1;
 r mizizi_private.desk_tool_receipts_v1;
 rid uuid; t timestamptz; kind text; is_video boolean; has_search boolean;
 search_r mizizi_private.desk_resource_reservations_v1;
BEGIN
 IF coalesce(auth.role(),'')<>'service_role' THEN RAISE EXCEPTION 'Service role required' USING errcode='42501';END IF;
 IF p_call_text IS NULL OR octet_length(p_call_text) NOT BETWEEN 1 AND 4096 OR
    p_result_text IS NULL OR octet_length(p_result_text) NOT BETWEEN 1 AND 10000 OR
    p_call_sha256 IS DISTINCT FROM encode(sha256(convert_to(p_call_text,'UTF8')),'hex') OR
    p_result_sha256 IS DISTINCT FROM encode(sha256(convert_to(p_result_text,'UTF8')),'hex') OR
    p_quota_reservation_id IS NULL OR jsonb_typeof(p_api_metadata) IS DISTINCT FROM 'object' OR
    octet_length(p_api_metadata::text)>3000 THEN RETURN NULL; END IF;
 b:=p_call_text::jsonb; s:=b->'scope'; result_body:=p_result_text::jsonb; meta:=p_api_metadata;
 kind:=meta->>'kind'; is_video:=kind='single_video_attributed_claim'; has_search:=meta ? 'searchQuotaReservationId';
 IF b->'call' IS DISTINCT FROM jsonb_build_object('name','query_provider',
    'input',jsonb_build_object('query','case video metadata')) OR
    (SELECT count(*) FROM jsonb_object_keys(b))<>2 OR
    jsonb_typeof(s) IS DISTINCT FROM 'object' OR
    (SELECT count(*) FROM jsonb_object_keys(result_body)) NOT IN (4,5) OR
    NOT(result_body ?& array['receiptId','leads','sources','visual']) OR
    result_body->'leads' IS DISTINCT FROM '[]'::jsonb OR
    result_body->'sources' IS DISTINCT FROM '[]'::jsonb OR
    result_body->'visual' IS DISTINCT FROM 'null'::jsonb OR
    (result_body ? 'consultation' AND
      (SELECT count(*) FROM jsonb_object_keys(result_body->'consultation'))<>5) OR
    coalesce(kind,'') NOT IN ('single_video_attributed_claim','no_video_lead') OR
    (SELECT count(*) FROM jsonb_object_keys(meta))<>(CASE WHEN has_search THEN 13 ELSE 11 END) OR
    NOT(meta ?& array['videoId','channelId','responseSha256','descriptionSha256',
     'retrievedAt','expiresAt','kind','sourceReviewRef','providerReviewRef','quotaRequestSha256','apiEndpoint']) OR
    (is_video AND (coalesce(meta->>'videoId','') !~ '^[A-Za-z0-9_-]{11}$' OR
      coalesce(meta->>'channelId','') !~ '^UC[A-Za-z0-9_-]{22}$')) OR
    (NOT is_video AND (meta->'videoId' IS DISTINCT FROM 'null'::jsonb OR
      meta->'channelId' IS DISTINCT FROM 'null'::jsonb OR result_body ? 'consultation')) OR
    coalesce(meta->>'responseSha256','') !~ '^[a-f0-9]{64}$' OR
    (is_video AND coalesce(meta->>'descriptionSha256','') !~ '^[a-f0-9]{64}$') OR
    (NOT is_video AND meta->'descriptionSha256' IS DISTINCT FROM 'null'::jsonb) OR
    coalesce(meta->>'quotaRequestSha256','') !~ '^[a-f0-9]{64}$' OR
    meta->>'apiEndpoint' IS DISTINCT FROM (CASE WHEN is_video THEN '/youtube/v3/videos' ELSE '/youtube/v3/search' END) OR
    coalesce(meta->>'expiresAt','') !~ '^.{20,40}$' OR
    (has_search AND (NOT is_video OR
      coalesce(meta->>'searchQuotaRequestSha256','') !~ '^[a-f0-9]{64}$' OR
      coalesce(meta->>'searchQuotaReservationId','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$')) OR
    (NOT has_search AND meta ? 'searchQuotaRequestSha256') OR
    meta->>'sourceReviewRef' IS DISTINCT FROM 'desk-source-review:sha256:18eb2d41decbfaf612ff8e96694613f45e9e2c8ad64fab3f7c81e3c0056dfc33' OR
    meta->>'providerReviewRef' IS DISTINCT FROM 'desk-provider-review:sha256:80f1fa5edc0400f069b3e6c2acef242c799ffa73f9f9d923980c2894d1b13e97' OR
    coalesce(meta->>'sourceReviewRef','') !~ '^desk-source-review:sha256:[a-f0-9]{64}$' OR
    coalesce(meta->>'providerReviewRef','') !~ '^desk-provider-review:sha256:[a-f0-9]{64}$' OR
    coalesce(result_body->>'receiptId','') !~ '^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$'
 THEN RETURN NULL;END IF;
 rid:=(result_body->>'receiptId')::uuid;
 t:=(meta->>'retrievedAt')::timestamptz;
 IF t IS NULL OR t>clock_timestamp() OR t<clock_timestamp()-interval '5 minutes' OR
    (meta->>'expiresAt')::timestamptz<=clock_timestamp() OR
    (meta->>'expiresAt')::timestamptz>t+interval '29 days' OR
    (meta->>'expiresAt')::timestamptz>(s->>'leaseExpiresAt')::timestamptz
 THEN RETURN NULL; END IF;
 PERFORM pg_advisory_xact_lock(214781521,61431);
 c:=mizizi_private.desk_custody_context_v1(s);
 IF c IS NULL OR s->>'caseId' IS DISTINCT FROM c->>'caseId' OR
   s->>'workspaceId' IS DISTINCT FROM c->>'workspaceId' OR
   s->>'membershipSha256' IS NOT NULL THEN RETURN NULL;END IF;
 o:=mizizi_private.current_desk_operational_policy_v1(c);
 p:=mizizi_private.current_desk_custody_policy_v1((c->>'workspaceId')::uuid,'www.googleapis.com');
 IF NOT coalesce(mizizi_private.desk_operational_policy_live_v1(o,c),false) OR
    NOT('query_provider'=ANY(o.tool_names)) OR
    NOT coalesce(mizizi_private.desk_custody_policy_live_v1(p),false) OR
    p.source_family<>'public_web' OR p.excerpt_retention_allowed OR
    NOT p.external_model_processing_allowed OR
    p.transient_provider_processing_ref IS DISTINCT FROM meta->>'providerReviewRef' OR
    p.authority_ref IS DISTINCT FROM meta->>'sourceReviewRef' OR
    p.transient_provider_credential_sha256 IS DISTINCT FROM o.credential_sha256 OR
    NOT EXISTS (SELECT 1 FROM mizizi_private.desk_operational_call_proofs_v1 g
      WHERE g.job_id=(s->>'jobId')::uuid AND g.lease_expires_at=(s->>'leaseExpiresAt')::timestamptz
      AND g.call_sha256=p_call_sha256 AND g.binding_sha256=p_call_sha256
      AND g.operation='tool_execute' AND g.standing_revision=o.revision AND g.valid_until>clock_timestamp())
 THEN RETURN NULL;END IF;
 SELECT * INTO q FROM mizizi_private.desk_resource_reservations_v1
 WHERE id=p_quota_reservation_id AND resource=(CASE WHEN is_video THEN 'youtube_video_list' ELSE 'youtube_search_list' END)
 AND account_fingerprint='6745556391d006171d893cba071ce5f513c589d225af714702468b8986bc9c8a'
 AND request_sha256=meta->>'quotaRequestSha256' AND consumed_at IS NOT NULL
 AND job_id=(s->>'jobId')::uuid AND case_id=(s->>'caseId')::uuid AND workspace_id=(s->>'workspaceId')::uuid
 AND expected_revision=(s->>'expectedRevision')::integer AND worker_id=s->>'workerId'
 AND lease_expires_at=(s->>'leaseExpiresAt')::timestamptz
 AND membership_sha256=c->>'membershipSha256' AND observation_sha256=c->>'observationSha256'
 AND units=1;
 IF NOT FOUND OR q.consumed_at>t OR q.valid_until<t THEN RETURN NULL;END IF;
 IF has_search THEN
   SELECT * INTO search_r FROM mizizi_private.desk_resource_reservations_v1
   WHERE id=(meta->>'searchQuotaReservationId')::uuid AND resource='youtube_search_list'
   AND account_fingerprint=q.account_fingerprint AND request_sha256=meta->>'searchQuotaRequestSha256'
   AND consumed_at IS NOT NULL AND units=1 AND job_id=q.job_id AND case_id=q.case_id
   AND workspace_id=q.workspace_id AND expected_revision=q.expected_revision AND worker_id=q.worker_id
   AND lease_expires_at=q.lease_expires_at AND membership_sha256=q.membership_sha256
   AND observation_sha256=q.observation_sha256;
   IF NOT FOUND OR search_r.id=q.id OR search_r.consumed_at>t OR search_r.valid_until<t THEN RETURN NULL;END IF;
 END IF;
 IF result_body ? 'consultation' THEN
   IF
     result_body->'consultation'->>'receiptId' IS DISTINCT FROM rid::text OR
     coalesce(result_body->'consultation'->>'textSha256','') !~ '^[a-f0-9]{64}$' OR
     coalesce(result_body->'consultation'->>'textBytes','') !~ '^[1-9][0-9]{0,4}$' OR
     (result_body->'consultation'->>'textBytes')::integer>16000 OR
     result_body->'consultation'->>'observedAt' IS DISTINCT FROM meta->>'retrievedAt' OR
     result_body->'consultation'->>'citation' IS DISTINCT FROM
       ('https://www.youtube.com/watch?v='||meta->>'videoId'||'#api_v3')
   THEN RETURN NULL;END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM mizizi_private.desk_tool_receipts_v1 d
  WHERE d.job_id=(s->>'jobId')::uuid AND d.lease_expires_at=(s->>'leaseExpiresAt')::timestamptz
  AND d.call_sha256=p_call_sha256) THEN RETURN NULL;END IF;
 INSERT INTO mizizi_private.desk_tool_receipts_v1(
  id,job_id,case_id,workspace_id,expected_revision,worker_id,lease_expires_at,
  membership_sha256,observation_sha256,operation,call_sha256,result_sha256,
  host,policy_revision,result_text,provenance,source_id,parent_receipt_id,operational_revision)
 VALUES(rid,(s->>'jobId')::uuid,(s->>'caseId')::uuid,(s->>'workspaceId')::uuid,
  (s->>'expectedRevision')::integer,s->>'workerId',(s->>'leaseExpiresAt')::timestamptz,
  c->>'membershipSha256',c->>'observationSha256','query_provider',p_call_sha256,p_result_sha256,
  'www.googleapis.com',p.revision,p_result_text,
  jsonb_build_object('youtubeApi',meta,'quotaReservationId',q.id),NULL,NULL,o.revision)
 RETURNING * INTO r;
 IF NOT mizizi_private.desk_custody_receipt_current_v1(r,c) THEN
  RAISE EXCEPTION 'YouTube receipt currentness failed' USING errcode='PT409';END IF;
 RETURN jsonb_build_object('receiptId',rid,'resultSha256',p_result_sha256,'outcome','created');
END $fn$;

REVOKE ALL ON FUNCTION public.mizizi_record_desk_youtube_api_receipt_v1(text,text,text,text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.mizizi_record_desk_youtube_api_receipt_v1(text,text,text,text,uuid,jsonb) TO service_role;

-- API receipt revocation/expiry qualification. This is an extension of the
-- existing custody readback gate, not an alternative persistence framework.
DO $current_youtube$
DECLARE
 f text;
 old_text text := '  p:=mizizi_private.current_desk_custody_policy_v1(ancestor.workspace_id,ancestor.host);';
 new_text text := $replacement$  p:=mizizi_private.current_desk_custody_policy_v1(ancestor.workspace_id,ancestor.host);
  IF ancestor.operation='query_provider' THEN
    IF ancestor.host<>'www.googleapis.com'
      OR ancestor.provenance->'youtubeApi'->>'sourceReviewRef' IS DISTINCT FROM
        'desk-source-review:sha256:18eb2d41decbfaf612ff8e96694613f45e9e2c8ad64fab3f7c81e3c0056dfc33'
      OR ancestor.provenance->'youtubeApi'->>'providerReviewRef' IS DISTINCT FROM
        'desk-provider-review:sha256:80f1fa5edc0400f069b3e6c2acef242c799ffa73f9f9d923980c2894d1b13e97'
      OR p.authority_ref IS DISTINCT FROM ancestor.provenance->'youtubeApi'->>'sourceReviewRef'
      OR p.transient_provider_processing_ref IS DISTINCT FROM ancestor.provenance->'youtubeApi'->>'providerReviewRef'
      OR p.excerpt_retention_allowed OR NOT p.external_model_processing_allowed
      OR coalesce(ancestor.provenance->'youtubeApi'->>'expiresAt','') !~ '^.{20,40}$'
      OR (ancestor.provenance->'youtubeApi'->>'expiresAt')::timestamptz<=clock_timestamp()
      OR ancestor.result_text::jsonb->'sources' IS DISTINCT FROM '[]'::jsonb
      OR ancestor.result_text::jsonb->'leads' IS DISTINCT FROM '[]'::jsonb
      OR ancestor.result_text::jsonb->'visual' IS DISTINCT FROM 'null'::jsonb
      OR NOT EXISTS(
        SELECT 1 FROM mizizi_private.desk_resource_reservations_v1 qr
        JOIN mizizi_private.desk_resource_policy_versions_v1 qp
         ON qp.resource=qr.resource AND qp.revision=qr.policy_revision
        WHERE qr.id=(ancestor.provenance->>'quotaReservationId')::uuid
         AND qr.resource=CASE WHEN ancestor.provenance->'youtubeApi'->>'kind'='single_video_attributed_claim'
          THEN 'youtube_video_list' ELSE 'youtube_search_list' END
         AND qr.consumed_at IS NOT NULL AND qr.units=1 AND qp.enabled
         AND qp.valid_until>clock_timestamp() AND qp.allowance_end>clock_timestamp()
         AND qr.job_id=ancestor.job_id AND qr.case_id=ancestor.case_id
         AND qr.workspace_id=ancestor.workspace_id AND qr.worker_id=ancestor.worker_id
         AND qr.lease_expires_at=ancestor.lease_expires_at
         AND qr.membership_sha256=ancestor.membership_sha256
         AND qr.observation_sha256=ancestor.observation_sha256
         AND qr.request_sha256=ancestor.provenance->'youtubeApi'->>'quotaRequestSha256'
      )
    THEN RETURN false; END IF;
    IF ancestor.provenance->'youtubeApi' ? 'searchQuotaReservationId' AND
      NOT EXISTS(SELECT 1 FROM mizizi_private.desk_resource_reservations_v1 qr
      JOIN mizizi_private.desk_resource_policy_versions_v1 qp
       ON qp.resource=qr.resource AND qp.revision=qr.policy_revision
      WHERE qr.id=(ancestor.provenance->'youtubeApi'->>'searchQuotaReservationId')::uuid
       AND qr.resource='youtube_search_list' AND qr.consumed_at IS NOT NULL AND qr.units=1
       AND qp.enabled AND qp.valid_until>clock_timestamp() AND qp.allowance_end>clock_timestamp()
       AND qr.job_id=ancestor.job_id AND qr.case_id=ancestor.case_id
       AND qr.workspace_id=ancestor.workspace_id AND qr.worker_id=ancestor.worker_id
       AND qr.lease_expires_at=ancestor.lease_expires_at
       AND qr.request_sha256=ancestor.provenance->'youtubeApi'->>'searchQuotaRequestSha256')
    THEN RETURN false; END IF;
  END IF;$replacement$;
BEGIN
 f:=pg_get_functiondef('mizizi_private.desk_custody_receipt_current_v1(mizizi_private.desk_tool_receipts_v1,jsonb)'::regprocedure);
 IF f IS NULL OR position(old_text IN f)=0 OR
 (length(f)-length(replace(f,old_text,'')))<>length(old_text)
 THEN RAISE EXCEPTION 'MIZIZI_CUSTODY_CURRENTNESS_SOURCE_DRIFT'; END IF;
 EXECUTE replace(f,old_text,new_text);
END $current_youtube$;
