// Charts 2.0 Phase 3, Slice A: offline Chart V2 proposal verification.
// Deliberately not an Edge route or a publisher. The caller must obtain freeze,
// preflight, methodology, programme and Registry tracks from trusted DB reads;
// passing client-controlled objects here would NOT establish authority.
// No database calls, mutation, actor impersonation or publication is possible.
import {charts2SourceDepthQualification} from './charts2-source-depth-policy.mjs';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA = /^[0-9a-f]{64}$/;
const SOURCES = Object.freeze({
  youtube_ke: Object.freeze({weight:30,depth:100}),
  mdundo_ke: Object.freeze({weight:25,depth:100}),
  apple_ke: Object.freeze({weight:20,depth:100}),
  audiomack_ke: Object.freeze({weight:15,depth:100}),
  shazam_ke: Object.freeze({weight:10,depth:200}),
});
const SOURCE_NAMES = Object.keys(SOURCES).sort();
function fail(reason) { throw new Error('charts2_bridge_'+reason); }
const int = n => Number.isSafeInteger(n) && n >= 0;
const obj = n => n && typeof n === 'object' && !Array.isArray(n);
const validDate = s => typeof s === 'string' && Number.isFinite(Date.parse(s));
const points = units => (units / 200).toFixed(2);

// A *projection* of a DB-accepted private freeze. Never an approval, stage or
// publication capability. The actual future publisher needs its own actor-bound
// transaction, verified digest, Chart V2 integrity and founder confirmation.
export function inspectCharts2FrozenEditionProjectionV1({freeze,preflight,programme,methodology,registryTracks}={}) {
  if(!obj(freeze) || !UUID.test(freeze.id ?? '') ||
     !UUID.test(freeze.frozen_by ?? '') || !validDate(freeze.frozen_at) ||
     freeze.lifecycle !== 'frozen_private' || freeze.can_publish !== false ||
     freeze.methodology_version !== 'consumption_led_cultural_presence_v1' ||
     freeze.scoring_policy_version !== 'charts2-private-ordinal-v1' ||
     !SHA.test(freeze.input_sha256 ?? '') || !SHA.test(freeze.ranking_sha256 ?? ''))
    fail('immutable_private_freeze_required');

  // This service-only preflight must be recomputed from current genuine receipts
  // and reviewed Registry ledger, NOT accepted as a browser-provided score.
  if(!obj(preflight) || preflight.contract !== 'charts2-private-freeze-preflight/v1' ||
     preflight.freeze_ready !== true || preflight.can_publish !== false ||
     !int(preflight.eligible_count) || preflight.eligible_count < 100 ||
     preflight.conflict_count !== 0 ||
     preflight.input_sha256 !== freeze.input_sha256 ||
     preflight.ranking_sha256 !== freeze.ranking_sha256 ||
     preflight.latest_freeze_id !== freeze.id ||
     !Array.isArray(preflight.recent_freezes) ||
     !preflight.recent_freezes.some(row => row.id === freeze.id &&
       row.input_sha256 === freeze.input_sha256 &&
       row.ranking_sha256 === freeze.ranking_sha256 && row.frozen_private === true))
    fail('current_authority_or_digest_missing');

  if(!obj(programme) || programme.id !== 'top100' ||
     programme.series_slug !== 'top100' || programme.public_slug !== 'top100' ||
     programme.market_slug !== 'KE' || programme.chart_size !== 100 ||
     programme.default_methodology_version !== 'weighted_streaming_v1')
    fail('programme_not_prospectively_authorized');
  if(!obj(methodology) ||
     methodology.methodology_version !== freeze.methodology_version ||
     methodology.scoring_policy_version !== freeze.scoring_policy_version ||
     !obj(methodology.rule_set) ||
     methodology.rule_set.scope !== 'private_review_only' ||
     methodology.rule_set.can_publish !== false ||
     methodology.rule_set.unit_denominator !== 200 ||
     !obj(methodology.rule_set.weights) ||
     SOURCE_NAMES.some(key => methodology.rule_set.weights[key] !== SOURCES[key].weight))
    fail('methodology_authority_drift');

  if(!Array.isArray(freeze.source_receipts) || freeze.source_receipts.length !== 5 ||
     !Array.isArray(preflight.source_receipts) || preflight.source_receipts.length !== 5)
    fail('five_receipts_required');
  const receipts = new Map();
  for(const row of freeze.source_receipts){
    if(!obj(row) || !Object.hasOwn(SOURCES,row.source_key) ||
       receipts.has(row.source_key) || !UUID.test(row.receipt_id ?? '') ||
       !SHA.test(row.original_sha256 ?? '') || !validDate(row.observed_at))
      fail('unqualified_receipt');
    const current = preflight.source_receipts.find(x => x.source_key === row.source_key);
    if(!current || current.receipt_id !== row.receipt_id ||
       current.original_sha256 !== row.original_sha256 ||
       current.native_period_authority !== row.native_period_authority ||
       current.observed_at !== row.observed_at ||
       current.provider_week_ending_date !== row.provider_week_ending_date ||
       current.provider_updated_at !== row.provider_updated_at)
      fail('source_original_changed');
    if(row.source_key === 'youtube_ke' &&
       (row.native_period_authority !== 'provider_declared_end_date' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(row.provider_week_ending_date ?? '')))
      fail('native_youtube_period_missing');
    receipts.set(row.source_key,row);
  }
  if(SOURCE_NAMES.some(s => !receipts.has(s)))fail('five_receipts_required');

  // A public edition's fields cannot be invented from a source display name.
  // Registry Tracks must be independently loaded from authoritative DB rows.
  if(!Array.isArray(registryTracks) || registryTracks.length !== 100)
    fail('registry_track_set_incomplete');
  const trackMap = new Map();
  for(const t of registryTracks){
    if(!obj(t) || !UUID.test(t.id ?? '') || t.status !== 'active' ||
       typeof t.title !== 'string' || !t.title.trim() ||
       typeof t.slug !== 'string' || !t.slug.trim() ||
       trackMap.has(t.id.toLowerCase()))fail('registry_track_invalid');
    trackMap.set(t.id.toLowerCase(),t);
  }
  if(!Array.isArray(freeze.ranking) || freeze.ranking.length !== 100 ||
     !Array.isArray(preflight.ranking) || preflight.ranking.length !== 100)
    fail('exact_100_rank_required');
  const seen = new Set(), rows = [];
  let prevUnits = Infinity, prevTrack = '';
  for(let i=0;i<100;i++){
    const row=freeze.ranking[i], current=preflight.ranking[i];
    if(!obj(row) || row.position !== i+1 || !UUID.test(row.track_id ?? '') ||
       row.track_id !== row.track_id.toLowerCase() ||
       !int(row.score_units) || row.score_units < 1 || row.score_units > 20000 ||
       row.score_points !== points(row.score_units) ||
       seen.has(row.track_id) || !trackMap.has(row.track_id) ||
       row.score_units > prevUnits ||
       (row.score_units === prevUnits && row.track_id <= prevTrack))
      fail('ranking_or_track_identity_invalid');
    if(!obj(current) || current.position !== row.position ||
       current.track_id !== row.track_id ||
       current.score_units !== row.score_units ||
       current.score_points !== row.score_points)
      fail('current_ranking_changed');
    if(!Array.isArray(row.source_contributions) || row.source_contributions.length < 1 ||
       row.source_contributions.length > 5 || !Array.isArray(current.source_contributions) ||
       current.source_contributions.length !== row.source_contributions.length)
      fail('source_contributions_invalid');
    let sum=0;
    const used=new Set();
    for(const c of row.source_contributions){
      const s=SOURCES[c?.source_key],receipt=receipts.get(c?.source_key);
      if(!s || used.has(c.source_key) || !int(c.rank) || c.rank < 1 ||
         c.rank > s.depth || c.source_weight_points !== s.weight ||
         c.receipt_id !== receipt.receipt_id ||
         c.original_sha256 !== receipt.original_sha256 ||
         !UUID.test(c.registry_provider_link_id ?? '') ||
         c.credit_units !== s.weight * (200/s.depth) * (s.depth-c.rank+1))
        fail('source_credit_invalid');
      const same = current.source_contributions.find(x=>x.source_key===c.source_key);
      if(!same || same.receipt_id !== c.receipt_id ||
         same.original_sha256 !== c.original_sha256 ||
         same.registry_provider_link_id !== c.registry_provider_link_id ||
         same.rank !== c.rank || same.credit_units !== c.credit_units)
        fail('current_source_credit_changed');
      used.add(c.source_key);sum += c.credit_units;
    }
    if(sum !== row.score_units)fail('score_sum_invalid');
    seen.add(row.track_id);prevUnits=row.score_units;prevTrack=row.track_id;
    rows.push(Object.freeze({position:i+1,canonical_track_id:row.track_id,
      track_slug:trackMap.get(row.track_id).slug,
      track_title:trackMap.get(row.track_id).title,
      score_units:row.score_units,score_points:row.score_points,
      source_count:row.source_contributions.length}));
  }
  // Charts 2.0 artist country-of-origin is informational, NOT a ranking,
  // eligibility, or public-release gate. The retained Chart V2 integrity RPC
  // currently blocks unresolved/non-KE origins, so Phase 3 must prospectively
  // scope its replacement ONLY to the new top100 methodology before release.
  // Do not weaken historical edition or toprnb integrity rules.
  // No invented artist, week, Edition ID, approval or publication fields.
  return Object.freeze({contract:'charts2-chart-v2-projection/v1',
    state:'offline_private_review_only',freeze_id:freeze.id,
    input_sha256:freeze.input_sha256,ranking_sha256:freeze.ranking_sha256,
    programme_id:'top100',market:'KE',entry_count:100,
    artist_origin_policy:'informational_non_blocking',
    entries:Object.freeze(rows),can_stage:false,can_publish:false,
    outstanding_gates:Object.freeze([
      'actor_bound_release_approval','top100_scoped_origin_neutral_integrity',
      'prospective_methodology_promotion','chart_v2_transactional_publisher',
      'founder_edition_confirmation',
    ])});
}

