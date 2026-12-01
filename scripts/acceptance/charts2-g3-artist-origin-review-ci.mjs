import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {CHARTS2_G3_ARTIST_ORIGIN_CONTRACT,validateG3ArtistOriginPacketV1,recordG3ArtistOriginReviewV1,matchG3ArtistOriginPrivateSqlReadbackV1}
 from '../registry/agents/mizizi/runtime/charts2-g3-artist-origin-review-v1.mjs';
const sha=text=>createHash('sha256').update(text).digest('hex');
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C='cccccccc-cccc-4ccc-8ccc-cccccccccccc',D='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const sourceKeys=['apple_ke','audiomack_ke','mdundo_ke','shazam_ke','youtube_ke'];
const sourceIds=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222',
 '33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444','55555555-5555-4555-8555-555555555555'];
const source=i=>({source_key:sourceKeys[i],receipt_id:sourceIds[i],original_sha256:String(i).repeat(64),observed_depth:i===3?200:100});
const pos=(i,rank)=>({source_key:sourceKeys[i],receipt_id:sourceIds[i],original_sha256:String(i).repeat(64),rank});
const credit=(creditKey,role,name,identity)=>({creditKey,role,artistDisplay:name,artistIdentitySha256:identity,creditRevision:4});
const note=(id,code,locator,origin='artist_country_of_origin')=>{
 const originalFactualNote='A distinct, independently consulted Artist biography states the Artist country of origin is '+code+'; recording credits are separately identified.';
 return {evidenceId:id,sourceLocator:locator,sourcePayloadSha256:'e'.repeat(64),lineageKey:'independent-lineage-'+id,
  originalFactualNote,
  // Synthetic *tuple* digest, deliberately not a text-only hash.
  noteSha256:sha(JSON.stringify([id,code,locator,originalFactualNote])),
  noteTextSha256:sha(originalFactualNote),
  noteAuthorId:id.startsWith('7')?'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee':C,
  observedAt:'2026-11-30T16:00:00.000Z',
  consultationMethod:'manual_public_consultation',claimKind:origin,claimedOriginIso2:code,
  artistIdentitySha256:id.startsWith('7')?'4'.repeat(64):'3'.repeat(64)};
};
const us=note('66666666-6666-4666-8666-666666666666','US','https://musicbrainz.org/artist/111111');
const ke=note('77777777-7777-4777-8777-777777777777','KE','https://www.wikidata.org/wiki/Q123');
function fixture(){
 const sources=sourceKeys.map((_,i)=>source(i));
 const primaries=Array.from({length:100},(_,i)=>({slot:i+1,identity_type:'hypothesis',
  identity_key:'selected-case-'+i,score_units:1000-i,source_count:1,positions:[pos(0,i+1)],
  research_required:true,qualified_existing:false}));
 const reserves=Array.from({length:25},(_,i)=>({slot:i+101,identity_type:'hypothesis',
  identity_key:'reserve-case-'+i,score_units:100-i,source_count:1,positions:[pos(1,i+1)],
  research_required:true,qualified_existing:false}));
 const manifest={contract:'charts2-research-shortlist/v1',algorithm_version:'weighted-case-groups-chart-size-v2',
  chart_program_id:'top100',chart_length:100,reserve_allowance:25,reserve_rule:'ceil(chart_length/4)',
  input_sha256:'f'.repeat(64),sources,primaries,reserves};
 const manifestJsonText=JSON.stringify(manifest),membershipSha256=sha(manifestJsonText),
  caseMembershipSha256='c'.repeat(64),observationSha256='b'.repeat(64);
 const creditSubjects=[credit('1'.repeat(64),'lead','International Lead','3'.repeat(64)),
  credit('2'.repeat(64),'featured','Kenyan Feature','4'.repeat(64))];
 const caseSnapshot={caseId:A,workspaceId:B,expectedRevision:3,admissionInputSha256:manifest.input_sha256,
  membershipSha256:caseMembershipSha256,observationSha256,caseState:'in_progress',currentStage:'research',positions:[pos(0,2)],creditSubjects};
 const packet={contract:CHARTS2_G3_ARTIST_ORIGIN_CONTRACT,chartProgramId:'top100',caseId:A,workspaceId:B,
  expectedRevision:3,membershipSha256:caseMembershipSha256,observationSha256,artistCreditRevision:4,
  authorId:C,reviewerId:D,reviewRef:'signed-admin-review-20261130-001',reviewedAt:'2026-11-30T18:00:00.000Z',
  originPolicy:'informational_non_blocking',credits:[
   {creditKey:'1'.repeat(64),role:'lead',disposition:'supported',originIso2:'US',
    rationale:'Independent credited Artist identity and observed origin evidence bind this artist alone.',
    researchAttemptRefs:['permitted-source-1111'],evidence:[us]},
   {creditKey:'2'.repeat(64),role:'featured',disposition:'supported',originIso2:'KE',
    rationale:'Independent distinct featured Artist identity and consulted origin evidence.',
    researchAttemptRefs:['permitted-source-2222'],evidence:[ke]},
  ]};
 const packetText=JSON.stringify(packet);return {manifestJsonText,membershipSha256,caseMembershipSha256,slot:2,caseSnapshot,
  packetText,packetSha256:sha(packetText),now:Date.parse('2026-12-01T00:00:00.000Z'),packet};
}
const mutate=(patch)=>{const f=fixture(),data=structuredClone(f.packet);patch(data,f);return {...f,packetText:JSON.stringify(data),packetSha256:sha(JSON.stringify(data))};};
test('international lead and Kenyan featured Artist receive distinct chart-only ISO2 outcomes',()=>{
 const x=validateG3ArtistOriginPacketV1(fixture());
 assert.deepEqual(x.credits.map(c=>[c.role,c.originIso2]),[['lead','US'],['featured','KE']]);
 assert.equal(x.originPolicy,'informational_non_blocking');
 assert.equal(x.evidence.length,2);assert.equal('registryArtistId' in x,false);
 assert.equal(x.membershipSha256,fixture().caseMembershipSha256);
 assert.equal(x.g1ManifestSha256,fixture().membershipSha256);
 assert.notEqual(x.membershipSha256,x.g1ManifestSha256);
});
test('unknown Artist origin is retained with a recorded attempt and does not block ranking',()=>{
 const f=mutate(p=>{p.credits[0].disposition='unknown';p.credits[0].originIso2=null;p.credits[0].evidence=[];});
 const x=validateG3ArtistOriginPacketV1(f);assert.equal(x.credits[0].disposition,'unknown');
 assert.equal(x.credits[0].originIso2,null);assert.equal(x.originPolicy,'informational_non_blocking');
});
test('conflicting independent evidence carries no invented winning ISO2',()=>{
 const f=mutate(p=>{p.credits[0].disposition='conflicted';p.credits[0].originIso2=null;
  p.credits[0].evidence=[us,note('88888888-8888-4888-8888-888888888888','CA','https://www.wikidata.org/wiki/Q456')];});
 const x=validateG3ArtistOriginPacketV1(f);assert.equal(x.credits[0].disposition,'conflicted');
 assert.equal(x.credits[0].originIso2,null);
});
test('refuses to infer origin for an unresolved combined Artist credit',()=>{
 const f=fixture();f.caseSnapshot.creditSubjects[0].role='unresolved';f.caseSnapshot.creditSubjects[0].artistIdentitySha256=null;
 assert.throws(()=>validateG3ArtistOriginPacketV1(f),/CREDIT_REVIEW_SHAPE/);
 const safe=mutate(p=>{p.credits[0].role='unresolved';p.credits[0].disposition='unknown';p.credits[0].originIso2=null;p.credits[0].evidence=[];});
 safe.caseSnapshot.creditSubjects[0].role='unresolved';safe.caseSnapshot.creditSubjects[0].artistIdentitySha256=null;
 assert.equal(validateG3ArtistOriginPacketV1(safe).credits[0].disposition,'unknown');
});
test('rejects invalid/non-uppercase/pseudo ISO2, country market, and nationality claims',()=>{
 for(const iso of ['usa','ZZ','XK','K3',''] ){
  const f=mutate(p=>{p.credits[0].originIso2=iso;p.credits[0].evidence[0].claimedOriginIso2=iso;});
  assert.throws(()=>validateG3ArtistOriginPacketV1(f),/UNSUPPORTED_ORIGIN|SOURCE_PROVENANCE/);
 }
 const f=mutate(p=>{p.credits[0].evidence[0].claimKind='chart_source_market';});
 assert.throws(()=>validateG3ArtistOriginPacketV1(f),/SOURCE_PROVENANCE/);
 const g=mutate(p=>{p.credits[0].evidence[0].claimKind='artist_nationality';});
 assert.throws(()=>validateG3ArtistOriginPacketV1(g),/SOURCE_PROVENANCE/);
});
test('rejects false corroboration and a conflicting supported outcome',()=>{
 const f=mutate(p=>{p.credits[0].evidence=[us,note('88888888-8888-4888-8888-888888888888','CA','https://www.wikidata.org/wiki/Q456')];});
 assert.throws(()=>validateG3ArtistOriginPacketV1(f),/CONTRADICTORY_SUPPORT/);
 const g=mutate(p=>{p.credits[0].disposition='conflicted';p.credits[0].originIso2=null;
  p.credits[0].evidence=[us,{...us,evidenceId:'88888888-8888-4888-8888-888888888888'}];});
 assert.throws(()=>validateG3ArtistOriginPacketV1(g),/SOURCE_PROVENANCE/);
});
test('rejects tampered packet, substituted case, stale revision, wrong G1 source, reserve slot',()=>{
 const f=fixture();assert.throws(()=>validateG3ArtistOriginPacketV1({...f,packetText:f.packetText+' '}),/SCOPE_OR_DIGEST/);
 for(const p of [{caseId:C},{expectedRevision:99},{observationSha256:'d'.repeat(64)}]){
  const q=mutate(x=>Object.assign(x,p));assert.throws(()=>validateG3ArtistOriginPacketV1(q),/REVIEW_AUTHORITY_BINDING/);
 }
 const g=fixture();g.caseSnapshot.positions[0].rank=22;
 assert.throws(()=>validateG3ArtistOriginPacketV1(g),/CASE_BOUNDARY/);
 assert.throws(()=>validateG3ArtistOriginPacketV1({...fixture(),slot:101}),/SCOPE_OR_DIGEST/);
});
test('rejects missing Artist coverage, duplicate credit, fake Registry mutation and reviewer self-approval',()=>{
 const tests=[p=>p.credits.pop(),p=>p.credits.push(p.credits[0]),
  p=>p.credits[0].registryArtistId=C,p=>p.reviewerId=C];
 for(const t of tests){const f=mutate(t);assert.throws(()=>validateG3ArtistOriginPacketV1(f),/DENIED|BINDING|SHAPE|CREDITS|CREDIT/);}
});
test('rejects credentials/query/fragment in evidence locator and retyped evidence',()=>{
 for(const url of ['https://token@musicbrainz.org/artist/abc','https://musicbrainz.org/artist/abc?access=secret',
  'http://musicbrainz.org/artist/abc','https://localhost/artist/abc']){
  const f=mutate(p=>p.credits[0].evidence[0].sourceLocator=url);
  assert.throws(()=>validateG3ArtistOriginPacketV1(f),/SOURCE_PROVENANCE/);
 }
 const x=mutate(p=>p.credits[0].evidence[0].originalFactualNote+='tamper');
 assert.throws(()=>validateG3ArtistOriginPacketV1(x),/SOURCE_PROVENANCE/);
});
test('review cannot persist without independent custody and real reviewer authorization',async()=>{
 let writes=0; const f=fixture();const baseline={...f,verifyReviewerAuthority:async()=>true,verifyArtistCredit:async()=>true,
  verifySourceCustody:async()=>true,verifyResearchAttempt:async()=>true,appendImmutable:async()=>{writes++;return true;},readbackExact:async()=>({packetText:f.packetText,packetSha256:f.packetSha256})};
 await assert.rejects(recordG3ArtistOriginReviewV1({...baseline,verifyReviewerAuthority:async()=>false}),/REVIEWER_NOT_AUTHORIZED/);
 assert.equal(writes,0);
 await assert.rejects(recordG3ArtistOriginReviewV1({...baseline,verifyArtistCredit:async()=>false}),/ARTIST_CREDIT_NOT_VERIFIED/);
 assert.equal(writes,0);
 await assert.rejects(recordG3ArtistOriginReviewV1({...baseline,verifySourceCustody:async()=>false}),/SOURCE_NOT_VERIFIED/);
 assert.equal(writes,0);
 await assert.rejects(recordG3ArtistOriginReviewV1({...f}),/TRUSTED_ADAPTER_MISSING/);
});
test('one append and exact independent readback, not a Registry write',async()=>{
 const f=fixture(),calls=[],seen=[]; const result=await recordG3ArtistOriginReviewV1({...f,
  verifyReviewerAuthority:async()=>{calls.push('reviewer');return true;},
  verifyArtistCredit:async e=>{calls.push('credit:'+e.creditKey);return true;},
  verifySourceCustody:async e=>{calls.push('source:'+e.creditKey);return true;},
  verifyResearchAttempt:async e=>{calls.push('attempt:'+e.creditKey);return true;},
  appendImmutable:async c=>{calls.push('append');seen.push(c);return true;},
  readbackExact:async()=>{calls.push('readback');return {packetText:f.packetText,packetSha256:f.packetSha256};}});
 assert.deepEqual(calls,['reviewer','credit:'+'1'.repeat(64),'credit:'+'2'.repeat(64),'source:'+'1'.repeat(64),'source:'+'2'.repeat(64),'attempt:'+'1'.repeat(64),'attempt:'+'2'.repeat(64),'append','readback']);
 assert.equal(result.durableReadbackVerified,true);assert.equal(result.signedSqlReviewVerified,false);
 assert.equal(seen.length,1);
 assert.equal(seen[0].membershipSha256,f.caseMembershipSha256);
 assert.notEqual(seen[0].membershipSha256,f.membershipSha256);
 assert.equal('registryArtistId' in result,false);
});
test('acknowledged append without exact readback fails, never retries',async()=>{
 const f=fixture();let appendCount=0;
 await assert.rejects(recordG3ArtistOriginReviewV1({...f,verifyArtistCredit:async()=>true,verifyReviewerAuthority:async()=>true,
  verifySourceCustody:async()=>true,verifyResearchAttempt:async()=>true,appendImmutable:async()=>{appendCount++;return true;},
  readbackExact:async()=>({packetText:'different',packetSha256:f.packetSha256})}),/READBACK_NOT_CONFIRMED/);
 assert.equal(appendCount,1);
});
test('verified contributor binding rejects an Artist-origin note reused for a different credited person',()=>{
 const f=mutate(p=>{p.credits[1].evidence[0].artistIdentitySha256='3'.repeat(64);});
 assert.throws(()=>validateG3ArtistOriginPacketV1(f),/SOURCE_PROVENANCE/);
});
test('an unknown outcome without a verified research attempt cannot be recorded',async()=>{
 const f=mutate(p=>{p.credits[0].disposition='unknown';p.credits[0].originIso2=null;p.credits[0].evidence=[];});
 let writes=0;
 await assert.rejects(recordG3ArtistOriginReviewV1({...f,verifyArtistCredit:async()=>true,verifyReviewerAuthority:async()=>true,
  verifySourceCustody:async()=>true,verifyResearchAttempt:async()=>false,
  appendImmutable:async()=>{writes++;return true;},readbackExact:async()=>null}),/ATTEMPT_NOT_VERIFIED/);
 assert.equal(writes,0);
});

