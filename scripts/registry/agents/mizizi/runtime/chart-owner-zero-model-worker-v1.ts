/**
 * MIZIZI zero-model G2 chart research worker. This is PRODUCT execution:
 * exact leased job -> original Storage bytes -> Registry discovery -> owner
 * attestation metadata -> immutable research-pass journal -> job completion.
 *
 * No model client, provider HTTP request, source acquisition, paid budget,
 * Registry mutation, second queue, or asserted recording match is possible.
 * This records a truthful "insufficient evidence / paused" research result,
 * NOT a verified track or a completed identity reconciliation.
 */
import {createHash} from "node:crypto";
import {ADAPTIVE_INVESTIGATION_CONTRACT,verifyInvestigationHistoryV1,
 type InvestigationPassV1} from "./adaptive-investigation-v1.ts";
import {createLeasedResearchPassStoreV1} from "./leased-research-pass-store-v1.ts";
import {readDeskOwnerAttestationV1} from "./desk-owner-attestation-readback-v1.ts";
import {runResearchWorkerCycleV1,type WorkerRpc,type ChartResearchScopeV1,
 type ResearchJobV1,type ReadOnlyResearchResultV1} from "./research-worker-cycle-v1.ts";

const CASE="69e18345-e69b-43f8-a195-6121c013b1c4";
const WORKSPACE="70555b3d-07b6-41a2-b1b9-7d88f9a5a3ea";
const NOTE="24185703-1edc-401a-b076-a109b0730bc5";
const NOTE_SHA="68ce75e8ff235e256063db9c6e220fa7004b9804d8d09e0065d2a02a65846710";
const INPUT_SHA="176c64929132e6335890a3b3a1b839a00a952440693c73eadc80fd934976489d";
const MEMBER_SHA="b0bbe8e65f429a14457885c8b0c4fab66fefea0504037181c17759093b97e5a4";
const OBS_SHA="96bdf6e4482c3fa0e4d14108a6c134837400c9edc6a69f6e4051612a9cc22d66";
const METHOD="mizizi.owner_attested_zero_model.v1";
const QUESTION="Determine whether the frozen Finale chart entries have sufficient independently authorized recording identity evidence.";
const sha=(value:string)=>createHash("sha256").update(value,"utf8").digest("hex");
const deny=(reason:string):never=>{throw Error("MIZIZI_G2_ZERO_MODEL_"+reason);};

