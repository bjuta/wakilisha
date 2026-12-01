import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readG3SelectedPrimariesV1,runG3SelectedPrimaryTickV1} from '../registry/agents/mizizi/runtime/charts2-g3-selected-tick-v1.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
const receiptId=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444','55555555-5555-4555-8555-555555555555'];
const sources=['apple_ke','audiomack_ke','mdundo_ke','shazam_ke','youtube_ke'];
const depths=[100,100,100,200,100];
const source=i=>({source_key:sources[i],receipt_id:receiptId[i],original_sha256:String(i).repeat(64),observed_depth:depths[i]});
const pos=(i,rank)=>({source_key:sources[i],receipt_id:receiptId[i],original_sha256:String(i).repeat(64),rank});
const canonical='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const caseId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',workspaceId='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const jobId='dddddddd-dddd-4ddd-8ddd-dddddddddddd',commandReceiptId='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
function fixture(){
 const primaries=Array.from({length:100},(_,i)=>i===0?{
   slot:1,identity_type:'canonical_track',identity_key:canonical,track_id:canonical,
   score_units:10000,source_count:1,positions:[pos(0,1)],qualified_existing:true,research_required:false,
 }:{slot:i+1,identity_type:'hypothesis',identity_key:'observed-'+i,
   score_units:10000-i,source_count:1,positions:[pos(0,i+1)],qualified_existing:false,research_required:true});
 const reserves=Array.from({length:25},(_,i)=>({slot:i+101,identity_type:'hypothesis',identity_key:'reserve-'+i,
   score_units:1000-i,source_count:1,positions:[pos(1,i+1)],qualified_existing:false,research_required:true}));
 const m={contract:'charts2-research-shortlist/v1',algorithm_version:'weighted-case-groups-chart-size-v2',
   chart_program_id:'top100',chart_length:100,reserve_allowance:25,reserve_rule:'ceil(chart_length/4)',
   input_sha256:'a'.repeat(64),methodology_version:'consumption_led_cultural_presence_v1',
   scoring_policy_version:'charts2-private-ordinal-v1',sources:sources.map((_,i)=>source(i)),primaries,reserves};
 return {manifestJsonText:JSON.stringify(m),membershipSha256:sha(JSON.stringify(m)),m};
}
const receipt={caseId,workspaceId,resourceId:caseId,jobId,commandReceiptId,caseRevision:2,jobStatus:'queued'};
const binding=()=>({caseId,workspaceId,expectedRevision:2,admissionInputSha256:'a'.repeat(64),
 caseState:'in_progress',currentStage:'research',initialDisposition:'research',positions:[pos(0,2)]});
