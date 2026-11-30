/**
 * Scoped lifecycle adapter for the four existing MIZIZI service-only RPCs.
 * A caller must supply a genuine, authorized read-only researcher. No
 * default result, new queue, Registry writer or credential handling exists.
 */
import {verifyCharts2OriginalBytesV1} from "../../../../../supabase/functions/_shared/charts2-original-candidate.mjs";
import {readCharts2RegistryDiscoveryV1,createCharts2RegistryCatalogueCohortV1} from "../../../../../supabase/functions/_shared/charts2-private-native-review-v1.mjs";
import {readDeskOwnerAttestationV1,type DeskOwnerAttestationV1} from "./desk-owner-attestation-readback-v1.ts";
export const RESEARCH_WORKER_CYCLE_CONTRACT = "mizizi.research_worker_cycle.v1" as const;
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const WORKER=/^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$/;
const JOB_TYPE="mizizi.case_research_v1";
export type WorkerRpcResult=Readonly<{data:unknown;error:{message:string}|null}>;
export type WorkerRpc=(fn:string,args:Record<string,unknown>)=>Promise<WorkerRpcResult>;
// Exact chart jobs never enter the generic claim path. The selected scope
// is a transport constraint, not permission to disclose a question externally.
export type ChartResearchScopeV1=Readonly<{
 jobId:string;caseId:string;workspaceId:string;expectedRevision:number;
 preflight:()=>Promise<boolean>;
 /** Trusted, private, Storage-only reader. Never fetch a provider URL.
  * The worker itself checks exact length and SHA-256; no boolean attestation. */
 readOriginal:(position:LeasedChartPositionV1)=>Promise<Uint8Array>;
 /** Trusted local Registry client; not an external provider. */
 registryClient:Readonly<{from:(table:string)=>any}>;
 /** Process-local ID/title discovery snapshot, never authoritative evidence. */
 registryCatalogueCohort?:ReturnType<typeof createCharts2RegistryCatalogueCohortV1>;
 /** G2-only explicit opt-in for non-model owner-attestation metadata. */
 ownerAttestationReadback?:boolean;
}>;
export type LeasedChartPositionV1=Readonly<{
 source_key:string;receipt_id:string;original_sha256:string;rank:number;
 title:string;artist:string|null;provider_track_id:string|null;
 original_bucket:"charts2-evidence-private-v1";original_object_key:string;
 original_byte_length:number;original_content_type:string;
}>;
export type LeasedChartResearchContextV1=Readonly<{
 contract:"mizizi.charts.research_context.v1";jobId:string;receiptId:string;
 caseId:string;workspaceId:string;expectedRevision:number;leaseExpiresAt:string;
 membershipSha256:string;observationSha256:string;
 positions:readonly LeasedChartPositionV1[];
 publicSourceSearchApproved:false;externalModelProcessingAllowed:false;
}>;
export type ResearchJobV1=Readonly<{
 jobId:string;receiptId:string;caseId:string;workspaceId:string;
 expectedRevision:number;attempt:number;maxAttempts:number;leaseExpiresAt:string;
 /** Exact original job reason, only a publicly approved question may be searched. */
 researchQuestion:string|null;publicSourceSearchApproved:boolean;
 /** Present only on a separately admitted, event-bound chart job. */
 reopenEventId?:string;
 chartContext?:LeasedChartResearchContextV1;
 /** Discovery leads, never identity proof or source permission. */
 chartRegistryDiscovery?:Readonly<Awaited<ReturnType<typeof readCharts2RegistryDiscoveryV1>>>;
 /** No-content owner review pointer; never factual evidence or model input. */
 chartOwnerAttestation?:DeskOwnerAttestationV1;
}>;
export type ReadOnlyResearchResultV1=Readonly<{
 contract:"mizizi.read_only_research_result.v1";caseId:string;
 status:"insufficient_evidence"|"evidence_recorded";
 sourceReferences:readonly string[];
 investigation?:Readonly<{disposition:"continue"|"deferred"|"paused"|"concluded";
  totalPasses:number;lastFingerprint:string|null;sourceReferenceCount:number}>;
}>;
export type ResearchJobHandlerV1=(job:ResearchJobV1)=>Promise<ReadOnlyResearchResultV1>;
/** Original source and permission facts returned by an independently trusted,
 * read-only server-side verifier. These assertions must be checked against
 * actual source/consent authority, never supplied by the research model.
 * Shared lineage/payload hashes are NOT independent corroborations. */
