import { buildRedactedHeadquartersAuditV1 } from "@/services/miziziRedactedAudit";
import { useAdminUser } from "@/hooks/useAdminUser";
import { useCallback, useEffect, useState } from "react";
import { TextArea, TextField, Label } from "react-aria-components";
import { WkButton } from "@/components/design-system/primitives/Button";
import { WkCheckbox } from "@/components/design-system/primitives/Checkbox";
import { WkTextField } from "@/components/design-system/primitives/Field";
import { WkSurface } from "@/components/design-system/primitives/Surface";
import { WkZonedTimestamp } from "@/components/data-viz/WkZonedTimestamp";
import {
  beginMiziziCaseResearchV1,
  beginMiziziChartCaseResearchV1,
  CHART_CASE_RESEARCH_ACKNOWLEDGEMENT,
  bootstrapHeadquartersOwnerV1,
  canOfferInternalWorkspaceSetupV1,
  HeadquartersAuthorizationDeniedError,
  loadHeadquartersDashboardV1,
  loadHeadquartersCaseEventsV1,
  loadHeadquartersFactualNoteV1,
  type HeadquartersFactualNoteV1,
  loadHeadquartersChartArtistOriginV1,
  type HeadquartersChartArtistOrigins,
  type HeadquartersCaseEvent,
  type HeadquartersDashboardLoadV1,
  releaseWorkspaceHoldV1,
  startWorkspaceHoldV1,
  type HeadquartersDurableCase,
  type HeadquartersHold,
} from "@/services/miziziDurableCases";

type State = {kind:"loading"} | HeadquartersDashboardLoadV1;
const actionReason = (value:string) => value.trim().length>=12 && value.trim().length<=1000;

function ReasonField({value,onChange,label}:{value:string;onChange:(v:string)=>void;label:string}) {
  return <TextField aria-label={label} value={value} onChange={onChange} className="min-w-0">
    <Label className="mb-1 block text-[12px] font-semibold text-wk-text">{label}</Label>
    <TextArea rows={2} className="wk-input min-w-0 w-full resize-y rounded-xl border-wk-border bg-wk-surface p-3 text-[13px] text-wk-text" />
  </TextField>;
}

/** Read-only authenticated research Note lookup, scoped to a recorded case.
 * No private-table query, automatic note search, or claim of verification. */
function FactualNoteInspector({caseId}:{caseId:string}){
  const [noteId,setNoteId]=useState("");
  const [view,setView]=useState<{status:"idle"|"loading"|"unavailable"|"missing"|"ready";
    note?:HeadquartersFactualNoteV1}>({status:"idle"});
  const load=async()=>{
    if(view.status==="loading"||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(noteId))return;
    setView({status:"loading"});
    try{
      const note=await loadHeadquartersFactualNoteV1(caseId,noteId);
      setView(note?{status:"ready",note}:{status:"missing"});
    }catch{setView({status:"unavailable"});}
  };
  return <section aria-label="Private factual research note" className="mt-3 space-y-2 rounded-xl border border-wk-border p-3">
    <h4 className="text-[13px] font-semibold text-wk-text">Inspect Factual Research Note</h4>
    <p className="text-[12px] text-wk-text-muted">Enter the exact Note ID from its recorded research receipt. Only a signed-in steward can read a Note belonging to this case. Source claims are not independently verified.</p>
    <WkTextField ariaLabel="Factual Note ID" value={noteId}
      onChange={v=>{setNoteId(v.trim());setView({status:"idle"});}}
      placeholder="Note UUID" inputClassName="rounded-xl p-3 text-[13px]" autoComplete="off"/>
    <WkButton variant="soft" className="wk-button-sm" disabled={view.status==="loading"||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(noteId)}
      onClick={()=>void load()}>{view.status==="loading"?"Checking note…":"Inspect Exact Note"}</WkButton>
    {view.status==="missing"&&<p role="status" className="text-[12px] text-wk-text-muted">No accessible Note has that ID. No conclusion can be inferred.</p>}
    {view.status==="unavailable"&&<p role="alert" className="text-[12px] text-wk-danger">This Note could not be verified for this case. No information was disclosed.</p>}
    {view.status==="ready"&&view.note&&<div className="space-y-2 rounded-xl bg-wk-surface-raised p-3 text-[12px] text-wk-text">
      <p className="font-semibold">Recorded original Note · Not factually verified</p>
      <p>{view.note.fieldKey.replaceAll("_"," ")} · {view.note.noteKind.replaceAll("_"," ")} · {view.note.authorKind==="research_worker"?"Research worker":"Human author"}</p>
      <p className="whitespace-pre-wrap break-words">{view.note.noteText}</p>
      <p>Consultation: {view.note.consultationMethod.replaceAll("_"," ")} · Observed <WkZonedTimestamp value={view.note.observedAt}/></p>
      <p className="break-all">Source: <a href={view.note.sourceLocator} target="_blank" rel="noopener noreferrer" className="font-semibold underline">View recorded source</a></p>
      <p>Reviewer standing: {view.note.reviewDecision??"Not reviewed"} · Revision {view.note.reviewRevision}</p>
      <p className="break-all font-mono text-[11px] text-wk-text-muted">Note SHA-256: {view.note.noteSha256}</p>
    </div>}
  </section>;
}


