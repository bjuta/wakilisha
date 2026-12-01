import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {planG3ChartArtistOriginResearchV1,prepareG3ChartArtistOriginSourceHandoffV1,prepareG3ChartArtistOriginFounderReviewHandoffV1,persistG3ChartArtistOriginWorkerEvidenceV1,verifyG3ChartOriginLeasedJournalV1,verifyG3ChartOriginLeasedCaseContextV1,verifyG3ChartOriginCurrentSourceAuthorityV1}
 from '../registry/agents/mizizi/runtime/charts2-g3-artist-origin-source-handoff-v1.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const cid='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',wid='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const sid='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const receipts=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',
 '33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444',
 '55555555-5555-4555-8555-555555555555'];
const keys=['apple_ke','audiomack_ke','mdundo_ke','shazam_ke','youtube_ke'];
const sources=keys.map((k,i)=>({source_key:k,receipt_id:receipts[i],original_sha256:String(i).repeat(64),observed_depth:i===3?200:100}));
const pos=(i,rank)=>({source_key:keys[i],receipt_id:receipts[i],original_sha256:String(i).repeat(64),rank});
const lead='1'.repeat(64),feature='2'.repeat(64),unknown='6'.repeat(64);
const makeManifest=()=>({contract:'charts2-research-shortlist/v1',algorithm_version:'weighted-case-groups-chart-size-v2',
 chart_program_id:'top100',chart_length:100,reserve_allowance:25,reserve_rule:'ceil(chart_length/4)',
 input_sha256:'f'.repeat(64),sources,
 primaries:Array.from({length:100},(_,i)=>({slot:i+1,identity_type:'hypothesis',
 identity_key:'observation-'+i,score_units:1000-i,source_count:1,positions:[pos(0,i+1)],
 research_required:true,qualified_existing:false})),
 reserves:Array.from({length:25},(_,i)=>({slot:i+101,identity_type:'hypothesis',
 identity_key:'reserve-'+i,score_units:100-i,source_count:1,positions:[pos(1,i+1)],
 research_required:true,qualified_existing:false})),
});
function fixture(){
 const manifestJsonText=JSON.stringify(makeManifest()),membershipSha256=sha(manifestJsonText);
 const currentCase={caseId:cid,workspaceId:wid,expectedRevision:2,admissionInputSha256:'f'.repeat(64),
 membershipSha256:'c'.repeat(64),observationSha256:'a'.repeat(64),caseState:'in_progress',currentStage:'research',
 initialDisposition:'research',positions:[pos(0,2)],creditSubjects:[
 {creditKey:lead,role:'lead',artistDisplay:'Chart lead with documented international context',artistIdentitySha256:'3'.repeat(64),creditRevision:2},
 {creditKey:feature,role:'featured',artistDisplay:'Artist credited as Kenyan collaborator',artistIdentitySha256:'4'.repeat(64),creditRevision:2},
 {creditKey:unknown,role:'unresolved',artistDisplay:'Unresolved combined credited artist text',artistIdentitySha256:null,creditRevision:2}]};
 const researchPass={contract:'mizizi.adaptive_investigation.v1',caseId:cid,workspaceId:wid,
 fingerprint:'9'.repeat(64),ordinal:1,sourceReceipts:[{sourceId:sid,originKey:'public:biographical',
 lineageKey:'archive:biography-original',payloadFingerprint:'e'.repeat(64),useBasis:'open_license',
 authorityRef:'source-use-v1-review-ref',observedAt:'2026-11-30T13:00:00.000Z',
 citation:'https://archive.org/details/recorded-artist-biography',
 excerpt:'The verified biography provides source information about the artist, which a reviewer needs to investigate independently.',modelDisclosed:true}]};
 const originalNote='The admitted biographical record reports the individual lead Artist as having an origin in the United States; the artist credit and actual source need independent review.';
 const calls=[];
 const deps={readCurrentCase:async()=>{calls.push('case');return structuredClone(currentCase);},
 verifyLeasedCaseContext:async()=>{calls.push('lease');return true;},
 verifyResearchJournal:async()=>{calls.push('journal');return true;},
 verifyArtistCredit:async()=>{calls.push('credit');return true;},
 verifySourceCustody:async()=>{calls.push('rights');return true;},
 now:()=>Date.parse('2026-11-30T14:00:00.000Z')};
 return {manifestJsonText,membershipSha256,slot:2,currentCase,creditKey:lead,researchPass,
 sourceId:sid,proposedOriginIso2:'US',originalNote,...deps,calls};
}
const go=async(f)=>prepareG3ChartArtistOriginSourceHandoffV1(f);
// Explicit immutable journal entry: Artist identity, country and exact source.
const withOriginFinding=(f,statement)=>{
 const credit=f.currentCase.creditSubjects.find(c=>c.creditKey===f.creditKey);
 if(!credit)throw Error('missing synthetic credited Artist');
 const finding={evidenceKind:'artist_country_of_origin',
  statement,creditKey:credit.creditKey,creditRole:credit.role,
  artistDisplay:credit.artistDisplay,
  artistIdentitySha256:credit.artistIdentitySha256,
  claimedOriginIso2:f.proposedOriginIso2,sourceIds:[f.sourceId],consultationIds:[]};
 return {...f,researchPass:{...f.researchPass,findings:[finding]}};
};
test('plans distinct lead and featured origin research; unresolved combined label remains unknown',()=>{
 const f=fixture(),p=planG3ChartArtistOriginResearchV1(f);
 assert.equal(p.tasks.length,3);assert.equal(p.tasks[0].role,'lead');
 assert.equal(p.tasks[1].role,'featured');assert.equal(p.tasks[2].status,'identity_unresolved');
 assert.match(p.tasks[0].privateQuestion,/country OF ORIGIN/);
 assert.match(p.tasks[0].privateQuestion,/Kenya chart market/);
 assert.equal(p.externalSearchAuthorized,false);assert.equal(p.registryWrites,0);
});
test('source-journal handoff requires independently confirmed case, pass, credit and rights',async()=>{
 const f=fixture(),r=await go(f);
 assert.equal(r.proposedOriginIso2,'US');assert.equal(r.originStatus,'unverified_source_claim');
 assert.equal(r.sourcePayloadSha256,'e'.repeat(64));assert.equal(r.originalNoteSha256,sha(f.originalNote));
 assert.deepEqual(f.calls,['case','lease','journal','credit','rights']);
 assert.equal(r.humanOriginalConsultationRequired,true);
 assert.equal(r.independentReviewRequired,true);assert.equal(r.readyForAutomaticSubmission,false);
 assert.equal(r.registryWrites,0);assert.equal(r.chartEligibilityChanged,false);
 assert.equal(r.externalSourceCalls,0);assert.equal(r.canPublish,false);
 assert.equal('p_acknowledgement' in r,false);assert.equal('canonicalTrackId' in r,false);
});
test('foreign Artist and Kenyan featured collaborator remain independent, with no Registry import',async()=>{
 const f=fixture();const a=await go(f);
 const b=await go({...fixture(),creditKey:feature,proposedOriginIso2:'KE',
  originalNote:'The admitted source records a Kenyan country of origin claim for the separately credited featured Artist; human corroboration is still required.'});
 assert.deepEqual([a.role,a.proposedOriginIso2,b.role,b.proposedOriginIso2],['lead','US','featured','KE']);
 assert.notEqual(a.artistIdentitySha256,b.artistIdentitySha256);
 assert.equal(a.registryWrites+b.registryWrites,0);
});
test('an examined source may leave Artist origin unknown without inventing ISO2',async()=>{
 const f=fixture();const draft=await go({...f,proposedOriginIso2:null,
  originalNote:'This original biographical source does not substantiate the country of origin for the separately identified artist; further independent consultation is required.'});
 assert.equal(draft.originStatus,'source_consulted_unknown');
 assert.equal(draft.proposedOriginIso2,null);
 assert.equal(draft.readyForAutomaticSubmission,false);
 assert.equal(draft.chartEligibilityChanged,false);
});
test('never investigates a reserve or auto-resolves an unidentified artist',async()=>{
 const f=fixture();assert.throws(()=>planG3ChartArtistOriginResearchV1({...f,slot:101}),/SELECTED_CASE_NOT_CURRENT/);
 await assert.rejects(go({...f,creditKey:unknown}),/SOURCE_HANDOFF_SCOPE_DENIED/);
 await assert.rejects(go({...f,slot:101}),/SELECTED_CASE_NOT_CURRENT/);
});
test('rejects invented, lowercase and pseudo-country ISO2 codes',async()=>{
 for(const iso of ['ZZ','XK','us','K3',''])await assert.rejects(go({...fixture(),proposedOriginIso2:iso}),/SOURCE_HANDOFF_SCOPE_DENIED/);
});
test('accepts independent SQL case readback with different JSON field ordering',async()=>{
 const f=fixture();f.readCurrentCase=async()=>Object.fromEntries(
  Object.entries(structuredClone(f.currentCase)).reverse());
 const result=await go(f);
 assert.equal(result.originStatus,'unverified_source_claim');
 assert.equal(result.readyForAutomaticSubmission,false);
});
test('rejects stale case, changed source position, mismatched input and withdrawn stage',async()=>{
 for(const patch of [{caseState:'closed'},{currentStage:'triage'},{expectedRevision:1},
  {admissionInputSha256:'0'.repeat(64)},{positions:[pos(0,99)]}]){
  const f=fixture();Object.assign(f.currentCase,patch);
  await assert.rejects(go(f),/SELECTED_CASE_NOT_CURRENT/);
 }
});
test('rejects stale G1 manifest digest and changed G1 source history',async()=>{
 const f=fixture();await assert.rejects(go({...f,membershipSha256:'0'.repeat(64)}),/MANIFEST_DIGEST_DENIED/);
 // A case-membership digest cannot be substituted with the G1 manifest digest.
 f.currentCase.membershipSha256=f.membershipSha256;
 await assert.rejects(go(f),/SELECTED_CASE_NOT_CURRENT/);
});
test('rejects mismatched or unjournaled source, a lead-only result and unavailable original',async()=>{
 for(const patch of [{sourceId:'99999999-9999-4999-8999-999999999999'},
  {researchPass:{...fixture().researchPass,sourceReceipts:[]}},
  {researchPass:{...fixture().researchPass,caseId:wid}}]){
  await assert.rejects(go({...fixture(),...patch}),/SOURCE_NOT_IN_JOURNAL|JOURNAL_SCOPE_DENIED/);
 }
 const g=fixture();g.researchPass.sourceReceipts[0].modelDisclosed=false;
 await assert.rejects(go(g),/SOURCE_EVIDENCE_NOT_ADMITTED/);
 const h=fixture();h.researchPass.sourceReceipts[0].excerpt='[Source content withheld: custodian-controlled human-only evidence]';
 await assert.rejects(go(h),/SOURCE_EVIDENCE_NOT_ADMITTED/);
});
test('accepts bounded journal excerpts with line breaks and original source custody',async()=>{
 const f=fixture();f.researchPass.sourceReceipts[0].excerpt='Recorded biography\nSource paragraph\tIndependent context about an Artist.\nAnother line with useful citations.';
 const r=await go(f);
 assert.equal(r.originStatus,'unverified_source_claim');
 assert.equal(r.readyForAutomaticSubmission,false);
});
test('rejects insecure, private, query-bearing or unverified cited source',async()=>{
 for(const citation of ['http://archive.org/details/artist',
  'https://archive.org/details/artist?session=secret',
  'https://token@archive.org/details/artist',
  'https://127.0.0.1/details/artist',
  'https://example.com/details/artist']){
  const f=fixture();f.researchPass.sourceReceipts[0].citation=citation;
  await assert.rejects(go(f),/SOURCE_EVIDENCE_NOT_ADMITTED/);
 }
});
test('rejects expired, revoked or unadmitted source evidence',async()=>{
 for(const patch of [{useBasis:'unreviewed_claim'},{observedAt:'2031-01-01T00:00:00.000Z'},
  {payloadFingerprint:'invalid'},{lineageKey:'custodian:restricted'}]){
  const f=fixture();Object.assign(f.researchPass.sourceReceipts[0],patch);
  await assert.rejects(go(f),/SOURCE_EVIDENCE_NOT_ADMITTED/);
 }
});
test('independent custody, live case, journal and exact credited person denials stop handoff',async()=>{
 const replacements=[['verifyLeasedCaseContext',async()=>false,'LEASED_CASE_UNCONFIRMED'],
  ['verifySourceCustody',async()=>false,'SOURCE_RIGHTS_UNCONFIRMED'],
  ['verifyResearchJournal',async()=>false,'JOURNAL_UNCONFIRMED'],
  ['verifyArtistCredit',async()=>false,'ARTIST_IDENTITY_UNCONFIRMED'],
  ['readCurrentCase',async()=>({...fixture().currentCase,expectedRevision:3}),'CURRENT_CASE_CHANGED']];
 for(const [k,callback,error] of replacements){const f=fixture();
  await assert.rejects(go({...f,[k]:callback}),new RegExp(error));}
});
test('rejects verbatim source duplication and missing note/authority adapter',async()=>{
 const f=fixture();f.originalNote=f.researchPass.sourceReceipts[0].excerpt;
 await assert.rejects(go(f),/SOURCE_VERBATIM_NOT_ORIGINAL/);
 for(const k of ['readCurrentCase','verifyLeasedCaseContext','verifyResearchJournal','verifyArtistCredit','verifySourceCustody']){
  const f=fixture();delete f[k];await assert.rejects(go(f),/SOURCE_HANDOFF_SCOPE_DENIED/);
 }
});
test('does not treat Kenya chart market, artist nationality or ISRC registration as origin evidence',async()=>{
 const f=fixture();f.researchPass.sourceReceipts[0].modelDisclosed=false;
 // A private chart observation or unexamined search result is never source custody.
 await assert.rejects(go(f),/SOURCE_EVIDENCE_NOT_ADMITTED/);
 const p=planG3ChartArtistOriginResearchV1(fixture());
 assert.match(p.tasks[1].privateQuestion,/ISRC issuer/);
 assert.equal(p.chartEligibilityChanged,false);
});