test('review packet is case-membership-bound, not G1 manifest-bound, even when both are valid SHA256',()=>{
 const f=fixture();
 assert.notEqual(f.membershipSha256,f.caseMembershipSha256);
 assert.equal(validateG3ArtistOriginPacketV1(f).membershipSha256,f.caseMembershipSha256);
 const wrongPacket=mutate(p=>{p.membershipSha256=f.membershipSha256;});
 assert.throws(()=>validateG3ArtistOriginPacketV1(wrongPacket),/REVIEW_AUTHORITY_BINDING/);
 const wrongCase=fixture();wrongCase.caseSnapshot.membershipSha256=f.membershipSha256;
 assert.throws(()=>validateG3ArtistOriginPacketV1(wrongCase),/CASE_BOUNDARY/);
 const malformed=fixture();malformed.caseSnapshot.membershipSha256='not-a-sha';
 assert.throws(()=>validateG3ArtistOriginPacketV1(malformed),/CASE_BOUNDARY/);
 const wrongOther=mutate(p=>{p.membershipSha256='d'.repeat(64);});
 assert.throws(()=>validateG3ArtistOriginPacketV1(wrongOther),/REVIEW_AUTHORITY_BINDING/);
});

test('current Artist-credit verification is mandatory for every credit before append',async()=>{
 const f=fixture(),seen=[],writes=[];
 const base={...f,verifyReviewerAuthority:async()=>true,
  verifyArtistCredit:async binding=>{seen.push(binding);return true;},
  verifySourceCustody:async()=>true,verifyResearchAttempt:async()=>true,
  appendImmutable:async command=>{writes.push(command);return true;},
  readbackExact:async()=>({packetText:f.packetText,packetSha256:f.packetSha256})};
 await recordG3ArtistOriginReviewV1(base);
 assert.equal(seen.length,2);
 assert.equal(writes.length,1);
 assert.equal(writes[0].membershipSha256,f.caseMembershipSha256);
 assert.deepEqual(seen.map(c=>c.role),['lead','featured']);
 assert.deepEqual(seen.map(c=>c.artistIdentitySha256),['3'.repeat(64),'4'.repeat(64)]);
 assert.ok(seen.every(c=>c.membershipSha256===f.caseMembershipSha256));
 assert.ok(seen.every(c=>c.observationSha256===f.caseSnapshot.observationSha256));
 assert.ok(seen.every(c=>c.expectedRevision===f.caseSnapshot.expectedRevision));
 let blockedWrites=0;
 await assert.rejects(recordG3ArtistOriginReviewV1({...base,
  verifyArtistCredit:async b=>b.role!=='featured',
  appendImmutable:async()=>{blockedWrites++;return true;}}),/ARTIST_CREDIT_NOT_VERIFIED/);
 assert.equal(blockedWrites,0);
 await assert.rejects(recordG3ArtistOriginReviewV1({...base,verifyArtistCredit:undefined}),
  /TRUSTED_ADAPTER_MISSING/);
});
test('internally consistent forged Artist identity cannot bypass independent credit custody',async()=>{
 const f=mutate(p=>{p.credits[0].evidence[0].artistIdentitySha256='9'.repeat(64);});
 f.caseSnapshot.creditSubjects[0].artistIdentitySha256='9'.repeat(64);
 // The case and packet agree, but no independent credit authority accepts it.
 assert.equal(validateG3ArtistOriginPacketV1(f).credits.length,2);
 let sourceCalls=0,appendCalls=0;
 await assert.rejects(recordG3ArtistOriginReviewV1({...f,
  verifyReviewerAuthority:async()=>true,
  verifyArtistCredit:async b=>b.role!=='lead'||b.artistIdentitySha256==='3'.repeat(64),
  verifySourceCustody:async()=>{sourceCalls++;return true;},
  verifyResearchAttempt:async()=>true,
  appendImmutable:async()=>{appendCalls++;return true;},
  readbackExact:async()=>null}),/ARTIST_CREDIT_NOT_VERIFIED/);
 assert.equal(sourceCalls,0);
 assert.equal(appendCalls,0);
});

