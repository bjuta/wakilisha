import {useEffect,useState} from "react";
import {TextField,TextArea,Label,Input} from "react-aria-components";
import {chartResearchGrants,isChartResearchSelection} from "@/services/miziziChartResearchScope";
import {loadRecordingResearchObservations,type RecordingResearchObservation} from "@/services/miziziDurableCases";
import {WkButton} from "@/components/design-system/primitives/Button";
import {WkSurface} from "@/components/design-system/primitives/Surface";
import {WkSelect} from "@/components/design-system/primitives/Select";
import {WkCheckbox} from "@/components/design-system/primitives/Checkbox";
import {WkDisclosure} from "@/components/design-system/primitives/Disclosure";
import {
 RECORDING_DIMENSIONS,approveResearchGrant,loadResearchEditions,loadResearchGrants,loadRegistryExecutionAuthority,
 loadRegistryExecutionDecisions,loadRegistryExecutionOperations,issueRegistryExecutionAuthority,revokeRegistryExecutionAuthority,searchResearchTargets,
 startResearchGrant,revokeResearchGrant,admitResearchProviderLink,reviewResearchProfile,searchResearchArtists,
 findResearchArtwork,reviewResearchArtwork,type ResearchArtworkAsset,type ResearchArtistMatch,
 type RecordingDimension,type ResearchEdition,type ResearchGrant,type ResearchTarget,
 type RegistryExecutionAuthority,type RegistryExecutionDecision,type RegistryExecutionOperation
} from "@/services/miziziRecordingResearchGrants";

