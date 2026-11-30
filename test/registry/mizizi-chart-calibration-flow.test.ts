import {describe,it,expect,vi} from "vitest";
import {
 prepareChartCalibrationV1,admitChartCalibrationV1,beginChartCalibrationCaseV1,
 dispatchChartCalibrationCaseV1,runChartCalibrationFlowV1,runChartCalibrationJobV1,driveProductiveChartResearchV1,
} from "../../scripts/registry/agents/mizizi/runtime/chart-calibration-flow-v1";
import type {WorkerRpc} from "../../scripts/registry/agents/mizizi/runtime/research-worker-cycle-v1";
import type {ExactResearchQueryV1} from "../../scripts/registry/agents/mizizi/runtime/run-exact-case-research-job";

const uuid=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const HASH="a".repeat(64),WS=uuid(80),CASE=uuid(81),JOB=uuid(82),COMMAND=uuid(83);
const WORKER="mizizi-chart:"+uuid(84);
const ACK="I authorize read-only investigation of this chart recording hypothesis.";
const REASON="Investigate receipt-bound chart recording identity.";
const sources=["apple_ke","audiomack_ke","mdundo_ke","shazam_ke","youtube_ke"].map((source_key,i)=>({
 source_key,receipt_id:uuid(i+1),original_sha256:"b".repeat(64),
}));
const position=(index:number,title:string,artist:string,disposition:"research"|"blocked")=>({
 ...sources[index],rank:1,title,artist,provider_track_id:null,disposition,reason:"Unresolved receipt-bound observation",
});
const snapshot={contract:"charts2-private-freeze-preflight/v1",input_sha256:HASH,can_publish:false,
 source_receipts:sources,unresolved_count:2,conflict_count:1,investigation_positions:[
  position(0,"Unresolved song","Artist A","research"),
  position(1,"Unresolved song","Artist A","research"),
  position(2,"Other recording","Artist B","blocked"),
 ]};
const receipt={caseId:CASE,workspaceId:WS,resourceId:CASE,caseRevision:2,
 commandReceiptId:COMMAND,jobId:JOB,jobStatus:"queued" as const,outcome:"created" as const};