test('distinguishes original Note text SHA from signed G3 SQL stewardship tuple SHA',async()=>{
 const f=fixture(),lead=f.packet.credits[0].evidence[0];
 assert.equal(lead.noteTextSha256,sha(lead.originalFactualNote));
 assert.notEqual(lead.noteSha256,lead.noteTextSha256);
 assert.notEqual(f.packet.credits[0].evidence[0].noteAuthorId,
   f.packet.credits[1].evidence[0].noteAuthorId);
 assert.equal(validateG3ArtistOriginPacketV1(f).evidence.length,2);
 const withSQLNoteDigest=mutate(p=>{
  p.credits[0].evidence[0].noteSha256='a'.repeat(64);
 });
 // A well-shaped SQL tuple hash is NOT a proof of human source consultation.
 assert.equal(validateG3ArtistOriginPacketV1(withSQLNoteDigest).evidence.length,2);
 const wrongText=mutate(p=>{
  p.credits[0].evidence[0].originalFactualNote+=' A forged assertion.';
 });
 assert.throws(()=>validateG3ArtistOriginPacketV1(wrongText),/SOURCE_PROVENANCE/);
 const wrongTextDigest=mutate(p=>{
  p.credits[0].evidence[0].noteTextSha256='0'.repeat(64);
 });
 assert.throws(()=>validateG3ArtistOriginPacketV1(wrongTextDigest),/SOURCE_PROVENANCE/);
 const forgedNoteAuthor=mutate(p=>{
  p.credits[0].evidence[0].noteAuthorId=p.reviewerId;
 });
 assert.throws(()=>validateG3ArtistOriginPacketV1(forgedNoteAuthor),/SOURCE_PROVENANCE/);
 const missingNoteAuthor=mutate(p=>{
  delete p.credits[0].evidence[0].noteAuthorId;
 });
 assert.throws(()=>validateG3ArtistOriginPacketV1(missingNoteAuthor),/SOURCE_PROVENANCE/);
 const noSQLDigest=mutate(p=>{
  delete p.credits[0].evidence[0].noteSha256;
 });
 assert.throws(()=>validateG3ArtistOriginPacketV1(noSQLDigest),/SOURCE_PROVENANCE/);
 const noTextDigest=mutate(p=>{
  delete p.credits[0].evidence[0].noteTextSha256;
 });
 assert.throws(()=>validateG3ArtistOriginPacketV1(noTextDigest),/SOURCE_PROVENANCE/);
 let custodyCalls=0;
 const result=await recordG3ArtistOriginReviewV1({...f,
  verifyReviewerAuthority:async()=>true,
  verifyArtistCredit:async()=>true,
  verifySourceCustody:async binding=>{
   custodyCalls++;
   assert.equal(binding.expectedRevision,f.caseSnapshot.expectedRevision);
   assert.equal(binding.membershipSha256,f.caseMembershipSha256);
   assert.equal(binding.noteAuthorId,
    binding.evidenceId===ke.evidenceId?'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee':C);
   assert.notEqual(binding.noteAuthorId,binding.reviewerId);
   assert.equal(binding.reviewerId,f.packet.reviewerId);
   assert.equal(binding.noteTextSha256,sha(binding.originalFactualNote));
   assert.notEqual(binding.noteSha256,binding.noteTextSha256);
   return true;
  },
  verifyResearchAttempt:async()=>true,appendImmutable:async()=>true,
  readbackExact:async()=>({packetText:f.packetText,packetSha256:f.packetSha256})
 });
 assert.equal(custodyCalls,2);
 assert.equal(result.signedSqlReviewVerified,false);
});

