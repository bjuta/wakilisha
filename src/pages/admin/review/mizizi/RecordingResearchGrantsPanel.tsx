import {useEffect,useState} from "react";
import {WkButton} from "@/components/design-system/primitives/Button";
import {WkSurface} from "@/components/design-system/primitives/Surface";
import {
 RECORDING_DIMENSIONS,approveResearchGrant,loadResearchEditions,loadResearchGrants,searchResearchTargets,
 startResearchGrant,revokeResearchGrant,type RecordingDimension,type ResearchEdition,type ResearchGrant,type ResearchTarget
} from "@/services/miziziRecordingResearchGrants";

const fieldClass="wk-input rounded-xl border-wk-border bg-wk-surface p-2 text-wk-text";
const label=(t:ResearchTarget)=>[t.title,t.artist].filter(Boolean).join(" — ")||t.recordingId;
export function RecordingResearchGrantsPanel(){
 const [editions,setEditions]=useState<ResearchEdition[]>([]);
 const [grants,setGrants]=useState<ResearchGrant[]>([]);
 const [targets,setTargets]=useState<ResearchTarget[]>([]);
 const [selected,setSelected]=useState<Record<string,ResearchTarget>>({});
 const [mode,setMode]=useState<"edition"|"selection">("edition");
 const [editionId,setEditionId]=useState("");
 const [query,setQuery]=useState("");
 const [dimensions,setDimensions]=useState<RecordingDimension[]>([...RECORDING_DIMENSIONS]);
 const [hours,setHours]=useState(168);
 const [reason,setReason]=useState("");
 const [revokeId,setRevokeId]=useState<string|null>(null);
 const [revokeReason,setRevokeReason]=useState("");
 const [busy,setBusy]=useState(false);
 const [loaded,setLoaded]=useState(false);
 const [notice,setNotice]=useState("");
 const [searching,setSearching]=useState(false);
 const [searchError,setSearchError]=useState(false);
 const [refresh,setRefresh]=useState(0);
 useEffect(()=>{
  let live=true;
  void Promise.all([loadResearchEditions(),loadResearchGrants()]).then(([e,g])=>{
   if(live){setEditions(e);setGrants(g);setLoaded(true);setEditionId(old=>old||e[0]?.editionId||"");}
  },()=>{if(live){setLoaded(false);setNotice("Research grants could not be loaded for this account.");}});
  return ()=>{live=false;};
 },[refresh]);
 useEffect(()=>{
  if(!loaded)return;
  let live=true;
  setSearching(true);setSearchError(false);
  const timer=window.setTimeout(()=>{
   void searchResearchTargets(query,editionId||null).then(rows=>{
    if(live){setTargets(rows);setSearching(false);}
   },()=>{if(live){setTargets([]);setSearching(false);setSearchError(true);}});
  },250);
  return ()=>{live=false;window.clearTimeout(timer);};
 },[loaded,query,editionId]);
 const act=async(job:()=>Promise<unknown>,message:string)=>{
  if(busy)return;
  setBusy(true);setNotice("");
  try {await job();setNotice(message);setRefresh(n=>n+1);}
  catch {setNotice("Action could not be confirmed. Refresh and inspect the recorded state before retrying.");}
  finally {setBusy(false);}
 };
 const edition=editions.find(e=>e.editionId===editionId)??null;
 const chosen=Object.values(selected);
 const valid=reason.trim().length>=12&&reason.trim().length<=1000&&(mode==="edition"?!!edition:chosen.length>0);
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
    <label className="block text-wk-text">Target scope
     <select className={fieldClass} value={mode} onChange={e=>setMode(e.target.value as typeof mode)}>
      <option value="edition">Published chart edition</option><option value="selection">Selected recordings</option>
     </select>
    </label>
    <label className="block text-wk-text">Chart edition for research or selection
     <select className={fieldClass} value={editionId} onChange={e=>{setEditionId(e.target.value);setQuery("");}}>
      <option value="">All confirmed recordings</option>
      {editions.map(e=><option key={e.editionId} value={e.editionId}>{e.date} · {e.editionId}</option>)}
     </select>
    </label>
    {mode==="selection"&&<>
     <label className="block text-wk-text">Search title, artist or Recording ID
      <input className={fieldClass} value={query} maxLength={100} onChange={e=>setQuery(e.target.value)}/>
     </label>
     {searching&&<p role="status">Searching…</p>}
     {searchError&&<p role="alert">Search could not be verified.</p>}
     <div className="max-h-64 space-y-1 overflow-y-auto" aria-label="Matching recordings">
      {!searching&&targets.map(t=><label key={t.recordingId} className="block text-[13px] text-wk-text">
       <input type="checkbox" checked={!!selected[t.recordingId]} disabled={!selected[t.recordingId]&&chosen.length>=100}
        onChange={()=>toggle(t)}/> {label(t)} · rev {t.determinationRevision}
      </label>)}
     </div>
     <p className="text-[12px] text-wk-text-muted">{chosen.length} selected, up to 100.</p>
     {chosen.map(t=><div key={t.recordingId} className="flex gap-2 text-[12px] text-wk-text">
      {label(t)} <button type="button" onClick={()=>toggle(t)}>Remove</button>
     </div>)}
    </>}
    <fieldset className="space-y-1"><legend className="font-semibold text-wk-text">Research dimensions</legend>
     {RECORDING_DIMENSIONS.map(d=><label key={d} className="mr-3 inline-block text-[13px] text-wk-text">
      <input type="checkbox" checked={dimensions.includes(d)} disabled={d==="identity"} onChange={()=>
       setDimensions(old=>old.includes(d)?old.filter(x=>x!==d):[...old,d])}/> {d.toUpperCase()}
     </label>)}
    </fieldset>
    <label className="block text-wk-text">Grant validity
     <select className={fieldClass} value={hours} onChange={e=>setHours(Number(e.target.value))}>
      <option value={24}>24 hours</option><option value={168}>7 days</option><option value={720}>30 days</option>
     </select>
    </label>
    <label className="block text-wk-text">Approval reason
     <textarea className={fieldClass} value={reason} maxLength={1000} onChange={e=>setReason(e.target.value)}/>
    </label>
    <p className="text-[12px] text-wk-text-muted">{mode==="edition"?"The published edition and its current determinations will be bound at approval.":"Selected Recording IDs and current determinations will be bound at approval."} The current research policy applies.</p>
    <WkButton disabled={busy||!valid} onClick={()=>void act(async()=>{
     await approveResearchGrant({edition:mode==="edition"?edition:null,ids:chosen.map(t=>t.recordingId),dimensions,
      expires:new Date(Date.now()+hours*3600000).toISOString(),reason});
     setReason("");setSelected({});
    },"Grant approved. Start it separately when ready.")}>Approve grant</WkButton>
   </section>
   <section className="space-y-3 border-t border-wk-border pt-4" aria-label="Recorded research grants">
    <h3 className="font-semibold text-wk-text">Recorded grants</h3>
    {grants.length===0&&<p>No grants recorded.</p>}
    {grants.map(g=><article key={g.id} className="space-y-2 rounded-xl border border-wk-border p-3 text-[13px] text-wk-text">
     <p className="font-semibold">{g.state} · {g.targetMode} · {g.targets.length} recordings</p>
     <p>{g.id} · Expires {new Date(g.expiresAt).toLocaleString()}</p>
     <p>{g.dimensions.join(", ")} · {g.reason}</p>
     <p>{g.requestedAt?Object.entries(g.progress).map(([s,n])=>s+" "+n).join(" · ")||"Awaiting worker admission":"Not started"}</p>
     <details><summary>Targets and job status</summary>
      {g.targets.map(t=><p key={t.recordingId}>{t.recordingId} · rev {t.determinationRevision} · {g.jobs.find(j=>j.recordingId===t.recordingId)?.status??"not admitted"}</p>)}
     </details>
     {g.revokeReason&&<p>Revocation: {g.revokeReason}</p>}
     {g.state==="active"&&<>
      {!g.requestedAt&&<WkButton disabled={busy} onClick={()=>void act(()=>startResearchGrant(g.id),"Research start requested.")}>Start research</WkButton>}
      <WkButton variant="soft" disabled={busy} onClick={()=>{setRevokeId(revokeId===g.id?null:g.id);setRevokeReason("");}}>Revoke grant</WkButton>
      {revokeId===g.id&&<div>
       <label>Revocation reason<textarea className={fieldClass} value={revokeReason} maxLength={1000} onChange={e=>setRevokeReason(e.target.value)}/></label>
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
