// WAKILISHA Charts 2.0: deterministic, private, nonauthoritative research shortlist.
// Server-only. Source receipts must first be verified against Storage originals;
// the SQL freeze/investigation input must independently agree with JS. A ranked
// hypothesis is NOT a canonical recording, research grant, budget or chart rank.
const SHA = /^[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DEPTH = Object.freeze({
  apple_ke: 100, audiomack_ke: 100, mdundo_ke: 100,
  youtube_ke: 100, shazam_ke: 200,
});
const SOURCE_KEYS = Object.keys(DEPTH).sort();
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const fail = code => { throw new Error(code); };
const coordinate = row => JSON.stringify([row.source_key, row.receipt_id, row.rank]);
const hex = data => [...new Uint8Array(data)].map(x => x.toString(16).padStart(2, '0')).join('');

/**
 * An as-of *research scheduling* proposal for one verified five-receipt input.
 * Resolved canonical Tracks get a primary slot rather than another paid job.
 * All other groups are provisional review hypotheses; their combined weight is
 * not a canonical score and must not be published or auto-merged.
 *
 * @param {{input:object,groups:Array, candidates:Array, input_sha256:string,
 * methodology:object, chart_program:object}} args Server-computed, never browser-supplied values.
 * `chart_program.chart_size` is read from the canonical chart program, not UI.
 */
export async function buildCharts2ShortlistProposalV1({
  input, groups, candidates, input_sha256, methodology, chart_program,
} = {}) {
  // The chart's governed program determines its length. A quarter of that
  // length is reserved, rounded UP because candidate slots are indivisible.
  // No browser can supply or override chart_program.
  const chart_length = chart_program?.chart_size;
  if (!chart_program || typeof chart_program.id !== 'string' ||
      !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(chart_program.id) ||
      chart_program.series_slug !== chart_program.id ||
      chart_program.market_slug !== 'KE' ||
      !Number.isSafeInteger(chart_length) || chart_length < 1 ||
      chart_length > 600)
    fail('charts2_shortlist_chart_size_invalid');
  const reserve_allowance = Math.ceil(chart_length / 4);
  if (input?.contract !== 'charts2-investigation-input/v1' ||
      input.total_positions !== 600 || input.sources?.length !== 5 ||
      !Number.isSafeInteger(input.resolved_positions) ||
      !Array.isArray(input.unresolved) || !Array.isArray(input.conflicts) ||
      input.resolved_positions + input.unresolved.length + input.conflicts.length !== 600 ||
      input.can_publish !== false ||
      typeof input_sha256 !== 'string' || !SHA.test(input_sha256) ||
      methodology?.version !== input.methodology_version ||
      methodology?.scoring_policy_version !== input.scoring_policy_version ||
      methodology.score_unit_denominator !== 200 ||
      !Array.isArray(groups) || !Array.isArray(candidates))
    fail('charts2_shortlist_input_invalid');
  const sources = new Map();
  for (const source of input.sources) {
    if (!Object.prototype.hasOwnProperty.call(DEPTH, source.source_key) ||
        sources.has(source.source_key) || source.observed_depth !== DEPTH[source.source_key] ||
        !UUID.test(source.receipt_id || '') || !SHA.test(source.original_sha256 || '') ||
        !Number.isSafeInteger(methodology.sources?.[source.source_key]?.weight_points))
      fail('charts2_shortlist_receipt_invalid');
    sources.set(source.source_key, source);
  }
  if (sources.size !== 5 || new Set(input.sources.map(s => s.receipt_id)).size !== 5 ||
      SOURCE_KEYS.some(key => !sources.has(key)))
    fail('charts2_shortlist_receipt_invalid');
  const expected = new Map();
  for (const [rows, kind] of [[input.unresolved, 'research'], [input.conflicts, 'blocked']]) {
    for (const row of rows) {
      const source = sources.get(row.source_key);
      const key = coordinate(row);
      if (!source || row.receipt_id !== source.receipt_id ||
          row.original_sha256 !== source.original_sha256 ||
          row.disposition !== kind ||
          !Number.isSafeInteger(row.rank) || row.rank < 1 ||
          row.rank > source.observed_depth || expected.has(key))
        fail('charts2_shortlist_partition_invalid');
      expected.set(key, row);
    }
  }
  const visited = new Set();
  const units = row => {
    const source = sources.get(row.source_key);
    if (!source || row.receipt_id !== source.receipt_id ||
        !Number.isSafeInteger(row.rank) || row.rank < 1 || row.rank > source.observed_depth)
      fail('charts2_shortlist_score_invalid');
    return methodology.sources[row.source_key].weight_points *
      (200 / source.observed_depth) * (source.observed_depth - row.rank + 1);
  };
  const checkRow = (row, kind) => {
    const key = coordinate(row), original = expected.get(key);
    if (!original || original.disposition !== kind || visited.has(key) ||
        ['source_key','receipt_id','rank','original_sha256','title','artist','provider_track_id']
          .some(field => row[field] !== original[field]))
      fail('charts2_shortlist_group_disagreement');
    visited.add(key);
  };
  const research = [];
  let blocked = 0;
  const usedKeys = new Set();
  for (const group of groups) {
    if (!group || typeof group.key !== 'string' || !group.key ||
        usedKeys.has(group.key) || !['research','blocked'].includes(group.disposition) ||
        !Array.isArray(group.observations) ||
        group.observations.length < 1 || group.observations.length > 5)
      fail('charts2_shortlist_group_invalid');
    usedKeys.add(group.key);
    const sourceKeys = new Set();
    for (const row of group.observations) {
      checkRow(row, group.disposition);
      if (sourceKeys.has(row.source_key))fail('charts2_shortlist_duplicate_source_credit');
      sourceKeys.add(row.source_key);
    }
    if (group.disposition === 'blocked') {blocked++;continue;}
    // A grouped title/Artist resemblance is a research hypothesis only.
    const positions = group.observations.map(row => ({
      source_key:row.source_key, receipt_id:row.receipt_id,
      original_sha256:row.original_sha256, rank:row.rank,
    })).sort((a,b)=>compare(a.source_key,b.source_key)||a.rank-b.rank);
    const score_units = group.observations.reduce((n, row) => n + units(row), 0);
    if (!Number.isSafeInteger(score_units) || score_units <= 0)
      fail('charts2_shortlist_score_invalid');
    research.push({identity_type:'hypothesis',identity_key:group.key,
      score_units, source_count:positions.length, positions,
      qualified_existing:false,research_required:true});
  }
  if (visited.size !== expected.size)
    fail('charts2_shortlist_partition_incomplete');
  const resolved = [];
  const resolvedCoordinates = new Set();
  const trackIds = new Set();
  for (const candidate of candidates) {
    if (!candidate || !UUID.test(candidate.track_id || '') ||
        trackIds.has(candidate.track_id.toLowerCase()) ||
        !Array.isArray(candidate.source_contributions) ||
        candidate.source_contributions.length < 1 || candidate.source_contributions.length > 5)
      fail('charts2_shortlist_resolved_invalid');
    const track_id = candidate.track_id.toLowerCase();
    trackIds.add(track_id);
    const sourceKeys = new Set();
    let sum = 0;
    const positions = [];
    for (const row of candidate.source_contributions) {
      const source = sources.get(row.source_key), key = coordinate(row);
      if (!source || source.receipt_id !== row.receipt_id ||
          sourceKeys.has(row.source_key) || expected.has(key) || resolvedCoordinates.has(key) ||
          row.depth !== source.observed_depth || row.credit_units !== units(row))
        fail('charts2_shortlist_resolved_credit_invalid');
      sourceKeys.add(row.source_key);
      resolvedCoordinates.add(key);
      sum += units(row);
      positions.push({source_key:row.source_key,receipt_id:row.receipt_id,
        original_sha256:source.original_sha256,rank:row.rank});
    }
    if (sum !== candidate.score_units || !Number.isSafeInteger(sum) || sum <= 0)
      fail('charts2_shortlist_resolved_credit_invalid');
    positions.sort((a,b)=>compare(a.source_key,b.source_key)||a.rank-b.rank);
    resolved.push({identity_type:'canonical_track',identity_key:track_id,
      track_id,score_units:sum,source_count:positions.length,positions,
      qualified_existing:true,research_required:false});
  }
  if (resolvedCoordinates.size !== input.resolved_positions ||
      resolvedCoordinates.size + visited.size !== 600)
    fail('charts2_shortlist_incomplete_600');
  if (resolved.length > chart_length || research.length + resolved.length < chart_length)
    fail('charts2_shortlist_insufficient_primary');
  const ranking = (a,b) => b.score_units-a.score_units ||
    compare(a.identity_type,b.identity_type) || compare(a.identity_key,b.identity_key);
  research.sort(ranking);
  resolved.sort(ranking);
  // Existing genuinely qualified Tracks always consume a primary slot, and
  // never trigger another provider/model call. All slots are still ordered by
  // actual integer research priority, not by browser/order-of-iteration state.
  const chosenResearch = research.slice(0, chart_length - resolved.length);
  const primaries = [...resolved,...chosenResearch].sort(ranking)
    .map((item,index)=>({slot:index+1,...item}));
  const reserves = research.slice(chosenResearch.length,chosenResearch.length + reserve_allowance)
    .map((item,index)=>({slot:index+chart_length+1,...item}));
  const sourcesManifest = [...sources.values()].sort((a,b)=>compare(a.source_key,b.source_key))
    .map(({source_key,receipt_id,original_sha256,observed_depth})=>({
      source_key,receipt_id,original_sha256,observed_depth,
    }));
  const membership = {
    contract:'charts2-research-shortlist/v1',algorithm_version:'weighted-case-groups-chart-size-v2',
    chart_program_id:chart_program.id,chart_length,reserve_allowance,
    reserve_rule:'ceil(chart_length/4)',
    input_sha256,methodology_version:methodology.version,
    scoring_policy_version:methodology.scoring_policy_version,
    sources:sourcesManifest,primaries,reserves,
  };
  const bytes = new TextEncoder().encode(JSON.stringify(membership));
  const membership_sha256 = hex(await crypto.subtle.digest('SHA-256',bytes));
  return {...membership,membership_sha256,total_positions:600,
    qualified_existing_count:resolved.length,research_primary_count:chosenResearch.length,
    reserve_count:reserves.length,research_group_count:research.length,
    blocked_group_count:blocked,unselected_research_count:Math.max(0,research.length-chosenResearch.length-reserves.length),
    deep_research_authorized:false,batch_budget_approved:false,
    requested_spend_usd:null,estimated_spend_usd:null,
    jobs_dispatched:0,can_publish:false};
}