test('verifies the actual lease-scoped journal readback before returning an origin proposal',async()=>{
 const f=fixture();
 const body={...f.researchPass,predecessorFingerprint:null,question:'Investigate Artist origin.',
  findings:[],proposedLeads:[],decision:{disposition:'continue'}};
 delete body.fingerprint;
 const bodyText=JSON.stringify(body),passFingerprint=sha(bodyText);
 f.researchPass.fingerprint=passFingerprint;
 const row={ordinal:1,body_text:bodyText,fingerprint:passFingerprint};
 const jobId='dddddddd-dddd-4ddd-8ddd-dddddddddddd',workerId='mizizi-chart:exact-test';
 const calls=[];
 const serviceRpc=async(fn,args)=>{
  calls.push([fn,args]);return {data:[row],error:null};
 };
 const trustedJournal=binding=>verifyG3ChartOriginLeasedJournalV1({
  serviceRpc,jobId,workerId,binding});
 const proposal=await go({...f,verifyResearchJournal:trustedJournal});
 assert.equal(proposal.journalPassFingerprint,passFingerprint);
 assert.equal(proposal.sourceExcerptSha256,sha(f.researchPass.sourceReceipts[0].excerpt));
 assert.deepEqual(calls,[[ 'mizizi_read_research_passes_v1',
   {p_job_id:jobId,p_worker_id:workerId}]]);
 assert.equal(proposal.humanOriginalConsultationRequired,true);
 assert.equal(proposal.readyForAutomaticSubmission,false);
 assert.equal(proposal.registryWrites,0);
 for(const response of [
  {data:[],error:null},
  {data:[{...row,body_text:bodyText+' '}],error:null},
  {data:[{...row,ordinal:2}],error:null},
  {data:[row],error:{message:'lease revoked'}},
 ]){
  const read=async()=>response;
  await assert.rejects(go({...f,verifyResearchJournal:b=>
   verifyG3ChartOriginLeasedJournalV1({serviceRpc:read,jobId,workerId,binding:b})}),/JOURNAL_UNCONFIRMED/);
 }
 const changed={...f.researchPass,sourceReceipts:[{...f.researchPass.sourceReceipts[0],
  excerpt:f.researchPass.sourceReceipts[0].excerpt+' A forged addition.'}]};
 await assert.rejects(go({...f,researchPass:changed,verifyResearchJournal:trustedJournal}),
  /JOURNAL_UNCONFIRMED/);
 await assert.rejects(go({...f,verifyResearchJournal:trustedJournal,verifySourceCustody:async()=>false}),
  /SOURCE_RIGHTS_UNCONFIRMED/);
 assert.equal(await verifyG3ChartOriginLeasedJournalV1({serviceRpc,jobId,workerId:'bad worker',
  binding:{contract:'charts2.g3.artist_origin_source_handoff.v1'}}),false);
});

