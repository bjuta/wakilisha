/**
 * G3 chart-only Artist-origin source-to-review handoff.
 * A G1 chart hypothesis is NOT a Registry admission; chart observation labels,
 * search leads and an analyst's ISO2 suggestion are NOT verified Artist origin.
 * This read-only handoff neither acquires a source, calls a model/provider,
 * writes a Note, impersonates a human steward nor changes chart eligibility.
 * It requires current independently verified case, immutable research journal,
 * rights/custody and Artist credit before emitting an unreviewed proposal.
 */
import {createHash} from 'node:crypto';
import {readG3SelectedPrimariesV1} from './charts2-g3-selected-tick-v1.mjs';
import {validG3ArtistOriginIso2V1} from './charts2-g3-artist-origin-review-v1.mjs';

export const G3_ORIGIN_SOURCE_HANDOFF_CONTRACT='charts2.g3.artist_origin_source_handoff.v1';
const SHA=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const roles=new Set(['lead','featured','collaborator','unresolved']);
const bases=new Set(['first_party','documented_consent','documented_contract','open_license']);
const fail=code=>{throw Error('CHARTS2_G3_ORIGIN_HANDOFF_'+code);};
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const sha=x=>createHash('sha256').update(x,'utf8').digest('hex');
const text=(x,min,max)=>typeof x==='string'&&x===x.trim()&&x.length>=min&&x.length<=max&&!/[\p{Cc}\p{Cf}]/u.test(x);
const validTime=(x,now)=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&Date.parse(x)<=now;
const sourceExcerpt=x=>typeof x==='string'&&x.length>=24&&x.length<=10000&&
 !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(x);