function harness(){
 const order:string[]=[];
 const serviceRpc:WorkerRpc=vi.fn(async(fn,args)=>{
  order.push(fn);
  if(fn==="mizizi_charts_candidate_input_v1")return {data:snapshot,error:null};
  if(fn==="mizizi_recover_expired_chart_research_job_v1")return {data:0,error:null};
  if(fn==="mizizi_claim_exact_chart_research_job_v2"){
   expect(args).toMatchObject({p_job_id:JOB,p_case_id:CASE,p_workspace_id:WS,p_expected_revision:2});
   expect(args.p_worker_id).toBe(WORKER);
   return {data:[],error:null}; // no available lease; never simulate paid research
  }
  throw Error("UNEXPECTED_SERVICE_RPC");
 });
 const operatorRpc:WorkerRpc=vi.fn(async(fn,args)=>{
  order.push(fn);
  if(fn==="admin_mizizi_admit_chart_candidates_v1"){
   const groups=args.p_groups as Array<{disposition:string;positions:unknown[]}>;
   expect(args.p_expected_input_sha256).toBe(HASH);
   expect(groups.flatMap(g=>g.positions)).toHaveLength(3);
   expect(groups.every(g=>g.positions.every(p=>Object.keys(p as object).sort().join(",")==="original_sha256,rank,receipt_id,source_key"))).toBe(true);
   const cases=groups.map((g,i)=>({case_id:g.disposition==="research"?CASE:uuid(90+i),
    revision:1,state:g.disposition==="research"?"open":"held",stage:"triage",
    membership_sha256:String(i+1).repeat(64),disposition:g.disposition,status:"created"}));
   return {data:{contract:"mizizi-charts-candidate-admission/v1",input_sha256:HASH,position_count:3,
    created:groups.length,replayed:0,cases,jobs_dispatched:0,can_publish:false},error:null};
  }
  if(fn==="admin_mizizi_begin_chart_case_research_v1"){
   expect(args).toEqual({p_case_id:CASE,p_expected_revision:1,p_expected_input_sha256:HASH,p_acknowledgement:ACK});
   return {data:{caseId:CASE,workspaceId:WS,revision:2,state:"in_progress",stage:"research",
    researchReason:REASON,jobsDispatched:0,canPublish:false},error:null};
  }
  throw Error("UNEXPECTED_OPERATOR_RPC");
 });
 const executorQuery:ExactResearchQueryV1=vi.fn(async(sql,values)=>{
  if(sql.includes("session_user")){
   order.push("jit_identity");return {rows:[{login_role:"mizizi_executor"}],rowCount:1};
  }
  expect(sql).toContain("mizizi_private.admit_case_research_job_v1");
  expect(values.slice(0,4)).toEqual([CASE,WS,2,"system:mizizi"]);
  expect(values[6]).toBe(REASON);
  order.push("jit_dispatch");
  return {rows:[{case_id:CASE,workspace_id:WS,resource_id:CASE,case_revision:2,
   command_receipt_id:COMMAND,job_id:JOB,job_status:"queued",outcome:"created"}],rowCount:1};
 });
 const worker={
  workerId:WORKER,serviceRpc,storage:{from:vi.fn(()=>({download:async()=>{throw Error("NO_STORAGE_WITHOUT_LEASE");}}))},
  registryClient:{from:vi.fn(()=>{throw Error("NO_REGISTRY_WITHOUT_LEASE");})},
  preflight:vi.fn(async()=>{order.push("worker_preflight");return true;}),
  runtime:{credentials:{anthropic:{apiKey:"synthetic-fixture-only"},nativeAccountFingerprint:HASH},
   readModelInventory:async()=>{throw Error("NO_MODEL_WITHOUT_LEASE");},
   assessRequirement:async()=>{throw Error("NO_MODEL_WITHOUT_LEASE");},
   openingQuestion:async()=>{throw Error("NO_QUESTION_WITHOUT_LEASE");},
   verifyFinding:async()=>({verified:false,verificationRef:null}),maxTotalPasses:3,costBudgetUnits:500000},
 };
 const prepare=()=>prepareChartCalibrationV1({serviceRpc,expectedInputSha256:HASH,
  targets:[{title:"Unresolved song",artist:"Artist A"}]});
 return {serviceRpc,operatorRpc,executorQuery,worker,prepare,order};
}
describe("MIZIZI receipt-bound calibration composition",()=>{
 it("rejects missing or malformed worker identity before any RPC",async()=>{
  const h=harness();
  for(const workerId of ["","legacy-worker","mizizi-chart:invalid"]){
   await expect(runChartCalibrationJobV1({...h.worker,receipt,workerId})).rejects.toThrow("WORKER_ID_REQUIRED");
  }
  expect(h.serviceRpc).not.toHaveBeenCalled();
  expect(h.worker.preflight).not.toHaveBeenCalled();
 });
 it("connects the existing admission, exact operator transition, JIT job and real scoped worker with ordered checkpoints",async()=>{
  const h=harness(),plan=await h.prepare();
  expect(plan.groups).toHaveLength(2);
  const result=await runChartCalibrationFlowV1({plan,selectedGroupIndex:plan.selectedGroupIndices[0],
   workspaceId:WS,acknowledgement:ACK,operatorRpc:h.operatorRpc,executorQuery:h.executorQuery,
   worker:h.worker,preflightCase:async c=>{expect(c).toMatchObject({caseId:CASE,expectedRevision:2,inputSha256:HASH});
    h.order.push("case_policy");return true;},
   checkpoint:async e=>{h.order.push(e.stage);}
  });
  expect(result.job).toEqual(receipt);
  expect(result.worker).toMatchObject({claimed:0,succeeded:0,failed:0});
  expect(h.order).toEqual(["mizizi_charts_candidate_input_v1","admin_mizizi_admit_chart_candidates_v1",
   "admitted","case_policy","admin_mizizi_begin_chart_case_research_v1","transitioned",
   "jit_identity","jit_dispatch","dispatched","worker_preflight",
   "mizizi_recover_expired_chart_research_job_v1","mizizi_claim_exact_chart_research_job_v2","worker_returned"]);
  expect(h.worker.storage.from).not.toHaveBeenCalled();
  expect(h.worker.registryClient.from).not.toHaveBeenCalled();
 });
 it("rejects stale snapshot, unknown and overlapping selection before mutation",async()=>{
  const h=harness();
  for(const targets of [[{title:"Other recording",artist:"Artist B"}],
    [{title:"Unresolved song",artist:"Artist A"},{title:"Unresolved song",artist:"Artist A"}]]){
   await expect(prepareChartCalibrationV1({serviceRpc:h.serviceRpc,expectedInputSha256:HASH,targets})).rejects.toThrow(/TARGET/);
  }
  await expect(prepareChartCalibrationV1({serviceRpc:h.serviceRpc,expectedInputSha256:"c".repeat(64),
   targets:[{title:"Unresolved song",artist:"Artist A"}]})).rejects.toThrow("SNAPSHOT");
  expect(h.operatorRpc).not.toHaveBeenCalled();
 });
 it("stops after admission if independent case policy is denied or its checkpoint fails",async()=>{
  for(const checkpointFailure of [false,true]){
   const h=harness(),plan=await h.prepare();
   await expect(runChartCalibrationFlowV1({plan,selectedGroupIndex:plan.selectedGroupIndices[0],
    workspaceId:WS,acknowledgement:ACK,operatorRpc:h.operatorRpc,executorQuery:h.executorQuery,
    worker:h.worker,preflightCase:async()=>false,checkpoint:async()=>{if(checkpointFailure)throw Error("CHECKPOINT_FAILED");}
   })).rejects.toThrow(checkpointFailure?"CHECKPOINT_FAILED":"FLOW_POLICY_DENIED");
   expect(h.operatorRpc).toHaveBeenCalledTimes(1);
   expect(h.executorQuery).not.toHaveBeenCalled();
   expect(h.worker.preflight).not.toHaveBeenCalled();
  }
 });
 it("does not transition held cases or substitute missing explicit acknowledgement",async()=>{
  const h=harness(),plan=await h.prepare(),admission=await admitChartCalibrationV1(h.operatorRpc,plan);
  for(const [caseId,acknowledgement] of [[CASE,""],[admission.cases.find(c=>c.disposition==="blocked")!.caseId,ACK]]){
   await expect(beginChartCalibrationCaseV1({operatorRpc:h.operatorRpc,admission,caseId,workspaceId:WS,acknowledgement})).rejects.toThrow("TRANSITION_SCOPE");
  }
  expect(h.operatorRpc).toHaveBeenCalledTimes(1);
 });
 it("requires genuine executor identity and fails closed before claiming when worker preflight denies",async()=>{
  const h=harness(),plan=await h.prepare(),admission=await admitChartCalibrationV1(h.operatorRpc,plan);
  const transition=await beginChartCalibrationCaseV1({operatorRpc:h.operatorRpc,admission,caseId:CASE,workspaceId:WS,acknowledgement:ACK});
  const wrong=vi.fn(async()=>({rows:[{login_role:"postgres"}],rowCount:1}));
  await expect(dispatchChartCalibrationCaseV1(wrong,transition)).rejects.toThrow("REAL_JIT_LOGIN_REQUIRED");
  expect(wrong).toHaveBeenCalledTimes(1);
  const before=h.order.length;
  await expect(runChartCalibrationJobV1({...h.worker,receipt,preflight:async()=>false})).rejects.toThrow("PREFLIGHT_DENIED");
  expect(h.order.length).toBe(before);
 });
});

