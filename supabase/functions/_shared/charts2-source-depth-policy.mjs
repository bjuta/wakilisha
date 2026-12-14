// Edition source-depth qualification only. Never scoring or release authority.
// The scorer and SQL independently validate contiguous actual ranks and originals.
export const CHARTS2_EXPECTED_DEPTHS = Object.freeze({
  youtube_ke:100, mdundo_ke:100, apple_ke:100, audiomack_ke:100, shazam_ke:200,
});
export function charts2SourceDepthQualification(row) {
  if(!row||!Object.hasOwn(CHARTS2_EXPECTED_DEPTHS,row.source_key))return 'hold';
  const depth=CHARTS2_EXPECTED_DEPTHS[row.source_key];
  if(row.expected_depth!==depth||!Number.isSafeInteger(row.observed_depth))return 'hold';
  if(row.observed_depth===depth&&row.observed_status==='succeeded')return 'complete';
  if(row.source_key==='mdundo_ke'&&(row.observed_depth===98||row.observed_depth===99)&&
     row.observed_status==='partial_depth')return 'qualified_partial';
  return 'hold';
}
export function charts2SourceSetCoverage(rows) {
  if(!Array.isArray(rows)||rows.length!==5||
     new Set(rows.map(r=>r?.source_key)).size!==5||
     rows.some(r=>charts2SourceDepthQualification(r)==='hold'))
    return {state:'hold',expectedTotal:600,observedTotal:null};
  const observedTotal=rows.reduce((n,r)=>n+r.observed_depth,0);
  return {state:observedTotal===600?'complete':'qualified_partial',expectedTotal:600,observedTotal};
}
