/**
 * G3: one exact already-authorized G1 primary, using the existing G2 worker.
 * This is NOT an admission service, queue, grant issuer, provider client,
 * Registry writer, or automatic retry loop. The private SQL G1/G2 gateways
 * remain the authoritative membership, lease, policy and finance checks.
 * A return/checkpoint failure is an ambiguous STOP, not replay permission.
 */
import {createHash} from 'node:crypto';

export const CHARTS2_G3_SELECTED_TICK_CONTRACT = 'charts2.g3.selected_tick.v1';
const SHA = /^[a-f0-9]{64}$/;
const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const DEPTHS = Object.freeze({apple_ke:100,audiomack_ke:100,mdundo_ke:100,shazam_ke:200,youtube_ke:100});
const fail = code => {throw new Error('CHARTS2_G3_'+code);};
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const digest = value => createHash('sha256').update(value,'utf8').digest('hex');
const coordinateKey = row => [row.source_key,row.receipt_id,row.rank,row.original_sha256].join(':');
const int = (n,min,max) => Number.isSafeInteger(n) && n>=min && n<=max;

/**
 * Verify *the original serialized, immutable SQL-confirmed* G1 manifest.
 * The returned cases are research hypotheses, never canonical Track proposals.
 * Source coordinates only identify the G1 investigation scope; they do not
 * establish cross-provider same-recording equivalence.
 */
export function readG3SelectedPrimariesV1(manifestJsonText,membershipSha256) {
  if(typeof manifestJsonText!=='string'||manifestJsonText.length<100||
     manifestJsonText.length>400000||!SHA.test(membershipSha256)||
     digest(manifestJsonText)!==membershipSha256)fail('MANIFEST_DIGEST_DENIED');
  let m;
  try {m=JSON.parse(manifestJsonText);}catch{fail('MANIFEST_JSON_DENIED');}
  if(!isObject(m)||m.contract!=='charts2-research-shortlist/v1'||
     m.algorithm_version!=='weighted-case-groups-chart-size-v2'||
     m.chart_program_id!=='top100'||m.chart_length!==100||
     m.reserve_allowance!==25||m.reserve_rule!=='ceil(chart_length/4)'||
     !SHA.test(m.input_sha256)||
     !Array.isArray(m.sources)||m.sources.length!==5||
     !Array.isArray(m.primaries)||m.primaries.length!==100||
     !Array.isArray(m.reserves)||m.reserves.length>25)fail('MANIFEST_SCOPE_DENIED');
  const sources=new Map();
  for(const s of m.sources){
    if(!isObject(s)||!Object.hasOwn(DEPTHS,s.source_key)||sources.has(s.source_key)||
       s.observed_depth!==DEPTHS[s.source_key]||!UUID.test(s.receipt_id)||
       !SHA.test(s.original_sha256))fail('SOURCE_SCOPE_DENIED');
    sources.set(s.source_key,s);
  }
  const usedSlots=new Set(),usedIdentities=new Set(),usedPositions=new Set();
  const primaries=[];
  for(const [index,slot] of [...m.primaries,...m.reserves].entries()){
    if(!isObject(slot)||slot.slot!==index+1||usedSlots.has(slot.slot)||
       !['hypothesis','canonical_track'].includes(slot.identity_type)||
       typeof slot.identity_key!=='string'||slot.identity_key.length===0||
       usedIdentities.has(slot.identity_type+':'+slot.identity_key)||
       !int(slot.score_units,1,999999999)||
       !Array.isArray(slot.positions)||!int(slot.source_count,1,5)||
       slot.positions.length!==slot.source_count)fail('MEMBER_SHAPE_DENIED');
    if(slot.identity_type==='canonical_track'&&
       (index>=100||slot.research_required!==false||slot.qualified_existing!==true||
        !UUID.test(slot.track_id)||slot.track_id!==slot.identity_key))
      fail('CANONICAL_SLOT_DENIED');
    if(slot.identity_type==='hypothesis'&&
       (slot.research_required!==true||slot.qualified_existing!==false||
        Object.hasOwn(slot,'track_id')))fail('HYPOTHESIS_SLOT_DENIED');
    usedSlots.add(slot.slot);
    usedIdentities.add(slot.identity_type+':'+slot.identity_key);
    const memberSources=new Set();
    for(const row of slot.positions){
      const s=isObject(row)&&sources.get(row.source_key),key=isObject(row)&&coordinateKey(row);
      if(!s||!UUID.test(row.receipt_id)||!SHA.test(row.original_sha256)||
         row.receipt_id!==s.receipt_id||row.original_sha256!==s.original_sha256||
         !int(row.rank,1,s.observed_depth)||memberSources.has(row.source_key)||
         usedPositions.has(key))fail('POSITION_SCOPE_DENIED');
      memberSources.add(row.source_key);usedPositions.add(key);
    }
    if(index<100&&slot.identity_type==='hypothesis')primaries.push(Object.freeze({
      slot:slot.slot,identityKey:slot.identity_key,
      positions:Object.freeze(slot.positions.map(p=>Object.freeze({
        source_key:p.source_key,receipt_id:p.receipt_id,
        original_sha256:p.original_sha256,rank:p.rank,
      }))),
    }));
  }
  return Object.freeze({contract:'charts2.g3.selected_primaries.v1',
    inputSha256:m.input_sha256,membershipSha256,
    primaryCount:100,alreadyCanonicalCount:100-primaries.length,
    unresolvedPrimaryCount:primaries.length,reserveCount:m.reserves.length,
    primaries:Object.freeze(primaries)});
}

