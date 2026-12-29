/** Deterministic, question-led source planner. It consumes only the exact
 * subject and Registry/evidence snapshot returned by the trusted job reader.
 * The result is an execution plan, never a canonical or media decision. */
import { createHash } from "node:crypto";
import { providerCanAddEvidenceV1, registrySatisfiedDimensionsV1 } from "./recording-research-coverage-v1";
import type { Provider, RecordingResearchPolicy } from "./recording-research-sources-v1";

export const RECORDING_RESEARCH_PLAN_CONTRACT_V2 = "mizizi.recording_adaptive_plan.v2" as const;
export const RECORDING_RESEARCH_QUESTIONS_V2 = [
  "identity", "isrc", "registry", "release", "duration", "artwork", "credits", "preview", "destination",
] as const;
export type RecordingResearchQuestionV2 = typeof RECORDING_RESEARCH_QUESTIONS_V2[number];
export type ResearchPlanReasonV2 = "outside_scope" | "established" | "conflicting_evidence" |
  "stale_evidence" | "missing_capability" | "no_additional_facts" | "out_of_budget" |
  "attempt_already_recorded" | "attempt_context_changed" | "registry_reconciliation_required" | "source_selected";

type Attempt = Readonly<{status?:unknown;planFingerprint?:unknown}>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA = /^[0-9a-f]{64}$/;
const isObject = (v:unknown):v is Record<string,unknown> => v!==null && typeof v==="object" && !Array.isArray(v);
const hash = (v:unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");
const sortedUnique = (v:readonly string[]) => [...new Set(v)].sort();

const FIELD_QUESTION:Readonly<Record<string,RecordingResearchQuestionV2>> = {
  title:"identity", artist:"identity", artist_display:"identity", isrc:"isrc", durationMs:"duration", duration_ms:"duration",
  releaseTitle:"release", release_title:"release", releaseDate:"release", release_date:"release", releaseType:"release",
  releaseUpc:"release", trackNumber:"release", discNumber:"release", label:"release", distributor:"release",
  releaseDetailsChecked:"release", artworkAvailable:"artwork", artworkRef:"artwork", composer:"credits", lyricist:"credits",
  producer:"credits", performer:"credits", credit:"credits", creditsChecked:"credits", previewAvailable:"preview",
  previewRef:"preview", destinationAvailable:"destination",
};
const REQUIRED:Readonly<Record<Exclude<RecordingResearchQuestionV2,"registry">,readonly string[]>> = {
  identity:["providerObjectId"], isrc:["isrc"], release:["releaseTitle","releaseDate","releaseType","releaseUpc","trackNumber","discNumber","label","distributor"],
  duration:["durationMs"], artwork:["artworkAvailable"], credits:["composer","lyricist","producer","performer"],
  preview:["previewAvailable"], destination:["destinationAvailable"],
};
const FIELDS:Readonly<Record<Provider,Partial<Record<Exclude<RecordingResearchQuestionV2,"registry">,readonly string[]>>>> = {
  apple_music:{identity:["title","artist"],isrc:["isrc"],release:["releaseTitle","releaseDate","releaseType","releaseUpc","trackNumber","discNumber","label","distributor"],
    duration:["durationMs"],artwork:["artworkAvailable","artworkRef"],credits:["composer"],preview:["previewAvailable","previewRef"],destination:["destinationAvailable"]},
  spotify:{identity:["title","artist"],isrc:["isrc"],release:["releaseTitle","releaseDate","releaseType","releaseUpc","trackNumber","discNumber","label","distributor"],
    duration:["durationMs"],artwork:["artworkAvailable","artworkRef"],preview:["previewAvailable","previewRef"],destination:["destinationAvailable"]},
  musicbrainz:{identity:["title","artist"],isrc:["isrc"],release:["releaseTitle","releaseDate","releaseUpc"],duration:["durationMs"]},
  // YouTube API Data is a transient lead only. It may offer an explicitly
  // labelled ISRC for an independent Apple catalogue re-query; it cannot
  // establish a retained fact or answer any other research dimension.
  youtube:{isrc:["isrc"]},
  web:{isrc:["isrc"],release:["releaseTitle","releaseDate","releaseUpc","label","distributor"],duration:["durationMs"],credits:["composer","lyricist","producer","performer"]},
};
const ORDER:readonly Provider[]=["apple_music","spotify","musicbrainz","youtube","web"];

export type RecordingResearchPlanInputV2 = Readonly<{
  job:Readonly<{jobId:string;caseId:string;workspaceId:string;expectedRevision:number;attempt:number;leaseExpiresAt:string}>;
  subject:Readonly<{recordingId:string;determinationEventId:string;determinationRevision:number;caseRevision:number;policySha:string;territory:string}>;
  dimensions:readonly string[]|null;
  knownFields:Readonly<Record<string,unknown>>;
  registryKnowledge:Readonly<Record<string,unknown>>;
  discography:Readonly<{status:"matched"|"not_found"|"deferred";snapshotId?:string;fingerprint?:string}>;
  findings:readonly Readonly<{fields:Readonly<Record<string,unknown>>;standing:string;provider?:string;sourceId?:string;fingerprint?:string}>[];
  sourceAttempts:Readonly<Partial<Record<Provider,Attempt>>>;
  policy:RecordingResearchPolicy;
  requestsRemaining:number;
  nowMs:number;
}>;

export type RecordingResearchPlanV2 = Readonly<{
  contract:typeof RECORDING_RESEARCH_PLAN_CONTRACT_V2;
  subjectFingerprint:string;
  capabilities:readonly Readonly<{action:"registry"|"retained_evidence"|"discography"|Provider;
    status:"available"|"not_configured"|"not_connected"|"reconciled";details:string}>[];
  questions:readonly Readonly<{question:RecordingResearchQuestionV2;state:"outside_scope"|"established"|"contested"|"stale"|"open";
    reason:ResearchPlanReasonV2;missing:readonly string[];evidenceIds:readonly string[]}>[];
  nextAction:null|Readonly<{provider:Provider;questions:readonly RecordingResearchQuestionV2[];expectedEvidence:readonly string[];
    inputFingerprint:string;requestCeiling:number}>;
  requestCeiling:number;
  stopReason:ResearchPlanReasonV2|null;
}>;

function validateInput(x:RecordingResearchPlanInputV2):void {
  const {job,subject,dimensions,knownFields,registryKnowledge,discography,findings,sourceAttempts,policy}=x;
  if(!UUID.test(job.jobId)||!UUID.test(job.caseId)||!UUID.test(job.workspaceId)||!Number.isSafeInteger(job.expectedRevision)||job.expectedRevision<1||
     !Number.isSafeInteger(job.attempt)||job.attempt<1||!Number.isFinite(Date.parse(job.leaseExpiresAt))||
     !UUID.test(subject.recordingId)||!UUID.test(subject.determinationEventId)||!Number.isSafeInteger(subject.determinationRevision)||subject.determinationRevision<1||
     !Number.isSafeInteger(subject.caseRevision)||subject.caseRevision<1||!SHA.test(subject.policySha)||!/^[A-Z]{2}$/.test(subject.territory)||
     !isObject(knownFields)||!isObject(registryKnowledge)||!isObject(discography)||
     !["matched","not_found","deferred"].includes(discography.status)||
     (discography.status==="matched"&&(!UUID.test(String(discography.snapshotId??""))||!SHA.test(String(discography.fingerprint??""))))||
     !Array.isArray(findings)||findings.length>21||!isObject(sourceAttempts)||
     !Number.isSafeInteger(x.requestsRemaining)||x.requestsRemaining<0||x.requestsRemaining>20||!Number.isSafeInteger(x.nowMs)||x.nowMs<1)
    throw new TypeError("MIZIZI_RESEARCH_PLAN_AUTHORITY_REQUIRED");
  if(dimensions!==null&&(new Set(dimensions).size!==dimensions.length||dimensions.some(d=>!RECORDING_RESEARCH_QUESTIONS_V2.includes(d as RecordingResearchQuestionV2))))
    throw new TypeError("MIZIZI_RESEARCH_PLAN_SCOPE_INVALID");
  if(Date.parse(job.leaseExpiresAt)<=x.nowMs||hash(policy)!==subject.policySha)
    throw new TypeError("MIZIZI_RESEARCH_PLAN_STALE_AUTHORITY");
  for(const f of findings){
    if(f.provider!==undefined&&!ORDER.includes(f.provider as Provider))
      throw new TypeError("MIZIZI_RESEARCH_PLAN_FINDING_INVALID");
    if(!isObject(f.fields)||!(["candidate","conflict"].includes(f.standing))||
       (f.sourceId!==undefined&&!UUID.test(f.sourceId))||(f.fingerprint!==undefined&&!SHA.test(f.fingerprint)))
      throw new TypeError("MIZIZI_RESEARCH_PLAN_FINDING_INVALID");
  }
}

function present(value:unknown):boolean {
  return typeof value==="boolean"||(typeof value==="number"&&Number.isFinite(value)&&value>0)||
    (typeof value==="string"&&value.trim().length>0);
}

/** Produces one next call at a time. The caller records the plan before I/O,
 * executes it under the existing request lease, then recomputes from the new
 * server snapshot before considering another source. */
export function planRecordingResearchV2(x:RecordingResearchPlanInputV2):RecordingResearchPlanV2 {
  validateInput(x);
  const {job,subject,dimensions,knownFields,registryKnowledge,discography,findings,sourceAttempts,policy}=x;
  const satisfied=registrySatisfiedDimensionsV1(registryKnowledge,{recordingId:subject.recordingId,
    determinationEventId:subject.determinationEventId,determinationRevision:subject.determinationRevision,policySha:subject.policySha});
  const fields=new Set(Object.keys(knownFields));
  const knownFingerprint=hash([Object.fromEntries(Object.keys(knownFields).sort().map(k=>[k,hash(knownFields[k])])),
    discography.status,discography.snapshotId??null,discography.fingerprint??null]);
  for(const f of findings) if(f.standing==="candidate") for(const key of Object.keys(f.fields)) fields.add(key);
  const registryRows=Array.isArray(registryKnowledge.dimensions)?registryKnowledge.dimensions.filter(isObject):[];
  const qrows=RECORDING_RESEARCH_QUESTIONS_V2.map(question=>{
    if(dimensions!==null&&!dimensions.includes(question))return {question,state:"outside_scope" as const,reason:"outside_scope" as const,missing:[],evidenceIds:[]};
    if(question==="registry"){
      const row=registryRows.find(r=>r.dimension==="registry");
      const checked=registryKnowledge.contract==="mizizi.recording_knowledge.v1"&&typeof registryKnowledge.lookupStatus==="string"&&row!==undefined;
      const state=checked?(row.status==="contested"?"contested" as const:"established" as const):"open" as const;
      const reason=state==="contested"?"conflicting_evidence" as const:checked?"established" as const:"registry_reconciliation_required" as const;
      const ids=Array.isArray(row?.evidenceIds)?row!.evidenceIds.filter((v):v is string=>typeof v==="string"):[];
      return {question,state,reason,missing:checked?[]:["registrySnapshot"],evidenceIds:ids};
    }
    const keys=REQUIRED[question];
    if(question==="identity"&&satisfied.has("identity"))return {question,state:"established" as const,reason:"established" as const,missing:[],evidenceIds:[]};
    // A generic display credit does not establish role-scoped credit. Check
    // markers are attempts, not evidence for the metadata field itself.
    const needed=question==="credits"?keys:keys;
    let missing=needed.filter(k=>!fields.has(k)||!present(knownFields[k])&&!findings.some(f=>f.standing==="candidate"&&present(f.fields[k])));
    if(question==="identity")missing=["providerObjectId","independentArtistVersionMatch"];
    if(question==="artwork"&&knownFields.artworkAvailable===false&&fields.has("artworkAvailable"))missing=[];
    if(question==="artwork"&&knownFields.artworkAvailable===true&&!fields.has("artworkRef"))missing=[...missing,"artworkRef"];
    if(question==="preview"&&knownFields.previewAvailable===false&&fields.has("previewAvailable"))missing=[];
    if(question==="preview"&&knownFields.previewAvailable===true&&!fields.has("previewRef"))missing=[...missing,"previewRef"];
    const conflicting=findings.some(f=>f.standing==="conflict"&&needed.some(k=>present(f.fields[k])));
    if(conflicting)return {question,state:"contested" as const,reason:"conflicting_evidence" as const,missing,evidenceIds:findings.flatMap(f=>f.sourceId?[f.sourceId]:[])};
    const stale=Array.isArray(registryKnowledge.dimensions)&&registryRows.some(r=>r.dimension===question&&r.status==="stale");
    if(stale)return {question,state:"stale" as const,reason:"stale_evidence" as const,missing,evidenceIds:[]};
    if(missing.length===0)return {question,state:"established" as const,reason:"established" as const,missing:[],evidenceIds:findings.flatMap(f=>f.sourceId?[f.sourceId]:[])};
    return {question,state:"open" as const,reason:question==="credits"&&fields.has("credit")?"missing_capability" as const:"no_additional_facts" as const,missing,evidenceIds:[]};
  });
  const open=qrows.filter(q=>q.state==="open"||q.state==="contested"||q.state==="stale");
  const usableProviders=ORDER.filter(p=>Object.hasOwn(policy.sources,p));
  if(policy.sources.youtube && !policy.isrcEvidenceRules?.some(r=>r.provider==="youtube"&&r.sourceClass==="lead"))
    throw new TypeError("MIZIZI_YOUTUBE_SOURCE_MUST_BE_LEAD");
  let selected:Provider|undefined, selectedQuestions:RecordingResearchQuestionV2[]=[]; let expected:string[]=[];
  let selectedFingerprint=""; let plannedCeiling=0;
  const capableQuestions=new Set<RecordingResearchQuestionV2>(),budgetQuestions=new Set<RecordingResearchQuestionV2>(),
    attemptedQuestions=new Set<RecordingResearchQuestionV2>(),changedQuestions=new Set<RecordingResearchQuestionV2>();
  // A non-Apple source can establish a new candidate ISRC after the initial
  // Apple lookup. Requery Apple by that exact code once, unless an Apple
  // observation already inspected it. The journal fingerprint makes this
  // follow-up durable and idempotent across worker retries.
  const normalizeIsrc=(v:unknown)=>typeof v==="string"?v.trim().replace(/[-\s]/g,"").toUpperCase():"";
  const appleIsrcContext=(code:string)=>hash([RECORDING_RESEARCH_PLAN_CONTRACT_V2,job.jobId,job.caseId,job.expectedRevision,job.workspaceId,
    subject.recordingId,subject.determinationEventId,subject.determinationRevision,subject.caseRevision,subject.territory,subject.policySha,
    "apple_isrc_reinspection",code,knownFingerprint,findings.map(f=>f.fingerprint??f.sourceId??hash(f.fields)).sort()]);
  const priorApple=sourceAttempts.apple_music;
  const appleTerminal=priorApple?.status==="observed"||priorApple?.status==="no_evidence"||priorApple?.status==="unavailable";
  const candidateIsrcs=[...new Set(findings.filter(f=>f.standing==="candidate"&&f.provider&&f.provider!=="apple_music")
    .map(f=>normalizeIsrc(f.fields.isrc)).filter(code=>/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(code)))];
  const pendingAppleIsrc=candidateIsrcs.find(code=>!findings.some(f=>f.provider==="apple_music"&&normalizeIsrc(f.fields.isrc)===code)
    &&!(appleTerminal&&priorApple?.planFingerprint===appleIsrcContext(code)));
  if(pendingAppleIsrc){
    const provider="apple_music" as const, questions=["isrc"] as RecordingResearchQuestionV2[], evidence=["isrc","providerObjectId"];
    const context=appleIsrcContext(pendingAppleIsrc), prior=sourceAttempts.apple_music;
    if(Object.hasOwn(policy.sources,provider)){
      capableQuestions.add("isrc");
    }
    if(Object.hasOwn(policy.sources,provider)){
      if(prior?.status==="planned"&&prior.planFingerprint!==context)changedQuestions.add("isrc");
      else if(x.requestsRemaining<1)budgetQuestions.add("isrc");
      else {selected=provider;selectedQuestions=questions;expected=evidence;selectedFingerprint=context;plannedCeiling=1;}
    }
  }
  if(!selected)for(const p of usableProviders){
    const wanted=open.flatMap(q=>q.question==="registry"?[]:FIELDS[p][q.question as Exclude<RecordingResearchQuestionV2,"registry">]?
      [{question:q.question,fields:q.question==="identity"?["providerObjectId","title","artist"]:
        q.state==="contested"||q.state==="stale"?FIELDS[p][q.question as Exclude<RecordingResearchQuestionV2,"registry">]!
        :FIELDS[p][q.question as Exclude<RecordingResearchQuestionV2,"registry">]!.filter(k=>!fields.has(k)&&!k.endsWith("Checked"))}]:[])
      .filter(x=>x.fields.length&&(x.question==="identity"||open.find(q=>q.question===x.question)?.state==="contested"||
        open.find(q=>q.question===x.question)?.state==="stale"||providerCanAddEvidenceV1(p,[x.question],
          // These markers say that a lookup occurred; they do not say whether
          // this provider can answer a still-open factual question. Completed
          // provider lookups are suppressed separately by sourceAttempts.
          new Set([...fields].filter(k=>k!=="releaseDetailsChecked"&&k!=="creditsChecked")),satisfied)));
    if(!wanted.length)continue;
    const questions=sortedUnique(wanted.map(w=>w.question)) as RecordingResearchQuestionV2[];
    for(const q of questions)capableQuestions.add(q);
    const evidence=sortedUnique(wanted.flatMap(w=>w.fields));
    const attempt=sourceAttempts[p];
    const terminal=attempt?.status==="observed"||attempt?.status==="no_evidence"||attempt?.status==="unavailable"||attempt?.status==="not_authorized"||attempt?.status==="registry_satisfied";
    if(terminal){for(const q of questions)attemptedQuestions.add(q);continue;}
    const context=hash([RECORDING_RESEARCH_PLAN_CONTRACT_V2,job.jobId,job.caseId,job.expectedRevision,job.workspaceId,
      subject.recordingId,subject.determinationEventId,subject.determinationRevision,subject.caseRevision,subject.territory,subject.policySha,
      p,questions,evidence,knownFingerprint,
      findings.map(f=>f.fingerprint??f.sourceId??hash(f.fields)).sort()]);
    if(attempt?.status==="planned"&&attempt.planFingerprint!==context){for(const q of questions)changedQuestions.add(q);continue;}
    const ceiling=p==="web"?Math.min(7,x.requestsRemaining):p==="spotify"?2:1;
    if(x.requestsRemaining<1){for(const q of questions)budgetQuestions.add(q);continue;}
    selected=p;selectedQuestions=questions;expected=evidence;selectedFingerprint=context;plannedCeiling=ceiling;break;
  }
  const subjectFingerprint=hash([job.jobId,job.caseId,job.workspaceId,job.expectedRevision,subject.recordingId,
    subject.determinationEventId,subject.determinationRevision,subject.caseRevision,subject.territory,subject.policySha]);
  const capabilities=[
    {action:"registry" as const,status:registryKnowledge.contract==="mizizi.recording_knowledge.v1"?"reconciled" as const:"not_connected" as const,
      details:registryKnowledge.contract==="mizizi.recording_knowledge.v1"?"Exact determination-bound Registry snapshot checked before source selection.":"Trusted Registry context was not returned."},
    {action:"retained_evidence" as const,status:"reconciled" as const,details:`${findings.length} determination-bound retained observations checked.`},
    {action:"discography" as const,status:discography.status==="matched"?"reconciled" as const:"not_connected" as const,
      details:discography.status==="matched"?"One exact leased-job Apple album snapshot passed its immutable fingerprint check.":
        discography.status==="deferred"?"The current job has an ambiguous or unbound Apple anchor; no snapshot facts were reused.":
          "No exact current-job Apple anchor and matching snapshot were found."},
    ...ORDER.map(action=>({action,status:Object.hasOwn(policy.sources,action)?"available" as const:"not_configured" as const,
      details:Object.hasOwn(policy.sources,action)?"Allowed by the hash-bound research policy.":"Not authorized by the hash-bound research policy."})),
  ];
  const unresolved=open.length>0||pendingAppleIsrc!==undefined;
  const stopReason:ResearchPlanReasonV2|null=selected?null:!unresolved?"established":
    open.some(q=>q.reason==="registry_reconciliation_required")?"registry_reconciliation_required":
    open.some(q=>changedQuestions.has(q.question))?"attempt_context_changed":
    open.some(q=>budgetQuestions.has(q.question))?"out_of_budget":
    open.some(q=>attemptedQuestions.has(q.question))?"attempt_already_recorded":
    open.some(q=>!capableQuestions.has(q.question))?"missing_capability":"no_additional_facts";
  const plannedQuestions=new Set(selectedQuestions);
  const questions=qrows.map(q=>{
    if(q.question==="isrc"&&pendingAppleIsrc&&selected&&plannedQuestions.has("isrc"))return {...q,reason:"source_selected" as const};
    if(q.state!=="open"&&q.state!=="contested"&&q.state!=="stale")return q;
    const reason:ResearchPlanReasonV2=selected&&plannedQuestions.has(q.question)?"source_selected":
      q.question==="registry"?"registry_reconciliation_required":changedQuestions.has(q.question)?"attempt_context_changed":
      budgetQuestions.has(q.question)?"out_of_budget":attemptedQuestions.has(q.question)?"attempt_already_recorded":
      !capableQuestions.has(q.question)?"missing_capability":q.reason;
    return {...q,reason};
  });
  return Object.freeze({contract:RECORDING_RESEARCH_PLAN_CONTRACT_V2,subjectFingerprint,capabilities:Object.freeze(capabilities),questions:Object.freeze(questions),
    nextAction:selected?Object.freeze({provider:selected,questions:Object.freeze(selectedQuestions),expectedEvidence:Object.freeze(expected),
      inputFingerprint:selectedFingerprint,requestCeiling:plannedCeiling}):null,
    requestCeiling:selected?plannedCeiling:0,stopReason});
}

export function questionForFieldV2(field:string):RecordingResearchQuestionV2|undefined{return FIELD_QUESTION[field];}