describe("MIZIZI productive investigation driver",()=>{
 const cycleResult=(continued:number,succeeded=0,failed=0)=>({contract:"mizizi.research_worker_cycle.v1" as const,
  recovered:0,claimed:continued+succeeded+failed,succeeded,failed,continued});
 it("continues the exact job only after durable checkpoint and stops on completion",async()=>{
  const events:string[]=[];
  const cycle=vi.fn(async r=>{events.push(r.jobStatus);expect(r.jobId).toBe(receipt.jobId);
   expect(r.commandReceiptId).toBe(receipt.commandReceiptId);return cycleResult(events.length===1?1:0,events.length===1?0:1);});
  const result=await driveProductiveChartResearchV1({receipt,maxLeases:3,cycle,
   checkpoint:async n=>{events.push("checkpoint:"+n);}});
  expect(events).toEqual(["queued","checkpoint:1","retry_wait","checkpoint:2"]);
  expect(result).toMatchObject({disposition:"completed"});
 });
 it("never retries a failure, zero claim, or unconfirmed checkpoint and respects the lease bound",async()=>{
  for(const outcome of [cycleResult(0,0,1),cycleResult(0)]){
   const cycle=vi.fn(async()=>outcome);
   await driveProductiveChartResearchV1({receipt,maxLeases:3,cycle,checkpoint:async()=>{}});
   expect(cycle).toHaveBeenCalledTimes(1);
  }
  const cycle=vi.fn(async()=>cycleResult(1));
  await expect(driveProductiveChartResearchV1({receipt,maxLeases:3,cycle,checkpoint:async()=>{throw Error("CHECKPOINT");}})).rejects.toThrow("CHECKPOINT");
  expect(cycle).toHaveBeenCalledTimes(1);cycle.mockClear();
  expect(await driveProductiveChartResearchV1({receipt,maxLeases:2,cycle,checkpoint:async()=>{}})).toMatchObject({disposition:"lease_limit"});
  expect(cycle).toHaveBeenCalledTimes(2);
 });
});

