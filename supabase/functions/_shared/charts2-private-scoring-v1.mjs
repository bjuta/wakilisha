import {MDUndo_ENDPOINT,MDUndo_MODE,MDUndo_PARSER} from './charts2-mdundo-page-upload.mjs';
// Charts 2.0 Phase 2, Take 1 — private-only deterministic ordinal scoring.
// Pure, read-only kernel. Caller must supply server-read immutable receipts and
// Registry/MIZIZI provider bindings; browser claims are never identity authority.
// No Registry writes, editions, score persistence, publishing or schedule.
import {listCharts2SourceContracts} from './charts2-original-candidate.mjs';
import {YOUTUBE_EXPORT_ENDPOINT,YOUTUBE_EXPORT_MODE,YOUTUBE_EXPORT_PERIOD_AUTHORITY,
  YOUTUBE_EXPORT_PARSER_VERSION} from './charts2-youtube-official-export.mjs';

export const CHARTS2_PRIVATE_METHODOLOGY_V1 = Object.freeze({
  version: 'consumption_led_cultural_presence_v1',
  scoring_policy_version: 'charts2-private-ordinal-v1',
  score_unit_denominator: 200,
  sources: Object.freeze({
    youtube_ke: Object.freeze({provider_key:'youtube',weight_points:30,method:'POST'}),
    mdundo_ke: Object.freeze({provider_key:'mdundo',weight_points:25,method:'GET'}),
    apple_ke: Object.freeze({provider_key:'apple_music',weight_points:20,method:'GET'}),
    audiomack_ke: Object.freeze({provider_key:'audiomack',weight_points:15,method:'GET'}),
    shazam_ke: Object.freeze({provider_key:'shazam',weight_points:10,method:'GET'}),
  }),
  tie_break: 'score_units_desc_then_canonical_track_uuid_asc',
});
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA=/^[a-f0-9]{64}$/;
const SOURCE_CONTRACTS = new Map(
  listCharts2SourceContracts().map(s=>[s.source_key,s])
);
const SOURCE_KEYS=Object.keys(CHARTS2_PRIVATE_METHODOLOGY_V1.sources).sort();
// Existing Registry accepts manual evidence, ISRC claims and title-based matches.
// Charts 2.0 deliberately credits only an explicitly broker-reviewed manual
// provider link with immutable original receipt provenance.
const ALLOWED_MATCH_METHODS=new Set(['manual']);
function fail(code){throw new Error(code);}
function validDate(v){return typeof v==='string' && Number.isFinite(Date.parse(v));}
function positiveInteger(v){return Number.isSafeInteger(v)&&v>=1;}
function labelSource(s){
  const contract=SOURCE_CONTRACTS.get(s);
  const policy=CHARTS2_PRIVATE_METHODOLOGY_V1.sources[s];
  if(!contract || !policy || !positiveInteger(contract.depth) ||
     (contract.depth!==100&&contract.depth!==200))fail('charts2_scoring_contract_invalid');
  return {contract,policy};
}
function scoreUnits(weight,depth,rank){
  // LCM(100,200)=200; all arithmetic is exact safe integers, never floats.
  if(!Number.isInteger(weight)||!positiveInteger(depth)||
     !positiveInteger(rank)||rank>depth||200%depth!==0)
    fail('charts2_scoring_rank_invalid');
  return weight*(200/depth)*(depth-rank+1);
}
function displayPoints(units){
  const whole=Math.floor(units/200);
  const decimals=String((units%200)/2).padStart(2,'0');
  return whole+'.'+decimals;
}
function readReceipt(receipt){
  if(!receipt || typeof receipt!=='object' || Array.isArray(receipt))
    fail('charts2_scoring_receipt_invalid');
  const {contract,policy}=labelSource(receipt.source_key);
  const officialExport=receipt.capture_mode===YOUTUBE_EXPORT_MODE;
  const mdundoUpload=receipt.capture_mode===MDUndo_MODE;
  // The upload is a separately verified, first-party Mdundo receipt.
  if(mdundoUpload && (receipt.source_key!=='mdundo_ke' ||
      receipt.source_endpoint!==MDUndo_ENDPOINT ||
      receipt.parser_version!==MDUndo_PARSER ||
      receipt.original_content_type!=='text/html' ||
      receipt.native_period_authority!=='unknown' ||
      !positiveInteger(receipt.method_revision) ||
      !Number.isInteger(receipt.observed_depth) ||
      receipt.observed_depth<98 || receipt.observed_depth>100))
    fail('charts2_scoring_mdundo_upload_unqualified');
  if(officialExport){
    const ending=receipt.provider_week_ending_date;
    const end=typeof ending==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(ending)
      ? Date.parse(ending+'T00:00:00Z'):NaN;
    if(receipt.source_key!=='youtube_ke'||
       receipt.source_endpoint!==YOUTUBE_EXPORT_ENDPOINT||receipt.method_revision!==null||
       receipt.original_content_type!=='text/csv'||receipt.parser_version!==YOUTUBE_EXPORT_PARSER_VERSION||
       receipt.native_period_authority!==YOUTUBE_EXPORT_PERIOD_AUTHORITY||
       receipt.provider_updated_at!=null||receipt.observed_depth!==100||
       !Number.isFinite(end)||new Date(end).toISOString().slice(0,10)!==ending||
       new Date(end).getUTCDay()!==4||!validDate(receipt.observed_at)||
       Date.parse(receipt.observed_at)<end+86400000)
      fail('charts2_scoring_youtube_export_unqualified');
  }else if(receipt.native_period_authority===YOUTUBE_EXPORT_PERIOD_AUTHORITY)
    fail('charts2_scoring_youtube_export_unqualified');
  if(receipt.receipt_schema!=='charts2-original-receipt/v1' ||
     !UUID.test(receipt.id) ||
     receipt.market!=='KE'||
     (!officialExport&&(receipt.source_endpoint!==contract.first_party_endpoint||
       (!mdundoUpload&&receipt.capture_mode!=='service_original')||!positiveInteger(receipt.method_revision)))||
     receipt.original_bucket!=='charts2-evidence-private-v1'||
     !SHA.test(receipt.original_sha256)||
     !positiveInteger(receipt.original_byte_length)||
     !validDate(receipt.observed_at)||!validDate(receipt.original_verified_at)||
     Date.parse(receipt.original_verified_at)<Date.parse(receipt.observed_at)||
     receipt.candidate_only!==true||receipt.can_score!==false||
     receipt.can_publish!==false||
     receipt.expected_depth!==contract.depth ||
     !Array.isArray(receipt.observations) ||
     !positiveInteger(receipt.observed_depth) ||
     receipt.observed_depth!==receipt.observations.length ||
     receipt.observed_depth>contract.depth ||
     (receipt.observed_depth===contract.depth
       ? receipt.observed_status!=='succeeded'
       : receipt.observed_status!=='partial_depth'))
    fail('charts2_scoring_unqualified_receipt');
  if(receipt.source_key==='youtube_ke'&&!officialExport) {
    if(receipt.native_period_authority!=='provider_declared_end_date'||
       !/^\d{4}-\d{2}-\d{2}$/.test(receipt.provider_week_ending_date??''))
      fail('charts2_scoring_youtube_period_unqualified');
  } else if(receipt.native_period_authority==='provider_declared_end_date' &&
            !validDate(receipt.provider_week_ending_date))
    fail('charts2_scoring_provider_period_invalid');
  const ext=officialExport?'.csv':receipt.source_key==='youtube_ke'?'.json':
    receipt.source_key==='shazam_ke'?'.csv':'.html';
  const key=receipt.source_key+'/'+receipt.original_sha256.slice(0,2)+'/'+
    receipt.original_sha256+ext;
  if(receipt.original_object_key!==key)
    fail('charts2_scoring_original_key_mismatch');
  const byRank=new Map(),exportIds=new Set();
  let previousViews=Infinity;
  for(const o of receipt.observations){
    if(!o||typeof o!=='object'||!positiveInteger(o.rank)||
       o.rank>contract.depth||byRank.has(o.rank)||
       typeof o.title!=='string'||!o.title.trim()||
       (o.provider_track_id!=null &&
         (typeof o.provider_track_id!=='string'||!o.provider_track_id.trim())))
      fail('charts2_scoring_observation_unqualified');
    if(mdundoUpload && (typeof o.title!=='string'||!o.title.trim()||
        typeof o.artist!=='string'||!o.artist.trim()))
      fail('charts2_scoring_mdundo_upload_rows_unqualified');
    if(officialExport){
      if(o.rank!==byRank.size+1||typeof o.provider_track_id!=='string'||
         !/^[A-Za-z0-9_-]{11}$/.test(o.provider_track_id)||exportIds.has(o.provider_track_id)||
         o.provider_url!=='https://www.youtube.com/watch?v='+o.provider_track_id||
         typeof o.artist!=='string'||!o.artist.trim()||o.artist.length>500||
         o.title.length>500||/[\u0000-\u001f\u007f]/.test(o.title+o.artist)||
         !Number.isSafeInteger(o.view_count)||o.view_count<0||o.view_count>999999999999999||
         o.view_count>previousViews)fail('charts2_scoring_youtube_export_rows_unqualified');
      exportIds.add(o.provider_track_id);previousViews=o.view_count;
    }
    byRank.set(o.rank,o);
  }
  for(let n=1;n<=receipt.observed_depth;n++)
    if(!byRank.has(n))fail('charts2_scoring_rank_gap');
  return {receipt,policy,contract,ordered:[...byRank.values()].sort((a,b)=>a.rank-b.rank)};
}
function receiptCoverage({receipt,contract,policy}){
  return {
    source_key:receipt.source_key,receipt_id:receipt.id,source_weight_points:policy.weight_points,
    expected_depth:contract.depth,observed_depth:receipt.observed_depth,
    observed_status:receipt.observed_status,observed_at:receipt.observed_at,
    provider_updated_at:receipt.provider_updated_at??null,
    provider_week_ending_date:receipt.provider_week_ending_date??null,
    native_period_authority:receipt.native_period_authority??'unknown',
    original_sha256:receipt.original_sha256,
  };
}
function indexAuthoritativeLinks(links){
  if(!Array.isArray(links))fail('charts2_scoring_registry_links_invalid');
  const index=new Map();
  for(const link of links){
    if(!link||typeof link!=='object')fail('charts2_scoring_registry_link_invalid');
    // This is an allowlist of strong, reviewed Registry evidence. Existing
    // exact_title_artist/fuzzy links do not pass; never infer from title.
    if(link.match_status!=='matched' ||
       !ALLOWED_MATCH_METHODS.has(link.match_method))continue;
    if(!UUID.test(link.id)||!UUID.test(link.track_id)||
       link.track_status!=='active' ||
       typeof link.provider_track_id!=='string'||!link.provider_track_id.trim() ||
       typeof link.provider_key!=='string')
      fail('charts2_scoring_registry_link_unqualified');
    const key=link.provider_key+'\0'+link.provider_track_id;
    const bucket=index.get(key)??[];
    if(!bucket.some(b=>b.id===link.id))bucket.push(link);
    index.set(key,bucket);
  }
  return index;
}
// Version the identity policy, not the approved weights or rank arithmetic.
export const CHARTS2_DETERMINATION_SCORING_POLICY_V2 =
  'charts2-private-ordinal-determination-v2';