export type VerifiedResearchSourceV1=Readonly<{
 sourceId:string;caseId:string;workspaceId:string;
 sourceUseBasis:"first_party"|"documented_consent"|"documented_contract"|"open_license";
 permissionAuthorityRef:string;privateResearchAllowed:boolean;
 sourceOriginRef:string;lineageKey:string;sourcePayloadFingerprint:string;
 observedAt:string;validUntil:string|null;revokedAt:string|null;
}>;
export type ResearchSourceVerifierV1=(
 job:ResearchJobV1,sourceReferences:readonly string[],
)=>Promise<readonly VerifiedResearchSourceV1[]>;
export type WorkerCycleResultV1=Readonly<{
 contract:typeof RESEARCH_WORKER_CYCLE_CONTRACT;
 recovered:number;claimed:number;succeeded:number;failed:number;continued?:number;
}>;
function record(value:unknown):Record<string,unknown>{
 if(!value||typeof value!=="object"||Array.isArray(value))
   throw new TypeError("MIZIZI_WORKER_INVALID_RECORD");
 return value as Record<string,unknown>;
}
function uuid(value:unknown):string{
 if(typeof value!=="string"||!UUID.test(value))
   throw new TypeError("MIZIZI_WORKER_INVALID_ID");
 return value.toLowerCase();
}
function positive(value:unknown):number{
 if(typeof value!=="number"||!Number.isSafeInteger(value)||value<1)
   throw new TypeError("MIZIZI_WORKER_INVALID_INTEGER");
 return value;
}
function confirmed(result:WorkerRpcResult,operation:string):unknown{
 if(!result||result.error)throw new Error("MIZIZI_WORKER_"+operation+"_RPC_UNCONFIRMED");
 return result.data;
}
// PostgreSQL authorizes the complete timestamp (microseconds), not JS Date's
// millisecond projection. Preserve its original representation for RPC scope;
// compare instants with the remaining fractional digits, even across offsets.
function exactLeaseInstant(value:unknown):string|null{
 if(typeof value!=="string")return null;
 const match=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.(\d{1,6}))?(?:Z|[+-]\d{2}:\d{2})$/.exec(value);
 if(!match)return null;
 const millis=Date.parse(value);
 if(!Number.isFinite(millis))return null;
 return String(millis)+":"+(match[1]??"").padEnd(6,"0").slice(3);
}
function validateClaim(raw:unknown,nowMs:number):ResearchJobV1{
 const row=record(raw),payload=record(row.input_payload);
 const jobId=uuid(row.job_id),receiptId=uuid(row.command_receipt_id);
 const caseId=uuid(row.resource_id),workspaceId=uuid(payload.workspace_id);
 if(row.command_type!==JOB_TYPE||row.job_type!==JOB_TYPE||
    uuid(payload.case_id)!==caseId||payload.operation!=="read_only_research")
   throw new TypeError("MIZIZI_WORKER_UNBOUND_JOB");
 const reopenEventId=payload.reopen_event_id===undefined?undefined:uuid(payload.reopen_event_id);
 if(reopenEventId&&payload.reason!==CHART_REASON)throw Error("MIZIZI_WORKER_REOPEN_SCOPE_DENIED");
 const expectedRevision=positive(payload.expected_case_revision);
 const attempt=positive(row.attempt_count),maxAttempts=positive(row.max_attempts);
 if(attempt>maxAttempts)throw new TypeError("MIZIZI_WORKER_ATTEMPT_OVERFLOW");
 const rawReason=typeof payload.reason==='string'?payload.reason:null;
 const publicPrefix='PUBLIC_CC0_RESEARCH: ';
 const publicSourceSearchApproved=rawReason?.startsWith(publicPrefix)===true;
 const researchQuestion=publicSourceSearchApproved?
   rawReason!.slice(publicPrefix.length):null;
 if(publicSourceSearchApproved&&(
    !researchQuestion||researchQuestion.trim()!==researchQuestion||
    researchQuestion.length<12||researchQuestion.length>500||
    /[\u0000-\u001f]/.test(researchQuestion)))
   throw new TypeError('MIZIZI_WORKER_UNSAFE_PUBLIC_RESEARCH_QUESTION');
 const leaseExpiresAt=row.lease_expires_at;
 if(typeof leaseExpiresAt!=="string"||exactLeaseInstant(leaseExpiresAt)===null||
    Date.parse(leaseExpiresAt)<=nowMs)
   throw new TypeError("MIZIZI_WORKER_STALE_LEASE");
 return Object.freeze({jobId,receiptId,caseId,workspaceId,expectedRevision,
   attempt,maxAttempts,leaseExpiresAt,
   researchQuestion,publicSourceSearchApproved,...(reopenEventId?{reopenEventId}:{})});
}
const CHART_REASON="Investigate receipt-bound chart recording identity.";
const CHART_WORKER=/^mizizi-chart:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const CHART_SHA=/^[a-f0-9]{64}$/;
const CHART_MIME:Readonly<Record<string,readonly string[]>>=Object.freeze({
 apple_ke:["text/html"],audiomack_ke:["text/html"],mdundo_ke:["text/html"],
 shazam_ke:["text/csv"],youtube_ke:["application/json","text/csv"],
});
const CHART_EXT:Readonly<Record<string,string>>={
 "text/html":"html","text/csv":"csv","application/json":"json",
};
/** Construct a private Storage-only reader from a trusted server client.
 * It accepts no URL, user-supplied bucket or arbitrary object path; the
 * leased coordinate is content addressed. A successful download is not
 * evidence until the worker verifies the actual bytes against the receipt.
 */