describe("MIZIZI Preview executable runtime scope",()=>{
 it("accepts only the reviewed Preview session pooler JIT login and exact option",async()=>{
  const {validatePreviewCalibrationJitUrlV1}=await import(
   "../../scripts/registry/agents/mizizi/runtime/run-preview-chart-calibration-v1");
  const host="fixture-region.pooler.supabase.com";
  const u=new URL("postgresql://mizizi_executor.ehkmjrjjhzyjkxdfsqdc:fixture-only@"+host+":5432/postgres");
  u.searchParams.set("options","-c jit=true");
  expect(()=>validatePreviewCalibrationJitUrlV1(u.toString(),host,5432)).not.toThrow();
  for(const change of [
   (x:URL)=>{x.username="mizizi_executor.pgzizndxdyhqmtyywjmt";},
   (x:URL)=>{x.username="postgres.ehkmjrjjhzyjkxdfsqdc";},
   (x:URL)=>{x.hostname="other-region.pooler.supabase.com";},
   (x:URL)=>{x.port="6543";},
   (x:URL)=>{x.searchParams.delete("options");},
   (x:URL)=>{x.searchParams.set("sslmode","disable");},
   (x:URL)=>{x.searchParams.append("options","-c jit=true");},
   (x:URL)=>{x.password="";},
  ]){
   const bad=new URL(u);change(bad);
   expect(()=>validatePreviewCalibrationJitUrlV1(bad.toString(),host,5432)).toThrow("JIT_ENDPOINT_SCOPE");
  }
 });

 it("requires independently digest-bound private configuration and rejects another project, expired authority and excess calibration allowance",async()=>{
  const {mkdtemp,writeFile,chmod,rm}=await import("node:fs/promises");
  const {tmpdir}=await import("node:os");
  const {join}=await import("node:path");
  const {createHash}=await import("node:crypto");
  const {readPreviewCalibrationManifestV1,runPreviewCalibrationCommandV1}=await import(
   "../../scripts/registry/agents/mizizi/runtime/run-preview-chart-calibration-v1");
  const dir=await mkdtemp(join(tmpdir(),"mizizi-runtime-review-"));
  try{
   const manifestPath=join(dir,"manifest.json"),out=join(dir,"checkpoint");
   const validUntil=new Date(Date.now()+120000).toISOString();
   const model={model:"fixture-haiku",family:"haiku",active:true,toolUse:true,structuredOutput:true,
    vision:true,ordinaryToolTranscript:true,qualityGateRef:"fixture:review",pricingRef:"fixture:price",
    maxInputTokens:1000000,maxOutputTokens:128000,worstCaseInputMicrousdPerMillion:500000,
    worstCaseOutputMicrousdPerMillion:2500000,batchEligible:false,validUntil};
   const m={contract:"mizizi-preview-calibration-runtime/v1",projectRef:"ehkmjrjjhzyjkxdfsqdc",
    inputSha256:HASH,operatorUserId:uuid(90),workspaceId:WS,validUntil,
    targets:[{title:"Unresolved song",artist:"Artist A"}],
    case:{caseId:CASE,membershipSha256:HASH,admissionSha256:HASH,question:"Investigate the recording identity.",
     policyReviewRef:"fixture:policy",sourceReviewRef:"fixture:source",financeReviewRef:"fixture:finance",
     runtimeReviewRef:"fixture:runtime",model,credentialSha256:HASH,nativeAccountFingerprint:HASH,
     maximumCostMicrousd:600000,costBudgetUnits:20,maxTotalPasses:3,
     executorHost:"fixture-region.pooler.supabase.com",executorPort:5432}};
   const put=async(value:unknown)=>{
    const b=JSON.stringify(value);await writeFile(manifestPath,b,{mode:0o600});await chmod(manifestPath,0o600);
    return createHash("sha256").update(b).digest("hex");};
   const digest=await put(m);
   await expect(readPreviewCalibrationManifestV1(manifestPath,digest,"execute")).resolves.toEqual(m);
   await expect(readPreviewCalibrationManifestV1(manifestPath,"f".repeat(64),"execute")).rejects.toThrow("REVIEW_DIGEST_MISMATCH");
   await chmod(manifestPath,0o644);
   await expect(readPreviewCalibrationManifestV1(manifestPath,digest,"execute")).rejects.toThrow("PRIVATE_FILE_REQUIRED");
   for(const [bad,code] of [
    [{...m,projectRef:"other-project"},"MANIFEST_SCOPE"],
    [{...m,validUntil:new Date(Date.now()-1).toISOString()},"MANIFEST_SCOPE"],
    [{...m,case:{...m.case,question:"Q".repeat(501)}},"CASE_RUNTIME_SCOPE"],
    [{...m,case:{...m.case,maximumCostMicrousd:600001}},"CASE_RUNTIME_SCOPE"],
    [{...m,case:{...m.case,executorHost:"db.other-project.supabase.co"}},"CASE_RUNTIME_SCOPE"],
    [{...m,case:{...m.case,model:{...model,batchEligible:true}}},"MODEL_REVIEW_REQUIRED"],
   ] as const){
    const d=await put(bad);
    await expect(readPreviewCalibrationManifestV1(manifestPath,d,"execute")).rejects.toThrow(code);
   }
   const boundary=await put({...m,case:{...m.case,question:"Q".repeat(500)}});
   await expect(readPreviewCalibrationManifestV1(manifestPath,boundary,"execute"))
    .resolves.toMatchObject({case:{question:"Q".repeat(500)}});
   const d=await put(m);
   await writeFile(out+".admission.json","{}",{mode:0o600});
   await expect(runPreviewCalibrationCommandV1(["admit",manifestPath,d,out])).rejects.toThrow("CHECKPOINT_ALREADY_EXISTS");
  }finally{await rm(dir,{recursive:true,force:true});}
 });
});


