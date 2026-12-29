import { pollRecordingRequests, RETRY_DELAY_MS } from "../../scripts/registry/agents/mizizi/runtime/recording-server-poll-v1";
import { researchBraveWeb } from "../../scripts/registry/agents/mizizi/runtime/recording-brave-web-v1";
import { planRecordingResearchV1, type RecordingAuthorityV1, type RecordingEvidenceV1 } from "../../scripts/registry/agents/mizizi/runtime/recording-research-mandate-v1";
import { describe, expect, it, vi } from "vitest";
import {
  runResearchWorkerCycleV1,
  isCurrentResearchSourceV1,
  type WorkerRpc,
  type ResearchJobV1,
  type VerifiedResearchSourceV1,
} from "../../scripts/registry/agents/mizizi/runtime/research-worker-cycle-v1";

const JOB="11111111-1111-4111-8111-111111111111";
const CASE="22222222-2222-4222-8222-222222222222";
const RECEIPT="33333333-3333-4333-8333-333333333333";
const WORKSPACE="44444444-4444-4444-8444-444444444444";
const EVENT="55555555-5555-4555-8555-555555555555";
const notFoundDiscography=(value:Record<string,unknown>)=>({contract:"mizizi.recording_discography_job_context.v2",status:"not_found",
 jobId:value.jobId,caseId:value.caseId,workspaceId:value.workspaceId,recordingId:value.recordingId,
 caseRevision:value.caseRevision,determinationEventId:value.determinationEventId,
 determinationRevision:value.determinationRevision,policySha:value.policySha});
const NOW=Date.parse("2026-10-13T12:00:00Z");
const row={
 job_id:JOB,command_receipt_id:RECEIPT,resource_id:CASE,
 command_type:"mizizi.case_research_v1",job_type:"mizizi.case_research_v1",
 attempt_count:1,max_attempts:3,lease_expires_at:new Date(NOW+300000).toISOString(),
 input_payload:{case_id:CASE,workspace_id:WORKSPACE,expected_case_revision:2,
   operation:"read_only_research"},
};
const finding={contract:"mizizi.read_only_research_result.v1" as const,
 caseId:CASE,status:"insufficient_evidence" as const,sourceReferences:[]};
const verifiedSource:VerifiedResearchSourceV1={
 sourceId:EVENT,caseId:CASE,workspaceId:WORKSPACE,
 sourceUseBasis:"documented_contract",permissionAuthorityRef:"contract:research-use-1",
 privateResearchAllowed:true,sourceOriginRef:"original:source-a",
 lineageKey:"origin:source-a",sourcePayloadFingerprint:"a".repeat(64),
 observedAt:new Date(NOW-60000).toISOString(),validUntil:null,revokedAt:null,
};
const done={job_id:JOB,case_id:CASE,command_receipt_id:RECEIPT,
 job_status:"succeeded",success_event_id:EVENT};
const failed={job_id:JOB,case_id:CASE,job_status:"retry_wait",
 command_receipt_status:"accepted",outbox_event_id:EVENT};

function harness(overrides:{claimed?:unknown;recovered?:unknown;
 completed?:unknown;failed?:unknown;reject?:string}={}){
 const calls:Array<{fn:string;args:Record<string,unknown>}>=[];
 const rpc:WorkerRpc=vi.fn(async(fn,args)=>{
  calls.push({fn,args});
  if(fn===overrides.reject)return {data:null,error:{message:"Network unknown"}};
  return {data:fn==="mizizi_recover_expired_case_research_jobs_v1"?
   (overrides.recovered??0):fn==="mizizi_claim_case_research_jobs_v1"?
   (overrides.claimed??[row]):fn==="mizizi_complete_case_research_job_v1"?
   (overrides.completed??done):(overrides.failed??failed),error:null};
 });
 return {rpc,calls};
}
const cycle=(rpc:WorkerRpc,handler:(job:ResearchJobV1)=>Promise<any>=async()=>finding,
 extra:Record<string,unknown>={})=>
 runResearchWorkerCycleV1({rpc,research:handler,workerId:"scoped-worker",now:()=>NOW,...extra});

