import { describe, expect, it, vi } from "vitest";
import { readCurrentRecordingEvidenceBindingV1, RECORDING_EVIDENCE_READ_SQL_V1 } from "../../scripts/registry/agents/mizizi/runtime/recording-evidence-authority-reader-v1";
const CASE="11111111-1111-4111-8111-111111111111";
const SPACE="22222222-2222-4222-8222-222222222222";
const RECORDING="33333333-3333-4333-8333-333333333333";
const EVIDENCE="44444444-4444-4444-8444-444444444444";
const EVENT="55555555-5555-4555-8555-555555555555";
const input={caseId:CASE,workspaceId:SPACE,recordingId:RECORDING,evidenceId:EVIDENCE,
 determinationEventId:EVENT,determinationRevision:4,caseRevision:2};
const row={...input,caseRevision:2,caseSubjectType:"recording",caseSubjectId:RECORDING,
 caseWorkspaceId:SPACE,caseState:"in_progress",caseStage:"research",
 evidenceSubjectType:"recording",evidenceSubjectId:RECORDING,
 evidenceClaimKey:"registry.recording_identity",evidenceFingerprint:"a".repeat(64),
 sourcePayloadFingerprint:"b".repeat(64),sourceUseBasis:"documented_contract",
 lineageKey:"source:provider:object",observationTime:"2026-12-17T10:00:00Z",
 recordedAt:"2026-12-17T10:01:00Z",nowIso:"2026-12-17T10:02:00Z",
 receiptRelationType:"evidence",receiptAuthoritySchema:"platform_private",
 receiptAuthorityObjectType:"registry_evidence_assertions",receiptAuthorityId:EVIDENCE,
 receiptWorkspaceId:SPACE,receiptCaseId:CASE,
 receiptAuthorityFingerprint:"a".repeat(64),determinationState:"confirmed"};
describe("Recording evidence reader, trusted server only",()=>{
 it("reads exact bound receipt without exposing source or Recording identifiers in result",async()=>{
  const query=vi.fn(async()=>[row]);
  await expect(readCurrentRecordingEvidenceBindingV1(query,input)).resolves.toEqual({
   evidenceFingerprint:"a".repeat(64),sourcePayloadFingerprint:"b".repeat(64)});
  expect(query).toHaveBeenCalledWith(RECORDING_EVIDENCE_READ_SQL_V1,
   [SPACE,CASE,RECORDING,EVIDENCE,2]);
  expect(RECORDING_EVIDENCE_READ_SQL_V1).toContain("order by x.revision desc limit 1");
  expect(RECORDING_EVIDENCE_READ_SQL_V1).toContain("e.subject_type='recording'");
 });
 it.each([[],[row,row],null])("fails closed on missing, duplicate or malformed rows",async rows=>{
  await expect(readCurrentRecordingEvidenceBindingV1(async()=>rows as never,input))
   .rejects.toThrow("NO_UNIQUE_AUTHORITY");
 });
 it.each([{determinationRevision:3},{determinationEventId:CASE},{caseRevision:3},
  {determinationState:"revoked"},{evidenceId:CASE},{workspaceId:CASE},
  {caseSubjectType:"track"},{receiptAuthorityFingerprint:"c".repeat(64)},
  {sourceUseBasis:null},{recordedAt:"2026-12-19T00:00:00Z"}])
 ("rejects stale or mismatched authority %#",async patch=>{
  await expect(readCurrentRecordingEvidenceBindingV1(async()=>[{...row,...patch}],input))
   .rejects.toThrow();
 });
});
