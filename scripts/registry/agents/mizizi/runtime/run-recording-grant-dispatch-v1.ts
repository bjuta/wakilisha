import {randomUUID} from "node:crypto";
import {openRecordingWorkerDatabase,recordingDatabaseRpc} from "./recording-worker-database-v1";
import {obj,parsePolicy,sha} from "./recording-research-sources-v1";
import {runAdmittedRecordingResearchBatch} from "./run-recording-research-engine-v1";
import type {WorkerRpc} from "./research-worker-cycle-v1";

type Query=(sql:string,params:readonly unknown[])=>Promise<{rows:Array<Record<string,unknown>>}>;
type ActionSpec={name:string;execute:string;verify:string;correct:string;policyArgument?:boolean};
type ActionCounts={planned:number;eligible:number;pending:number;verified:number;reused:number;corrected:number;
 held:number;deferred:number;conflict:number;correctionRequired:number;failed:number};
export type RegistryExecutionDisposition="verified"|"verified_with_holds"|"reused_only"|
 "held_or_deferred"|"no_eligible_actions"|"incomplete";

export function registryExecutionDisposition(counts:ActionCounts):RegistryExecutionDisposition{
 const resolved=counts.verified+counts.reused+counts.corrected;
 if(counts.pending>0||counts.failed>0||counts.conflict>0||counts.correctionRequired>0||resolved!==counts.eligible)
  return "incomplete";
 if(counts.held>0||counts.deferred>0)
  return counts.eligible>0?"verified_with_holds":"held_or_deferred";
 if(counts.eligible>0)return "verified";
 return counts.reused>0?"reused_only":"no_eligible_actions";
}

function textValue(row:Record<string,unknown>,snake:string,camel:string){
 const value=row[snake]??row[camel];
 return typeof value==="string"?value:null;
}

async function runRegistryActionFamily(
 query:Query,actions:unknown[],spec:ActionSpec,policyText:string,shouldStop:()=>boolean,
):Promise<ActionCounts>{
 const counts:ActionCounts={planned:actions.length,eligible:0,pending:0,verified:0,reused:0,corrected:0,
  held:0,deferred:0,conflict:0,correctionRequired:0,failed:0};
 for(const raw of actions){
  if(shouldStop())throw new Error("MIZIZI_GRANT_STOPPING");
  const action=obj(raw);
  if(action.status==="reused"){counts.reused++;continue;}
  if(action.status==="deferred"){counts.deferred++;continue;}
  if(action.status==="held"){counts.held++;continue;}
  if(action.status==="conflict"){counts.conflict++;continue;}
  if(action.status==="correction_required"){counts.correctionRequired++;continue;}
  if(action.status==="failed"){counts.failed++;continue;}
  if(action.status!=="authorized"&&action.status!=="replay"&&action.status!=="operation_exists"){
   counts.failed++;continue;
  }
  counts.eligible++;
  const executionGrant=textValue(action,"execution_grant_id","executionGrantId");
  if(!executionGrant){counts.failed++;continue;}
  const execution=await query(spec.policyArgument
    ?`select ${spec.execute}($1::uuid,$2::text) as result`
    :`select ${spec.execute}($1::uuid) as result`,
   spec.policyArgument?[executionGrant,policyText]:[executionGrant]);
  const outcome=obj(execution.rows[0]?.result);
  if(outcome.status==="reused"){counts.reused++;continue;}
  if(outcome.status==="corrected"||outcome.status==="compensated"){counts.corrected++;continue;}
  if(outcome.status==="verified"){counts.verified++;continue;}
  if(outcome.status==="queued"||outcome.status==="running"||outcome.status==="pending"){
   counts.pending++;continue;
  }
  if(outcome.status==="conflict"){counts.conflict++;continue;}
  if(outcome.status==="held"){counts.held++;continue;}
  if(outcome.status==="deferred"){counts.deferred++;continue;}
  const operationId=textValue(outcome,"operation_id","operationId")??
   textValue(action,"operation_id","operationId");
  if(!operationId){counts.failed++;continue;}
  if(outcome.status==="succeeded"||outcome.status==="authorized"||outcome.status==="replay"){
   const check=await query(`select ${spec.verify}($1::uuid) as result`,[operationId]);
   const verification=obj(check.rows[0]?.result);
   if(verification.status==="verified"){counts.verified++;continue;}
   if(verification.status==="conflict"){counts.conflict++;continue;}
   if(verification.status==="held"){counts.held++;continue;}
   if(verification.status==="deferred"){counts.deferred++;continue;}
   if(verification.status!=="correction_required"){counts.failed++;continue;}
  }else if(outcome.status!=="correction_required"){
   if(outcome.status==="conflict"){counts.conflict++;continue;}
   if(outcome.status==="held"){counts.held++;continue;}
   if(outcome.status==="deferred"){counts.deferred++;continue;}
   counts.failed++;continue;
  }
  const correction=await query(`select ${spec.correct}($1::uuid) as result`,[operationId]);
  const correctionStatus=obj(correction.rows[0]?.result).status;
  if(correctionStatus==="corrected")counts.corrected++;
  else if(correctionStatus==="conflict")counts.conflict++;
  else if(correctionStatus==="correction_required")counts.correctionRequired++;
  else if(correctionStatus==="held")counts.held++;
  else if(correctionStatus==="deferred")counts.deferred++;
  else counts.failed++;
 }
 return counts;
}