export function createChartOriginalStorageReaderV1(storage:Readonly<{
 from:(bucket:string)=>Readonly<{download:(key:string)=>PromiseLike<{
  data:Blob|null;error:unknown;
 }>}>
}>):ChartResearchScopeV1["readOriginal"]{
 if(typeof storage?.from!=="function")throw new TypeError("MIZIZI_CHART_STORAGE_REQUIRED");
 return async(position)=>{
  const p=position;
  if(!p||typeof p.source_key!=="string"||!Object.hasOwn(CHART_MIME,p.source_key)||
     typeof p.original_sha256!=="string"||!CHART_SHA.test(p.original_sha256)||
     !CHART_MIME[p.source_key].includes(p.original_content_type)||
     p.original_bucket!=="charts2-evidence-private-v1"||
     p.original_object_key!==p.source_key+"/"+p.original_sha256.slice(0,2)+"/"+
      p.original_sha256+"."+CHART_EXT[p.original_content_type]||
     !Number.isSafeInteger(p.original_byte_length)||p.original_byte_length<1||
     p.original_byte_length>4000000)
   throw new TypeError("MIZIZI_CHART_STORAGE_COORDINATE_DENIED");
  const response=await storage.from("charts2-evidence-private-v1").download(p.original_object_key);
  if(!response||response.error||!response.data||
     response.data.size!==p.original_byte_length||typeof response.data.arrayBuffer!=="function")
   throw new Error("MIZIZI_CHART_ORIGINAL_UNAVAILABLE");
  return new Uint8Array(await response.data.arrayBuffer());
 };
}
function boundedChartText(value:unknown,nullable:boolean):string|null{
 if(value===null&&nullable)return null;
 if(typeof value!=="string"||value.length<1||value.length>1000||
    !value.trim()||/[\u0000-\u001f\u007f]/.test(value))
  throw new TypeError("MIZIZI_CHART_CONTEXT_INVALID_OBSERVATION");
 return value;
}
function validateChartContext(raw:unknown,job:ResearchJobV1,nowMs:number):LeasedChartResearchContextV1{
 const c=record(raw);
 if(c.contract!=="mizizi.charts.research_context.v1"||
    uuid(c.jobId)!==job.jobId||uuid(c.receiptId)!==job.receiptId||
    uuid(c.caseId)!==job.caseId||uuid(c.workspaceId)!==job.workspaceId||
    c.expectedRevision!==job.expectedRevision||
    exactLeaseInstant(c.leaseExpiresAt)!==exactLeaseInstant(job.leaseExpiresAt)||
    Date.parse(job.leaseExpiresAt)<=nowMs||
    typeof c.membershipSha256!=="string"||!CHART_SHA.test(c.membershipSha256)||
    typeof c.observationSha256!=="string"||!CHART_SHA.test(c.observationSha256)||
    c.publicSourceSearchApproved!==false||c.externalModelProcessingAllowed!==false||
    !Array.isArray(c.positions)||c.positions.length<1||c.positions.length>5)
  throw new TypeError("MIZIZI_CHART_CONTEXT_UNBOUND");
 const sources=new Set<string>(),coordinates=new Set<string>();
 const positions=c.positions.map(rawPosition=>{
  const p=record(rawPosition);
  const source=p.source_key,receipt=uuid(p.receipt_id),sha=p.original_sha256;
  const rank=p.rank,mime=p.original_content_type,len=p.original_byte_length;
  if(typeof source!=="string"||!Object.hasOwn(CHART_MIME,source)||sources.has(source)||
     typeof sha!=="string"||!CHART_SHA.test(sha)||
     typeof rank!=="number"||!Number.isSafeInteger(rank)||rank<1||
     rank>(source==="shazam_ke"?200:100)||
     typeof mime!=="string"||!CHART_MIME[source].includes(mime)||
     typeof len!=="number"||!Number.isSafeInteger(len)||len<1||len>4000000||
     p.original_bucket!=="charts2-evidence-private-v1"||
     p.original_object_key!==source+"/"+sha.slice(0,2)+"/"+sha+"."+CHART_EXT[mime]||
     coordinates.has(receipt+":"+rank))
   throw new TypeError("MIZIZI_CHART_CONTEXT_INVALID_COORDINATE");
  sources.add(source);coordinates.add(receipt+":"+rank);
  return Object.freeze({source_key:source,receipt_id:receipt,original_sha256:sha,rank,
   title:boundedChartText(p.title,false)!,artist:boundedChartText(p.artist,true),
   provider_track_id:boundedChartText(p.provider_track_id,true),
   original_bucket:"charts2-evidence-private-v1" as const,
   original_object_key:p.original_object_key as string,original_byte_length:len,
   original_content_type:mime});
 });
 return Object.freeze({contract:"mizizi.charts.research_context.v1",
  jobId:job.jobId,receiptId:job.receiptId,caseId:job.caseId,workspaceId:job.workspaceId,
  expectedRevision:job.expectedRevision,leaseExpiresAt:job.leaseExpiresAt,
  membershipSha256:c.membershipSha256,observationSha256:c.observationSha256,
  positions:Object.freeze(positions),publicSourceSearchApproved:false,
  externalModelProcessingAllowed:false});
}
async function readChartContext(rpc:WorkerRpc,job:ResearchJobV1,workerId:string,nowMs:number){
 return validateChartContext(confirmed(await rpc("mizizi_read_leased_chart_research_context_v2",{
  p_job_id:job.jobId,p_worker_id:workerId
 }),"CHART_CONTEXT"),job,nowMs);
}
const SOURCE_SHA256=/^[a-f0-9]{64}$/i;
const SOURCE_USE=new Set(["first_party","documented_consent","documented_contract","open_license"]);
function boundedSourceRef(value:unknown):boolean{
 return typeof value==="string"&&value.trim()===value&&value.length>=8&&value.length<=512&&
   !/[\u0000-\u001f]/.test(value);
}
/** Fail closed on missing source rights, unknown lineage, revocation or drift.
 * This validates a trusted verifier's receipt shape, not source independence
 * or the underlying legal permission: those remain external authorities. */