/** Exact case-scoped private source evidence; never Registry canonical metadata. */
function ChartArtistOriginInspector({caseId,caseRevision}:{
 caseId:string;caseRevision:number;
}){
 const [view,setView]=useState<{status:"idle"|"loading"|"unavailable"|"ready";
   data?:HeadquartersChartArtistOrigins}>({status:"idle"});
 const inspect=async()=>{
  if(view.status==="loading")return;
  setView({status:"loading"});
  try{
   const data=await loadHeadquartersChartArtistOriginV1(caseId,caseRevision);
   setView({status:"ready",data});
  }catch{setView({status:"unavailable"});}
 };
 const data=view.status==="ready"?view.data:undefined;
 const reviewedNoteIds=new Set(data?.reviews.flatMap(review=>review.noteIds)??[]);
 return <section aria-label="Private chart Artist-origin research" className="mt-3 space-y-3 rounded-xl border border-wk-border p-3">
  <h4 className="text-[13px] font-semibold text-wk-text">Chart Artist Country-of-Origin Evidence</h4>
  <p className="text-[12px] text-wk-text-muted">Private original source claims and independent review for this exact chart case. A foreign or unknown Artist origin never blocks a chart entry or creates a canonical Registry Artist.</p>
  <WkButton variant="soft" className="wk-button-sm" disabled={view.status==="loading"}
   onClick={()=>void inspect()}>
   {view.status==="loading"?"Checking exact case evidence…":"Inspect Recorded Artist Origins"}
  </WkButton>
  {view.status==="unavailable"&&<p role="alert" className="text-[12px] text-wk-danger">The signed-in origin record could not be verified for this case and revision. No private source information was disclosed.</p>}
  {data&&<div className="space-y-3 text-[12px] text-wk-text">
   {data.notes.length===0&&data.reviews.length===0&&
    <p role="status" className="text-wk-text-muted">No Artist-origin research has been recorded. No country has been inferred.</p>}
   {data.reviews.map(review=><article key={review.creditKey} className="space-y-2 rounded-xl bg-wk-surface-raised p-3">
    <p className="font-semibold">{review.artistDisplay} · {review.creditRole}</p>
    <p>Independent review: {review.disposition} · {review.originIso2?"Origin ISO2 "+review.originIso2:"No supported origin ISO2"}</p>
    <p className="whitespace-pre-wrap">{review.reviewNote}</p>
    <p className="text-wk-text-muted">Review revision {review.reviewRevision} · Recorded <WkZonedTimestamp value={review.recordedAt}/></p>
    {data.notes.filter(note=>review.noteIds.includes(note.noteId)).map(note=>
     <div key={note.noteId} className="space-y-1 border-t border-wk-border pt-2">
      <p>Original source claim: {note.claimedOriginIso2??"Unresolved"} · Recorded, not independently verified by submission alone</p>
      <p className="whitespace-pre-wrap">{note.originalNote}</p>
      <p>Observed <WkZonedTimestamp value={note.observedAt}/></p>
      <a href={note.sourceLocator} target="_blank" rel="noopener noreferrer" className="break-all font-semibold underline">Inspect recorded source</a>
      <p className="break-all font-mono text-[11px] text-wk-text-muted">Note SHA-256: {note.noteSha256}</p>
     </div>)}
   </article>)}
   {data.notes.filter(note=>!reviewedNoteIds.has(note.noteId)).map(note=>
    <article key={note.noteId} className="space-y-2 rounded-xl bg-wk-surface-raised p-3">
     <p className="font-semibold">{note.artistDisplay} · {note.creditRole}</p>
     <p>Original Artist-origin claim · Awaiting independent review · Claimed ISO2 {note.claimedOriginIso2??"unknown"}</p>
     <p className="whitespace-pre-wrap">{note.originalNote}</p>
     <a href={note.sourceLocator} target="_blank" rel="noopener noreferrer" className="break-all font-semibold underline">Inspect recorded source</a>
     <p className="break-all font-mono text-[11px] text-wk-text-muted">Note SHA-256: {note.noteSha256}</p>
    </article>)}
  </div>}
 </section>;
}

