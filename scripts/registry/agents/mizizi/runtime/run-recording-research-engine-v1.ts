/** Complete authorized Recording batch. Actual service-role transport owns job
 * lifecycle; separate JIT DB identity owns bounded private research reads/writes.
 * Run locally against isolated Docker or on an explicitly authorized server. */
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { summarizeRecordingResearchCoverageV1, hasReusableProviderEvidenceV1, registrySatisfiedDimensionsV1 } from "./recording-research-coverage-v1";
import { createRegistryPool } from "../../../phase1-db";
import { runResearchWorkerCycleV1, type ResearchJobV1, type VerifiedRecordingResearchSourceV1, type WorkerRpc } from "./research-worker-cycle-v1";
import { obj, sha, parsePolicy, RESEARCH_PROVIDERS, researchApple,researchSpotify,researchMusicBrainz,researchWeb,
 type Candidate,type RecordingResearchPolicy,type ResearchSubject,type ResearchIO,type Provider } from "./recording-research-sources-v1";

type Query=(sql:string,params:readonly unknown[])=>Promise<{rows:Record<string,unknown>[];rowCount:number|null}>;
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const statusOf=(x:unknown)=>obj(x).status;
const list=(v:unknown)=>Array.isArray(v)?v.map(obj):[];
const one=(x:Awaited<ReturnType<Query>>)=>{if(x.rowCount!==1||x.rows.length!==1)throw new Error("MIZIZI_RESEARCH_EXPECTED_RECEIPT");return obj(x.rows[0].result);};
const scalar=(x:Awaited<ReturnType<Query>>)=>{if(x.rowCount!==1||x.rows.length!==1)throw new Error("MIZIZI_RESEARCH_EXPECTED_RECEIPT");return x.rows[0].result;};
const READ="select mizizi_private.read_recording_research_job_v1($1::uuid,$2::text) as result";
const WRITE="select mizizi_private.record_recording_research_observation_v1($1::uuid,$2::text,$3::text,$4::text,$5::text,$6::text,$7::jsonb,$8::text) as result";
const ATTEMPT="select mizizi_private.record_recording_research_source_attempt_v1($1::uuid,$2::text,$3::text,$4::text,$5::int,$6::int)";
const RESERVE="select mizizi_private.reserve_recording_research_requests_v1($1::uuid,$2::text,$3::int) as result";
const VERIFY="select mizizi_private.verify_recording_research_sources_v1($1::uuid,$2::text,$3::uuid[]) as result";
const ADMIT="select mizizi_private.admit_chart_recording_research_batch_v1($1::int,$2::text) as result";
const REPORT="select mizizi_private.read_recording_research_batch_results_v1($1::uuid[]) as result";
const QUESTIONS=["isrc","releaseTitle","releaseDate","releaseType","durationMs","label","credit","distributor","context","artworkAvailable","previewAvailable","destinationAvailable"];

const FIELD_DIMENSIONS:Record<string,string>={title:"identity",artist:"identity",context:"identity",
 isrc:"isrc",releaseTitle:"release",releaseDate:"release",releaseType:"release",label:"release",distributor:"release",
 releaseUpc:"release",trackNumber:"release",discNumber:"release",releaseDetailsChecked:"release",
 durationMs:"duration",artworkAvailable:"artwork",artworkRef:"artwork",credit:"credits",composer:"credits",lyricist:"credits",producer:"credits",performer:"credits",creditsChecked:"credits",
 previewAvailable:"preview",previewRef:"preview",destinationAvailable:"destination"};

