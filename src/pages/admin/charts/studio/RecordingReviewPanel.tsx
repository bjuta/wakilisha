import { useState, type Dispatch, type SetStateAction } from "react";
import { SearchableSelect } from "@/components/design-system/primitives/SearchableSelect";
import { WkCheckbox } from "@/components/design-system/primitives/Checkbox";
import { WkDisclosure } from "@/components/design-system/primitives/Disclosure";
import { WkSelect } from "@/components/design-system/primitives/Select";
import { WkSearchField } from "@/components/design-system/primitives/Field";
import { WkButton } from "@/components/design-system/primitives/Button";
import { capturedRecordingEvidenceUrl, rejectedAppearanceMatches, reviewPriorityUnits, validBatchEvidenceUrl,
  type ImportedAppleSong } from "@/services/chartsPrivate/recordingReviewSuggestions";
import { RecordingReviewSheet, type RecordingReviewView } from "./RecordingReviewSheet";
import { type EvidenceRow, type Recording, type ReviewedAppearance, type DraftField, type DraftCredit,
  type Preview, type Coverage, type RegistryTrack, SOURCE_LABEL, FIELD_LABELS, DECLARATION,
  appearanceKey, fieldValue, fieldClass, currentReviewAppearances, DATE } from "./studioModel";

function formatAppearancePoints(row:ReviewedAppearance,coverage:Coverage[]) {
  const units=reviewPriorityUnits([row],coverage);
  return !currentReviewAppearances([row],coverage).length?"Historical evidence":units===null?"Points unavailable":(units/200).toFixed(2)+" possible points";
}

interface RecordingReviewPanelProps {
  reviewOpen:boolean; busy:string; loading:boolean; canManageCharts:boolean; canManageRegistry:boolean; pendingBatch:boolean;
  reviewView:RecordingReviewView; setReviewView:(view:RecordingReviewView)=>void; onClose:()=>void; onDiscard:()=>void;
  savedRecordings:Recording[]; onUseSavedRecording:(recordingId:string)=>void;
  selected:EvidenceRow|null; editing:Recording|null; draftRows:ReviewedAppearance[]; draftSuggestions:ReviewedAppearance[];
  removedRows:ReviewedAppearance[]; rejectedRow:ReviewedAppearance|null; draftFields:DraftField[]; draftCredits:DraftCredit[];
  split:boolean; splitTitle:string; splitArtist:string; revoke:boolean; preview?:Preview; coverage:Coverage[];
  appearanceQuery:string; manualAppearances:EvidenceRow[]; importedApple:Record<string,ImportedAppleSong>;
  selectedTrack:RegistryTrack|null; registryQuery:string; registryMatches:RegistryTrack[];
  evidenceUrl:string; reviewNote:string; routineConfirmation:boolean; effectiveReviewNote:string; reviewConsent:boolean; error:string;
  toggleRow:(row:ReviewedAppearance,checked:boolean)=>void; setRejectedRow:(row:ReviewedAppearance|null)=>void;
  setAppearanceQuery:(value:string)=>void; toReviewAppearance:(row:EvidenceRow)=>ReviewedAppearance|null;
  setSplit:(value:boolean)=>void; setSplitTitle:(value:string)=>void; setSplitArtist:(value:string)=>void;
  setRevoke:(value:boolean)=>void; setReviewConsent:(value:boolean)=>void; setReviewNote:(value:string)=>void; setEvidenceUrl:(value:string)=>void;
  lookupApple:()=>Promise<void>; applyImportedApple:()=>void; editField:(field:string,value:string)=>void;
  editCredit:(key:string,patch:Partial<Pick<DraftCredit,"name"|"role">>)=>void;
  setDraftCredits:Dispatch<SetStateAction<DraftCredit[]>>; setSelectedTrack:(track:RegistryTrack|null)=>void;
  setRegistryQuery:(query:string)=>void; lookUpTrack:()=>Promise<void>; commitReview:()=>Promise<void>;
}

