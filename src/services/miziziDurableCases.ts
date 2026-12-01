/** Authenticated Headquarters case/hold interface. Never reads private SQL tables. */
import { supabase } from "@/lib/supabase";

const MAX_CASE_PAGES=50;
const CASE_PAGE_SIZE=100;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export type HeadquartersDurableCase = Readonly<{
  caseId: string;
  workspaceId: string;
  caseRevision: number;
  subjectType: string;
  subjectId: string;
  claimFamily: string;
  claimKey: string;
  state: string;
  stage: string;
  riskClass: string;
  reviewId: string | null;
  receiptCount: number;
  updatedAt: string;
  nextActionAt: string | null;
}>;
export type HeadquartersHold = Readonly<{
  holdId: string;
  holdKey: string;
  scopeKind: "global" | "workspace" | "operation";
  status: "active" | "released";
  revision: number;
  reason: string;
  heldAt: string;
  releasedAt: string | null;
}>;

export type HeadquartersCaseEvent = Readonly<{
  eventId: string;
  revision: number;
  type: "case_created" | "case_state_changed";
  previousState: string | null;
  state: string;
  previousStage: string | null;
  stage: string;
  reason: string;
  actorKey: string;
  recordedAt: string;
}>;
export type HeadquartersRpcResult = Readonly<{ data: unknown; error: { message: string; code?: string | null } | null }>;
/** Only an explicit database authorization denial may offer first-owner setup. */
export class HeadquartersAuthorizationDeniedError extends Error {
  constructor() {
    super("Headquarters authorization denied (42501)");
    this.name="HeadquartersAuthorizationDeniedError";
  }
}
export type HeadquartersRpc = (functionName: string, args: Record<string, unknown>) => Promise<HeadquartersRpcResult>;
const directRpc: HeadquartersRpc = async (functionName,args) => {
  const result = await supabase.rpc(functionName,args);
  return {data:result.data,error:result.error};
};
function obj(value: unknown): Record<string,unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) throw new TypeError("Invalid recorded Headquarters result");
  return value as Record<string,unknown>;
}
function str(v:unknown):string {if(typeof v!=="string"||!v.trim())throw new TypeError("Invalid Headquarters field");return v;}
function uuid(v:unknown):string {const s=str(v);if(!UUID.test(s))throw new TypeError("Invalid Headquarters identity");return s.toLowerCase();}
function revision(v:unknown):number{if(typeof v!=="number"||!Number.isSafeInteger(v)||v<1)throw new TypeError("Invalid Headquarters revision");return Number(v);}
function date(v:unknown):string{const s=str(v);if(!Number.isFinite(Date.parse(s)))throw new TypeError("Invalid Headquarters time");return s;}
function maybeDate(v:unknown):string|null{return v===null?null:date(v);}
async function call(rpc:HeadquartersRpc,name:string,args:Record<string,unknown>):Promise<unknown>{
  const r=await rpc(name,args);
  if(r.error?.code==="42501")throw new HeadquartersAuthorizationDeniedError();
  if(r.error)throw new Error(`Headquarters command unavailable: ${r.error.message}`);
  return r.data;
}
function list(v:unknown):unknown[]{if(!Array.isArray(v))throw new TypeError("Invalid Headquarters collection");return v;}
export function projectDurableCasesV1(raw:unknown):readonly HeadquartersDurableCase[]{
  const seen=new Set<string>();
  return list(raw).map(v=>{
    const r=obj(v),caseId=uuid(r.caseId),workspaceId=uuid(r.workspaceId),subjectId=uuid(r.subjectId);
    if(seen.has(caseId))throw new TypeError("Duplicate Headquarters case in page");seen.add(caseId);
    if(typeof r.receiptCount!=="number"||!Number.isSafeInteger(r.receiptCount)||r.receiptCount<0)throw new TypeError("Invalid case receipt count");
    const result:HeadquartersDurableCase={
      caseId,workspaceId,subjectId,caseRevision:revision(r.caseRevision),
      subjectType:str(r.subjectType),claimFamily:str(r.claimFamily),claimKey:str(r.claimKey),
      state:str(r.state),stage:str(r.stage),riskClass:str(r.riskClass),
      reviewId:r.reviewId===null?null:uuid(r.reviewId),receiptCount:Number(r.receiptCount),
      updatedAt:date(r.updatedAt),nextActionAt:maybeDate(r.nextActionAt),
    };
    return Object.freeze(result);
  });
}
export async function loadDurableHeadquartersCasesV1(rpc:HeadquartersRpc=directRpc):Promise<readonly HeadquartersDurableCase[]>{
  const cases: HeadquartersDurableCase[] = [];
  const seen=new Set<string>();
  let beforeTimestamp:string|null=null, beforeId:string|null=null;
  for(let page=0;page<MAX_CASE_PAGES;page++){
    const batch=projectDurableCasesV1(await call(rpc,"admin_mizizi_cases_v1",{
      p_limit:CASE_PAGE_SIZE,p_before_updated_at:beforeTimestamp,p_before_case_id:beforeId,
    }));
    for(const item of batch){
      if(seen.has(item.caseId))throw new TypeError("Repeated Headquarters case across pages");
      if(beforeTimestamp !== null && (
        item.updatedAt > beforeTimestamp ||
        (item.updatedAt === beforeTimestamp && item.caseId >= beforeId!)
      ))throw new TypeError("Headquarters pagination lost recorded ordering");
      seen.add(item.caseId);cases.push(item);
      beforeTimestamp=item.updatedAt;beforeId=item.caseId;
    }
    if(batch.length<CASE_PAGE_SIZE)return Object.freeze(cases);
  }
  throw new RangeError("Headquarters case snapshot exceeds safe page limit");
}
export function projectHeadquartersCaseEventsV1(raw:unknown):readonly HeadquartersCaseEvent[]{
  let lastRevision=Number.POSITIVE_INFINITY;
  const seen=new Set<string>();
  return Object.freeze(list(raw).map(value=>{
    const r=obj(value),eventId=uuid(r.eventId),currentRevision=revision(r.revision);
    const eventType=r.type;
    if(seen.has(eventId)||currentRevision>=lastRevision ||
      (eventType!=="case_created"&&eventType!=="case_state_changed"))
      throw new TypeError("Invalid immutable Headquarters case timeline");
    seen.add(eventId);lastRevision=currentRevision;
    const state=str(r.state),stage=str(r.stage);
    const previousState=r.previousState===null?null:str(r.previousState);
    const previousStage=r.previousStage===null?null:str(r.previousStage);
    if((eventType==="case_created") !== (previousState===null && previousStage===null))
      throw new TypeError("Headquarters journal creation state disagrees");
    return Object.freeze({eventId,revision:currentRevision,type:eventType,
      previousState,state,previousStage,stage,reason:str(r.reason),
      actorKey:str(r.actorKey),recordedAt:date(r.recordedAt)} as HeadquartersCaseEvent);
  }));
}
export async function loadHeadquartersCaseEventsV1(caseId:string,rpc:HeadquartersRpc=directRpc):Promise<readonly HeadquartersCaseEvent[]>{
  return projectHeadquartersCaseEventsV1(await call(rpc,"admin_mizizi_case_events_v1",{
    p_case_id:uuid(caseId),p_limit:100,
  }));
}
export async function beginMiziziCaseResearchV1(
  input:Readonly<{caseId:string;expectedRevision:number;reason:string}>,rpc:HeadquartersRpc=directRpc,
):Promise<Readonly<{caseId:string;revision:number;stage:"research"}>>{
  const caseId=uuid(input.caseId),expectedRevision=revision(input.expectedRevision);
  const reason=input.reason?.trim();
  if(typeof reason!=="string"||reason.length<12||reason.length>1000)throw new TypeError("Provide a specific research reason");
  const r=obj(await call(rpc,"admin_mizizi_begin_case_research_v1",{
    p_case_id:caseId,p_expected_revision:expectedRevision,p_reason:reason,
  }));
  if(uuid(r.caseId)!==caseId||revision(r.revision)!==expectedRevision+1||
    r.stage!=="research"||r.state!=="in_progress"||!UUID.test(str(r.workspaceId)))
    throw new TypeError("Headquarters transition receipt does not match the requested case");
  return Object.freeze({caseId,revision:expectedRevision+1,stage:"research" as const});
}
/**
 * Chart-origin cases have no Registry review-item receipt. Unlike normal
 * Headquarters cases they must use the exact G3 chart-only transition.
 * The operator explicitly signs one case transition; neither this adapter nor
 * the SQL transition issues a worker job, source grant or spend permission.
 */