export const CHARTS2_DETERMINATION_SNAPSHOT_V1 =
  'charts2-recording-determination-snapshot/v1';

function receiptSet(receipts){
  if(!Array.isArray(receipts)||receipts.length!==SOURCE_KEYS.length)
    fail('charts2_scoring_receipt_set_incomplete');
  const perSource=new Map();
  for(const receipt of receipts){
    if(perSource.has(receipt?.source_key))
      fail('charts2_scoring_duplicate_source_receipt');
    const value=readReceipt(receipt);
    perSource.set(receipt.source_key,value);
  }
  if(SOURCE_KEYS.some(s=>!perSource.has(s)))
    fail('charts2_scoring_receipt_set_incomplete');
  return perSource;
}

// A single arithmetic/ranking path for both identity policies.
function scoreResolvedReceipts(perSource,resolve,determination){
  const scores=new Map(),unresolved=[],conflicts=[],excluded=[],coverage=[];
  const seenRecordingBySource=new Map();
  for(const source_key of SOURCE_KEYS){
    const {receipt,contract,policy,ordered}=perSource.get(source_key);
    coverage.push(receiptCoverage({receipt,contract,policy}));
    for(const o of ordered){
      const observation={
        source_key,receipt_id:receipt.id,rank:o.rank,
        provider_track_id:o.provider_track_id??null,
        title:o.title,artist:o.artist??null,
      };
      const resolved=resolve(receipt,policy,o);
      if(resolved.state==='excluded'){
        excluded.push({...observation,reason:resolved.reason,event_id:resolved.event_id,revision:resolved.revision});
        continue;
      }
      if(resolved.state!=='resolved'){
        (resolved.state==='conflict'?conflicts:unresolved)
          .push({...observation,reason:resolved.reason});
        continue;
      }
      const identity=resolved.identity;
      const key=source_key+'\0'+identity;
      if(seenRecordingBySource.has(key)){
        conflicts.push({...observation,reason:'duplicate_source_recording',
          earlier_rank:seenRecordingBySource.get(key)});
        continue;
      }
      seenRecordingBySource.set(key,o.rank);
      const units=scoreUnits(policy.weight_points,contract.depth,o.rank);
      const current=scores.get(identity)??{
        ...resolved.candidate,score_units:0,source_contributions:[],
      };
      current.score_units+=units;
      current.source_contributions.push({
        source_key,receipt_id:receipt.id,rank:o.rank,depth:contract.depth,
        weight_points:policy.weight_points,credit_units:units,
        credit_points:displayPoints(units),...resolved.proof,
      });
      scores.set(identity,current);
    }
  }
  const candidates=[...scores.entries()].sort(([a,ra],[b,rb])=>
    rb.score_units-ra.score_units||(a<b?-1:a>b?1:0))
    .map(([,r])=>({
      ...r,score_points:displayPoints(r.score_units),
      source_count:r.source_contributions.length,
      source_contributions:r.source_contributions.sort((a,b)=>
        a.source_key<b.source_key?-1:a.source_key>b.source_key?1:0),
    }));
  return {
    methodology_version:CHARTS2_PRIVATE_METHODOLOGY_V1.version,
    scoring_policy_version:determination?CHARTS2_DETERMINATION_SCORING_POLICY_V2:
      CHARTS2_PRIVATE_METHODOLOGY_V1.scoring_policy_version,
    unit_denominator:200,source_coverage:coverage,candidates,unresolved,conflicts,
    review_status:conflicts.length?'identity_conflict':
      candidates.length<100?'identity_review_required':'eligible_for_private_review',
    ...(determination?{tie_break:'score_units_desc_then_recording_uuid_asc',
      excluded,eligibility_policy_version:'charts2-editorial-eligibility-v1',
      freeze_ready:false}:{}),
    frozen:false,can_publish:false,
  };
}

