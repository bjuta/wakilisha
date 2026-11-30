/**
 * Charts 2.0 G3 — read-only, chart-native Artist origin review gate.
 * Evidence of a credited Artist's origin is NOT evidence for creating an
 * Artist, Track, Release, canonical origin, or any other Registry mutation.
 * This module NEVER fetches providers, invokes a model or writes SQL; the
 * trusted caller must supply a real private G1 case readback, independently
 * verified original-source evidence, an authenticated reviewer, and an
 * append-only persistence/readback authority. No fallback to local memory.
 */
import {createHash} from 'node:crypto';
import {readG3SelectedPrimariesV1} from './charts2-g3-selected-tick-v1.mjs';

export const CHARTS2_G3_ARTIST_ORIGIN_CONTRACT = 'charts2.g3.artist_origin_review.v1';
const SHA=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const ISO2 = new Set('AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'.split(' '));
const FAIL = code=>{throw Error('CHARTS2_G3_ARTIST_ORIGIN_'+code);};
const sha = text=>createHash('sha256').update(text,'utf8').digest('hex');
const isObject = x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const shape=(x,fields)=>isObject(x)&&Object.keys(x).sort().join('|')===[...fields].sort().join('|');
const str=(x,min=1,max=512)=>typeof x==='string'&&x.length>=min&&x.length<=max&&x===x.trim()&&!/[\p{Cc}\p{Cf}]/u.test(x);
export const validG3ArtistOriginIso2V1=x=>typeof x==='string'&&ISO2.has(x);
const validIso2=validG3ArtistOriginIso2V1;
const validDate=(x,now)=>typeof x==='string'&&Number.isFinite(Date.parse(x))&&
  Date.parse(x)<=now&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d/.test(x);
const validHttps=x=>{
 if(!str(x,14,1000))return false;
 try{const url=new URL(x);return url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&
   url.hostname.includes('.')&&!url.search&&!url.hash&&url.href===x&&
   !/^(localhost|\d+\.\d+\.\d+\.\d+)$/.test(url.hostname)&&
   !/(?:^|\.)(?:localhost|local|internal|test|invalid|example|onion|lan|arpa)$/.test(url.hostname)&&
   !/(?:^|\/)\.\.(?:\/|$)/.test(url.pathname);
 }catch{return false;}
};
// The signed SQL original-Note writer (G3 #317) has a narrower URI grammar
// than a research provenance locator. A syntactically good HTTPS URL may be
// impossible to submit to that writer. Match its fail-closed checks here only.
const signedSqlNoteLocator=x=>{
 if(!validHttps(x)||!/^https:\/\/[a-z0-9.-]+\/[A-Za-z0-9_./~%-]+$/.test(x)||
    /\/\.{1,2}(?:\/|$)/.test(x)||/%(?:2e|2f|5c|25|00)/i.test(x))return false;
 const host=new URL(x).hostname;
 // Match desk_custody_url_host_v1's remaining SQL host restrictions.
 return host.length<=253&&/^[a-z0-9][a-z0-9.-]*[a-z0-9]$/.test(host)&&
  !/^[0-9]/.test(host)&&!host.includes('..')&&
  !/(?:^|\.)home$/.test(host);
};
const coordinate=p=>[p.source_key,p.receipt_id,p.rank,p.original_sha256].join(':');
// The G3 signed SQL Note SHA is a digest of the complete stewardship tuple
// (case, membership, credit, source, original Note, timestamp, author), NOT
// SHA256(original Note text). Keep BOTH digests distinct. The private signed
// SQL readback must independently confirm evidenceId (Note ID), noteSha256,
// the exact text and EACH original Note author; this packet validator cannot
// independently authenticate anyone's signature or source permission.
const evidenceFields=['evidenceId','sourceLocator','sourcePayloadSha256','lineageKey','originalFactualNote','noteSha256','noteTextSha256','noteAuthorId','observedAt','consultationMethod','claimKind','claimedOriginIso2','artistIdentitySha256'];
const creditFields=['creditKey','role','disposition','originIso2','rationale','researchAttemptRefs','evidence'];

/**
 * A claim must be about Artist ORIGIN, not Kenya market, citizenship,
 * residency, ISRC registration, release territory or language. Every
 * exact source custody/permission assertion is verified by a separate
 * trusted caller before this packet can become a reviewed artifact.
 * Unknown origin is valid *information*, never a chart rejection.
 */
