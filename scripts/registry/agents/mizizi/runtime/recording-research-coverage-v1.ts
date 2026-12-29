/** Reporting only. Observed provider fields never confer canonical or media authority. */
export const RECORDING_RESEARCH_DIMENSIONS = [
  "identity","isrc","registry","release","duration","artwork","credits","preview","destination",
] as const;
export type RecordingResearchDimension = typeof RECORDING_RESEARCH_DIMENSIONS[number];
type Fact = {fields:Record<string,unknown>; standing:string; evidenceId?:string};
type Coverage = {dimension:RecordingResearchDimension; state:"unresolved"|"observed"|"contested"|"registry_present"|"registry_absent"|"registry_unchecked"|"registry_satisfied"|"registry_candidate"|"established_retained"|"outside_scope"|"stale";
  evidenceIds:string[]; missing:string[]; registryRefs?:string[]; reason?:string};

const required:Record<Exclude<RecordingResearchDimension,"registry">,readonly string[]> = {
  identity:["title","artist"], isrc:["isrc"], release:["releaseTitle","releaseDate"],
  duration:["durationMs"], artwork:["artworkAvailable"], credits:["composer","lyricist","producer","performer"],
  preview:["previewAvailable"], destination:["destinationAvailable"],
};
const present=(v:unknown)=>typeof v==="boolean"||typeof v==="number"&&Number.isFinite(v)&&v>0||
  typeof v==="string"&&v.trim().length>0;
const normalize=(v:unknown)=>typeof v==="string"?v.trim().normalize("NFKC").toLowerCase():String(v);
const detailKeys:Record<Exclude<RecordingResearchDimension,"registry">,readonly string[]>={
 identity:["title","artist"],isrc:["isrc"],
 release:["releaseTitle","releaseDate","releaseType","releaseUpc","trackNumber","discNumber","label","distributor"],
 duration:["durationMs"],artwork:["artworkAvailable","artworkRef"],
 credits:["composer","lyricist","producer","performer"],
 preview:["previewAvailable","previewRef"],destination:["destinationAvailable"],
};

/** Distinguishes factual availability from verified identity, rights and mutation authority.
 * Registry links must come from the authoritative reader, never a provider search result. */
function object(v:unknown):Record<string,unknown>{
 return v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
}
/** Trust only the exact server-bound reconciliation snapshot. Never a provider
 * observation, caller-supplied candidate or result from another determination. */