async function assertVerifiedSourceAuthority(
 job:ResearchJobV1,refs:readonly string[],verifySources:ResearchSourceVerifierV1|undefined,
 nowMs:number,
):Promise<void>{
 if(typeof verifySources!=="function")
   throw new TypeError("MIZIZI_WORKER_SOURCE_VERIFIER_REQUIRED");
 const records=await verifySources(job,Object.freeze([...refs]));
 if(!Array.isArray(records)||records.length!==refs.length)
   throw new TypeError("MIZIZI_WORKER_SOURCE_AUTHORITY_UNCONFIRMED");
 const received=new Set<string>();
 for(const raw of records){
   const source=record(raw);
   const id=uuid(source.sourceId);
   const observedMs=Date.parse(String(source.observedAt));
   const validUntilMs=source.validUntil===null?null:Date.parse(String(source.validUntil));
   if(!refs.includes(id)||received.has(id)||
      uuid(source.caseId)!==job.caseId||uuid(source.workspaceId)!==job.workspaceId||
      !SOURCE_USE.has(String(source.sourceUseBasis))||
      source.privateResearchAllowed!==true||
      !boundedSourceRef(source.permissionAuthorityRef)||
      !boundedSourceRef(source.sourceOriginRef)||
      !boundedSourceRef(source.lineageKey)||
      typeof source.sourcePayloadFingerprint!=="string"||
      !SOURCE_SHA256.test(source.sourcePayloadFingerprint)||
      !Number.isFinite(observedMs)||observedMs>nowMs||
      (validUntilMs!==null&&(!Number.isFinite(validUntilMs)||validUntilMs<=nowMs))||
      source.revokedAt!==null)
     throw new TypeError("MIZIZI_WORKER_SOURCE_PROVENANCE_UNVERIFIED");
   received.add(id);
 }
}
async function validatedResult(
 value:unknown,job:ResearchJobV1,verifySources:ResearchSourceVerifierV1|undefined,
 nowMs:number,allowDeskContinuation=false,
):Promise<Readonly<Record<string,unknown>>>{
 const result=record(value);
 if(result.contract!=="mizizi.read_only_research_result.v1"||
    uuid(result.caseId)!==job.caseId||
    !["insufficient_evidence","evidence_recorded"].includes(String(result.status))||
    !Array.isArray(result.sourceReferences)||result.sourceReferences.length>20||
    result.sourceReferences.some((s:unknown)=>typeof s!=="string"||!UUID.test(s))||
    (result.status==="evidence_recorded"&&result.sourceReferences.length===0))
   throw new TypeError("MIZIZI_WORKER_UNVERIFIED_RESEARCH_RESULT");
 // Result fields must remain bounded and never forward a researcher's
 // arbitrary payload or source notes. A bare UUID is NOT source authority.
 const sourceReferences=(result.sourceReferences as string[]).map(s=>s.toLowerCase());
 if(new Set(sourceReferences).size!==sourceReferences.length||
    (result.status==="insufficient_evidence"&&sourceReferences.length!==0))
   throw new TypeError("MIZIZI_WORKER_UNVERIFIED_RESEARCH_RESULT");
 let investigation:ReadOnlyResearchResultV1["investigation"];
 if(result.investigation!==undefined){
  const i=record(result.investigation);
  if(!allowDeskContinuation||!job.chartContext||
   !["continue","deferred","paused","concluded"].includes(String(i.disposition))||
   !Number.isSafeInteger(i.totalPasses)||Number(i.totalPasses)<0||Number(i.totalPasses)>10000||
   !Number.isSafeInteger(i.sourceReferenceCount)||Number(i.sourceReferenceCount)<sourceReferences.length||
   Number(i.sourceReferenceCount)>300000||sourceReferences.length!==Math.min(20,Number(i.sourceReferenceCount))||
   (i.totalPasses===0?i.lastFingerprint!==null:typeof i.lastFingerprint!=="string"||!CHART_SHA.test(i.lastFingerprint))||
   (i.disposition==="continue"&&(job.attempt>=job.maxAttempts||i.totalPasses===0)))
   throw new TypeError("MIZIZI_WORKER_UNVERIFIED_INVESTIGATION_POINTER");
  investigation={disposition:i.disposition as NonNullable<ReadOnlyResearchResultV1["investigation"]>["disposition"],
   totalPasses:Number(i.totalPasses),lastFingerprint:i.lastFingerprint as string|null,
   sourceReferenceCount:Number(i.sourceReferenceCount)};
 }
 const safe={contract:result.contract,caseId:job.caseId,status:result.status,
   sourceReferences,...(investigation?{investigation}:{})};
 if(new TextEncoder().encode(JSON.stringify(safe)).length>8192)
   throw new TypeError("MIZIZI_WORKER_RESULT_TOO_LARGE");
 if(result.status==="evidence_recorded"){
   await assertVerifiedSourceAuthority(job,sourceReferences,verifySources,nowMs);
 }
 return Object.freeze(safe);
}
/** A job attempt is not an investigation budget. Distinguish conditions
 * that may clear with time from broken evidence/authority, which must stop.
 * Case-level immutable research passes remain available to a separately
 * authorized follow-on job even after a terminal job.
 */