export function validateG3ArtistOriginPacketV1({
  manifestJsonText,membershipSha256,slot,caseSnapshot,packetText,packetSha256,now=Date.now(),
}={}){
 // The G1 manifest SHA protects the serialized shortlist. SQL admission
 // independently derives EACH case's membership SHA from its exact positions.
 // They are distinct authorities: the reviewed packet and hosted custody SQL
 // must bind to the CASE digest, never to the G1 manifest digest.
 const selected=readG3SelectedPrimariesV1(manifestJsonText,membershipSha256);
 if(!Number.isSafeInteger(slot)||slot<1||slot>100||!isObject(caseSnapshot)||
    !SHA.test(packetSha256)||typeof packetText!=='string'||Buffer.byteLength(packetText)>256000||
    sha(packetText)!==packetSha256)FAIL('SCOPE_OR_DIGEST');
 const member=selected.primaries.find(x=>x.slot===slot);
 if(!member)FAIL('NOT_SELECTED_UNRESOLVED_PRIMARY');
 if(!shape(caseSnapshot,['caseId','workspaceId','expectedRevision','admissionInputSha256',
   'membershipSha256','observationSha256','caseState','currentStage','positions','creditSubjects'])||
   !UUID.test(caseSnapshot.caseId)||!UUID.test(caseSnapshot.workspaceId)||
   !Number.isSafeInteger(caseSnapshot.expectedRevision)||caseSnapshot.expectedRevision<1||
   caseSnapshot.admissionInputSha256!==selected.inputSha256||
   !SHA.test(caseSnapshot.membershipSha256)||caseSnapshot.membershipSha256===membershipSha256||
   !SHA.test(caseSnapshot.observationSha256)||
   caseSnapshot.caseState!=='in_progress'||caseSnapshot.currentStage!=='research'||
   !Array.isArray(caseSnapshot.positions)||caseSnapshot.positions.length!==member.positions.length||
   caseSnapshot.positions.some((p,i)=>!isObject(p)||coordinate(p)!==coordinate(member.positions[i]))||
   !Array.isArray(caseSnapshot.creditSubjects)||caseSnapshot.creditSubjects.length<1||
   caseSnapshot.creditSubjects.length>12)FAIL('CASE_BOUNDARY');
 let packet;
 try{packet=JSON.parse(packetText);}catch{FAIL('PACKET_JSON');}
 if(!shape(packet,['contract','chartProgramId','caseId','workspaceId','expectedRevision',
  'membershipSha256','observationSha256','artistCreditRevision','authorId','reviewerId',
  'reviewRef','reviewedAt','originPolicy','credits'])||
  packet.contract!==CHARTS2_G3_ARTIST_ORIGIN_CONTRACT||packet.chartProgramId!=='top100'||
  packet.originPolicy!=='informational_non_blocking'||packet.caseId!==caseSnapshot.caseId||
  packet.workspaceId!==caseSnapshot.workspaceId||packet.expectedRevision!==caseSnapshot.expectedRevision||
  packet.membershipSha256!==caseSnapshot.membershipSha256||
  packet.observationSha256!==caseSnapshot.observationSha256||
  !UUID.test(packet.authorId)||!UUID.test(packet.reviewerId)||packet.authorId===packet.reviewerId||
  !str(packet.reviewRef,8,500)||!validDate(packet.reviewedAt,now)||
  !Number.isSafeInteger(packet.artistCreditRevision)||packet.artistCreditRevision<1||
  !Array.isArray(packet.credits)||packet.credits.length!==caseSnapshot.creditSubjects.length)
  FAIL('REVIEW_AUTHORITY_BINDING');
 const subjects=new Map();
 for(const s of caseSnapshot.creditSubjects){
  if(!shape(s,['creditKey','artistDisplay','role','artistIdentitySha256','creditRevision'])||
     !SHA.test(s.creditKey)||!str(s.artistDisplay,1,256)||
     !['lead','featured','collaborator','unresolved'].includes(s.role)||
     !(s.artistIdentitySha256===null||SHA.test(s.artistIdentitySha256))||
     // Migration 317 permits a NULL identity iff this is unresolved.
     (s.role==='unresolved')!==(s.artistIdentitySha256===null)||
     !Number.isSafeInteger(s.creditRevision)||s.creditRevision!==packet.artistCreditRevision||
     subjects.has(s.creditKey))FAIL('CREDIT_SCOPE');
  subjects.set(s.creditKey,s);
 }
 const observedCredits=new Set(),allEvidence=[],globalEvidenceIds=new Set();
 for(const c of packet.credits){
  if(!shape(c,creditFields)||!SHA.test(c.creditKey)||observedCredits.has(c.creditKey)||
    !subjects.has(c.creditKey)||c.role!==subjects.get(c.creditKey).role||
    !['supported','conflicted','unknown'].includes(c.disposition)||!str(c.rationale,24,1000)||
    !Array.isArray(c.researchAttemptRefs)||c.researchAttemptRefs.length<1||
    c.researchAttemptRefs.length>12||new Set(c.researchAttemptRefs).size!==c.researchAttemptRefs.length||
    c.researchAttemptRefs.some(ref=>!str(ref,12,300))||
    !Array.isArray(c.evidence)||c.evidence.length>8)FAIL('CREDIT_REVIEW_SHAPE');
  const subject=subjects.get(c.creditKey);
  // Unresolved Artists can carry genuinely consulted original Notes with
  // NULL identity and NULL origin, but never a winning country code.
  if((!subject.artistIdentitySha256||subject.role==='unresolved')&&
      (c.disposition!=='unknown'||c.originIso2!==null||
       c.evidence.some(e=>!isObject(e)||e.claimedOriginIso2!==null)))FAIL('AMBIGUOUS_ARTIST');
  if(c.disposition==='supported'&&(!validIso2(c.originIso2)||c.evidence.length<1))FAIL('UNSUPPORTED_ORIGIN');
  if(c.disposition!=='supported'&&c.originIso2!==null)FAIL('NONFINAL_ORIGIN');
  const seenEvidence=new Set(),lineages=new Set(),origins=new Set();
  for(const e of c.evidence){
   if(!shape(e,evidenceFields)||!UUID.test(e.evidenceId)||seenEvidence.has(e.evidenceId)||
      globalEvidenceIds.has(e.evidenceId)||e.artistIdentitySha256!==subject.artistIdentitySha256||
      !validHttps(e.sourceLocator)||!SHA.test(e.sourcePayloadSha256)||!str(e.lineageKey,8,256)||
      lineages.has(e.lineageKey)||!str(e.originalFactualNote,24,1200)||
      !SHA.test(e.noteSha256)||!SHA.test(e.noteTextSha256)||
      sha(e.originalFactualNote)!==e.noteTextSha256||
      !UUID.test(e.noteAuthorId)||e.noteAuthorId===packet.reviewerId||
      !validDate(e.observedAt,Date.parse(packet.reviewedAt))||
      !['manual_public_consultation','manual_first_party_consultation','authorized_worker_consultation'].includes(e.consultationMethod)||
      e.claimKind!=='artist_country_of_origin'||
      (e.claimedOriginIso2!==null&&!validIso2(e.claimedOriginIso2)))FAIL('SOURCE_PROVENANCE');
   seenEvidence.add(e.evidenceId);globalEvidenceIds.add(e.evidenceId);lineages.add(e.lineageKey);
   if(e.claimedOriginIso2!==null)origins.add(e.claimedOriginIso2);
   allEvidence.push(Object.freeze({creditKey:c.creditKey,...e}));
  }
  if(c.disposition==='supported'&&
     (origins.size!==1||!origins.has(c.originIso2)))FAIL('CONTRADICTORY_SUPPORT');
  if(c.disposition==='conflicted'&&
     (origins.size<2||lineages.size<2))FAIL('UNPROVEN_CONFLICT');
  if(c.disposition==='unknown'&&c.evidence.length>0&&origins.size>1)
    FAIL('UNACKNOWLEDGED_CONFLICT');
  observedCredits.add(c.creditKey);
 }
 if(observedCredits.size!==subjects.size)FAIL('UNCOVERED_CREDITS');
 return Object.freeze({contract:CHARTS2_G3_ARTIST_ORIGIN_CONTRACT,
  caseId:caseSnapshot.caseId,workspaceId:caseSnapshot.workspaceId,
  expectedRevision:caseSnapshot.expectedRevision,
  membershipSha256:caseSnapshot.membershipSha256,g1ManifestSha256:membershipSha256,
  observationSha256:caseSnapshot.observationSha256,slot,
  packetSha256,reviewerId:packet.reviewerId,authorId:packet.authorId,
  originPolicy:'informational_non_blocking',
  credits:Object.freeze(packet.credits.map(c=>Object.freeze({creditKey:c.creditKey,role:c.role,
    disposition:c.disposition,originIso2:c.originIso2}))),
  evidence:Object.freeze(allEvidence)});
}