/** The Registry queue above remains the source of review facts.
 * This panel only renders actual DB02 case/DB05 hold receipts from the
 * authenticated, capability-gated Data API. No heuristic review-to-case promotion.
 */
export function MiziziDurableCasesPanel() {
  const admin=useAdminUser();
  const canOfferSetup=canOfferInternalWorkspaceSetupV1(
    admin.loading,admin.can("manage_registry"),admin.can("manage_users"),
  );
  const [state,setState] = useState<State>({kind:"loading"});
  const [refreshToken,setRefreshToken] = useState(0);
  const [selectedCase,setSelectedCase] = useState<string|null>(null);
  const [timelineCase,setTimelineCase] = useState<string|null>(null);
  const [noteCase,setNoteCase] = useState<string|null>(null);
  const [originCase,setOriginCase] = useState<string|null>(null);
  const [timeline,setTimeline] = useState<readonly HeadquartersCaseEvent[]>([]);
  const [timelineError,setTimelineError] = useState(false);
  const [transitionReason,setTransitionReason] = useState("");
  const [chartResearchConsent,setChartResearchConsent] = useState(false);
  const [holdReason,setHoldReason] = useState("");
  const [bootstrapReason,setBootstrapReason] = useState("");
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState<string|null>(null);
  const reload=useCallback(()=>setRefreshToken(v=>v+1),[]);
  useEffect(()=>{
    let active=true;
    setState({kind:"loading"});
    void loadHeadquartersDashboardV1().then(
      result=>{if(active)setState(result);},
      ()=>{if(active)setState({kind:"unavailable"});},
    );
    return ()=>{active=false;};
  },[refreshToken]);
  useEffect(()=>{
    if(!timelineCase){setTimeline([]);setTimelineError(false);return;}
    let live=true;
    setTimelineError(false);
    void loadHeadquartersCaseEventsV1(timelineCase).then(
      events=>{if(live)setTimeline(events);},
      ()=>{if(live)setTimelineError(true);},
    );
    return ()=>{live=false;};
  },[timelineCase,refreshToken]);
  const takeAction=async (job:()=>Promise<void>,success:string)=>{
    if(busy)return;
    setBusy(true);setNotice(null);
    try {await job();setNotice(success);setSelectedCase(null);setTransitionReason("");setChartResearchConsent(false);setHoldReason("");reload();}
    catch(error){setNotice(error instanceof HeadquartersAuthorizationDeniedError
      ? "Your account is not authorized for that Headquarters action. No workspace changes were made."
      : "We could not confirm that change. Please check the recorded state before trying again.");}
    finally{setBusy(false);}
  };
  const downloadRedactedAudit=async()=>{
    if(busy || state.kind!=="ready")return;
    setBusy(true);setNotice("Preparing the verified redacted audit…");
    try {
      const payload=await buildRedactedHeadquartersAuditV1();
      const url=URL.createObjectURL(new Blob([payload],{type:"application/json;charset=utf-8"}));
      try {
        const anchor=document.createElement("a");
        anchor.href=url;
        anchor.download=`wakilisha-mizizi-audit-redacted-${new Date().toISOString().slice(0,10)}.json`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
      } finally {
        window.setTimeout(()=>URL.revokeObjectURL(url),0);
      }
      setNotice("Redacted case and Hold Writes audit prepared.");
    } catch {
      setNotice("We could not verify a complete audit. No file was exported.");
    } finally {setBusy(false);}
  };
  return <WkSurface className="mt-6 space-y-4 p-5" data-wk-mizizi-durable-cases>
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-[18px] font-semibold text-wk-text">Recorded Cases</h2>
        <p className="mt-1 text-[12px] text-wk-text-muted">Actual case, receipt, and Hold Writes records. Registry reviews remain separate.</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <WkButton variant="soft" className="wk-button-sm" onClick={reload} disabled={busy}>Refresh Records</WkButton>
        {state.kind==="ready" ? <WkButton variant="soft" className="wk-button-sm" onClick={()=>void downloadRedactedAudit()} disabled={busy}>Export Redacted Audit</WkButton> : null}
      </div>
    </header>
    {state.kind==="loading" ? <p role="status" className="text-[13px] text-wk-text-muted">Checking recorded case access…</p> : null}
    {state.kind==="unavailable" ? <p role="alert" className="text-[13px] text-wk-text-muted">
      We could not verify Headquarters case access. Refresh Records to try again. No workspace changes were made.
    </p> : null}
    {state.kind==="denied" ? <div className="space-y-3" role="status">
      <p className="text-[13px] text-wk-text-muted">No authorized internal Headquarters case view is available for this account. Existing Registry reviews remain accessible above.</p>
      {canOfferSetup ? <>
        <p className="text-[12px] text-wk-text-muted">First-owner setup is permitted only before the workspace has a member. If Headquarters is already initialized, request reviewed membership from its owner.</p>
        <ReasonField value={bootstrapReason} onChange={setBootstrapReason} label="Internal Workspace Setup Reason" />
        <WkButton variant="soft" disabled={busy||!actionReason(bootstrapReason)}
          onClick={()=>void takeAction(async()=>{await bootstrapHeadquartersOwnerV1(bootstrapReason);},"Internal workspace membership recorded.")}>
          Set Up Internal Workspace</WkButton>
      </> : <p className="text-[12px] text-wk-text-muted">Headquarters case access requires an authorized workspace membership. Request reviewed access from its owner.</p>}
    </div> : null}
    {state.kind==="ready" ? <>
      <p className="text-[12px] text-wk-text-muted">{state.cases.length} recorded cases in this page. Each state comes from DB02.</p>
      {state.cases.length===0 ? <p className="text-[13px] text-wk-text-muted">No durable Headquarters cases have been admitted here yet. Review counts are not case counts.</p> :
       <div className="space-y-3" role="list" aria-label="Durable Headquarters cases">
        {state.cases.map(item=><article key={item.caseId} role="listitem" className="rounded-xl border border-wk-border p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div><h3 className="text-[13px] font-semibold text-wk-text">{item.claimFamily.replaceAll("_"," ")}</h3>
              <p className="mt-1 text-[12px] text-wk-text-muted">{item.subjectType} · Case {item.caseId.slice(0,8)} · Revision {item.caseRevision}</p></div>
            <span className="text-[12px] font-semibold text-wk-text">{item.state.replaceAll("_"," ")} · {item.stage.replaceAll("_"," ")}</span>
          </div>
          <p className="mt-2 text-[12px] text-wk-text-muted">{item.receiptCount} linked receipts · Updated <WkZonedTimestamp value={item.updatedAt}/></p>
          <WkButton variant="ghost" className="wk-button-sm mt-2" disabled={busy}
            onClick={()=>setTimelineCase(timelineCase===item.caseId?null:item.caseId)}>
            {timelineCase===item.caseId?"Hide Case Journal":"View Recorded Case Journal"}
          </WkButton>
          {timelineCase===item.caseId ? <section aria-label="Immutable case event timeline" className="mt-3 space-y-2">
            {timelineError ? <p role="alert" className="text-[12px] text-wk-danger">The recorded case journal could not be verified.</p> : null}
            {!timelineError && timeline.length===0 ? <p role="status" className="text-[12px] text-wk-text-muted">Checking immutable case events…</p> : null}
            {timeline.map(event=><div key={event.eventId} className="rounded-xl border border-wk-border p-3">
              <p className="text-[12px] font-semibold text-wk-text">Revision {event.revision} · {event.stage.replaceAll("_"," ")}</p>
              <p className="mt-1 text-[12px] text-wk-text-muted">{event.reason}</p>
              <p className="mt-1 text-[11px] text-wk-text-muted">Recorded <WkZonedTimestamp value={event.recordedAt}/></p>
            </div>)}
          </section> : null}
          {item.claimFamily==="charts2_recording_investigation_v1" ? <>
            <WkButton variant="ghost" className="wk-button-sm mt-2" disabled={busy}
              onClick={()=>setNoteCase(noteCase===item.caseId?null:item.caseId)}>
              {noteCase===item.caseId?"Hide Factual Note":"Inspect Factual Note"}
            </WkButton>
            {noteCase===item.caseId ? <FactualNoteInspector key={item.caseId} caseId={item.caseId}/> : null}
            <WkButton variant="ghost" className="wk-button-sm mt-2" disabled={busy}
              onClick={()=>setOriginCase(originCase===item.caseId?null:item.caseId)}>
              {originCase===item.caseId?"Hide Artist Origins":"Inspect Artist Origins"}
            </WkButton>
            {originCase===item.caseId ?
              <ChartArtistOriginInspector key={item.caseId+":"+item.caseRevision}
                caseId={item.caseId} caseRevision={item.caseRevision}/> : null}
          </> : null}
          {item.reviewId ? <a className="mt-2 inline-block text-[12px] font-semibold text-wk-brand hover:underline"
            href={`/admin/review/queue?review=${encodeURIComponent(item.reviewId)}`}>Inspect Source Review</a> : null}
          {item.state==="open"&&item.stage==="triage" ? <div className="mt-3">
            <WkButton variant="soft" className="wk-button-sm" disabled={busy}
              onClick={()=>{setSelectedCase(selectedCase===item.caseId?null:item.caseId);setTransitionReason("");setChartResearchConsent(false);}}>
              {selectedCase===item.caseId?"Cancel Research Preparation":"Prepare Research"}</WkButton>
            {selectedCase===item.caseId ? <div className="mt-3 space-y-2">
              {item.claimFamily==="charts2_recording_investigation_v1" ? <>
                <p className="text-[12px] text-wk-text-muted">
                  This begins read-only investigation of the selected chart hypothesis.
                  The current five-source evidence is checked before the transition.
                  No research job, provider call, spending permission, Registry change or chart publication is approved.
                </p>
                <WkCheckbox checked={chartResearchConsent} disabled={busy}
                  onChange={setChartResearchConsent}>
                  {CHART_CASE_RESEARCH_ACKNOWLEDGEMENT}
                </WkCheckbox>
                <WkButton disabled={busy||!chartResearchConsent}
                  onClick={()=>void takeAction(async()=>{
                    await beginMiziziChartCaseResearchV1({
                      caseId:item.caseId,expectedRevision:item.caseRevision,
                      acknowledgement:CHART_CASE_RESEARCH_ACKNOWLEDGEMENT,
                    });
                  },"Chart research stage recorded. No worker or source access was authorized.")}>
                  Confirm Chart Research Stage
                </WkButton>
              </> : <>
                <ReasonField value={transitionReason} onChange={setTransitionReason} label="Reason to Begin Research" />
                <p className="text-[12px] text-wk-text-muted">This records the case stage. It does not approve a Registry change or queue a job by itself.</p>
                <WkButton disabled={busy||!actionReason(transitionReason)} onClick={()=>void takeAction(async()=>{
                  await beginMiziziCaseResearchV1({caseId:item.caseId,expectedRevision:item.caseRevision,reason:transitionReason});
                },"Research stage recorded in the case journal.")}>Confirm Research Stage</WkButton>
              </>}
            </div> : null}
          </div> : null}
        </article>)}
       </div>}
      <div className="space-y-3 border-t border-wk-border pt-4">
        <h3 className="text-[14px] font-semibold text-wk-text">Hold Writes</h3>
        <p className="text-[12px] text-wk-text-muted">Workspace holds block Registry write admission at the database, including requests from stale browser sessions. Research reads may continue.</p>
        {state.holds.filter(x=>x.status==="active").map(hold=><article key={hold.holdId} className="rounded-xl border border-wk-border p-3">
          <p className="text-[13px] font-semibold text-wk-text">Active: {hold.holdKey}</p>
          <p className="text-[12px] text-wk-text-muted">{hold.reason}</p>
          <WkButton variant="soft" className="wk-button-sm mt-2" disabled={busy||!actionReason(holdReason)}
            onClick={()=>void takeAction(async()=>{await releaseWorkspaceHoldV1(hold,holdReason);},"The selected workspace hold was released.")}>
            Release This Hold</WkButton>
        </article>)}
        <ReasonField value={holdReason} onChange={setHoldReason} label="Hold Writes Reason" />
        <WkButton variant="soft" disabled={busy||!actionReason(holdReason)} onClick={()=>void takeAction(async()=>{
          const key=`mizizi:workspace:hold:${crypto.randomUUID()}`;
          await startWorkspaceHoldV1(holdReason,key);
        },"Workspace Hold Writes is active.")}>Start Workspace Hold Writes</WkButton>
      </div>
    </> : null}
    {notice ? <p role="status" className="text-[12px] text-wk-text-muted">{notice}</p> : null}
  </WkSurface>;
}