const chartWorker=/^mizizi-chart:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const mzMode='mizizi_worker_for_founder_review_v1';
const workerScoped=b=>b.evidenceMode===mzMode;
const positionKey=p=>[p.source_key,p.receipt_id,p.rank,p.original_sha256].join(':');
const url=x=>{
 if(!text(x,13,1000)||/[?#\\]/.test(x)||/%(?:2e|2f|5c|25|00)/i.test(x))return false;
 try {const u=new URL(x);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&
  u.hostname.includes('.')&&!u.hostname.endsWith('.')&&!/^(?:localhost|\d+\.\d+\.\d+\.\d+)$/i.test(u.hostname)&&
  !/(?:^|\.)(?:example\.(?:com|org|net)|local|internal|test|invalid|example|onion|lan|arpa)$/.test(u.hostname)&&u.href===x;
 }catch{return false;}
};
// An exact MIZIZI source receipt may contain a bounded public text anchor.
 // Preserve it only for real worker evidence; human Note grammar is narrower.
const journalCitationUrl=x=>{
 if(url(x))return true;
 if(typeof x!=='string')return false;
 const idx=x.indexOf('#');
 return idx>0&&/^#[A-Za-z0-9_./~%-]+$/.test(x.slice(idx))&&url(x.slice(0,idx));
};
function qualifyPrimary(manifestJsonText,membershipSha256,slot,current){
 const manifest=readG3SelectedPrimariesV1(manifestJsonText,membershipSha256);
 const member=manifest.primaries.find(x=>x.slot===slot);
 if(!member||!object(current)||!UUID.test(current.caseId)||!UUID.test(current.workspaceId)||
  !Number.isSafeInteger(current.expectedRevision)||current.expectedRevision<2||
  current.admissionInputSha256!==manifest.inputSha256||
  !SHA.test(current.membershipSha256)||current.membershipSha256===membershipSha256||
  !SHA.test(current.observationSha256)||
  current.caseState!=='in_progress'||current.currentStage!=='research'||
  current.initialDisposition!=='research'||!Array.isArray(current.positions)||
  current.positions.length!==member.positions.length||
  current.positions.some((p,i)=>!object(p)||positionKey(p)!==positionKey(member.positions[i])))
  fail('SELECTED_CASE_NOT_CURRENT');
 if(!Array.isArray(current.creditSubjects)||current.creditSubjects.length<1||current.creditSubjects.length>12)
  fail('CREDIT_SUBJECTS_NOT_QUALIFIED');
 const seen=new Set();
 const credits=current.creditSubjects.map(s=>{
  if(!object(s)||!SHA.test(s.creditKey)||seen.has(s.creditKey)||
   !roles.has(s.role)||!text(s.artistDisplay,1,256)||
   !Number.isSafeInteger(s.creditRevision)||s.creditRevision<1||
   (s.role==='unresolved'?(s.artistIdentitySha256!==null):!SHA.test(s.artistIdentitySha256)))
   fail('CREDIT_SUBJECTS_NOT_QUALIFIED');
  seen.add(s.creditKey);
  return Object.freeze({creditKey:s.creditKey,role:s.role,
   artistDisplay:s.artistDisplay,artistIdentitySha256:s.artistIdentitySha256,
   creditRevision:s.creditRevision});
 });
 return {manifest,member,credits};
}
/**
 * Independently revalidate selected G1 case membership using the existing
 * service-role, current-lease SQL v2 context. This gate has no Artist-credit
 * authority; verifyArtistCredit must still check the actual credited people.
 * Case membership SHA and G1 manifest SHA are different hashes by design.
 */
export async function verifyG3ChartOriginLeasedCaseContextV1({
 serviceRpc,jobId,workerId,binding
}={}){
 const chartWorker=/^mizizi-chart:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
 if(typeof serviceRpc!=='function'||!UUID.test(jobId)||!chartWorker.test(workerId)||
  !object(binding)||binding.contract!==G3_ORIGIN_SOURCE_HANDOFF_CONTRACT||
  !UUID.test(binding.caseId)||!UUID.test(binding.workspaceId)||
  !SHA.test(binding.caseMembershipSha256)||!SHA.test(binding.membershipSha256)||
  binding.caseMembershipSha256===binding.membershipSha256||
  (workerScoped(binding)&&(binding.researchJobId!==jobId||binding.researchWorkerId!==workerId))||
  !SHA.test(binding.observationSha256)||!Number.isSafeInteger(binding.expectedRevision)||
  binding.expectedRevision<2||!Array.isArray(binding.selectedPositions)||
  binding.selectedPositions.length<1||binding.selectedPositions.length>5)return false;
 let context;
 try{
  const response=await serviceRpc('mizizi_read_leased_chart_research_context_v2',{
   p_job_id:jobId,p_worker_id:workerId});
  if(!response||response.error||!object(response.data))return false;
  context=response.data;
 }catch{return false;}
 if(context.contract!=='mizizi.charts.research_context.v1'||
  context.jobId!==jobId||context.caseId!==binding.caseId||
  context.workspaceId!==binding.workspaceId||
  context.expectedRevision!==binding.expectedRevision||
  context.membershipSha256!==binding.caseMembershipSha256||
  context.observationSha256!==binding.observationSha256||
  context.publicSourceSearchApproved!==false||
  context.externalModelProcessingAllowed!==false||
  !Array.isArray(context.positions)||
  context.positions.length!==binding.selectedPositions.length)return false;
 const keys=arr=>{
  const result=[];
  for(const p of arr){
   if(!object(p)||!text(p.source_key,3,40)||!UUID.test(p.receipt_id)||
    !SHA.test(p.original_sha256)||!Number.isSafeInteger(p.rank)||p.rank<1||
    p.rank>200)return null;
   result.push(positionKey(p));
  }
  return new Set(result).size===arr.length?result.sort():null;
 };
 const expected=keys(binding.selectedPositions),actual=keys(context.positions);
 return expected!==null&&actual!==null&&expected.length===actual.length&&
  expected.every((key,i)=>key===actual[i]);
}

/**
 * Recheck one journaled source against the EXISTING G2 worker's trusted,
 * current-use ResearchSourceVerifierV1(job, sourceIds) authority. A journal
 * receipt and a source URL do not grant rights. No provider call is made
 * here; the host must reuse a permission/custody verifier independently
 * backed by its real source system, never a model or fixture callback.
 *
 * The current lease and G1 membership must also be confirmed by the
 * separate SQL v2 case adapter. This check does not authorize disclosure
 * to a model, original-Note submission, or human reviewer attestation.
 */
export async function verifyG3ChartOriginCurrentSourceAuthorityV1({
 verifySources,job,binding,now=Date.now
}={}){
 if(typeof verifySources!=='function'||!object(job)||!object(job.chartContext)||
  !object(binding)||binding.contract!==G3_ORIGIN_SOURCE_HANDOFF_CONTRACT||
  typeof now!=='function'||!UUID.test(job.jobId)||
  job.caseId!==binding.caseId||job.workspaceId!==binding.workspaceId||
  (workerScoped(binding)&&job.jobId!==binding.researchJobId)||
  job.expectedRevision!==binding.expectedRevision||
  job.chartContext.contract!=='mizizi.charts.research_context.v1'||
  job.chartContext.jobId!==job.jobId||
  job.chartContext.caseId!==binding.caseId||
  job.chartContext.workspaceId!==binding.workspaceId||
  job.chartContext.expectedRevision!==binding.expectedRevision||
  job.chartContext.membershipSha256!==binding.caseMembershipSha256||
  job.chartContext.observationSha256!==binding.observationSha256||
  job.chartContext.publicSourceSearchApproved!==false||
  job.chartContext.externalModelProcessingAllowed!==false||
  !UUID.test(binding.sourceId)||!SHA.test(binding.sourcePayloadSha256)||
  !bases.has(binding.sourceUseBasis)||
  !text(binding.sourceOriginKey,8,500)||
  !text(binding.sourceLineageKey,8,500)||
  !text(binding.sourceAuthorityRef,8,500))return false;
 let clock;
 try{clock=now();}catch{return false;}
 if(!Number.isFinite(clock)||!validTime(binding.observedAt,clock))return false;
 let records;
 try{records=await verifySources(job,Object.freeze([binding.sourceId]));}
 catch{return false;}
 let afterRead;
 try{afterRead=now();}catch{return false;}
 if(!Number.isFinite(afterRead)||afterRead<clock||
  !validTime(binding.observedAt,afterRead))return false;
 if(!Array.isArray(records)||records.length!==1)return false;
 const source=records[0];
 if(!object(source)||source.sourceId!==binding.sourceId||
  source.caseId!==binding.caseId||source.workspaceId!==binding.workspaceId||
  source.sourceUseBasis!==binding.sourceUseBasis||
  source.permissionAuthorityRef!==binding.sourceAuthorityRef||
  source.sourceOriginRef!==binding.sourceOriginKey||
  source.lineageKey!==binding.sourceLineageKey||
  source.sourcePayloadFingerprint!==binding.sourcePayloadSha256||
  source.privateResearchAllowed!==true||source.revokedAt!==null||
  !validTime(source.observedAt,afterRead)||
  Date.parse(source.observedAt)!==Date.parse(binding.observedAt)||
  (source.validUntil!==null&&
   (typeof source.validUntil!=='string'||
    !Number.isFinite(Date.parse(source.validUntil))||
    Date.parse(source.validUntil)<=afterRead)))return false;
 return true;
}

/**
 * Verify an origin handoff against the existing service-role, current-lease
 * research journal readback. Not a lease issuer, source-rights grant, source
 * acquisition, human consultation, or substitute for independent review.
 * Only a trusted server runtime may supply serviceRpc and leased job identity.
 */
export async function verifyG3ChartOriginLeasedJournalV1({
 serviceRpc,jobId,workerId,binding
}={}){
 const worker=/^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$/;
 if(typeof serviceRpc!=='function'||!UUID.test(jobId)||!worker.test(workerId)||
  !object(binding)||binding.contract!==G3_ORIGIN_SOURCE_HANDOFF_CONTRACT||
  !UUID.test(binding.caseId)||!UUID.test(binding.workspaceId)||
  (workerScoped(binding)&&(binding.researchJobId!==jobId||binding.researchWorkerId!==workerId))||
  !UUID.test(binding.sourceId)||!SHA.test(binding.researchPassFingerprint)||
  !SHA.test(binding.sourcePayloadSha256)||!SHA.test(binding.sourceExcerptSha256)||
  !Number.isSafeInteger(binding.researchPassOrdinal)||binding.researchPassOrdinal<1)
  return false;
 let rows;
 try{
  const response=await serviceRpc('mizizi_read_research_passes_v1',{
   p_job_id:jobId,p_worker_id:workerId});
  if(!response||response.error||!Array.isArray(response.data))return false;
  rows=response.data;
 }catch{return false;}
 if(rows.length<1||rows.length>10000)return false;
 let predecessor=null,matched=false;
 for(let i=0;i<rows.length;i++){
  const row=rows[i];
  if(!object(row)||row.ordinal!==i+1||!SHA.test(row.fingerprint)||
   typeof row.body_text!=='string'||Buffer.byteLength(row.body_text,'utf8')>32768||
   sha(row.body_text)!==row.fingerprint)return false;
  let body;
  try{body=JSON.parse(row.body_text);}catch{return false;}
  if(!object(body)||body.contract!=='mizizi.adaptive_investigation.v1'||
   body.caseId!==binding.caseId||body.workspaceId!==binding.workspaceId||
   body.ordinal!==row.ordinal||body.predecessorFingerprint!==predecessor||
   !Array.isArray(body.sourceReceipts))return false;
  predecessor=row.fingerprint;
  if(row.ordinal!==binding.researchPassOrdinal)continue;
  if(row.fingerprint!==binding.researchPassFingerprint)return false;
  const sources=body.sourceReceipts.filter(s=>object(s)&&s.sourceId===binding.sourceId);
  if(sources.length!==1)return false;
  const s=sources[0];
  if(s.payloadFingerprint!==binding.sourcePayloadSha256||
   s.citation!==binding.sourceLocator||s.lineageKey!==binding.sourceLineageKey||
   s.originKey!==binding.sourceOriginKey||s.authorityRef!==binding.sourceAuthorityRef||
   s.useBasis!==binding.sourceUseBasis||s.observedAt!==binding.observedAt||
   s.modelDisclosed!==true||typeof s.excerpt!=='string'||
   sha(s.excerpt)!==binding.sourceExcerptSha256)return false;
  matched=true;
 }
 return matched;
}

/**
 * Build only private investigation questions. NO query, provider permission,
 * worker grant or evidence is produced here. A combined/unresolved Artist
 * label never becomes a purported identified person or a single country.
 */
export function planG3ChartArtistOriginResearchV1({
 manifestJsonText,membershipSha256,slot,currentCase
}={}){
 const {credits}=qualifyPrimary(manifestJsonText,membershipSha256,slot,currentCase);
 return Object.freeze({contract:'charts2.g3.artist_origin_research_questions.v1',
  caseId:currentCase.caseId,workspaceId:currentCase.workspaceId,
  expectedRevision:currentCase.expectedRevision,membershipSha256,
  caseMembershipSha256:currentCase.membershipSha256,
  observationSha256:currentCase.observationSha256,slot,
  externalSearchAuthorized:false,registryWrites:0,chartEligibilityChanged:false,
  tasks:Object.freeze(credits.map(c=>Object.freeze({creditKey:c.creditKey,
   creditRevision:c.creditRevision,role:c.role,artistDisplay:c.artistDisplay,
   artistIdentitySha256:c.artistIdentitySha256,
   status:c.artistIdentitySha256===null?'identity_unresolved':'origin_evidence_required',
   privateQuestion:c.artistIdentitySha256===null?
    'Resolve the individually credited Artist identity; do not infer a country from a combined credit or chart market.':
    `Investigate the country OF ORIGIN of the separately credited ${c.role} Artist ${c.artistDisplay}; distinguish origin from present residence, passport, ISRC issuer, recording location, language and Kenya chart market. Consult authorized biographical sources, preserve contradictory claims and leave unknown if evidence is insufficient. Do not create a Registry Artist.`
  }))) });
}
/**
 * Present one actual *journaled* source as an unreviewed proposal, conditional
 * on independent current-custody, source-rights and credit-identity checks.
 * The steward must consult it personally before using the existing signed
 * manual original-Note SQL RPC. We deliberately do NOT return its personal
 * acknowledgement or a ready-to-send RPC packet.
 */
export async function prepareG3ChartArtistOriginSourceHandoffV1({
 manifestJsonText,membershipSha256,slot,currentCase,creditKey,
 researchPass,sourceId,proposedOriginIso2,originalNote,evidenceMode,
 researchJobId,researchWorkerId,machineResearchFinding,
 readCurrentCase,verifyLeasedCaseContext,verifyResearchJournal,verifySourceCustody,verifyArtistCredit,
 now=Date.now
}={}){
 const {credits,member}=qualifyPrimary(manifestJsonText,membershipSha256,slot,currentCase);
 const workerReview=evidenceMode===mzMode;
 if((evidenceMode!==undefined&&!workerReview)||
   (workerReview&&(!UUID.test(researchJobId)||!chartWorker.test(researchWorkerId)||
    !text(machineResearchFinding,24,1200)||
    (originalNote!==undefined&&originalNote!==null)))||
   (!workerReview&&(researchJobId!==undefined||researchWorkerId!==undefined)))
  fail('SOURCE_HANDOFF_SCOPE_DENIED');
 const credit=credits.find(c=>c.creditKey===creditKey);
 if(!credit||credit.role==='unresolved'||!credit.artistIdentitySha256||
  !UUID.test(sourceId)||(proposedOriginIso2!==null&&!validG3ArtistOriginIso2V1(proposedOriginIso2))||
  (!workerReview&&!text(originalNote,24,1200))||typeof now!=='function'||
  !['readCurrentCase','verifyLeasedCaseContext','verifyResearchJournal','verifySourceCustody','verifyArtistCredit'].every(k=>
    typeof ({readCurrentCase,verifyLeasedCaseContext,verifyResearchJournal,verifySourceCustody,verifyArtistCredit})[k]==='function'))
  fail('SOURCE_HANDOFF_SCOPE_DENIED');
 const clock=now();
 if(!Number.isFinite(clock))fail('CLOCK_DENIED');
 if(!object(researchPass)||researchPass.contract!=='mizizi.adaptive_investigation.v1'||
  researchPass.caseId!==currentCase.caseId||researchPass.workspaceId!==currentCase.workspaceId||
  !SHA.test(researchPass.fingerprint)||!Number.isSafeInteger(researchPass.ordinal)||
  researchPass.ordinal<1||!Array.isArray(researchPass.sourceReceipts)||
  researchPass.sourceReceipts.length<1||researchPass.sourceReceipts.length>20)
  fail('JOURNAL_SCOPE_DENIED');
 const sources=researchPass.sourceReceipts.filter(x=>x.sourceId===sourceId);
 if(sources.length!==1)fail('SOURCE_NOT_IN_JOURNAL');
 const s=sources[0];
 if(workerReview){
  const creditMatch=credit;
  const matches=(Array.isArray(researchPass.findings)?researchPass.findings:[])
   .filter(f=>object(f)&&f.evidenceKind==='artist_country_of_origin'&&
    f.statement===machineResearchFinding&&f.creditKey===creditMatch.creditKey&&
    f.creditRole===creditMatch.role&&f.artistDisplay===creditMatch.artistDisplay&&
    f.artistIdentitySha256===creditMatch.artistIdentitySha256&&
    f.claimedOriginIso2===proposedOriginIso2&&
    Array.isArray(f.sourceIds)&&f.sourceIds.length===1&&
    f.sourceIds[0]===sourceId&&Array.isArray(f.consultationIds)&&
    f.consultationIds.length===0&&!('fieldKey' in f||'noteKind' in f));
  if(matches.length!==1)fail('JOURNAL_CLAIM_NOT_FOUND');
 }
 if(!object(s)||!SHA.test(s.payloadFingerprint)||!text(s.originKey,8,500)||
  !text(s.lineageKey,8,500)||!text(s.authorityRef,8,500)||
  s.originKey==='custodian:restricted'||s.lineageKey==='custodian:restricted'||
  !bases.has(s.useBasis)||s.modelDisclosed!==true||
  !validTime(s.observedAt,clock)||!(workerReview?journalCitationUrl(s.citation):url(s.citation))||
  !sourceExcerpt(s.excerpt)||/\[Source content withheld:/i.test(s.excerpt))
  fail('SOURCE_EVIDENCE_NOT_ADMITTED');
 const norm=x=>x.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
 const words=norm(workerReview?machineResearchFinding:originalNote),source=norm(s.excerpt);
 // Machine-authored findings and human notes must NOT copy source text.
 // The worker packet still cannot claim a human-original Note.
 if(words.length>=64&&source.length>=64){
  for(let i=0;i+64<=source.length;i++)if(words.includes(source.slice(i,i+64)))
   fail('SOURCE_VERBATIM_NOT_ORIGINAL');
 }
 const binding=Object.freeze({contract:G3_ORIGIN_SOURCE_HANDOFF_CONTRACT,
  ...(workerReview?{evidenceMode:mzMode,researchJobId,researchWorkerId}:{}),
  caseId:currentCase.caseId,workspaceId:currentCase.workspaceId,
  expectedRevision:currentCase.expectedRevision,membershipSha256,
  caseMembershipSha256:currentCase.membershipSha256,
  observationSha256:currentCase.observationSha256,slot,
  selectedPositions:member.positions,
  creditKey:credit.creditKey,creditRevision:credit.creditRevision,
  artistIdentitySha256:credit.artistIdentitySha256,role:credit.role,
  researchPassFingerprint:researchPass.fingerprint,
  researchPassOrdinal:researchPass.ordinal,sourceId,
  sourcePayloadSha256:s.payloadFingerprint,sourceExcerptSha256:sha(s.excerpt),sourceLocator:s.citation,
  sourceLineageKey:s.lineageKey,sourceOriginKey:s.originKey,
  sourceAuthorityRef:s.authorityRef,sourceUseBasis:s.useBasis,
  observedAt:s.observedAt});
 // A signed-in or shared model callback is not trusted merely because it
 // returns true; the runtime must implement these checks using independent
 // current SQL/custodian/journal authority, not model-supplied confirmations.
 const fresh=await readCurrentCase(currentCase.caseId,currentCase.workspaceId);
 // Independent SQL readback need not preserve JSON object key insertion order.
 // Requalify the exact G1 membership and compare every authoritative credit,
 // position and current-case revision without relying on object serialization.
 if(!object(fresh))fail('CURRENT_CASE_CHANGED');
 let freshCredits;
 try {freshCredits=qualifyPrimary(manifestJsonText,membershipSha256,slot,fresh).credits;}
 catch {fail('CURRENT_CASE_CHANGED');}
 const currentCreditKeys=credits.map(c=>[c.creditKey,c.role,c.artistDisplay,c.artistIdentitySha256,c.creditRevision].join(':'));
 const freshCreditKeys=freshCredits.map(c=>[c.creditKey,c.role,c.artistDisplay,c.artistIdentitySha256,c.creditRevision].join(':'));
 if(fresh.caseId!==currentCase.caseId||fresh.workspaceId!==currentCase.workspaceId||
    fresh.expectedRevision!==currentCase.expectedRevision||
    fresh.membershipSha256!==currentCase.membershipSha256||
    fresh.observationSha256!==currentCase.observationSha256||
    freshCreditKeys.length!==currentCreditKeys.length||
    freshCreditKeys.some((key,i)=>key!==currentCreditKeys[i]))
  fail('CURRENT_CASE_CHANGED');
 if(await verifyLeasedCaseContext(binding)!==true)fail('LEASED_CASE_UNCONFIRMED');
 if(await verifyResearchJournal(binding)!==true)fail('JOURNAL_UNCONFIRMED');
 if(await verifyArtistCredit(binding)!==true)fail('ARTIST_IDENTITY_UNCONFIRMED');
 if(await verifySourceCustody(binding)!==true)fail('SOURCE_RIGHTS_UNCONFIRMED');
 const after=now();
 if(!Number.isFinite(after)||after<clock)fail('CLOCK_DENIED');
 // No source authority or case revision may be assumed persistent across an
 // asynchronous validation boundary. Caller must recheck on real submission.
 return Object.freeze({contract:G3_ORIGIN_SOURCE_HANDOFF_CONTRACT,
  caseId:binding.caseId,workspaceId:binding.workspaceId,
  expectedRevision:binding.expectedRevision,caseMembershipSha256:binding.caseMembershipSha256,
  creditKey:binding.creditKey,
  creditRevision:binding.creditRevision,role:credit.role,
  artistDisplay:credit.artistDisplay,
  artistIdentitySha256:credit.artistIdentitySha256,
  proposedOriginIso2,originStatus:proposedOriginIso2===null?'source_consulted_unknown':'unverified_source_claim',
  ...(workerReview?
   {evidenceMode:mzMode,researcherKind:'mizizi_worker',
    researchJobId,researchWorkerId,
    researchFinding:machineResearchFinding,
    researchFindingSha256:sha(machineResearchFinding),
    founderReviewRequired:true,
    founderReviewCompleted:false,humanOriginalNoteAuthored:false}:
   {originalNote,originalNoteSha256:sha(originalNote)}),
  sourceLocator:s.citation,sourcePayloadSha256:s.payloadFingerprint,
  sourceExcerptSha256:binding.sourceExcerptSha256,
  journalPassFingerprint:researchPass.fingerprint,sourceId,
  sourceLineageKey:s.lineageKey,sourceAuthorityRef:s.authorityRef,
  consultedSourceRecordedAt:s.observedAt,
  humanOriginalConsultationRequired:!workerReview,independentReviewRequired:true,
  readyForAutomaticSubmission:false,externalSourceCalls:0,
  registryWrites:0,chartEligibilityChanged:false,canPublish:false});
}

// MIZIZI does the research; the sole founder reviews. The machine path
// intentionally cannot accept or manufacture a human-authored original Note.
export async function prepareG3ChartArtistOriginFounderReviewHandoffV1(input={}){
 if(!object(input))fail('SOURCE_HANDOFF_SCOPE_DENIED');
 return prepareG3ChartArtistOriginSourceHandoffV1({
  ...input,evidenceMode:mzMode,originalNote:input.originalNote,
 });
}

/**
 * Explicitly persist a MIZIZI-authored finding after the trusted worker
 * has already qualified its leased case, pass, source custody and credit.
 * The SQL RPC independently rechecks all of those authorities under the
 * actual SERVICE ROLE and stores an immutable MACHINE Note. It does not
 * create or attest a human original Note, and NEVER reviews on behalf of
 * the sole founder. An ambiguous response is not retried.
 */
export async function persistG3ChartArtistOriginWorkerEvidenceV1({serviceRpc,handoff}={}){
 if(typeof serviceRpc!=='function'||!object(handoff)||
  handoff.contract!==G3_ORIGIN_SOURCE_HANDOFF_CONTRACT||
  handoff.evidenceMode!==mzMode||handoff.researcherKind!=='mizizi_worker'||
  !UUID.test(handoff.caseId)||!UUID.test(handoff.researchJobId)||
  !chartWorker.test(handoff.researchWorkerId)||
  !SHA.test(handoff.journalPassFingerprint)||!UUID.test(handoff.sourceId)||
  !SHA.test(handoff.creditKey)||!roles.has(handoff.role)||
  handoff.role==='unresolved'||!text(handoff.artistDisplay,1,256)||
  !SHA.test(handoff.artistIdentitySha256)||
  (handoff.proposedOriginIso2!==null&&!validG3ArtistOriginIso2V1(handoff.proposedOriginIso2))||
  !text(handoff.researchFinding,24,1200)||
  handoff.researchFindingSha256!==sha(handoff.researchFinding)||
  handoff.founderReviewRequired!==true||handoff.founderReviewCompleted!==false||
  handoff.humanOriginalNoteAuthored!==false||
  handoff.readyForAutomaticSubmission!==false||
  handoff.registryWrites!==0||handoff.chartEligibilityChanged!==false||
  handoff.canPublish!==false||'originalNote' in handoff||
  'p_acknowledgement' in handoff)
  fail('MACHINE_NOTE_PERSISTENCE_SCOPE_DENIED');
 const args=Object.freeze({
  p_job_id:handoff.researchJobId,p_worker_id:handoff.researchWorkerId,
  p_case_id:handoff.caseId,p_pass_fingerprint:handoff.journalPassFingerprint,
  p_source_id:handoff.sourceId,p_credit_key:handoff.creditKey,
  p_credit_role:handoff.role,p_artist_display:handoff.artistDisplay,
  p_artist_identity_sha256:handoff.artistIdentitySha256,
  p_claimed_origin_iso2:handoff.proposedOriginIso2,
  p_note_text:handoff.researchFinding,
 });
 let result;
 try{
  const response=await serviceRpc('mizizi_persist_chart_artist_origin_worker_note_v1',args);
  if(!response||response.error||!object(response.data))
   fail('MACHINE_NOTE_PERSISTENCE_UNCONFIRMED');
  result=response.data;
 }catch{fail('MACHINE_NOTE_PERSISTENCE_UNCONFIRMED');}
 if(result.contract!=='charts2.g3.artist_origin_worker_note.v1'||
  !UUID.test(result.noteId)||!SHA.test(result.noteSha256)||
  result.caseId!==handoff.caseId||result.creditKey!==handoff.creditKey||
  result.researcherKind!=='mizizi_worker'||
  result.researchJobId!==handoff.researchJobId||
  result.researchWorkerId!==handoff.researchWorkerId||
  result.researchPassFingerprint!==handoff.journalPassFingerprint||
  result.sourceId!==handoff.sourceId||
  result.founderReviewRequired!==true||result.founderReviewCompleted!==false||
  result.registryWrites!==0||result.chartEligibilityChanged!==false||
  result.canPublish!==false)
  fail('MACHINE_NOTE_PERSISTENCE_UNCONFIRMED');
 return Object.freeze({contract:'charts2.g3.mizizi_worker_founder_review_handoff.v1',
  noteId:result.noteId,noteSha256:result.noteSha256,
  researcherKind:'mizizi_worker',
  researcherJobId:result.researchJobId,researcherWorkerId:result.researchWorkerId,
  caseId:result.caseId,creditKey:result.creditKey,
  sourceId:result.sourceId,researchPassFingerprint:result.researchPassFingerprint,
  founderReviewRequired:true,founderReviewCompleted:false,
  registryWrites:0,chartEligibilityChanged:false,canPublish:false});
}