describe("MIZIZI reviewed reopening dispatch",()=>{
 it("binds a new exact job to the independently reviewed event and never reuses the old job",async()=>{
  const {admitReviewedDeskReopeningViaTrustedGatewayV1}=await import("../../scripts/registry/agents/mizizi/runtime/shared-job-adapter");
  const {readCurrentDeskReopeningEventV1}=await import("../../scripts/registry/agents/mizizi/runtime/adaptive-research-worker-handler-v1");
  const event={eventId:uuid(91),caseId:CASE,workspaceId:WS,previousJobId:JOB,expectedRevision:2,
   eventSha256:HASH,predecessorFingerprint:"b".repeat(64),validUntil:new Date(Date.now()+60000).toISOString(),jobsDispatched:0 as const};
  const row={case_id:CASE,workspace_id:WS,resource_id:CASE,case_revision:2,command_receipt_id:uuid(92),
   job_id:uuid(93),job_status:"queued",outcome:"created"};
  const query=vi.fn(async(_sql:string,values:readonly unknown[])=>{expect(values).toEqual([event.eventId,event.eventSha256]);return {rows:[row],rowCount:1};});
  const executor={query:async<T>(sql:string,values:readonly unknown[])=>{const r=await query(sql,values);return {rows:r.rows as T[],rowCount:r.rowCount};}};
  expect(await admitReviewedDeskReopeningViaTrustedGatewayV1(executor,event)).toMatchObject({jobId:row.job_id,caseId:CASE});
  await expect(admitReviewedDeskReopeningViaTrustedGatewayV1(executor,{...event,validUntil:new Date(0).toISOString()})).rejects.toThrow("REOPEN_REVIEW_RECEIPT_INVALID");
  query.mockResolvedValueOnce({rows:[{...row,job_id:JOB}],rowCount:1});
  await expect(admitReviewedDeskReopeningViaTrustedGatewayV1(executor,event)).rejects.toThrow("REOPEN_JIT_RECEIPT_UNCONFIRMED");
  const scope={jobId:row.job_id,caseId:CASE,workspaceId:WS,expectedRevision:2,workerId:"mizizi-chart:"+uuid(94),leaseExpiresAt:event.validUntil};
  const read={sourceEventRef:event.eventId,eventSha256:event.eventSha256,predecessorFingerprint:event.predecessorFingerprint,
   question:"Which newly reviewed archive confirms the recording?"};
  const rpc=vi.fn<WorkerRpc>().mockResolvedValueOnce({data:read,error:null}).mockResolvedValueOnce({data:{...read,sourceEventRef:uuid(95)},error:null})
   .mockResolvedValueOnce({data:null,error:null});
  expect(await readCurrentDeskReopeningEventV1(rpc,scope,event.eventId)).toEqual(read);
  await expect(readCurrentDeskReopeningEventV1(rpc,scope,event.eventId)).rejects.toThrow("REOPEN_SCOPE_DENIED");
  expect(await readCurrentDeskReopeningEventV1(rpc,scope,event.eventId)).toBeUndefined();
 });
});