export function createRecordingResearchHandler(input:{query:Query;workerId:string;policy:RecordingResearchPolicy;env:NodeJS.ProcessEnv;
 adapters?:Partial<Record<Provider,(s:ResearchSubject,io:ResearchIO)=>Promise<Candidate[]>>>}){
 const {query,workerId,policy,env}=input,policySha=sha(policy);
 // A rate-limit/service-unavailable response stops further MusicBrainz calls in this batch.
 let musicbrainzUnavailable=false;
 const read=async(job:ResearchJobV1)=>{
  const r=one(await query(READ,[job.jobId,workerId]));
  if(r.jobId!==job.jobId||r.caseId!==job.caseId||r.workspaceId!==job.workspaceId||r.caseRevision!==job.expectedRevision||r.policySha!==policySha
    ||typeof r.title!=="string"||typeof r.artist!=="string"||!Array.isArray(r.leads)||!Array.isArray(r.assertions)||!Array.isArray(r.retained))
   throw new Error("MIZIZI_RESEARCH_UNBOUND_SUBJECT");
  return r;
 };
 return {
  async research(job:ResearchJobV1){
   const r=await read(job);
   const dimensions=r.grantDimensions==null?null:r.grantDimensions;
   if(dimensions!==null&&(!Array.isArray(dimensions)||!dimensions.includes("identity")||
     dimensions.some(d=>typeof d!=="string"||!["identity","isrc","registry","release","duration","artwork","credits","preview","destination"].includes(d))))
     throw new Error("MIZIZI_RESEARCH_INVALID_GRANT_DIMENSIONS");
   const reconciled=obj(r.registryKnowledge);
   const satisfied=registrySatisfiedDimensionsV1(reconciled,r);
   const internallyComplete=dimensions!==null&&dimensions.every(d=>satisfied.has(d as string));
   const permits=(field:string)=>dimensions===null||dimensions.includes(FIELD_DIMENSIONS[field]);
   const subject:ResearchSubject={title:String(r.title),artist:String(r.artist),
    ...(dimensions===null?{}:{dimensions:dimensions as string[]}),
    leads:list(r.leads).map(x=>({provider:String(x.provider),objectId:String(x.objectId)})),
    assertions:list(r.assertions).map(x=>({field:String(x.field),value:x.value}))};
   const known=new Set<string>(Object.keys(obj(r.registry)).filter(k=>obj(r.registry)[k]!=null));
   const observed=new Map<string,Set<string>>();
   const remember=(k:string,v:unknown)=>{if(v==null)return;const values=observed.get(k)??new Set<string>();values.add(String(v).trim().toLowerCase());observed.set(k,values);};
   for(const [k,v] of Object.entries(obj(r.registry)))remember(k,v);
   const aliases:Record<string,string>={duration_ms:"durationMs",release_title:"releaseTitle",release_date:"releaseDate",credits:"credit",artist_display:"artist"};
   for(const a of subject.assertions)if(a.value!=null){const k=aliases[a.field]??a.field;known.add(k);remember(k,a.value);}
   const retained=list(r.retained),sourceRefs=new Set<string>();
   let isrc=typeof obj(r.registry).isrc==="string"?String(obj(r.registry).isrc):undefined;
   for(const previous of retained){
    if(typeof previous.evidenceId!=="string"||!UUID.test(previous.evidenceId))throw new Error("MIZIZI_RESEARCH_BAD_RECEIPT");
    sourceRefs.add(previous.evidenceId);
    if(previous.standing==="candidate"){
     for(const [k,v] of Object.entries(obj(previous.fields))){known.add(k);remember(k,v);}
     if(typeof obj(previous.fields).isrc==="string")isrc=String(obj(previous.fields).isrc);
    }
   }
   let reserved=typeof r.requestsReserved==="number"?r.requestsReserved:0;
   const adapters={apple_music:(s:ResearchSubject,io:ResearchIO)=>researchApple(s,io,env),
    spotify:(s:ResearchSubject,io:ResearchIO)=>researchSpotify(s,io,env),
    musicbrainz:(s:ResearchSubject,io:ResearchIO)=>researchMusicBrainz(s,io,policy,isrc),
    web:async(s:ResearchSubject,io:ResearchIO)=>researchWeb(s,io,policy,Math.min(7,20-reserved),env),
    ...input.adapters};
   const existing=obj(r.sourceAttempts);
   let failure=false;
   for(const provider of RESEARCH_PROVIDERS){
    const allowed=policy.sources[provider];
    if(!allowed){await query(ATTEMPT,[job.jobId,workerId,provider,"not_authorized",0,0]);continue;}
    if(["observed","no_evidence","unavailable"].includes(String(statusOf(existing[provider]))))continue;
    if(internallyComplete){
     await query(ATTEMPT,[job.jobId,workerId,provider,"registry_satisfied",0,0]);continue;
    }
    // A prior internal satisfaction receipt is revalidated against today's
    // Registry state before suppressing a request.

    // Retry reuses current persisted source evidence; a completed source with
    // no observations also stays completed, rather than repeating network I/O.
    if(hasReusableProviderEvidenceV1(provider,dimensions as string[]|null,retained)){
     await query(ATTEMPT,[job.jobId,workerId,provider,"observed",0,retained.filter(x=>x.provider===provider).length]);continue;
    }
    // A previous attempted web investigation may have consumed the remainder
    // of its bounded budget. Close that source as unavailable without another
    // reservation, fabricated finding, or reset of its request journal.
    const prior=obj(existing[provider]);
    if(provider==="web"&&prior.status==="failed"&&typeof prior.actualRequests==="number"
      &&Number.isInteger(prior.actualRequests)&&prior.actualRequests>0
      &&typeof reserved==="number"&&Number.isInteger(reserved)&&reserved>(policy.webMode==="direct_v1"||policy.webMode==="brave_v1"?19:13)&&reserved<=20){
     console.error("MIZIZI_RECORDING_WEB_BUDGET_EXHAUSTED");
     await query(ATTEMPT,[job.jobId,workerId,provider,"unavailable",0,0]);continue;
    }
    if(provider==="musicbrainz"&&musicbrainzUnavailable){
     await query(ATTEMPT,[job.jobId,workerId,provider,"unavailable",0,0]);continue;
    }
    let actual=0;
    const io:ResearchIO=async(units,task)=>{
     if(Date.now()+15000>=Date.parse(job.leaseExpiresAt))throw new Error("MIZIZI_RESEARCH_LEASE_EXPIRED");
     if(env.MIZIZI_RESEARCH_RETAINED_ONLY==="1")throw new Error("MIZIZI_RESEARCH_RETAINED_ONLY_NETWORK_DENIED");
     const result=scalar(await query(RESERVE,[job.jobId,workerId,units]));
     if(typeof result!=="number"||result<units||result>20)throw new Error("MIZIZI_RESEARCH_BUDGET_UNCONFIRMED");
     reserved=result;
     actual+=units;
     return task();
    };
    try{
     let candidates:Candidate[];
     try{candidates=await adapters[provider](subject,io);}
     catch(error){
      const code=error instanceof Error?error.message:"";
      // Report confirmed provider unavailability, not fictional absence of facts.
      // Do not downgrade budget, identity or evidence-write failures.
      if(provider==="musicbrainz"&&actual>0&&/^MIZIZI_SOURCE_HTTP_(429|503)$/.test(code)){
       musicbrainzUnavailable=true;
       await query(ATTEMPT,[job.jobId,workerId,provider,"unavailable",actual,0]);
       continue;
      }
      if(provider==="web"&&code==="MIZIZI_WEB_SOURCE_UNAVAILABLE"){
       await query(ATTEMPT,[job.jobId,workerId,provider,"unavailable",actual,0]);
       continue;
      }
      throw error;
     }
     if(candidates.length>12||sourceRefs.size+candidates.length>20)throw new Error("MIZIZI_RESEARCH_FINDINGS_LIMIT");
     await query("begin",[]);
     try{
      for(const candidate of candidates){
       const original={...candidate,fields:Object.fromEntries(Object.entries(candidate.fields).filter(([key])=>permits(key)))};
       if(!Object.keys(original.fields).length)continue;
       // Title/artist equality is only a lead. Preserve competing ISRCs or
       // materially different durations rather than treating them as identity.
       const conflict=Object.entries(original.fields).some(([k,v])=>{
        const prior=observed.get(k);if(!prior?.size)return false;
        if(k==="isrc")return !prior.has(String(v).trim().toLowerCase());
        if(k==="durationMs")return [...prior].every(p=>Number.isFinite(Number(p))&&Math.abs(Number(p)-Number(v))>2000);
        return false;
       });
       const c=conflict?{...original,standing:"conflict" as const}:original;
       if(c.provider!==provider)throw new Error("MIZIZI_RESEARCH_PROVIDER_DRIFT");
       const evidenceId=scalar(await query(WRITE,[job.jobId,workerId,c.provider,c.objectId,c.sourceRef,c.payloadSha,JSON.stringify(c.fields),c.standing]));
       if(typeof evidenceId!=="string"||!UUID.test(evidenceId))throw new Error("MIZIZI_RESEARCH_WRITE_UNCONFIRMED");
       sourceRefs.add(evidenceId);
       if(c.standing==="candidate"){
        for(const [k,v] of Object.entries(c.fields)){known.add(k);remember(k,v);}
        if(typeof c.fields.isrc==="string")isrc=c.fields.isrc;
       }
      }
      await query(ATTEMPT,[job.jobId,workerId,provider,candidates.length?"observed":"no_evidence",actual,candidates.length]);
      await query("commit",[]);
     }catch(error){await query("rollback",[]).catch(()=>{});throw error;}
    }catch(error){
     // Configuration errors are not fabricated source absence.
     // Completion is withheld while an authorized source failed. Lease retry
     // resumes from persisted source outcomes and consumed request budget.
     const code=error instanceof Error&&/^MIZIZI_[A-Z0-9_]+$/.test(error.message)?error.message:"UNCONFIRMED";
     console.error("MIZIZI_RECORDING_SOURCE_FAILURE "+provider+" "+code);
     await query(ATTEMPT,[job.jobId,workerId,provider,"failed",actual,0]);
     failure=true;
    }
   }
   if(failure)throw new Error("MIZIZI_RESEARCH_SOURCE_FAILED");
   const admission=internallyComplete||dimensions!==null&&!(dimensions as string[]).includes("isrc")?{status:"deferred" as const}:policy.isrcEvidenceRules
    ? one(await query("select mizizi_private.admit_recording_isrc_knowledge_v2($1::uuid,$2::text,$3::text) as result",
      [job.jobId,workerId,JSON.stringify(policy)]))
    : one(await query("select mizizi_private.admit_recording_isrc_knowledge_v1($1::uuid,$2::text) as result",[job.jobId,workerId]));
   if(admission.status!=="admitted"&&admission.status!=="deferred")throw new Error("MIZIZI_ISRC_ADMISSION_UNCONFIRMED");
   let admissionDecisionId:string|undefined;
   if(admission.status==="admitted"){
    if(typeof admission.decisionId!=="string"||!UUID.test(admission.decisionId)||!Array.isArray(admission.evidenceIds)
      ||admission.evidenceIds.length<2||admission.evidenceIds.some(x=>typeof x!=="string"||!UUID.test(x)))
      throw new Error("MIZIZI_ISRC_ADMISSION_UNCONFIRMED");
    admissionDecisionId=admission.decisionId;
    for(const id of admission.evidenceIds)sourceRefs.add(String(id));
   }

   return {contract:"mizizi.read_only_research_result.v1" as const,caseId:job.caseId,
    status:sourceRefs.size?"evidence_recorded" as const:"insufficient_evidence" as const,sourceReferences:[...sourceRefs],
    ...(admissionDecisionId?{admissionDecisionId}:{})};
  },
  async verifySources(job:ResearchJobV1,refs:readonly string[]):Promise<readonly VerifiedRecordingResearchSourceV1[]>{
   await read(job);
   const result=await query(VERIFY,[job.jobId,workerId,refs]);
   return result.rows.map(x=>obj(x.result) as VerifiedRecordingResearchSourceV1);
  }
 };
}

