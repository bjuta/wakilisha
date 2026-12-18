/** Private gate for attaching an existing Registry evidence receipt to a MIZIZI
 * Recording case. Pure validation only: no writes, privilege elevation, or
 * assumption that the current Registry evidence schema admits Recordings.
 * The database constraint currently rejects subject_type='recording'.
 */
export type RecordingCaseEvidenceBindingV1 = Readonly<{
  caseId: string;
  workspaceId: string;
  recordingId: string;
  caseRevision: number;
  caseSubjectType: string;
  caseSubjectId: string;
  caseWorkspaceId: string;
  caseState: string;
  caseStage: string;
  evidenceId: string;
  evidenceSubjectType: string;
  evidenceSubjectId: string;
  evidenceClaimKey: string;
  evidenceFingerprint: string;
  sourcePayloadFingerprint: string;
  sourceUseBasis: string | null;
  lineageKey: string | null;
  observationTime: string;
  recordedAt: string;
  receiptRelationType: string;
  receiptAuthoritySchema: string;
  receiptAuthorityObjectType: string;
  receiptAuthorityId: string;
  receiptWorkspaceId: string;
  receiptCaseId: string;
  receiptAuthorityFingerprint: string;
  nowIso: string;
}>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA = /^[0-9a-f]{64}$/;
const ALLOWED_USE = new Set(["first_party", "documented_consent", "documented_contract", "open_license", "research_observation"]);
const same = (...ids: string[]) => ids.every(id => id === ids[0]);

/** A successful result means structurally bound, NOT independently verified,
 * licensed, approved for publication or eligible for playback. A trusted
 * reader must check grants, revocations, evidence lineage and latest revisions
 * in one database snapshot before calling this function.
 */
export function assertRecordingCaseEvidenceBindingV1(v: RecordingCaseEvidenceBindingV1): void {
  if (![v.caseId, v.workspaceId, v.recordingId, v.caseSubjectId, v.caseWorkspaceId,
    v.evidenceId, v.evidenceSubjectId, v.receiptAuthorityId, v.receiptWorkspaceId,
    v.receiptCaseId].every(id => typeof id === "string" && UUID.test(id))) {
    throw new TypeError("MIZIZI_RECORDING_BINDING_INVALID_ID");
  }
  if (!Number.isSafeInteger(v.caseRevision) || v.caseRevision < 1 ||
      v.caseSubjectType !== "recording" || v.evidenceSubjectType !== "recording" ||
      !same(v.recordingId, v.caseSubjectId, v.evidenceSubjectId) ||
      !same(v.caseId, v.receiptCaseId) ||
      !same(v.workspaceId, v.caseWorkspaceId, v.receiptWorkspaceId) ||
      !["open", "in_progress", "awaiting_review"].includes(v.caseState) ||
      !["research", "human_review", "verification"].includes(v.caseStage)) {
    throw new TypeError("MIZIZI_RECORDING_BINDING_SUBJECT_MISMATCH");
  }
  if (v.receiptRelationType !== "evidence" ||
      v.receiptAuthoritySchema !== "platform_private" ||
      v.receiptAuthorityObjectType !== "registry_evidence_assertions" ||
      v.receiptAuthorityId !== v.evidenceId ||
      !SHA.test(v.evidenceFingerprint) || !SHA.test(v.sourcePayloadFingerprint) ||
      v.receiptAuthorityFingerprint !== v.evidenceFingerprint ||
      !/^registry\.[a-z][a-z0-9_.:-]{2,119}$/.test(v.evidenceClaimKey) ||
      !ALLOWED_USE.has(v.sourceUseBasis ?? "") ||
      !v.lineageKey || v.lineageKey.trim() !== v.lineageKey || v.lineageKey.length > 500) {
    throw new TypeError("MIZIZI_RECORDING_BINDING_UNVERIFIED_RECEIPT");
  }
  const observed = Date.parse(v.observationTime);
  const recorded = Date.parse(v.recordedAt);
  const now = Date.parse(v.nowIso);
  if (![observed, recorded, now].every(Number.isFinite) ||
      observed > recorded || recorded > now) {
    throw new TypeError("MIZIZI_RECORDING_BINDING_INVALID_TIMELINE");
  }
}
