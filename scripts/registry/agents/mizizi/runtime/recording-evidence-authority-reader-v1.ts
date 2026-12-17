/** Trusted, read-only authority reader. This cannot grant research rights or
 * create a Recording assertion. It verifies a persisted receipt and the
 * latest determination in a single database statement before reuse.
 * Requires a server-side database executor, never a browser client.
 */
import { assertRecordingCaseEvidenceBindingV1 } from "./recording-case-evidence-binding-v1";

export type RecordingEvidenceQueryV1 = (
  sql: string, params: readonly [string, string, string, string, number],
) => Promise<readonly Record<string, unknown>[]>;

export const RECORDING_EVIDENCE_READ_SQL_V1 = `
select
 c.id as "caseId", c.workspace_id as "workspaceId", c.subject_id as "recordingId",
 c.revision as "caseRevision", c.subject_type as "caseSubjectType",
 c.subject_id as "caseSubjectId", c.workspace_id as "caseWorkspaceId",
 c.case_state as "caseState", c.current_stage as "caseStage",
 e.id as "evidenceId", e.subject_type as "evidenceSubjectType",
 e.subject_id as "evidenceSubjectId", e.claim_key as "evidenceClaimKey",
 e.assertion_fingerprint as "evidenceFingerprint",
 e.source_payload_fingerprint as "sourcePayloadFingerprint",
 e.source_use_basis as "sourceUseBasis", e.lineage_key as "lineageKey",
 e.observed_at::text as "observationTime", e.created_at::text as "recordedAt",
 l.relation_type as "receiptRelationType", l.authority_schema as "receiptAuthoritySchema",
 l.authority_object_type as "receiptAuthorityObjectType", l.authority_id as "receiptAuthorityId",
 l.workspace_id as "receiptWorkspaceId", l.case_id as "receiptCaseId",
 l.authority_fingerprint as "receiptAuthorityFingerprint",
 statement_timestamp()::text as "nowIso",
 d.id as "determinationEventId", d.revision as "determinationRevision",
 d.state as "determinationState"
from mizizi_private.cases c
join mizizi_private.case_receipt_links l on l.workspace_id=c.workspace_id
 and l.case_id=c.id and l.relation_type='evidence'
join platform_private.registry_evidence_assertions e on e.id=l.authority_id
 and l.authority_schema='platform_private'
 and l.authority_object_type='registry_evidence_assertions'
join platform_private.charts2_recording_determination_events_v1 d
 on d.recording_id=c.subject_id
where c.workspace_id=$1::uuid and c.id=$2::uuid
 and c.subject_type='recording' and c.subject_id=$3::uuid
 and c.revision=$5::integer
 and e.id=$4::uuid and e.subject_type='recording'
 and e.subject_id=c.subject_id
 and d.id=(select x.id from platform_private.charts2_recording_determination_events_v1 x
           where x.recording_id=c.subject_id order by x.revision desc limit 1)
 and d.state='confirmed'
limit 2
`;

/** Caller must independently authenticate workspace membership, enforce a
 * read grant and check rights/revocation. No untrusted request can supply the
 * executor or the expected determination. Fail closed on duplicates and
 * superseded revisions. Never return private IDs to Charts clients.
 */
export async function readCurrentRecordingEvidenceBindingV1(
  query: RecordingEvidenceQueryV1,
  input: Readonly<{
    workspaceId: string; caseId: string; recordingId: string; evidenceId: string;
    determinationEventId: string; determinationRevision: number; caseRevision: number;
  }>,
): Promise<Readonly<{ evidenceFingerprint: string; sourcePayloadFingerprint: string }>> {
  if (typeof query !== "function" ||
      !Number.isSafeInteger(input.determinationRevision) || input.determinationRevision < 1 ||
      !Number.isSafeInteger(input.caseRevision) || input.caseRevision < 1)
    throw new TypeError("MIZIZI_RECORDING_READ_INVALID_INPUT");
  const rows = await query(RECORDING_EVIDENCE_READ_SQL_V1, [
    input.workspaceId, input.caseId, input.recordingId, input.evidenceId, input.caseRevision,
  ]);
  if (!Array.isArray(rows) || rows.length !== 1)
    throw new TypeError("MIZIZI_RECORDING_READ_NO_UNIQUE_AUTHORITY");
  const row = rows[0];
  if (row.determinationEventId !== input.determinationEventId ||
      row.determinationRevision !== input.determinationRevision ||
      row.determinationState !== "confirmed" ||
      row.caseRevision !== input.caseRevision ||
      row.workspaceId !== input.workspaceId || row.caseId !== input.caseId ||
      row.recordingId !== input.recordingId || row.evidenceId !== input.evidenceId)
    throw new TypeError("MIZIZI_RECORDING_READ_STALE_DETERMINATION");
  assertRecordingCaseEvidenceBindingV1(row as unknown as Parameters<typeof assertRecordingCaseEvidenceBindingV1>[0]);
  return Object.freeze({
    evidenceFingerprint: row.evidenceFingerprint as string,
    sourcePayloadFingerprint: row.sourcePayloadFingerprint as string,
  });
}
