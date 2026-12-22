/** Chart context is a view over the existing grant ledger. Selection grants bind
 * Recording IDs, while edition grants bind the edition itself. */
type Target = {recordingId:string};
type Grant = {targetMode:"edition"|"selection";editionId:string|null;targets:readonly Target[]};

export function isChartResearchSelection(targets:readonly Target[], recordingIds:readonly string[]):boolean {
 const ids=new Set(recordingIds);
 return targets.length>0&&targets.every(t=>ids.has(t.recordingId));
}

export function chartResearchGrants<T extends Grant>(grants:readonly T[],editionId:string,recordingIds:readonly string[]):T[] {
 return grants.filter(g=>g.targetMode==="edition"
  ?g.editionId===editionId
  :isChartResearchSelection(g.targets,recordingIds));
}
