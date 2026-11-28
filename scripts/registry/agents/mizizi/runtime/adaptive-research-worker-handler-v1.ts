/** Connect adaptive research to the existing typed shared worker job.
 * A successful worker receipt means a bounded pass finished, NOT that the
 * investigation or cultural question is definitively resolved.
 */
import {createHash} from "node:crypto";
import {discoverMusicBrainzCoreCohortV1,discoverQualifiedMusicBrainzCoreCohortV1} from "./musicbrainz-core-cohort-v1.mjs";
import {createCharts2RegistryCatalogueCohortV1} from "../../../../../supabase/functions/_shared/charts2-private-native-review-v1.mjs";
import type {DeskSearchScopeV1} from "./desk-research-gateway-v1.ts";
import {runAdaptiveInvestigationV1, type InvestigationIdentityV1,
 type InvestigationStoreV1,type InvestigationReaderV1,type InvestigationReopenAuthorityV1,
 type InvestigationAnalystV1,type IndependentFindingVerifierV1,type DeskPassResearcherV1}
 from "./adaptive-investigation-v1.ts";
import type {ResearchJobHandlerV1,ResearchJobV1}
 from "./research-worker-cycle-v1.ts";
import {runResearchWorkerCycleV1, type WorkerRpc, type ResearchSourceVerifierV1, type ChartResearchScopeV1} from "./research-worker-cycle-v1.ts";
import {createLeasedResearchPassStoreV1,guardDeskResearchPassStoreV1} from "./leased-research-pass-store-v1.ts";
import {createAnthropicInvestigationAnalystV1, type AnthropicInvestigationOptionsV1}
 from "./anthropic-investigation-analyst-v1.ts";
import {createCostRoutedDeskAnthropicPassV1,createDurableDeskModelAuthorityV1} from "./desk-anthropic-tool-loop-v1.ts";
import {createDeskResearchDispatcherV1,type DeskLocalBrowserHostV1} from "./desk-research-dispatcher-v1.ts";
import {qualifyDeskOperationSourceReviewV1,type DeskOperationReviewsV1}
 from "./desk-operation-source-review-v1.ts";
import {readDeskFactualNotesV1,type DeskFactualNoteReadbackV1} from "./desk-factual-note-readback-v1.ts";
import {createDeskResourceBudgetV1} from "./desk-resource-budget-v1.ts";
import {createDeskAsyncOpeningBatchV1} from "./desk-async-batch-v1.ts";
import {createDeskRetainedBatchPassV1} from "./desk-retained-batch-pass-v1.ts";
import {runDeskDiscoveryOnlyPassV1} from "./desk-discovery-only-pass-v1.ts";
export type AdaptiveWorkerDependenciesV1=Readonly<{
 store:InvestigationStoreV1;
 openingQuestion:(job:ResearchJobV1)=>Promise<string>;
 readSources:InvestigationReaderV1;
 analyze:InvestigationAnalystV1;
 prepareDeskPass?:DeskPassResearcherV1;
 canPrepareDeskPass?:Parameters<typeof runAdaptiveInvestigationV1>[0]["canPrepareDeskPass"];
 reopen?:InvestigationReopenAuthorityV1;
 verifyReopen?:Parameters<typeof runAdaptiveInvestigationV1>[0]["verifyReopen"];
 /** Only the exact durable standing-policy worker enables this. */
 continuationEnabled?:boolean;
 verifyFinding:IndependentFindingVerifierV1;
 maxNewPasses:number;maxTotalPasses:number;costBudgetUnits:number;
 measureCostUnits?:()=>number;
 /** Trusted case-scoped grant checker; never inferred from the source reader. */
 authorizeModelProcessing?:Parameters<typeof runAdaptiveInvestigationV1>[0]["authorizeModelProcessing"];
}>;
export function createAdaptiveResearchWorkerHandlerV1(
 deps:AdaptiveWorkerDependenciesV1,
):ResearchJobHandlerV1{
 if(typeof deps?.openingQuestion!=="function")
  throw new TypeError("MIZIZI_WORKER_TRUSTED_CASE_QUESTION_REQUIRED");
 return async(job:ResearchJobV1)=>{
  const openingQuestion=await deps.openingQuestion(job);
  const identity:InvestigationIdentityV1={
   caseId:job.caseId,workspaceId:job.workspaceId,openingQuestion
  };
  const investigation=await runAdaptiveInvestigationV1({
   identity,store:deps.store,readSources:deps.readSources,
   analyze:deps.analyze,prepareDeskPass:deps.prepareDeskPass,verifyFinding:deps.verifyFinding,
   maxNewPasses:deps.maxNewPasses,maxTotalPasses:deps.maxTotalPasses,
   costBudgetUnits:deps.costBudgetUnits,measureCostUnits:deps.measureCostUnits,
   authorizeModelProcessing:deps.authorizeModelProcessing,canPrepareDeskPass:deps.canPrepareDeskPass,
   reopen:deps.reopen,verifyReopen:deps.verifyReopen
  });
  // Re-read durable case history: never trust an ephemeral in-memory claim
  // of success after the append transport potentially timed out.
  const passes=await deps.store.read(identity);
  const ids=[...new Set(passes.flatMap(p=>p.sourceReceipts.map(s=>s.sourceId)))];
  if(!deps.continuationEnabled&&ids.length>20)throw new Error("MIZIZI_WORKER_EVIDENCE_REFERENCE_BUDGET");
  // Bounded completion summary; the full checked journal remains private.
  const summary=ids.slice(-20);
  if(deps.continuationEnabled){
   if(!deps.prepareDeskPass||!job.chartContext||investigation.totalPasses!==passes.length||
    investigation.lastFingerprint!==(passes.at(-1)?.fingerprint??null))
    throw Error("MIZIZI_DESK_CONTINUATION_HISTORY_UNCONFIRMED");
   const remaining=Math.max(0,deps.costBudgetUnits-passes.reduce((sum,p)=>sum+p.costUnits,0));
   const canContinue=investigation.disposition==="continue"&&investigation.passesAdded===1&&
    !!investigation.lastFingerprint&&!!investigation.nextQuestion&&remaining>0&&
    passes.length<deps.maxTotalPasses&&job.attempt<job.maxAttempts;
   return {contract:"mizizi.read_only_research_result.v1",caseId:job.caseId,
    status:ids.length?"evidence_recorded":"insufficient_evidence",sourceReferences:summary,
    investigation:{disposition:canContinue?"continue":investigation.disposition==="continue"?"deferred":investigation.disposition,
     totalPasses:passes.length,lastFingerprint:investigation.lastFingerprint,sourceReferenceCount:ids.length}};
  }
  return {contract:"mizizi.read_only_research_result.v1",caseId:job.caseId,
   status:ids.length?"evidence_recorded":"insufficient_evidence",
   sourceReferences:ids};
 };
}