function controller(overrides={}){const f=fixture(),calls=[];
 const input={...f,slot:2,receipt,readCaseBinding:async()=>{calls.push('read');return binding();},
 preflight:async()=>{calls.push('preflight');return true;},
 checkpoint:async e=>{calls.push('checkpoint:'+e.stage);return true;},
 runExistingWorker:async()=>{calls.push('worker');return {contract:'mizizi.research_worker_cycle.v1',
  recovered:0,claimed:1,succeeded:1,failed:0};},...overrides};
 return {input,calls};
}
test('G1 selected primary set excludes qualified canonical and all reserves, has no Registry writes',()=>{
 const f=fixture(),plan=readG3SelectedPrimariesV1(f.manifestJsonText,f.membershipSha256);
 assert.equal(plan.primaryCount,100);assert.equal(plan.alreadyCanonicalCount,1);
 assert.equal(plan.unresolvedPrimaryCount,99);assert.equal(plan.reserveCount,25);
 assert.deepEqual(plan.primaries.map(x=>x.slot),Array.from({length:99},(_,i)=>i+2));
 assert.equal('canonicalTrackId' in plan.primaries[0],false);
});
test('denies changed shortlist bytes and foreign source identities before any callbacks',async()=>{
 const f=fixture();assert.throws(()=>readG3SelectedPrimariesV1(f.manifestJsonText+' ',f.membershipSha256),/MANIFEST_DIGEST_DENIED/);
 const m=structuredClone(f.m);m.primaries[1].positions[0].receipt_id=receiptId[2];
 assert.throws(()=>readG3SelectedPrimariesV1(JSON.stringify(m),sha(JSON.stringify(m))),/POSITION_SCOPE_DENIED/);
 const {input,calls}=controller({membershipSha256:'f'.repeat(64)});
 await assert.rejects(runG3SelectedPrimaryTickV1(input),/MANIFEST_DIGEST_DENIED/);
 assert.deepEqual(calls,[]);
});
test('denies reserve, canonical and arbitrary slot without reading or charging',async()=>{
 for(const slot of [1,101,126,-1]){
  const {input,calls}=controller({slot});
  await assert.rejects(runG3SelectedPrimaryTickV1(input),/DENIED/);
  assert.deepEqual(calls,[]);
 }
});
test('denies wrong case, tampered positions, invalid revision, and fake job receipt',async()=>{
 for(const patch of [{positions:[pos(1,2)]},{admissionInputSha256:'b'.repeat(64)},
   {caseState:'held'},{expectedRevision:3},{initialDisposition:'blocked'}]){
   const {input,calls}=controller({readCaseBinding:async()=>({...binding(),...patch})});
   await assert.rejects(runG3SelectedPrimaryTickV1(input),/CASE_MEMBERSHIP_DENIED/);
   assert.equal(calls.includes('worker'),false);
 }
 for(const receiptPatch of [{jobStatus:'succeeded'},{caseRevision:1},{resourceId:jobId}]){
  const {input,calls}=controller({receipt:{...receipt,...receiptPatch}});
  await assert.rejects(runG3SelectedPrimaryTickV1(input),/TICK_SCOPE_DENIED/);
  assert.deepEqual(calls,[]);
 }
});
test('preflight and durable before checkpoint can veto without worker or later effects',async()=>{
 let called=0;
 const a=controller({preflight:async()=>false,runExistingWorker:async()=>{called++;}});
 await assert.rejects(runG3SelectedPrimaryTickV1(a.input),/INDEPENDENT_WORKER_PREFLIGHT_DENIED/);
 assert.equal(called,0);
 const b=controller({checkpoint:async e=>e.stage!=='before_worker',runExistingWorker:async()=>{called++;}});
 await assert.rejects(runG3SelectedPrimaryTickV1(b.input),/CHECKPOINT_BEFORE_WORKER_UNCONFIRMED/);
 assert.equal(called,0);
});
test('executes one exact existing job, then checkpoints without automatically dispatching the next case',async()=>{
 const x=controller(),done=await runG3SelectedPrimaryTickV1(x.input);
 assert.equal(done.disposition,'completed');assert.equal(done.slot,2);
 assert.deepEqual(x.calls,['read','preflight','checkpoint:before_worker','worker','checkpoint:after_worker']);
});
test('failed/yielded/not-claimed result stops after one tick, never auto-retries or promotes reserves',async()=>{
 for(const [cycle,expected] of [[{claimed:1,succeeded:0,failed:1},'failed'],
  [{claimed:1,succeeded:0,failed:0,continued:1},'yielded'],
  [{claimed:0,succeeded:0,failed:0},'not_claimed']]){
  let called=0;const x=controller({runExistingWorker:async()=>{called++;return {contract:'mizizi.research_worker_cycle.v1',recovered:0,...cycle};}});
  const r=await runG3SelectedPrimaryTickV1(x.input);assert.equal(r.disposition,expected);assert.equal(called,1);
 }
});
test('rejects ambiguous worker result and after-work checkpoint uncertainty without another attempt',async()=>{
 let called=0;const a=controller({runExistingWorker:async()=>{called++;return {contract:'mizizi.research_worker_cycle.v1',claimed:1,succeeded:1,failed:1};}});
 await assert.rejects(runG3SelectedPrimaryTickV1(a.input),/WORKER_RESULT_AMBIGUOUS/);assert.equal(called,1);
 const b=controller({checkpoint:async e=>e.stage==='before_worker',runExistingWorker:async()=>{called++;return {contract:'mizizi.research_worker_cycle.v1',recovered:0,claimed:1,succeeded:1,failed:0};}});
 await assert.rejects(runG3SelectedPrimaryTickV1(b.input),/CHECKPOINT_AFTER_WORKER_UNCONFIRMED/);assert.equal(called,2);
});