describe("Actual MIZIZI shared worker transport lifecycle adapter",()=>{
 it("runs recover, claim and completion, forwarding only validated research fields",async()=>{
  const {rpc,calls}=harness();
  const handler=vi.fn(async(job:ResearchJobV1)=>{
   expect(job).toMatchObject({jobId:JOB,receiptId:RECEIPT,caseId:CASE,expectedRevision:2});
   return {...finding,privatePayload:"DO_NOT_EXPORT"};
  });
  await expect(cycle(rpc,handler)).resolves.toMatchObject({recovered:0,claimed:1,succeeded:1,failed:0});
  expect(handler).toHaveBeenCalledTimes(1);
  expect(calls.map(v=>v.fn)).toEqual([
   "mizizi_recover_expired_case_research_jobs_v1",
   "mizizi_claim_case_research_jobs_v1",
   "mizizi_complete_case_research_job_v1",
  ]);
  expect(calls[2].args.p_result).toEqual(finding);
  expect(JSON.stringify(calls)).not.toContain("DO_NOT_EXPORT");
 });
 it("does not invent work when the queue is empty",async()=>{
  const {rpc,calls}=harness({claimed:[]});const handler=vi.fn(async()=>finding);
  await expect(cycle(rpc,handler)).resolves.toMatchObject({claimed:0,succeeded:0,failed:0});
  expect(handler).not.toHaveBeenCalled();expect(calls).toHaveLength(2);
 });
 it("sends research exceptions to the typed retry RPC without leaking raw errors",async()=>{
  const {rpc,calls}=harness();
  await expect(cycle(rpc,async()=>{throw new TypeError("PRIVATE source details");}))
   .resolves.toMatchObject({claimed:1,succeeded:0,failed:1});
  expect(calls.at(-1)?.fn).toBe("mizizi_fail_case_research_job_v1");
  expect(calls.at(-1)?.args.p_error).toBe("TypeError");
  expect(JSON.stringify(calls)).not.toContain("PRIVATE source details");
 });
 it("never issues a contradictory failure after an indeterminate completion",async()=>{
  const {rpc,calls}=harness({reject:"mizizi_complete_case_research_job_v1"});
  await expect(cycle(rpc)).rejects.toThrow("COMPLETION_RPC_UNCONFIRMED");
  expect(calls.map(v=>v.fn)).not.toContain("mizizi_fail_case_research_job_v1");
 });
 it("stops before claiming when recovery cannot be confirmed",async()=>{
  const {rpc,calls}=harness({reject:"mizizi_recover_expired_case_research_jobs_v1"});
  await expect(cycle(rpc)).rejects.toThrow("RECOVERY_RPC_UNCONFIRMED");
  expect(calls).toHaveLength(1);
 });
 it.each([null,-1,101,1.4,"0",{},[]])("refuses untrusted recovery count %j",async count=>{
  const {rpc,calls}=harness();
  const wrapper:WorkerRpc=async(fn,args)=>fn==="mizizi_recover_expired_case_research_jobs_v1"?
   {data:count,error:null}:rpc(fn,args);
  await expect(cycle(wrapper)).rejects.toThrow("UNTRUSTED_RECOVERY_RECEIPT");
  expect(calls).toHaveLength(0);
 });
 it.each([
  {command_type:"unrelated.job"},{job_type:"unrelated.job"},
  {resource_id:WORKSPACE},{job_id:"not-uuid"},
  {attempt_count:0},{attempt_count:4},{max_attempts:0},
  {lease_expires_at:new Date(NOW-1000).toISOString()},
  {lease_expires_at:"nonsense"},{command_receipt_id:null},
  {input_payload:{...row.input_payload,case_id:WORKSPACE}},
  {input_payload:{...row.input_payload,workspace_id:"bad"}},
  {input_payload:{...row.input_payload,expected_case_revision:0}},
  {input_payload:{...row.input_payload,operation:"registry_mutation"}},
 ])("rejects stale or cross-authority claims before dispatch: %j",async patch=>{
  const {rpc,calls}=harness({claimed:[{...row,...patch}]});
  const handler=vi.fn(async()=>finding);
  await expect(cycle(rpc,handler)).rejects.toThrow();
  expect(handler).not.toHaveBeenCalled();expect(calls).toHaveLength(2);
 });
 it("rejects duplicate leases before any handler runs",async()=>{
  const {rpc,calls}=harness({claimed:[row,row]});
  const handler=vi.fn(async()=>finding);
  await expect(cycle(rpc,handler,{limit:2})).rejects.toThrow("DUPLICATE_LEASE");
  expect(handler).not.toHaveBeenCalled();expect(calls).toHaveLength(2);
 });
 it("refuses to treat unproven or cross-case findings as successful research",async()=>{
  const bad=[null,{},[],{...finding,caseId:WORKSPACE},
    {...finding,status:"evidence_recorded"},{...finding,status:"canonical_merge"},
    {...finding,sourceReferences:["free-form-secret"]},
    {...finding,sourceReferences:Array(21).fill(JOB)}];
  for(const raw of bad){
    const {rpc,calls}=harness();
    await expect(cycle(rpc,async()=>raw)).resolves.toMatchObject({succeeded:0,failed:1});
    expect(calls.map(v=>v.fn)).not.toContain("mizizi_complete_case_research_job_v1");
  }
 });
 it("rejects false completion receipts without issuing another mutation",async()=>{
  for(const patch of [{job_id:WORKSPACE},{case_id:WORKSPACE},
    {command_receipt_id:WORKSPACE},{job_status:"queued"},{success_event_id:null}]){
    const {rpc,calls}=harness({completed:{...done,...patch}});
    await expect(cycle(rpc)).rejects.toThrow();
    expect(calls.map(v=>v.fn)).not.toContain("mizizi_fail_case_research_job_v1");
  }
 });
 it("refuses completion when the research callback consumed the lease",async()=>{
  const {rpc,calls}=harness();let clock=NOW;
  await expect(cycle(rpc,async()=>{clock=NOW+301000;return finding;},{now:()=>clock}))
   .rejects.toThrow("LEASE_EXPIRED_BEFORE_COMPLETION");
  expect(calls.map(v=>v.fn)).not.toContain("mizizi_complete_case_research_job_v1");
 });
 it.each([{workerId:"x"},{limit:11},{limit:0},{leaseSeconds:29},
    {leaseSeconds:3601},{retryDelaySeconds:0},{retryDelaySeconds:3601},
    {research:null},{rpc:null}])("rejects invalid setup before network calls: %j",async patch=>{
   const {rpc,calls}=harness();
   await expect(runResearchWorkerCycleV1({rpc,research:async()=>finding,
     workerId:"good-worker",now:()=>NOW,...patch} as never)).rejects.toThrow("INVALID_CONFIG");
   expect(calls).toHaveLength(0);
 });
 it("requires independent provenance validation for evidence-recorded results",async()=>{
  const evidence={...finding,status:"evidence_recorded" as const,sourceReferences:[EVENT]};
  const {rpc,calls}=harness();
  await expect(cycle(rpc,async()=>evidence)).resolves.toMatchObject({failed:1,succeeded:0});
  expect(calls.map(x=>x.fn)).not.toContain("mizizi_complete_case_research_job_v1");
  const v=vi.fn(async(job:ResearchJobV1,refs:readonly string[])=>{
    expect(job.caseId).toBe(CASE);
    expect(refs).toEqual([EVENT]);
    return [verifiedSource];
  });
  const approved=harness();
  await expect(cycle(approved.rpc,async()=>evidence,{verifySources:v}))
    .resolves.toMatchObject({failed:0,succeeded:1});
  expect(v).toHaveBeenCalledTimes(1);
  expect(approved.calls.at(-1)?.args.p_result).toEqual(evidence);
 });
 it("refuses unverified, duplicate or self-inconsistent evidence without completing jobs",async()=>{
  const bad=[
    {...finding,status:"evidence_recorded",sourceReferences:[EVENT]},
    {...finding,status:"evidence_recorded",sourceReferences:[EVENT,EVENT]},
    {...finding,sourceReferences:[EVENT]},
  ];
  for(const evidence of bad){
    const {rpc,calls}=harness();
    await expect(cycle(rpc,async()=>evidence,{verifySources:async()=>[]}))
      .resolves.toMatchObject({failed:1,succeeded:0});
    expect(calls.map(x=>x.fn)).not.toContain("mizizi_complete_case_research_job_v1");
  }
  const evidence={...finding,status:"evidence_recorded" as const,sourceReferences:[EVENT]};
  // The trusted verifier must return actual bound, permitted, non-revoked
  // source authority. A bare true, copied model output, or missing licence
  // metadata must never complete a claimed investigation.
  for(const damaged of [
    {...verifiedSource,sourceUseBasis:"unknown"},
    {...verifiedSource,privateResearchAllowed:false},
    {...verifiedSource,permissionAuthorityRef:""},
    {...verifiedSource,lineageKey:""},
    {...verifiedSource,sourcePayloadFingerprint:"invalid"},
    {...verifiedSource,caseId:WORKSPACE},
    {...verifiedSource,workspaceId:CASE},
    {...verifiedSource,sourceId:JOB},
    {...verifiedSource,observedAt:new Date(NOW+1000).toISOString()},
    {...verifiedSource,validUntil:new Date(NOW-1000).toISOString()},
    {...verifiedSource,revokedAt:new Date(NOW-1000).toISOString()},
  ]){
    const {rpc,calls}=harness();
    await expect(cycle(rpc,async()=>evidence,{verifySources:async()=>[damaged]}))
      .resolves.toMatchObject({failed:1,succeeded:0});
    expect(calls.map(x=>x.fn)).not.toContain("mizizi_complete_case_research_job_v1");
  }
  const unconfirmed=harness();
  await expect(cycle(unconfirmed.rpc,async()=>evidence,{
    verifySources:async()=>true,
  })).resolves.toMatchObject({failed:1,succeeded:0});
  expect(unconfirmed.calls.map(x=>x.fn)).not.toContain("mizizi_complete_case_research_job_v1");
 });
 it("does not accept forged failure receipts for retry or terminal outcomes",async()=>{
  for(const patch of [
    {command_receipt_status:"failed"},
    {outbox_event_id:"not-a-uuid"},
    {job_status:"dead_letter",command_receipt_status:"accepted"},
    {job_status:"unknown"},
  ]){
    const {rpc}=harness({failed:{...failed,...patch}});
    await expect(cycle(rpc,async()=>{throw new Error("bounded");}))
      .rejects.toThrow();
  }
  const {rpc,calls}=harness({failed:{...failed,job_status:"dead_letter",command_receipt_status:"failed"}});
  await expect(cycle(rpc,async()=>{throw new Error("bounded");}))
    .resolves.toMatchObject({failed:1,succeeded:0});
  expect(calls.at(-1)?.fn).toBe("mizizi_fail_case_research_job_v1");
 });

});

