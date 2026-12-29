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
import { obj, sha, parsePolicy, RESEARCH_PROVIDERS, researchApple,researchSpotify,researchMusicBrainz,researchYouTube,researchWeb,
 type Candidate,type RecordingResearchPolicy,type ResearchSubject,type ResearchIO,type Provider } from "./recording-research-sources-v1";
import { planRecordingResearchV2 } from "./recording-research-plan-v2";
import { projectDiscographyResearchContextV2 } from "./recording-discography-reuse-v1";

type Query=(sql:string,params:readonly unknown[])=>Promise<{rows:Record<string,unknown>[];rowCount:number|null}>;
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const list=(v:unknown)=>Array.isArray(v)?v.map(obj):[];
const one=(x:Awaited<ReturnType<Query>>)=>{if(x.rowCount!==1||x.rows.length!==1)throw new Error("MIZIZI_RESEARCH_EXPECTED_RECEIPT");return obj(x.rows[0].result);};
const scalar=(x:Awaited<ReturnType<Query>>)=>{if(x.rowCount!==1||x.rows.length!==1)throw new Error("MIZIZI_RESEARCH_EXPECTED_RECEIPT");return x.rows[0].result;};
/** Mirror the SQL assessment's explicit dispositions. A direct authoritative
 * source or reviewed lead may stand alone; ordinary corroboration needs two. */