function signedSqlReadbackFixture(which=0){
 const f=fixture();
 // fixture() uses shared top-level synthetic Notes. Clone all evidence before
 // any per-test alteration; cross-test mutation must never resemble source proof.
 f.packet.credits=f.packet.credits.map(c=>({...c,evidence:c.evidence.map(e=>({...e}))}));
 const c=f.packet.credits[which];
 const s=f.caseSnapshot.creditSubjects[which],e=c.evidence[0];
 const noteRow={noteId:e.evidenceId,caseId:f.caseSnapshot.caseId,creditKey:c.creditKey,
  creditRole:s.role,artistDisplay:s.artistDisplay,artistIdentitySha256:s.artistIdentitySha256,
  claimedOriginIso2:e.claimedOriginIso2,consultationMethod:e.consultationMethod,
  sourceLocator:e.sourceLocator,sourcePayloadSha256:e.sourcePayloadSha256,
  originalNote:e.originalFactualNote,noteSha256:e.noteSha256,
  observedAt:'2026-11-30T16:00:00.000+00:00',authorId:e.noteAuthorId};
 const receipt={contract:CHARTS2_G3_ARTIST_ORIGIN_CONTRACT,
  caseId:f.caseSnapshot.caseId,creditKey:c.creditKey,reviewRevision:1,
  disposition:c.disposition,originIso2:c.originIso2,reviewerId:f.packet.reviewerId,
  registryWrites:0,chartEligibilityChanged:false};
 const reviewRow={creditKey:c.creditKey,reviewRevision:1,artistDisplay:s.artistDisplay,
  creditRole:s.role,artistIdentitySha256:s.artistIdentitySha256,
  disposition:c.disposition,originIso2:c.originIso2,noteIds:[e.evidenceId],
  reviewerId:f.packet.reviewerId,reviewRef:f.packet.reviewRef,
  reviewNote:'I independently examined the credited Artist and every source note.',
  recordedAt:'2026-11-30T18:10:00.000+00:00'};
 const privateReadback={contract:'charts2.g3.artist_origin_private_readback.v1',
  caseId:f.caseSnapshot.caseId,workspaceId:f.caseSnapshot.workspaceId,
  expectedRevision:f.caseSnapshot.expectedRevision,
  membershipSha256:f.caseMembershipSha256,
  observationSha256:f.caseSnapshot.observationSha256,
  originPolicy:'informational_non_blocking',
  notes:[noteRow],reviews:[reviewRow],registryWrites:0,publicExposure:false};
 return {...f,creditKey:c.creditKey,reviewReceipt:receipt,privateReadback};
}
test('private SQL readback matches exactly one credit and its original Note IDs without claiming signed authority',()=>{
 for(const which of [0,1]){
  const f=signedSqlReadbackFixture(which);
  const r=matchG3ArtistOriginPrivateSqlReadbackV1(f);
  assert.equal(r.contract,'charts2.g3.artist_origin_private_sql_readback_match.v1');
  assert.equal(r.caseId,f.caseSnapshot.caseId);
  assert.equal(r.creditKey,f.creditKey);
  assert.equal(r.reviewRevision,1);
  assert.deepEqual(r.noteIds,[f.privateReadback.notes[0].noteId]);
  assert.equal(r.providedSqlReadbackMatched,true);
  assert.equal(r.stewardJwtAuthenticatedByThisFunction,false);
  assert.equal(r.sourceRightsVerifiedByThisFunction,false);
  assert.equal(r.sqlMutationPerformed,false);
 }
});
test('private SQL readback denies tampered reviewer, source-note identity, digest, scope and review revision',()=>{
 const mutations=[
  x=>{x.reviewReceipt.reviewRevision=3;},
  x=>{x.reviewReceipt.reviewerId=C;},
  x=>{x.reviewReceipt.registryWrites=1;},
  x=>{x.reviewReceipt.chartEligibilityChanged=true;},
  x=>{x.privateReadback.membershipSha256=x.membershipSha256;},
  x=>{x.privateReadback.expectedRevision=17;},
  x=>{x.privateReadback.publicExposure=true;},
  x=>{x.privateReadback.registryWrites=1;},
  x=>{x.privateReadback.reviews[0].creditRole='featured';},
  x=>{x.privateReadback.reviews[0].artistIdentitySha256='a'.repeat(64);},
  x=>{x.privateReadback.reviews[0].reviewerId=C;},
  x=>{x.privateReadback.reviews[0].reviewRevision=3;},
  x=>{x.privateReadback.reviews[0].reviewRef='another-review-reference';},
  x=>{x.privateReadback.reviews[0].noteIds=[D];},
  x=>{x.privateReadback.reviews[0].noteIds=[x.privateReadback.notes[0].noteId,D];},
  x=>{x.privateReadback.notes[0].creditKey='f'.repeat(64);},
  x=>{x.privateReadback.notes[0].artistIdentitySha256='f'.repeat(64);},
  x=>{x.privateReadback.notes[0].claimedOriginIso2='KE';},
  x=>{x.privateReadback.notes[0].sourcePayloadSha256='a'.repeat(64);},
  x=>{x.privateReadback.notes[0].noteSha256='f'.repeat(64);},
  x=>{x.privateReadback.notes[0].originalNote+=' an unreviewed sentence';},
  x=>{x.privateReadback.notes[0].authorId=D;},
  x=>{x.privateReadback.notes[0].observedAt='2026-11-29T16:00:00+00:00';},
  x=>{x.privateReadback.notes=[];},
  x=>{x.privateReadback.reviews=[];},
 ];
 for(let i=0;i<mutations.length;i++){
  const f=signedSqlReadbackFixture();
  mutations[i](f);
  assert.throws(()=>matchG3ArtistOriginPrivateSqlReadbackV1(f),
   /CHARTS2_G3_ARTIST_ORIGIN_SQL_/,'readback mutation '+i);
 }
});
test('unknown packet with no consulted original Note cannot falsely match SQL per-credit review',()=>{
 const f=signedSqlReadbackFixture();
 const p=structuredClone(f.packet);
 p.credits[0].disposition='unknown';p.credits[0].originIso2=null;p.credits[0].evidence=[];
 f.packetText=JSON.stringify(p);f.packetSha256=sha(f.packetText);
 f.reviewReceipt.disposition='unknown';f.reviewReceipt.originIso2=null;
 f.privateReadback.reviews[0].disposition='unknown';
 f.privateReadback.reviews[0].originIso2=null;
 assert.equal(validateG3ArtistOriginPacketV1(f).credits[0].disposition,'unknown');
 assert.throws(()=>matchG3ArtistOriginPrivateSqlReadbackV1(f),
  /SQL_ORIGINAL_NOTE_SET_REQUIRED/);
});