describe("Recording research inside an existing read-only MIZIZI job", () => {
 const recording = "66666666-6666-4666-8666-666666666666";
 const actor = "77777777-7777-4777-8777-777777777777";
 const grantId = "88888888-8888-4888-8888-888888888888";
 const job: ResearchJobV1 = {
  jobId: JOB, receiptId: RECEIPT, caseId: CASE, expectedRevision: 2,
  workspaceId: WORKSPACE, attempt: 1, maxAttempts: 3, leaseExpiresAt: row.lease_expires_at,
 };
 const subject = { recording_id: recording, determination_event_id: EVENT, determination_revision: 3 };
 const request = {
  subject, actorId: actor, territory: "KE", questions: ["artwork", "preview", "identity"],
 } as const;
 const authority: RecordingAuthorityV1 = {
  current: { id: EVENT, recording_id: recording, revision: 3, state: "confirmed", canonical_track_id: null },
  researchCase: {
   id: CASE, workspace_id: WORKSPACE, revision: 2, case_state: "in_progress", next_action_at: null,
   current_stage: "research", subject_type: "recording", subject_id: recording,
   policy_ruleset_version: "rules.1",
  },
  grant: {
   id: grantId, actorId: actor, purpose: "charts.recording_research", receiptId: RECEIPT,
   jobId: JOB, caseId: CASE, caseRevision: 2, workspaceId: WORKSPACE, subject,
   territory: "KE", policyVersion: "rules.1", cancelled: false, revokedAt: null,
   deadlineMs: NOW + 50000, requestLimit: 2, requestsUsed: 0,
   capabilities: { identity: ["apple_music"], preview: ["spotify"], artwork: ["apple_music"] },
  },
  evidence: [],
 };
 const fact: RecordingEvidenceV1 = {
  ...verifiedSource, subject, territory: "KE", policyVersion: "rules.1",
  question: "identity", provider: "apple_music", objectId: "apple-example-song", origin: { kind: "direct_observation" },
  privateEvidenceRetentionAllowed: true, displayAllowed: true, playbackAllowed: false,
  freshUntilMs: NOW + 10000, versionFingerprint: "b".repeat(64),
  conclusionFingerprint: "c".repeat(64), standing: "established", outcome: "observed", verificationRef: "review:version-1",
 };
 const cover = { ...fact, sourceId: JOB, question: "artwork", freshUntilMs: NOW + 20000 } as const;
 const plan = (evidence: readonly RecordingEvidenceV1[], patch: Partial<RecordingAuthorityV1["grant"]> = {}) =>
  planRecordingResearchV1(job, request, { ...authority, grant: { ...authority.grant, ...patch }, evidence }, NOW);

 it("reuses permitted conclusions across editions and attempts without exporting private data or completing a job", () => {
  const result = plan([cover, fact]);
  expect(result.questions).toMatchObject([
   { question: "identity", action: "reuse" },
   { question: "artwork", action: "reuse", sourceReferences: [JOB], publication: "held", recheckAtMs: NOW + 10000 },
   { question: "preview", action: "investigate", capabilities: ["spotify"] },
  ]);
  const retry = planRecordingResearchV1({ ...job, attempt: 2 }, { ...request,
   questions: ["identity", "artwork", "preview"] }, { ...authority, evidence: [fact, cover] }, NOW);
  expect(retry.questions).toEqual(result.questions);
  expect(result).toMatchObject({ requestCeiling: 1, deadlineMs: NOW + 50000 });
  expect(result).not.toHaveProperty("status");
  const nextSubject = { ...subject, determination_revision: 4, determination_event_id: JOB };
  const revised = planRecordingResearchV1(job, { ...request, subject: nextSubject }, {
   ...authority, current: { ...authority.current, id: JOB, revision: 4 },
   grant: { ...authority.grant, subject: nextSubject }, evidence: [fact, cover],
  }, NOW);
  expect(revised.questions[0].key).not.toBe(result.questions[0].key);
  expect(revised.questions.map(q => q.action)).toEqual(["investigate", "await_identity", "await_identity"]);
  for (const secret of [recording, fact.sourceOriginRef, fact.permissionAuthorityRef, fact.objectId])
   expect(JSON.stringify(result)).not.toContain(secret);
  expect(plan([fact], { requestsUsed: 1 }).questions.map(q => q.action))
   .toEqual(["reuse", "investigate", "defer"]);
  expect(plan([fact], { requestsUsed: 2 }).questions.map(q => q.action))
   .toEqual(["reuse", "defer", "defer"]);
  expect(plan([fact], { capabilities: { identity: [], artwork: [] } }).questions.map(q => q.action))
   .toEqual(["reuse", "no_capability", "prohibited"]);
  const missing = { ...cover, sourceId: CASE, question: "preview", outcome: "unavailable" } as const;
  expect(plan([fact, cover, missing])).toMatchObject({ requestCeiling: 0 });
  expect(plan([fact, cover, missing]).questions[2].action).toBe("unavailable");
  expect(plan([fact, cover, { ...missing, freshUntilMs: NOW }]).questions[2].action).toBe("investigate");
 });

 it("holds alternate versions, uncertainty and missing rights independently of ranking and Registry admission", () => {
  for (const alternative of [
   { ...fact, sourceId: CASE, versionFingerprint: "d".repeat(64) },
   { ...fact, sourceId: CASE, standing: "contested" as const },
  ]) {
   const result = plan([fact, alternative, cover]);
   expect(result.questions[0]).toMatchObject({ action: "review", standing: "contested" });
   expect(result.questions[0].sourceReferences).toHaveLength(2);
   expect(result.requestCeiling).toBe(0);
   expect(result.questions.slice(1).every(q => q.action === "await_identity")).toBe(true);
  }
  for (const patch of [{ revokedAt: new Date(NOW).toISOString() }, { freshUntilMs: NOW },
   { validUntil: new Date(NOW).toISOString() }, { privateResearchAllowed: false },
   { privateEvidenceRetentionAllowed: false }, { territory: "UG" }, { caseId: JOB },
   { sourcePayloadFingerprint: "bad" }, { subject: { ...subject, determination_revision: 2 } },
   { policyVersion: "rules.0" }]) {
   expect(plan([{ ...fact, ...patch }, cover]).questions.map(q => q.action))
    .toEqual(["investigate", "await_identity", "await_identity"]);
  }
  const link = { kind: "registry_track_provider_link", trackId: CASE, active: true, matchStatus: "matched" } as const;
  expect(plan([fact, { ...cover, origin: link }]).questions[1].action).toBe("investigate");
  for (const origin of [link, { ...link, active: false }, { ...link, matchStatus: "stale" },
   { ...link, trackId: JOB }]) {
   const withTrack = planRecordingResearchV1(job, request, { ...authority,
    current: { ...authority.current, canonical_track_id: CASE }, evidence: [fact, { ...cover, origin }],
   }, NOW);
   expect(withTrack.questions[1].action).toBe(origin === link ? "reuse" : "investigate");
  }
  expect(() => plan([fact, { ...cover, sourceId: fact.sourceId, objectId: "another" }]))
   .toThrow("SOURCE_DRIFT");
  expect(() => plan([{ ...fact, verificationRef: null }])).toThrow("INVALID_CONCLUSION");
  expect(plan([{ ...fact, standing: "supported", verificationRef: null }, cover]).questions[1].action)
   .toBe("await_identity");
  expect(plan([fact, { ...cover, displayAllowed: false },
   { ...cover, sourceId: RECEIPT, question: "preview", playbackAllowed: false }])
   .questions.slice(1).map(q => q.publication)).toEqual(["prohibited", "prohibited"]);
 });

 it("requires the exact current Recording, case, grant and live lease before planning", () => {
  for (const patch of [{ actorId: CASE }, { jobId: CASE }, { receiptId: CASE }, { workspaceId: JOB },
   { subject: { ...subject, determination_event_id: JOB } }, { policyVersion: "rules.2" },
   { caseRevision: 1 }, { territory: "US" }, { revokedAt: "now" }, { cancelled: true },
   { deadlineMs: NOW }, { requestLimit: Infinity }, { requestsUsed: -1 }])
   expect(() => plan([], patch)).toThrow();
  for (const current of [{ ...authority.current, revision: 4 }, { ...authority.current, id: JOB },
   { ...authority.current, state: "revoked" as const }])
   expect(() => planRecordingResearchV1(job, request, { ...authority, current }, NOW)).toThrow();
  for (const input of [{ ...request, subject: { ...subject, recording_id: "song-title" } },
   { ...request, rank: 1 }, { ...request, provider: "spotify" }, { ...request, questions: ["preview"] }])
   expect(() => planRecordingResearchV1(job, input as typeof request, authority, NOW)).toThrow();
  expect(() => plan([], { capabilities: { identity: ["youtube" as never] } })).toThrow("CAPABILITIES");
  expect(() => planRecordingResearchV1(job, request, { ...authority,
   researchCase: { ...authority.researchCase, current_stage: "triage" } }, NOW)).toThrow();
  expect(() => planRecordingResearchV1({ ...job, leaseExpiresAt: new Date(NOW).toISOString() },
   request, authority, NOW)).toThrow();
 });
});