export function validateIsrcAdmissionV2(value:unknown){
 const a=obj(value), disposition=a.disposition;
 const minimum=disposition==="direct"||disposition==="reviewed"?1:disposition==="corroborated"?2:Infinity;
 if(a.status!=="admitted"||typeof a.decisionId!=="string"||!UUID.test(a.decisionId)||
    !Array.isArray(a.evidenceIds)||a.evidenceIds.length<minimum||a.evidenceIds.length>20||
    a.evidenceIds.some(x=>typeof x!=="string"||!UUID.test(x)))
   throw new Error("MIZIZI_ISRC_ADMISSION_UNCONFIRMED");
 return {decisionId:a.decisionId,evidenceIds:a.evidenceIds as string[],disposition:disposition as "direct"|"reviewed"|"corroborated"};
}
const READ="select mizizi_private.read_recording_research_job_v1($1::uuid,$2::text) as result";
const WRITE="select mizizi_private.record_recording_research_observation_v1($1::uuid,$2::text,$3::text,$4::text,$5::text,$6::text,$7::jsonb,$8::text) as result";
const ATTEMPT="select mizizi_private.record_recording_research_source_attempt_v2($1::uuid,$2::text,$3::text,$4::text[],$5::text[],$6::text,$7::text,$8::int,$9::int)";
const DECISION="select mizizi_private.record_recording_research_decision_v2($1::uuid,$2::text,$3::jsonb)";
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
  // Older accepted readers do not expose discography context. Treat its absence
  // as no reusable snapshot; malformed supplied context still fails closed.
  if(r.discographyContext==null)r.discographyContext={
   contract:"mizizi.recording_discography_job_context.v2",status:"not_found",
   jobId:r.jobId,caseId:r.caseId,workspaceId:r.workspaceId,recordingId:r.recordingId,
   caseRevision:r.caseRevision,determinationEventId:r.determinationEventId,
   determinationRevision:r.determinationRevision,policySha:r.policySha};
  if(r.jobId!==job.jobId||r.caseId!==job.caseId||r.workspaceId!==job.workspaceId||r.caseRevision!==job.expectedRevision||r.policySha!==policySha
    ||typeof r.recordingId!=="string"||!UUID.test(r.recordingId)||typeof r.determinationEventId!=="string"||!UUID.test(r.determinationEventId)
    ||!Number.isSafeInteger(r.determinationRevision)||Number(r.determinationRevision)<1
    ||typeof r.title!=="string"||typeof r.artist!=="string"||!Array.isArray(r.leads)||!Array.isArray(r.assertions)||!Array.isArray(r.retained)
    ||obj(r.discographyContext).contract!=="mizizi.recording_discography_job_context.v2")
   throw new Error("MIZIZI_RESEARCH_UNBOUND_SUBJECT");
  return r;
 };
 return {
  async research(job:ResearchJobV1){
   let r=await read(job);
   const dimensions=r.grantDimensions==null?null:r.grantDimensions;
   if(dimensions!==null&&(!Array.isArray(dimensions)||!dimensions.includes("identity")||
     dimensions.some(d=>typeof d!=="string"||!["identity","isrc","registry","release","duration","artwork","credits","preview","destination"].includes(d))))
     throw new Error("MIZIZI_RESEARCH_INVALID_GRANT_DIMENSIONS");
   let reconciled=obj(r.registryKnowledge);
   let satisfied=registrySatisfiedDimensionsV1(reconciled,r);
   const internallyComplete=dimensions!==null&&dimensions.every(d=>satisfied.has(d as string));
   const permits=(field:string)=>dimensions===null||dimensions.includes(FIELD_DIMENSIONS[field]);
   let subject:ResearchSubject={title:String(r.title),artist:String(r.artist),
    ...(dimensions===null?{}:{dimensions:dimensions as string[]}),
    leads:list(r.leads).map(x=>({provider:String(x.provider),objectId:String(x.objectId)})),
    assertions:list(r.assertions).map(x=>({field:String(x.field),value:x.value}))};
   const knownValues:Record<string,unknown>={...obj(r.registry)};
   const observed=new Map<string,Set<string>>();
   const remember=(k:string,v:unknown)=>{if(v==null)return;const values=observed.get(k)??new Set<string>();values.add(String(v).trim().toLowerCase());observed.set(k,values);};
   for(const [k,v] of Object.entries(obj(r.registry)))remember(k,v);
   const aliases:Record<string,string>={duration_ms:"durationMs",release_title:"releaseTitle",release_date:"releaseDate",credits:"credit",artist_display:"artist"};
   for(const a of subject.assertions)if(a.value!=null){const k=aliases[a.field]??a.field;knownValues[k]=a.value;remember(k,a.value);}
   let retained=list(r.retained);const sourceRefs=new Set<string>();
   // Only the normalized ISRC survives this worker invocation. Never attach a
   // YouTube video id, URL, title, channel or API payload to a retained record.
   let youtubeLeadFindings:Array<{provider:"youtube";fields:{isrc:string};standing:"candidate"}> = [];
   let isrc=typeof obj(r.registry).isrc==="string"?String(obj(r.registry).isrc):undefined;
   for(const previous of retained){
    if(typeof previous.evidenceId!=="string"||!UUID.test(previous.evidenceId))throw new Error("MIZIZI_RESEARCH_BAD_RECEIPT");
    sourceRefs.add(previous.evidenceId);
    if(previous.standing==="candidate"){
     for(const [k,v] of Object.entries(obj(previous.fields))){knownValues[k]=v;remember(k,v);}
     if(typeof obj(previous.fields).isrc==="string")isrc=String(obj(previous.fields).isrc);
    }
   if(isrc)subject={...subject,researchIsrc:isrc};
   }
   const discography=projectDiscographyResearchContextV2(r.discographyContext,{jobId:job.jobId,caseId:job.caseId,
    workspaceId:job.workspaceId,recordingId:String(r.recordingId),caseRevision:Number(r.caseRevision),
    determinationEventId:String(r.determinationEventId),determinationRevision:Number(r.determinationRevision),policySha:String(r.policySha)});
   let discographyFinding=discography.finding;
   if(discographyFinding){
     const normalize=(key:string,value:unknown)=>key==="isrc"?String(value).trim().replace(/[-\s]/g,"").toUpperCase():
     key==="durationMs"?String(Number(value)):String(value).trim().toLowerCase();
    const conflicts=Object.entries(discographyFinding.fields).some(([key,value])=>{
     const current=knownValues[key];if(current==null)return false;
     return key==="durationMs"?Math.abs(Number(current)-Number(value))>2000:normalize(key,current)!==normalize(key,value);
    });
    if(conflicts)discographyFinding={...discographyFinding,standing:"conflict"};
    else for(const [key,value] of Object.entries(discographyFinding.fields)){knownValues[key]=value;remember(key,value);}
   }
   let reserved=typeof r.requestsReserved==="number"?r.requestsReserved:0;
   const adapters={apple_music:(s:ResearchSubject,io:ResearchIO)=>researchApple(s,io,env),
    spotify:(s:ResearchSubject,io:ResearchIO)=>researchSpotify(s,io,env),
    musicbrainz:(s:ResearchSubject,io:ResearchIO)=>researchMusicBrainz(s,io,policy,isrc),
    youtube:(s:ResearchSubject,io:ResearchIO)=>researchYouTube(s,io,env),
    web:async(s:ResearchSubject,io:ResearchIO)=>researchWeb(s,io,policy,Math.min(7,20-reserved),env),
    ...input.adapters};
   let existing=obj(r.sourceAttempts);
   for(const provider of RESEARCH_PROVIDERS){
    if(!policy.sources[provider]){
     // The older v1 journal has a fixed provider allowlist. Do not try to
     // record a not-authorized YouTube attempt there; policy omission already
     // prevents the planner from selecting it.
     if(provider==="youtube"){
      existing[provider]={status:"not_authorized",actualRequests:0,candidates:0};
      continue;
     }
     await query("select mizizi_private.record_recording_research_source_attempt_v1($1::uuid,$2::text,$3::text,$4::text,$5::int,$6::int)",
      [job.jobId,workerId,provider,"not_authorized",0,0]);
     existing[provider]={status:"not_authorized",actualRequests:0,candidates:0};
    }
   }
   const makePlan=()=>planRecordingResearchV2({job:{jobId:job.jobId,caseId:job.caseId,workspaceId:job.workspaceId,
      expectedRevision:job.expectedRevision,attempt:job.attempt,leaseExpiresAt:job.leaseExpiresAt},
    subject:{recordingId:String(r.recordingId),determinationEventId:String(r.determinationEventId),
      determinationRevision:Number(r.determinationRevision),caseRevision:Number(r.caseRevision),policySha:String(r.policySha),territory:"KE"},
    dimensions:dimensions as string[]|null,knownFields:knownValues,registryKnowledge:obj(r.registryKnowledge),
    discography:{status:discography.status,...(discography.snapshotId?{snapshotId:discography.snapshotId}:{}),
     ...(discography.fingerprint?{fingerprint:discography.fingerprint}:{})},
    findings:[...retained.map(f=>({fields:obj(f.fields),standing:String(f.standing),...(typeof f.provider==="string"?{provider:f.provider}:{}),
      ...(typeof f.evidenceId==="string"?{sourceId:f.evidenceId,fingerprint:sha([f.evidenceId,f.fields,f.standing])}:{})})),
     ...(discographyFinding?[discographyFinding]:[]),...youtubeLeadFindings],
    sourceAttempts:existing as Partial<Record<Provider,{status?:unknown;planFingerprint?:unknown}>>,
    policy,requestsRemaining:Math.max(0,20-reserved),nowMs:Date.now()});
   let failure=false;
   for(let plannedStep=0;plannedStep<RESEARCH_PROVIDERS.length*2;plannedStep++){
    const plan=makePlan();
    if(internallyComplete){
     // The accepted Registry facts already settle this scoped job. Preserve the
     // per-source terminal reasons without creating an external-research plan.
     for(const provider of RESEARCH_PROVIDERS)if(!existing[provider]){
      if(provider==="youtube"){
       existing[provider]={status:"registry_satisfied",actualRequests:0,candidates:0};
       continue;
      }
      await query("select mizizi_private.record_recording_research_source_attempt_v1($1::uuid,$2::text,$3::text,$4::text,$5::int,$6::int)",
       [job.jobId,workerId,provider,"registry_satisfied",0,0]);
      existing[provider]={status:"registry_satisfied",actualRequests:0,candidates:0};
     }
     break;
    }
    await query(DECISION,[job.jobId,workerId,JSON.stringify({contract:plan.contract,subjectFingerprint:plan.subjectFingerprint,
     stopReason:plan.stopReason,questions:plan.questions,capabilities:plan.capabilities,nextAction:plan.nextAction})]);
    if(!plan.nextAction)break;
    const {provider,questions,expectedEvidence,inputFingerprint}=plan.nextAction;
    const prior=obj(existing[provider]);
    const allowed=policy.sources[provider];
    if(!allowed)throw new Error("MIZIZI_RESEARCH_PLAN_SOURCE_NOT_AUTHORIZED");
    await query(ATTEMPT,[job.jobId,workerId,provider,questions,expectedEvidence,inputFingerprint,"planned",0,0]);
    existing[provider]={status:"planned",planFingerprint:inputFingerprint};
    // A provider receipt is reusable only when its exact question fields were
    // retained. Attempted conflicts still leave the question open for other sources.
    if(hasReusableProviderEvidenceV1(provider,dimensions as string[]|null,retained)){
     const count=retained.filter(x=>x.provider===provider).length;
     await query(ATTEMPT,[job.jobId,workerId,provider,questions,expectedEvidence,inputFingerprint,"observed",0,count]);
     existing[provider]={status:"observed",planFingerprint:inputFingerprint};continue;
    }
    // A previous attempted web investigation may have consumed the remainder
    // of its bounded budget. Close that source as unavailable without another
    // reservation, fabricated finding, or reset of its request journal.
    if(provider==="web"&&prior.status==="failed"&&typeof prior.actualRequests==="number"
      &&Number.isInteger(prior.actualRequests)&&prior.actualRequests>0
      &&typeof reserved==="number"&&Number.isInteger(reserved)&&reserved>(policy.webMode==="direct_v1"||policy.webMode==="brave_v1"?19:13)&&reserved<=20){
     console.error("MIZIZI_RECORDING_WEB_BUDGET_EXHAUSTED");
     await query(ATTEMPT,[job.jobId,workerId,provider,questions,expectedEvidence,inputFingerprint,"unavailable",0,0]);
     existing[provider]={status:"unavailable",planFingerprint:inputFingerprint};continue;
    }
    if(provider==="musicbrainz"&&musicbrainzUnavailable){
     await query(ATTEMPT,[job.jobId,workerId,provider,questions,expectedEvidence,inputFingerprint,"unavailable",0,0]);
     existing[provider]={status:"unavailable",planFingerprint:inputFingerprint};continue;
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
       await query(ATTEMPT,[job.jobId,workerId,provider,questions,expectedEvidence,inputFingerprint,"unavailable",actual,0]);
       existing[provider]={status:"unavailable",planFingerprint:inputFingerprint};
       continue;
      }
      if(provider==="web"&&code==="MIZIZI_WEB_SOURCE_UNAVAILABLE"){
       await query(ATTEMPT,[job.jobId,workerId,provider,questions,expectedEvidence,inputFingerprint,"unavailable",actual,0]);
       existing[provider]={status:"unavailable",planFingerprint:inputFingerprint};
       continue;
      }
      throw error;
     }
     if(candidates.length>12||(provider!=="youtube"&&sourceRefs.size+candidates.length>20))throw new Error("MIZIZI_RESEARCH_FINDINGS_LIMIT");
     if(provider==="youtube"){
      if(!policy.isrcEvidenceRules?.some(rule=>rule.provider==="youtube"&&rule.sourceClass==="lead"))
       throw new Error("MIZIZI_YOUTUBE_SOURCE_MUST_BE_LEAD");
      const normalized=candidates.map(candidate=>{
       if(candidate.provider!=="youtube"||candidate.sourceClass!=="lead"||candidate.standing!=="candidate"
        ||Object.keys(candidate.fields).length!==1||typeof candidate.fields.isrc!=="string")
        throw new Error("MIZIZI_YOUTUBE_LEAD_CONTRACT_INVALID");
       const code=candidate.fields.isrc.trim().replace(/[-\s]/g,"").toUpperCase();
       if(!/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(code))
        throw new Error("MIZIZI_YOUTUBE_LEAD_CONTRACT_INVALID");
       return {provider:"youtube" as const,fields:{isrc:code},standing:"candidate" as const};
      }).slice(0,Math.max(0,21-retained.length-(discographyFinding?1:0)));
      // Keep only an ISRC hint in memory. The video identifier, API response,
      // title, channel, description and URL are discarded before the next step.
      youtubeLeadFindings=normalized;
      if(normalized[0]){
       isrc=normalized[0].fields.isrc;
       subject={...subject,researchIsrc:isrc};
      }
      // A lead is not retained evidence. The durable journal records only that
      // this provider yielded no admissible evidence, with no result count.
      const status="no_evidence";
      await query(ATTEMPT,[job.jobId,workerId,provider,questions,expectedEvidence,inputFingerprint,status,actual,0]);
      existing[provider]={status,planFingerprint:inputFingerprint};
      candidates=[];
      continue;
     }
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
        for(const [k,v] of Object.entries(c.fields)){knownValues[k]=v;remember(k,v);}
        if(typeof c.fields.isrc==="string")isrc=c.fields.isrc;
       }
      }
      await query(ATTEMPT,[job.jobId,workerId,provider,questions,expectedEvidence,inputFingerprint,candidates.length?"observed":"no_evidence",actual,candidates.length]);
      existing[provider]={status:candidates.length?"observed":"no_evidence",planFingerprint:inputFingerprint};
      await query("commit",[]);
      if(candidates.some(c=>c.standing==="candidate"&&typeof c.fields.isrc==="string"&&c.fields.isrc.trim())){
       // An admitted or newly observed code changes the candidate set. Re-read
       // the exact subject and Registry snapshot before selecting another source.
       r=await read(job);
       reconciled=obj(r.registryKnowledge);
       satisfied=registrySatisfiedDimensionsV1(reconciled,r);
       retained=list(r.retained);
       isrc=typeof obj(r.registry).isrc==="string"?String(obj(r.registry).isrc):isrc;
       if(isrc)subject={...subject,researchIsrc:isrc};
       for(const key of Object.keys(knownValues))delete knownValues[key];
       Object.assign(knownValues,obj(r.registry));
       for(const a of list(r.assertions))if(a.value!=null){const k=({duration_ms:"durationMs",release_title:"releaseTitle",release_date:"releaseDate",credits:"credit",artist_display:"artist"} as Record<string,string>)[String(a.field)]??String(a.field);knownValues[k]=a.value;}
       for(const f of retained)if(f.standing==="candidate")Object.assign(knownValues,obj(f.fields));
       existing=obj(r.sourceAttempts);
      }
     }catch(error){await query("rollback",[]).catch(()=>{});throw error;}
    }catch(error){
     // Configuration errors are not fabricated source absence.
     // Completion is withheld while an authorized source failed. Lease retry
     // resumes from persisted source outcomes and consumed request budget.
     const code=error instanceof Error&&/^MIZIZI_[A-Z0-9_]+$/.test(error.message)?error.message:"UNCONFIRMED";
     console.error("MIZIZI_RECORDING_SOURCE_FAILURE "+provider+" "+code);
     await query(ATTEMPT,[job.jobId,workerId,provider,questions,expectedEvidence,inputFingerprint,"failed",actual,0]);
     existing[provider]={status:"failed",planFingerprint:inputFingerprint};
     failure=true;
     break;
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
    if(policy.isrcEvidenceRules){
     const verified=validateIsrcAdmissionV2(admission);
     admissionDecisionId=verified.decisionId;
     for(const id of verified.evidenceIds)sourceRefs.add(id);
    }else{
     if(typeof admission.decisionId!=="string"||!UUID.test(admission.decisionId)||!Array.isArray(admission.evidenceIds)
       ||admission.evidenceIds.length<2||admission.evidenceIds.some(x=>typeof x!=="string"||!UUID.test(x)))
      throw new Error("MIZIZI_ISRC_ADMISSION_UNCONFIRMED");
     admissionDecisionId=admission.decisionId;
     for(const id of admission.evidenceIds)sourceRefs.add(String(id));
    }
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
  const adaptiveDecision=obj(r.adaptiveDecision);
  return {...r,status:r.status,unresolvedFields:QUESTIONS.filter(k=>!known.has(k)&&!satisfied.has(FIELD_DIMENSIONS[k])),dimensionCoverage,
   adaptiveDecision,decisionReasons:Array.isArray(adaptiveDecision.questions)?adaptiveDecision.questions:[]};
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