test('live case membership SHA is distinct from G1 manifest SHA, and checked again after readback',async()=>{
 const f=fixture();
 assert.notEqual(f.currentCase.membershipSha256,f.membershipSha256);
 const handoff=await go(f);
 assert.equal(handoff.caseMembershipSha256,f.currentCase.membershipSha256);
 const g=fixture();
 g.readCurrentCase=async()=>({...structuredClone(g.currentCase),membershipSha256:'1'.repeat(64)});
 await assert.rejects(go(g),/CURRENT_CASE_CHANGED/);
});
test('requires current leased SQL v2 case membership, positions and policy before source handoff',async()=>{
 const f=fixture();
 const jobId='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
 const workerId='mizizi-chart:eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
 const calls=[];
 const rpc=async(fn,args)=>{
  calls.push([fn,args]);
  return {data:{contract:'mizizi.charts.research_context.v1',
   jobId,caseId:f.currentCase.caseId,workspaceId:f.currentCase.workspaceId,
   expectedRevision:f.currentCase.expectedRevision,
   membershipSha256:f.currentCase.membershipSha256,
   observationSha256:f.currentCase.observationSha256,
   positions:[...f.currentCase.positions].reverse(),
   publicSourceSearchApproved:false,externalModelProcessingAllowed:false},error:null};
 };
 const verifier=b=>verifyG3ChartOriginLeasedCaseContextV1({serviceRpc:rpc,jobId,workerId,binding:b});
 const result=await go({...f,verifyLeasedCaseContext:verifier});
 assert.equal(result.caseMembershipSha256,'c'.repeat(64));
 assert.deepEqual(calls,[[ 'mizizi_read_leased_chart_research_context_v2',{p_job_id:jobId,p_worker_id:workerId}]]);
 assert.equal(result.readyForAutomaticSubmission,false);
 const denied=[
  {membershipSha256:'0'.repeat(64)},
  {expectedRevision:9},
  {caseId:'ffffffff-ffff-4fff-8fff-ffffffffffff'},
  {positions:[{...f.currentCase.positions[0],rank:50}]},
  {publicSourceSearchApproved:true},
 ];
 for(const change of denied){
  const blocked=async()=>({data:{...(await rpc('test',{})).data,...change},error:null});
  await assert.rejects(go({...f,verifyLeasedCaseContext:b=>
   verifyG3ChartOriginLeasedCaseContextV1({serviceRpc:blocked,jobId,workerId,binding:b})}),
   /LEASED_CASE_UNCONFIRMED/);
 }
 for(const response of [{data:null,error:null},{data:null,error:{message:'revoked'}}]){
  await assert.rejects(go({...f,verifyLeasedCaseContext:b=>
   verifyG3ChartOriginLeasedCaseContextV1({serviceRpc:async()=>response,jobId,workerId,binding:b})}),
   /LEASED_CASE_UNCONFIRMED/);
 }
 await assert.rejects(go({...f,verifyLeasedCaseContext:b=>
  verifyG3ChartOriginLeasedCaseContextV1({serviceRpc:rpc,jobId,workerId:'unscoped-worker',binding:b})}),
  /LEASED_CASE_UNCONFIRMED/);
});