test('unknown original Note with NULL country and unresolved Artist matches SQL per-credit readback',()=>{
 const f=signedSqlReadbackFixture();
 const c=f.packet.credits[0],s=f.caseSnapshot.creditSubjects[0],e=c.evidence[0];
 const noteText='A steward personally consulted this permitted credited source; the Artist identity and country of origin remained unresolved.';
 e.artistIdentitySha256=null;e.claimedOriginIso2=null;
 e.originalFactualNote=noteText;e.noteTextSha256=sha(noteText);
 // Synthetic tuple digest only. The trusted host must obtain the actual
 // Note tuple SHA from private signed SQL custody, not calculate trust here.
 e.noteSha256=sha(JSON.stringify(['synthetic-unresolved-note-tuple',noteText]));
 c.role='unresolved';c.disposition='unknown';c.originIso2=null;
 c.rationale='Consulted original credit evidence does not support assigning a person or an origin country.';
 s.role='unresolved';s.artistIdentitySha256=null;
 f.packetText=JSON.stringify(f.packet);f.packetSha256=sha(f.packetText);
 Object.assign(f.reviewReceipt,{disposition:'unknown',originIso2:null});
 Object.assign(f.privateReadback.reviews[0],{
  creditRole:'unresolved',artistIdentitySha256:null,disposition:'unknown',originIso2:null
 });
 Object.assign(f.privateReadback.notes[0],{
  creditRole:'unresolved',artistIdentitySha256:null,claimedOriginIso2:null,
  originalNote:noteText,noteSha256:e.noteSha256
 });
 const a=validateG3ArtistOriginPacketV1(f);
 assert.equal(a.credits[0].role,'unresolved');
 assert.equal(a.credits[0].disposition,'unknown');
 assert.equal(a.credits[0].originIso2,null);
 assert.equal(a.evidence[0].claimedOriginIso2,null);
 assert.equal(a.originPolicy,'informational_non_blocking');
 const x=matchG3ArtistOriginPrivateSqlReadbackV1(f);
 assert.equal(x.providedSqlReadbackMatched,true);
 assert.equal(x.sourceRightsVerifiedByThisFunction,false);
 assert.equal(x.stewardJwtAuthenticatedByThisFunction,false);
 assert.equal(x.sqlMutationPerformed,false);
});
test('SQL-compatible unknown country can have a known credited Artist without assigning an ISO2',()=>{
 const f=signedSqlReadbackFixture();
 const e=f.packet.credits[0].evidence[0];
 const noteText='The original source was consulted, but it does not establish the identified Artist country of origin.';
 e.claimedOriginIso2=null;e.originalFactualNote=noteText;
 e.noteTextSha256=sha(noteText);
 e.noteSha256=sha(JSON.stringify(['synthetic-unknown-country-tuple',noteText]));
 f.packet.credits[0].disposition='unknown';f.packet.credits[0].originIso2=null;
 f.packet.credits[0].rationale='Identity remains separately credited but consulted sources did not support a country assignment.';
 f.packetText=JSON.stringify(f.packet);f.packetSha256=sha(f.packetText);
 Object.assign(f.reviewReceipt,{disposition:'unknown',originIso2:null});
 Object.assign(f.privateReadback.reviews[0],{disposition:'unknown',originIso2:null});
 Object.assign(f.privateReadback.notes[0],{
  claimedOriginIso2:null,originalNote:noteText,noteSha256:e.noteSha256
 });
 assert.equal(matchG3ArtistOriginPrivateSqlReadbackV1(f).providedSqlReadbackMatched,true);
});
test('null country is not an implicit origin and cannot support or manufacture a conflicting result',()=>{
 for(const disposition of ['supported','conflicted']){
  const f=mutate(p=>{
   const c=p.credits[0];
   c.disposition=disposition;
   if(disposition==='conflicted')c.originIso2=null;
   c.evidence[0].claimedOriginIso2=null;
  });
  assert.throws(()=>validateG3ArtistOriginPacketV1(f),
   /CONTRADICTORY_SUPPORT|UNPROVEN_CONFLICT/);
 }
 const unresolved=mutate((p,f)=>{
  const c=p.credits[0],s=f.caseSnapshot.creditSubjects[0];
  s.role='unresolved';s.artistIdentitySha256=null;
  c.role='unresolved';c.disposition='unknown';c.originIso2=null;
  c.evidence[0].artistIdentitySha256=null;
  // An unresolved person cannot be assigned a country even by a source Note.
  c.evidence[0].claimedOriginIso2='KE';
 });
 assert.throws(()=>validateG3ArtistOriginPacketV1(unresolved),/AMBIGUOUS_ARTIST/);
});
test('nonmanual worker consultation is not admitted by existing signed steward SQL Note writer',()=>{
 const f=signedSqlReadbackFixture();
 f.packet.credits[0].evidence[0].consultationMethod='authorized_worker_consultation';
 f.privateReadback.notes[0].consultationMethod='authorized_worker_consultation';
 f.packetText=JSON.stringify(f.packet);f.packetSha256=sha(f.packetText);
 // The general packet permits this research provenance, but migration 317
 // restricts SQL original Note submissions to actual manual consultations.
 assert.equal(validateG3ArtistOriginPacketV1(f).credits.length,2);
 assert.throws(()=>matchG3ArtistOriginPrivateSqlReadbackV1(f),
  /SQL_CONSULTATION_METHOD_UNSUPPORTED/);
});