/** The actual service-only composition: existing queue and lease -> immutable
 * case-scoped pass store -> adaptive analyst -> independent source verifier ->
 * existing completion receipt. No second scheduler or Queue authority.
 */
export async function runAdaptiveResearchWorkerCycleV1(input:Readonly<{
 rpc:WorkerRpc;workerId:string;verifySources:ResearchSourceVerifierV1;
 openingQuestion:AdaptiveWorkerDependenciesV1["openingQuestion"];
 readSources:InvestigationReaderV1;analyze:InvestigationAnalystV1;
 verifyFinding:IndependentFindingVerifierV1;
 maxNewPasses:number;maxTotalPasses:number;costBudgetUnits:number;
 measureCostUnits?:()=>number;
 authorizeModelProcessing?:AdaptiveWorkerDependenciesV1["authorizeModelProcessing"];
 chartScope?:ChartResearchScopeV1;
 /** Separate desk composition factory, invoked only after exact lease and
  * original/Registry verification by the existing worker. */
 prepareDeskPassForJob?:(job:ResearchJobV1)=>DeskPassResearcherV1;
 leaseSeconds?:number;limit?:number;now?:()=>number;
}>){
 if(!input||typeof input.verifySources!=="function")
  throw new TypeError("MIZIZI_ADAPTIVE_WORKER_SOURCE_VERIFIER_REQUIRED");
 return runResearchWorkerCycleV1({
  rpc:input.rpc,workerId:input.workerId,verifySources:input.verifySources,
  leaseSeconds:input.leaseSeconds,limit:input.limit,now:input.now,chartScope:input.chartScope,
  research:async(job)=>{
   const store=createLeasedResearchPassStoreV1(input.rpc,job,input.workerId);
   const handler=createAdaptiveResearchWorkerHandlerV1({store,
    openingQuestion:input.openingQuestion,readSources:input.readSources,
    analyze:input.analyze,prepareDeskPass:input.prepareDeskPassForJob?.(job),verifyFinding:input.verifyFinding,
    maxNewPasses:input.maxNewPasses,maxTotalPasses:input.maxTotalPasses,
    costBudgetUnits:input.costBudgetUnits,measureCostUnits:input.measureCostUnits,
    authorizeModelProcessing:input.authorizeModelProcessing});
   return handler(job);
  }
 });
}

/** Reuse the Production Institute assistant's Anthropic Messages provider
 * contract from an authorized server runtime. A model key remains in server
 * configuration and is never sent in the shared worker job or SQL receipts.
 * The actual source reader and independent verifier must be provided by
 * independently trusted components, not the model.
 */
export function runAnthropicAdaptiveResearchWorkerCycleV1(input:Readonly<
 Omit<Parameters<typeof runAdaptiveResearchWorkerCycleV1>[0],"analyze"|"measureCostUnits"|"prepareDeskPassForJob">&{
  anthropic:AnthropicInvestigationOptionsV1
 }
>){
 // The scoped chart context expressly denies external model processing.
 // An open-licence excerpt is not permission to disclose the private question.
 // The future separately authorized chart provider/model composition must
 // establish that authority; never use this generic external-model shortcut.
 if(input?.chartScope!==undefined)
  throw new Error("MIZIZI_CHART_EXTERNAL_MODEL_PERMISSION_REQUIRED");
 const {anthropic,...worker}=input;
 let unconsumedTokenUnits=0;
 const analyze=createAnthropicInvestigationAnalystV1({
  ...anthropic,onUsage:(units)=>{
   unconsumedTokenUnits+=units;
   anthropic.onUsage?.(units);
  }
 });
 return runAdaptiveResearchWorkerCycleV1({
  ...worker,analyze,
  // Consume only the preceding completed provider response. The generic
  // investigation engine's costBudgetUnits are 1,000-token units here,
  // NOT dollars and not complete billing for failed/retried requests.
  measureCostUnits:()=>{
   const used=unconsumedTokenUnits;
   unconsumedTokenUnits=0;
   if(!Number.isSafeInteger(used)||used<1)
    throw new Error("MIZIZI_ANALYST_UNMETERED_PASS_DENIED");
   return used;
  }
 });
}


/** Desk-specific service composition. Keep the previous generic chart-model
 * denial in force. Every job gets its own scope, cost router and independent
 * source/case/envelope authority; no global unscoped analyst or queue.
 * This remains disabled until all trusted callbacks have live, durable
 * implementations and independently proven provider entitlement.
 */
export function runCostRoutedDeskResearchWorkerCycleV1(input:Readonly<
 Omit<Parameters<typeof runAdaptiveResearchWorkerCycleV1>[0],
  "analyze"|"readSources"|"measureCostUnits"|"prepareDeskPassForJob">&{
  deskForJob:(job:ResearchJobV1)=>Omit<Parameters<typeof createCostRoutedDeskAnthropicPassV1>[0],"scope">;
 }
>){
 if(typeof input?.deskForJob!=="function"||typeof input.authorizeModelProcessing!=="function")
  throw new Error("MIZIZI_DESK_INDEPENDENT_MODEL_AUTHORITY_REQUIRED");
 const {deskForJob,...worker}=input;
 return runAdaptiveResearchWorkerCycleV1({...worker,
  readSources:async()=>{throw Error("MIZIZI_DESK_LEGACY_READER_DENIED");},
  analyze:async()=>{throw Error("MIZIZI_DESK_LEGACY_ANALYST_DENIED");},
  prepareDeskPassForJob:job=>createCostRoutedDeskAnthropicPassV1({...deskForJob(job),
   scope:{jobId:job.jobId,caseId:job.caseId,workspaceId:job.workspaceId,
    expectedRevision:job.expectedRevision,workerId:input.workerId,leaseExpiresAt:job.leaseExpiresAt}})
 });
}


