import { describe, expect, it } from "vitest";
import { assertRecordingCaseEvidenceBindingV1, type RecordingCaseEvidenceBindingV1 } from "../../scripts/registry/agents/mizizi/runtime/recording-case-evidence-binding-v1";

const CASE = "11111111-1111-4111-8111-111111111111";
const SPACE = "22222222-2222-4222-8222-222222222222";
const RECORDING = "33333333-3333-4333-8333-333333333333";
const EVIDENCE = "44444444-4444-4444-8444-444444444444";
const FINGERPRINT = "a".repeat(64);
const valid: RecordingCaseEvidenceBindingV1 = {
  caseId: CASE, workspaceId: SPACE, recordingId: RECORDING, caseRevision: 2,
  caseSubjectType: "recording", caseSubjectId: RECORDING, caseWorkspaceId: SPACE,
  caseState: "in_progress", caseStage: "research",
  evidenceId: EVIDENCE, evidenceSubjectType: "recording", evidenceSubjectId: RECORDING,
  evidenceClaimKey: "registry.recording_identity", evidenceFingerprint: FINGERPRINT,
  sourcePayloadFingerprint: "b".repeat(64), sourceUseBasis: "documented_contract",
  lineageKey: "provider:object:revision", observationTime: "2026-12-17T10:00:00Z",
  recordedAt: "2026-12-17T10:01:00Z", nowIso: "2026-12-17T10:02:00Z",
  receiptRelationType: "evidence", receiptAuthoritySchema: "platform_private",
  receiptAuthorityObjectType: "registry_evidence_assertions",
  receiptAuthorityId: EVIDENCE, receiptWorkspaceId: SPACE, receiptCaseId: CASE,
  receiptAuthorityFingerprint: FINGERPRINT,
};
describe("Recording case evidence receipt binding, private fail-closed boundary", () => {
  it("accepts an exact Recording subject and existing typed evidence receipt only", () => {
    expect(() => assertRecordingCaseEvidenceBindingV1(valid)).not.toThrow();
  });
  it.each([
    { caseSubjectType: "track" }, { evidenceSubjectType: "track" },
    { caseSubjectId: EVIDENCE }, { evidenceSubjectId: EVIDENCE },
    { caseWorkspaceId: CASE }, { receiptWorkspaceId: CASE },
    { receiptCaseId: SPACE }, { receiptAuthorityId: CASE },
    { receiptRelationType: "review_case" }, { receiptAuthoritySchema: "public" },
    { receiptAuthorityObjectType: "charts2_recording_determination_events_v1" },
    { receiptAuthorityFingerprint: "c".repeat(64) },
    { evidenceClaimKey: "unverified.title" }, { evidenceFingerprint: "wrong" },
    { sourcePayloadFingerprint: "wrong" }, { sourceUseBasis: "search_result" },
    { lineageKey: null }, { lineageKey: " untrimmed" },
    { caseState: "closed" }, { caseStage: "execution" }, { caseRevision: 0 },
    { observationTime: "2026-12-18T10:00:00Z" },
    { recordedAt: "2026-12-18T10:00:00Z" }, { nowIso: "invalid" },
  ])("rejects cross-subject, untrusted or stale evidence %#", patch => {
    expect(() => assertRecordingCaseEvidenceBindingV1({ ...valid, ...patch })).toThrow();
  });
});