import { createRecordingResearchHandler, runRecordingResearchBatch, runAdmittedRecordingResearchBatch, parseBatchArgs } from "../../scripts/registry/agents/mizizi/runtime/run-recording-research-engine-v1";
import { directUrl, researchDirectWeb, extractDirectCredits, publicIPv4, robotsAllows, parseRobots } from "../../scripts/registry/agents/mizizi/runtime/recording-direct-web-v1";
import { parsePolicy, researchWeb, sha, type Candidate } from "../../scripts/registry/agents/mizizi/runtime/recording-research-sources-v1";

describe("Publisher domain matching",()=>{
 it("accepts the www alias but rejects unrelated subdomains and lookalikes",()=>{
  expect(directUrl("https://www.example.test/credits",["example.test"])?.hostname).toBe("www.example.test");
  expect(directUrl("https://example.test/credits",["www.example.test"])?.hostname).toBe("example.test");
  expect(directUrl("https://other.example.test/credits",["example.test"])).toBeNull();
  expect(directUrl("https://example.test.evil.test/credits",["example.test"])).toBeNull();
 });
});

describe("Integrated Recording research execution",()=>{
 const now=Date.now();
 const policy=parsePolicy({sources:{web:{allowedDomains:["example.test"]}},
  webModel:"claude-test",musicbrainzUserAgent:""});
 const url="https://example.test/credits";
 const direct=parsePolicy({sources:{web:{
   allowedDomains:["example.test"],discoveryUrls:["https://example.test/index"]}},
   webMode:"direct_v1",webUserAgent:"WAKILISHAResearch/1.0 (https://wakilisha.africa)"});
 const subject={title:"Finale",artist:"Example Artist & Second Artist",leads:[],assertions:[]};
 const html=(body:string)=>({status:200,body,contentType:"text/html"});
 it("discovers original publisher pages from permitted indexes and retains only explicit matching factual credits",async()=>{
  const original=html('<h1>Finale by Example Artist &amp; Second Artist</h1><p>Finale by Example Artist featuring Second Artist, produced by Example Person, is out now.</p><script>Producer: Invented Person</script>');
  const transport=vi.fn(async(u:URL)=>u.pathname==="/robots.txt"?{status:404,body:"",contentType:"text/plain"}:
   u.pathname==="/index"?html('<a href="/credits">Finale</a><a href="https://evil.test/finale">Finale</a><a href="/finale.mp3">Finale</a>'):original);
  const io=vi.fn(async(units:number,task:()=>Promise<unknown>)=>{expect(units).toBe(1);return task();});
  const result=await researchDirectWeb(subject,io,{domains:["example.test"],discoveryUrls:["https://example.test/index"],agent:direct.webUserAgent!,maxRequests:7},transport);
  expect(result).toMatchObject([{provider:"web",sourceRef:url,fields:{credit:"Producer: Example Person"},standing:"candidate",payloadSha:expect.stringMatching(/^[a-f0-9]{64}$/)}]);
  expect(transport.mock.calls.map(([u])=>u.pathname)).toEqual(["/robots.txt","/index","/credits"]);
  expect(io).toHaveBeenCalledTimes(3);
  expect(extractDirectCredits({...subject,artist:"Unrelated Artist"},original,new URL(url))).toEqual([]);
  expect(extractDirectCredits(subject,html('<h1>Finale by Example Artist &amp; Second Artist</h1><p>Some unrelated recording was produced by Someone Else.</p>'),new URL(url))).toEqual([]);
  expect(extractDirectCredits(subject,html('<h1>Finale by Example Artist &amp; Second Artist</h1><p>Producer: Example Person</p>'),new URL(url))).toHaveLength(1);
 },10000);
 it("honors source access and private network denial, and never falls back to paid models",async()=>{
  const transport=vi.fn(async()=>({status:200,body:"User-agent: *\nDisallow: /",contentType:"text/plain"}));
  const io=async(_units:number,task:()=>Promise<unknown>)=>task();
  await expect(researchDirectWeb(subject,io,{domains:["example.test"],discoveryUrls:["https://example.test/index"],agent:direct.webUserAgent!,maxRequests:7},transport)).rejects.toThrow("MIZIZI_WEB_SOURCE_UNAVAILABLE");
  expect(transport).toHaveBeenCalledTimes(1);
  await expect(researchWeb(subject,io,policy,7)).rejects.toThrow("MIZIZI_WEB_DIRECT_POLICY_REQUIRED");
  expect(()=>parsePolicy({sources:{web:{}},webModel:"claude-test"})).toThrow("DOMAINS_REQUIRED");
  expect(()=>parsePolicy({...direct,sources:{web:{...direct.sources.web,discoveryUrls:["https://other.test/index"]}}})).toThrow("DISCOVERY_REQUIRED");
  for(const ip of ["127.0.0.1","10.0.0.1","169.254.169.254","192.168.0.1","100.64.0.1","192.0.2.1","198.51.100.2","203.0.113.2"])expect(publicIPv4(ip)).toBe(false);
  expect(publicIPv4("8.8.8.8")).toBe(true);
  expect(robotsAllows(parseRobots("User-agent: *\nDisallow: /private*\nAllow: /private/public$",direct.webUserAgent!),new URL("https://example.test/private/public"))).toBe(true);
  expect(()=>parseBatchArgs(["--latest-chart","--limit=10"])).toThrow("EXPLICIT_SCOPE");
 });
 it("does not treat an inaccessible discovered source as absence of evidence",async()=>{
  const transport=vi.fn(async(u:URL)=>u.pathname==="/robots.txt"?{status:404,body:"",contentType:"text/plain"}:
   u.pathname==="/index"?html('<a href="/credits">Finale</a>'):{status:403,body:"",contentType:"text/html"});
  await expect(researchDirectWeb(subject,async(_n,task)=>task(),{domains:["example.test"],discoveryUrls:["https://example.test/index"],agent:direct.webUserAgent!,maxRequests:7},transport)).rejects.toThrow("MIZIZI_WEB_SOURCE_UNAVAILABLE");
 },10000);
 it("records bounded provider outages without blocking available research or spending more on MusicBrainz",async()=>{
  const admitted=parsePolicy({sources:{web:{allowedDomains:["example.test"]},
   musicbrainz:{}},webModel:"claude-test",musicbrainzUserAgent:"Research fixture contact"});
  const job={jobId:JOB,receiptId:RECEIPT,caseId:CASE,workspaceId:WORKSPACE,expectedRevision:2,
   attempt:2,maxAttempts:3,leaseExpiresAt:new Date(now+600000).toISOString()};
  const attempts:unknown[][]=[];
  let reserved=9;
  const query=vi.fn(async(sql:string,args:readonly unknown[])=>{
   const reply=(result:unknown)=>({rows:[{result}],rowCount:1});
   if(sql.includes("admit_recording_isrc_knowledge_v1"))return {rows:[{result:{status:"deferred"}}],rowCount:1};
   if(sql.includes("read_recording_research_job")){
    const read={...job,jobId:args[0],caseRevision:2,policySha:sha(admitted),
     recordingId:"66666666-6666-4666-8666-666666666666",determinationEventId:"77777777-7777-4777-8777-777777777777",
     determinationRevision:1,title:"Finale",artist:"Example Artist",leads:[],assertions:[],registry:null,registryKnowledge:{},retained:[],sourceAttempts:{}};
    return reply({...read,discographyContext:notFoundDiscography(read)});
   }
   if(sql.includes("reserve_recording")){reserved+=Number(args[2]);return reply(reserved);}
   if(sql.includes("record_recording_research_source_attempt")){attempts.push([...args]);return reply(null);}
   return {rows:[],rowCount:0};
  });
  const musicbrainz=vi.fn(async(_s,io)=>{await io(1,async()=>{throw new Error("MIZIZI_SOURCE_HTTP_503");});return [];});
  const web=vi.fn(async(_s,io)=>{for(let i=0;i<3;i++)await io(1,async()=>({}));return [];});
  const handler=createRecordingResearchHandler({query,workerId:"fixture-worker",policy:admitted,env:{},adapters:{musicbrainz,web}});
  expect((await handler.research(job as ResearchJobV1)).status).toBe("insufficient_evidence");
  reserved=9;
  expect((await handler.research({...job,jobId:EVENT} as ResearchJobV1)).status).toBe("insufficient_evidence");
  expect(musicbrainz).toHaveBeenCalledTimes(1);expect(web).toHaveBeenCalledTimes(2);
  expect(attempts.some(a=>a[0]===JOB&&a[2]==="musicbrainz"&&a[6]==="unavailable"&&a[7]===1&&a[8]===0)).toBe(true);
  expect(attempts.some(a=>a[0]===EVENT&&a[2]==="musicbrainz"&&a[6]==="unavailable"&&a[7]===0&&a[8]===0)).toBe(true);
  expect(attempts.some(a=>a[0]===JOB&&a[2]==="web"&&a[6]==="no_evidence"&&a[7]===3&&a[8]===0)).toBe(true);
 });
 it("closes an exhausted attempted web source from the durable request journal without resetting its budget",async()=>{
  const job={jobId:JOB,receiptId:RECEIPT,caseId:CASE,workspaceId:WORKSPACE,expectedRevision:2,
   attempt:3,maxAttempts:3,leaseExpiresAt:new Date(now+600000).toISOString()};
  const query=vi.fn(async(sql:string,args:readonly unknown[])=>{
   if(sql.includes("admit_recording_isrc_knowledge_v1"))return {rows:[{result:{status:"deferred"}}],rowCount:1};
  if(sql.includes("read_recording_research_job")){
   const read={...job,caseRevision:2,policySha:sha(policy),
    recordingId:"66666666-6666-4666-8666-666666666666",determinationEventId:"77777777-7777-4777-8777-777777777777",determinationRevision:1,
    title:"Finale",artist:"Example Artist",leads:[],assertions:[],registry:null,requestsReserved:16,
    retained:[{evidenceId:EVENT,provider:"apple_music",standing:"candidate",fields:{title:"Finale"}}],
    sourceAttempts:{web:{status:"failed",actualRequests:4,candidates:0}}};
   return {rows:[{result:{...read,discographyContext:notFoundDiscography(read)}}],rowCount:1};
  }
   if(sql.includes("reserve_recording"))throw new Error("new reservation denied");
   return {rows:[],rowCount:0};
  });
  const web=vi.fn();const handler=createRecordingResearchHandler({query,workerId:"fixture-worker",policy,
   env:{MIZIZI_RESEARCH_RETAINED_ONLY:"1"},adapters:{web}});
  expect(await handler.research(job as ResearchJobV1)).toMatchObject({status:"evidence_recorded",sourceReferences:[EVENT]});
  expect(web).not.toHaveBeenCalled();
  expect(query.mock.calls.some(([sql,args])=>sql.includes("source_attempt")&&args[2]==="web"&&args[6]==="unavailable"&&args[7]===0&&args[8]===0)).toBe(true);
  expect(query.mock.calls.some(([sql])=>sql.includes("reserve_recording"))).toBe(false);
 });
 it("rechecks a non-Apple ISRC in Apple and journals the exact follow-up",async()=>{
  const job={jobId:JOB,receiptId:RECEIPT,caseId:CASE,workspaceId:WORKSPACE,expectedRevision:2,
   attempt:1,maxAttempts:3,leaseExpiresAt:new Date(now+600000).toISOString()};
  const current={...job,caseRevision:2,recordingId:"66666666-6666-4666-8666-666666666666",
   determinationEventId:"77777777-7777-4777-8777-777777777777",determinationRevision:1,policySha:"",title:"Finale",artist:"Example Artist",
   leads:[],assertions:[],registry:null,registryKnowledge:{},requestsReserved:0};
  const code="USAAA1234567", webId="88888888-8888-4888-8888-888888888888", appleId="99999999-9999-4999-8999-999999999999";
  const webCandidate:Candidate={provider:"web",objectId:"fixture-web-recording",sourceRef:"https://example.test/finale",
   payloadSha:"a".repeat(64),fields:{isrc:code},standing:"candidate"};
  const appleCandidate:Candidate={provider:"apple_music",objectId:"1846452662",sourceRef:"https://music.apple.com/ke/song/1846452662",
   payloadSha:"b".repeat(64),fields:{isrc:code,title:"Finale",artist:"Example Artist"},standing:"candidate"};
  const policy=parsePolicy({sources:{apple_music:{},web:{allowedDomains:["example.test"]}},webModel:"claude-test",musicbrainzUserAgent:""});
  current.policySha=sha(policy);
  const attempts:Record<string,Record<string,unknown>>={},retained:Record<string,unknown>[]=[];
  let reserved=0;
  const query=vi.fn(async(sql:string,args:readonly unknown[])=>{
   const reply=(result:unknown)=>({rows:[{result}],rowCount:1});
   if(sql.includes("read_recording_research_job")){
    const read={...current,sourceAttempts:{...attempts},retained:[...retained]};
    return reply({...read,discographyContext:notFoundDiscography(read)});
   }
   if(sql.includes("admit_recording_isrc_knowledge_v1"))return reply({status:"deferred"});
   if(sql.includes("reserve_recording")){reserved+=Number(args[2]);return reply(reserved);}
   if(sql.includes("record_recording_research_observation")){
    const evidenceId=args[2]==="web"?webId:appleId;
    retained.push({evidenceId,provider:args[2],fields:JSON.parse(String(args[6])),standing:args[7]});
    return reply(evidenceId);
   }
   if(sql.includes("record_recording_research_source_attempt_v2")){
    attempts[String(args[2])]={status:args[6],planFingerprint:args[5],actualRequests:args[7],candidates:args[8]};
    return reply(null);
   }
   return {rows:[],rowCount:0};
  });
  const apple=vi.fn(async(s,io)=>{
   if(s.researchIsrc)return [appleCandidate];
   return [];
  });
  const web=vi.fn(async(_s,io)=>{await io(1,async()=>({}));return [webCandidate];});
  const h=createRecordingResearchHandler({query,workerId:"fixture-worker",policy,env:{},adapters:{apple_music:apple,web}});
  const result=await h.research(job as ResearchJobV1);
  expect(apple).toHaveBeenCalledTimes(2);
  expect(apple.mock.calls[1][0]).toMatchObject({researchIsrc:code});
  expect(web).toHaveBeenCalledTimes(1);
  expect(result.sourceReferences).toEqual([webId,appleId]);
  expect(query.mock.calls.some(([sql,args])=>sql.includes("recording_research_source_attempt_v2")
   &&args[2]==="apple_music"&&args[3][0]==="isrc"&&args[4].includes("providerObjectId"))).toBe(true);
 });
 it("uses a YouTube ISRC only as an ephemeral lead before Apple confirmation",async()=>{
  const job={jobId:JOB,receiptId:RECEIPT,caseId:CASE,workspaceId:WORKSPACE,expectedRevision:2,
   attempt:1,maxAttempts:3,leaseExpiresAt:new Date(now+600000).toISOString()};
  const code="USAAA1234567",appleId="99999999-9999-4999-8999-999999999999";
  const youtubeCandidate:Candidate={provider:"youtube",sourceClass:"lead",objectId:"abcdefghijk",
   sourceRef:"https://www.youtube.com/watch?v=abcdefghijk",payloadSha:"a".repeat(64),fields:{isrc:code},standing:"candidate"};
  const appleCandidate:Candidate={provider:"apple_music",objectId:"1846452662",
   sourceRef:"https://music.apple.com/ke/song/1846452662",payloadSha:"b".repeat(64),
   fields:{isrc:code,title:"Finale",artist:"Example Artist"},standing:"candidate"};
  const policy=parsePolicy({sources:{apple_music:{},youtube:{},web:{allowedDomains:["example.test"]}},
   webModel:"claude-test",musicbrainzUserAgent:"",isrcEvidenceRules:[
    {provider:"youtube",originGroup:"youtube-data-api",sourceClass:"lead"}]});
  const current={...job,caseRevision:2,recordingId:"66666666-6666-4666-8666-666666666666",
   determinationEventId:"77777777-7777-4777-8777-777777777777",determinationRevision:1,policySha:sha(policy),
   title:"Finale",artist:"Example Artist",grantDimensions:["identity","isrc"],leads:[],assertions:[],registry:null,
   registryKnowledge:{contract:"mizizi.recording_knowledge.v1",lookupStatus:"confirmed",mutationAllowed:false,playbackAllowed:false,
    recordingId:"66666666-6666-4666-8666-666666666666",determinationEventId:"77777777-7777-4777-8777-777777777777",
    determinationRevision:1,policySha:sha(policy),satisfiedDimensions:["identity"],
    dimensions:[{dimension:"identity",status:"registry_satisfied",facts:[{verified:true,registryRef:"registry.track:fixture"}]}]},
   requestsReserved:0};
  const attempts:Record<string,Record<string,unknown>>={},retained:Record<string,unknown>[]=[];
  let reserved=0;
  const query=vi.fn(async(sql:string,args:readonly unknown[])=>{
   const reply=(result:unknown)=>({rows:[{result}],rowCount:1});
   if(sql.includes("read_recording_research_job")){
    const read={...current,sourceAttempts:{...attempts},retained:[...retained]};
    return reply({...read,discographyContext:notFoundDiscography(read)});
   }
   if(sql.includes("admit_recording_isrc_knowledge_v2"))return reply({status:"deferred"});
   if(sql.includes("reserve_recording")){reserved+=Number(args[2]);return reply(reserved);}
   if(sql.includes("record_recording_research_observation")){
    expect(args[2]).toBe("apple_music");
    retained.push({evidenceId:appleId,provider:args[2],fields:JSON.parse(String(args[6])),standing:args[7]});
    return reply(appleId);
   }
   if(sql.includes("record_recording_research_source_attempt_v2")){
    attempts[String(args[2])]={status:args[6],planFingerprint:args[5],actualRequests:args[7],candidates:args[8]};
    return reply(null);
   }
   return {rows:[],rowCount:0};
  });
  const apple=vi.fn(async(s,io)=>s.researchIsrc?[appleCandidate]:[]);
  const youtube=vi.fn(async(_s,io)=>{await io(1,async()=>({}));return [youtubeCandidate];});
  const web=vi.fn();
  const handler=createRecordingResearchHandler({query,workerId:"fixture-worker",policy,env:{},adapters:{apple_music:apple,youtube,web}});
  const result=await handler.research(job as ResearchJobV1);
  expect(youtube).toHaveBeenCalledTimes(1);
  expect(apple).toHaveBeenCalledTimes(2);
  expect(apple.mock.calls[1][0]).toMatchObject({researchIsrc:code});
  expect(web).not.toHaveBeenCalled();
  expect(retained.map(x=>x.provider)).toEqual(["apple_music"]);
  expect(result.sourceReferences).toEqual([appleId]);
  expect(attempts.youtube).toMatchObject({status:"no_evidence",actualRequests:1,candidates:0});
  expect(query.mock.calls.filter(([sql])=>sql.includes("record_recording_research_observation"))
   .every(([,args])=>args[2]==="apple_music")).toBe(true);
 });
 it("runs the exact existing worker lifecycle with scoped jobs, durable factual receipts and no requests when rerun",async()=>{
  const evidenceId=EVENT, job={jobId:JOB,receiptId:RECEIPT,caseId:CASE,workspaceId:WORKSPACE,expectedRevision:2,
   attempt:1,maxAttempts:3,leaseExpiresAt:new Date(now+600000).toISOString()};
  const current={...job,caseRevision:2,recordingId:"66666666-6666-4666-8666-666666666666",
   determinationEventId:"77777777-7777-4777-8777-777777777777",determinationRevision:1,policySha:sha(policy),
   title:"Finale",artist:"Example Artist",leads:[],assertions:[],registry:null,retained:[],sourceAttempts:{}};
  const candidate:Candidate={provider:"web",objectId:"12345678",sourceRef:url,payloadSha:"a".repeat(64),fields:{credit:"Producer: Example Person"},standing:"candidate"};
  let saved=false,doneBatch=false,reserved=0,claimCalls=0;
  const query=vi.fn(async(sql:string,args:readonly unknown[])=>{
   const reply=(result:unknown)=>({rows:[{result}],rowCount:1});
   if(sql.includes("admit_chart_recording"))return reply({jobId:JOB,recordingId:current.recordingId,editionId:"edition",rankingSha256:"b".repeat(64),status:doneBatch?"succeeded":"queued"});
   if(sql.includes("admit_recording_isrc_knowledge_v1"))return {rows:[{result:{status:"deferred"}}],rowCount:1};
   if(sql.includes("read_recording_research_job")){
    const read={...current,retained:saved?[{evidenceId,provider:"web",fields:candidate.fields,standing:"candidate"}]:[]};
    return reply({...read,discographyContext:notFoundDiscography(read)});
   }
   if(sql.includes("reserve_recording")){reserved+=Number(args[2]);return reply(reserved);}
   if(sql.includes("record_recording_research_observation")){expect(args[2]).toBe("web");expect(JSON.parse(String(args[6]))).toEqual(candidate.fields);saved=true;return reply(evidenceId);}
   if(sql.includes("verify_recording_research_sources"))return reply({...verifiedSource,sourceId:evidenceId,sourceUseBasis:"research_observation",
    subjectType:"recording",observationOnly:true,observedAt:new Date(now-1000).toISOString()});
   if(sql.includes("batch_results"))return reply({jobId:JOB,status:doneBatch?"succeeded":"queued"});
   return {rows:[],rowCount:0};
  });
  const rpc:WorkerRpc=vi.fn(async(fn,args)=>{
   if(fn.includes("recover_recording")){expect(args.p_job_ids).toEqual([JOB]);return {data:0,error:null};}
   if(fn.includes("claim_recording")){
    expect(args.p_job_ids).toEqual([JOB]);claimCalls++;
    return {data:doneBatch?[]:[{...row,lease_expires_at:job.leaseExpiresAt}],error:null};
   }
   if(fn.includes("complete_recording")){expect(saved).toBe(true);expect(objResult(args.p_result).sourceReferences).toEqual([evidenceId]);doneBatch=true;return {data:done,error:null};}
   throw new Error("unexpected RPC");
  });
  const web=vi.fn(async(_subject,io)=>{for(let i=0;i<3;i++)await io(1,async()=>({}));return [candidate];});
  const options={query,rpc,policy,limit:1,workerId:"recording:fixture",env:{},adapters:{web}};
  expect((await runRecordingResearchBatch(options)).results[0].status).toBe("succeeded");
  expect((await runRecordingResearchBatch(options)).results[0].status).toBe("succeeded");
  expect(web).toHaveBeenCalledTimes(1);expect(reserved).toBe(3);expect(claimCalls).toBe(2);
  expect(query.mock.calls.filter(([sql])=>sql.includes("admit_recording_isrc_knowledge_v1"))).toHaveLength(1);
 });
});
describe("Admin Recording dispatch uses existing bound job IDs",()=>{
 it("does not admit a new edition or claim when the execution window is too short",async()=>{
  const query=vi.fn(async(sql:string,args:readonly unknown[])=>{
   expect(sql).toContain("batch_results");expect(args).toEqual([[JOB]]);
   return {rows:[{result:{jobId:JOB,status:"queued"}}],rowCount:1};
  });
  const rpc:WorkerRpc=vi.fn(async()=>{throw new Error("No claim permitted");});
  const policy={sources:{web:{allowedDomains:["example.com"],discoveryUrls:[]}},webMode:"direct_v1" as const,webUserAgent:"WAKILISHAResearch/1.0 (https://wakilisha.africa)",musicbrainzUserAgent:""};
  const input={query,rpc,policy,limit:1,workerId:"recording:fixture",env:{}};
  const row={jobId:JOB,recordingId:CASE,editionId:"edition",rankingSha256:"b".repeat(64)};
  const result=await runAdmittedRecordingResearchBatch(input,[row],Date.now()+1000);
  expect(result.workerCycles).toBe(0);expect(result.results[0].status).toBe("queued");expect(rpc).not.toHaveBeenCalled();
  expect(query).toHaveBeenCalledTimes(1);
  await expect(runAdmittedRecordingResearchBatch({...input,limit:2},[row,{...row,recordingId:EVENT}])).rejects.toThrow("DUPLICATE_JOB");
 });
});
function objResult(value:unknown){return value as Record<string,unknown>;}