/**
 * Only one exact job per call. readCaseBinding must use a trusted read-only
 * current-case/candidate-positions query; the G2 SQL worker independently
 * rechecks membership and current lease/grant before any source call.
 * runExistingWorker must be the existing exact G2 worker, NEVER a generic
 * claim-all runner. checkpoint must durably acknowledge both boundaries.
 */
export async function runG3SelectedPrimaryTickV1({
  manifestJsonText,membershipSha256,slot,receipt,
  readCaseBinding,preflight,runExistingWorker,checkpoint,
}={}){
  const manifest=readG3SelectedPrimariesV1(manifestJsonText,membershipSha256);
  if(!int(slot,1,100)||!isObject(receipt)||
     ![receipt.caseId,receipt.workspaceId,receipt.resourceId,receipt.jobId,
       receipt.commandReceiptId].every(x=>typeof x==='string'&&UUID.test(x))||
     receipt.resourceId!==receipt.caseId||
     !int(receipt.caseRevision,2,2147483647)||
     !['queued','retry_wait'].includes(receipt.jobStatus)||
     typeof readCaseBinding!=='function'||typeof preflight!=='function'||
     typeof runExistingWorker!=='function'||typeof checkpoint!=='function')
    fail('TICK_SCOPE_DENIED');
  const member=manifest.primaries.find(p=>p.slot===slot);
  if(!member)fail('UNSELECTED_OR_CANONICAL_SLOT_DENIED');
  const binding=await readCaseBinding(receipt.caseId,receipt.workspaceId);
  if(!isObject(binding)||binding.caseId!==receipt.caseId||
     binding.workspaceId!==receipt.workspaceId||
     binding.expectedRevision!==receipt.caseRevision||
     binding.admissionInputSha256!==manifest.inputSha256||
     binding.caseState!=='in_progress'||binding.currentStage!=='research'||
     binding.initialDisposition!=='research'||!Array.isArray(binding.positions)||
     binding.positions.length!==member.positions.length||
     binding.positions.some((p,i)=>!isObject(p)||
       coordinateKey(p)!==coordinateKey(member.positions[i])))
    fail('CASE_MEMBERSHIP_DENIED');
  const authority={contract:CHARTS2_G3_SELECTED_TICK_CONTRACT,
    membershipSha256:manifest.membershipSha256,inputSha256:manifest.inputSha256,
    slot,caseId:receipt.caseId,jobId:receipt.jobId,
    positionsSha256:digest(JSON.stringify(member.positions))};
  if(await preflight(Object.freeze({...authority,receipt}))!==true)
    fail('INDEPENDENT_WORKER_PREFLIGHT_DENIED');
  // No new grant, job, source cost or Registry writer is issued here.
  if(await checkpoint(Object.freeze({stage:'before_worker',...authority}))!==true)
    fail('CHECKPOINT_BEFORE_WORKER_UNCONFIRMED');
  const cycle=await runExistingWorker(receipt);
  const continued=cycle?.continued??0;
  if(!isObject(cycle)||cycle.contract!=='mizizi.research_worker_cycle.v1'||
     ![cycle.recovered,cycle.claimed,cycle.succeeded,cycle.failed,continued].every(n=>int(n,0,1))||
     cycle.claimed!==cycle.succeeded+cycle.failed+continued)
    fail('WORKER_RESULT_AMBIGUOUS');
  const disposition=cycle.succeeded===1?'completed':cycle.failed===1?'failed':
    continued===1?'yielded':'not_claimed';
  if(await checkpoint(Object.freeze({stage:'after_worker',...authority,
       disposition,recovered:cycle.recovered,claimed:cycle.claimed,
       succeeded:cycle.succeeded,failed:cycle.failed,continued}))!==true)
    fail('CHECKPOINT_AFTER_WORKER_UNCONFIRMED');
  return Object.freeze({...authority,disposition});
}