export function researchRetryDecisionV1(
 error:unknown,attempt:number,baseDelaySeconds=60,
):Readonly<{retryable:boolean;delaySeconds:number;category:string}>{
 const raw=error instanceof Error?error.message:"";
 const retryable=new Set([
  "MIZIZI_WIKIDATA_UNREACHABLE",
  "MIZIZI_WIKIDATA_RATE_LIMITED",
  "MIZIZI_WIKIDATA_MAXLAG_DEFERRED",
  "MIZIZI_ANALYST_TRANSPORT_UNCONFIRMED",
  "MIZIZI_ANALYST_UPSTREAM_UNAVAILABLE",
  "MIZIZI_DESK_BATCH_PENDING"
 ]).has(raw);
 const category=/^MIZIZI_[A-Z0-9_]{3,100}$/.test(raw)?
  raw:"MIZIZI_RESEARCH_UNCLASSIFIED";
 const safeAttempt=Number.isSafeInteger(attempt)&&attempt>0?Math.min(attempt,16):1;
 const delaySeconds=raw==="MIZIZI_DESK_BATCH_PENDING"?Math.min(3600,Math.max(60,baseDelaySeconds)*Math.pow(2,safeAttempt-1)):
  Math.min(3600,Math.max(1,baseDelaySeconds)*
  Math.pow(2,safeAttempt-1));
 return Object.freeze({retryable,delaySeconds,category});
}
/**
 * One bounded recover/claim/handle cycle. The SQL functions remain the sole
 * lease, retry and dead-letter authority. A completion RPC timeout is
 * indeterminate and MUST NOT trigger a contradictory fail request.
 */