export function registrySatisfiedDimensionsV1(knowledge:Record<string,unknown>,subject:Record<string,unknown>):Set<string>{
 if(knowledge.contract!=="mizizi.recording_knowledge.v1"||knowledge.lookupStatus!=="confirmed"||
    knowledge.mutationAllowed!==false||knowledge.playbackAllowed!==false||
    knowledge.recordingId!==subject.recordingId||
    (subject.determinationEventId!==undefined&&knowledge.determinationEventId!==subject.determinationEventId)||
    (subject.determinationRevision!==undefined&&knowledge.determinationRevision!==subject.determinationRevision)||
    (subject.policySha!==undefined&&knowledge.policySha!==subject.policySha)||
    !Array.isArray(knowledge.dimensions)||!Array.isArray(knowledge.satisfiedDimensions))return new Set();
 return new Set(knowledge.dimensions.map(object).filter(x=>x.status==="registry_satisfied"&&
    typeof x.dimension==="string"&&(knowledge.satisfiedDimensions as unknown[]).includes(x.dimension)&&
    Array.isArray(x.facts)&&x.facts.some(f=>object(f).verified===true&&typeof object(f).registryRef==="string"))
    .map(x=>String(x.dimension)));
}
export function summarizeRecordingResearchCoverageV1(input:{
  known:Record<string,unknown>; activeRegistryLink:boolean|null; findings:readonly Fact[]; registryKnowledge?:unknown;
}):Coverage[]{
  return RECORDING_RESEARCH_DIMENSIONS.map(d=>{
    const k=object(input.registryKnowledge);
    const row=Array.isArray(k.dimensions)?k.dimensions.map(object).find(x=>x.dimension===d):undefined;
    if(row&&["registry_satisfied","contested","established_retained","outside_scope","supported","stale"].includes(String(row.status))){
      const refs=Array.isArray(row.facts)?[...new Set(row.facts.map(object).map(f=>f.registryRef).filter((x):x is string=>typeof x==="string"))]:[];
      const evidenceIds=Array.isArray(row.evidenceIds)?row.evidenceIds.filter((x):x is string=>typeof x==="string"):[];
      if(row.status!=="supported"||d==="registry")return {dimension:d,state:row.status==="supported"?"registry_candidate":row.status as Coverage["state"],registryRefs:refs,evidenceIds,
        reason:String(row.reason),missing:row.status==="registry_satisfied"||row.status==="established_retained"||row.status==="outside_scope"?[]:d==="registry"?["confirmedIdentity"]:[...required[d]]};
    }
    if(d==="registry"&&row)return {dimension:d,state:Array.isArray(k.candidates)&&k.candidates.length?"registry_candidate":"registry_absent",evidenceIds:[],missing:["confirmedIdentity"],reason:String(row.reason)};
    if(d==="registry")return {dimension:d,state:input.activeRegistryLink===null?"registry_unchecked":input.activeRegistryLink?"registry_present":"registry_absent",
      evidenceIds:[],missing:input.activeRegistryLink?[]:["activeRegistryLink"]};
    const keys=required[d];
    const facts=[{fields:input.known,standing:"existing"},...input.findings];
 const missing=keys.filter(k=>!facts.some(f=>f.standing!=="conflict"&&present(f.fields[k])));
    const contested=facts.some(f=>f.standing==="conflict"&&detailKeys[d].some(k=>present(f.fields[k]))) ||
      // Distinct credits can coexist. A conflict must be reported explicitly.
      (d!=="credits"&&keys.some(k=>new Set(facts.filter(f=>present(f.fields[k])).map(f=>normalize(f.fields[k]))).size>1));
    const evidenceIds=[...new Set(input.findings.filter(f=>detailKeys[d].some(k=>present(f.fields[k])))
      .flatMap(f=>f.evidenceId?[f.evidenceId]:[]))];
    return {dimension:d,state:contested?"contested":missing.length?"unresolved":"observed",evidenceIds,missing,
      reason:contested?"conflicting_evidence":missing.length?"no_verified_evidence":"private_evidence_retained"};
  });
}

/** Reuse a provider receipt only for dimensions it actually covered. A later
 * grant may request fields that were intentionally omitted from an earlier one. */