/** One consolidated contract in the existing Charts flow suite. The 12-case
 * private Mac harness supplied narrower implementation cases; CI owns the
 * stable API quota/lineage/privacy boundary here. No live API calls. */
describe("MIZIZI fixed YouTube API research contract",()=>{
 const clock=Date.parse("2026-11-28T16:00:00Z");
 const scope={jobId:uuid(2001),caseId:uuid(2002),workspaceId:uuid(2003),
  expectedRevision:2,workerId:"mizizi-chart:"+uuid(2002),
  leaseExpiresAt:"2026-11-28T16:10:00Z"};
 const common={scope,observationSha256:"1".repeat(64),membershipSha256:"2".repeat(64),
  sourceReviewSha256:"3".repeat(64),providerReviewSha256:"4".repeat(64)};
 const videoId="dQw4w9WgXcQ",channelId="UC1234567890123456789012";
 const text="Provided to YouTube by Test Distributor\nThis is a long attributed description from one uploader, not independent corroboration or an original release date.";
 const payload=(description=text)=>JSON.stringify({items:[{id:videoId,
  snippet:{channelId,channelTitle:"Example Distributor Topic",description,
   publishedAt:"2026-11-22T00:00:00Z"},
  contentDetails:{duration:"PT3M"}}]});
 const key="not-a-real-google-api-key-for-ci-fixture";
 async function make(overrides:Record<string,unknown>={}){
  const {createHash}=await import("node:crypto");
  const {createDeskYouTubeDataApiV1}=await import("../../scripts/registry/agents/mizizi/runtime/desk-youtube-data-api-v1.mjs");
  const credentialSha256=createHash("sha256").update(key).digest("hex");
  const counts={quote:0,reserve:0,consume:0,send:0};
  const quota={quote:async (b:{resource:string;requestSha256:string})=>{
   counts.quote++;return {resource:b.resource,requestSha256:b.requestSha256,units:1,
    maximumCostMicrousd:0,validUntil:scope.leaseExpiresAt};},
   reserve:async (b:{resource:string;requestSha256:string})=>{
    counts.reserve++;return {reservationId:uuid(2010),resource:b.resource,
     requestSha256:b.requestSha256,units:1,validUntil:scope.leaseExpiresAt};},
   consume:async ()=>{counts.consume++;return true;}};
  const transport=async (_url:string,apiKey:string)=>{
   counts.send++;expect(apiKey).toBe(key);return payload();};
  const api=createDeskYouTubeDataApiV1({
   apiKey:key,credentialSha256,now:()=>clock,quota,transport,
   authorize:async (_b:unknown,sha:string)=>({
    allowed:true,requestSha256:sha,policyRef:"founder-signed-reviewed-route",
    validUntil:scope.leaseExpiresAt}),
   approveInterpretation:async (b:{requestSha256:string})=>({
    allowed:true,requestSha256:b.requestSha256,validUntil:scope.leaseExpiresAt}),
   ...overrides});
  return {api,counts,credentialSha256};
 }
 it("precharges a fixed-host exact-video request; stores attributed lineage, not source data",async()=>{
  const {createYouTubeOriginalNoteV1}=await import("../../scripts/registry/agents/mizizi/runtime/desk-youtube-data-api-v1.mjs");
  const {counts,api}=await make({transport:async (url:string,apiKey:string)=>{
   counts.send++;expect(apiKey).toBe(key);
   const u=new URL(url);
   expect(u.origin).toBe("https://www.googleapis.com");
   expect(u.pathname).toBe("/youtube/v3/videos");
   expect(u.searchParams.get("part")).toBe("snippet,contentDetails");
   expect(u.searchParams.get("id")).toBe(videoId);
   expect(u.searchParams.has("key")).toBe(false);
   expect(u.searchParams.has("statistics")).toBe(false);
   return payload();
  }});
  const {receipt,consultation}=await api.run({...common,operation:"videos_list",videoId});
  expect(counts).toMatchObject({quote:1,reserve:1,consume:1,send:1});
  expect(receipt).toMatchObject({videoId,channelId,
   claimSemantics:"distributor_lineage_not_independent",
   publicationSemantics:"video_upload_not_original_release",
   rawPersisted:false,quotaUnitsConsumed:1});
  expect(receipt).not.toHaveProperty("raw");
  expect(receipt).not.toHaveProperty("description");
  expect(receipt).not.toHaveProperty("statistics");
  expect(consultation.distributorLabel).toBe("Test Distributor");
  const note=createYouTubeOriginalNoteV1(receipt,consultation,
   "The distributor's own upload claims a relationship to this recording.");
  expect(note).toMatchObject({videoId,verified:false,publicationSemantics:"video_upload_not_original_release"});
 });
 it("restricts receipt-bound discovery, counts failed requests, and enforces concurrent exhaustion",async()=>{
  const {api,counts}=await make({transport:async (url:string)=>{
   counts.send++;
   const u=new URL(url);
   expect(u.pathname).toBe("/youtube/v3/search");
   expect(u.searchParams.get("q")).toBe("Song Title Artist Name");
   expect(u.searchParams.get("maxResults")).toBe("1");
   expect(u.searchParams.get("type")).toBe("video");
   return JSON.stringify({items:[{id:{videoId},snippet:{channelId}}]});
  }});
  const lead=await api.run({...common,operation:"search_list",title:"Song Title",artist:"Artist Name"});
  expect(lead).toMatchObject({kind:"unverified_video_lead",lead:{videoId,channelId},
   quotaBucket:"youtube_search_list"});
  await expect(api.run({...common,operation:"search_list",title:"Song Title",
   artist:"Artist Name",videoId})).rejects.toThrow("QUERY_DENIED");
  expect(counts).toMatchObject({reserve:1,consume:1,send:1});
  const failed=await make({transport:async()=>{throw Error("private upstream detail");}});
  await expect(failed.api.run({...common,operation:"videos_list",videoId}))
   .rejects.toThrow("UPSTREAM_UNCONFIRMED");
  expect(failed.counts).toMatchObject({reserve:1,consume:1,send:0});
  let left=1,consumed=0,sent=0;
  const quota={quote:async (b:{resource:string;requestSha256:string})=>({
   resource:b.resource,requestSha256:b.requestSha256,units:1,
   maximumCostMicrousd:0,validUntil:scope.leaseExpiresAt}),
   reserve:async (b:{resource:string;requestSha256:string})=>left-- > 0?
    {reservationId:uuid(2011),resource:b.resource,requestSha256:b.requestSha256,
     units:1,validUntil:scope.leaseExpiresAt}:null,
   consume:async()=>{consumed++;return true;}};
  const race=await make({quota,transport:async()=>{sent++;return payload();}});
  const results=await Promise.allSettled([
   race.api.run({...common,operation:"videos_list",videoId}),
   race.api.run({...common,operation:"videos_list",videoId:"XcQw4w9WgX1"})]);
  expect(results.filter(v=>v.status==="fulfilled")).toHaveLength(1);
  expect(consumed).toBe(1);expect(sent).toBe(1);
 });
 it("preserves only allowlisted upstream status/classes after quota consumption",async()=>{
  const {youtubeHttpFailureClassV1,youtubeClassifyNodeFailureV1,
   youtubeSafeUpstreamFailureV1}=await import(
   "../../scripts/registry/agents/mizizi/runtime/desk-youtube-data-api-v1.mjs");
  expect(youtubeHttpFailureClassV1(200,null,"application/json; charset=UTF-8")).toBeNull();
  expect(youtubeHttpFailureClassV1(403,null,"text/html")).toBe("HTTP_STATUS_403");
  expect(youtubeHttpFailureClassV1(429,null,"application/json")).toBe("HTTP_STATUS_429");
  expect(youtubeHttpFailureClassV1(503,null,"application/json")).toBe("HTTP_STATUS_503");
  expect(youtubeHttpFailureClassV1(302,"https://example.invalid/","text/html")).toBe("HTTP_REDIRECT_DENIED");
  expect(youtubeHttpFailureClassV1(200,null,"text/html")).toBe("HTTP_CONTENT_TYPE_DENIED");
  expect(youtubeClassifyNodeFailureV1({code:"SELF_SIGNED_CERT_IN_CHAIN"})).toBe("TLS_CERTIFICATE_REJECTED");
  expect(youtubeClassifyNodeFailureV1({code:"ETIMEDOUT"})).toBe("TRANSPORT_TIMEOUT");
  expect(youtubeClassifyNodeFailureV1({code:"ECONNRESET"})).toBe("CONNECTION_UNCONFIRMED");
  expect(youtubeClassifyNodeFailureV1({code:"SECRET_DEPENDENCY_ERR",message:key})).toBe("TRANSPORT_UNCONFIRMED");
  const secret="private response details and secret="+key;
  for(const upstream of [
    "MIZIZI_YOUTUBE_HTTP_STATUS_403","MIZIZI_YOUTUBE_HTTP_STATUS_429",
    "MIZIZI_YOUTUBE_HTTP_STATUS_503","MIZIZI_YOUTUBE_TLS_CERTIFICATE_REJECTED",
    "MIZIZI_YOUTUBE_HTTP_REDIRECT_DENIED","MIZIZI_YOUTUBE_TRANSPORT_TIMEOUT",
    "MIZIZI_YOUTUBE_HTTP_STATUS_200",secret]){
   const failed=await make({transport:async()=>{throw Error(upstream);}});
   const error=await failed.api.run({...common,operation:"videos_list",videoId}).then(()=>null,(e:Error)=>e);
   const expected=/^MIZIZI_YOUTUBE_HTTP_STATUS_(?:4\d\d|5\d\d)$/.test(upstream)||
    upstream==="MIZIZI_YOUTUBE_TLS_CERTIFICATE_REJECTED"||
    upstream==="MIZIZI_YOUTUBE_HTTP_REDIRECT_DENIED"||
    upstream==="MIZIZI_YOUTUBE_TRANSPORT_TIMEOUT"?upstream:"MIZIZI_YOUTUBE_UPSTREAM_UNCONFIRMED";
   expect(error?.message).toBe(expected);
   expect(error?.message).not.toContain(key);
   expect(failed.counts).toMatchObject({quote:1,reserve:1,consume:1,send:0});
  }
  expect(youtubeSafeUpstreamFailureV1(new Error("MIZIZI_YOUTUBE_HTTP_STATUS_200")))
   .toBe("MIZIZI_YOUTUBE_UPSTREAM_UNCONFIRMED");
 });
 it("rejects statistics, copied publisher expression, and multi-owner feeds",async()=>{
  const {createYouTubeOriginalNoteV1,youtubeWebHostDeniedV1}=await import(
   "../../scripts/registry/agents/mizizi/runtime/desk-youtube-data-api-v1.mjs");
  const invalid=await make({transport:async()=>JSON.stringify({items:[{
   id:videoId,snippet:{channelId,channelTitle:"Example"},statistics:{viewCount:"123"}}]})});
  await expect(invalid.api.run({...common,operation:"videos_list",videoId}))
   .rejects.toThrow("RESPONSE_SHAPE");
  expect(invalid.counts.consume).toBe(1);
  const valid=await make();
  const {receipt,consultation}=await valid.api.run({...common,operation:"videos_list",videoId});
  expect(()=>createYouTubeOriginalNoteV1(receipt,consultation,consultation.text))
   .toThrow("NOTE_UNVERIFIED_OR_COPY");
  const multi=await make({transport:async()=>JSON.stringify({items:[
   {id:{videoId},snippet:{channelId}},
   {id:{videoId:"XcQw4w9WgX1"},snippet:{channelId:"UC1234567890123456789013"}}]})});
  await expect(multi.api.run({...common,operation:"search_list",title:"Song",
   artist:"Artist"})).rejects.toThrow("RESPONSE_SHAPE");
  expect(youtubeWebHostDeniedV1("m.youtube.com")).toBe(true);
  expect(youtubeWebHostDeniedV1("www.googleapis.com")).toBe(false);
 });
 it("requires credential fingerprint and current independent processing approval",async()=>{
  const {createDeskYouTubeDataApiV1}=await import("../../scripts/registry/agents/mizizi/runtime/desk-youtube-data-api-v1.mjs");
  expect(()=>createDeskYouTubeDataApiV1({apiKey:key,
   credentialSha256:"0".repeat(64),quota:{quote(){},reserve(){},consume(){}},
   authorize(){},approveInterpretation(){}})).toThrow("CONFIG_DENIED");
  const expired=await make({authorize:async (_b:unknown,sha:string)=>({
   allowed:true,requestSha256:sha,policyRef:"expired-review",
   validUntil:"2026-11-28T15:59:59Z"})});
  await expect(expired.api.run({...common,operation:"videos_list",videoId}))
   .rejects.toThrow("AUTHORITY_DENIED");
  expect(expired.counts).toMatchObject({reserve:0,consume:0,send:0});
  const unreviewed=await make({approveInterpretation:async()=>null});
  const {consultation}=await unreviewed.api.run({...common,operation:"videos_list",videoId});
  expect(consultation).toBeNull();
  expect(unreviewed.counts).toMatchObject({reserve:1,consume:1,send:1});
 });
});