export async function runResearchWorkerCycleV1(input:Readonly<{
 rpc:WorkerRpc;research:ResearchJobHandlerV1;workerId:string;
 verifySources?:ResearchSourceVerifierV1;
 chartScope?:ChartResearchScopeV1;
 allowDeskContinuation?:boolean;
 limit?:number;leaseSeconds?:number;retryDelaySeconds?:number;now?:()=>number;
}>):Promise<WorkerCycleResultV1>{
 const {rpc,research,workerId}=input||{} as typeof input;
 const limit=input?.limit??1,leaseSeconds=input?.leaseSeconds??300;
 const retryDelay=input?.retryDelaySeconds??60;
 const now=input?.now??Date.now;
 if(typeof rpc!=="function"||typeof research!=="function"||typeof now!=="function"||
    typeof workerId!=="string"||!WORKER.test(workerId)||
    !Number.isInteger(limit)||limit<1||limit>10||
    !Number.isInteger(leaseSeconds)||leaseSeconds<30||leaseSeconds>3600||
    !Number.isInteger(retryDelay)||retryDelay<1||retryDelay>3600)
   throw new TypeError("MIZIZI_WORKER_INVALID_CONFIG");
 const scope=input?.chartScope;
 let exact:Record<string,unknown>|null=null;
 if(scope!==undefined){
   if(!scope||typeof scope.preflight!=="function"||typeof scope.readOriginal!=="function"||
      typeof scope.registryClient?.from!=="function"||
      (scope.ownerAttestationReadback!==undefined&&typeof scope.ownerAttestationReadback!=="boolean")||
      limit!==1||!CHART_WORKER.test(workerId))
    throw new TypeError("MIZIZI_CHART_WORKER_INVALID_SCOPE");
   exact={p_job_id:uuid(scope.jobId),p_case_id:uuid(scope.caseId),
    p_workspace_id:uuid(scope.workspaceId),p_expected_revision:positive(scope.expectedRevision)};
   // Model/credential/source preflight is supplied by the trusted runtime.
   // An absent or false preflight must not lease or recover anything.
   if(await scope.preflight()!==true)throw new Error("MIZIZI_CHART_WORKER_PREFLIGHT_DENIED");
 }
 const recovered=confirmed(await rpc(exact?"mizizi_recover_expired_chart_research_job_v1":
   "mizizi_recover_expired_case_research_jobs_v1",exact?
   {...exact,p_retry_delay_seconds:retryDelay}:{p_limit:100,p_retry_delay_seconds:retryDelay}
 ),"RECOVERY");
 if(typeof recovered!=="number"||!Number.isSafeInteger(recovered)||recovered<0||recovered>(exact?1:100))
   throw new TypeError("MIZIZI_WORKER_UNTRUSTED_RECOVERY_RECEIPT");
 const raw=confirmed(await rpc(exact?"mizizi_claim_exact_chart_research_job_v2":
   "mizizi_claim_case_research_jobs_v1",exact?
   {...exact,p_worker_id:workerId,p_lease_seconds:leaseSeconds}:
   {p_worker_id:workerId,p_limit:limit,p_lease_seconds:leaseSeconds}
 ),"CLAIM");
 if(!Array.isArray(raw)||raw.length>limit)
   throw new TypeError("MIZIZI_WORKER_UNTRUSTED_CLAIM_SET");
 const jobs=raw.map(row=>{
   const job=validateClaim(row,now());
   if(exact&&(job.jobId!==exact.p_job_id||job.caseId!==exact.p_case_id||
     job.workspaceId!==exact.p_workspace_id||job.expectedRevision!==exact.p_expected_revision||
     job.publicSourceSearchApproved||
     record(record(row).input_payload).reason!==CHART_REASON))
    throw new TypeError("MIZIZI_CHART_WORKER_UNBOUND_CLAIM");
   return job;
 });
 if(new Set(jobs.map(j=>j.jobId)).size!==jobs.length)
   throw new TypeError("MIZIZI_WORKER_DUPLICATE_LEASE");
 let succeeded=0,failed=0,continued=0;
 for(const leased of jobs){
   // Context failures are outside the handler's failure-receipt path: a
   // mismatched or stale lease is not authority to mutate another job.
   let job:ResearchJobV1=exact?Object.freeze({...leased,
     chartContext:await readChartContext(rpc,leased,workerId,now())}):leased;
   // Re-read each exact original before any source reader, model or pass
   // handler runs. A missing/mismatched object is an authority failure, not
   // a negative research finding. Do not expose its bytes in receipts/logs.
   if(scope&&job.chartContext){
     for(const position of job.chartContext.positions){
       if(now()>=Date.parse(job.leaseExpiresAt))
         throw new Error("MIZIZI_CHART_WORKER_LEASE_EXPIRED_BEFORE_ORIGINAL");
       let bytes:Uint8Array;
       try{bytes=await scope.readOriginal(position);}
       catch{throw new Error("MIZIZI_CHART_ORIGINAL_UNAVAILABLE");}
       try{await verifyCharts2OriginalBytesV1(position,bytes);}
       catch{throw new Error("MIZIZI_CHART_ORIGINAL_BYTES_MISMATCH");}
     }
     const fresh=await readChartContext(rpc,job,workerId,now());
     if(JSON.stringify(fresh)!==JSON.stringify(job.chartContext))
       throw new Error("MIZIZI_CHART_WORKER_CONTEXT_CHANGED_BEFORE_RESEARCH");
     const positions=job.chartContext.positions.map(p=>({
       source_key:p.source_key,receipt_id:p.receipt_id,rank:p.rank,
       original_sha256:p.original_sha256,title:p.title,artist:p.artist,
       provider_track_id:p.provider_track_id,
     }));
     let discovery;
     try{discovery=await readCharts2RegistryDiscoveryV1(scope.registryClient,positions,scope.registryCatalogueCohort);}
     catch{throw new Error("MIZIZI_CHART_REGISTRY_DISCOVERY_UNCONFIRMED");}
     const afterDiscovery=await readChartContext(rpc,job,workerId,now());
     if(JSON.stringify(afterDiscovery)!==JSON.stringify(job.chartContext))
       throw new Error("MIZIZI_CHART_WORKER_CONTEXT_CHANGED_AFTER_REGISTRY");
     job=Object.freeze({...job,chartRegistryDiscovery:Object.freeze(discovery)});
     if(scope.ownerAttestationReadback===true){
       // The service yields only a bound owner-attested NOTE POINTER. No text,
       // locator, source verification, model consent or publication authority.
       const noteScope={jobId:job.jobId,caseId:job.caseId,workspaceId:job.workspaceId,
         expectedRevision:job.expectedRevision,workerId,leaseExpiresAt:job.leaseExpiresAt};
       const note=await readDeskOwnerAttestationV1(rpc,noteScope,{
         membershipSha256:job.chartContext.membershipSha256,
         observationSha256:job.chartContext.observationSha256},now);
       const afterNote=await readChartContext(rpc,job,workerId,now());
       if(JSON.stringify(afterNote)!==JSON.stringify(job.chartContext))
         throw new Error("MIZIZI_CHART_WORKER_CONTEXT_CHANGED_AFTER_OWNER_NOTE");
       if(note)job=Object.freeze({...job,chartOwnerAttestation:note});
     }
   }
   let researchResult:Readonly<Record<string,unknown>>;
   try{
     researchResult=await validatedResult(await research(job),job,input.verifySources,now(),input.allowDeskContinuation===true);
   }catch(error){
     // Server logs only: bounded internal error codes, never source excerpts,
     // credentials, untrusted model text or full exception messages.
     const decision=researchRetryDecisionV1(error,job.attempt,retryDelay);
     console.error("MIZIZI_AUTHENTIC_WORKER_FAILURE_CODE="+decision.category);
     const failedReceipt=record(confirmed(await rpc("mizizi_fail_case_research_job_v1",{
       p_job_id:job.jobId,p_worker_id:workerId,
       // Preserve only the bounded, numeric native HTTP failure diagnostic.
       // Do not persist provider bodies, headers, URLs or arbitrary errors.
       p_error:/^MIZIZI_DESK_NATIVE_SOURCE_UNAVAILABLE_HTTP_[1-5][0-9]{2}$/.test(decision.category)?
        decision.category:error instanceof Error?error.name:"Research handler failed",
       p_retryable:decision.retryable,p_retry_delay_seconds:decision.delaySeconds,
     }),"FAIL"));
     if(uuid(failedReceipt.job_id)!==job.jobId||uuid(failedReceipt.case_id)!==job.caseId||
       !uuid(failedReceipt.outbox_event_id)||
       !["retry_wait","dead_letter"].includes(String(failedReceipt.job_status))||
       (failedReceipt.job_status==="retry_wait"&&failedReceipt.command_receipt_status!=="accepted")||
       (failedReceipt.job_status==="dead_letter"&&failedReceipt.command_receipt_status!=="failed"))
       throw new TypeError("MIZIZI_WORKER_UNTRUSTED_FAILURE_RECEIPT");
     failed++;
     continue;
   }
   if(now()>=Date.parse(job.leaseExpiresAt))
     throw new Error("MIZIZI_WORKER_LEASE_EXPIRED_BEFORE_COMPLETION");
   if(exact){
     const fresh=await readChartContext(rpc,job,workerId,now());
     if(JSON.stringify(fresh)!==JSON.stringify(job.chartContext))
      throw new Error("MIZIZI_CHART_WORKER_CONTEXT_CHANGED_BEFORE_COMPLETION");
   }
   // Ambiguous yield is never followed by a contradictory fail/completion.
   const pointer=researchResult.investigation as ReadOnlyResearchResultV1["investigation"];
   if(pointer?.disposition==="continue"){
     const scope={jobId:job.jobId,caseId:job.caseId,workspaceId:job.workspaceId,
      expectedRevision:job.expectedRevision,workerId,leaseExpiresAt:job.leaseExpiresAt};
     const receipt=record(confirmed(await rpc("mizizi_continue_desk_research_job_v1",{
      p_scope:scope,p_fingerprint:pointer.lastFingerprint
     }),"CONTINUATION"));
     if(uuid(receipt.job_id)!==job.jobId||uuid(receipt.case_id)!==job.caseId||
      uuid(receipt.command_receipt_id)!==job.receiptId||receipt.job_status!=="retry_wait"||
      receipt.pass_fingerprint!==pointer.lastFingerprint||receipt.ordinal!==pointer.totalPasses)
       throw new TypeError("MIZIZI_WORKER_UNTRUSTED_CONTINUATION_RECEIPT");
     continued++;
     continue;
   }
   // Never call fail if completion may already have committed.
   const receipt=record(confirmed(await rpc("mizizi_complete_case_research_job_v1",{
     p_job_id:job.jobId,p_worker_id:workerId,p_result:researchResult,
   }),"COMPLETION"));
   if(uuid(receipt.job_id)!==job.jobId||uuid(receipt.case_id)!==job.caseId||
      uuid(receipt.command_receipt_id)!==job.receiptId||
      receipt.job_status!=="succeeded"||!uuid(receipt.success_event_id))
     throw new TypeError("MIZIZI_WORKER_UNTRUSTED_COMPLETION_RECEIPT");
   succeeded++;
 }
 return Object.freeze({contract:RESEARCH_WORKER_CYCLE_CONTRACT,
   recovered,claimed:jobs.length,succeeded,failed,...(input.allowDeskContinuation===true?{continued}:{})});
}
