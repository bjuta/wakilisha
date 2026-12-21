-- Authorized private read only. Output contains private evidence. Pipe the
-- resulting JSON array to evaluate-recording-metadata-v1.mts. Do not publish it.
with decisions as (
 select e.id,e.subject_id rid,e.claim_payload->'assessment' a
 from platform_private.registry_evidence_assertions e
 join platform_private.registry_mutation_operations o on o.id::text=e.claim_payload->>'operation_id'
 where e.claim_key='registry.recording.isrc.admission'
 and e.claim_payload#>>'{assessment,ruleset}'='recording-isrc-chart-anchored-v1'
 and o.status='succeeded' and o.verifier_status='passed'
), subjects as (
 select d.*,jsonb_build_object('recordingId',d.rid,'caseId',d.a->>'case_id','workspaceId',d.a->>'workspace_id',
 'caseRevision',d.a->>'case_revision','determinationEventId',d.a->>'determination_id',
 'determinationRevision',d.a->>'determination_revision','policySha',d.a->>'research_policy_sha',
 'registry',jsonb_strip_nulls(jsonb_build_object('isrc',t.isrc))) s,
 c.revision::text=d.a->>'case_revision' and c.case_state in ('open','in_progress') and c.current_stage='research'
 and latest.id::text=d.a->>'determination_id' and latest.state='confirmed' as live
 from decisions d left join mizizi_private.cases c on c.id::text=d.a->>'case_id'
 left join lateral (select id,state,canonical_track_id from platform_private.charts2_recording_determination_events_v1
   where recording_id=d.rid order by revision desc limit 1) latest on true
 left join public.registry_tracks t on t.id=latest.canonical_track_id and t.status='active'
), inputs as (
 select jsonb_build_object('recordingId',d.rid,'determinationId',d.a->>'determination_id',
 'caseRevision',(d.a->>'case_revision')::int,'isrcDecision',jsonb_build_object('id',d.id,'current',
 coalesce(d.live,false) and mizizi_private.recording_isrc_decision_current_v1(d.s,d.id),
 'isrc',d.a->>'isrc','evidence',d.a->'evidence'),
 'registryDurationMs',t.duration_ms,'receipts',coalesce((select jsonb_agg(jsonb_build_object(
 'id',e.id,'fingerprint',e.assertion_fingerprint,'provider',e.claim_payload->>'provider',
 'objectId',e.claim_payload->>'provider_object_id','sourceRef',e.source_ref,
 'standing',e.claim_payload->>'standing','fields',e.claim_payload->'observation'))
 from mizizi_private.recording_research_receipts_v1(d.s) e where e.claim_key='registry.recording.research'
 and e.recorded_by_principal_key='system:mizizi'),'[]'::jsonb)) input
 from subjects d left join platform_private.charts2_recording_determination_events_v1 ce on ce.id::text=d.a->>'determination_id'
 left join public.registry_tracks t on t.id=ce.canonical_track_id and t.status='active'
)
select coalesce(jsonb_agg(input),'[]'::jsonb) from inputs;
