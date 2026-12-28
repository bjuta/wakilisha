\set ON_ERROR_STOP on
begin;
do $test$
declare fn text; role_name text;
begin
 foreach fn in array array[
  'recording_knowledge_normalize_v1(text)','recording_knowledge_duration_current_v1(jsonb,jsonb)','recording_knowledge_decisions_v1(jsonb)',
  'recording_knowledge_candidates_v1(jsonb,jsonb)','recording_knowledge_resolve_v1(jsonb,jsonb,jsonb)',
  'recording_knowledge_context_v1(jsonb)','recording_knowledge_completed_subject_v1(uuid)']
 loop
  foreach role_name in array array['anon','authenticated','service_role','mizizi_executor','mizizi_worker_a','mizizi_worker_b']
  loop
   if has_function_privilege(role_name,'mizizi_private.'||fn,'execute') then
    raise exception 'Private resolver callable by %: %',role_name,fn;
   end if;
  end loop;
 end loop;
end $test$;

-- Deterministic synthetic catalogue, no production IDs or provider payloads.
do $test$
declare s jsonb; c jsonb; a jsonb; k jsonb; i integer;
begin
 s:='{"recordingId":"fixture","determinationEventId":"event","determinationRevision":1,"policySha":"fixture","title":"Song","artist":"Artist alias","grantDimensions":["identity","isrc","registry","duration","release","artwork","credits","preview","destination"]}';
 a:='{"trackId":"existing","status":"active","title":"Song","isrc":"USAAA1234567","durationMs":100000,"bound":false,"providerAnchor":true,"verifiedIsrc":true,"candidateIsrc":true,"providerHit":true,"artistMatch":true,"allArtists":true,"exactTitle":true,"titleMatch":true,"identifierConflict":false,"previewRef":"https://media.example/preview","credits":[{"id":"credit","artistId":"artist","status":"active","role":"primary"}],"releases":[{"membershipId":"rel1","status":"active","releaseStatus":"active"},{"membershipId":"rel2","status":"active","releaseStatus":"active"}]}';
 c:=jsonb_build_object('boundTrackId',null,'artists','[{"name":"Artist alias","matches":1,"artistIds":["artist"],"aliasIds":["alias"]}]'::jsonb,'observations','[]'::jsonb,'candidates',jsonb_build_array(a));
 for i in 1..100 loop
  k:=mizizi_private.recording_knowledge_resolve_v1(s,c,'[]');
  if k->>'lookupStatus'<>'confirmed' or k->>'matchedTrackId'<>'existing'
   or jsonb_array_length(k->'dimensions')<>9
   or not k->'satisfiedDimensions' @> '["duration","identity","isrc","registry"]'
   or k->'satisfiedDimensions' ? 'preview' or k->>'playbackAllowed'<>'false'
   or k->>'mutationAllowed'<>'false' then raise exception 'Positive identity/reuse fixture failed'; end if;
 end loop;
 k:=mizizi_private.recording_knowledge_resolve_v1(s,c||jsonb_build_object('candidates',jsonb_build_array(a,a||'{"trackId":"competing","isrc":"USAAA1234568"}'::jsonb)),'[]');
 if k->>'lookupStatus'<>'identity_conflict' or k->>'matchedTrackId' is not null then raise exception 'Competing identifiers collapsed'; end if;
 k:=mizizi_private.recording_knowledge_resolve_v1(s,c||jsonb_build_object('candidates',jsonb_build_array(a||'{"status":"needs_review"}'::jsonb)),'[]');
 if k->>'lookupStatus'<>'review_inactive' then raise exception 'Inactive target accepted'; end if;
 k:=mizizi_private.recording_knowledge_resolve_v1(s,c||jsonb_build_object('candidates',jsonb_build_array(a||'{"providerAnchor":false,"verifiedIsrc":false,"candidateIsrc":false,"providerHit":false,"artistMatch":false,"allArtists":false}'::jsonb)),'[]');
 if k->>'lookupStatus'<>'unresolved' or jsonb_array_length(k->'satisfiedDimensions')<>0 then raise exception 'Title-only match accepted'; end if;
 k:=mizizi_private.recording_knowledge_resolve_v1(s,c||jsonb_build_object('boundTrackId','existing','candidates',jsonb_build_array(a||'{"bound":true,"allArtists":false}'::jsonb)),'[]');
 if k->>'lookupStatus'<>'confirmed' or k->'satisfiedDimensions' ? 'credits' then raise exception 'Existing identity/credit distinction lost'; end if;
 k:=mizizi_private.recording_knowledge_resolve_v1(s||'{"grantDimensions":["identity"]}'::jsonb,c,'[]');
 if jsonb_array_length(k->'satisfiedDimensions')<>1 or exists(select 1 from jsonb_array_elements(k->'dimensions') d
   where d->>'status'='outside_scope' and (jsonb_array_length(d->'facts')<>0 or jsonb_array_length(d->'evidenceIds')<>0))
  then raise exception 'Narrow grant leaked dimension facts'; end if;
end $test$;
rollback;
\echo MIZIZI_RECORDING_KNOWLEDGE_CONTRACT=PASS
