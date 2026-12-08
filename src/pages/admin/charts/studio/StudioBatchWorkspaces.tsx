import { WkButton } from "@/components/design-system/primitives/Button";
import { useState } from "react";
import { Sheet } from "@/components/design-system/primitives/Sheet";
import { WkSurface } from "@/components/design-system/primitives/Surface";
import { WkCheckbox } from "@/components/design-system/primitives/Checkbox";
import { WkDisclosure } from "@/components/design-system/primitives/Disclosure";
import { SearchableSelect } from "@/components/design-system/primitives/SearchableSelect";
import { WkSearchField } from "@/components/design-system/primitives/Field";
import { buildRecordingConsolidation, discoverSavedRecordingPairs, buildUnifiedBatchChanges,
  reviewPriorityUnits, validBatchEvidenceUrl, unifiedBatchEvidenceNote, capturedRecordingEvidenceUrl,
  APPLE_BATCH_LIMIT, type UnifiedBatchCard } from "@/services/chartsPrivate/recordingReviewSuggestions";
import { type Recording, type Coverage, type SourceKey, fieldValue, FIELD_LABELS, SOURCE_LABEL,
  appearanceKey, fieldClass } from "./studioModel";

const BATCH_DECLARATION = "I have independently reviewed those recordings, their selected appearances and the evidence for those fields. Nothing is published.";
type AppleBatchChange = ReturnType<typeof buildUnifiedBatchChanges>[number];
export function SavedRecordingReconciliation({records,pairs,disabled,onSave}: {
  records:Recording[];pairs:ReturnType<typeof discoverSavedRecordingPairs>;disabled:boolean;
  onSave:(changes:ReturnType<typeof buildRecordingConsolidation>)=>void;
}) {
  const [compareOpen,setCompareOpen]=useState(false);
  const [keepId,setKeepId]=useState("");
  const [otherId,setOtherId]=useState("");
  const [url,setUrl]=useState("");
  const [note,setNote]=useState("");
  const [consent,setConsent]=useState(false);
  const [error,setError]=useState("");
  const keep=records.find(r=>r.recording_id===keepId),other=records.find(r=>r.recording_id===otherId);
  const choose=(a:string,b:string)=>{setKeepId(a);setOtherId(b);setConsent(false);setError("");setUrl("");setNote("");};
  const label=(r:Recording)=>fieldValue(r,"title")+" · "+fieldValue(r,"artist_display")+" · "+r.appearances.length+" appearances · "+r.recording_id.slice(0,8);
  return <WkSurface className="space-y-3 p-4" aria-label="Saved recording reconciliation">
    <WkDisclosure defaultExpanded={true} triggerClassName="flex w-full items-center justify-between gap-3 text-left text-[15px] font-black text-wk-text"
      summary={expanded=><><span>Possible Duplicate Recordings · {pairs.length}</span><span className="text-[12px] text-wk-text-muted">{expanded?"Collapse":"Expand"}</span></>}>
      <p className="pt-2 text-[12px] text-wk-text-muted">Compare saved recordings before combining them. Similar titles and credits do not prove they are the same recording.</p>
      <div className="max-h-64 divide-y divide-wk-border overflow-y-auto">
        {pairs.map(pair=>{const a=records.find(r=>r.recording_id===pair.first),b=records.find(r=>r.recording_id===pair.second);
          return a&&b?<div key={pair.first+":"+pair.second} className="flex flex-wrap items-center gap-2 py-2">
            <div className="min-w-0 flex-1 text-[12px] text-wk-text"><p>{label(a)}</p><p>{label(b)}</p><p className="text-wk-text-muted">{pair.reason}</p></div>
            <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={disabled} onClick={()=>{if(!keepId&&!otherId)choose(pair.first,pair.second);setCompareOpen(true);}}>Compare Recordings</WkButton>
          </div>:null;})}
        {!pairs.length&&<p className="py-2 text-[12px] text-wk-text-muted">No suggested duplicates. You can still compare two saved recordings below.</p>}
      </div>
      <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={disabled} onClick={()=>setCompareOpen(true)}>{keepId||otherId?"Resume Comparison":"Compare Two Saved Recordings"}</WkButton>
      <Sheet open={compareOpen} onClose={()=>setCompareOpen(false)} title="Compare Saved Recordings" side="right" maxWidth="3xl" dismissable={!disabled}
        footer={<div className="space-y-2">
          <WkCheckbox checked={consent} disabled={disabled||!keep||!other||keep===other} onChange={setConsent}>I reviewed both recordings and their evidence. They are the same recording. Nothing is published.</WkCheckbox>
          {error&&<p role="alert" className="text-[12px] text-wk-danger">{error}</p>}
          <WkButton type="button" className="wk-button-sm" disabled={disabled||!keep||!other||keep===other||!consent||!validBatchEvidenceUrl(url.trim())||note.trim().length<40||note.trim().length>2000} onClick={()=>{
            if(!keep||!other)return;
            try{onSave(buildRecordingConsolidation(keep,other,url,note));setConsent(false);setCompareOpen(false);}catch(e){setError(e instanceof Error?e.message:"Could not combine recordings.");setConsent(false);}
          }}>Confirm Same Recording</WkButton>
        </div>}>
      <div className="space-y-3">
        <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={disabled||(!keepId&&!otherId)} onClick={()=>choose("","")}>Clear Comparison</WkButton>
        <p className="text-[12px] font-bold text-wk-text">Recording to Keep</p>
        <SearchableSelect searchPlaceholder="Find a recording" ariaLabel="Recording to Keep" className="w-full" value={keepId} disabled={disabled} onChange={value=>choose(value,otherId)}
          options={records.map(r=>({value:r.recording_id,label:label(r),disabled:r.recording_id===otherId}))}/>
        <p className="text-[12px] font-bold text-wk-text">Recording to Combine</p>
        <SearchableSelect searchPlaceholder="Find a recording" ariaLabel="Recording to Combine" className="w-full" value={otherId} disabled={disabled} onChange={value=>choose(keepId,value)}
          options={records.map(r=>({value:r.recording_id,label:label(r),disabled:r.recording_id===keepId}))}/>
        {keep&&other&&keep!==other&&<>
          <div className="grid gap-3 sm:grid-cols-2">
            {[keep,other].map((r,i)=><div key={r.recording_id} className="min-w-0 space-y-1 rounded-lg border border-wk-border p-3 text-[12px] text-wk-text">
              <p className="font-bold">{i===0?"Keep":"Combine"}: {label(r)}</p>
              <p className="break-all text-wk-text-muted">{r.recording_id} · revision {r.revision}</p>
              <p>{r.canonical_track_id?"Registry association: "+r.canonical_track_id:"No Registry association"}</p>
              {r.appearances.map(a=><p key={appearanceKey(a)}>{SOURCE_LABEL[a.source_key]} #{a.rank} · {a.title} · {a.artist??"Artist not supplied"}{a.reuse?" · Approved for reuse":""}</p>)}
              {r.assertions.map((a,j)=><p key={j} className="break-words">{FIELD_LABELS[a.field]??a.field}: {typeof a.value==="object"?a.value.name+" ("+a.value.role+")":String(a.value)} <span className="text-wk-text-muted">({a.evidence.kind==="receipt_observation"?"Receipt evidence":a.evidence.url})</span></p>)}
              <a href={r.evidence_url} target="_blank" rel="noopener noreferrer" className="break-all font-bold text-wk-brand underline">Open reviewed evidence</a>
              <p className="break-words text-wk-text-muted">{r.review_note}</p>
            </div>)}
          </div>
          <p className="text-[12px] text-wk-text-muted">The first recording keeps its ID, title, and artist credit. We retain missing fields from the second recording. Both histories remain.</p>
          <p className="text-[12px] text-wk-text-muted">Shared source receipts, conflicting metadata, or incompatible Registry associations need separate review before combining.</p>
          <label htmlFor="merge-url" className="text-[12px] font-bold text-wk-text">Evidence Link</label>
          <input id="merge-url" type="url" className={fieldClass} value={url} disabled={disabled} onChange={e=>{setUrl(e.target.value);setConsent(false);setError("");}}/>
          <label htmlFor="merge-note" className="text-[12px] font-bold text-wk-text">Why These Are the Same Recording</label>
          <textarea id="merge-note" className={fieldClass} rows={3} value={note} disabled={disabled} onChange={e=>{setNote(e.target.value);setConsent(false);setError("");}}/>
        </>}
      </div>
      </Sheet>
    </WkDisclosure>
  </WkSurface>;
}


export function AppleBatchReview({cards,coverage,disabled,operationError,onSave}: {
  cards:UnifiedBatchCard[];coverage:Coverage[];disabled:boolean;operationError?:string;onSave:(changes:AppleBatchChange[])=>void;
}) {
  const [choices,setChoices]=useState<Record<string,{excluded:string[];reuse:boolean;accepted:boolean;evidenceUrl:string;note:string}>>({});
  const [consent,setConsent]=useState(false);
  const [error,setError]=useState("");
  const [open,setOpen]=useState(false);
  const [visible,setVisible]=useState(20);
  const [query,setQuery]=useState("");
  const defaults={excluded:[] as string[],reuse:false,accepted:false,evidenceUrl:"",note:""};
  const chosen=(id:string)=>choices[id]??defaults;
  const selected=cards.filter(c=>!c.hold&&chosen(c.id).accepted);
  const ready=cards.filter(c=>!c.hold);
  const held=cards.filter(c=>c.hold);
  const visibleReady=ready.filter(c=>(c.title+" "+c.artist).toLocaleLowerCase("en").includes(query.trim().toLocaleLowerCase("en")));
  const update=(id:string,change:Partial<typeof defaults>)=>{
    setChoices(old=>({...old,[id]:{...(old[id]??defaults),...change}}));
    setConsent(false);setError("");
  };
  const save=()=>{
    if(disabled||!consent)return;
    try {
      const selections=selected.map(c=>({id:c.id,reuse:chosen(c.id).reuse,
        rowKeys:c.rows.filter(r=>!chosen(c.id).excluded.includes(appearanceKey(r))).map(appearanceKey),
        evidenceUrl:chosen(c.id).evidenceUrl,
        note:chosen(c.id).note||unifiedBatchEvidenceNote(c,c.rows.filter(r=>!chosen(c.id).excluded.includes(appearanceKey(r))))}));
      onSave(buildUnifiedBatchChanges(cards,selections,coverage));
      setConsent(false);
    }catch(e){setError(e instanceof Error?e.message:"Could not prepare this batch.");setConsent(false);}
  };
  return <WkSurface className="space-y-3 p-4" aria-label="Bulk recording review">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h3 className="text-[15px] font-bold text-wk-text">Bulk Review</h3><p className="text-[12px] text-wk-text-muted">{ready.length} ready · {selected.length} selected · {held.length} need individual review</p></div>
      <WkButton type="button" className="wk-button-sm" disabled={disabled} onClick={()=>setOpen(true)}>{selected.length?"Resume Bulk Review":"Open Bulk Review"}</WkButton>
    </div>
    <Sheet open={open} onClose={()=>setOpen(false)} side="right" maxWidth="3xl" title="Bulk Recording Review"
      footer={<div className="space-y-2">
        {operationError&&<p role="alert" className="break-words text-[12px] text-wk-danger">{operationError}</p>}
        {error&&<p role="alert" className="text-[12px] text-wk-danger">{error}</p>}
        <p className="text-[12px] font-bold text-wk-text">{selected.length} of {APPLE_BATCH_LIMIT} selected</p>
        <WkCheckbox checked={consent} disabled={disabled||!selected.length} onChange={setConsent}>{BATCH_DECLARATION}</WkCheckbox>
        <div className="flex flex-wrap items-center gap-2">
          <WkButton type="button" className="wk-button-sm" disabled={disabled||!consent||!selected.length} onClick={save}>Save {selected.length} Reviewed Recording{selected.length===1?"":"s"}</WkButton>
          <WkButton type="button" variant="ghost" className="wk-button-sm" onClick={()=>setOpen(false)}>Close and Keep Selection</WkButton>
        </div>
        <p className="text-[11px] text-wk-text-muted">The selected batch saves together or not at all.</p>
      </div>}>
      <div className="space-y-3">
        <p className="text-[12px] text-wk-text-muted">Review across all five music sources. Import Apple evidence if available. Open each recording, check its metadata and choose its appearances. Select only after review. Save up to {APPLE_BATCH_LIMIT} recordings together.</p>
        <p className="text-[12px] font-bold text-wk-text" role="status">{selected.length} of {APPLE_BATCH_LIMIT} selected · {held.length} need individual review</p>
        <WkSearchField value={query} onChange={value=>{setQuery(value);setVisible(20);}} ariaLabel="Search bulk review" placeholder="Find a recording"/>
        <div className="space-y-3" aria-label="Bulk Review Recordings">
        {visibleReady.length===0&&<p className="text-[12px] text-wk-text-muted">No recordings are ready for bulk review in the current receipts.</p>}
        {visibleReady.slice(0,visible).map(card=>{
          const song=card.apple,c=chosen(card.id);
          const rows=card.rows.filter(r=>!c.excluded.includes(appearanceKey(r)));
          const points=reviewPriorityUnits(rows,coverage);
          const url=song?"https://itunes.apple.com/lookup?id="+song.id+"&country=ke":c.evidenceUrl;
          const note=c.note||unifiedBatchEvidenceNote(card,rows);
          const links=rows.flatMap(row=>{
            const href=capturedRecordingEvidenceUrl(row);
            return href?[{row,href}]:[];
          });
          const eligible=!!song||(validBatchEvidenceUrl(url.trim())&&note.trim().length>=40&&note.trim().length<=2000);
          return <WkDisclosure key={card.id} className="rounded-xl border border-wk-border p-3"
            triggerClassName="flex w-full items-center justify-between gap-3 text-left"
            summary={expanded=><><span className="min-w-0"><span className="block text-[13px] font-black text-wk-text">{card.title}</span>
              <span className="block text-[11px] text-wk-text-muted">{card.artist} · {rows.length} {rows.length===1?"source":"sources"} · {c.accepted?"Selected":"Needs review"}</span></span>
              <span className="shrink-0 text-right text-[12px] font-bold text-wk-text">{points===null?"—":(points/200).toFixed(2)} possible points<br/><span className="text-[11px] font-normal text-wk-text-muted">{expanded?"Collapse":"Expand"}</span></span></>}>
            <div className="space-y-3 border-t border-wk-border pt-3 mt-3">
              <dl className="grid gap-2 text-[12px] sm:grid-cols-2">
                {[["Recording title",card.title],["Artist display credit",card.artist],...(song?[["Release title",song.release],
                  ["Duration (milliseconds)",String(song.durationMs)],["Release date",song.releaseDate],["Apple song ID",song.id]]:[])].map(([label,value])=>
                  <div key={label}><dt className="text-wk-text-muted">{label}</dt><dd className="break-words font-semibold text-wk-text">{value}</dd></div>)}
              </dl>
              {song?<>
                <p className="text-[11px] text-wk-text-muted">ISRC, version, artwork and Registry association are not supplied by this import.</p>
                <a href={url} target="_blank" rel="noreferrer" className="break-all text-[12px] font-bold text-wk-brand underline">Apple Kenya recording evidence · {song.id}</a>
                <p className="text-[11px] text-wk-text-muted">Imported catalogue metadata supports identity, not chart position. Check the actual recordings behind these source appearances.</p>
              </>:<>
                <p className="text-[11px] text-wk-text-muted">Title and artist come from the captured receipts. Release, duration, ISRC, version and artwork are not asserted.</p>
                <label className="block space-y-1 text-[12px] font-bold text-wk-text">Link To Recording Evidence
                  <input type="url" className={fieldClass} value={c.evidenceUrl} disabled={disabled} placeholder="https://… specific recording evidence"
                    onChange={e=>update(card.id,{evidenceUrl:e.target.value,accepted:false})}/>
                </label>
                {validBatchEvidenceUrl(url.trim())&&<a href={url.trim()} target="_blank" rel="noreferrer" className="break-all text-[12px] font-bold text-wk-brand underline">Open recording evidence</a>}
                {links.length>0&&<div className="space-y-2 rounded-lg border border-wk-border p-3">
                  <p className="text-[12px] font-bold text-wk-text">Suggested recording evidence</p>
                  <p className="text-[11px] text-wk-text-muted">Links use captured provider IDs. Open and check the recording before accepting. The links are not independently verified.</p>
                  {links.map(({row,href})=><div key={appearanceKey(row)} className="flex flex-wrap items-center gap-2">
                    <a href={href} target="_blank" rel="noopener noreferrer" className="break-all text-[12px] font-bold text-wk-brand underline">Open {SOURCE_LABEL[row.source_key as SourceKey]} #{row.rank}</a>
                    <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={disabled||c.evidenceUrl===href}
                      onClick={()=>update(card.id,{evidenceUrl:href,accepted:false})}>{c.evidenceUrl===href?"Evidence selected":"Use this link"}</WkButton>
                  </div>)}
                </div>}
                {links.length===0&&<p className="text-[11px] text-wk-text-muted">No direct link can be safely generated from the selected provider IDs. Supply a specific recording reference.</p>}
              </>}
              <div className="space-y-1">
                {card.rows.map(row=>{
                  const key=appearanceKey(row),checked=!c.excluded.includes(key);
                  return <div key={key} className="rounded-lg border border-wk-border p-2">
                    <WkCheckbox checked={checked} disabled={disabled||(song?row.source_key==="apple_ke":key===appearanceKey(card.rows[0]))}
                      onChange={value=>update(card.id,{excluded:value?c.excluded.filter(k=>k!==key):[...c.excluded,key],
                        evidenceUrl:!value&&c.evidenceUrl===capturedRecordingEvidenceUrl(row)?"":c.evidenceUrl,note:"",accepted:false})}>
                      {SOURCE_LABEL[row.source_key as SourceKey]} #{row.rank} · {row.title} · {row.artist??"Artist not supplied"}
                    </WkCheckbox>
                    <p className="break-all text-[11px] text-wk-text-muted">{row.provider_track_id?"Provider ID: "+row.provider_track_id:"Exact receipt only"}</p>
                  </div>;
                })}
              </div>
              <div className="rounded-lg border border-wk-border p-3 text-[12px]">
                <p className="font-bold text-wk-text">Evidence and Decision</p>
                {song?<p className="mt-1 text-wk-text-muted">{note}</p>:<textarea aria-label="Evidence and decision" className={fieldClass+" mt-1"} rows={4} value={note} disabled={disabled}
                  onChange={e=>update(card.id,{note:e.target.value,accepted:false})}/>}
                <p className="mt-1 text-[11px] text-wk-text-muted">{song?"Exact title and artist labels retain receipt evidence where available. Other fields use the imported Apple reference.":"Keep the first receipt for title and artist evidence. Check the independent reference before selecting this recording."}</p>
              </div>
              <WkCheckbox checked={c.reuse} disabled={disabled} onChange={reuse=>update(card.id,{reuse,accepted:false})}>Reuse selected exact provider IDs if source labels still agree in later weeks</WkCheckbox>
              <WkCheckbox checked={c.accepted} disabled={disabled||!eligible||points===null||(!c.accepted&&selected.length>=APPLE_BATCH_LIMIT)}
                onChange={accepted=>update(card.id,{accepted})}>I have reviewed this recording and select it for the batch</WkCheckbox>
            </div>
          </WkDisclosure>;
        })}
        {visibleReady.length>visible&&<WkButton type="button" variant="ghost" className="wk-button-sm" onClick={()=>setVisible(n=>n+20)}>Show More Recordings ({visibleReady.length-visible} remaining)</WkButton>}
        {held.length>0&&<WkDisclosure className="rounded-xl border border-wk-border p-3" triggerClassName="w-full text-left text-[13px] font-bold text-wk-text"
          summary={expanded=>(expanded?"Hide":"Show")+" "+held.length+" recordings needing individual review"}>
          <div className="divide-y divide-wk-border pt-2">{held.map(c=><div key={c.id} className="py-2 text-[12px]">
            <p className="font-bold text-wk-text">{c.title} · {c.artist}</p><p className="text-wk-text-muted">{c.hold}</p>
          </div>)}</div>
        </WkDisclosure>}
        </div>
      </div>
    </Sheet>
  </WkSurface>;
}
