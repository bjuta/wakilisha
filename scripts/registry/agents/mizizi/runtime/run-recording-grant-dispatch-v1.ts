import {randomUUID} from "node:crypto";
import {openRecordingWorkerDatabase,recordingDatabaseRpc} from "./recording-worker-database-v1";
import {obj,parsePolicy,sha} from "./recording-research-sources-v1";
import {runAdmittedRecordingResearchBatch} from "./run-recording-research-engine-v1";
import type {WorkerRpc} from "./research-worker-cycle-v1";

export async function runRecordingGrantDispatchV1(id:string,env:NodeJS.ProcessEnv,shouldStop:()=>boolean){
 if(!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)||!env.MIZIZI_RECORDING_RESEARCH_POLICY_JSON)
  throw new Error("MIZIZI_GRANT_DISPATCH_INVALID");
 const policy=parsePolicy(JSON.parse(env.MIZIZI_RECORDING_RESEARCH_POLICY_JSON));
 if(!policy.isrcEvidenceRules||policy.webMode!=="brave_v1"||!env.MIZIZI_BRAVE_SEARCH_API_KEY||
  env.MIZIZI_RESEARCH_RETAINED_ONLY==="1")throw new Error("MIZIZI_GRANT_POLICY_REQUIRED");
 for(let window=0;window<4;window++){
  if(shouldStop())throw new Error("MIZIZI_GRANT_STOPPING");
  const started=Date.now(),session=await openRecordingWorkerDatabase(env),client=session.client;
  try{
   const query=async(sql:string,params:readonly unknown[])=>client.query(sql,[...params]);
   const rpc:WorkerRpc=(fn,args)=>recordingDatabaseRpc(client,fn,args);
   const admission=await query("select mizizi_private.admit_recording_research_grant_v1($1::uuid,$2::text) as result",[id,sha(policy)]);
   const cohort=admission.rows.map(r=>obj(r.result));
   if(cohort.length<1||cohort.length>100||cohort.some(r=>typeof r.jobId!=="string"))
    throw new Error("MIZIZI_GRANT_COHORT_UNCONFIRMED");
   const registry=await query("select mizizi_private.read_recording_grant_registry_v1($1::uuid) as result",[id]);
   console.log("MIZIZI_GRANT_REGISTRY="+JSON.stringify({total:registry.rows.length,
    linked:registry.rows.filter(r=>obj(r.result).registry!=null).length}));
   const result=await runAdmittedRecordingResearchBatch({query,rpc,policy,env,limit:cohort.length,
    workerId:"recording-grant:"+randomUUID()},cohort,started+45*60_000);
   if(result.results.length!==cohort.length)throw new Error("MIZIZI_GRANT_RESULTS_UNCONFIRMED");
   const pending=result.results.filter(r=>["queued","running","retry_wait"].includes(String(r.status))).length;
   console.log("MIZIZI_GRANT_PROGRESS="+JSON.stringify({grantId:id,total:cohort.length,pending}));
   if(!pending){
    for(const target of cohort){
     if(shouldStop())throw new Error("MIZIZI_GRANT_STOPPING");
     await query("select mizizi_private.admit_recording_enrichment_job_v1($1::uuid,$2::text) as result",
      [target.jobId,JSON.stringify(policy)]);
    }
    const knowledge=await query("select mizizi_private.admit_recording_grant_enrichment_v1($1::uuid,$2::text) as result",[id,JSON.stringify(policy)]);
    console.log("MIZIZI_GRANT_KNOWLEDGE="+JSON.stringify(knowledge.rows[0]?.result));
    if(result.results.some(r=>r.status!=="succeeded"))throw new Error("MIZIZI_GRANT_COMPLETED_WITH_HOLDS");
    console.log("MIZIZI_GRANT_RESEARCH=PASS");return;
   }
   if(!result.workerCycles)throw new Error("MIZIZI_GRANT_RESEARCH_HELD");
  } finally {await session.close();}
 }
 throw new Error("MIZIZI_GRANT_WINDOW_EXHAUSTED");
}