export type DurableDeskConfigurationV1=Readonly<
 Pick<Parameters<typeof createDeskResearchDispatcherV1>[0],
 "braveApiKey"|"discovery"|"nativeAccountFingerprint"|"authorizeAcquisition"|"authorizeExamination"|"authorizeInterpretation"|"browser"|"localBrowser"|"youtube">&
 Pick<Parameters<typeof createCostRoutedDeskAnthropicPassV1>[0],
 "anthropic"|"readModelInventory"|"assessRequirement"|"authorizeEnvelope"|"authorizeTool">
>;
/** Actual first durable desk path, restricted to exact chart job. All
 * external finance, custody and tool readback use the real service RPCs.
 * No caller-supplied alternate transport, result receipt, cost callback
 * or source verifier. Trusted host still must provide independent access,
 * envelope, model inventory/quality and tool policy authority; activation
 * additionally requires real account/egress/process acceptance.
 */
export function runDurableDeskResearchWorkerCycleV1(input:Readonly<{
 rpc:WorkerRpc;workerId:string;chartScope:ChartResearchScopeV1;
 openingQuestion:AdaptiveWorkerDependenciesV1["openingQuestion"];
 verifyFinding:IndependentFindingVerifierV1;
 configurationForJob:(job:ResearchJobV1)=>Promise<DurableDeskConfigurationV1>;
 /** Operational mode requires the current owner-issued standing policy. */
 operationalNativeOnly?:boolean;
 maxNewPasses:number;maxTotalPasses:number;costBudgetUnits:number;
 leaseSeconds?:number;now?:()=>number;
}>){
 if(!input?.chartScope||typeof input.rpc!=="function"||
  typeof input.configurationForJob!=="function"||typeof input.verifyFinding!=="function"||
  typeof input.openingQuestion!=="function")
   throw Error("MIZIZI_DURABLE_DESK_TRUSTED_CONFIGURATION_REQUIRED");
 // One bounded pass per lease gives the database an exact, complete
 // dependency set. A later adaptive pass needs a new authorized lease.
 if(input.maxNewPasses!==1)throw Error("MIZIZI_DURABLE_DESK_SINGLE_PASS_LEASE_REQUIRED");
 let active:{job:ResearchJobV1;dispatcher:ReturnType<typeof createDeskResearchDispatcherV1>}|null=null;
 return runResearchWorkerCycleV1({
  rpc:input.rpc,workerId:input.workerId,chartScope:input.chartScope,
  allowDeskContinuation:input.operationalNativeOnly===true,
  leaseSeconds:input.leaseSeconds,limit:1,now:input.now,
  verifySources:async(job,refs)=>{
   if(!active||active.job.jobId!==job.jobId||active.job.caseId!==job.caseId||
    active.job.workspaceId!==job.workspaceId||active.job.expectedRevision!==job.expectedRevision||
    active.job.leaseExpiresAt!==job.leaseExpiresAt)throw Error("MIZIZI_DURABLE_DESK_SOURCE_SCOPE_DENIED");
   return active.dispatcher.verifySources(job,refs);
  },
  research:async(job)=>{
   if(!job.chartContext||!job.chartRegistryDiscovery)
    throw Error("MIZIZI_DURABLE_DESK_CHART_PREFLIGHT_REQUIRED");
   // Existing worker has independently verified chart originals and Registry
   // discovery before this callback. Never allow caller transport overrides.
   const config=await input.configurationForJob(job);
   const scope={jobId:job.jobId,caseId:job.caseId,workspaceId:job.workspaceId,
    expectedRevision:job.expectedRevision,workerId:input.workerId,leaseExpiresAt:job.leaseExpiresAt};
   const operational=input.operationalNativeOnly?await readOperationalNativeDeskPolicyV1(input.rpc,scope,input.now??Date.now):null;
   if(input.operationalNativeOnly&&!operational)throw Error("MIZIZI_DESK_OPERATIONAL_POLICY_DENIED");
   if(operational&&config.browser)throw Error("MIZIZI_DESK_OPERATIONAL_BROWSER_UNQUALIFIED");
   if(config.localBrowser&&(!operational||!operational.toolNames.includes("browse_page")))
    throw Error("MIZIZI_DESK_LOCAL_BROWSER_POLICY_REQUIRED");
   const factualNoteSubject=operational?{membershipSha256:job.chartContext.membershipSha256,observationSha256:job.chartContext.observationSha256}:undefined;
   let modelAuthority:ReturnType<typeof createDurableDeskModelAuthorityV1>;
   let transientModelConsultation=false;
   const dispatcher=createDeskResearchDispatcherV1({
    rpc:input.rpc,scope,factualNoteSubject,braveApiKey:config.braveApiKey,discovery:config.discovery,
    youtube:operational?.toolNames.includes("query_provider")?config.youtube:undefined,
    allowTransientModelConsultation:()=>transientModelConsultation,
    transientProviderCredentialSha256:operational?.credentialSha256,
    requirePublicMethodEligibility:operational?.publicWebTransientAllowed===true,
    authorizeInterpretation:config.authorizeInterpretation,
    nativeAccountFingerprint:config.nativeAccountFingerprint,
    authorizeAcquisition:config.authorizeAcquisition,authorizeExamination:config.authorizeExamination,
    browser:config.browser,localBrowser:config.localBrowser,
    authorizeInteractiveCall:(...args)=>modelAuthority.authorizeTool(...args),sharedNativeReuse:operational?.toolNames.includes("read_page")===true,
    sharedNativeSearch:operational?.sharedNativeAutoAllowed===true,
    allowSameCaseRecall:operational?.toolNames.includes("recall_evidence")===true,now:input.now});
   modelAuthority=createDurableDeskModelAuthorityV1({rpc:input.rpc,scope,factualNoteSubject,
    discoveryHosts:dispatcher.discoveryHosts,authorizeEnvelope:config.authorizeEnvelope,authorizeTool:config.authorizeTool,
    allowNotebook:operational?.publicWebTransientAllowed===true||operational?.toolNames.includes("query_provider")===true,now:input.now});
   const anthropic={apiKey:config.anthropic.apiKey,workspaceId:config.anthropic.workspaceId};
   const finance=createDeskResourceBudgetV1({rpc:input.rpc,now:input.now}).modelFinance(anthropic);
   // API snippet text must never enter an asynchronous/batch inference path.
   const batch=operational&&!operational.toolNames.includes("query_provider")?
    createDeskAsyncOpeningBatchV1({rpc:input.rpc,credential:anthropic,now:input.now}):undefined;
   const readModelInventory=async()=>{
    const models=await config.readModelInventory();
    return operational?models.filter(m=>operational.modelIds.includes(m.model)):models;
   };
   const enabledTools=operational?dispatcher.enabledTools.filter(t=>operational.toolNames.includes(t)):dispatcher.enabledTools;
   let eligibleTools=enabledTools;
   const canPrepareDeskPass:NonNullable<AdaptiveWorkerDependenciesV1["canPrepareDeskPass"]>=async(_id,_question,history)=>{
    const available=await dispatcher.restoreJournalHistory(history);
    eligibleTools=enabledTools.filter(t=>available.includes(t));
    const isDiscovery=(t:string)=>t==="search_web"||t==="search_news"||t==="recall_evidence";
    // No previous-lease lead or source is authorized in the opening envelope.
    // If recovery removed every opening discovery route, preserve the prior
    // journal and defer before model selection, finance, or network activity.
    if(history.length&&enabledTools.some(isDiscovery)&&!eligibleTools.some(isDiscovery)){
     if(operational?.adaptiveFollowupsAllowed===true)return false;
     throw Error("MIZIZI_DESK_HISTORY_NO_AVAILABLE_AVENUE");
    }
    return true;
   };
   const createDeskPass=(factualNoteReadback?:DeskFactualNoteReadbackV1,writeNotebook=false)=>{
    transientModelConsultation=writeNotebook;
    return createCostRoutedDeskAnthropicPassV1({
    scope,anthropic,enabledTools:eligibleTools,
    // Always consult existing async intent in operational mode, including
    // after a policy change. The SQL opt-in is default false.
    asyncOpeningBatch:factualNoteReadback||writeNotebook?undefined:batch,factualNoteReadback,writeNotebook,readModelInventory,
    assessRequirement:config.assessRequirement,...modelAuthority,...finance,executeTool:dispatcher.executeTool,
    verifyToolReceipt:dispatcher.verifyToolReceipt,authorizeSource:dispatcher.authorizeSource,discoveryHosts:dispatcher.discoveryHosts,now:input.now});};
   const labels=job.chartContext.positions,first=labels[0];
   const query=first?.artist&&labels.every(p=>p.title===first.title&&p.artist===first.artist)?first.title+" "+first.artist:null;
   const compact=batch?createDeskRetainedBatchPassV1({rpc:input.rpc,scope,credential:anthropic,batch,dispatcher,
    query,readModelInventory,assessRequirement:config.assessRequirement,finance,
    authorizeEnvelope:config.authorizeEnvelope,authorizeTool:modelAuthority.authorizeTool,now:input.now}):null;
   const prepareDeskPass:DeskPassResearcherV1=async(id,question,history)=>{
    try{
     if(operational?.toolNames.includes("query_provider")===true)
      return await createDeskPass(undefined,true)(id,question,history);
     // Search-only authority cannot admit source content. Spend no model
     // tokens to decide whether to search or interpret unverified titles.
     // Keep existing in-flight batch recovery ahead of a new discovery.
     const tool=operational?.toolNames[0];
     if(operational&&batch&&history.length===0&&query&&operational.toolNames.length===1&&
      (tool==="search_web"||tool==="search_news")&&dispatcher.enabledTools.includes(tool)&&
      operational.questionSha256s.includes(operationalHash(question))&&
      (await batch.plan(scope,question)).state==="disabled"){
      return await runDeskDiscoveryOnlyPassV1({scope,query,operation:tool,
       authorizeTool:modelAuthority.authorizeTool,executeTool:dispatcher.executeTool,
       verifyToolReceipt:dispatcher.verifyToolReceipt,now:input.now});
     }
     // Never replace an existing paid or uncertain batch intent with a new
     // note-bearing synchronous request. Existing recovery retains priority.
     if(factualNoteSubject&&batch){
      const plan=await batch.plan(scope,question);
      if(plan.state==="disabled"||plan.state==="available"){
       const packet=await readDeskFactualNotesV1(input.rpc,scope,factualNoteSubject,input.now??Date.now);
       if(packet.notes.length)return await createDeskPass(packet,operational?.publicWebTransientAllowed===true)(id,question,history);
       // Keep existing paid/uncertain batch intent and qualified batch routes.
       // Only the synchronous, batch-disabled path uses the new notebook schema.
       if(plan.state==="disabled"&&operational?.publicWebTransientAllowed===true)
        return await createDeskPass(undefined,true)(id,question,history);
      }
     }
     return (compact?await compact(id,question,history):null)??await createDeskPass()(id,question,history);
    }finally{await dispatcher.closeInteractive();}
   };
   if(job.reopenEventId&&!operational)throw Error("MIZIZI_DESK_REOPEN_OPERATIONAL_POLICY_REQUIRED");
   const reopen=job.reopenEventId?await readCurrentDeskReopeningEventV1(input.rpc,scope,job.reopenEventId):undefined;
   const verifyReopen:AdaptiveWorkerDependenciesV1["verifyReopen"]=job.reopenEventId?
    async(event,id,previous)=>{
     if(id.caseId!==job.caseId||id.workspaceId!==job.workspaceId||(previous?.fingerprint??(event.reopeningMode==='terminal_retry'?'0'.repeat(64):null))!==event.predecessorFingerprint)return false;
     const fresh=await readCurrentDeskReopeningEventV1(input.rpc,scope,job.reopenEventId!);
     return !!fresh&&fresh.sourceEventRef===event.sourceEventRef&&fresh.eventSha256===event.eventSha256&&
      fresh.predecessorFingerprint===event.predecessorFingerprint&&fresh.question===event.question&&
      fresh.reopeningMode===event.reopeningMode;
    }:undefined;
   active={job,dispatcher};
   return createAdaptiveResearchWorkerHandlerV1({
    store:guardDeskResearchPassStoreV1(createLeasedResearchPassStoreV1(input.rpc,job,input.workerId),dispatcher.verifyJournalPass),
    openingQuestion:input.openingQuestion,readSources:async()=>{throw Error("MIZIZI_DESK_LEGACY_READER_DENIED");},
    analyze:async()=>{throw Error("MIZIZI_DESK_LEGACY_ANALYST_DENIED");},prepareDeskPass,
    verifyFinding:input.verifyFinding,authorizeModelProcessing:dispatcher.authorizeModelProcessing,canPrepareDeskPass,
    continuationEnabled:operational?.adaptiveFollowupsAllowed===true,reopen,verifyReopen,
    maxNewPasses:input.maxNewPasses,maxTotalPasses:input.maxTotalPasses,costBudgetUnits:input.costBudgetUnits})(job);
  }
 });
}