export const CHART_CASE_RESEARCH_ACKNOWLEDGEMENT =
  "I authorize read-only investigation of this chart recording hypothesis.";
const CHART_INPUT_SHA = /^[a-f0-9]{64}$/;
type ChartResearchPreparationReader = () => Promise<unknown>;

async function currentChartResearchPreparationV1(): Promise<unknown> {
  const {data,error}=await supabase.functions.invoke(
    "charts2-capture?mode=studio_mizizi_prepare",{body:{}},
  );
  if(error || !data?.ok)throw new Error("Current Charts2 evidence preparation unavailable");
  return data;
}

export async function beginMiziziChartCaseResearchV1(
  input:Readonly<{caseId:string;expectedRevision:number;acknowledgement:string}>,
  rpc:HeadquartersRpc=directRpc,
  readPreparation:ChartResearchPreparationReader=currentChartResearchPreparationV1,
):Promise<Readonly<{caseId:string;revision:number;stage:"research"}>>{
  const caseId=uuid(input.caseId),expectedRevision=revision(input.expectedRevision);
  if(input.acknowledgement!==CHART_CASE_RESEARCH_ACKNOWLEDGEMENT)
    throw new TypeError("Exact operator chart research authorization required");
  // Never trust a caller-provided digest. The five private originals are
  // checked by the existing authenticated Studio gate on every transition.
  const prepared=obj(await readPreparation());
  const digest=prepared.input_sha256;
  if(prepared.contract!=="charts2-mizizi-admission-preparation/v1"||
     typeof digest!=="string"||!CHART_INPUT_SHA.test(digest)||
     prepared.server_verified_originals!==5||
     prepared.total_positions!==600||
     typeof prepared.group_count!=="number"||
     !Number.isSafeInteger(prepared.group_count)||
     prepared.group_count<1||prepared.group_count>600||
     prepared.research_dispatched!==false||prepared.can_publish!==false)
    throw new TypeError("Current original-bound Charts2 admission preflight invalid");
  const r=obj(await call(rpc,"admin_mizizi_begin_chart_case_research_v1",{
    p_case_id:caseId,p_expected_revision:expectedRevision,
    p_expected_input_sha256:digest,
    p_acknowledgement:CHART_CASE_RESEARCH_ACKNOWLEDGEMENT,
  }));
  if(uuid(r.caseId)!==caseId||revision(r.revision)!==expectedRevision+1||
     r.stage!=="research"||r.state!=="in_progress"||!UUID.test(str(r.workspaceId))||
     r.jobsDispatched!==0||r.canPublish!==false)
    throw new TypeError("Chart research transition receipt does not confirm an unqueued private case");
  return Object.freeze({caseId,revision:expectedRevision+1,stage:"research" as const});
}