type BatchInput={query:Query;rpc:WorkerRpc;policy:RecordingResearchPolicy;env:NodeJS.ProcessEnv;limit:number;workerId:string;
 adapters?:Parameters<typeof createRecordingResearchHandler>[0]["adapters"]};
export async function runRecordingResearchBatch(input:BatchInput){
 const {query,policy,limit}=input;
 if(!Number.isInteger(limit)||limit<1||limit>100)throw new Error("MIZIZI_RESEARCH_INVALID_LIMIT");
 const admission=await query(ADMIT,[limit,sha(policy)]);
 return runAdmittedRecordingResearchBatch(input,admission.rows.map(x=>obj(x.result)));
}
/** Admin execution consumes the exact persisted cohort, never a second latest-chart admission. */
export async function runAdmittedRecordingResearchBatch(input:BatchInput,cohort:Record<string,unknown>[],deadlineMs=Infinity){
 const {query,rpc,limit,workerId}=input;
 if(!Number.isInteger(limit)||limit<1||limit>100)throw new Error("MIZIZI_RESEARCH_INVALID_LIMIT");
 if(cohort.length!==limit||new Set(cohort.map(x=>x.recordingId)).size!==limit||new Set(cohort.map(x=>x.rankingSha256)).size!==1||new Set(cohort.map(x=>x.editionId)).size!==1)
  throw new Error("MIZIZI_RESEARCH_COHORT_UNCONFIRMED");
 const jobs=cohort.filter(x=>typeof x.jobId==="string"&&UUID.test(x.jobId)).map(x=>String(x.jobId));
 if(new Set(jobs).size!==jobs.length)throw new Error("MIZIZI_RESEARCH_DUPLICATE_JOB");
 if(!jobs.length)return {cohort,results:[],workerCycles:0};
 const scoped:WorkerRpc=(fn,args)=>{
  const name=fn==="mizizi_claim_case_research_jobs_v1"?"mizizi_claim_recording_research_jobs_v1":
   fn==="mizizi_recover_expired_case_research_jobs_v1"?"mizizi_recover_recording_research_jobs_v1":
   fn==="mizizi_complete_case_research_job_v1"?"mizizi_complete_recording_research_job_v1":fn;
  return rpc(name,name===fn||name==="mizizi_complete_recording_research_job_v1"?args:{...args,p_job_ids:jobs});
 };
 const handler=createRecordingResearchHandler(input);
 let workerCycles=0;
 for(let i=0;i<jobs.length;i++){
  // A 600-second lease plus margin must fit before the JIT window closes.
  if(Date.now()+660_000>=deadlineMs)break;
  const receipt=await runResearchWorkerCycleV1({rpc:scoped,...handler,workerId,limit:1,leaseSeconds:600,retryDelaySeconds:60});
  if(receipt.claimed===0)break;
  workerCycles++;
  console.error("MIZIZI_RECORDING_WORKER_CYCLE="+workerCycles+"/"+jobs.length);
 }
 const result=await query(REPORT,[jobs]);
 return {cohort,results:result.rows.map(x=>{
  const r=obj(x.result),aliases:Record<string,string>={duration_ms:"durationMs",release_title:"releaseTitle",release_date:"releaseDate",credits:"credit",artist_display:"artist"};
  const known=new Set(Object.keys(obj(r.initialKnowledge)).map(k=>aliases[k]??k));
  for(const f of list(r.findings))if(f.standing==="candidate")for(const k of Object.keys(obj(f.fields)))known.add(k);
  const initial=Object.fromEntries(Object.entries(obj(r.initialKnowledge)).map(([k,v])=>[aliases[k]??k,v]));
  const dimensionCoverage=summarizeRecordingResearchCoverageV1({known:initial,activeRegistryLink:r.registryContext===undefined?null:r.registryContext!==null,
    registryKnowledge:r.registryKnowledge,
    findings:list(r.findings).map(f=>({fields:obj(f.fields),standing:String(f.standing),
      ...(typeof f.evidenceId==="string"?{evidenceId:f.evidenceId}:{})}))});
  const satisfied=registrySatisfiedDimensionsV1(obj(r.registryKnowledge),r);
  return {...r,status:r.status,unresolvedFields:QUESTIONS.filter(k=>!known.has(k)&&!satisfied.has(FIELD_DIMENSIONS[k])),dimensionCoverage};
 }),workerCycles};
}