/** Current service lease is the only source of event authority. Never infer
 * an event from the model, manifest, old job result, or caller question. */
export async function readCurrentDeskReopeningEventV1(rpc:WorkerRpc,scope:DeskSearchScopeV1,eventId:string):Promise<InvestigationReopenAuthorityV1|undefined>{
 const reply=await rpc("mizizi_read_desk_reopening_event_v1",{p_scope:scope});
 if(!reply||reply.error)throw Error("MIZIZI_DESK_REOPEN_READ_UNCONFIRMED");
 if(reply.data===null)return undefined;
 const event=reply.data as InvestigationReopenAuthorityV1;
 const sha=/^[a-f0-9]{64}$/,uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
 if(!event||(Object.keys(event).sort().join(",")!=="eventSha256,predecessorFingerprint,question,sourceEventRef"&&
  Object.keys(event).sort().join(",")!=="eventSha256,predecessorFingerprint,question,reopeningMode,sourceEventRef")||
  (event.reopeningMode!==undefined&&event.reopeningMode!=="terminal_retry")||
  !uuid.test(eventId)||event.sourceEventRef!==eventId||!sha.test(event.eventSha256)||!sha.test(event.predecessorFingerprint)||
  typeof event.question!=="string"||event.question.length<8||event.question.length>500||event.question.trim()!==event.question||
  /[\p{Cc}\p{Cf}]/u.test(event.question))throw Error("MIZIZI_DESK_REOPEN_SCOPE_DENIED");
 return Object.freeze({...event});
}