/** Legacy Registry-only preview: preserve until the SQL reader is replaced. */
export function scoreCharts2PrivatePreviewV1({receipts,registry_links=[]}={}){
  const perSource=receiptSet(receipts);
  const bindings=indexAuthoritativeLinks(registry_links);
  return scoreResolvedReceipts(perSource,(receipt,policy,o)=>{
    if(!o.provider_track_id)
      return {state:'unresolved',reason:'provider_recording_id_missing'};
    const key=policy.provider_key+'\0'+o.provider_track_id;
    const matches=(bindings.get(key)??[]).filter(link=>{
      if(link.match_method!=='manual')return true;
      const proof=link.review_evidence;
      return proof?.charts2_studio_review_v1===true &&
        proof?.source_key===receipt.source_key && proof?.receipt_id===receipt.id &&
        proof?.original_sha256===receipt.original_sha256 &&
        proof?.provider_track_id===o.provider_track_id &&
        typeof proof?.review_note==='string' &&
        proof.review_note.trim().length>=40 &&
        typeof proof?.evidence_url==='string' &&
        /^https:\/\//.test(proof.evidence_url) &&
        Number(link.match_confidence)===1;
    });
    if(!matches.length)return {state:'unresolved',reason:'registry_authoritative_link_missing'};
    if(new Set(matches.map(m=>m.track_id)).size!==1)
      return {state:'conflict',reason:'registry_provider_identity_conflict'};
    const binding=matches[0],track_id=binding.track_id.toLowerCase();
    return {state:'resolved',identity:track_id,candidate:{track_id},
      proof:{registry_provider_link_id:binding.id}};
  },false);
}