test('signed SQL disallows null identities on identified credits and identity digests on unresolved credits',()=>{
 const leadUnknownIdentity=fixture();
 leadUnknownIdentity.caseSnapshot.creditSubjects[0].artistIdentitySha256=null;
 assert.throws(()=>validateG3ArtistOriginPacketV1(leadUnknownIdentity),/CREDIT_SCOPE/);
 const unresolvedKnownIdentity=mutate(p=>{
  p.credits[0].role='unresolved';p.credits[0].disposition='unknown';
  p.credits[0].originIso2=null;p.credits[0].evidence=[];
 });
 unresolvedKnownIdentity.caseSnapshot.creditSubjects[0].role='unresolved';
 assert.throws(()=>validateG3ArtistOriginPacketV1(unresolvedKnownIdentity),/CREDIT_SCOPE/);
 unresolvedKnownIdentity.caseSnapshot.creditSubjects[0].artistIdentitySha256=null;
 assert.equal(validateG3ArtistOriginPacketV1(unresolvedKnownIdentity).credits[0].disposition,'unknown');
});
function conflictedSignedSqlReadbackFixture(sameHost){
 const f=signedSqlReadbackFixture(),c=f.packet.credits[0],e=c.evidence[0];
 const originalFactualNote='A second personally consulted source conflicts about the same independently verified Artist origin.';
 const e2={...e,evidenceId:'88888888-8888-4888-8888-888888888888',
  sourceLocator:sameHost?'https://musicbrainz.org/artist/222222':'https://www.wikidata.org/wiki/Q999',
  sourcePayloadSha256:'b'.repeat(64),lineageKey:'independent-second-host-lineage',
  claimedOriginIso2:'CA',originalFactualNote,
  noteSha256:sha(JSON.stringify(['synthetic-second-original-tuple',originalFactualNote])),
  noteTextSha256:sha(originalFactualNote)};
 c.disposition='conflicted';c.originIso2=null;c.evidence=[e,e2];
 f.packetText=JSON.stringify(f.packet);f.packetSha256=sha(f.packetText);
 Object.assign(f.reviewReceipt,{disposition:'conflicted',originIso2:null});
 Object.assign(f.privateReadback.reviews[0],{
  disposition:'conflicted',originIso2:null,noteIds:[e.evidenceId,e2.evidenceId]
 });
 f.privateReadback.notes.push({...f.privateReadback.notes[0],
  noteId:e2.evidenceId,sourceLocator:e2.sourceLocator,
  sourcePayloadSha256:e2.sourcePayloadSha256,
  claimedOriginIso2:'CA',originalNote:e2.originalFactualNote,
  noteSha256:e2.noteSha256});
 return f;
}
test('two different lineage IDs from the same source host do not qualify a signed SQL conflict',()=>{
 const f=conflictedSignedSqlReadbackFixture(true);
 assert.equal(validateG3ArtistOriginPacketV1(f).credits[0].disposition,'conflicted');
 assert.throws(()=>matchG3ArtistOriginPrivateSqlReadbackV1(f),
  /SQL_CONFLICT_SOURCE_HOSTS_REQUIRED/);
});
test('distinct consulted hosts and country claims can match a provided per-credit SQL conflict readback',()=>{
 const f=conflictedSignedSqlReadbackFixture(false);
 const match=matchG3ArtistOriginPrivateSqlReadbackV1(f);
 assert.equal(match.providedSqlReadbackMatched,true);
 assert.deepEqual([...match.noteIds].sort(),
  ['66666666-6666-4666-8666-666666666666','88888888-8888-4888-8888-888888888888']);
 assert.equal(match.stewardJwtAuthenticatedByThisFunction,false);
 assert.equal(match.sourceRightsVerifiedByThisFunction,false);
 assert.equal(match.sqlMutationPerformed,false);
});