/** Server-only operational entrypoint, with optional qualified local Chromium. Reuses the existing exact job
 * worker. No second queue, transport override, owner credential, or default
 * live entitlement. Its chartScope preflight must independently prove the
 * deployed environment, provider account and constrained runtime.
 */
type OperationalNativeDeskPolicyV1=Readonly<{
 revision:number;scope:DeskSearchScopeV1;credentialSha256:string;modelIds:readonly string[];
 questionSha256s:readonly string[];toolNames:readonly string[];maxRounds:number;maxRequestBytes:number;
 adaptiveFollowupsAllowed:boolean;publicQueryTerms:readonly string[];sharedNativeAutoAllowed?:boolean;
 publicWebTransientAllowed?:boolean;
 operationInterpretationRule?:{kind:string;operations:readonly string[];
  sourceUseRef:string;providerProcessingRef:string;credentialSha256:string}|null;
 accessRules:readonly Readonly<{host:string;pathPrefix:string;custodyRevision:number;operations:readonly string[]}>[];
 validUntil:string;
}>;
const operationalHash=(value:string)=>createHash("sha256").update(value).digest("hex");
async function readOperationalNativeDeskPolicyV1(rpc:WorkerRpc,scope:DeskSearchScopeV1,now:()=>number):Promise<OperationalNativeDeskPolicyV1|null>{
 const reply=await rpc("mizizi_read_desk_operational_policy_v1",{p_scope:scope});
 if(!reply||reply.error||!reply.data)return null;
 const p=reply.data as OperationalNativeDeskPolicyV1;
 const sha=/^[0-9a-f]{64}$/;
 if(!p.scope||Object.keys(scope).some(k=>p.scope[k as keyof DeskSearchScopeV1]!==scope[k as keyof DeskSearchScopeV1])||
  !Number.isSafeInteger(p.revision)||p.revision<1||!sha.test(p.credentialSha256)||
  !Array.isArray(p.modelIds)||p.modelIds.length<1||p.modelIds.length>5||p.modelIds.some(m=>! /^[A-Za-z0-9._:-]{3,100}$/.test(m))||
  !Array.isArray(p.questionSha256s)||p.questionSha256s.length<1||p.questionSha256s.length>8||p.questionSha256s.some(q=>!sha.test(q))||
  (p.sharedNativeAutoAllowed!==undefined&&typeof p.sharedNativeAutoAllowed!=="boolean")||
  (p.publicWebTransientAllowed!==undefined&&typeof p.publicWebTransientAllowed!=="boolean")||
  (p.operationInterpretationRule!=null&&(
   p.operationInterpretationRule.kind!=="bounded_public_research_v1"||
   !Array.isArray(p.operationInterpretationRule.operations)||
   p.operationInterpretationRule.operations.length<1||
   p.operationInterpretationRule.operations.some(x=>!["native_text","browser_text","pdf_visual","browser_visual"].includes(x))||
   typeof p.operationInterpretationRule.sourceUseRef!=="string"||
   typeof p.operationInterpretationRule.providerProcessingRef!=="string"||
   p.operationInterpretationRule.credentialSha256!==p.credentialSha256))||
  typeof p.adaptiveFollowupsAllowed!=="boolean"||!Array.isArray(p.publicQueryTerms)||
  p.publicQueryTerms.length>32||new Set(p.publicQueryTerms).size!==p.publicQueryTerms.length||
  p.publicQueryTerms.some(t=>typeof t!=="string"||t.length<1||t.length>80||t.trim()!==t||/[\p{Cc}\p{Cf}]/u.test(t))||
  (!p.adaptiveFollowupsAllowed&&p.publicQueryTerms.length>0)||
  !Array.isArray(p.toolNames)||p.toolNames.length<1||p.toolNames.some(t=>!["search_web","search_news","read_page","read_document","browse_page","inspect_visual","recall_evidence","query_provider"].includes(t))||
  !Number.isSafeInteger(p.maxRounds)||p.maxRounds<1||p.maxRounds>5||
  !Number.isSafeInteger(p.maxRequestBytes)||p.maxRequestBytes<1||p.maxRequestBytes>3200000||
  !Array.isArray(p.accessRules)||p.accessRules.length>20||p.accessRules.some(x=>!x||typeof x.host!=="string"||
   typeof x.pathPrefix!=="string"||!/^\/[A-Za-z0-9_./~-]+\/$/.test(x.pathPrefix)||
   !Number.isSafeInteger(x.custodyRevision)||x.custodyRevision<1||!Array.isArray(x.operations)||
   x.operations.some(op=>!["native_acquire","native_text","browser_render","browser_request","browser_text","browser_visual","pdf_visual"].includes(op)))||
  !Number.isFinite(Date.parse(p.validUntil))||Date.parse(p.validUntil)<=now()||
  Date.parse(p.validUntil)>Date.parse(scope.leaseExpiresAt))return null;
 return p;
}
export function runOperationalDeskResearchWorkerCycleV1(input:Readonly<
 Omit<Parameters<typeof runDurableDeskResearchWorkerCycleV1>[0],"configurationForJob"|"operationalNativeOnly"|"maxNewPasses">&{
  credentials:Pick<DurableDeskConfigurationV1,"anthropic"|"braveApiKey"|"discovery"|"nativeAccountFingerprint">&
    Readonly<{youtube?:Readonly<{
      apiKey:string;googleProjectId:"wakilisha-500518";credentialSha256:string;
      sourceReviewSha256:string;providerReviewSha256:string;
      sourceReviewRef:string;providerReviewRef:string
    }>}>;
  readModelInventory:DurableDeskConfigurationV1["readModelInventory"];
  assessRequirement:DurableDeskConfigurationV1["assessRequirement"];
  localBrowser?:DeskLocalBrowserHostV1;
  interpretationReviews?:DeskOperationReviewsV1;
 }
>){
 const {credentials,readModelInventory,assessRequirement,localBrowser,interpretationReviews,...worker}=input;
 const now=input.now??Date.now;
 // The owner policy and existing monetary/entitlement ledgers remain
 // independent of the worker. Local browser activation additionally needs
 // an independently qualified isolated host, not self-issued grants.
 return runDurableDeskResearchWorkerCycleV1({...worker,operationalNativeOnly:true,maxNewPasses:1,
  configurationForJob:async job=>{
   const scope={jobId:job.jobId,caseId:job.caseId,workspaceId:job.workspaceId,expectedRevision:job.expectedRevision,
    workerId:input.workerId,leaseExpiresAt:job.leaseExpiresAt};
   const initial=await readOperationalNativeDeskPolicyV1(input.rpc,scope,now);
   const credentialSha256=operationalHash(JSON.stringify(["mizizi:anthropic:credential:v1",
    credentials.anthropic.workspaceId??null,credentials.anthropic.apiKey]));
   if(!initial||initial.credentialSha256!==credentialSha256||!job.chartContext)
    throw Error("MIZIZI_DESK_OPERATIONAL_CONFIGURATION_DENIED");
   // Exact signed founder self-review artifacts; no claim of structural independence.
   const yt=credentials.youtube;
   const ytSourceSha="18eb2d41decbfaf612ff8e96694613f45e9e2c8ad64fab3f7c81e3c0056dfc33";
   const ytProviderSha="80f1fa5edc0400f069b3e6c2acef242c799ffa73f9f9d923980c2894d1b13e97";
   const ytGoogleSha="6745556391d006171d893cba071ce5f513c589d225af714702468b8986bc9c8a";
   const ytReviewEnd=Date.parse("2026-11-30T08:35:39.000Z");
   const ytSourceRef="desk-source-review:sha256:"+ytSourceSha;
   const ytProviderRef="desk-provider-review:sha256:"+ytProviderSha;
   if(initial.toolNames.includes("query_provider")&&(!yt||
    yt.credentialSha256!==ytGoogleSha||yt.sourceReviewSha256!==ytSourceSha||
    yt.providerReviewSha256!==ytProviderSha||
    yt.sourceReviewRef!==ytSourceRef||yt.providerReviewRef!==ytProviderRef||
    now()>=ytReviewEnd))throw Error("MIZIZI_DESK_YOUTUBE_REVIEW_OR_CREDENTIAL_UNQUALIFIED");
   const fresh=async(candidate:DeskSearchScopeV1)=>{
    if(Object.keys(scope).some(k=>candidate[k as keyof DeskSearchScopeV1]!==scope[k as keyof DeskSearchScopeV1]))return null;
    const p=await readOperationalNativeDeskPolicyV1(input.rpc,scope,now);
    return p&&p.revision===initial.revision&&p.credentialSha256===credentialSha256?p:null;
   };
   const allowedUrl=(p:OperationalNativeDeskPolicyV1,url:string,operation:string)=>{
    try{
     const u=new URL(url);
     const browserOperation=operation.startsWith("browser_");
     // No source permission is synthesized here. The independent access RPC,
     // pinned resolver, transport, resource budget and custody checks remain.
     if(p.publicWebTransientAllowed===true&&(["native_acquire","native_text","browser_request","browser_render","browser_text"].includes(operation)||
      ["pdf_visual","browser_visual"].includes(operation)&&Array.isArray(p.operationInterpretationRule?.operations)&&p.operationInterpretationRule!.operations.includes(operation))){
      return u.href===url&&u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&!u.hash&&
       url.length<=2048&&!/[\\\p{Cc}\p{Cf}]/u.test(url)&&
       !/%(?:2e|2f|5c|25)/i.test(u.pathname)&&
       ![...u.searchParams.keys()].some(k=>/(?:token|signature|password|passwd|secret|credential|session|api[-_]?key|authorization|^sig$|^auth$|^key$|^x-amz-|^x-goog-)/i.test(k));
     }
     return u.href===url&&u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&!u.hash&&
      (browserOperation?/^\/[A-Za-z0-9_./~%:-]+$/.test(u.pathname)&&!/%(?:2e|2f|5c|25)/i.test(u.pathname):
       !u.search&&/^\/[A-Za-z0-9_./~-]+$/.test(u.pathname))&&
      !u.pathname.split("/").some(x=>x==="."||x==="..")&&
      p.accessRules.some(x=>x.host===u.hostname&&u.pathname.startsWith(x.pathPrefix)&&x.operations.includes(operation));
    }catch{return false;}
   };
   const publicLabels=[...new Set(job.chartContext.positions.flatMap(x=>[x.title,...(x.artist?[x.title+" "+x.artist]:[])]))];
   const queryAllowed=(p:OperationalNativeDeskPolicyV1,q:string)=>q.length>=3&&q.length<=300&&q.trim()===q&&
    !/[\p{Cc}\p{Cf}]/u.test(q)&&publicLabels.some(label=>q===label||
     p.adaptiveFollowupsAllowed&&p.publicQueryTerms.some(term=>q===label+" "+term));
   const questionAllowed=async(p:OperationalNativeDeskPolicyV1,question:string)=>{
    if(p.questionSha256s.includes(operationalHash(question)))return true;
    if(!p.adaptiveFollowupsAllowed||question.length<8||question.length>500||question.trim()!==question||
      /[\p{Cc}\p{Cf}]/u.test(question))return false;
    const identity={caseId:job.caseId,workspaceId:job.workspaceId,openingQuestion:question};
    const history=await createLeasedResearchPassStoreV1(input.rpc,job,input.workerId).read(identity);
    const latest=history.at(-1);
    return !!latest&&latest.decision.action==="continue"&&latest.decision.nextQuestion===question&&
     Array.isArray(latest.deskToolReceipts);
   };
   // Live custody and standing policy, not a caller assertion, grant each
   // Google API request and each separate snippet-to-Anthropic decision.
   const youtubePolicy=async(candidate:DeskSearchScopeV1)=>{
    const standing=await fresh(candidate);
    if(!standing||!standing.toolNames.includes("query_provider")||!yt||now()>=ytReviewEnd)
     return null;
    const reply=await input.rpc("mizizi_read_desk_custody_policy_v1",{
     p_scope:scope,p_host:"www.googleapis.com"});
    if(!reply||reply.error||!reply.data)return null;
    const c=reply.data as {host:string;sourceFamily:string;authorityRef:string;
     privateResearchAllowed:boolean;externalModelProcessingAllowed:boolean;
     excerptRetentionAllowed:boolean;transientProviderProcessingRef:string|null;
     transientProviderCredentialSha256:string|null;validUntil:string;revision:number};
    if(c.host!=="www.googleapis.com"||c.sourceFamily!=="public_web"||
     c.authorityRef!==ytSourceRef||c.transientProviderProcessingRef!==ytProviderRef||
     c.transientProviderCredentialSha256!==credentialSha256||
     c.privateResearchAllowed!==true||c.externalModelProcessingAllowed!==true||
     c.excerptRetentionAllowed!==false||!Number.isSafeInteger(c.revision)||c.revision<1)return null;
    const expiry=Math.min(Date.parse(standing.validUntil),Date.parse(c.validUntil),
     Date.parse(scope.leaseExpiresAt),ytReviewEnd);
    if(!Number.isFinite(expiry)||expiry<=now())return null;
    return {standing,c,validUntil:new Date(expiry).toISOString()};
   };
   const checkedYoutube=yt?{...yt,
    observations:job.chartContext.positions.map(pos=>({
     source_key:pos.source_key,title:pos.title,artist:pos.artist,
     provider_track_id:pos.provider_track_id})),
    authorize:async(binding:Record<string,unknown>,requestSha256:string)=>{
     if(!binding||binding.credentialSha256!==ytGoogleSha||
      binding.sourceReviewSha256!==ytSourceSha||
      binding.providerReviewSha256!==ytProviderSha||
      binding.observationSha256!==job.chartContext.observationSha256||
      binding.membershipSha256!==job.chartContext.membershipSha256||
      JSON.stringify(binding.scope)!==JSON.stringify(scope)||
      !/^[a-f0-9]{64}$/.test(requestSha256))return null;
     const policy=await youtubePolicy(scope);
     return policy?{allowed:true,requestSha256,
      policyRef:"desk-youtube:"+policy.c.revision+":"+policy.standing.revision,
      validUntil:policy.validUntil}:null;
    },
    approveInterpretation:async(binding:Record<string,unknown>)=>{
     if(binding.credentialSha256!==ytGoogleSha||
      binding.sourceReviewSha256!==ytSourceSha||
      binding.providerReviewSha256!==ytProviderSha||
      JSON.stringify(binding.scope)!==JSON.stringify(scope)||
      !/^[A-Za-z0-9_-]{11}$/.test(String(binding.videoId??""))||
      !/^UC[A-Za-z0-9_-]{22}$/.test(String(binding.channelId??""))||
      !/^[a-f0-9]{64}$/.test(String(binding.descriptionSha256??"")))return null;
     const policy=await youtubePolicy(scope);
     return policy?{allowed:true,requestSha256:binding.requestSha256,
      validUntil:policy.validUntil}:null;
    }
   }:undefined;
   return {...credentials,...(initial.toolNames.includes("query_provider")?{youtube:checkedYoutube}:{}),readModelInventory,assessRequirement,
    ...(localBrowser?{localBrowser:{...localBrowser,
     authorizeAccess:async(candidate:DeskSearchScopeV1,url:string,operation:string)=>{
      const p=await fresh(candidate);return !!p&&allowedUrl(p,url,operation);
     },
     authorizeQuery:async(candidate:DeskSearchScopeV1,query:string)=>{
      const p=await fresh(candidate);return !!p&&queryAllowed(p,query);
     }
    }}:{}),
    authorizeAcquisition:async(candidate,url)=>{
     const p=await fresh(candidate);
     return p&&allowedUrl(p,url,"native_acquire")?{policyRef:"desk-operational:"+p.revision,
      validUntil:p.validUntil,acquisitionAllowed:true as const,zeroIncrementalSpendAllowed:true as const}:null;
    },
    authorizeInterpretation:async(binding)=>{
     const p=await fresh(binding.scope);
     return qualifyDeskOperationSourceReviewV1(interpretationReviews,binding,p,now());
    },
    authorizeExamination:async(candidate,binding)=>{
     const p=await fresh(candidate);
     const operation=binding.mode==="browser_visual"?"browser_visual":binding.mode==="pdf_visual"?"pdf_visual":
      binding.representation==="rendered_dom_not_original_response"?"browser_text":
      binding.representation==="native_response_bytes"?"native_text":null;
     return !!p&&!!operation&&typeof binding.finalUrl==="string"&&
      typeof binding.sha256==="string"&&/^[0-9a-f]{64}$/.test(binding.sha256)&&
      allowedUrl(p,binding.finalUrl,operation);
    },
    authorizeEnvelope:async(binding,body)=>{
     const p=await fresh(binding.scope);
     return p&&binding.credentialSha256===credentialSha256&&p.modelIds.includes(binding.model)&&
      await questionAllowed(p,binding.question)&&binding.round<=p.maxRounds&&
      binding.requestBytes<=p.maxRequestBytes&&Buffer.byteLength(body,"utf8")===binding.requestBytes&&
      operationalHash(body)===binding.bodySha256?
      {requestSha256:binding.requestSha256,policyRef:"desk-operational:"+p.revision,
       validUntil:p.validUntil,modelDisclosureAllowed:true as const}:null;
    },
    authorizeTool:async(candidate,call,callSha256)=>{
     const p=await fresh(candidate);
     return !!p&&p.toolNames.includes(call.name)&&operationalHash(JSON.stringify({scope:candidate,call}))===callSha256&&
      (!["search_web","search_news"].includes(call.name)||typeof call.input.query==="string"&&queryAllowed(p,call.input.query))&&
      (call.name!=="recall_evidence"||call.input.query==="case evidence")&&
      (call.name!=="browse_page"||typeof call.input.query==="string"&&(call.input.query===""||queryAllowed(p,call.input.query)));
    }
   };
  }
 });
}