function observationKey(receiptId,rank){return receiptId+'\0'+rank;}
function canonicalUuid(value){return typeof value==='string'&&UUID.test(value)&&value===value.toLowerCase();}

// Sparse projection of current persisted determination events from a
// privileged SQL reader against the exact selected receipt set. Missing rows
// are unresolved. Exact-ID reuse must already have been checked against
// current evidence by SQL; this scorer never promotes an ID or label itself.
function indexDeterminations(perSource,snapshot){
  if(!snapshot||snapshot.contract!==CHARTS2_DETERMINATION_SNAPSHOT_V1||
     !Array.isArray(snapshot.resolutions))
    fail('charts2_determination_snapshot_invalid');
  const index=new Map(),identities=new Map(),canonicalOwners=new Map(),
    providerOwners=new Map(),eventOwners=new Map();
  for(const row of snapshot.resolutions){
    const entry=perSource.get(row?.source_key);
    const receipt=entry?.receipt;
    const observation=entry?.ordered.find(o=>o.rank===row?.rank);
    if(!row||!receipt||!observation||
       row.receipt_id!==receipt.id||row.original_sha256!==receipt.original_sha256||
       !Object.hasOwn(row,'provider_track_id')||
       row.provider_track_id!==(observation.provider_track_id??null)||
       !['resolved','conflict'].includes(row.state))
      fail('charts2_determination_observation_mismatch');
    const key=observationKey(receipt.id,row.rank);
    if(index.has(key))fail('charts2_determination_duplicate_observation');
    if(row.state==='conflict'){
      if(row.recording_id!=null||row.canonical_track_id!=null)
        fail('charts2_determination_conflict_has_identity');
      index.set(key,{state:'conflict',reason:'recording_determination_conflict'});
      continue;
    }
    if(!canonicalUuid(row.recording_id)||
       !canonicalUuid(row.determination_event_id)||!positiveInteger(row.revision)||
       !Object.hasOwn(row,'canonical_track_id')||
       (row.canonical_track_id!==null&&!canonicalUuid(row.canonical_track_id))||
       !['receipt_review','provider_reuse'].includes(row.binding_kind)||
       (row.binding_kind==='provider_reuse'&&!observation.provider_track_id))
      fail('charts2_determination_resolution_invalid');
    const identity=row.recording_id;
    const state=identities.get(identity);
    if(state&&(state.canonical_track_id!==row.canonical_track_id||
       state.determination_event_id!==row.determination_event_id||
       state.revision!==row.revision))
      fail('charts2_determination_inconsistent_revision');
    identities.set(identity,row);
    const eventOwner=eventOwners.get(row.determination_event_id);
    if(eventOwner&&eventOwner!==identity)fail('charts2_determination_event_conflict');
    eventOwners.set(row.determination_event_id,identity);
    if(row.canonical_track_id!==null){
      const owner=canonicalOwners.get(row.canonical_track_id);
      if(owner&&owner!==identity)fail('charts2_determination_duplicate_canonical');
      canonicalOwners.set(row.canonical_track_id,identity);
    }
    if(observation.provider_track_id){
      const nativeKey=entry.policy.provider_key+'\0'+observation.provider_track_id;
      const owner=providerOwners.get(nativeKey);
      if(owner&&owner!==identity)fail('charts2_determination_provider_conflict');
      providerOwners.set(nativeKey,identity);
    }
    index.set(key,{state:'resolved',identity,
      candidate:{recording_id:identity,track_id:row.canonical_track_id,
        determination_event_id:row.determination_event_id,
        determination_revision:row.revision},
      proof:{original_sha256:row.original_sha256,
        determination_event_id:row.determination_event_id,
        determination_revision:row.revision,binding_kind:row.binding_kind}});
  }

  // Eligibility comes only from the server's current, receipt-bound ledger.
  // Reopened decisions restore ordinary identity review; never award points.
  const decisions=snapshot.eligibility_decisions===undefined?[]:snapshot.eligibility_decisions;
  if(!Array.isArray(decisions))fail('charts2_eligibility_snapshot_invalid');
  const seenEligibility=new Set(),seenEligibilityEvents=new Set();
  for(const d of decisions){
    const a=d?.appearance,entry=perSource.get(a?.source_key),receipt=entry?.receipt;
    const o=entry?.ordered.find(o=>o.rank===a?.rank);
    if(!receipt||!o||!a||a.receipt_id!==receipt.id||a.original_sha256!==receipt.original_sha256||
      a.reuse!==false||a.provider_track_id!==(o.provider_track_id??null)||a.title!==o.title||
      a.artist!==(o.artist===''?null:o.artist??null)||!canonicalUuid(d.event_id)||!positiveInteger(d.revision)||
      !['excluded','reopened'].includes(d.state)||
      (d.state==='excluded'?!['non_musical_sound','nonqualifying_reproduction','misattributed_or_misleading','other_ineligible'].includes(d.reason):d.reason!=='reconsidered'))
      fail('charts2_eligibility_observation_mismatch');
    const key=observationKey(receipt.id,a.rank);
    if(seenEligibility.has(key)||seenEligibilityEvents.has(d.event_id)||eventOwners.has(d.event_id))
      fail('charts2_eligibility_duplicate_decision');
    seenEligibility.add(key);seenEligibilityEvents.add(d.event_id);
    if(d.state==='reopened')continue;
    if(index.has(key))fail('charts2_eligibility_resolution_conflict');
    index.set(key,{state:'excluded',reason:d.reason,event_id:d.event_id,revision:d.revision});
  }
  return index;
}

/** Only a server-read persisted determination projection is authoritative.
 * track_id=null means no canonical Registry association. Never call with
 * browser request data. Activation requires SQL parity and actual replay.
 */
export function scoreCharts2DeterminedPreviewV2({receipts,determination_snapshot}={}){
  const perSource=receiptSet(receipts);
  const index=indexDeterminations(perSource,determination_snapshot);
  return scoreResolvedReceipts(perSource,(receipt,_policy,o)=>
    index.get(observationKey(receipt.id,o.rank))??
      {state:'unresolved',reason:'recording_determination_missing'},true);
}