export function parseBatchArgs(args:readonly string[]){
 const allowed=new Set(["--latest-chart","--local-docker","--confirm=MIZIZI_RECORDING_PRIVATE_RESEARCH"]);
 const limits=args.filter(x=>/^--limit=[1-9][0-9]{0,2}$/.test(x));
 if(new Set(args).size!==args.length||!args.includes("--latest-chart")||!args.includes("--confirm=MIZIZI_RECORDING_PRIVATE_RESEARCH")
  ||limits.length!==1||args.some(x=>!allowed.has(x)&&!limits.includes(x)))throw new Error("MIZIZI_RESEARCH_EXPLICIT_SCOPE_REQUIRED");
 const limit=Number(limits[0].split("=")[1]);if(limit>100)throw new Error("MIZIZI_RESEARCH_INVALID_LIMIT");
 return {limit,local:args.includes("--local-docker")};
}
function loopback(v:string|undefined){return v==="127.0.0.1"||v==="localhost"||v==="::1";}
async function main(){
 const {limit,local}=parseBatchArgs(process.argv.slice(2)),env=process.env;
 if(!env.MIZIZI_RESEARCH_POLICY_FILE||!env.MIZIZI_WORKER_SUPABASE_URL||!env.MIZIZI_WORKER_SERVICE_ROLE_KEY)throw new Error("MIZIZI_RESEARCH_RUNTIME_AUTHORITY_REQUIRED");
 const policy=parsePolicy(JSON.parse(await readFile(env.MIZIZI_RESEARCH_POLICY_FILE,"utf8")));
 if(policy.webMode!=="direct_v1"&&policy.webMode!=="brave_v1"&&env.MIZIZI_RESEARCH_RETAINED_ONLY!=="1")throw new Error("MIZIZI_WEB_DIRECT_POLICY_REQUIRED");
 const origin=new URL(env.MIZIZI_WORKER_SUPABASE_URL);
 if(origin.username||origin.password||origin.pathname!=="/"||origin.search||origin.hash||
    (local?(!loopback(origin.hostname)||!loopback(env.PGHOST)||!!env.DATABASE_URL||!env.PGPORT||!env.PGDATABASE||!env.PGPASSWORD||env.PGUSER!=="mizizi_executor"):
      (origin.protocol!=="https:"||loopback(origin.hostname))))throw new Error("MIZIZI_RESEARCH_RUNTIME_TARGET_DENIED");
 // Explicit Docker-only loopback adapter. Production pool/TLS is unchanged.
 const pool=local?new pg.Pool({host:env.PGHOST,port:Number(env.PGPORT),database:env.PGDATABASE,user:env.PGUSER,password:env.PGPASSWORD,ssl:false,max:1}):createRegistryPool();
 const client=await pool.connect();
 const rpc:WorkerRpc=async(fn,args)=>{
  try{
   const r=await fetch(new URL("/rest/v1/rpc/"+fn,origin),{method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),
    headers:{Authorization:"Bearer "+env.MIZIZI_WORKER_SERVICE_ROLE_KEY,apikey:env.MIZIZI_WORKER_SERVICE_ROLE_KEY!,"Content-Type":"application/json"},
    body:JSON.stringify(args)});
   return r.ok?{data:await r.json(),error:null}:{data:null,error:{message:"MIZIZI_WORKER_RPC_HTTP_"+r.status}};
  }catch{return {data:null,error:{message:"MIZIZI_WORKER_RPC_UNAVAILABLE"}};}
 };
 try{
  const role=await client.query("select session_user::text as login_role");
  if(role.rows[0]?.login_role!=="mizizi_executor")throw new Error("MIZIZI_RESEARCH_REAL_JIT_LOGIN_REQUIRED");
  // No credential values or raw source material are logged.
  const report=await runRecordingResearchBatch({query:async(sql,vars)=>client.query(sql,[...vars]),rpc,policy,env,limit,workerId:"recording:"+randomUUID()});
  console.log(JSON.stringify(report,null,2));
  if(report.results.length!==limit||report.results.some(x=>x.status!=="succeeded"))process.exitCode=1;
 }finally{client.release();await pool.end();}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 main().catch(error=>{
  console.error("MIZIZI_RECORDING_RESEARCH_STOP_"+(error instanceof Error&&/^MIZIZI_[A-Z0-9_]+$/.test(error.message)?error.message:"UNCONFIRMED"));
  process.exitCode=1;
 });
}