// Governed Editorial Closure: read-only projection of a trusted immutable row.
// The SQL caller must independently recompute both PostgreSQL jsonb digests
// from the stored row. These arguments are NOT a browser authorization API.
// No staging or publication permission is conferred by this projection.
export function inspectCharts2RecordingEditionProjectionV2({freeze,verifiedDigests,programme,registryTracks}={}) {
  const eq=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
  function canonical(v){
    if(Array.isArray(v))return v.map(canonical);
    if(obj(v))return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));
    return v;
  }
  const nonblank=v=>typeof v==='string'&&v.trim().length>0;
  const uuid=v=>typeof v==='string'&&UUID.test(v)&&v===v.toLowerCase();
  const m=freeze?.closure_manifest;
  if(!obj(freeze)||!uuid(freeze.id)||!uuid(freeze.frozen_by)||!validDate(freeze.frozen_at)||
     freeze.lifecycle!=='frozen_private'||freeze.can_publish!==false||
     freeze.methodology_version!=='consumption_led_cultural_presence_v1'||
     freeze.scoring_policy_version!=='charts2-private-ordinal-determination-v2'||
     !SHA.test(freeze.input_sha256??'')||!SHA.test(freeze.ranking_sha256??'')||
     !obj(m)||m.closure_policy_version!=='charts2-governed-editorial-closure-v1'||
     m.scoring_policy_version!==freeze.scoring_policy_version||m.can_publish!==false)
    fail('recording_freeze_required');
  if(!obj(verifiedDigests)||verifiedDigests.freeze_id!==freeze.id||
     verifiedDigests.input_sha256!==freeze.input_sha256||verifiedDigests.ranking_sha256!==freeze.ranking_sha256)
    fail('recording_freeze_digest_missing');
  if(!obj(programme)||programme.id!=='top100'||programme.series_slug!=='top100'||
     programme.public_slug!=='top100'||programme.market_slug!=='KE'||programme.chart_size!==100)
    fail('recording_programme_invalid');
  const rules=m.methodology?.rule_set;
  if(m.methodology?.version!==freeze.methodology_version||m.methodology?.scoring_policy_version!=='charts2-private-ordinal-v1'||
     rules?.scope!=='private_review_only'||rules?.can_publish!==false||rules?.unit_denominator!==200||
     !eq(rules.weights,Object.fromEntries(SOURCE_NAMES.map(k=>[k,SOURCES[k].weight]))))
    fail('recording_methodology_invalid');
  const d=m.disclosure;
  if(!obj(d)||!int(d.confirmed_candidates)||d.confirmed_candidates<100||d.conflicts!==0||
     !int(d.resolved_appearances)||!int(d.excluded_appearances)||!int(d.unresolved_appearances)||
     d.unresolved_appearances!==freeze.unresolved_observations||d.mathematical_completeness_claimed!==false||
     d.bounds_are_not_identity_or_eligibility_evidence!==true||!Array.isArray(d.sources)||d.sources.length!==5)
    fail('recording_disclosure_invalid');
  if(!Array.isArray(freeze.source_receipts)||freeze.source_receipts.length!==5||!eq(freeze.source_receipts,m.source_receipts)||
     !Array.isArray(m.receipts)||m.receipts.length!==5)fail('recording_receipts_invalid');
  const receipts=new Map(),coverage=[];
  for(const key of SOURCE_NAMES){
    const matches=freeze.source_receipts.filter(x=>x?.source_key===key),original=m.receipts.filter(x=>x?.source_key===key),summary=d.sources.filter(x=>x?.source_key===key);
    const r=matches[0],o=original[0],c=summary[0],s=SOURCES[key];
    if(matches.length!==1||original.length!==1||summary.length!==1||!uuid(r.receipt_id)||!SHA.test(r.original_sha256??'')||
       !validDate(r.observed_at)||o.id!==r.receipt_id||o.original_sha256!==r.original_sha256||o.observed_at!==r.observed_at||
       o.native_period_authority!==r.native_period_authority||o.provider_week_ending_date!==r.provider_week_ending_date||o.provider_updated_at!==r.provider_updated_at||
       charts2SourceDepthQualification(o)==='hold'||
       c.conflict!==0||![c.resolved,c.excluded,c.unresolved].every(int)||c.resolved+c.excluded+c.unresolved!==o.observed_depth)
      fail('recording_source_invalid');
    if(key==='youtube_ke'&&(!['provider_declared_end_date','operator_confirmed_official_export'].includes(r.native_period_authority)||!/^\d{4}-\d{2}-\d{2}$/.test(r.provider_week_ending_date??'')))
      fail('recording_youtube_period_invalid');
    receipts.set(key,{...r,observed_depth:o.observed_depth});
    coverage.push(Object.freeze({source_key:key,weight_points:s.weight,expected_depth:s.depth,observed_depth:o.observed_depth,
      observed_at:r.observed_at,provider_week_ending_date:r.provider_week_ending_date,provider_updated_at:r.provider_updated_at,
      native_period_authority:r.native_period_authority,resolved:c.resolved,excluded:c.excluded,unresolved:c.unresolved}));
  }
  for(const [key,field] of [['resolved','resolved_appearances'],['excluded','excluded_appearances'],['unresolved','unresolved_appearances']])
    if(coverage.reduce((n,c)=>n+c[key],0)!==d[field])fail('recording_coverage_mismatch');
  if(!Array.isArray(freeze.ranking)||freeze.ranking.length!==100||!eq(freeze.ranking,m.ranking)||
     !Array.isArray(m.all_candidates)||m.all_candidates.length!==d.confirmed_candidates||!eq(m.all_candidates.slice(0,100),freeze.ranking))
    fail('recording_ranking_invalid');
  if(!Array.isArray(registryTracks))fail('recording_registry_read_required');
  const tracks=new Map();
  for(const t of registryTracks){
    if(!obj(t)||!uuid(t.id)||tracks.has(t.id)||t.status!=='active'||!nonblank(t.slug))fail('recording_registry_track_invalid');
    tracks.set(t.id,t);
  }
  const used=new Set(),canonicalIds=new Set(),eventIds=new Set(),coordinates=new Set(),rows=[];
  let lastUnits=Infinity,lastId='';
  for(let i=0;i<100;i++){
    const r=freeze.ranking[i],rec=r?.recording;
    if(!obj(r)||r.position!==i+1||!uuid(r.recording_id)||used.has(r.recording_id)||!obj(rec)||
       rec.state!=='confirmed'||rec.recording_id!==r.recording_id||!uuid(rec.id)||eventIds.has(rec.id)||
       rec.id!==r.determination_event_id||!int(rec.revision)||rec.revision<1||rec.revision!==r.determination_revision||
       !int(r.score_units)||r.score_units<1||r.score_units>20000||r.score_points!==points(r.score_units)||
       r.score_units>lastUnits||(r.score_units===lastUnits&&r.recording_id<=lastId)||r.track_id!==rec.canonical_track_id)
      fail('recording_rank_or_identity_invalid');
    if(!Array.isArray(rec.assertions))fail('recording_metadata_missing');
    const assertion=field=>{
      const a=rec.assertions.filter(x=>x?.field===field);
      if(a.length!==1||!nonblank(a[0].value)||!['source_observed','reviewer_asserted'].includes(a[0].status)||!obj(a[0].evidence))fail('recording_metadata_missing');
      return a[0].value;
    };
    const title=assertion('title'),artist=assertion('artist_display');
    let slug=null;
    if(r.track_id!==null){
      if(!uuid(r.track_id)||canonicalIds.has(r.track_id)||!tracks.has(r.track_id))fail('recording_canonical_link_invalid');
      canonicalIds.add(r.track_id);slug=tracks.get(r.track_id).slug;
    }
    if(!Array.isArray(r.source_contributions)||r.source_contributions.length<1||r.source_contributions.length>5||r.source_count!==r.source_contributions.length)
      fail('recording_contributions_invalid');
    const sourceKeys=new Set();let sum=0;
    for(const c of r.source_contributions){
      const s=SOURCES[c?.source_key],receipt=receipts.get(c?.source_key),coordinate=c?.source_key+':'+c?.rank;
      if(!s||!receipt||sourceKeys.has(c.source_key)||coordinates.has(coordinate)||!int(c.rank)||c.rank<1||c.rank>receipt.observed_depth||
         c.depth!==s.depth||c.weight_points!==s.weight||c.receipt_id!==receipt.receipt_id||c.original_sha256!==receipt.original_sha256||
         c.determination_event_id!==rec.id||c.determination_revision!==rec.revision||!['receipt_review','provider_reuse'].includes(c.binding_kind)||
         c.credit_units!==s.weight*(200/s.depth)*(s.depth-c.rank+1)||c.credit_points!==points(c.credit_units))
        fail('recording_source_credit_invalid');
      sourceKeys.add(c.source_key);coordinates.add(coordinate);sum+=c.credit_units;
    }
    if(sum!==r.score_units)fail('recording_score_sum_invalid');
    used.add(r.recording_id);eventIds.add(rec.id);lastUnits=r.score_units;lastId=r.recording_id;
    // Explicit allowlist. No receipts, evidence URLs, notes, event IDs,
    // provider IDs, actor identities, credit assertions or invented slugs.
    // recording_id is for private staging/continuity, not a Registry link.
    rows.push(Object.freeze({position:i+1,recording_id:r.recording_id,canonical_track_id:r.track_id,
      track_slug:slug,track_title:title,artist_name:artist,score_units:r.score_units,
      score_points:r.score_points,source_count:r.source_count}));
  }
  if(tracks.size!==canonicalIds.size||d.rank_100_cutoff_units!==lastUnits)fail('recording_projection_mismatch');
  return Object.freeze({contract:'charts2-recording-chart-v2-projection/v2',state:'offline_private_review_only',
    freeze_id:freeze.id,input_sha256:freeze.input_sha256,ranking_sha256:freeze.ranking_sha256,
    programme_id:'top100',market:'KE',entry_count:100,artist_origin_policy:'informational_non_blocking',
    entries:Object.freeze(rows),coverage:Object.freeze(coverage),can_stage:false,can_publish:false});
}