/** Compatibility entrypoint: no local browser is supplied. */
export function runOperationalNativeDeskResearchWorkerCycleV1(input:Omit<Parameters<typeof runOperationalDeskResearchWorkerCycleV1>[0],"localBrowser">){
 return runOperationalDeskResearchWorkerCycleV1(input);
}

/** Bounded cohort invocation of the existing durable worker. The caller
 * supplies already authorized exact job scopes; this does not admit jobs,
 * combine recording identities, reuse cross-case evidence, or create a queue.
 * Sequential execution preserves existing per-case lease and finance checks.
 * Share the Registry title discovery index and optionally derive an offline
 * core-source gap plan before claims. Plan ordering is advisory only;
 * neither source acquisition nor disclosure authority is obtained here.
 */
export async function runDurableDeskResearchWorkerCohortV1(input:Readonly<
 Omit<Parameters<typeof runDurableDeskResearchWorkerCycleV1>[0],"chartScope">&{
  chartScopes:readonly ChartResearchScopeV1[];
  /** Trusted caller's exact case observations from current private material.
   * Archive publisher/signature qualification remains the caller's duty.
   * No ISRC from chart labels; never turn an offline hit into identity. */
  corePlanning?:Readonly<{
   observations:readonly Readonly<{caseId:string;membershipSha256:string;observationSha256:string;title:string;artist:string|null}>[];
  }&({directory:string;manifest:Parameters<typeof discoverMusicBrainzCoreCohortV1>[0]["manifest"]}|
   {archiveDirectory:string;keyring:string;scratchDirectory:string;maxExtractBytes:number})>;
 }
>){
 const {chartScopes,corePlanning,...worker}=input;
 if(!Array.isArray(chartScopes)||chartScopes.length<1||chartScopes.length>1000||
  chartScopes.some(s=>!s||s.registryCatalogueCohort!==undefined||
    s.workspaceId!==chartScopes[0].workspaceId||s.registryClient!==chartScopes[0].registryClient)||
  new Set(chartScopes.map(s=>s.jobId)).size!==chartScopes.length||
  new Set(chartScopes.map(s=>s.caseId)).size!==chartScopes.length)
   throw Error("MIZIZI_DESK_COHORT_SCOPE_DENIED");
 const catalogue=createCharts2RegistryCatalogueCohortV1(chartScopes[0].registryClient,{now:input.now??Date.now});
 let orderedScopes=[...chartScopes],planningSummary:Readonly<{snapshotRef:string;tasks:number;sharedTasks:number;subjects:number}>|undefined;
 const observationByCase=new Map<string,NonNullable<typeof corePlanning>["observations"][number]>();
 if(corePlanning!==undefined){
  const observations=corePlanning?.observations;
  const sha=/^[a-f0-9]{64}$/;
  if(!Array.isArray(observations)||observations.length!==chartScopes.length)
   throw Error("MIZIZI_DESK_COHORT_PLAN_SCOPE_DENIED");
  const scopeIds=new Set(chartScopes.map(s=>s.caseId));
  for(const o of observations){
   if(!o||!scopeIds.has(o.caseId)||observationByCase.has(o.caseId)||
    !sha.test(o.membershipSha256)||!sha.test(o.observationSha256)||
    typeof o.title!=="string"||(o.artist!==null&&typeof o.artist!=="string"))
    throw Error("MIZIZI_DESK_COHORT_PLAN_SCOPE_DENIED");
   observationByCase.set(o.caseId,Object.freeze({...o}));
  }
  const recordings=[...observationByCase.values()].sort((a,b)=>a.caseId.localeCompare(b.caseId)).map(o=>({
    recordingId:o.caseId,title:o.title,artist:o.artist,isrc:null}));
  // Raw tables remain useful offline candidate fixtures. Operational
  // composition may not substitute a self-issued extraction manifest.
  if(worker.operationalNativeOnly===true&&!("archiveDirectory" in corePlanning))
   throw Error("MIZIZI_DESK_COHORT_SIGNED_ARCHIVE_REQUIRED");
  const result="archiveDirectory" in corePlanning?
   await discoverQualifiedMusicBrainzCoreCohortV1({...corePlanning,recordings}):
   await discoverMusicBrainzCoreCohortV1({directory:corePlanning.directory,manifest:corePlanning.manifest,recordings});
  const plan=result.acquisitionPlan,scopeById=new Map(chartScopes.map(s=>[s.caseId,s]));
  if(plan.orderedSubjectIds.length!==chartScopes.length||new Set(plan.orderedSubjectIds).size!==chartScopes.length||
   plan.orderedSubjectIds.some(id=>!scopeById.has(id)))
   throw Error("MIZIZI_DESK_COHORT_PLAN_PARTITION_DENIED");
  orderedScopes=plan.orderedSubjectIds.map(id=>scopeById.get(id)!);
  planningSummary=Object.freeze({snapshotRef:plan.snapshotRef,tasks:plan.tasks.length,
   sharedTasks:plan.tasks.filter(t=>t.subjectIds.length>1).length,subjects:plan.subjects.length});
 }
 const totals={recovered:0,claimed:0,succeeded:0,failed:0,continued:0};
 for(const scope of orderedScopes){
  const result=await runDurableDeskResearchWorkerCycleV1({...worker,
    configurationForJob:async job=>{
     if(corePlanning!==undefined){
      const o=observationByCase.get(job.caseId),c=job.chartContext;
      if(!o||!c||c.membershipSha256!==o.membershipSha256||c.observationSha256!==o.observationSha256||
       !c.positions.some(p=>p.title===o.title&&p.artist===o.artist))
       throw Error("MIZIZI_DESK_COHORT_PLAN_CONTEXT_CHANGED");
     }
     return worker.configurationForJob(job);
    },
    chartScope:{...scope,registryCatalogueCohort:catalogue}});
  totals.recovered+=result.recovered;totals.claimed+=result.claimed;
  totals.succeeded+=result.succeeded;totals.failed+=result.failed;totals.continued+=result.continued??0;
 }
 return Object.freeze({contract:"mizizi.durable_desk_cohort.v1" as const,
  requested:chartScopes.length,...totals,...(planningSummary?{planning:planningSummary}:{})});
}
