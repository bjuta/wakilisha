/** Protected-main operational worker. Exact human request, existing JIT and
 * shared recording jobs; no browser secret or raw observation in CI output. */
import { randomUUID } from "node:crypto";
import type { Pool } from "pg";
// @ts-expect-error Existing governance runtime is a JavaScript module without declarations.
import { openMiziziJitSession } from "../../../../control-plane/mizizi-production-jit-runtime.mjs";
import { obj, parsePolicy, sha } from "./recording-research-sources-v1";
import { runAdmittedRecordingResearchBatch } from "./run-recording-research-engine-v1";
import type { WorkerRpc } from "./research-worker-cycle-v1";
const REF="pgzizndxdyhqmtyywjmt";
const URL="https://"+REF+".supabase.co";
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TERMINAL=new Set(["succeeded","dead_letter","cancelled","revalidation_required"]);
const env=process.env;
async function main(){
 const request=env.MIZIZI_ADMIN_REQUEST_ID??"";
 if(env.GITHUB_REF!=="refs/heads/main"||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||!UUID.test(request))
  throw new Error("MIZIZI_ADMIN_EXACT_PROTECTED_REQUEST_REQUIRED");
 console.log("MIZIZI_ADMIN_REQUEST_ID="+request);
 const token=env.SUPABASE_ACCESS_TOKEN,service=env.MIZIZI_WORKER_SERVICE_ROLE_KEY,raw=env.MIZIZI_RECORDING_RESEARCH_POLICY_JSON;
 if(!token||!service||!raw)throw new Error("MIZIZI_ADMIN_RUNTIME_AUTHORITY_REQUIRED");
 const policy=parsePolicy(JSON.parse(raw));
 if(policy.webMode!=="direct_v1"||env.MIZIZI_RESEARCH_RETAINED_ONLY==="1")throw new Error("MIZIZI_ADMIN_DIRECT_POLICY_REQUIRED");
 if(policy.sources.apple_music&&(!env.APPLE_MUSIC_PRIVATE_KEY||!env.APPLE_MUSIC_TEAM_ID||!env.APPLE_MUSIC_KEY_ID))
  throw new Error("MIZIZI_ADMIN_APPLE_AUTHORITY_REQUIRED");
 if(policy.sources.spotify&&(!env.SPOTIFY_CLIENT_ID||!env.SPOTIFY_CLIENT_SECRET))
  throw new Error("MIZIZI_ADMIN_SPOTIFY_AUTHORITY_REQUIRED");
 // Only the existing, scoped worker RPCs can be invoked with the worker key.
 const allowed=new Set(["mizizi_claim_recording_research_jobs_v1","mizizi_recover_recording_research_jobs_v1",
  "mizizi_complete_recording_research_job_v1","mizizi_fail_case_research_job_v1"]);
 const rpc:WorkerRpc=async(fn,args)=>{
  if(!allowed.has(fn))throw new Error("MIZIZI_ADMIN_UNAPPROVED_RPC");
  try{
   const r=await fetch(URL+"/rest/v1/rpc/"+fn,{method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),
    headers:{Authorization:"Bearer "+service,apikey:service,"Content-Type":"application/json"},body:JSON.stringify(args)});
   return r.ok?{data:await r.json(),error:null}:{data:null,error:{message:"MIZIZI_WORKER_RPC_HTTP_"+r.status}};
  }catch{return {data:null,error:{message:"MIZIZI_WORKER_RPC_UNAVAILABLE"}};}
 };
 // Four bounded JIT windows. Cleanup is mandatory before opening another.
 // Each window leaves at least 15 minutes of the existing one-hour mapping.
 for(let window=0;window<4;window++){
  const started=Date.now();
  const session:{pool:Pool;restore:()=>Promise<void>}=await openMiziziJitSession({projectRef:REF,token});
  let pending=100,cycles=0,success=false;
  const client=await session.pool.connect().catch(async(error:unknown)=>{await session.restore();throw error;});
  try{
   const query=async(sql:string,params:readonly unknown[])=>client.query(sql,[...params]);
   const role=await query("select session_user::text as login_role",[]);
   if(role.rows[0]?.login_role!=="mizizi_executor")throw new Error("MIZIZI_ADMIN_JIT_REQUIRED");
   const admission=await query("select mizizi_private.admit_recording_admin_dispatch_v1($1::uuid,$2::text) as result",[request,sha(policy)]);
   const cohort=admission.rows.map((r:Record<string,unknown>)=>obj(r.result));
   if(cohort.length!==100||cohort.some((r:Record<string,unknown>)=>typeof r.jobId!=="string"||!UUID.test(r.jobId)))
    throw new Error("MIZIZI_ADMIN_COHORT_UNCONFIRMED");
   const result=await runAdmittedRecordingResearchBatch({query,rpc,policy,env,limit:100,workerId:"recording-admin:"+randomUUID()},cohort,started+45*60_000);
   if(result.results.length!==100)throw new Error("MIZIZI_ADMIN_RESULTS_UNCONFIRMED");
   const counts:Record<string,number>={};
   for(const r of result.results){const status=String(r.status);counts[status]=(counts[status]??0)+1;}
   pending=result.results.filter(r=>!TERMINAL.has(String(r.status))).length;
   cycles=result.workerCycles;
   console.log("MIZIZI_ADMIN_PROGRESS="+JSON.stringify(counts));
   if(!pending){
    if(counts.succeeded!==100)throw new Error("MIZIZI_ADMIN_COMPLETED_WITH_HOLDS");
    success=true;
   }
  }finally{client.release();await session.restore();}
  if(success){console.log("MIZIZI_ADMIN_RESEARCH=PASS");return;}
  // No-progress holds are durable. A later explicit Admin Resume reuses all
  // jobs and request budgets rather than spinning or creating new cases.
  if(cycles===0)throw new Error("MIZIZI_ADMIN_RESEARCH_HELD");
 }
 throw new Error("MIZIZI_ADMIN_BOUNDED_WINDOW_EXHAUSTED");
}
main().catch(error=>{
 const code=error instanceof Error&&/^MIZIZI_[A-Z0-9_]+$/.test(error.message)?error.message:"MIZIZI_ADMIN_UNCONFIRMED";
 console.error(code);process.exitCode=1;
});