describe("MIZIZI server dispatch polling", () => {
  const id = "11111111-1111-4111-8111-111111111111";
  const other = "22222222-2222-4222-8222-222222222222";
  it("runs only one authorized request at a time and retains failures for bounded retry", async () => {
    const retryAfter = new Map<string, number>();
    const list = vi.fn(async (_excluded: string[]) => [id, other]);
    const run = vi.fn(async (_id: string): Promise<void> => { throw new Error("held"); });
    const now = () => 1000;
    expect(await pollRecordingRequests({list, run, retryAfter, now})).toBe("held");
    expect(run).toHaveBeenCalledTimes(1);
    expect(retryAfter.get(id)).toBe(1000 + RETRY_DELAY_MS);
    run.mockResolvedValue(undefined);
    expect(await pollRecordingRequests({list, run, retryAfter, now})).toBe("completed");
    expect(list).toHaveBeenLastCalledWith([id]);
    expect(run).toHaveBeenLastCalledWith(other);
    expect(await pollRecordingRequests({list, run, retryAfter, now: () => 1000 + RETRY_DELAY_MS})).toBe("completed");
    expect(run).toHaveBeenLastCalledWith(id);
  });
  it("fails closed on malformed, duplicate, or oversized request lists", async () => {
    const run = vi.fn(async () => {});
    for (const ids of [["not-a-uuid"], [id, id], Array(101).fill(id), null]) {
      await expect(pollRecordingRequests({list: async () => ids, run, retryAfter: new Map()}))
        .rejects.toThrow("MIZIZI_SERVER_INVALID_REQUEST_LIST");
    }
    expect(run).not.toHaveBeenCalled();
  });
  it("does not run when there is no authorized work", async () => {
    const run = vi.fn(async () => {});
    expect(await pollRecordingRequests({list: async () => [], run, retryAfter: new Map()})).toBe("idle");
    expect(run).not.toHaveBeenCalled();
  });
  it("stops immediately if privilege restoration cannot be confirmed", async () => {
    const retryAfter = new Map<string, number>();
    await expect(pollRecordingRequests({list: async () => [id], retryAfter,
      run: async () => { throw new Error("MIZIZI_JIT_RESTORE_UNCONFIRMED"); }}))
      .rejects.toThrow("MIZIZI_JIT_RESTORE_UNCONFIRMED");
    expect(retryAfter.size).toBe(0);
  });
});