test('signed SQL Note URL grammar rejects research-acceptable paths that the Note writer denies',()=>{
 const writerInvalid=[
  'https://musicbrainz.org/artist/abc+def',
  'https://musicbrainz.org/artist/abc&def',
  'https://musicbrainz.org/artist/abc%2fdef',
  'https://musicbrainz.org/artist/abc%5cdef',
  'https://musicbrainz.org/artist/abc%25def',
  'https://musicbrainz.org/artist/abc%00def',
  'https://musicbrainz.home/artist/abc',
  'https://2musicbrainz.org/artist/abc',
  'https://a..musicbrainz.org/artist/abc',
  'https://-musicbrainz.org/artist/abc',
  'https://musicbrainz.org./artist/abc',
 ];
 for(const sourceLocator of writerInvalid){
  const f=signedSqlReadbackFixture();
  f.packet.credits[0].evidence[0].sourceLocator=sourceLocator;
  f.privateReadback.notes[0].sourceLocator=sourceLocator;
  f.packetText=JSON.stringify(f.packet);f.packetSha256=sha(f.packetText);
  // The broader research packet intentionally accepts ordinary HTTPS
  // locators. The signed SQL Note writer accepts a narrower URI grammar.
  assert.equal(validateG3ArtistOriginPacketV1(f).credits[0].disposition,'supported',
   'research provenance URL: '+sourceLocator);
  assert.throws(()=>matchG3ArtistOriginPrivateSqlReadbackV1(f),
   /SQL_SOURCE_LOCATOR_NOT_ADMISSIBLE/,
   'SQL Note writer must reject: '+sourceLocator);
 }
 const f=signedSqlReadbackFixture();
 assert.equal(matchG3ArtistOriginPrivateSqlReadbackV1(f).providedSqlReadbackMatched,true);
});