/** Authenticated exact-ID note readback; never list private Notes via Data API.
 * A note remains an attributed original observation, not a verified claim.
 * Only the existing stewardship SQL RPC may return the private content. */
export type HeadquartersFactualNoteV1 = Readonly<{
  noteId:string;caseId:string;workspaceId:string;expectedRevision:number;
  noteSha256:string;fieldKey:string;noteKind:string;consultationMethod:string;
  sourceLocator:string;noteText:string;observedAt:string;
  authorKind:"operator"|"research_worker";
  reviewRevision:number;reviewDecision:"admitted"|"revoked"|null;
  verified:false;
}>;
const NOTE_SHA=/^[a-f0-9]{64}$/;
const NOTE_FIELDS=new Set(["subject_version","release_date","performer",
  "composition_credits","recording_production","label_distribution"]);
const NOTE_KINDS=new Set(["direct_observation","attributed_claim","inference"]);
export async function loadHeadquartersFactualNoteV1(
  caseId:string,noteId:string,rpc:HeadquartersRpc=directRpc,
):Promise<HeadquartersFactualNoteV1|null>{
  const expectedCase=uuid(caseId),expectedNote=uuid(noteId);
  const raw=await call(rpc,"admin_mizizi_read_factual_note_v1",{p_note_id:expectedNote});
  if(raw===null)return null;
  const packet=obj(raw);
  if(packet.contract!=="mizizi.factual_note_private_read.v1"||packet.verified!==false)
    throw new TypeError("Unverified factual note readback shape");
  const n=obj(packet.note);
  const actualId=uuid(n.note_id),actualCase=uuid(n.case_id),workspaceId=uuid(n.workspace_id);
  const sha=str(n.note_sha256),fieldKey=str(n.field_key),noteKind=str(n.note_kind);
  const method=str(n.consultation_method);
  if(actualId!==expectedNote||actualCase!==expectedCase||
    !NOTE_SHA.test(sha)||!NOTE_FIELDS.has(fieldKey)||!NOTE_KINDS.has(noteKind)||
    !["manual_public_consultation","manual_first_party_consultation",
      "autonomous_authorized_consultation"].includes(method)||
    typeof n.note_text!=="string"||n.note_text.length<8||n.note_text.length>1200||
    typeof n.source_locator!=="string"||!/^https:\/\/[a-z0-9.-]+\/[A-Za-z0-9_./~%-]+$/.test(n.source_locator)||
    (n.author_id===null)===(n.author_job_id===null))
    throw new TypeError("Factual note source or case identity changed");
  const review=packet.latestReview===null?null:obj(packet.latestReview);
  let reviewRevision=0,reviewDecision:"admitted"|"revoked"|null=null;
  if(review!==null){
    reviewRevision=revision(review.revision);
    reviewDecision=review.decision==="admitted"?"admitted":
      review.decision==="revoked"?"revoked":null;
    if(reviewDecision===null||uuid(review.note_id)!==expectedNote||
      str(review.note_sha256)!==sha||!UUID.test(str(review.reviewer_id)))
      throw new TypeError("Factual note review mismatch");
  }
  return Object.freeze({noteId:actualId,caseId:actualCase,workspaceId,
    expectedRevision:revision(n.expected_revision),noteSha256:sha,
    fieldKey,noteKind,consultationMethod:method,sourceLocator:n.source_locator,
    noteText:n.note_text,observedAt:date(n.observed_at),
    authorKind:n.author_id===null?"research_worker" as const:"operator" as const,
    reviewRevision,reviewDecision,verified:false as const});
}

