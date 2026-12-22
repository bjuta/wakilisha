/** Reporting only. Observed provider fields never confer canonical or media authority. */
export const RECORDING_RESEARCH_DIMENSIONS = [
  "identity","isrc","registry","release","duration","artwork","credits","preview","destination",
] as const;
export type RecordingResearchDimension = typeof RECORDING_RESEARCH_DIMENSIONS[number];
type Fact = {fields:Record<string,unknown>; standing:string; evidenceId?:string};
type Coverage = {dimension:RecordingResearchDimension; state:"unresolved"|"observed"|"contested"|"registry_present"|"registry_absent"|"registry_unchecked";
  evidenceIds:string[]; missing:string[]};

const required:Record<Exclude<RecordingResearchDimension,"registry">,readonly string[]> = {
  identity:["title","artist"], isrc:["isrc"], release:["releaseTitle","releaseDate"],
  duration:["durationMs"], artwork:["artworkAvailable"], credits:["credit"],
  preview:["previewAvailable"], destination:["destinationAvailable"],
};
const present=(v:unknown)=>typeof v==="boolean"||typeof v==="number"&&Number.isFinite(v)&&v>0||
  typeof v==="string"&&v.trim().length>0;
const normalize=(v:unknown)=>typeof v==="string"?v.trim().normalize("NFKC").toLowerCase():String(v);
const detailKeys:Record<Exclude<RecordingResearchDimension,"registry">,readonly string[]>={
 identity:["title","artist"],isrc:["isrc"],
 release:["releaseTitle","releaseDate","releaseType","releaseUpc","trackNumber","discNumber","label","distributor"],
 duration:["durationMs"],artwork:["artworkAvailable","artworkRef"],
 credits:["credit","composer","lyricist","producer","performer"],
 preview:["previewAvailable","previewRef"],destination:["destinationAvailable"],
};

/** Distinguishes factual availability from verified identity, rights and mutation authority.
 * Registry links must come from the authoritative reader, never a provider search result. */
export function summarizeRecordingResearchCoverageV1(input:{
  known:Record<string,unknown>; activeRegistryLink:boolean|null; findings:readonly Fact[];
}):Coverage[]{
  return RECORDING_RESEARCH_DIMENSIONS.map(d=>{
    if(d==="registry")return {dimension:d,state:input.activeRegistryLink===null?"registry_unchecked":input.activeRegistryLink?"registry_present":"registry_absent",
      evidenceIds:[],missing:input.activeRegistryLink?[]:["activeRegistryLink"]};
    const keys=required[d];
    const facts=[{fields:input.known,standing:"existing"},...input.findings];
    const missing=keys.filter(k=>!facts.some(f=>f.standing!=="conflict"&&
      (present(f.fields[k])||(d==="credits"&&detailKeys.credits.some(key=>present(f.fields[key]))))));
    const contested=facts.some(f=>f.standing==="conflict"&&detailKeys[d].some(k=>present(f.fields[k]))) ||
      // Distinct credits can coexist. A conflict must be reported explicitly.
      (d!=="credits"&&keys.some(k=>new Set(facts.filter(f=>present(f.fields[k])).map(f=>normalize(f.fields[k]))).size>1));
    const evidenceIds=[...new Set(input.findings.filter(f=>detailKeys[d].some(k=>present(f.fields[k])))
      .flatMap(f=>f.evidenceId?[f.evidenceId]:[]))];
    return {dimension:d,state:contested?"contested":missing.length?"unresolved":"observed",evidenceIds,missing};
  });
}

/** Reuse a provider receipt only for dimensions it actually covered. A later
 * grant may request fields that were intentionally omitted from an earlier one. */
export function hasReusableProviderEvidenceV1(
 provider:string, dimensions:readonly string[]|null, receipts:readonly Record<string,unknown>[]
):boolean {
 const relevant:Record<string,Record<string,readonly string[]>>={
  apple_music:{identity:["title","artist"],isrc:["isrc"],release:["releaseTitle","releaseDate"],
   duration:["durationMs"],artwork:["artworkAvailable"],credits:["credit"],preview:["previewAvailable"],destination:["destinationAvailable"]},
  spotify:{identity:["title","artist"],isrc:["isrc"],release:["releaseTitle","releaseDate","releaseType"],
   duration:["durationMs"],artwork:["artworkAvailable"],credits:["credit"],preview:["previewAvailable"],destination:["destinationAvailable"]},
  musicbrainz:{identity:["title","artist"],isrc:["isrc"],release:["releaseTitle","releaseDate"],duration:["durationMs"],credits:["credit"]},
  web:{isrc:["isrc"],release:["releaseTitle","releaseDate"],duration:["durationMs"],credits:["credit"]}
 };
 const prior=receipts.filter(r=>r.provider===provider&&(r.standing==="candidate"||r.standing==="conflict"));
 if(!prior.length)return false;
 if(dimensions===null)return true;
 const fields=relevant[provider];
 if(!fields)return false;
 const keys=dimensions.flatMap(d=>fields[d]??[]);
 const has=(k:string)=>prior.some(r=>r.fields!==null&&typeof r.fields==="object"&&
  Object.prototype.hasOwnProperty.call(r.fields,k));
 const checked=(k:string)=>prior.some(r=>r.fields!==null&&typeof r.fields==="object"&&
  (r.fields as Record<string,unknown>)[k]===true);
 if(dimensions.includes("release")&&!checked("releaseDetailsChecked"))return false;
 if(dimensions.includes("credits")&&!checked("creditsChecked"))return false;
 return keys.filter(k=>(k!=="credit"||!checked("creditsChecked")) &&
  (!["releaseTitle","releaseDate","releaseType"].includes(k)||!checked("releaseDetailsChecked"))).every(k=>has(k));
}