test('current-use source authority is checked through existing G2 verifier, not invented source metadata',async()=>{
 const f=fixture(),jobId='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
 const job={jobId,caseId:f.currentCase.caseId,workspaceId:f.currentCase.workspaceId,
  expectedRevision:f.currentCase.expectedRevision,chartContext:{
   contract:'mizizi.charts.research_context.v1',jobId,
   caseId:f.currentCase.caseId,workspaceId:f.currentCase.workspaceId,
   expectedRevision:f.currentCase.expectedRevision,
   membershipSha256:f.currentCase.membershipSha256,
   observationSha256:f.currentCase.observationSha256,
   publicSourceSearchApproved:false,externalModelProcessingAllowed:false}};
 const r=f.researchPass.sourceReceipts[0];
 const authority={
  sourceId:r.sourceId,caseId:f.currentCase.caseId,workspaceId:f.currentCase.workspaceId,
  sourceUseBasis:r.useBasis,permissionAuthorityRef:r.authorityRef,
  privateResearchAllowed:true,sourceOriginRef:r.originKey,lineageKey:r.lineageKey,
  sourcePayloadFingerprint:r.payloadFingerprint,observedAt:r.observedAt,
  validUntil:'2026-12-01T00:00:00.000Z',revokedAt:null};
 const calls=[];
 const verifySources=async(j,refs)=>{calls.push([j,refs]);return [authority];};
 const rights=b=>verifyG3ChartOriginCurrentSourceAuthorityV1({
  verifySources,job,binding:b,now:f.now});
 const result=await go({...f,verifySourceCustody:rights});
 assert.equal(result.sourcePayloadSha256,r.payloadFingerprint);
 assert.equal(result.readyForAutomaticSubmission,false);
 assert.equal(result.externalSourceCalls,0);
 assert.equal(calls.length,1);
 assert.equal(calls[0][0],job);
 assert.deepEqual(calls[0][1],[r.sourceId]);
 assert.equal(result.independentReviewRequired,true);
 // An authorization that expires during awaited custody lookup must fail.
 let ticks=0;
 const expiryClock=()=>ticks++===0?Date.parse('2026-11-30T14:00:00Z'):
  Date.parse('2026-12-01T00:00:00Z');
 await assert.rejects(go({...f,verifySourceCustody:b=>
  verifyG3ChartOriginCurrentSourceAuthorityV1({
   verifySources:async()=>[authority],job,binding:b,now:expiryClock})}),
  /SOURCE_RIGHTS_UNCONFIRMED/);
 for(const wrong of [
  {privateResearchAllowed:false},{revokedAt:'2026-11-30T13:01:00.000Z'},
  {validUntil:'2026-11-30T13:00:00.000Z'},
  {permissionAuthorityRef:'withdrawn-source-permission'},
  {sourcePayloadFingerprint:'0'.repeat(64)},{sourceOriginRef:'wrong-source-origin'},
  {lineageKey:'unverified-lineage'},{sourceUseBasis:'unreviewed'},
  {sourceId:'99999999-9999-4999-8999-999999999999'},
  {caseId:'99999999-9999-4999-8999-999999999999'},
  {workspaceId:'99999999-9999-4999-8999-999999999999'},
  {observedAt:'2026-11-29T13:00:00.000Z'},
 ]){
  await assert.rejects(go({...f,verifySourceCustody:b=>
   verifyG3ChartOriginCurrentSourceAuthorityV1({
    verifySources:async()=>[{...authority,...wrong}],job,binding:b,now:f.now})}),
   /SOURCE_RIGHTS_UNCONFIRMED/);
 }
 for(const badResponse of [[],null,[authority,authority]]){
  await assert.rejects(go({...f,verifySourceCustody:b=>
   verifyG3ChartOriginCurrentSourceAuthorityV1({
    verifySources:async()=>badResponse,job,binding:b,now:f.now})}),
   /SOURCE_RIGHTS_UNCONFIRMED/);
 }
 await assert.rejects(go({...f,verifySourceCustody:b=>
  verifyG3ChartOriginCurrentSourceAuthorityV1({
   verifySources:async()=>{throw Error('access revoked')},job,binding:b,now:f.now})}),
   /SOURCE_RIGHTS_UNCONFIRMED/);
});
test('a model-supplied source claim is not independent verification or G2 lease authority',async()=>{
 const f=fixture();
 const job={jobId:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  caseId:f.currentCase.caseId,workspaceId:f.currentCase.workspaceId,
  expectedRevision:f.currentCase.expectedRevision,chartContext:{
   contract:'mizizi.charts.research_context.v1',
   jobId:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
   caseId:f.currentCase.caseId,workspaceId:f.currentCase.workspaceId,
   expectedRevision:f.currentCase.expectedRevision,
   membershipSha256:f.currentCase.membershipSha256,
   observationSha256:f.currentCase.observationSha256,
   publicSourceSearchApproved:true,externalModelProcessingAllowed:false}};
 let called=false;
 await assert.rejects(go({...f,verifySourceCustody:b=>
  verifyG3ChartOriginCurrentSourceAuthorityV1({
   verifySources:async()=>{called=true;return [];},job,binding:b,now:f.now})}),
  /SOURCE_RIGHTS_UNCONFIRMED/);
 assert.equal(called,false);
 await assert.rejects(go({...f,verifySourceCustody:b=>
  verifyG3ChartOriginCurrentSourceAuthorityV1({
   verifySources:null,job,binding:b,now:f.now})}),/SOURCE_RIGHTS_UNCONFIRMED/);
});