const fieldClass="wk-input rounded-xl border-wk-border bg-wk-surface p-2 text-wk-text";
const label=(t:ResearchTarget)=>[t.title,t.artist].filter(Boolean).join(" — ")||t.recordingId;
function ReasonInput({label,value,onChange}:{label:string;value:string;onChange:(v:string)=>void}){
 return <TextField value={value} onChange={onChange} className="block">
  <Label className="mb-1 block text-[13px] font-semibold text-wk-text">{label}</Label>
  <TextArea maxLength={1000} rows={3} className={fieldClass+" block w-full"} />
 </TextField>;
}
export function RecordingResearchGrantsPanel({chartScope,disabled=false}:{chartScope?:{editionId:string;rankingSha:string;recordingIds:readonly string[]};disabled?:boolean}={}){
 const chartEditionId=chartScope?.editionId;
 const [editions,setEditions]=useState<ResearchEdition[]>([]);
 const [grants,setGrants]=useState<ResearchGrant[]>([]);
 const [registryAuthority,setRegistryAuthority]=useState<RegistryExecutionAuthority[]>([]);
 const [registryOperations,setRegistryOperations]=useState<RegistryExecutionOperation[]>([]);
 const [registryExecution,setRegistryExecution]=useState<Record<string,RegistryExecutionDecision[]>>({});
 const [authorityGrant,setAuthorityGrant]=useState<string|null>(null);
 const [authorityReason,setAuthorityReason]=useState("");
 const [authorityOperationKeys,setAuthorityOperationKeys]=useState<string[]>([]);
 const [targets,setTargets]=useState<ResearchTarget[]>([]);
 const [selected,setSelected]=useState<Record<string,ResearchTarget>>({});
 const [mode,setMode]=useState<"edition"|"selection">("edition");
 const [editionId,setEditionId]=useState(chartScope?.editionId??"");
 const [scopeTargets,setScopeTargets]=useState<ResearchTarget[]|null>(null);
 const [scopeError,setScopeError]=useState(false);
 const [query,setQuery]=useState("");
 const [dimensions,setDimensions]=useState<RecordingDimension[]>([...RECORDING_DIMENSIONS]);
 const [hours,setHours]=useState(168);
 const [reason,setReason]=useState("");
 const [revokeId,setRevokeId]=useState<string|null>(null);
 const [revokeReason,setRevokeReason]=useState("");
 const [working,setBusy]=useState(false);
 const busy=working||disabled;
 const [loaded,setLoaded]=useState(false);
 const [notice,setNotice]=useState("");
 const [searching,setSearching]=useState(false);
 const [searchError,setSearchError]=useState(false);
 const [refresh,setRefresh]=useState(0);
 const [evidenceCase,setEvidenceCase]=useState<string|null>(null);
 const [evidence,setEvidence]=useState<readonly RecordingResearchObservation[]|null>(null);
 const [evidenceError,setEvidenceError]=useState(false);
 const [reviewEvidence,setReviewEvidence]=useState<string|null>(null);
 const [reviewReason,setReviewReason]=useState("");
 const [profileEvidence,setProfileEvidence]=useState<string|null>(null);
 const [profileFields,setProfileFields]=useState<string[]>([]);
 const [profileReason,setProfileReason]=useState("");
 const [profileArtist,setProfileArtist]=useState("");
 const [correctProfile,setCorrectProfile]=useState(false);
 const [artworkEvidence,setArtworkEvidence]=useState<string|null>(null);
 const [artworkAssets,setArtworkAssets]=useState<ResearchArtworkAsset[]>([]);
 const [artworkAsset,setArtworkAsset]=useState("");
 const [artworkReason,setArtworkReason]=useState("");
 const [artworkSearch,setArtworkSearch]=useState<"idle"|"loading"|"ready"|"error">("idle");
 useEffect(()=>{
  const url=evidence?.find(e=>e.evidenceId===artworkEvidence)?.fields.artworkRef;
  setArtworkAssets([]);setArtworkAsset("");
  if(typeof url!=="string"){setArtworkSearch("idle");return;}
  let live=true;setArtworkSearch("loading");
  void findResearchArtwork(url).then(rows=>{if(live){setArtworkAssets(rows);setArtworkSearch("ready");}},
   ()=>{if(live)setArtworkSearch("error");});
  return ()=>{live=false;};
 },[artworkEvidence,evidence]);
 const [artistMatches,setArtistMatches]=useState<ResearchArtistMatch[]>([]);
 const [artistSearchState,setArtistSearchState]=useState<"idle"|"loading"|"ready"|"error">("idle");
 useEffect(()=>{
  const row=evidence?.find(e=>e.evidenceId===profileEvidence);
  const name=row?.fields.artist;
  setArtistMatches([]);setProfileArtist("");
  if(typeof name!=="string"||!name){setArtistSearchState("idle");return;}
  let live=true;setArtistSearchState("loading");
  void searchResearchArtists(name).then(rows=>{
   if(live){setArtistMatches(rows.filter(a=>a.status==="active"));setArtistSearchState("ready");}
  },()=>{if(live)setArtistSearchState("error");});
  return ()=>{live=false;};
 },[profileEvidence,evidence]);
 useEffect(()=>{
  if(!evidenceCase)return;
  let live=true;setEvidence(null);setEvidenceError(false);
  void loadRecordingResearchObservations(evidenceCase).then(r=>{if(live)setEvidence(r);},
   ()=>{if(live)setEvidenceError(true);});
  return ()=>{live=false;};
 },[evidenceCase,refresh]);
 useEffect(()=>{
  let live=true;
  void Promise.all([loadResearchEditions(),loadResearchGrants()]).then(([e,g])=>{
   if(live){setEditions(e);setGrants(g);setLoaded(true);setEditionId(old=>chartEditionId||old||e[0]?.editionId||"");}
  },()=>{if(live){setLoaded(false);setNotice("Research grants could not be loaded for this account.");}});
  return ()=>{live=false;};
 },[refresh,chartEditionId]);
 useEffect(()=>{
  let live=true;
  void Promise.all([loadRegistryExecutionAuthority(),loadRegistryExecutionOperations()]).then(([rows,operations])=>{
   if(live){setRegistryAuthority(rows);setRegistryOperations(operations);}
  },()=>{if(live){setRegistryAuthority([]);setRegistryOperations([]);}});
  return ()=>{live=false;};
 },[refresh]);
 useEffect(()=>{
  let live=true;
  void Promise.all(grants.map(async g=>[g.id,await loadRegistryExecutionDecisions(g.id).catch(()=>[])] as const)).then(rows=>{
   if(live)setRegistryExecution(Object.fromEntries(rows));
  });
  return ()=>{live=false;};
 },[grants,refresh]);
 useEffect(()=>{
  if(!chartEditionId)return;
  let live=true;setScopeTargets(null);setScopeError(false);
  void searchResearchTargets("",chartEditionId).then(rows=>{
   if(live)setScopeTargets(rows);
  },()=>{if(live)setScopeError(true);});
  return ()=>{live=false;};
 },[chartEditionId,refresh]);
 useEffect(()=>{
  if(!loaded||mode!=="selection")return;
  let live=true;
  setSearching(true);setSearchError(false);
  const timer=window.setTimeout(()=>{
   void searchResearchTargets(query,editionId||null).then(rows=>{
    if(live){setTargets(rows);setSearching(false);}
   },()=>{if(live){setTargets([]);setSearching(false);setSearchError(true);}});
  },250);
  return ()=>{live=false;window.clearTimeout(timer);};
 },[loaded,query,editionId,mode]);
 const act=async(job:()=>Promise<unknown>,message:string)=>{
  if(busy)return;
  setBusy(true);setNotice("");
  try {await job();setNotice(message);setRefresh(n=>n+1);}
  catch {setNotice("Action could not be confirmed. Refresh and inspect the recorded state before retrying.");}
  finally {setBusy(false);}
 };
 const edition=editions.find(e=>e.editionId===(chartScope?.editionId??editionId)&&
  (!chartScope||e.rankingSha===chartScope.rankingSha))??null;
 const visibleGrants=chartScope?chartResearchGrants(grants,chartScope.editionId,chartScope.recordingIds):grants;
 const chosen=Object.values(selected);
 const valid=reason.trim().length>=12&&reason.trim().length<=1000&&(!chartScope||!!edition&&scopeTargets!==null)&&(mode==="edition"?!!edition:chosen.length>0&&(!chartScope||isChartResearchSelection(chosen,chartScope.recordingIds)));
 const toggle=(t:ResearchTarget)=>setSelected(old=>{
  const next={...old};
  if(next[t.recordingId])delete next[t.recordingId];
  else if(Object.keys(next).length<100)next[t.recordingId]=t;
  return next;
 });
 return <WkSurface className="mt-6 space-y-4 p-5" data-wk-recording-research-grants>
  <header><h2 className="text-[18px] font-semibold text-wk-text">Recording research grants</h2>
   <p className="text-[12px] text-wk-text-muted">Approve a bounded research scope, start it explicitly, or revoke an existing grant.</p></header>
  {notice&&<p role="status" className="text-[13px] text-wk-text">{notice}</p>}
  <WkButton variant="soft" disabled={busy} onClick={()=>setRefresh(n=>n+1)}>Refresh grants</WkButton>
  {loaded&&<>
   <section className="space-y-3" aria-label="Approve research grant">
    <h3 className="font-semibold text-wk-text">New grant</h3>
    {!chartScope&&<><div className="block text-wk-text">Target scope
     <WkSelect ariaLabel="Target scope" value={mode} onChange={v=>setMode(v as typeof mode)}>
      <option value="edition">Published chart edition</option><option value="selection">Selected recordings</option>
     </WkSelect>
    </div>
    <div className="block text-wk-text">Chart edition for research or selection
     <WkSelect ariaLabel="Chart edition for research or selection" value={editionId} onChange={v=>{setEditionId(v);setQuery("");}}>
      <option value="">All confirmed recordings</option>
      {editions.map(e=><option key={e.editionId} value={e.editionId}>{e.date} · {e.editionId}</option>)}
     </WkSelect>
    </div>
    </>}
    {chartScope&&<><p className="text-[13px] text-wk-text-muted">Chart edition · {edition?.date??"Not verified"}</p>
     {!edition&&<p role="alert">This edition could not be verified for research.</p>}
     {scopeError&&<p role="alert">Edition recordings could not be loaded. Refresh grants to retry.</p>}
     {scopeTargets===null&&!scopeError&&<p role="status">Loading edition recordings…</p>}
     <WkSelect ariaLabel="Research target scope" value={mode} onChange={v=>{setMode(v as typeof mode);setSelected({});setQuery("");}}>
      <option value="edition">Entire edition</option><option value="selection">Selected recordings in this edition</option>
     </WkSelect></>}
    {mode==="selection"&&<>
     <TextField value={query} onChange={setQuery} className="block">
      <Label className="mb-1 block text-[13px] text-wk-text">Search title, artist or Recording ID</Label>
      <Input className={fieldClass+" block w-full"} maxLength={100}/>
     </TextField>
     {searching&&<p role="status">Searching…</p>}
     {searchError&&<p role="alert">Search could not be verified.</p>}
     <div className="max-h-64 space-y-1 overflow-y-auto" aria-label="Matching recordings">
      {!searching&&targets.map(t=><WkCheckbox key={t.recordingId} className="block text-[13px]"
       checked={!!selected[t.recordingId]} disabled={!selected[t.recordingId]&&chosen.length>=100}
        onChange={()=>toggle(t)}>{label(t)} · rev {t.determinationRevision}</WkCheckbox>)}
     </div>
     <p className="text-[12px] text-wk-text-muted">{chosen.length} selected, up to 100.</p>
     {chosen.map(t=><div key={t.recordingId} className="flex gap-2 text-[12px] text-wk-text">
      {label(t)} <WkButton variant="ghost" className="wk-button-sm" onClick={()=>toggle(t)}>Remove</WkButton>
     </div>)}
    </>}
    <fieldset className="space-y-1"><legend className="font-semibold text-wk-text">Research dimensions</legend>
     {RECORDING_DIMENSIONS.map(d=><WkCheckbox key={d} className="mr-3 text-[13px]"
      checked={dimensions.includes(d)} disabled={d==="identity"} onChange={()=>
       setDimensions(old=>old.includes(d)?old.filter(x=>x!==d):[...old,d])}>{d.toUpperCase()}</WkCheckbox>)}
    </fieldset>
    <div className="block text-wk-text">Grant validity
     <WkSelect ariaLabel="Grant validity" value={hours} onChange={v=>setHours(Number(v))}>
      <option value={24}>24 hours</option><option value={168}>7 days</option><option value={720}>30 days</option>
     </WkSelect>
    </div>
    <ReasonInput label="Approval reason" value={reason} onChange={setReason}/>
    <p className="text-[12px] text-wk-text-muted">{mode==="edition"?"The published edition and its current determinations will be bound at approval.":"Selected Recording IDs and current determinations will be bound at approval."} The current research policy applies.</p>
    <WkButton disabled={busy||!valid} onClick={()=>void act(async()=>{
     await approveResearchGrant({edition:mode==="edition"?edition:null,ids:chosen.map(t=>t.recordingId),dimensions,
      expires:new Date(Date.now()+hours*3600000).toISOString(),reason});
     setReason("");setSelected({});
    },"Grant approved. Start it separately when ready.")}>Approve grant</WkButton>
   </section>
   <section className="space-y-3 border-t border-wk-border pt-4" aria-label="Recorded research grants">
    <h3 className="font-semibold text-wk-text">Recorded grants</h3>
    {visibleGrants.length===0&&<p>No matching grants recorded.</p>}
    {visibleGrants.map(g=><article key={g.id} className="space-y-2 rounded-xl border border-wk-border p-3 text-[13px] text-wk-text">
     <p className="font-semibold">{g.state} · {g.targetMode} · {g.targets.length} recordings</p>
     <p>{g.id} · Expires {new Date(g.expiresAt).toLocaleString()}</p>
     <p>{g.dimensions.join(", ")} · {g.reason}</p>
     {(()=>{
      const rows=registryExecution[g.id]??[];
      const count=(status:string)=>rows.filter(r=>r.status===status).length;
      const changed=rows.filter(r=>r.status==="verified"&&r.operationStatus==="succeeded"&&(r.affectedRows??0)>0);
      const pending=rows.filter(r=>r.status==="authorized"||r.status==="succeeded").length;
      const linked=rows.filter(r=>r.status==="verified"&&r.action==="registry.track.recording_research_link").length;
      const newlyAdmitted=rows.filter(r=>r.status==="verified"&&
       (r.action==="registry.track.recording_research_create"||r.action==="registry.release.recording_research_create")).length;
      const changedTracks=new Set(changed.filter(r=>r.trackId&&r.action!=="registry.release.recording_research_create")
       .map(r=>r.trackId).filter((v):v is string=>!!v)).size;
      const changedFields=changed.filter(r=>r.action==="track_field").length;
      const failed=count("failed"),conflicts=count("conflict"),needsCorrection=count("correction_required");
      const auth=registryAuthority.find(a=>a.status==="active"&&a.scope.research_grant_id===g.id);
      return <div className="space-y-1 rounded-lg bg-wk-surface-raised p-2">
       <p className="font-semibold">Registry execution · {pending} pending · {count("held")} held · {count("reused")} reused · {newlyAdmitted} newly admitted · {linked} linked · {count("verified")} verified · {changedTracks} Tracks changed · {changedFields} fields changed · {count("corrected")} corrected · {failed} failed · {conflicts} conflicts · {needsCorrection} need correction</p>
       <p className="text-wk-text-muted">Registry writes require separate scoped authority. Research completion does not mean a Registry change was made.</p>
       {auth?<div><p>Machine authority active until {new Date(auth.expiresAt).toLocaleString()} · {auth.reason}</p>
        <p>Authorized operations: {Array.isArray(auth.scope.operation_keys)?(auth.scope.operation_keys as string[]).join(", "):"none"}</p>
        <ReasonInput label="Revoke authority reason" value={authorityGrant===auth.id?authorityReason:""} onChange={setAuthorityReason}/>
        <WkButton variant="soft" disabled={busy||authorityGrant===auth.id&&authorityReason.trim().length<12} onClick={()=>{
         if(authorityGrant!==auth.id){setAuthorityGrant(auth.id);setAuthorityReason("");return;}
         void act(()=>revokeRegistryExecutionAuthority(auth.id,authorityReason),"Registry execution authority revoked.").then(()=>{setAuthorityGrant(null);setAuthorityReason("");});
        }}>{authorityGrant===auth.id?"Confirm revoke":"Revoke machine authority"}</WkButton>
       </div>:g.state==="active"&&<div className="space-y-2">
        {authorityGrant===g.id&&<>
         <p className="font-semibold">Choose the exact Registry operations to authorize</p>
         {registryOperations.filter(operation=>operation.enabled).map(operation=><WkCheckbox key={operation.operationKey}
          checked={authorityOperationKeys.includes(operation.operationKey)} disabled={busy}
          onChange={checked=>setAuthorityOperationKeys(old=>checked?[...new Set([...old,operation.operationKey])]:old.filter(key=>key!==operation.operationKey))}
          className="block text-[13px]">
          {operation.operationKey} · {operation.label}
         </WkCheckbox>)}
         {registryOperations.every(operation=>!operation.enabled)&&<p className="text-wk-text-muted">No operation has passed its isolated replay and is enabled yet.</p>}
         <ReasonInput label="Registry execution authority reason" value={authorityReason} onChange={setAuthorityReason}/>
        </>}
        <WkButton variant="soft" disabled={busy||authorityGrant===g.id&&(
         authorityReason.trim().length<12||authorityOperationKeys.length<1||!authorityOperationKeys.every(key=>registryOperations.some(op=>op.operationKey===key&&op.enabled)))} onClick={()=>{
         if(authorityGrant!==g.id){setAuthorityGrant(g.id);setAuthorityOperationKeys([]);setAuthorityReason("");return;}
         void act(()=>issueRegistryExecutionAuthority(g.id,authorityOperationKeys,new Date(Date.now()+60*60*1000).toISOString(),authorityReason),
          "One hour of Registry execution authority issued for the selected operations.").then(()=>{setAuthorityGrant(null);setAuthorityReason("");setAuthorityOperationKeys([]);});
        }}>{authorityGrant===g.id?"Confirm selected operations":"Issue Registry authority"}</WkButton>
       </div>}
       {rows.length>0&&<WkDisclosure summary="Registry decisions and receipts" triggerClassName="font-semibold text-wk-text">
        {rows.map(row=><div key={row.id} className="my-2 rounded border border-wk-border p-2">
         <p>{row.action} · {row.status} · {row.reasonCode}</p>
         <p>{row.recordingId} · {row.trackId??"no Track target"} · {row.provider??"—"} {row.providerTrackId??""}</p>
         <p>{row.reason}</p>
         <p>Before {JSON.stringify(row.before??null)} · current canonical {JSON.stringify(row.current??null)} · proposed {JSON.stringify(row.proposed??null)}</p>
         <p>Evidence {row.evidenceId??"—"} · operation {row.operationId??"—"} · attempt {row.executionAttempt} · verifier {row.verifierStatus??"pending"}</p>
         <p>Write receipt {row.canonicalWriteEventId??"—"} · correction receipt {row.correctionWriteEventId??"—"}</p>
         {row.correction!=null&&<p>Correction history {JSON.stringify(row.correction)}</p>}
        </div>)}
       </WkDisclosure>}
      </div>;
     })()}
     <p>{g.requestedAt?Object.entries(g.progress).map(([s,n])=>s+" "+n).join(" · ")||"Awaiting worker admission":"Not started"}</p>
     {g.knowledgeResult?.outcomes?<div className="overflow-x-auto">
      {g.knowledgeResult.historicalIsrc!==undefined&&<p>Current ISRC decisions {g.knowledgeResult.isrc} · Historical ISRC matches {g.knowledgeResult.historicalIsrc}</p>}
      <table className="w-full text-left text-[13px]">
       <caption className="mb-2 text-left font-semibold">Research outcomes by dimension</caption>
       <thead><tr className="border-b border-wk-border">
        {["Dimension","Discovered","Automatically applied","Registry reused","Awaiting review","Conflicting","Unavailable"].map(h=><th key={h} scope="col" className="px-2 py-2">{h}</th>)}
       </tr></thead>
       <tbody>{g.dimensions.map(d=>{
        const o=g.knowledgeResult?.outcomes?.[d];return o?<tr key={d} className="border-b border-wk-border">
         <th scope="row" className="px-2 py-2">{d}</th>
         {[o.discovered,o.automaticallyApplied,o.registrySatisfied??"—",o.awaitingReview,o.conflicting,o.unavailable].map((n,i)=><td key={i} className="px-2 py-2">{n}</td>)}
        </tr>:null;
       })}</tbody>
      </table>
      <p className="text-wk-text-muted">Counts are recordings. Discovered may overlap the outcome columns. Applied means private governed knowledge. Registry reuse identifies existing facts without new writes. Display and playback require separate authority.</p>
     </div>:g.knowledgeResult&&<p>Private knowledge decisions · ISRC {g.knowledgeResult.isrc??0} · Duration {g.knowledgeResult.duration??0}</p>}
     <WkDisclosure summary="Targets, evidence and job status" triggerClassName="font-semibold text-wk-text">
      {g.targets.map(t=>{
       const caseId=g.cohort?.find(c=>c.recordingId===t.recordingId)?.caseId;
       const reconciliation=g.knowledgeResult?.registryReconciliation?.find(r=>r.recordingId===t.recordingId&&
         r.determinationEventId===t.determinationEventId&&r.determinationRevision===t.determinationRevision);
       return <div key={t.recordingId} className="my-2 space-y-2 rounded-xl border border-wk-border p-2">
        <p>{label(scopeTargets?.find(row=>row.recordingId===t.recordingId)??t)} · rev {t.determinationRevision} · {g.jobs.find(j=>j.recordingId===t.recordingId)?.status??"not admitted"}</p>
        {reconciliation&&<div className="space-y-1">
         <p>Registry at reconciliation: {reconciliation.lookupStatus.replaceAll("_"," ")} · {reconciliation.candidateCount} candidates · {reconciliation.boundTrackId?"bound":"unlinked"}{reconciliation.collisionCount>0?" · cross-recording review required":""}</p>
         {g.dimensions.map(d=>{const outcome=reconciliation.dimensions[d];return outcome?<p key={d}>{d} · {outcome.status.replaceAll("_"," ")} · {outcome.reason.replaceAll("_"," ")}</p>:null;})}
        </div>}
        {caseId&&<WkButton variant="soft" className="wk-button-sm" onClick={()=>setEvidenceCase(evidenceCase===caseId?null:caseId)}>
         {evidenceCase===caseId?"Hide evidence":"View evidence"}</WkButton>}
        {caseId&&evidenceCase===caseId&&<div>
         {evidenceError?<p role="alert">Evidence could not be verified.</p>:evidence===null?<p role="status">Loading evidence…</p>:<>
          {g.dimensions.map(d=>{
           const keys:Record<RecordingDimension,string[]>={identity:["title","artist"],isrc:["isrc"],registry:[],
            release:["releaseTitle","releaseDate","releaseType","releaseUpc","trackNumber","discNumber","label","distributor"],duration:["durationMs"],
            artwork:["artworkAvailable","artworkRef"],credits:["credit","composer","lyricist","producer","performer"],preview:["previewAvailable","previewRef"],destination:["destinationAvailable"]};
           const rows=evidence.filter(e=>e.current&&(d==="registry"?!!e.registryTrackId:keys[d].some(k=>k in e.fields)));
           return <div key={d} className="mt-2">
            <p className="font-semibold">{d} · {d==="registry"?"See Registry authority":rows.some(e=>e.standing==="conflict")?"Contested":rows.length?"Observed":"Unresolved"}</p>
            {rows.map(e=><p key={e.evidenceId}>{e.provider} · {keys[d].filter(k=>k in e.fields).map(k=>k+" "+String(e.fields[k])).join(" · ")}
             {e.sourceRef.startsWith("https://")&&<> · <a className="text-wk-brand hover:underline" href={e.sourceRef} target="_blank" rel="noreferrer">Source</a></>}
             {d==="registry"&&g.state==="active"&&g.dimensions.includes("registry")&&e.registryTrackId&&e.standing==="candidate"&&
              ["apple_music","spotify","musicbrainz"].includes(e.provider)&&<>
               <WkButton variant="soft" className="wk-button-sm" disabled={busy} onClick={()=>{
                setReviewEvidence(reviewEvidence===e.evidenceId?null:e.evidenceId);setReviewReason("");
               }}>Review provider link</WkButton>
               {reviewEvidence===e.evidenceId&&<span className="block">
                <span>Confirm this provider object is the same version as Registry Track {e.registryTrackId}.</span>
                <ReasonInput label="Review reason" value={reviewReason} onChange={setReviewReason}/>
                <WkButton disabled={busy||reviewReason.trim().length<12} onClick={()=>void act(async()=>{
                 await admitResearchProviderLink(g.id,t.recordingId,e.evidenceId,reviewReason);
                 setReviewEvidence(null);setReviewReason("");
                },"Registry provider link verified.")}>Confirm and admit link</WkButton>
               </span>}
              </>}
              {d==="artwork"&&g.state==="active"&&g.dimensions.includes("registry")&&e.registryTrackId&&
               e.standing==="candidate"&&typeof e.fields.artworkRef==="string"&&<>
               <WkButton variant="soft" className="wk-button-sm" disabled={busy} onClick={()=>{
                setArtworkEvidence(artworkEvidence===e.evidenceId?null:e.evidenceId);setArtworkReason("");
               }}>Review existing artwork binding</WkButton>
               {artworkEvidence===e.evidenceId&&<span className="block space-y-2">
                <span>Only an independently cleared asset matching the retained Track artwork can be bound.</span>
                <WkSelect ariaLabel="Cleared artwork asset" value={artworkAsset} onChange={setArtworkAsset}>
                 <option value="">{artworkSearch==="loading"?"Searching…":"Select cleared asset"}</option>
                 {artworkAssets.map(a=><option key={a.id} value={a.id}>{a.slug} · {a.rights_status} · {a.country_code}</option>)}
                </WkSelect>
                {artworkSearch==="error"&&<span role="alert">Asset search could not be verified.</span>}
                {artworkSearch==="ready"&&!artworkAssets.length&&<span>No matching cleared asset.</span>}
                <ReasonInput label="Independent rights review reason" value={artworkReason} onChange={setArtworkReason}/>
                <WkButton disabled={busy||!artworkAsset||artworkReason.trim().length<12} onClick={()=>void act(async()=>{
                 await reviewResearchArtwork(g.id,t.recordingId,e.evidenceId,artworkAsset,artworkReason);
                 setArtworkEvidence(null);setArtworkReason("");
                },"Existing artwork binding verified.")}>Confirm binding</WkButton>
               </span>}
              </>}
              {d==="registry"&&g.state==="active"&&g.dimensions.includes("registry")&&e.registryTrackId&&
               e.standing==="candidate"&&["apple_music","spotify","musicbrainz"].includes(e.provider)&&<>
               <WkButton variant="soft" className="wk-button-sm" disabled={busy} onClick={()=>{
                setProfileEvidence(profileEvidence===e.evidenceId?null:e.evidenceId);
                setProfileFields([]);setProfileReason("");setProfileArtist("");setCorrectProfile(false);
               }}>Review Registry fields</WkButton>
               {profileEvidence===e.evidenceId&&<span className="block space-y-2">
                <span>Confirm the provider link first. Select only verified fields for Track {e.registryTrackId}.</span>
                {([["durationMs","duration"],["releaseTitle","release"],["releaseDate","release"],
                  ["releaseUpc","release"],["trackNumber","release"],["discNumber","release"],["primaryArtist","credits"]] as const)
                 .filter(([field,dim])=>g.dimensions.includes(dim)&&(field==="primaryArtist"?"artist" in e.fields:field in e.fields))
                 .map(([field])=><WkCheckbox key={field} className="block" checked={profileFields.includes(field)} onChange={()=>setProfileFields(old=>
                   old.includes(field)?old.filter(x=>x!==field):[...old,field])}>{field} · {String(e.fields[field==="primaryArtist"?"artist":field])}</WkCheckbox>)}
                {profileFields.includes("primaryArtist")&&<div className="block">Existing Registry Artist
                 <WkSelect ariaLabel="Existing Registry Artist" value={profileArtist} onChange={setProfileArtist}>
                  <option value="">{artistSearchState==="loading"?"Searching…":"Select the verified Artist"}</option>
                  {artistMatches.map(a=><option key={a.artist_id} value={a.artist_id}>{a.display_name} · {a.artist_slug}</option>)}
                 </WkSelect>
                 {artistSearchState==="error"&&<span role="alert">Artist search could not be verified.</span>}
                 {artistSearchState==="ready"&&!artistMatches.length&&<span>No active Artist matches.</span>}
                </div>}
                {e.registryReviewState&&<WkCheckbox className="block" checked={correctProfile} onChange={setCorrectProfile}>
                 Correct existing release date or UPC, or track or disc position
                </WkCheckbox>}
                {correctProfile&&e.registryReviewState&&<span className="block">
                 Current Registry values · date {e.registryReviewState.releaseDate??"—"} · UPC {e.registryReviewState.releaseUpc??"—"}
                 {" · "}track {e.registryReviewState.trackNumber??"—"} · disc {e.registryReviewState.discNumber??"—"}.
                 Select fields from one subject only.
                </span>}
                <ReasonInput label="Review reason" value={profileReason} onChange={setProfileReason}/>
                <WkButton disabled={busy||!profileFields.length||profileReason.trim().length<12||
                 (profileFields.includes("primaryArtist")&&!/^[0-9a-f-]{36}$/i.test(profileArtist))||
                 (correctProfile&&!((profileFields.every(f=>["releaseDate","releaseUpc"].includes(f))&&e.registryReviewState?.releaseFingerprint)||
                  (profileFields.every(f=>["trackNumber","discNumber"].includes(f))&&e.registryReviewState?.trackFingerprint)))}
                 onClick={()=>void act(async()=>{
                  await reviewResearchProfile(g.id,t.recordingId,e.evidenceId,profileFields,profileReason,
                   profileFields.includes("primaryArtist")?profileArtist:null,
                   correctProfile?(profileFields.every(f=>["releaseDate","releaseUpc"].includes(f))?
                    e.registryReviewState?.releaseFingerprint??null:e.registryReviewState?.trackFingerprint??null):null);
                  setProfileEvidence(null);setProfileFields([]);setProfileReason("");setProfileArtist("");setCorrectProfile(false);
                 },"Reviewed Registry fields verified.")}>Confirm selected fields</WkButton>
               </span>}
              </>}</p>)}
           </div>;
          })}
          <p className="text-wk-text-muted">Observations do not grant display or playback rights.</p>
         </>}
        </div>}
       </div>;
      })}
     </WkDisclosure>
     {g.revokeReason&&<p>Revocation: {g.revokeReason}</p>}
     {g.state==="active"&&<>
      {!g.requestedAt&&<WkButton disabled={busy} onClick={()=>void act(()=>startResearchGrant(g.id),"Research start requested.")}>Start research</WkButton>}
      <WkButton variant="soft" disabled={busy} onClick={()=>{setRevokeId(revokeId===g.id?null:g.id);setRevokeReason("");}}>Revoke grant</WkButton>
      {revokeId===g.id&&<div>
       <ReasonInput label="Revocation reason" value={revokeReason} onChange={setRevokeReason}/>
       <WkButton disabled={busy||revokeReason.trim().length<12} onClick={()=>void act(async()=>{
        await revokeResearchGrant(g.id,revokeReason);setRevokeId(null);setRevokeReason("");
       },"Grant revoked.")}>Confirm revocation</WkButton>
      </div>}
     </>}
    </article>)}
   </section>
  </>}
 </WkSurface>;
}