export function hasReusableProviderEvidenceV1(
 provider:string, dimensions:readonly string[]|null, receipts:readonly Record<string,unknown>[]
):boolean {
 const relevant:Record<string,Record<string,readonly string[]>>={
 apple_music:{identity:["title","artist"],isrc:["isrc"],release:["releaseTitle","releaseDate","releaseType","releaseUpc","trackNumber","discNumber","label","distributor"],
   duration:["durationMs"],artwork:["artworkAvailable","artworkRef"],credits:["composer"],preview:["previewAvailable","previewRef"],destination:["destinationAvailable"]},
  spotify:{identity:["title","artist"],isrc:["isrc"],release:["releaseTitle","releaseDate","releaseType","releaseUpc","trackNumber","discNumber","label","distributor"],
   duration:["durationMs"],artwork:["artworkAvailable","artworkRef"],preview:["previewAvailable","previewRef"],destination:["destinationAvailable"]},
  musicbrainz:{identity:["title","artist"],isrc:["isrc"],release:["releaseTitle","releaseDate","releaseUpc"],duration:["durationMs"]},
  // YouTube API results are deliberately never reusable retained evidence.
  web:{isrc:["isrc"],release:["releaseTitle","releaseDate","releaseUpc","label","distributor"],duration:["durationMs"],credits:["composer","lyricist","producer","performer"]}
 };
 // Conflicts are retained and block admission, but they do not answer the
 // question. The source-attempt journal separately prevents replaying a
 // completed lookup; this predicate is only about reusable conclusions.
 const prior=receipts.filter(r=>r.provider===provider&&r.standing==="candidate");
 if(!prior.length)return false;
 if(dimensions===null)return false;
 const fields=relevant[provider];
 if(!fields)return false;
 const has=(k:string)=>prior.some(r=>r.fields!==null&&typeof r.fields==="object"&&
  Object.prototype.hasOwnProperty.call(r.fields,k));
 const checked=(k:string)=>prior.some(r=>r.fields!==null&&typeof r.fields==="object"&&
  (r.fields as Record<string,unknown>)[k]===true);
 const relevantDimensions=dimensions.filter(d=>(fields[d]?.length??0)>0);
 if(!relevantDimensions.length)return false;
 return relevantDimensions.every(d=>{
  if(d==="release"&&checked("releaseDetailsChecked"))return true;
  if(d==="credits"&&checked("creditsChecked"))return true;
  if(d==="artwork")return prior.some(r=>{
   const f=r.fields as Record<string,unknown>;
   return f.artworkAvailable===false||f.artworkAvailable===true&&typeof f.artworkRef==="string";
  });
  if(d==="preview")return prior.some(r=>{
   const f=r.fields as Record<string,unknown>;
   return f.previewAvailable===false||f.previewAvailable===true&&typeof f.previewRef==="string";
  });
  return (fields[d]??[]).every(has);
 });
}

const providerFields:Record<string,Record<string,readonly string[]>>={
  apple_music:{identity:["title","artist"],isrc:["isrc"],release:["releaseTitle","releaseDate","releaseType","releaseUpc","trackNumber","discNumber","label","distributor","releaseDetailsChecked"],duration:["durationMs"],artwork:["artworkAvailable","artworkRef"],credits:["composer","creditsChecked"],preview:["previewAvailable","previewRef"],destination:["destinationAvailable"]},
  spotify:{identity:["title","artist"],isrc:["isrc"],release:["releaseTitle","releaseDate","releaseType","releaseUpc","trackNumber","discNumber","label","distributor","releaseDetailsChecked"],duration:["durationMs"],artwork:["artworkAvailable","artworkRef"],preview:["previewAvailable","previewRef"],destination:["destinationAvailable"]},
  musicbrainz:{identity:["title","artist"],isrc:["isrc"],release:["releaseTitle","releaseDate","releaseUpc"],duration:["durationMs"]},
  youtube:{isrc:["isrc"]},
  web:{isrc:["isrc"],release:["releaseTitle","releaseDate","releaseUpc","label","distributor"],duration:["durationMs"],credits:["composer","lyricist","producer","performer"]},
};
/** A provider is useful only when at least one in-scope requested field is
 * still unknown. A false availability value is known; it is not permission. */
export function providerCanAddEvidenceV1(provider:string,dimensions:readonly string[]|null,known:ReadonlySet<string>,registrySatisfied:ReadonlySet<string>=new Set()):boolean{
 const fields=providerFields[provider]; if(!fields)return false;
 if(dimensions===null)return true;
 return dimensions.some(d=>{
  if(registrySatisfied.has(d))return false;
  if((d==="release"&&known.has("releaseDetailsChecked"))||(d==="credits"&&known.has("creditsChecked")))return false;
  const keys=fields[d]; if(!keys)return false;
  // Check markers record an attempt; they never answer a field (for example,
  // a release check does not prove a UPC, and a generic credit is not a role).
  return keys.some(k=>!k.endsWith("Checked")&&!known.has(k));
 });
}