test('MIZIZI worker evidence goes to founder review without forging a human Note',async()=>{
 const f=fixture();
 const researchJobId='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
 const researchWorkerId='mizizi-chart:eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
 const worker=async args=>prepareG3ChartArtistOriginFounderReviewHandoffV1(args);
 const {originalNote,...withoutHumanNote}=f;
 const machineResearchFinding='MIZIZI independently researched the credited Artist and recorded this original summary of the cited biographical source for founder review.';
 const result=await worker({...withOriginFinding(withoutHumanNote,machineResearchFinding),researchJobId,researchWorkerId,machineResearchFinding,
  verifyLeasedCaseContext:async b=>b.evidenceMode==='mizizi_worker_for_founder_review_v1'&&
   b.researchJobId===researchJobId&&b.researchWorkerId===researchWorkerId,
  verifyResearchJournal:async b=>b.researchJobId===researchJobId&&b.researchWorkerId===researchWorkerId});
 assert.equal(result.researcherKind,'mizizi_worker');
 assert.equal(result.researchJobId,researchJobId);
 assert.equal(result.researchWorkerId,researchWorkerId);
 assert.equal(result.founderReviewRequired,true);
 assert.equal(result.founderReviewCompleted,false);
 assert.equal(result.humanOriginalNoteAuthored,false);
 assert.equal(result.researchFinding,machineResearchFinding);
 assert.equal(result.researchFindingSha256,sha(machineResearchFinding));
 assert.equal(result.humanOriginalConsultationRequired,false);
 assert.equal('originalNote' in result,false);
 assert.equal('originalNoteSha256' in result,false);
 assert.equal('p_acknowledgement' in result,false);
 assert.equal(result.readyForAutomaticSubmission,false);
 assert.equal(result.canPublish,false);
 assert.equal(result.registryWrites,0);
 assert.equal(result.chartEligibilityChanged,false);
 await assert.rejects(worker({...withoutHumanNote,researchJobId,researchWorkerId,
  originalNote:'Do not pass a forged human original Note from MIZIZI.',
  machineResearchFinding}),/SOURCE_HANDOFF_SCOPE_DENIED/);
 await assert.rejects(worker({...withoutHumanNote,researchJobId,researchWorkerId}),
  /SOURCE_HANDOFF_SCOPE_DENIED/);
 const duplicated=fixture();duplicated.researchPass.sourceReceipts[0].excerpt=machineResearchFinding;
 await assert.rejects(worker({...withOriginFinding({...duplicated,originalNote:undefined},machineResearchFinding),
  machineResearchFinding,researchJobId,researchWorkerId}),/SOURCE_VERBATIM_NOT_ORIGINAL/);
 const forged=withOriginFinding(withoutHumanNote,machineResearchFinding);
 forged.researchPass.findings[0].claimedOriginIso2='KE';
 await assert.rejects(worker({...forged,researchJobId,researchWorkerId,machineResearchFinding}),
  /JOURNAL_CLAIM_NOT_FOUND/);
 const missing=withOriginFinding(withoutHumanNote,machineResearchFinding);
 missing.researchPass.findings[0].sourceIds=['ffffffff-ffff-4fff-8fff-ffffffffffff'];
 await assert.rejects(worker({...missing,researchJobId,researchWorkerId,machineResearchFinding}),
  /JOURNAL_CLAIM_NOT_FOUND/);
 for(const patch of [{researchJobId:undefined},{researchWorkerId:'another-worker'},
  {researchJobId:'ffffffff-ffff-4fff-8fff-ffffffffffff'}]){
  await assert.rejects(worker({...withOriginFinding(withoutHumanNote,machineResearchFinding),
   machineResearchFinding,researchJobId,researchWorkerId,...patch,
   verifyLeasedCaseContext:async b=>b.researchJobId===researchJobId}),/SOURCE_HANDOFF_SCOPE_DENIED|LEASED_CASE_UNCONFIRMED/);
 }
 const rpc=async()=>({data:[],error:null});
 const binding={contract:'charts2.g3.artist_origin_source_handoff.v1',
  evidenceMode:'mizizi_worker_for_founder_review_v1',researchJobId,researchWorkerId,
  caseId:f.currentCase.caseId,workspaceId:f.currentCase.workspaceId,
  caseMembershipSha256:f.currentCase.membershipSha256,membershipSha256:f.membershipSha256,
  observationSha256:f.currentCase.observationSha256,expectedRevision:f.currentCase.expectedRevision,
  selectedPositions:f.currentCase.positions,
  sourceId:f.sourceId,sourcePayloadSha256:'e'.repeat(64),sourceExcerptSha256:'a'.repeat(64),
  researchPassFingerprint:'9'.repeat(64),researchPassOrdinal:1};
 assert.equal(await verifyG3ChartOriginLeasedCaseContextV1({
  serviceRpc:rpc,jobId:researchJobId,workerId:'mizizi-chart:ffffffff-ffff-4fff-8fff-ffffffffffff',binding}),false);
 assert.equal(await verifyG3ChartOriginLeasedJournalV1({
  serviceRpc:rpc,jobId:'ffffffff-ffff-4fff-8fff-ffffffffffff',workerId:researchWorkerId,binding}),false);
});