export async function executeRecordingRegistryActionFamilies(
 query:Query,grantId:string,policyText:string,shouldStop:()=>boolean,
){
 const specs:ActionSpec[]=[
  {name:"charts_link_and_drafts",execute:"mizizi_private.execute_recording_registry_bf_v1",
   verify:"mizizi_private.verify_recording_registry_bf_v1",correct:"mizizi_private.correct_recording_registry_bf_v1",policyArgument:true},
  {name:"track_fields",execute:"mizizi_private.execute_recording_registry_track_field_v1",
   verify:"mizizi_private.verify_recording_registry_track_field_v1",correct:"mizizi_private.correct_recording_registry_track_field_v1"},
  {name:"provider_links",execute:"mizizi_private.execute_recording_registry_provider_link_v1",
   verify:"mizizi_private.verify_recording_registry_provider_link_v1",correct:"mizizi_private.correct_recording_registry_provider_link_v1"},
  {name:"media_and_explicit_holds",execute:"mizizi_private.execute_recording_registry_media_asset_bind_v1",
   verify:"mizizi_private.verify_recording_registry_media_asset_bind_v1",correct:"mizizi_private.correct_recording_registry_media_asset_bind_v1"},
 ];
 const planners=[
  "mizizi_private.plan_recording_grant_registry_bf_v1",
  "mizizi_private.plan_recording_grant_registry_track_fields_v1",
  "mizizi_private.plan_recording_grant_registry_provider_links_v1",
  "mizizi_private.plan_recording_grant_registry_de_actions_v1",
 ];
 const totals:ActionCounts={planned:0,eligible:0,pending:0,verified:0,reused:0,corrected:0,
  held:0,deferred:0,conflict:0,correctionRequired:0,failed:0};
 for(let i=0;i<specs.length;i++){
  if(shouldStop())throw new Error("MIZIZI_GRANT_STOPPING");
  const planned=await query(`select ${planners[i]}($1::uuid,$2::text) as result`,[grantId,policyText]);
  const rows=planned.rows[0]?.result;
  if(!Array.isArray(rows))throw new Error(`MIZIZI_REGISTRY_${specs[i].name.toUpperCase()}_PLAN_UNCONFIRMED`);
  const family=await runRegistryActionFamily(query,rows,specs[i],policyText,shouldStop);
  for(const key of Object.keys(totals) as Array<keyof ActionCounts>)totals[key]+=family[key];
  console.log("MIZIZI_REGISTRY_FAMILY="+JSON.stringify({family:specs[i].name,...family}));
 }
 return totals;
}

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
   const resultRows=result.results as Array<Record<string,unknown>>;
   const recordingByJob=new Map(cohort.map(target=>[String(target.jobId),String(target.recordingId)]));
   const jobOutcomes=Object.fromEntries(["queued","running","retry_wait","succeeded","deferred","failed","dead_letter"]
    .map(status=>[status,resultRows.filter(r=>String(r.status)===status).length]));
   const pending=jobOutcomes.queued+jobOutcomes.running+jobOutcomes.retry_wait;
   console.log("MIZIZI_GRANT_PROGRESS="+JSON.stringify({grantId:id,total:cohort.length,pending,jobOutcomes,
    targets:resultRows.map(r=>({recordingId:recordingByJob.get(String(r.jobId))??null,
     status:r.status,unresolvedFields:r.unresolvedFields}))}));
   if(!pending){
    const unresolved=resultRows.filter(r=>r.status!=="succeeded");
    if(unresolved.length){
     console.log("MIZIZI_GRANT_RESEARCH_OUTCOMES="+JSON.stringify({grantId:id,jobOutcomes,
      outcome:"deferred_or_failed_targets_remain",targets:unresolved.map(r=>({
       recordingId:recordingByJob.get(String(r.jobId))??null,status:r.status,unresolvedFields:r.unresolvedFields}))}));
     throw new Error("MIZIZI_GRANT_COMPLETED_WITH_DEFERRED_OR_FAILED_TARGETS");
    }
    for(const target of cohort){
     if(shouldStop())throw new Error("MIZIZI_GRANT_STOPPING");
     await query("select mizizi_private.admit_recording_enrichment_job_v1($1::uuid,$2::text) as result",
      [target.jobId,JSON.stringify(policy)]);
    }
    const knowledge=await query("select mizizi_private.admit_recording_grant_enrichment_v1($1::uuid,$2::text) as result",[id,JSON.stringify(policy)]);
    console.log("MIZIZI_GRANT_KNOWLEDGE="+JSON.stringify(knowledge.rows[0]?.result));
    const registryExecution=await executeRecordingRegistryActionFamilies(
     query,id,JSON.stringify(policy),shouldStop);
    const resultState=registryExecutionDisposition(registryExecution);
    console.log("MIZIZI_REGISTRY_EXECUTION="+JSON.stringify({grantId:id,...registryExecution,result:resultState}));
    if(resultState==="incomplete")
     throw new Error("MIZIZI_REGISTRY_EXECUTION_UNVERIFIED");
    if(resultState==="verified"){
     console.log("MIZIZI_REGISTRY_EXECUTION_VERIFIED=PASS");
    }else if(resultState==="verified_with_holds"){
     console.log("MIZIZI_REGISTRY_EXECUTION_VERIFIED_ELIGIBLE_ACTIONS=PASS");
     console.log("MIZIZI_REGISTRY_EXECUTION_HAS_HELD_OR_DEFERRED_ACTIONS=true");
    }else if(resultState==="reused_only"){
     console.log("MIZIZI_REGISTRY_EXECUTION_REUSED_ONLY=true");
    }else if(resultState==="held_or_deferred"){
     console.log("MIZIZI_REGISTRY_EXECUTION_NO_MUTATION_HELD_OR_DEFERRED=true");
    }else{
     console.log("MIZIZI_REGISTRY_EXECUTION_NO_ELIGIBLE_ACTIONS=true");
    }
    return;
   }
   if(!result.workerCycles)throw new Error("MIZIZI_GRANT_RESEARCH_HELD");
  } finally {await session.close();}
 }
 throw new Error("MIZIZI_GRANT_WINDOW_EXHAUSTED");
}

