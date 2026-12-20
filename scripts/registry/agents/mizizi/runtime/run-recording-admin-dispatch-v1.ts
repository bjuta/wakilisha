/** Server-side execution of an exact authorized request using scoped database access. */
import { randomUUID } from "node:crypto";
import { openRecordingWorkerDatabase, recordingDatabaseRpc } from "./recording-worker-database-v1";
import { obj, parsePolicy, sha } from "./recording-research-sources-v1";
import { runAdmittedRecordingResearchBatch } from "./run-recording-research-engine-v1";
import type { WorkerRpc } from "./research-worker-cycle-v1";
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const TERMINAL=new Set(["succeeded","dead_letter","cancelled","revalidation_required"]);
export async function runRecordingAdminDispatch(request:string,env:NodeJS.ProcessEnv,shouldStop:()=>boolean=()=>false){
 if(!UUID.test(request))
  throw new Error("MIZIZI_ADMIN_EXACT_PROTECTED_REQUEST_REQUIRED");
 console.log("MIZIZI_ADMIN_REQUEST_ID="+request);
 const raw=env.MIZIZI_RECORDING_RESEARCH_POLICY_JSON;
 if(!env.MIZIZI_WORKER_DATABASE_FILE||!raw)throw new Error("MIZIZI_ADMIN_RUNTIME_AUTHORITY_REQUIRED");
 const policy=parsePolicy(JSON.parse(raw));
 if(!policy.isrcEvidenceRules)throw new Error("MIZIZI_ISRC_SOURCE_CLASSES_REQUIRED");
 if(policy.webMode!=="brave_v1"||env.MIZIZI_RESEARCH_RETAINED_ONLY==="1")throw new Error("MIZIZI_ADMIN_BRAVE_POLICY_REQUIRED");
 if(!env.MIZIZI_BRAVE_SEARCH_API_KEY)throw new Error("MIZIZI_BRAVE_NOT_CONFIGURED");
 if(policy.sources.apple_music&&(!env.APPLE_MUSIC_PRIVATE_KEY||!env.APPLE_MUSIC_TEAM_ID||!env.APPLE_MUSIC_KEY_ID))
  throw new Error("MIZIZI_ADMIN_APPLE_AUTHORITY_REQUIRED");
 if(policy.sources.spotify&&(!env.SPOTIFY_CLIENT_ID||!env.SPOTIFY_CLIENT_SECRET))
  throw new Error("MIZIZI_ADMIN_SPOTIFY_AUTHORITY_REQUIRED");
 // Bound each connection window so a rotated credential is picked up on reconnect.
 for(let window=0;window<4;window++){
  if(shouldStop())throw new Error("MIZIZI_ADMIN_STOPPING");
  const started=Date.now();
  const session=await openRecordingWorkerDatabase(env);
  const client=session.client;
  const rpc:WorkerRpc=(fn,args)=>recordingDatabaseRpc(client,fn,args);
  let pending=100,cycles=0,success=false;
  try{
   const query=async(sql:string,params:readonly unknown[])=>client.query(sql,[...params]);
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
  }finally{await session.close();}
  if(success){console.log("MIZIZI_ADMIN_RESEARCH=PASS");return;}
  // No-progress holds are durable. A later explicit Admin Resume reuses all
  // jobs and request budgets rather than spinning or creating new cases.
  if(cycles===0)throw new Error("MIZIZI_ADMIN_RESEARCH_HELD");
 }
 throw new Error("MIZIZI_ADMIN_BOUNDED_WINDOW_EXHAUSTED");
}

