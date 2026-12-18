import { planRecordingResearchV1, type RecordingAuthorityV1, type RecordingEvidenceV1 } from "../../scripts/registry/agents/mizizi/runtime/recording-research-mandate-v1";
import { describe, expect, it, vi } from "vitest";
import {
  runResearchWorkerCycleV1,
  type WorkerRpc,
  type ResearchJobV1,
  type VerifiedResearchSourceV1,
} from "../../scripts/registry/agents/mizizi/runtime/research-worker-cycle-v1";

const JOB="11111111-1111-4111-8111-111111111111";
const CASE="22222222-2222-4222-8222-222222222222";
const RECEIPT="33333333-3333-4333-8333-333333333333";
const WORKSPACE="44444444-4444-4444-8444-444444444444";
const EVENT="55555555-5555-4555-8555-555555555555";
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

import { createRecordingResearchHandler, runRecordingResearchBatch, parseBatchArgs } from "../../scripts/registry/agents/mizizi/runtime/run-recording-research-engine-v1";
import { parseFetchedWebCandidates, parsePolicy, sha, type Candidate } from "../../scripts/registry/agents/mizizi/runtime/recording-research-sources-v1";

describe("Integrated Recording research execution",()=>{
 const now=Date.now(),validUntil=new Date(now+86400000).toISOString();
 const policy=parsePolicy({sources:{web:{permissionRef:"reviewed-web-research-fixture",validUntil,allowedDomains:["example.test"]}},
  webModel:"claude-test",musicbrainzUserAgent:""},now);
 const url="https://example.test/credits";
 const source={type:"web_fetch_tool_result",content:{type:"web_fetch_result",url,content:{source:{type:"text",data:"Finale. Producer: Example Person."}}}};
 const payload=(value:string,support:string)=>({stop_reason:"end_turn",content:[source,{type:"text",text:JSON.stringify({findings:[{url,field:"credit",value,support}]})}]});
 it("retains only small facts explicitly supported by a genuinely fetched permitted source, never snippets or invented claims",()=>{
  expect(parseFetchedWebCandidates(payload("Producer: Example Person","Producer: Example Person."),["example.test"])).toMatchObject([
   {provider:"web",sourceRef:url,fields:{credit:"Producer: Example Person"},standing:"candidate"}
  ]);
  for(const p of [payload("Producer: Another Person","Producer: Example Person."),
    payload("Producer: Example Person","not in page"),
    {...payload("Producer: Example Person","Producer: Example Person."),content:[{type:"text",text:"{}"}]}])
   expect(parseFetchedWebCandidates(p,["example.test"])).toEqual([]);
  expect(parseFetchedWebCandidates(payload("Producer: Example Person","Producer: Example Person."),["other.test"])).toEqual([]);
  expect(()=>parsePolicy({sources:{web:{permissionRef:"test-approved-source",validUntil}},webModel:"claude-test"})).toThrow("DOMAINS_REQUIRED");
  expect(()=>parseBatchArgs(["--latest-chart","--limit=10"])).toThrow("EXPLICIT_SCOPE");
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
   if(sql.includes("read_recording_research_job"))return reply({...current,retained:saved?[{evidenceId,provider:"web",fields:candidate.fields,standing:"candidate"}]:[]});
   if(sql.includes("reserve_recording")){reserved+=Number(args[2]);return reply(reserved);}
   if(sql.includes("record_recording_research_observation")){expect(args[2]).toBe("web");expect(JSON.parse(String(args[6]))).toEqual(candidate.fields);saved=true;return reply(evidenceId);}
   if(sql.includes("verify_recording_research_sources"))return reply({...verifiedSource,sourceId:evidenceId,sourceUseBasis:"research_observation",
    subjectType:"recording",observationOnly:true,observedAt:new Date(now-1000).toISOString(),validUntil});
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
  const web=vi.fn(async(_subject,io)=>{await io(7,async()=>({usage:{server_tool_use:{web_search_requests:1,web_fetch_requests:1}}}));return [candidate];});
  const options={query,rpc,policy,limit:1,workerId:"recording:fixture",env:{},adapters:{web}};
  expect((await runRecordingResearchBatch(options)).results[0].status).toBe("succeeded");
  expect((await runRecordingResearchBatch(options)).results[0].status).toBe("succeeded");
  expect(web).toHaveBeenCalledTimes(1);expect(reserved).toBe(7);expect(claimCalls).toBe(2);
 });
});
function objResult(value:unknown){return value as Record<string,unknown>;}