test('only an explicit service-role RPC stores the qualified machine Note, never a founder review',async()=>{
 const base=fixture(),{originalNote,...worker}=base;
 const handoff=await prepareG3ChartArtistOriginFounderReviewHandoffV1({
  ...withOriginFinding(worker,
   'MIZIZI researched the exact credited Artist and recorded an original bounded country-of-origin claim for the sole founder to evaluate.'),
  machineResearchFinding:
   'MIZIZI researched the exact credited Artist and recorded an original bounded country-of-origin claim for the sole founder to evaluate.',
  researchJobId:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  researchWorkerId:'mizizi-chart:eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'});
 const noteId='88888888-8888-4888-8888-888888888888';
 const receipt={
  contract:'charts2.g3.artist_origin_worker_note.v1',
  noteId,noteSha256:'a'.repeat(64),
  caseId:handoff.caseId,creditKey:handoff.creditKey,
  researcherKind:'mizizi_worker',
  researchJobId:handoff.researchJobId,researchWorkerId:handoff.researchWorkerId,
  researchPassFingerprint:handoff.journalPassFingerprint,
  sourceId:handoff.sourceId,founderReviewRequired:true,
  founderReviewCompleted:false,registryWrites:0,chartEligibilityChanged:false,
  canPublish:false};
 let invocations=0;
 const rpc=async(name,args)=>{
  invocations++;
  assert.equal(name,'mizizi_persist_chart_artist_origin_worker_note_v1');
  assert.equal(args.p_job_id,handoff.researchJobId);
  assert.equal(args.p_worker_id,handoff.researchWorkerId);
  assert.equal(args.p_note_text,handoff.researchFinding);
  assert.equal(args.p_pass_fingerprint,handoff.journalPassFingerprint);
  assert.equal(args.p_source_id,handoff.sourceId);
  assert.equal('p_acknowledgement' in args,false);
  return {data:receipt,error:null};
 };
 const result=await persistG3ChartArtistOriginWorkerEvidenceV1({serviceRpc:rpc,handoff});
 assert.equal(invocations,1);
 assert.equal(result.noteId,noteId);
 assert.equal(result.founderReviewCompleted,false);
 assert.equal(result.canPublish,false);
 const tampered={...handoff,researchFinding:'tampered finding'};
 await assert.rejects(persistG3ChartArtistOriginWorkerEvidenceV1({serviceRpc:rpc,handoff:tampered}),
  /MACHINE_NOTE_PERSISTENCE_SCOPE_DENIED/);
 assert.equal(invocations,1);
 for(const value of [null,{...receipt,founderReviewCompleted:true},
  {...receipt,researchJobId:'ffffffff-ffff-4fff-8fff-ffffffffffff'}]){
  await assert.rejects(persistG3ChartArtistOriginWorkerEvidenceV1({
   serviceRpc:async()=>({data:value,error:null}),handoff}),/MACHINE_NOTE_PERSISTENCE_UNCONFIRMED/);
 }
 assert.equal(invocations,1);
 await assert.rejects(persistG3ChartArtistOriginWorkerEvidenceV1({
  serviceRpc:async()=>{throw Error('ambiguous network')},handoff}),
  /MACHINE_NOTE_PERSISTENCE_UNCONFIRMED/);
});