/**
 * This adapter NEVER asserts the review is authentically signed or actually
 * stored based on a digest. Those proofs must come from separate trusted
 * services. Failing any proof STOPs; no automatic retry or default-false
 * assumed-success persistence. At most one packet per invocation.
 * IMPORTANT: appendImmutable/readbackExact store a packet-shaped artifact,
 * unlike the signed G3 SQL RPC which writes a per-credit review of Note IDs.
 * This generic adapter is NOT proof of the signed SQL writer/readback.
 */
export async function recordG3ArtistOriginReviewV1({
  verifyArtistCredit,verifySourceCustody,verifyResearchAttempt,verifyReviewerAuthority,appendImmutable,readbackExact,
  ...input
}={}){
 if(typeof verifyArtistCredit!=='function'||typeof verifySourceCustody!=='function'||
    typeof verifyResearchAttempt!=='function'||
    typeof verifyReviewerAuthority!=='function'||typeof appendImmutable!=='function'||
    typeof readbackExact!=='function')FAIL('TRUSTED_ADAPTER_MISSING');
 const assessment=validateG3ArtistOriginPacketV1(input);
 if(await verifyReviewerAuthority(assessment)!==true)FAIL('REVIEWER_NOT_AUTHORIZED');
 // A caller-supplied chart label, digest or Registry discovery lead does not
 // independently establish the credited person. Every reviewed credit,
 // including unresolved credits marked unknown, needs a current authoritative
 // identity/credit readback from the trusted host before any append.
 // The callback MUST validate this exact case/credit/role/identity tuple
 // against an independently authorized steward/credit custody source.
 for(const subject of input.caseSnapshot.creditSubjects){
   const credit=assessment.credits.find(c=>c.creditKey===subject.creditKey);
   if(!credit||await verifyArtistCredit(Object.freeze({
     caseId:assessment.caseId,workspaceId:assessment.workspaceId,
     expectedRevision:assessment.expectedRevision,
     membershipSha256:assessment.membershipSha256,
     observationSha256:assessment.observationSha256,
     creditKey:subject.creditKey,role:subject.role,
     artistDisplay:subject.artistDisplay,
     artistIdentitySha256:subject.artistIdentitySha256,
     creditRevision:subject.creditRevision
   }))!==true)FAIL('ARTIST_CREDIT_NOT_VERIFIED');
 }

 for(const evidence of assessment.evidence){
   if(await verifySourceCustody(Object.freeze({caseId:assessment.caseId,
     workspaceId:assessment.workspaceId,expectedRevision:assessment.expectedRevision,
     membershipSha256:assessment.membershipSha256,
     observationSha256:assessment.observationSha256,
     reviewerId:assessment.reviewerId,
     ...evidence}))!==true)FAIL('SOURCE_NOT_VERIFIED');
 }
 const packet=JSON.parse(input.packetText);
 for(const credit of packet.credits){
  for(const attemptRef of credit.researchAttemptRefs){
   if(await verifyResearchAttempt(Object.freeze({caseId:assessment.caseId,workspaceId:assessment.workspaceId,
      observationSha256:assessment.observationSha256,creditKey:credit.creditKey,attemptRef}))!==true)
    FAIL('ATTEMPT_NOT_VERIFIED');
  }
 }
 const command=Object.freeze({contract:assessment.contract,caseId:assessment.caseId,
   workspaceId:assessment.workspaceId,membershipSha256:assessment.membershipSha256,
   observationSha256:assessment.observationSha256,expectedRevision:assessment.expectedRevision,
   packetSha256:assessment.packetSha256,packetText:input.packetText});
 if(await appendImmutable(command)!==true)FAIL('PERSISTENCE_NOT_CONFIRMED');
 const stored=await readbackExact(Object.freeze({caseId:command.caseId,packetSha256:command.packetSha256}));
 if(!shape(stored,['packetText','packetSha256'])||stored.packetSha256!==command.packetSha256||
    stored.packetText!==command.packetText||sha(stored.packetText)!==command.packetSha256)
    FAIL('READBACK_NOT_CONFIRMED');
 return Object.freeze({contract:assessment.contract,caseId:assessment.caseId,
  packetSha256:assessment.packetSha256,credits:assessment.credits,
  originPolicy:'informational_non_blocking',durableReadbackVerified:true,
  signedSqlReviewVerified:false});
}