export async function runG2OwnerAttestedZeroModelWorkerV1(input:Readonly<{
 rpc:WorkerRpc;workerId:string;chartScope:ChartResearchScopeV1;
 now?:()=>number;leaseSeconds?:number;
}>){
 if(!input||typeof input.rpc!=="function"||!input.chartScope||
  input.chartScope.caseId!==CASE||input.chartScope.workspaceId!==WORKSPACE||
  input.chartScope.expectedRevision!==2||
  input.chartScope.ownerAttestationReadback!==true||
  typeof input.chartScope.preflight!=="function"||
  typeof input.chartScope.readOriginal!=="function"||
  typeof input.chartScope.registryClient?.from!=="function"||
  (input.leaseSeconds!==undefined&&input.leaseSeconds!==300))
  deny("EXACT_PREVIEW_SCOPE_REQUIRED");
 const now=input.now??Date.now;
 if(typeof now!=="function")deny("CLOCK_REQUIRED");
 return runResearchWorkerCycleV1({
  rpc:input.rpc,workerId:input.workerId,chartScope:input.chartScope,
  leaseSeconds:300,limit:1,now,allowDeskContinuation:true,
  research:async(job:ResearchJobV1):Promise<ReadOnlyResearchResultV1>=>{
   const ctx=job.chartContext,note=job.chartOwnerAttestation,discovery=job.chartRegistryDiscovery;
   if(job.caseId!==CASE||job.workspaceId!==WORKSPACE||job.expectedRevision!==2||
    !ctx||ctx.membershipSha256!==MEMBER_SHA||ctx.observationSha256!==OBS_SHA||
    !Array.isArray(ctx.positions)||ctx.positions.length!==4||
    !note||note.noteId!==NOTE||note.noteSha256!==NOTE_SHA||note.reviewRevision!==1||
    note.authorId!==note.reviewerId||note.independent!==false||
    note.verified!==false||note.modelUseEligible!==false||
    note.modelProcessingAllowed!==false||note.canPublish!==false||
    !discovery||discovery.candidate_only!==true||discovery.can_publish!==false||
    Date.parse(note.validUntil)<=now())deny("FROZEN_OWNER_CONTEXT_UNCONFIRMED");
   // Never use a note or a Registry discovery lead as a verified source.
   // Even after the worker's first read, the review may be revoked or expire.
   const scope={jobId:job.jobId,caseId:job.caseId,workspaceId:job.workspaceId,
    expectedRevision:job.expectedRevision,workerId:input.workerId,
    leaseExpiresAt:job.leaseExpiresAt};
   const fresh=await readDeskOwnerAttestationV1(input.rpc,scope,
    {membershipSha256:MEMBER_SHA,observationSha256:OBS_SHA},now);
   if(!fresh||fresh.noteSha256!==NOTE_SHA||fresh.noteId!==NOTE||
    fresh.reviewRevision!==note.reviewRevision||fresh.validUntil!==note.validUntil||
    Date.parse(fresh.validUntil)<=now())deny("OWNER_REVIEW_REVOKED_OR_CHANGED");
   const identity={caseId:CASE,workspaceId:WORKSPACE,openingQuestion:QUESTION};
   const store=createLeasedResearchPassStoreV1(input.rpc,job,input.workerId);
   const history=await store.read(identity);
   verifyInvestigationHistoryV1(identity,history);
   if(history.length!==0)deny("RESEARCH_HISTORY_ALREADY_PRESENT");
   if(now()>=Date.parse(job.leaseExpiresAt))deny("LEASE_EXPIRED_BEFORE_PASS");
   // A plain factual Note is NOT independent source corroboration.
   // Record its exact approved metadata so a reviewer can audit this pass.
   const ownerAttestedNote={
    noteId:NOTE,noteSha256:NOTE_SHA,reviewRevision:1,
    authorId:note.authorId,reviewerId:note.reviewerId,
    independent:false as const,verified:false as const,
    modelProcessingAllowed:false as const,canPublish:false as const,
    admissionInputSha256:INPUT_SHA,
    membershipSha256:MEMBER_SHA,observationSha256:OBS_SHA,
   };
   const body={
    contract:ADAPTIVE_INVESTIGATION_CONTRACT,caseId:CASE,workspaceId:WORKSPACE,
    ordinal:1,question:QUESTION,predecessorFingerprint:null,
    sourceReceipts:[],findings:[],proposedLeads:[],
    ownerAttestedNote,
    passFinding:"Owner-attested first-party Note is retained in private custody. No independently admitted source confirms the other chart recording identities; no claim is verified.",
    decision:{action:"pause" as const,nextQuestion:null,
     rationale:"No independently admitted identity evidence or authorized external research step in this zero-model pass.",
     revisitTrigger:"New independently authorized provider/source identity evidence, reviewed under a separate research grant."},
    modelVersion:METHOD,
    promptFingerprint:sha(JSON.stringify([METHOD,CASE,NOTE,NOTE_SHA,MEMBER_SHA,OBS_SHA])),
    recordedAt:new Date(now()).toISOString(),costUnits:0,
   };
   const pass:InvestigationPassV1=Object.freeze({...body,
    fingerprint:sha(JSON.stringify({...body,fingerprint:undefined}))});
   await store.append(identity,1,null,pass);
   // Durable readback, not an optimistic PASS from the append call alone.
   const persisted=await store.read(identity);
   verifyInvestigationHistoryV1(identity,persisted);
   if(persisted.length!==1||persisted[0].fingerprint!==pass.fingerprint||
    persisted[0].modelVersion!==METHOD||persisted[0].costUnits!==0||
    persisted[0].sourceReceipts.length!==0||persisted[0].findings.length!==0)
    deny("DURABLE_PASS_READBACK_UNCONFIRMED");
   return Object.freeze({contract:"mizizi.read_only_research_result.v1",
    caseId:CASE,status:"insufficient_evidence",sourceReferences:[],
    investigation:{disposition:"paused",totalPasses:1,
     lastFingerprint:pass.fingerprint,sourceReferenceCount:0}});
  },
 });
}
