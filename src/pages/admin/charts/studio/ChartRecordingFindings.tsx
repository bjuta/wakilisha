import {useState} from "react";
import {WkButton} from "@/components/design-system/primitives/Button";
import {WkSelect} from "@/components/design-system/primitives/Select";
import {WkSurface} from "@/components/design-system/primitives/Surface";
import {RecordingResearchReview} from "@/pages/admin/review/mizizi/MiziziDurableCasesPanel";
import {loadDurableHeadquartersCasesV1,type HeadquartersDurableCase} from "@/services/miziziDurableCases";

export function ChartRecordingFindings({recordings}:{recordings:readonly {id:string;label:string}[]}){
 const [open,setOpen]=useState(false);
 const [cases,setCases]=useState<readonly HeadquartersDurableCase[]|null>(null);
 const [error,setError]=useState(false);
 const [loading,setLoading]=useState(false);
 const [selected,setSelected]=useState("");
 const load=async()=>{
  if(loading)return;
  setLoading(true);setError(false);
  try{setCases(await loadDurableHeadquartersCasesV1());}
  catch{setCases(null);setError(true);}
  finally{setLoading(false);}
 };
 const matches=cases?.filter(c=>c.subjectType==="recording"&&c.claimFamily==="recording_research"&&c.subjectId===selected)??[];
 return <WkSurface className="space-y-3 p-4">
  <h3 className="text-[16px] font-semibold text-wk-text">Retained research findings</h3>
  <p className="text-[13px] text-wk-text-muted">Inspect existing evidence for recordings in this edition.</p>
  <WkButton variant="soft" onClick={()=>{
   setOpen(!open);
   if(!open&&cases===null&&!loading)void load();
  }}>{open?"Close findings":"Review findings"}</WkButton>
  {open&&<>
   {loading&&<p role="status">Loading authorized research cases…</p>}
   {error&&<p role="alert">Research cases could not be verified. Check workspace access.</p>}
   <WkButton variant="ghost" disabled={loading} onClick={()=>void load()}>Refresh findings</WkButton>
   {cases!==null&&<>
    <WkSelect ariaLabel="Recording to review" value={selected} onChange={setSelected}>
     <option value="">Choose a recording</option>
     {recordings.map(r=><option key={r.id} value={r.id}>{r.label}</option>)}
    </WkSelect>
    {selected&&matches.length===0&&<p>No matching retained case in the authorized snapshot.</p>}
    {matches.map(c=><section key={c.caseId} className="space-y-2 rounded-xl border border-wk-border p-3">
     <p className="text-[12px] text-wk-text-muted">Case {c.caseId} · {c.state} · revision {c.caseRevision}</p>
     <RecordingResearchReview caseId={c.caseId}/>
    </section>)}
   </>}
  </>}
 </WkSurface>;
}