describe("Brave discovery for Recording research", () => {
  const subject = {title:"Finale", artist:"Example Artist", leads:[], assertions:[]};
  const options = {domains:["example.test"], agent:"WAKILISHAResearch/1.0 (https://wakilisha.africa)", maxRequests:7, key:"fixture-key"};
  it("prioritizes directory sources while researching relevant open-web results", async () => {
    const calls: string[] = [];
    const io = async (n:number, task:()=>Promise<unknown>) => { expect(n).toBe(1); return task(); };
    const search = vi.fn(async (url:URL, key:string) => {
      expect(url.origin).toBe("https://api.search.brave.com");
      expect(url.searchParams.get("q")).toContain('"Finale" "Example Artist"');
      expect(key).toBe("fixture-key");
      return {web:{results:[{url:"https://unapproved.test/credit"},{url:"https://example.test/credit"}]}};
    });
    const transport = async (url:URL) => {
      calls.push(url.href);
      return url.pathname === "/robots.txt"
        ? {status:200,contentType:"text/plain",body:"User-agent: *\nAllow: /"}
        : {status:200,contentType:"text/html",body:"<h1>Finale by Example Artist</h1><p>Producer: Example Person</p>"};
    };
    const result = await researchBraveWeb(subject, io, options, transport, search);
    expect(search).toHaveBeenCalledTimes(1);
    expect(calls).toEqual(["https://example.test/robots.txt","https://example.test/credit",
      "https://unapproved.test/robots.txt","https://unapproved.test/credit"]);
    expect(result).toMatchObject([
      {sourceRef:"https://example.test/credit",fields:{credit:"Producer: Example Person"}},
      {sourceRef:"https://unapproved.test/credit",fields:{credit:"Producer: Example Person"}}]);
  });
  it("follows relevant original citations outside the directory within the request budget", async () => {
    const calls:string[]=[];
    const io=async (_n:number,task:()=>Promise<unknown>)=>task();
    const search=async()=>({web:{results:[{url:"https://example.test/story"}]}});
    const transport=async(url:URL)=>{
      calls.push(url.href);
      if(url.pathname==="/robots.txt")return {status:200,contentType:"text/plain",body:"User-agent: *\nAllow: /"};
      if(url.hostname==="example.test")return {status:200,contentType:"text/html",
        body:'<h1>Finale by Example Artist</h1><a href="https://label.test/finale">Finale official credits</a><a href="https://127.0.0.1/private">Finale</a>'};
      return {status:200,contentType:"text/html",body:"<h1>Finale by Example Artist</h1><p>Producer: Example Person</p>"};
    };
    const result=await researchBraveWeb(subject,io,{...options,maxRequests:5},transport,search);
    expect(calls).toEqual(["https://example.test/robots.txt","https://example.test/story",
      "https://label.test/robots.txt","https://label.test/finale"]);
    expect(result).toMatchObject([{sourceRef:"https://label.test/finale",fields:{credit:"Producer: Example Person"}}]);
    calls.length=0;
    await researchBraveWeb(subject,io,{...options,maxRequests:3},transport,search);
    expect(calls).toHaveLength(2);
  });
  it("fails closed on missing credentials and unavailable search", async () => {
    const io = async (_n:number, task:()=>Promise<unknown>) => task();
    await expect(researchBraveWeb(subject,io,{...options,key:undefined})).rejects.toThrow("MIZIZI_BRAVE_NOT_CONFIGURED");
    await expect(researchBraveWeb(subject,io,options,undefined,async()=>{throw new Error("offline");}))
      .rejects.toThrow("MIZIZI_WEB_SOURCE_UNAVAILABLE");
  });
  it("accepts a Brave policy without fixed discovery pages", () => {
    const policy = parsePolicy({sources:{web:{allowedDomains:["example.test"]}},
      webMode:"brave_v1",webUserAgent:options.agent,musicbrainzUserAgent:""});
    expect(policy.webMode).toBe("brave_v1");
    expect(policy.sources.web?.discoveryUrls).toBeUndefined();
  });
});


describe("Recording research receipt provenance",()=>{
 it("reuses a bound observation without access-reference or expiry metadata",()=>{
  const job={jobId:JOB,receiptId:RECEIPT,caseId:CASE,workspaceId:WORKSPACE,expectedRevision:2,
    attempt:1,maxAttempts:3,leaseExpiresAt:new Date(NOW+300000).toISOString()};
  const observation={sourceId:EVENT,caseId:CASE,workspaceId:WORKSPACE,sourceUseBasis:"research_observation",
    subjectType:"recording",observationOnly:true,sourceOriginRef:"https://example.test/credit",
    lineageKey:"origin:source-a",sourcePayloadFingerprint:"a".repeat(64),
    observedAt:new Date(NOW-86400000*100).toISOString(),revokedAt:null};
  expect(isCurrentResearchSourceV1(job,observation,NOW)).toBe(true);
  expect(isCurrentResearchSourceV1(job,{...observation,revokedAt:new Date(NOW).toISOString()},NOW)).toBe(false);
  expect(isCurrentResearchSourceV1(job,{...observation,subjectType:"track"},NOW)).toBe(false);
  expect(isCurrentResearchSourceV1(job,{...observation,lineageKey:""},NOW)).toBe(false);
 });
});