test('MIZIZI retains the exact journal text anchor while manual human Note grammar stays strict',async()=>{
 const f=fixture();
 f.researchPass.sourceReceipts[0].citation='https://archive.org/details/recorded-artist-biography#plain_text';
 const {originalNote,...worker}=f;
 const machineResearchFinding='MIZIZI recorded a bounded country of origin research finding from this exact original source for founder review.';
 const review=await prepareG3ChartArtistOriginFounderReviewHandoffV1({...withOriginFinding(worker,machineResearchFinding),
  researchJobId:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  researchWorkerId:'mizizi-chart:eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  machineResearchFinding});
 assert.equal(review.sourceLocator,f.researchPass.sourceReceipts[0].citation);
 assert.equal(review.humanOriginalNoteAuthored,false);
 await assert.rejects(prepareG3ChartArtistOriginSourceHandoffV1(f),/SOURCE_EVIDENCE_NOT_ADMITTED/);
 const x=fixture(),{originalNote:unused,...bad}=x;
 bad.researchPass.sourceReceipts[0].citation='https://archive.org/details/artist#secret?token=bad';
 await assert.rejects(prepareG3ChartArtistOriginFounderReviewHandoffV1({...withOriginFinding(bad,machineResearchFinding),
  researchJobId:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  researchWorkerId:'mizizi-chart:eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
  machineResearchFinding}),/SOURCE_EVIDENCE_NOT_ADMITTED/);
});