/** Chart-only Artist-origin provenance is NOT canonical Registry data.
 * Source claims and review decisions remain informational and private. */
export type HeadquartersOriginRole="lead"|"featured"|"collaborator"|"unresolved";
export type HeadquartersOriginDisposition="supported"|"conflicted"|"unknown";
export type HeadquartersOriginNote=Readonly<{
 noteId:string;caseId:string;creditKey:string;creditRole:HeadquartersOriginRole;
 artistDisplay:string;artistIdentitySha256:string|null;claimedOriginIso2:string|null;
 consultationMethod:"manual_public_consultation"|"manual_first_party_consultation"|"autonomous_authorized_consultation";
 sourceLocator:string;sourcePayloadSha256:string;originalNote:string;
 noteSha256:string;observedAt:string;authorId:string|null;
 authorJobId:string|null;authorWorkerId:string|null;
 originPassFingerprint:string|null;originSourceId:string|null;
}>;
export type HeadquartersOriginReview=Readonly<{
 creditKey:string;reviewRevision:number;artistDisplay:string;creditRole:HeadquartersOriginRole;
 artistIdentitySha256:string|null;disposition:HeadquartersOriginDisposition;
 originIso2:string|null;noteIds:readonly string[];reviewerId:string;
 reviewRef:string;reviewNote:string;recordedAt:string;
}>;
export type HeadquartersChartArtistOrigins=Readonly<{
 caseId:string;workspaceId:string;expectedRevision:number;
 membershipSha256:string;observationSha256:string;
 originPolicy:"informational_non_blocking";registryWrites:0;publicExposure:false;
 notes:readonly HeadquartersOriginNote[];reviews:readonly HeadquartersOriginReview[];
}>;
const ORIGIN_SHA=/^[a-f0-9]{64}$/;
const ORIGIN_ISO2=/^[A-Z]{2}$/;
const ORIGIN_ROLES=new Set(["lead","featured","collaborator","unresolved"]);
const ORIGIN_DECISIONS=new Set(["supported","conflicted","unknown"]);
function exactDigest(value:unknown):string{
 if(typeof value!=="string"||!ORIGIN_SHA.test(value))throw new TypeError("Invalid Artist-origin digest");
 return value;
}
function iso2OrNull(value:unknown):string|null{
 if(value===null)return null;
 if(typeof value!=="string"||!ORIGIN_ISO2.test(value))
  throw new TypeError("Invalid Artist-origin ISO2");
 return value;
}
function originText(value:unknown,min:number,max:number):string{
 if(typeof value!=="string"||value.length<min||value.length>max||
    value.trim()!==value||/[\u0000-\u001f\u007f]/.test(value))
  throw new TypeError("Invalid Artist-origin text");
 return value;
}
function originRole(value:unknown):HeadquartersOriginRole{
 if(typeof value!=="string"||!ORIGIN_ROLES.has(value))
  throw new TypeError("Invalid Artist-origin credit role");
 return value as HeadquartersOriginRole;
}
function originSource(value:unknown,allowMachineAnchor=false):string{
 const raw=originText(value,12,1000);
 const grammar=allowMachineAnchor?
  /^https:\/\/[a-z0-9.-]+\/[A-Za-z0-9_./~%-]+(#[A-Za-z0-9_./~%-]+)?$/:
  /^https:\/\/[a-z0-9.-]+\/[A-Za-z0-9_./~%-]+$/;
 if(!grammar.test(raw)||
    /%(2e|2f|5c|25|00)/i.test(raw)||/\/\.{1,2}(?:\/|$)/.test(raw))
  throw new TypeError("Invalid Artist-origin source URL");
 const parsed=new URL(raw);
 if(parsed.username||parsed.password||parsed.port||parsed.search||
    (parsed.hash&&(!allowMachineAnchor||!/^#[A-Za-z0-9_./~%-]+$/.test(parsed.hash)))||
    parsed.hostname==="localhost"||parsed.hostname.endsWith(".local")||
    /^(?:\d{1,3}\.){3}\d{1,3}$/.test(parsed.hostname))
  throw new TypeError("Unsafe Artist-origin source URL");
 return raw;
}
/** Parse only the server's exact signed-in private readback. Fail closed on
 * cross-case notes, forged review, self-review and unsupported origin outcomes. */
export function projectHeadquartersChartArtistOriginV1(
 raw:unknown,caseId:string,expectedRevision:number,
):HeadquartersChartArtistOrigins{
 const exactCase=uuid(caseId);
 if(!Number.isSafeInteger(expectedRevision)||expectedRevision<1)
  throw new TypeError("Invalid Artist-origin case revision");
 const p=obj(raw);
 if(p.contract!=="charts2.g3.artist_origin_private_readback.v1"||
    uuid(p.caseId)!==exactCase||p.expectedRevision!==expectedRevision||
    p.originPolicy!=="informational_non_blocking"||
    p.registryWrites!==0||p.publicExposure!==false)
  throw new TypeError("Artist-origin private case or release scope mismatch");
 const workspaceId=uuid(p.workspaceId);
 const membershipSha256=exactDigest(p.membershipSha256);
 const observationSha256=exactDigest(p.observationSha256);
 const rawNotes=list(p.notes),rawReviews=list(p.reviews);
 if(rawNotes.length>256||rawReviews.length>64)
  throw new RangeError("Artist-origin private readback exceeds bounds");
 const byId=new Map<string,HeadquartersOriginNote>();
 const notes=rawNotes.map(v=>{
  const n=obj(v),noteId=uuid(n.noteId),actualCase=uuid(n.caseId);
  const creditKey=exactDigest(n.creditKey),creditRole=originRole(n.creditRole);
  const identity=n.artistIdentitySha256===null?null:exactDigest(n.artistIdentitySha256);
  const origin=iso2OrNull(n.claimedOriginIso2);
  if(actualCase!==exactCase||byId.has(noteId)||
     (creditRole==="unresolved")!==(identity===null)||
     (identity===null&&origin!==null))
   throw new TypeError("Unbound Artist-origin claim or duplicate note");
  const machine=n.consultationMethod==="autonomous_authorized_consultation";
  const authorId=n.authorId===null?null:uuid(n.authorId);
  const authorJobId=n.authorJobId==null?null:uuid(n.authorJobId);
  const authorWorkerId=n.authorWorkerId==null?null:n.authorWorkerId;
  const originPassFingerprint=n.originPassFingerprint==null?null:exactDigest(n.originPassFingerprint);
  const originSourceId=n.originSourceId==null?null:uuid(n.originSourceId);
  if(!(machine||n.consultationMethod==="manual_public_consultation"||
     n.consultationMethod==="manual_first_party_consultation")||
     (machine ? authorId!==null||authorJobId===null||
       typeof authorWorkerId!=="string"||
       !/^mizizi-chart:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(authorWorkerId)||
       originPassFingerprint===null||originSourceId===null
       : authorId===null||authorJobId!==null||authorWorkerId!==null||
         originPassFingerprint!==null||originSourceId!==null))
   throw new TypeError("Artist-origin original researcher attribution mismatch");
  const note:HeadquartersOriginNote=Object.freeze({
   noteId,caseId:actualCase,creditKey,creditRole,
   artistDisplay:originText(n.artistDisplay,1,256),
   artistIdentitySha256:identity,claimedOriginIso2:origin,
   consultationMethod:n.consultationMethod,sourceLocator:originSource(n.sourceLocator,machine),
   sourcePayloadSha256:exactDigest(n.sourcePayloadSha256),
   originalNote:originText(n.originalNote,24,1200),noteSha256:exactDigest(n.noteSha256),
   observedAt:date(n.observedAt),authorId,authorJobId,authorWorkerId,
   originPassFingerprint,originSourceId,
  });
  byId.set(noteId,note);return note;
 });
 const seenCredits=new Set<string>();
 const reviews=rawReviews.map(v=>{
  const r=obj(v),creditKey=exactDigest(r.creditKey);
  const role=originRole(r.creditRole);
  const identity=r.artistIdentitySha256===null?null:exactDigest(r.artistIdentitySha256);
  const disposition=r.disposition;
  if(seenCredits.has(creditKey)||typeof disposition!=="string"||
     !ORIGIN_DECISIONS.has(disposition))
   throw new TypeError("Duplicate or invalid Artist-origin review");
  seenCredits.add(creditKey);
  const origin=iso2OrNull(r.originIso2);
  if((disposition==="supported")!==(origin!==null)||
     ((identity===null||role==="unresolved")&&disposition!=="unknown"))
   throw new TypeError("Unsupported Artist-origin disposition");
  const noteIds=list(r.noteIds).map(uuid);
  if(noteIds.length<1||noteIds.length>8||new Set(noteIds).size!==noteIds.length)
   throw new TypeError("Invalid Artist-origin review note set");
  const reviewerId=uuid(r.reviewerId);
  const consulted=noteIds.map(id=>{
   const note=byId.get(id);
   if(!note||note.creditKey!==creditKey||note.creditRole!==role||
      note.artistDisplay!==r.artistDisplay||note.artistIdentitySha256!==identity||
      note.authorId===reviewerId)
    throw new TypeError("Unbound Artist-origin reviewer or source");
   return note;
  });
  const codes=new Set(consulted.map(n=>n.claimedOriginIso2).filter(x=>x!==null));
  if(disposition==="supported"&&(!codes.has(origin)||codes.size!==1))
   throw new TypeError("Origin country not corroborated by selected notes");
  if(disposition==="conflicted"){
   const hosts=new Set(consulted.filter(n=>n.claimedOriginIso2!==null)
    .map(n=>new URL(n.sourceLocator).hostname));
   if(codes.size<2||hosts.size<2)
    throw new TypeError("Artist-origin conflict lacks distinct independent hosts");
  }
  if(disposition==="unknown"&&codes.size>1)
   throw new TypeError("Unacknowledged origin conflict");
  const review:HeadquartersOriginReview=Object.freeze({
   creditKey,reviewRevision:revision(r.reviewRevision),
   artistDisplay:originText(r.artistDisplay,1,256),creditRole:role,
   artistIdentitySha256:identity,disposition:disposition as HeadquartersOriginDisposition,
   originIso2:origin,noteIds:Object.freeze(noteIds),reviewerId,
   reviewRef:originText(r.reviewRef,8,500),
   reviewNote:originText(r.reviewNote,40,1000),recordedAt:date(r.recordedAt),
  });
  return review;
 });
 return Object.freeze({caseId:exactCase,workspaceId,expectedRevision,membershipSha256,
  observationSha256,originPolicy:"informational_non_blocking" as const,
  registryWrites:0 as const,publicExposure:false as const,
  notes:Object.freeze(notes),reviews:Object.freeze(reviews)});
}
/** Exact case/revision only, never Data API private-table reads. */
export async function loadHeadquartersChartArtistOriginV1(
 caseId:string,expectedRevision:number,rpc:HeadquartersRpc=directRpc,
):Promise<HeadquartersChartArtistOrigins>{
 const exactCase=uuid(caseId);
 if(!Number.isSafeInteger(expectedRevision)||expectedRevision<1)
  throw new TypeError("Invalid expected Artist-origin revision");
 const raw=await call(rpc,"admin_mizizi_read_chart_artist_origin_v1",{
  p_case_id:exactCase,p_expected_revision:expectedRevision,
 });
 if(raw===null)throw new TypeError("Exact Artist-origin private readback missing");
 return projectHeadquartersChartArtistOriginV1(raw,exactCase,expectedRevision);
}

export function projectWorkspaceHoldsV1(raw:unknown):readonly HeadquartersHold[]{
  const seen=new Set<string>();
  return list(raw).map(value=>{
    const r=obj(value),holdId=uuid(r.holdId),status=r.status,scopeKind=r.scopeKind;
    if(seen.has(holdId)||!(["active","released"].includes(String(status)))||
      !(["global","workspace","operation"].includes(String(scopeKind))))throw new TypeError("Invalid Headquarters hold");
    seen.add(holdId);
    return Object.freeze({holdId,holdKey:str(r.holdKey),scopeKind:scopeKind as HeadquartersHold["scopeKind"],
      status:status as HeadquartersHold["status"],revision:revision(r.revision),reason:str(r.reason),
      heldAt:date(r.heldAt),releasedAt:maybeDate(r.releasedAt)});
  });
}
export async function loadHeadquartersHoldsV1(rpc:HeadquartersRpc=directRpc):Promise<readonly HeadquartersHold[]>{
  return projectWorkspaceHoldsV1(await call(rpc,"admin_mizizi_list_workspace_holds_v1",{p_limit:100}));
}
/** Do not mistake malformed data, network failure or a conflicting HTTP result
 * for permission denial: ambiguous transport must NEVER offer bootstrap. */
export type HeadquartersDashboardLoadV1 =
  | Readonly<{kind:"ready"; cases:readonly HeadquartersDurableCase[]; holds:readonly HeadquartersHold[]}>
  | Readonly<{kind:"denied"|"unavailable"}>;

export async function loadHeadquartersDashboardV1(
  rpc:HeadquartersRpc=directRpc,
):Promise<HeadquartersDashboardLoadV1>{
  const [cases,holds]=await Promise.allSettled([
    loadDurableHeadquartersCasesV1(rpc),loadHeadquartersHoldsV1(rpc),
  ]);
  if(cases.status==="fulfilled"&&holds.status==="fulfilled")
    return Object.freeze({kind:"ready" as const,cases:cases.value,holds:holds.value});
  const failures=[cases,holds].filter(
    (item):item is PromiseRejectedResult=>item.status==="rejected",
  );
  if(failures.every(item=>item.reason instanceof HeadquartersAuthorizationDeniedError))
    return Object.freeze({kind:"denied" as const});
  return Object.freeze({kind:"unavailable" as const});
}

/** Display eligibility is advisory; the database remains the authorization authority. */
export function canOfferInternalWorkspaceSetupV1(
  loading:boolean,canManageRegistry:boolean,canManageUsers:boolean,
):boolean {
  return !loading && canManageRegistry && canManageUsers;
}

export async function bootstrapHeadquartersOwnerV1(reason:string,rpc:HeadquartersRpc=directRpc):Promise<string>{
  if(typeof reason!=="string"||reason.trim().length<12||reason.trim().length>1000)throw new TypeError("Specify why you are setting up Headquarters");
  return uuid(await call(rpc,"admin_mizizi_bootstrap_internal_owner_v1",{p_reason:reason.trim()}));
}
export async function startWorkspaceHoldV1(reason:string,key:string,rpc:HeadquartersRpc=directRpc):Promise<string>{
  if(typeof reason!=="string"||reason.trim().length<12||reason.trim().length>2000)
    throw new TypeError("Specify a meaningful reason for Hold Writes");
  if(!/^[A-Za-z0-9][A-Za-z0-9:_./-]{7,159}$/.test(key))throw new TypeError("Invalid Hold Writes key");
  const result=obj(await call(rpc,"admin_mizizi_hold_workspace_writes_v1",{
    p_hold_key:key,p_reason:reason.trim(),p_review_after:null,
  }));
  if(result.status!=="active"||result.holdKey!==key||revision(result.revision)!==1)
    throw new TypeError("Hold Writes receipt does not match the requested hold");
  return uuid(result.holdId);
}
export async function releaseWorkspaceHoldV1(
  hold:HeadquartersHold,reason:string,rpc:HeadquartersRpc=directRpc,
):Promise<void>{
  if(hold.status!=="active"||typeof reason!=="string"||reason.trim().length<12||reason.trim().length>1000)
    throw new TypeError("Cannot release an inactive hold without a reason");
  const result=obj(await call(rpc,"admin_mizizi_release_workspace_hold_v1",{
    p_hold_id:uuid(hold.holdId),p_expected_revision:revision(hold.revision),p_reason:reason.trim(),
  }));
  if(result.status!=="released"||uuid(result.holdId)!==hold.holdId||
    revision(result.revision)!==hold.revision+1)throw new TypeError("Hold release receipt mismatch");
}