/**
 * Strictly MATCH the signed steward SQL RPC's *provided* per-credit response
 * and private readback to an already validated exact G1/case/review packet.
 *
 * This is pure, read-only shape/content comparison; it NEVER calls a
 * privileged RPC, authenticates JWTs, verifies human consultation, or
 * independently proves a source's rights. The host must independently
 * authenticate the steward and obtain BOTH objects from the real, protected
 * admin_mizizi_review_chart_artist_origin_v1 and
 * admin_mizizi_read_chart_artist_origin_v1 RPCs.
 *
 * SQL stores one signed review per credit with nonempty original Note IDs;
 * there is NO packetText column. A packet-only append/readback cannot replace
 * this comparison. Unknown outcomes without original SQL Notes cannot match.
 */
export function matchG3ArtistOriginPrivateSqlReadbackV1({
 creditKey,reviewReceipt,privateReadback,...input
}={}){
 const a=validateG3ArtistOriginPacketV1(input);
 const packet=JSON.parse(input.packetText);
 const s=input.caseSnapshot.creditSubjects.find(c=>c.creditKey===creditKey);
 const c=packet.credits.find(c=>c.creditKey===creditKey);
 const evidence=a.evidence.filter(e=>e.creditKey===creditKey);
 // Signed SQL #317 accepts only human manual consultations and always
 // requires 1-8 original Note IDs, including for unknown origins.
 if(evidence.some(e=>!['manual_public_consultation','manual_first_party_consultation'].includes(e.consultationMethod)))
  FAIL('SQL_CONSULTATION_METHOD_UNSUPPORTED');
 if(evidence.some(e=>!signedSqlNoteLocator(e.sourceLocator)))
  FAIL('SQL_SOURCE_LOCATOR_NOT_ADMISSIBLE');
 if(!SHA.test(creditKey)||!s||!c||evidence.length<1||evidence.length>8)
  FAIL('SQL_ORIGINAL_NOTE_SET_REQUIRED');
 // Signed SQL 318 requires independent SOURCE HOSTS for a conflict, not
 // merely different evidence IDs, lineages, or Artist country assertions.
 if(c.disposition==='conflicted'){
  const claimed=evidence.filter(e=>e.claimedOriginIso2!==null);
  if(new Set(claimed.map(e=>e.claimedOriginIso2)).size<2||
     new Set(claimed.map(e=>new URL(e.sourceLocator).hostname)).size<2)
   FAIL('SQL_CONFLICT_SOURCE_HOSTS_REQUIRED');
 }
 const receiptFields=['contract','caseId','creditKey','reviewRevision',
  'disposition','originIso2','reviewerId','registryWrites','chartEligibilityChanged'];
 if(!shape(reviewReceipt,receiptFields)||
  reviewReceipt.contract!==CHARTS2_G3_ARTIST_ORIGIN_CONTRACT||
  reviewReceipt.caseId!==a.caseId||reviewReceipt.creditKey!==creditKey||
  !Number.isSafeInteger(reviewReceipt.reviewRevision)||reviewReceipt.reviewRevision<1||
  reviewReceipt.disposition!==c.disposition||reviewReceipt.originIso2!==c.originIso2||
  reviewReceipt.reviewerId!==a.reviewerId||reviewReceipt.registryWrites!==0||
  reviewReceipt.chartEligibilityChanged!==false)FAIL('SQL_REVIEW_RECEIPT_MISMATCH');
 const readbackFields=['contract','caseId','workspaceId','expectedRevision',
  'membershipSha256','observationSha256','originPolicy','notes','reviews',
  'registryWrites','publicExposure'];
 if(!shape(privateReadback,readbackFields)||
  privateReadback.contract!=='charts2.g3.artist_origin_private_readback.v1'||
  privateReadback.caseId!==a.caseId||privateReadback.workspaceId!==a.workspaceId||
  privateReadback.expectedRevision!==a.expectedRevision||
  privateReadback.membershipSha256!==a.membershipSha256||
  privateReadback.observationSha256!==a.observationSha256||
  privateReadback.originPolicy!=='informational_non_blocking'||
  privateReadback.registryWrites!==0||privateReadback.publicExposure!==false||
  !Array.isArray(privateReadback.notes)||privateReadback.notes.length>256||
  !Array.isArray(privateReadback.reviews)||privateReadback.reviews.length>12)
  FAIL('SQL_PRIVATE_READBACK_MISMATCH');
 const reviews=privateReadback.reviews.filter(r=>isObject(r)&&r.creditKey===creditKey);
 if(reviews.length!==1)FAIL('SQL_REVIEW_NOT_CURRENT');
 const r=reviews[0];
 const reviewFields=['creditKey','reviewRevision','artistDisplay','creditRole',
  'artistIdentitySha256','disposition','originIso2','noteIds','reviewerId',
  'reviewRef','reviewNote','recordedAt'];
 if(!shape(r,reviewFields)||r.reviewRevision!==reviewReceipt.reviewRevision||
  r.creditRole!==s.role||r.artistDisplay!==s.artistDisplay||
  r.artistIdentitySha256!==s.artistIdentitySha256||
  r.disposition!==c.disposition||r.originIso2!==c.originIso2||
  r.reviewerId!==a.reviewerId||r.reviewRef!==packet.reviewRef||
  !str(r.reviewNote,40,1000)||!validDate(r.recordedAt,input.now??Date.now())||
  !Array.isArray(r.noteIds)||r.noteIds.length!==evidence.length||
  new Set(r.noteIds).size!==evidence.length||
  !r.noteIds.every(id=>UUID.test(id)))FAIL('SQL_REVIEW_NOT_CURRENT');
 const expectedIds=evidence.map(e=>e.evidenceId).sort();
 if(expectedIds.some((id,i)=>id!==[...r.noteIds].sort()[i]))
  FAIL('SQL_REVIEW_NOTE_SET_MISMATCH');
 const noteFields=['noteId','caseId','creditKey','creditRole','artistDisplay',
  'artistIdentitySha256','claimedOriginIso2','consultationMethod',
  'sourceLocator','sourcePayloadSha256','originalNote','noteSha256',
  'observedAt','authorId'];
 const verified=[];
 for(const e of evidence){
  const notes=privateReadback.notes.filter(n=>isObject(n)&&n.noteId===e.evidenceId);
  if(notes.length!==1)FAIL('SQL_ORIGINAL_NOTE_NOT_FOUND');
  const n=notes[0];
  if(!shape(n,noteFields)||n.caseId!==a.caseId||n.creditKey!==creditKey||
   n.creditRole!==s.role||n.artistDisplay!==s.artistDisplay||
   n.artistIdentitySha256!==s.artistIdentitySha256||
   n.claimedOriginIso2!==e.claimedOriginIso2||
   n.consultationMethod!==e.consultationMethod||
   n.sourceLocator!==e.sourceLocator||
   n.sourcePayloadSha256!==e.sourcePayloadSha256||
   n.originalNote!==e.originalFactualNote||n.noteSha256!==e.noteSha256||
   n.authorId!==e.noteAuthorId||n.authorId===r.reviewerId||
   !validDate(n.observedAt,input.now??Date.now())||
   Date.parse(n.observedAt)!==Date.parse(e.observedAt))
   FAIL('SQL_ORIGINAL_NOTE_MISMATCH');
  verified.push(e.evidenceId);
 }
 return Object.freeze({
  contract:'charts2.g3.artist_origin_private_sql_readback_match.v1',
  caseId:a.caseId,creditKey,reviewRevision:r.reviewRevision,
  noteIds:Object.freeze(verified.sort()),
  providedSqlReadbackMatched:true,
  stewardJwtAuthenticatedByThisFunction:false,
  sourceRightsVerifiedByThisFunction:false,
  sqlMutationPerformed:false,
 });
}
