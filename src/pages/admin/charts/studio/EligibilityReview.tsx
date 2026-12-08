import { useState } from "react";
import { WkSurface } from "@/components/design-system/primitives/Surface";
import { WkCheckbox } from "@/components/design-system/primitives/Checkbox";
import { WkSelect } from "@/components/design-system/primitives/Select";
import { WkButton } from "@/components/design-system/primitives/Button";
import { ELIGIBILITY_REASONS, appearanceKey, SOURCE_LABEL, fieldClass, type EvidenceRow, type EligibilityReason } from "./studioModel";

export function EligibilityReview({rows,excluded,disabled,onSave}:{rows:EvidenceRow[];excluded:boolean;disabled:boolean;onSave:(rows:EvidenceRow[],reason:EligibilityReason|"reconsidered",note:string,consent:boolean)=>void}){
  const [selected,setSelected]=useState<string[]>([]);
  const [reason,setReason]=useState<EligibilityReason|"">("");
  const [note,setNote]=useState("");
  const [consent,setConsent]=useState(false);
  const [page,setPage]=useState(0);
  const chosen=rows.filter(a=>selected.includes(appearanceKey(a)));
  const pageNumber=Math.min(page,Math.max(0,Math.ceil(rows.length/20)-1));
  const change=(key:string,checked:boolean)=>{setConsent(false);setSelected(old=>checked?(old.length<10?[...old,key]:old):old.filter(k=>k!==key));};
  const valid=chosen.length>0&&chosen.length===selected.length&&consent&&(excluded||!!reason)&&(reason!=="other_ineligible"||note.trim().length>=40)&&note.trim().length<=1750;
  return <WkSurface className="space-y-3 p-3" aria-label={excluded?"Excluded appearances":"Editorial eligibility review"}>
    <div><h3 className="text-[15px] font-black text-wk-text">{excluded?"Excluded Appearances":"Review Eligibility"}</h3>
      <p className="text-[12px] text-wk-text-muted">{excluded?"Reopen a reviewed exclusion if it deserves reconsideration. No points are awarded by reopening.":"Select up to ten appearances with the same reviewed reason. Genuine instrumental music, local recordings, covers and remixes are not automatically ineligible. Unselected appearances remain unresolved."}</p></div>
    <div className="max-h-[48dvh] divide-y divide-wk-border overflow-y-auto overscroll-contain">
      {rows.slice(pageNumber*20,(pageNumber+1)*20).map(row=>{const key=appearanceKey(row);const checked=selected.includes(key);return <div key={key} className="py-2">
        <WkCheckbox checked={checked} disabled={disabled||(!checked&&selected.length>=10)} onChange={value=>change(key,value)}>
          <span className="min-w-0 break-words"><span className="block text-[13px] font-semibold text-wk-text">{row.title}</span><span className="block text-[12px] text-wk-text-muted">{row.artist??"Artist not supplied"} · {SOURCE_LABEL[row.source_key]} #{row.rank}{excluded?" · "+(ELIGIBILITY_REASONS.find(r=>r.value===row.reason)?.label??row.reason):""}</span></span>
        </WkCheckbox></div>;})}
      {!rows.length&&<p className="py-3 text-[12px] text-wk-text-muted">No appearances in this filter.</p>}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2"><WkButton variant="ghost" disabled={pageNumber===0} onClick={()=>setPage(pageNumber-1)}>Previous</WkButton><span className="text-[12px] text-wk-text-muted">{rows.length?`${pageNumber*20+1}–${Math.min(rows.length,(pageNumber+1)*20)}`:"0"} of {rows.length} · {chosen.length} selected</span><WkButton variant="ghost" disabled={(pageNumber+1)*20>=rows.length} onClick={()=>setPage(pageNumber+1)}>Next</WkButton></div>
    {!excluded&&<WkSelect ariaLabel="Eligibility reason" value={reason||"unselected"} disabled={disabled} options={[{value:"unselected",label:"Choose reviewed reason"},...ELIGIBILITY_REASONS]} onChange={value=>{setReason(value==="unselected"?"":value as EligibilityReason);setConsent(false);}}/>}
    <div><label htmlFor="studio-eligibility-note" className="text-[12px] font-semibold text-wk-text">{reason==="other_ineligible"?"Evidence note (required)":"Review note (optional)"}</label><textarea id="studio-eligibility-note" rows={2} maxLength={1750} className={fieldClass} value={note} disabled={disabled} onChange={e=>{setNote(e.target.value);setConsent(false);}}/></div>
    <WkCheckbox checked={consent} disabled={disabled||!chosen.length} onChange={setConsent}>{excluded?"I have reviewed these exclusions and want to return them to identity review.":"I have reviewed the selected source appearances and confirm that the chosen reason applies to each. Their original source ranks remain unchanged."}</WkCheckbox>
    <div className="flex flex-wrap gap-2"><WkButton disabled={disabled||!valid} onClick={()=>{if(valid)onSave(chosen,excluded?"reconsidered":reason as EligibilityReason,note,consent);}}>{excluded?"Reopen Selected":"Exclude Selected"} ({chosen.length})</WkButton><WkButton variant="ghost" disabled={disabled||!chosen.length} onClick={()=>{setSelected([]);setConsent(false);}}>Clear Selection</WkButton></div>
  </WkSurface>;
}