/** Render the recording-specific review; the route remains the owner of drafts and commands. */
export function RecordingReviewPanel({
  reviewOpen,busy,loading,canManageCharts,canManageRegistry,pendingBatch,reviewView,setReviewView,onClose,onDiscard,
  savedRecordings,onUseSavedRecording,selected,editing,draftRows,draftSuggestions,removedRows,rejectedRow,draftFields,draftCredits,split,splitTitle,splitArtist,revoke,preview,coverage,
  appearanceQuery,manualAppearances,importedApple,selectedTrack,registryQuery,registryMatches,evidenceUrl,reviewNote,routineConfirmation,effectiveReviewNote,reviewConsent,error,
  toggleRow,setRejectedRow,setAppearanceQuery,toReviewAppearance,setSplit,setSplitTitle,setSplitArtist,setRevoke,setReviewConsent,setReviewNote,setEvidenceUrl,
  lookupApple,applyImportedApple,editField,editCredit,setDraftCredits,setSelectedTrack,setRegistryQuery,lookUpTrack,commitReview
}:RecordingReviewPanelProps) {
  const [savedTarget,setSavedTarget]=useState("");
  return <RecordingReviewSheet open={reviewOpen} busy={!!busy} saving={busy==="save-determination"} onClose={onClose}
        onDiscard={onDiscard} view={reviewView} onViewChange={setReviewView}
        title={draftFields.find(f=>f.field==="title")?.value||selected?.title||"Recording Review"}
        artist={draftFields.find(f=>f.field==="artist_display")?.value||"Artist not supplied"}
        artwork={draftFields.find(f=>f.field==="artwork_url")?.value}
        revision={editing?.revision} selectedCount={draftRows.length}
        possiblePoints={reviewPriorityUnits(currentReviewAppearances(draftRows,coverage),coverage)}
        appearances={<>{!revoke&&<>
                {!editing&&savedRecordings.length>0&&<WkDisclosure summary="Use an Existing Recording" className="rounded-lg border border-wk-border p-3" triggerClassName="w-full min-h-11 text-left text-[13px] font-bold text-wk-brand" contentClassName="space-y-2 pt-2">
                  <p className="text-[12px] text-wk-text-muted">Already reviewed this recording? Find its saved identity and compare the selected appearances there. No new recording will be created.</p>
                  <SearchableSelect ariaLabel="Find a saved recording" searchPlaceholder="Search saved titles or Artists"
                    value={savedTarget} onChange={setSavedTarget} disabled={!!busy||loading||pendingBatch||!canManageCharts}
                    options={savedRecordings.map(record=>({value:record.recording_id,label:fieldValue(record,"title")||"Untitled recording",
                      description:[fieldValue(record,"artist_display"),...record.appearances.map(row=>SOURCE_LABEL[row.source_key]+" #"+row.rank)].join(" · ")}))}/>
                  <WkButton variant="soft" className="wk-button-sm" disabled={!savedTarget||!draftRows.length||!!busy||loading||pendingBatch||!canManageCharts}
                    onClick={()=>onUseSavedRecording(savedTarget)}>Use Saved Recording</WkButton>
                </WkDisclosure>}
                <p className="text-[12px] font-black text-wk-text">Selected appearances ({draftRows.length}) · {draftSuggestions.filter(a=>!draftRows.some(row=>appearanceKey(row)===appearanceKey(a))).length} possible matches</p>
                <p className="text-[11px] text-wk-text-muted">Keep earlier receipts. Choose one position per receipt and check the recording.</p>
                {draftRows.map(row=><div key={appearanceKey(row)} className="space-y-1 rounded-lg border border-wk-border p-2">
                  <WkCheckbox checked disabled={!!busy} onChange={value=>toggleRow(row,value)}>
                    <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{SOURCE_LABEL[row.source_key]} #{row.rank}</span>
                    <span className="block text-[12px] text-wk-text-soft">{row.title} · {row.artist??"Artist not supplied"}</span>
                    <span className="block text-[11px] text-wk-text-muted">{formatAppearancePoints(row,coverage)} · {DATE(row.observed_at)}</span>
                    </span>
                  </WkCheckbox>
                </div>)}
                {draftSuggestions.map(a=>{
                  if(draftRows.some(row=>appearanceKey(row)===appearanceKey(a)))return null;
                  return <div key={appearanceKey(a)} className="space-y-1 rounded-lg border border-wk-border p-2">
                    <WkCheckbox checked={false} disabled={!!busy||!!rejectedRow||draftRows.some(row=>row.receipt_id===a.receipt_id)}
                      onChange={value=>toggleRow(a,value)}>
                      <span className="min-w-0 flex-1">
                    <span className="block font-semibold">Possible match: {SOURCE_LABEL[a.source_key]} #{a.rank}</span>
                      <span className="block text-[12px] text-wk-text-soft">{a.title} · {a.artist??"Artist not supplied"}</span>
                      <span className="block text-[11px] text-wk-text-muted">{formatAppearancePoints(a,coverage)} · {DATE(a.observed_at)}</span>
                    </span>
                    </WkCheckbox>
                    {editing&&<WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy||loading||!!rejectedRow||split||revoke||!preview?.unresolved.some(row=>appearanceKey(row)===appearanceKey(a))}
                      onClick={()=>{setRejectedRow(a);setReviewView("evidence");setReviewNote("");setEvidenceUrl(capturedRecordingEvidenceUrl(a)??"");setReviewConsent(false);}}>Different Recording</WkButton>}
                  </div>;
                })}
                {!!draftRows.length&&<WkDisclosure className="rounded-lg border border-wk-border p-2" summary="Selected Source Evidence and Future Reuse" triggerClassName="w-full text-left text-[13px] font-bold text-wk-text" contentClassName="space-y-2 pt-2" defaultExpanded={true}>
                  {draftRows.map(row=><div key={appearanceKey(row)} className="space-y-1 border-b border-wk-border pb-2 last:border-0">
                    <p className="text-[12px] font-semibold text-wk-text">{SOURCE_LABEL[row.source_key]} #{row.rank}</p>
                  {capturedRecordingEvidenceUrl(row)&&<div className="flex flex-wrap items-center gap-2">
                    <a href={capturedRecordingEvidenceUrl(row)!} target="_blank" rel="noopener noreferrer" className="text-[12px] font-bold text-wk-brand underline">Open Recording Evidence</a>
                    <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy||evidenceUrl===capturedRecordingEvidenceUrl(row)} onClick={()=>{setEvidenceUrl(capturedRecordingEvidenceUrl(row)!);setReviewConsent(false);}}>{evidenceUrl===capturedRecordingEvidenceUrl(row)?"Evidence Selected":"Use This Link"}</WkButton>
                  </div>}
                  {row.provider_track_id?<WkCheckbox checked={row.reuse} disabled={!!busy}
                    onChange={value=>toggleRow({...row,reuse:value},true)}>
                    Reuse this exact provider ID in later weeks if the source labels still agree
                  </WkCheckbox>:<p className="text-[11px] text-wk-text-muted">Receipt-only review (no provider ID).</p>}
                  </div>)}
                </WkDisclosure>}
                {!!editing?.rejected_appearances?.length&&<div className="space-y-2 rounded-lg border border-wk-border p-3">
                  <p className="text-[12px] font-black text-wk-text">Remembered Different Recordings</p>
                  <p className="text-[11px] text-wk-text-muted">These associations were rejected for this recording only. You can review them again if the evidence changes or a decision needs correcting.</p>
                  {editing.rejected_appearances.map(a=>{
                    const row=preview?.unresolved.find(r=>rejectedAppearanceMatches(r,a,preview?.source_coverage??[]));
                    return <div key={appearanceKey(a)} className="space-y-1 border-t border-wk-border pt-2">
                      <p className="text-[12px] font-bold text-wk-text">{SOURCE_LABEL[a.source_key]} · {a.title} · {a.artist??"Artist not supplied"}</p>
                      <p className="text-[11px] text-wk-text-muted">{a.review_note}</p>
                      <a href={a.evidence_url} target="_blank" rel="noopener noreferrer" className="break-all text-[11px] text-wk-brand underline">Review evidence</a>
                      {row&&<WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy||loading||!!rejectedRow||draftRows.some(r=>appearanceKey(r)===appearanceKey(row))}
                        onClick={()=>{const appearance=toReviewAppearance(row);if(appearance)toggleRow(appearance,true);}}>Review Again</WkButton>}
                    </div>;
                  })}
                </div>}
                {removedRows.length>0&&<div className="space-y-2 rounded-lg border border-wk-border p-3">
                  <p className="text-[12px] text-wk-text-muted">You are removing {removedRows.length} reviewed appearance(s). Keep earlier evidence unless you need to correct the recording.</p>
                  {removedRows.map(row=><WkButton key={appearanceKey(row)} type="button" variant="ghost" className="wk-button-sm"
                    disabled={!!busy} onClick={()=>toggleRow(row,true)}>Restore {SOURCE_LABEL[row.source_key]} #{row.rank}</WkButton>)}
                  <WkCheckbox checked={split} disabled={!!busy} onChange={value=>{setSplit(value);setReviewConsent(false);}}>
                    Split removed appearances into a separate recording in the same save
                  </WkCheckbox>
                  {split&&<>
                    <label htmlFor="split-title" className="text-[12px] font-bold text-wk-text">Other recording title</label>
                    <input id="split-title" className={fieldClass} value={splitTitle} disabled={!!busy} onChange={e=>{setSplitTitle(e.target.value);setReviewConsent(false);}}/>
                    <label htmlFor="split-artist" className="text-[12px] font-bold text-wk-text">Other recording Artist credit</label>
                    <input id="split-artist" className={fieldClass} value={splitArtist} disabled={!!busy} onChange={e=>{setSplitArtist(e.target.value);setReviewConsent(false);}}/>
                  </>}
                </div>}
                <WkDisclosure className="rounded-lg border border-wk-border p-3" summary="Find Another Appearance" triggerClassName="w-full text-left text-[13px] font-bold text-wk-text" contentClassName="space-y-2 pt-3">
                  <WkSearchField value={appearanceQuery} onChange={setAppearanceQuery} ariaLabel="Find another appearance" placeholder="Search unresolved appearances"/>
                  <div className="max-h-64 divide-y divide-wk-border overflow-y-auto">
                    {manualAppearances.slice(0,30).map(row=><div key={appearanceKey(row)} className="flex flex-wrap items-center gap-2 py-2">
                      <div className="min-w-0 flex-1 text-[12px]"><p className="font-bold text-wk-text">{row.title} · {row.artist??"Artist not supplied"}</p><p className="text-wk-text-muted">{SOURCE_LABEL[row.source_key]} #{row.rank}</p></div>
                      <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy||loading||!!rejectedRow||draftRows.some(a=>a.receipt_id===row.receipt_id)}
                        onClick={()=>{const a=toReviewAppearance(row);if(a)toggleRow(a,true);}}>Add to Review</WkButton>
                    </div>)}
                    {appearanceQuery.trim()&&!manualAppearances.length&&<p className="text-[12px] text-wk-text-muted">No matching unresolved appearances.</p>}
                    {manualAppearances.length>30&&<p className="text-[12px] text-wk-text-muted">Refine your search to see more results.</p>}
                  </div>
                </WkDisclosure>
        </>}</>}
        details={<>{!revoke&&<>
                <h3 className="text-[12px] font-black text-wk-text">Recording metadata</h3>
                <p className="text-[11px] text-wk-text-muted">
                  Leave unknown fields blank. Matching source labels retain exact receipt provenance.
                  Other fields require the reviewed reference below. Apple results are reviewer-asserted, not canonical truth.
                </p>
                <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy||!currentReviewAppearances(draftRows,coverage).some(a=>a.source_key==="apple_ke"&&a.provider_track_id)}
                  onClick={()=>void lookupApple()}>Look up selected Apple song</WkButton>
                <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy||loading||!canManageCharts||
                  !currentReviewAppearances(draftRows,coverage).some(a=>a.source_key==="apple_ke"&&a.provider_track_id&&importedApple[a.provider_track_id])}
                  onClick={applyImportedApple}>Fill draft from imported Apple evidence</WkButton>
                {draftFields.filter(f=>f.field==="title"||f.field==="artist_display").map(f=><div key={f.field} className="space-y-1">
                  <label htmlFor={"determination-"+f.field} className="text-[12px] font-bold text-wk-text">{FIELD_LABELS[f.field]}</label>
                  <input id={"determination-"+f.field} className={fieldClass} value={f.value}
                    disabled={!!busy} onChange={e=>editField(f.field,e.target.value)}/>
                  {f.evidence&&<div className="space-y-1">
                    <p className="break-all text-[11px] text-wk-text-muted">
                      {f.evidence.kind==="receipt_observation"?"Exact receipt observation":f.evidence.url}
                    </p>
                    <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy}
                      onClick={()=>editField(f.field,f.value)}>Re-review field evidence</WkButton>
                  </div>}
                </div>)}
                <WkDisclosure className="rounded-lg border border-wk-border p-3" summary="Additional Recording Details" triggerClassName="w-full text-left text-[13px] font-bold text-wk-text" contentClassName="space-y-3 pt-3">
                {draftFields.filter(f=>f.field!=="title"&&f.field!=="artist_display").map(f=><div key={f.field} className="space-y-1">
                  <label htmlFor={"determination-"+f.field} className="text-[12px] font-bold text-wk-text">{FIELD_LABELS[f.field]}</label>
                  <input id={"determination-"+f.field} className={fieldClass} value={f.value}
                    disabled={!!busy} onChange={e=>editField(f.field,e.target.value)}/>
                  {f.evidence&&<div className="space-y-1">
                    <p className="break-all text-[11px] text-wk-text-muted">
                      {f.evidence.kind==="receipt_observation"?"Exact receipt observation":f.evidence.url}
                    </p>
                    <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy}
                      onClick={()=>editField(f.field,f.value)}>Re-review field evidence</WkButton>
                  </div>}
                </div>)}
                </WkDisclosure>
        </>}</>}
        credits={<>{!revoke&&<>
                <h3 className="text-[12px] font-black text-wk-text">Individual credits (optional)</h3>
                <p className="text-[11px] text-wk-text-muted">Add a name and role only when your reviewed evidence supports it. Do not split a combined Artist label by guessing.</p>
                {draftCredits.map((credit,i)=><div key={credit.key} className="space-y-2 rounded-lg border border-wk-border p-2">
                  <label htmlFor={"credit-name-"+i} className="text-[12px] font-bold text-wk-text">Credit name</label>
                  <input id={"credit-name-"+i} className={fieldClass} value={credit.name} disabled={!!busy}
                    onChange={event=>editCredit(credit.key,{name:event.target.value})}/>
                  <label htmlFor={"credit-role-"+i} className="text-[12px] font-bold text-wk-text">Credit role</label>
                  <WkSelect id={"credit-role-"+i} ariaLabel={"Credit role for "+(credit.name||"Artist")} value={credit.role} disabled={!!busy}
                    onChange={value=>editCredit(credit.key,{role:value as DraftCredit["role"]})}
                    options={[{value:"unresolved",label:"Role Not Determined"},{value:"primary",label:"Primary"},{value:"featured",label:"Featured"}]}/>
                  {credit.evidence&&<p className="break-all text-[11px] text-wk-text-muted">{credit.evidence.kind==="receipt_observation"?"Exact receipt observation":credit.evidence.url}</p>}
                  <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy}
                    onClick={()=>{setDraftCredits(old=>old.filter(item=>item.key!==credit.key));setReviewConsent(false);}}>Remove credit</WkButton>
                </div>)}
                <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy||draftCredits.length>=32}
                  onClick={()=>{setDraftCredits(old=>[...old,{key:crypto.randomUUID(),name:"",role:"unresolved"}]);setReviewConsent(false);}}>Add evidenced credit</WkButton>
        </>}</>}
        advanced={<>              {editing&&<WkCheckbox checked={revoke} disabled={!!busy||!!rejectedRow} onChange={value=>{
                setRevoke(value);setSplit(false);setReviewConsent(false);
              }}>Revoke this recording determination</WkCheckbox>}
          {!revoke&&<>
                <h3 className="text-[12px] font-black text-wk-text">Registry association (optional)</h3>
                <p className="text-[11px] text-wk-text-muted">No new Registry Track is created by this decision.</p>
                {selectedTrack&&<div className="space-y-1 rounded-lg border border-wk-border p-2">
                  <p className="break-all text-[12px] font-bold text-wk-text">{selectedTrack.title} · {selectedTrack.id}</p>
                  {canManageRegistry&&<WkButton type="button" disabled={!!busy} variant="ghost" className="wk-button-sm"
                    onClick={()=>{setSelectedTrack(null);setReviewConsent(false);}}>Remove association</WkButton>}
                </div>}
                {canManageRegistry&&<>
                  <p className="text-[12px] font-bold text-wk-text">Find an Existing Registry Recording</p>
                  <div className="flex gap-2">
                    <WkSearchField ariaLabel="Find an existing Registry recording" value={registryQuery} onChange={setRegistryQuery} disabled={!!busy}/>
                    <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy||registryQuery.trim().length<2}
                      onClick={()=>void lookUpTrack()}>Search</WkButton>
                  </div>
                  <div className="max-h-52 space-y-2 overflow-y-auto">
                    {registryMatches.map(track=><button type="button" key={track.id}
                      disabled={!!busy} onClick={()=>{setSelectedTrack(track);setReviewConsent(false);}}
                      className={"w-full rounded-xl border p-3 text-left text-[12px] "+(selectedTrack?.id===track.id?
                        "border-wk-brand bg-wk-brand-soft text-wk-text":"border-wk-border bg-wk-surface text-wk-text")}>
                      <span className="block font-black">{track.title}</span>
                      <span className="block break-all font-mono text-[10px] text-wk-text-muted">{track.id}</span>
                      <span className="block text-[11px] text-wk-text-muted">ISRC: {track.isrc??"Not recorded"}</span>
                    </button>)}
                  </div>
                </>}
          </>}
        </>}
        evidence={<>
              {!revoke&&draftRows.some(row=>capturedRecordingEvidenceUrl(row))&&<div className="space-y-2 rounded-lg border border-wk-border p-3">
                <p className="text-[12px] font-bold text-wk-text">Suggested recording evidence</p>
                <p className="text-[11px] text-wk-text-muted">Open the captured-ID reference and check the recording. Using a link does not confirm identity or replace existing field provenance.</p>
                {draftRows.map(row=>{
                  const href=capturedRecordingEvidenceUrl(row);
                  return href?<div key={appearanceKey(row)} className="flex flex-wrap items-center gap-2">
                    <a href={href} target="_blank" rel="noopener noreferrer" className="break-all text-[12px] font-bold text-wk-brand underline">Open {SOURCE_LABEL[row.source_key]} #{row.rank}</a>
                    <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy||loading||evidenceUrl===href}
                      onClick={()=>{setEvidenceUrl(href);setReviewConsent(false);}}>{evidenceUrl===href?"Evidence selected":"Use this link"}</WkButton>
                  </div>:null;
                })}
              </div>}
              {rejectedRow&&<div className="space-y-2 rounded-lg border border-wk-border p-3">
                <p className="text-[12px] font-black text-wk-text">Remember Different Recording</p>
                <p className="text-[12px] text-wk-text">{SOURCE_LABEL[rejectedRow.source_key]} #{rejectedRow.rank} · {rejectedRow.title} · {rejectedRow.artist??"Artist not supplied"}</p>
                <p className="text-[11px] text-wk-text-muted">Give evidence for why this appearance is a different recording. Only the rejection is saved; other draft edits are not saved. This appearance stays available for review elsewhere.</p>
                <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy} onClick={()=>{setRejectedRow(null);setReviewConsent(false);setReviewNote("");setEvidenceUrl(editing?.evidence_url??"");}}>Cancel Rejection</WkButton>
              </div>}
              <label htmlFor="studio-evidence" className="text-[12px] font-bold text-wk-text">Link To Recording Evidence</label>
              <input id="studio-evidence" type="url" className={fieldClass} value={evidenceUrl} disabled={!!busy}
                onChange={e=>{setEvidenceUrl(e.target.value);setReviewConsent(false);}} placeholder="https://… specific recording evidence"/>
              {routineConfirmation?<WkDisclosure summary="Review Note (Optional)" triggerClassName="w-full text-left text-[12px] font-bold text-wk-text" contentClassName="space-y-1 pt-2" defaultExpanded={!!reviewNote}>
                <label htmlFor="studio-note" className="sr-only">Review Note (Optional)</label>
              <textarea id="studio-note" rows={4} className={fieldClass} value={reviewNote} disabled={!!busy}
                onChange={e=>{setReviewNote(e.target.value);setReviewConsent(false);}}
                placeholder={routineConfirmation?"Add context only if needed.":"Explain the recording identity, any differences and the evidence for metadata not supplied in a chart receipt."}/>
              </WkDisclosure>:<>
                <label htmlFor="studio-note" className="text-[12px] font-bold text-wk-text">Evidence and Decision</label>
              <textarea id="studio-note" rows={4} className={fieldClass} value={reviewNote} disabled={!!busy}
                onChange={e=>{setReviewNote(e.target.value);setReviewConsent(false);}}
                placeholder={routineConfirmation?"Add context only if needed.":"Explain the recording identity, any differences and the evidence for metadata not supplied in a chart receipt."}/>
              </>}
              {routineConfirmation&&<p className="text-[11px] text-wk-text-muted">Your confirmation saves an audit note automatically. You do not need to type a note for routine recording reviews.</p>}
        </>}
        approval={<>
              <div className="space-y-2 rounded-xl border border-wk-border bg-wk-surface-raised p-3">
                <h3 className="text-[12px] font-black text-wk-text">Before You Approve</h3>
                <p className="text-[12px] text-wk-text">{rejectedRow?"Remember only the rejected association. Chart points stay unchanged.":revoke?"Remove this determination from scoring.":split?
                  "Save both recording revisions together.": "Save one recording and recalculate its chart contributions."}
                  {" "}Original evidence stays intact. Nothing is published.</p>
              </div>
        </>}
        footer={<>
          <div className="w-full space-y-1">
              {error&&<p role="alert" className="break-words text-[12px] font-semibold text-wk-danger">{error}</p>}
              {!revoke&&!rejectedRow&&(!draftFields.find(f=>f.field==="title")?.value.trim()||!draftFields.find(f=>f.field==="artist_display")?.value.trim())&&<div className="flex flex-wrap items-center gap-2 text-[12px] text-wk-text-muted">Recording title and Artist credit required. <WkButton variant="ghost" disabled={!!busy} onClick={()=>setReviewView("details")}>Edit Details</WkButton></div>}
              {!validBatchEvidenceUrl(evidenceUrl.trim())&&<p className="text-[12px] text-wk-text-muted">Add a specific recording evidence link before saving. <button type="button" className="font-semibold text-wk-brand underline" disabled={!!busy} onClick={()=>setReviewView("evidence")}>Add Evidence</button></p>}
              {!routineConfirmation&&effectiveReviewNote.length<40&&<p className="text-[12px] text-wk-text-muted">Explain this correction in at least 40 characters.</p>}
              {effectiveReviewNote.length>2000&&<p className="text-[12px] text-wk-warning">Shorten the review note to 2,000 characters or fewer.</p>}
              {(rejectedRow||revoke||split)&&<p className="text-[12px] font-semibold text-wk-warning">{rejectedRow?"Only the rejection will be saved. Other draft edits will not be saved.":revoke?"This removes the recording from scoring.":"This saves both recording revisions together."}</p>}
              <WkCheckbox className="w-full" checked={reviewConsent} disabled={!!busy} onChange={setReviewConsent}>{rejectedRow?"I have reviewed the evidence and confirmed that this is a different recording.":DECLARATION}</WkCheckbox>
          </div>
              <WkButton type="button" className="wk-button-sm shrink-0" disabled={!!busy||loading||!preview||
                !canManageCharts||pendingBatch||!reviewConsent||(!revoke&&!draftRows.length)||(!revoke&&!rejectedRow&&(!draftFields.find(f=>f.field==="title")?.value.trim()||!draftFields.find(f=>f.field==="artist_display")?.value.trim()))||effectiveReviewNote.length<40||effectiveReviewNote.length>2000||!validBatchEvidenceUrl(evidenceUrl.trim())}
                onClick={()=>void commitReview()}>
                {rejectedRow?"Save Rejection":revoke?"Revoke Determination":split?"Save Recording Split":"Save Determination"}
              </WkButton>
        </>}/>;
}
