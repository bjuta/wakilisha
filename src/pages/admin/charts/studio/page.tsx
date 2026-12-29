import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { charts2SourceSetCoverage } from "../../../../../supabase/functions/_shared/charts2-source-depth-policy.mjs";
import {MDUndo_ACK,buildMdundoPageForm} from "../../../../../supabase/functions/_shared/charts2-mdundo-page-upload.mjs";
import { YOUTUBE_EXPORT_ACK } from "../../../../../supabase/functions/_shared/charts2-youtube-official-export.mjs";
import { buildYouTubeOfficialExportForm } from "../../../../../supabase/functions/_shared/charts2-youtube-export-upload-form.mjs";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import { useAdminUser } from "@/hooks/useAdminUser";
import { WkSurface } from "@/components/design-system/primitives/Surface";
import { RecordingResearchGrantsPanel } from "@/pages/admin/review/mizizi/RecordingResearchGrantsPanel";
import { ChartRecordingFindings } from "./ChartRecordingFindings";
import { WkCheckbox } from "@/components/design-system/primitives/Checkbox";
import { WkDisclosure } from "@/components/design-system/primitives/Disclosure";
import { AdminCollectionHeader } from "@/components/design-system/admin/AdminCollectionHeader";
import { AdminChartsKpiCard } from "@/pages/admin/charts/components/AdminChartsKpiCard";
import { EditorialWorkflowRail } from "@/components/design-system/editorial/EditorialWorkflowRail";
import { WkSelect } from "@/components/design-system/primitives/Select";
import { WkSearchField } from "@/components/design-system/primitives/Field";
import { WkUploadField } from "@/components/design-system/primitives/UploadField";
import { WkButton } from "@/components/design-system/primitives/Button";
import { WkDatePicker } from "@/components/design-system/primitives/DateTimePicker";
import { WkStateBadge } from "@/components/design-system/primitives/StateBadge";
import { chooseRecordingDraft, type RecordingReviewView } from "./RecordingReviewSheet";
import { RecordingReviewPanel } from "./RecordingReviewPanel";
import { AppleBatchReview, SavedRecordingReconciliation } from "./StudioBatchWorkspaces";
import { ReviewQueueNavigation, type ReviewQueue } from "./ReviewQueueNavigation";
import { EligibilityReview } from "./EligibilityReview";
import { type SourceKey, type Tab, type EvidenceRow, type ReviewedAppearance, type FieldEvidence,
  type FieldAssertion, type Recording, type Determination, type DraftField, type DraftCredit,
  type EligibilityChange, type EligibilityReason, buildEligibilityChanges,
  type NativeReviewEntry, type StudioResponse, type RegistryTrack, type Probe, FIELD_LABELS, FIELD_KEYS,
  appearanceKey, recordingDraftKey, planExistingRecordingAttachment, currentReviewAppearances, refFor, fieldValue, SOURCES, SOURCE_LABEL, DATE, shorthand,
  fieldClass } from "./studioModel";
import { StudioChartMusicRow } from "@/components/admin/charts/StudioChartMusicRow";
import { loadVerifiedAppleChartSongs, type VerifiedAppleChartSong } from "@/services/chartsPrivate/appleCatalogReview";
import { suggestRecordingReviewGroups, buildRecordingReviewWorklist, reviewPriorityUnits, type RecordingReviewLead, APPLE_BATCH_LIMIT, buildUnifiedBatchCards, buildUnifiedBatchChanges, capturedRecordingEvidenceUrl, discoverCrossSourceReviewLeads, discoverSavedRecordingPairs, buildRecordingConsolidation, rejectedAppearanceMatches, recordingSplitActive, recordingReviewDecisionNote, parseAppleReviewImport, matchImportedAppleSong, type ImportedAppleSong, type ReviewedArtistAlias, type ReviewedArtist } from "@/services/chartsPrivate/recordingReviewSuggestions";

async function invokeStudio(mode:string,body:Record<string,unknown>|FormData = {}) {
  const {data,error}=await supabase.functions.invoke("charts2-capture?mode="+mode,{
    body,
  });
  if(error || !data?.ok) {
    let code=typeof data?.error==="string"?data.error:"";
    const context=(error as {context?:unknown}|null)?.context;
    if(!code&&context instanceof Response){
      try {const body=await context.clone().json();if(typeof body?.error==="string")code=body.error;} catch {/* Response may be empty. */}
    }
    if(/^charts2_[a-z_]+$/.test(code)){
      const messages:Record<string,string>={
        charts2_freeze_receipt_unqualified:"A source receipt does not meet the edition evidence requirements. Check the verified source coverage.",
        charts2_freeze_recording_authority_invalid:"The candidate has not passed recording and editorial closure checks. Review the current evidence.",
        charts2_determination_stale_eligibility:"The eligibility decision changed. Refresh before approving again.",
        charts2_determination_eligibility_conflict:"This appearance is already associated with a saved recording or excluded. Review that decision first.",
        charts2_determination_bad_credit:"Check the Artist credit names and roles.",
        charts2_determination_stale_revision:"This recording has changed. Close this draft and reopen the latest saved recording.",
        charts2_determination_stale_receipts:"The selected source receipts have changed. Review the current evidence before saving.",
        charts2_determination_evidence_required:"A specific HTTPS evidence link and valid review note are required.",
        charts2_determination_appearance_conflict:"An appearance is already assigned to another recording. Review the existing identity.",
        charts2_determination_receipt_position_conflict:"A recording cannot have two positions in one receipt. Review the competing positions.",
        charts2_determination_provider_conflict:"A provider ID is already assigned to another recording. Review the existing identity.",
        charts2_determination_bad_field_evidence:"Check the source or reviewed reference for each edited field.",
        charts2_determination_field_value_not_observed:"An edited field no longer matches its source evidence. Re-review that field.",
        charts2_determination_title_artist_required:"A reviewed recording title and Artist credit are required.",
      };
      throw new Error((messages[code]??"Charts Studio could not complete this action.")+" ("+code+")");
    }
    throw new Error(error?.message??"Charts Studio could not complete this action.");
  }
  return data;
}


type AppleBatchChange = ReturnType<typeof buildUnifiedBatchChanges>[number];
type DeterminationBatchChange = AppleBatchChange | ReturnType<typeof buildRecordingConsolidation>[number] | EligibilityChange;
type AppleBatchPayload = {request_id:string;expected_receipts:Determination["expected_receipts"];changes:DeterminationBatchChange[]};

// The exact immutable candidate is reviewed independently from the mutable preview.
type ReleaseRank = {
  position:number; recording_id:string; track_id:string|null; recording:Recording;
  score_points:string; source_count:number;
  source_contributions:Array<{source_key:SourceKey;rank:number;credit_points:string}>;
};
type ReleaseDisclosure = {confirmed_candidates:number;resolved_appearances:number;excluded_appearances:number;unresolved_appearances:number;conflicts:number;rank_100_cutoff_units:number;rank_101_units:number|null;boundary_gap_units:number|null;individual_at_or_above_cutoff_count:number;new_unassigned_only_upper_bound_units:number;outside_top100_candidates_with_upper_bound_at_or_above_cutoff:number;top100_candidates_with_possible_additional_units:number;mathematical_completeness_claimed:false};
type ReleaseReceipt = {source_key:SourceKey;observed_at:string;provider_updated_at:string|null;provider_week_ending_date:string|null};
type ExactRelease = {input_sha256:string;ranking_sha256:string;ranking:ReleaseRank[];disclosure:ReleaseDisclosure;source_receipts:ReleaseReceipt[]};
type PrivateFrozenEdition = ExactRelease & {id:string;public_edition_id:string;frozen_at:string;previous_freeze_id:string|null};
type WorkflowRead = {historical_ready?:boolean;historical_hold?:string|null;historical_snapshot?:boolean;historical_date_min?:string|null;historical_date_max?:string|null;freeze:PrivateFrozenEdition|null;edition?:{id:string;date:string;status:"draft"|"published"|"withdrawn"}|null;fresh?:boolean;hold?:string|null;can_publish:false;release_controls_enabled?:boolean;publisher_authorized?:boolean;recent_freezes?:Array<{id:string;frozen_at:string;date:string|null;status:string|null}>};
const FREEZE_APPROVAL="I approve freezing this exact 100-recording private chart candidate under Governed Editorial Closure v1. It will not publish.";
const PUBLISH_APPROVAL="I approve publishing this exact Kenya Top 100 edition.";
const HISTORICAL_APPROVAL="I approve publishing this exact retrospective Kenya Top 100 edition using the disclosed historical evidence dates.";
const WITHDRAW_APPROVAL="I approve withdrawing this exact Kenya Top 100 edition.";
const RELEASE_DIGEST=/^[a-f0-9]{64}$/;
const RELEASE_UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function assertExactRelease(value:ExactRelease) {
  if(!value||!RELEASE_DIGEST.test(value.input_sha256)||!RELEASE_DIGEST.test(value.ranking_sha256)||!Array.isArray(value.ranking)||value.ranking.length!==100||new Set(value.ranking.map(row=>row.recording_id)).size!==100||value.ranking.some((row,i)=>row.position!==i+1||!RELEASE_UUID.test(row.recording_id)||row.recording?.recording_id!==row.recording_id||!fieldValue(row.recording,"title")||!fieldValue(row.recording,"artist_display"))||value.disclosure?.conflicts!==0||value.disclosure?.mathematical_completeness_claimed!==false||!Array.isArray(value.source_receipts)||value.source_receipts.length!==5)throw new Error("The exact reviewed edition could not be verified. No approval was sent.");
  return value;
}
const RESEARCH_APPROVAL="Resume the existing private research request for these exact 100 Recordings.";
type RecordingResearchRead={
  configured:boolean;transport:"not_requested"|"accepted"|"unconfirmed"|"queued";runId?:number|null;
  result:null|{latest:boolean;dispatchReserved:boolean;progress:null|{
    requestId:string;total:number;admitted:boolean;counts:Record<string,number>;lastDispatchAttemptAt:string|null;
  }};
};
function RecordingAdminResearch({editionId,rankingSha256,recordings,disabled}:{editionId:string;rankingSha256:string;recordings:readonly {id:string;label:string}[];disabled:boolean}){
  const [view,setView]=useState<RecordingResearchRead|null>(null);
  const [consent,setConsent]=useState(false);
  const [pending,setPending]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [runId,setRunId]=useState<number|null>(null);
  const request=useCallback((action:"read"|"start")=>invokeStudio("studio_recording_research",{
    action,edition_id:editionId,ranking_sha256:rankingSha256,
    ...(action==="start"?{ack:RESEARCH_APPROVAL}:{})
  }) as Promise<RecordingResearchRead>,[editionId,rankingSha256]);
  const active=useRef(false);
  useEffect(()=>{
    let cancelled=false;
    const refresh=async()=>{
      if(active.current)return;
      active.current=true;
      try{const next=await request("read");if(!cancelled){setView(next);setError("");}}
      catch(e){if(!cancelled)setError(e instanceof Error?e.message:"Research progress unavailable.");}
      finally{active.current=false;}
    };
    void refresh();
    const timer=window.setInterval(()=>void refresh(),15000);
    return()=>{cancelled=true;window.clearInterval(timer);};
  },[request]);
  const operate=async(action:"read"|"start")=>{
    if(active.current||pending)return;
    active.current=true;setPending(true);setError("");
    try{
      const next=await request(action);setView(next);
      if(action==="start"){
        setConsent(false);
        if(next.runId)setRunId(next.runId);
        setNotice(next.transport==="queued"?"Research request queued for the server worker. Refresh progress to check execution.":
          next.transport==="accepted"?"Research request accepted by the worker dispatcher. Execution is not yet confirmed.":
          next.transport==="unconfirmed"?"The request was recorded, but dispatch is unconfirmed. Check progress before retrying.":
          "The existing request was retained. No additional dispatch was reserved.");
      }
    }catch(e){setError(e instanceof Error?e.message:"Research request unavailable.");}
    finally{active.current=false;setPending(false);}
  };
  const progress=view?.result?.progress;
  const counts=progress?.counts??{};
  const outstanding=!progress?.admitted||((counts.queued??0)+(counts.running??0)+(counts.retry_wait??0)>0);
  const cooldown=progress?.lastDispatchAttemptAt?Date.now()-Date.parse(progress.lastDispatchAttemptAt)<600000:false;
  return <section className="space-y-3 border-t border-wk-border pt-4">
    <h3 className="text-[18px] font-semibold">MIZIZI Recording research</h3>
    {view?.configured===false&&<p className="text-[13px] text-wk-warning">Research execution is not configured.</p>}
    {view?.configured&&view.result?.latest===false&&<p className="text-[13px] text-wk-text-muted">Only the current published edition can start research.</p>}
    {progress&&<>
      <p className="text-[13px]">{progress.admitted?"100 Recording jobs bound to this edition.":"Research request recorded; waiting for job admission."}</p>
      {progress.admitted&&<dl className="grid grid-cols-2 gap-2 text-[13px] sm:grid-cols-3">
        {Object.entries(counts).sort(([a],[b])=>a.localeCompare(b)).map(([status,count])=><div key={status}><dt className="text-wk-text-muted">{status.replaceAll("_"," ")}</dt><dd className="font-semibold">{count}</dd></div>)}
      </dl>}
      <p className="text-[12px] text-wk-text-muted">Job completion does not imply that every field was resolved or approved.</p>
    </>}
    {progress&&view?.configured&&view.result?.latest&&outstanding&&<>
      <WkCheckbox checked={consent} onChange={setConsent}>{RESEARCH_APPROVAL}</WkCheckbox>
      <WkButton disabled={disabled||pending||!consent||cooldown} onClick={()=>void operate("start")}>{progress?"Resume research":"Run Research"}</WkButton>
      {cooldown&&<p className="text-[12px] text-wk-text-muted">A recent dispatch attempt is recorded. Check progress before retrying.</p>}
    </>}
    <div className="flex flex-wrap items-center gap-3">
      <WkButton variant="ghost" disabled={pending||disabled} onClick={()=>void operate("read")}>Refresh progress</WkButton>
      <Link className="text-[13px] underline" to="/admin/review/mizizi">Open central MIZIZI workspace</Link>
    </div>
    {notice&&<p role="status" className="text-[13px] text-wk-text-muted">{notice} {runId&&<a className="underline" href={"https://github.com/bjuta/wakilisha/actions/runs/"+runId} target="_blank" rel="noreferrer">Worker run</a>}</p>}
    {error&&<p role="alert" className="text-[13px] text-wk-warning">{error}</p>}
    <RecordingResearchGrantsPanel disabled={disabled} chartScope={{editionId,rankingSha:rankingSha256,recordingIds:recordings.map(r=>r.id)}} />
    <ChartRecordingFindings recordings={recordings} />
  </section>;
}
function RecordingReleasePanel({blocked,busy,canReview,canPublish,operate}: {blocked:boolean;busy:string;canReview:boolean;canPublish:boolean;operate:(key:string,fn:()=>Promise<void>)=>Promise<void>}) {
  const [read,setRead]=useState<WorkflowRead|null>(null);
  const [candidate,setCandidate]=useState<(ExactRelease & {previous:string|null})|null>(null);
  const [consent,setConsent]=useState<"freeze"|"publish"|"publish_history"|"withdraw"|null>(null);
  const [selection,setSelection]=useState("");
  const [historicalDate,setHistoricalDate]=useState("");
  const disabled=blocked||!!busy;
  const getRead=async(id?:string)=>{
    const response=await invokeStudio("studio_recording_workflow",{action:"read",...(id?{freeze_id:id}:{})});
    const result=response.result as WorkflowRead;
    if(response.state!=="private_recording_workflow"||!result||result.can_publish!==false)throw new Error("Private edition readback is unavailable.");
    if(result.freeze){assertExactRelease(result.freeze);if(!RELEASE_UUID.test(result.freeze.id)||!/^charts2-recording-[a-f0-9]{64}$/.test(result.freeze.public_edition_id)||(id&&result.freeze.id!==id))throw new Error("Private edition readback differs.");}
    if(result.edition&&(!result.freeze||result.edition.id!==result.freeze.public_edition_id||!/^\d{4}-\d{2}-\d{2}$/.test(result.edition.date)||!["draft","published","withdrawn"].includes(result.edition.status)))throw new Error("Edition readback differs.");
    setRead(result);setSelection(result.freeze?.id??"");setHistoricalDate(result.edition?.date??"");return result;
  };
  const loadFreeze=(id?:string)=>void operate("read-private-freeze",async()=>{setConsent(null);setCandidate(null);setRead(null);await getRead(id);});
  const reviewCurrent=()=>void operate("review-private-candidate",async()=>{
    setConsent(null);setCandidate(null);setRead(null);
    const latest=await getRead();
    const response=await invokeStudio("studio_recording_freeze_preflight");
    const gate=response.gate;
    if(response.state!=="private_recording_freeze_preflight"||response.server_verified_originals!==5||gate?.can_publish!==false||gate?.manifest?.closure_policy_version!=="charts2-governed-editorial-closure-v1"||gate.latest_freeze_id!==(latest.freeze?.id??null))throw new Error("The source receipts or private freeze changed. Review the current edition again.");
    const exact=assertExactRelease({input_sha256:gate.input_sha256,ranking_sha256:gate.ranking_sha256,ranking:gate.manifest.ranking,disclosure:gate.manifest.disclosure,source_receipts:gate.manifest.source_receipts});
    // An existing exact freeze is read-only here. Never send its ID as its own previous revision.
    if(latest.freeze?.input_sha256===exact.input_sha256&&latest.freeze.ranking_sha256===exact.ranking_sha256)return;
    setCandidate({...exact,previous:gate.latest_freeze_id});
  });
  const freeze=()=>void operate("freeze-exact-candidate",async()=>{
    if(!candidate||consent!=="freeze"||!canReview||blocked)throw new Error("Review and approve the exact private candidate first.");
    setConsent(null);
    const response=await invokeStudio("studio_recording_workflow",{action:"freeze",input_sha256:candidate.input_sha256,ranking_sha256:candidate.ranking_sha256,previous_freeze_id:candidate.previous,ack:FREEZE_APPROVAL});
    if(!RELEASE_UUID.test(response.result?.id??"")||response.result.input_sha256!==candidate.input_sha256||response.result.ranking_sha256!==candidate.ranking_sha256||response.result.can_publish!==false)throw new Error("Freeze readback differs. Read the latest private freeze before retrying.");
    setCandidate(null);setRead(null);await getRead(response.result.id);
  });
  const change=(action:"stage"|"stage_history"|"publish"|"publish_history"|"withdraw")=>void operate("edition-"+action,async()=>{
    const frozen=read?.freeze,edition=read?.edition;
    if(!frozen||candidate||blocked)throw new Error("Read the exact frozen edition first.");
    if(action==="stage"&&(read?.fresh!==true||edition))throw new Error("A fresh unstaged private freeze is required.");
    if(action==="stage_history"&&(edition||!canPublish||read?.publisher_authorized!==true||read.historical_ready!==true||!/^\d{4}-\d{2}-\d{2}$/.test(historicalDate)))throw new Error("Choose the retrospective edition date first.");
    if(action!=="stage"&&action!=="stage_history"&&(!edition||!canPublish||read?.release_controls_enabled!==true||read.publisher_authorized!==true||consent!==action||(action==="publish"?(edition.status!=="draft"||read.fresh!==true||read.historical_snapshot===true):action==="publish_history"?(edition.status!=="draft"||read.historical_snapshot!==true||read.historical_ready!==true):edition.status!=="published")))throw new Error("Review and approve the exact edition first.");
    setConsent(null);
    const response=await invokeStudio("studio_recording_workflow",{action,freeze_id:frozen.id,input_sha256:frozen.input_sha256,ranking_sha256:frozen.ranking_sha256,...(action==="stage_history"?{edition_date:historicalDate}:action!=="stage"&&edition?{edition_date:edition.date,ack:action==="publish_history"?HISTORICAL_APPROVAL:action==="publish"?PUBLISH_APPROVAL:WITHDRAW_APPROVAL}:{})});
    const status=action==="stage"||action==="stage_history"?"draft":action==="publish"||action==="publish_history"?"published":"withdrawn";
    if(response.result?.id!==frozen.public_edition_id||response.result.status!==status)throw new Error("Edition write readback differs. Read the frozen edition before retrying.");
    setRead(null);const updated=await getRead(frozen.id);if(updated.edition?.status!==status||((action==="stage_history"||action==="publish_history")&&updated.historical_snapshot!==true))throw new Error("Edition readback differs. Refresh before another action.");
  });
  const exact=candidate??read?.freeze;
  const edition=read?.edition;
  const d=exact?.disclosure;
  const stale=read?.hold?({charts2_release_stale_receipt:"One or more source receipts are too old.",charts2_release_stale_native_period:"A provider's declared chart period is too old.",charts2_release_provider_update_stale:"A known provider update is too old.",charts2_release_youtube_period_invalid:"The YouTube chart period is not qualified.",charts2_release_receipt_reused:"An earlier edition already used this source evidence."} as Record<string,string>)[read.hold]??"The source evidence is not qualified for release.":"The source evidence has not been qualified for release.";
  return <section aria-label="Private chart freeze controls" className="space-y-3">
    <WkSurface className="space-y-3 p-4">
      <h2 className="text-[16px] font-black text-wk-text">Freeze and Release</h2>
      <p className="text-[13px] text-wk-text-muted">Verify the five original receipts and review the exact 100 recordings. Freeze privately first. Staging creates a private draft; publication requires separate approval.</p>
      {blocked&&<p className="text-[12px] text-wk-text-muted">Finish or cancel any pending recording review before proceeding.</p>}
      <div className="flex flex-wrap gap-2">
        <WkButton onClick={reviewCurrent} disabled={disabled||!canReview}>Verify current candidate</WkButton>
        <WkButton variant="ghost" onClick={()=>loadFreeze()} disabled={disabled}>Read latest private freeze</WkButton>
      </div>
      {!!read?.recent_freezes?.length&&<div className="flex flex-wrap items-end gap-2">
        <div className="min-w-0 grow"><WkSelect ariaLabel="Select private edition" value={selection} onChange={v=>{setSelection(v);setConsent(null);}} options={read.recent_freezes.map(f=>({value:f.id,label:(f.date??f.frozen_at.slice(0,10))+" · "+(f.status??"Private freeze")+" · "+f.id.slice(0,8)}))}/></div>
        <WkButton variant="ghost" disabled={disabled||!selection} onClick={()=>loadFreeze(selection)}>Read selected edition</WkButton>
      </div>}
    </WkSurface>
    {exact&&d&&<WkSurface className="space-y-3 p-4">
      <h3 className="text-[15px] font-black text-wk-text">{candidate?"Verified candidate":"Immutable private edition"}</h3>
      {!candidate&&read?.freeze&&<p className="break-all text-[12px] text-wk-text-muted">Freeze ID: {read.freeze.id} · {edition?.status??"frozen privately"}{edition?" · "+edition.date:""}</p>}
      <p className="break-all font-mono text-[11px] text-wk-text-muted">Input SHA-256: {exact.input_sha256}</p>
      <p className="break-all font-mono text-[11px] text-wk-text-muted">Ranking SHA-256: {exact.ranking_sha256}</p>
      <div className="space-y-1 text-[13px] text-wk-text-muted">
        <p>{d.confirmed_candidates} confirmed candidates; {d.resolved_appearances} resolved, {d.excluded_appearances} excluded, {d.unresolved_appearances} unresolved appearances; {d.conflicts} recorded conflicts.</p>
        <p>Rank 100: {(d.rank_100_cutoff_units/200).toFixed(2)} points. {d.boundary_gap_units!==null?`Boundary gap: ${(d.boundary_gap_units/200).toFixed(2)} points.`:""}</p>
        <p>{d.individual_at_or_above_cutoff_count} unresolved appearances individually reach the cutoff. The conservative unassigned-only upper bound is {(d.new_unassigned_only_upper_bound_units/200).toFixed(2)} points. {d.top100_candidates_with_possible_additional_units} ranked recordings could gain additional points; {d.outside_top100_candidates_with_upper_bound_at_or_above_cutoff} reviewed recordings outside the Top 100 could reach the cutoff.</p>
        <p>These are uncertainty bounds, not proof of identity or eligibility. The chart ranks the reviewed eligible universe; mathematical completeness is not claimed.</p>
        {exact.source_receipts.map(r=><p key={r.source_key}>{SOURCE_LABEL[r.source_key]}: observed {r.observed_at.slice(0,10)}{r.provider_week_ending_date?`, provider week ending ${r.provider_week_ending_date}`:""}{r.provider_updated_at?`, provider updated ${r.provider_updated_at.slice(0,10)}`:""}.</p>)}
      </div>
    </WkSurface>}
    {exact&&<WkSurface className="overflow-hidden">
      <h3 className="border-b border-wk-border p-4 text-[15px] font-black text-wk-text">Exact ranked recordings (100)</h3>
      {exact.ranking.map(row=><StudioChartMusicRow key={row.recording_id} entry={{position:row.position,title:fieldValue(row.recording,"title"),artist:fieldValue(row.recording,"artist_display"),score_points:row.score_points,source_count:row.source_count,contributions:row.source_contributions.map(c=>({source_key:c.source_key,native_rank:c.rank,provider_track_id:null}))}} metadata={row.track_id?"Registry associated":"No Registry association"}/>) }
    </WkSurface>}
    {candidate&&<WkSurface className="space-y-3 p-4">
      <WkCheckbox checked={consent==="freeze"} onChange={v=>setConsent(v?"freeze":null)}>I approve freezing these exact 100 recordings privately under Governed Editorial Closure v1, with the disclosed uncertainty. This will not publish.</WkCheckbox>
      <WkButton disabled={disabled||!canReview||consent!=="freeze"} onClick={freeze}>Freeze exact private candidate</WkButton>
    </WkSurface>}
    {!candidate&&read?.freeze&&<WkSurface className="space-y-3 p-4">
      {!edition&&<><p className="text-[13px] text-wk-text-muted">{read.fresh?"Five-source evidence passes the freshness check. Staging creates a private draft only.":stale+" This private freeze cannot be staged as a fresh edition."}</p><WkButton disabled={disabled||read.fresh!==true} onClick={()=>change("stage")}>Stage private draft</WkButton></>}
      {!edition&&read.historical_ready===true&&canPublish&&read.publisher_authorized===true&&<>
        <h3 className="text-[15px] font-black text-wk-text">Retrospective edition</h3>
        <p className="text-[13px] text-wk-text-muted">Use the exact historical evidence above. This editorial date is not a provider week ending date. The original evidence and publication history are retained for internal review. The later published edition remains unchanged.</p>
        <WkDatePicker label="Retrospective edition date" value={historicalDate} onChange={setHistoricalDate} min={read.historical_date_min??undefined} max={read.historical_date_max??undefined} disabled={disabled}/>
        <WkButton disabled={disabled||!historicalDate} onClick={()=>change("stage_history")}>Stage retrospective private draft</WkButton>
      </>}
      {edition?.status==="draft"&&read.historical_snapshot===true&&<>
        <p className="text-[13px] text-wk-text-muted">Retrospective edition date: {edition.date}. The historical evidence dates above will remain unchanged. Publication uses the stated edition date. The original evidence and publication history remain available internally.</p>
        {read.historical_ready!==true&&<p className="text-[13px] text-wk-warning">Historical release is held: {read.historical_hold??"Qualification unavailable"}.</p>}
        <WkCheckbox checked={consent==="publish_history"} onChange={v=>setConsent(v?"publish_history":null)}>{HISTORICAL_APPROVAL} Edition date: {edition.date}.</WkCheckbox>
        <WkButton disabled={disabled||!canPublish||read.release_controls_enabled!==true||read.publisher_authorized!==true||read.historical_ready!==true||consent!=="publish_history"} onClick={()=>change("publish_history")}>Publish retrospective edition</WkButton>
      </>}
      {edition?.status==="draft"&&read.historical_snapshot!==true&&<><p className="text-[13px] text-wk-text-muted">Draft date: {edition.date}. {read.fresh?"Review the exact 100 recordings above. Publication makes this edition public.":stale}</p><WkCheckbox checked={consent==="publish"} onChange={v=>setConsent(v?"publish":null)}>I approve publishing this exact Kenya Top 100 edition on the stated edition date, with the disclosed uncertainty.</WkCheckbox><WkButton disabled={disabled||!canPublish||read.release_controls_enabled!==true||read.publisher_authorized!==true||read.fresh!==true||consent!=="publish"} onClick={()=>change("publish")}>Publish exact edition</WkButton></>}
      {edition?.status==="published"&&<><p className="text-[13px] text-wk-text-muted">This edition is published. Withdrawal hides it from public chart readers and preserves its recorded ranking. Withdrawal cannot be undone by republishing the same edition.</p><WkCheckbox checked={consent==="withdraw"} onChange={v=>setConsent(v?"withdraw":null)}>I approve withdrawing this exact Kenya Top 100 edition.</WkCheckbox><WkButton variant="ghost" disabled={disabled||!canPublish||read.release_controls_enabled!==true||read.publisher_authorized!==true||consent!=="withdraw"} onClick={()=>change("withdraw")}>Withdraw exact edition</WkButton></>}
      {edition?.status==="published"&&canReview&&read.freeze&&<RecordingAdminResearch key={edition.id+read.freeze.ranking_sha256} editionId={edition.id} rankingSha256={read.freeze.ranking_sha256} recordings={read.freeze.ranking.map(row=>({id:row.recording_id,label:[fieldValue(row.recording,"title"),fieldValue(row.recording,"artist_display")].filter(Boolean).join(" — ")||row.recording_id}))} disabled={disabled}/>}
      {edition?.status==="withdrawn"&&<p className="text-[13px] text-wk-text-muted">This edition was withdrawn. Its immutable ranking is retained. Prepare a subsequent qualified edition to recover public operation.</p>}
    </WkSurface>}
  </section>;
}

export default function ChartsStudioPage() {
  const admin=useAdminUser();
  const [tab,setTab]=useState<Tab>("sources");
  const [reviewQueue,setReviewQueue]=useState<ReviewQueue>("additions");
  const [reviewOpen,setReviewOpen]=useState(false);
  const choosingDraft=useRef(false);
  const [reviewView,setReviewView]=useState<RecordingReviewView>("appearances");
  const [appearanceQuery,setAppearanceQuery]=useState("");
  const [snapshot,setSnapshot]=useState<StudioResponse|null>(null);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState("");
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [week,setWeek]=useState("");
  const [mdundoFile,setMdundoFile]=useState<File|null>(null);
  const [mdundoTime,setMdundoTime]=useState("");
  const [mdundoConsent,setMdundoConsent]=useState(false);
  const [youtubeFile,setYoutubeFile]=useState<File|null>(null);
  const [youtubeConsent,setYoutubeConsent]=useState(false);
  const [probes,setProbes]=useState<Partial<Record<SourceKey,Probe>>>({});
  const [sourceConsent,setSourceConsent]=useState<SourceKey|null>(null);
  const [holdReason,setHoldReason]=useState("");
  const [reviewFilter,setReviewFilter]=useState<SourceKey|"all">("all");
  const [search,setSearch]=useState("");
  const [page,setPage]=useState(0);
  const [selected,setSelected]=useState<EvidenceRow|null>(null);
  const [registryQuery,setRegistryQuery]=useState("");
  const [registryMatches,setRegistryMatches]=useState<RegistryTrack[]>([]);
  const [selectedTrack,setSelectedTrack]=useState<RegistryTrack|null>(null);
  const [reviewNote,setReviewNote]=useState("");
  const [evidenceUrl,setEvidenceUrl]=useState("");
  const [reviewConsent,setReviewConsent]=useState(false);
  const [editing,setEditing]=useState<Recording|null>(null);
  const [draftRows,setDraftRows]=useState<ReviewedAppearance[]>([]);
  const [draftSuggestions,setDraftSuggestions]=useState<ReviewedAppearance[]>([]);
  const [rejectedRow,setRejectedRow]=useState<ReviewedAppearance|null>(null);
  const [draftFields,setDraftFields]=useState<DraftField[]>([]);
  const [draftCredits,setDraftCredits]=useState<DraftCredit[]>([]);
  const [splitRequested,setSplit]=useState(false);
  const removedRows=editing?.appearances.filter(a=>!draftRows.some(row=>appearanceKey(row)===appearanceKey(a)))??[];
  const split=recordingSplitActive(splitRequested,removedRows.length);
  const [splitTitle,setSplitTitle]=useState("");
  const [splitArtist,setSplitArtist]=useState("");
  const [revoke,setRevoke]=useState(false);
  useEffect(()=>{
    if(splitRequested&&!removedRows.length){
      setSplit(false);setSplitTitle("");setSplitArtist("");setReviewConsent(false);
    }
  },[splitRequested,removedRows.length]);
  const [draftReceiptSet,setDraftReceiptSet]=useState<Determination["expected_receipts"]>([]);
  const pendingSave=useRef<{signature:string;requestId:string}|null>(null);
  const [showAllAppearances,setShowAllAppearances]=useState(false);
  const [showAllAppleLeads,setShowAllAppleLeads]=useState(false);
  const [reviewSongQuery,setReviewSongQuery]=useState("");
  const [reviewMultipleOnly,setReviewMultipleOnly]=useState(false);
  const [appleSongs,setAppleSongs]=useState<Record<string,VerifiedAppleChartSong>>({});
  const [importedApple,setImportedApple]=useState<Record<string,ImportedAppleSong>>({});
  const [batchEpoch,setBatchEpoch]=useState(0);
  const [pendingBatch,setPendingBatch]=useState<AppleBatchPayload|null>(null);
  const importAppleEvidence=async(file:File)=>operate("apple-import",async()=>{
    if(file.size>1000000)throw new Error("Apple evidence file is too large.");
    const songs=parseAppleReviewImport(await file.text());
    if(pendingBatch)throw new Error("Check the pending batch before importing again.");
    setImportedApple(songs);setBatchEpoch(n=>n+1);
    setNotice(Object.keys(songs).length+" Apple evidence records loaded for this session. Review each recording before saving.");
  });

  const [artistAliases,setArtistAliases]=useState<ReviewedArtistAlias[]>([]);
  const [registryArtists,setRegistryArtists]=useState<ReviewedArtist[]>([]);
  const [aliasLookupWarning,setAliasLookupWarning]=useState(false);
  const [showAllDuplicateGroups,setShowAllDuplicateGroups]=useState(false);

  const refresh=useCallback(async()=>{
    setLoading(true);setError("");
    try {setSnapshot(await invokeStudio("studio_determination_preview") as StudioResponse);setBatchEpoch(n=>n+1);}
    catch(e){setSnapshot(null);setError(e instanceof Error?e.message:"studio_load_failed");}
    finally{setLoading(false);}
  },[]);
  useEffect(()=>{void refresh();},[refresh]);
  useEffect(()=>{
    if(!snapshot?.preview)return;
    let active=true;
    void supabase.from("registry_artist_aliases")
      .select("alias_slug,alias_display_name,canonical_artist_id,registry_artists!inner(id,display_name)")
      .eq("status","active").limit(1000).then(result=>{
        if(!active)return;
        if(result.error){
          setArtistAliases([]);setRegistryArtists([]);setAliasLookupWarning(true);
          return;
        }
        type AliasResult = ReviewedArtistAlias & {registry_artists:ReviewedArtist | null};
        const reviewed=(result.data??[]) as AliasResult[];
        setArtistAliases(reviewed.map(({alias_slug,alias_display_name,canonical_artist_id})=>({
          alias_slug,alias_display_name,canonical_artist_id,
        })));
        setRegistryArtists(reviewed.map(row=>row.registry_artists)
          .filter((artist):artist is ReviewedArtist=>Boolean(artist)));
        setAliasLookupWarning(false);
      }).catch(()=>{if(active)setAliasLookupWarning(true);});
    return ()=>{active=false;};
  },[snapshot?.preview]);

  const operate=async(key:string,fn:()=>Promise<void>)=>{
    if(busy)return;
    setBusy(key);setError("");setNotice("");
    try {await fn();}
    catch(e){setError(e instanceof Error?e.message:"charts2_operation_failed");}
    finally{setBusy("");}
  };
  const uploadMdundo=async()=>operate("mdundo-page",async()=>{
    if(!admin.can("manage_charts")||!mdundoFile||!mdundoConsent||!mdundoTime)
      throw new Error("Select the original page and confirm its capture time.");
    const form=await buildMdundoPageForm(mdundoFile,mdundoTime.trim(),mdundoConsent);
    const result=await invokeStudio("upload_mdundo_page",form);
    setMdundoFile(null);setMdundoTime("");setMdundoConsent(false);
    setNotice("Mdundo page: "+String(result.observed_depth)+" ranks recorded as private evidence.");
    await refresh();
  });
  const uploadYouTube=async()=>operate("youtube-export",async()=>{
    if(!admin.can("manage_charts")||!youtubeFile||!youtubeConsent)
      throw new Error("Select the official CSV and confirm its market and week.");
    const form=await buildYouTubeOfficialExportForm(youtubeFile,week.trim(),youtubeConsent,new Date().toISOString());
    const result=await invokeStudio("upload_official_youtube_export",form);
    setYoutubeFile(null);setYoutubeConsent(false);
    setNotice("YouTube official CSV: "+String(result.observed_depth)+" ranks recorded as private evidence. Publication remains subject to review.");
    await refresh();
  });
  const sourceAction=async(source:SourceKey,mode:"verify_method"|"collect")=>
    operate(mode+source,async()=>{
      const payload:Record<string,unknown>={source_key:source};
      if(source==="youtube_ke"){
        if(!/^weekly:\d{8}:\d{8}:ke$/.test(week.trim()))
          throw new Error("Enter the genuine YouTube provider week in weekly:YYYYMMDD:YYYYMMDD:ke format.");
        payload.target_period_key=week.trim();
      }
      const result=await invokeStudio(mode,payload);
      if(mode==="verify_method"){
        setProbes(old=>({...old,[source]:result as Probe}));
        setSourceConsent(null);
        setNotice(SOURCE_LABEL[source]+": genuine original verified. Review the SHA and depth before approval.");
      }else{
        setNotice(SOURCE_LABEL[source]+": "+String(result.observed_depth)+"/"+
          String(result.declared_depth)+" positions ("+String(result.status)+"). Evidence receipt recorded."+
          (source==="mdundo_ke"&&Number(result.observed_depth)<98
            ?" This capture is below the 98-position release threshold. Check the source and retry collection when its full chart is available.":""));
        await refresh();
      }
    });
  const approval=async(source:SourceKey)=>
    operate("approve"+source,async()=>{
      const probe=probes[source];
      if(!probe||sourceConsent!==source)throw new Error("Verify the current source and explicitly consent before admission.");
      // YouTube's already-deployed approval contract predates the Studio's
      // display label: exact SQL attestation omits the word "Weekly".
      const firstParty=source==="youtube_ke"
        ?"YouTube Kenya Top Songs":SOURCE_LABEL[source];
      const method=source==="youtube_ke"?"POST":"GET";
      const acknowledgement="I approve first-party "+firstParty+" "+method+
        " for evidence-only manual collection.";
      const result=await invokeStudio("review_method",{
        source_key:source,action:"admit",probe_id:probe.probe_id,
        expected_revision:probe.expected_revision,acknowledgement,
      });
      setNotice(firstParty+": "+String(result.review_state)+
        ". Authorization expires "+DATE(result.authorization_expires_at)+".");
      setProbes(old=>({...old,[source]:undefined}));
      setSourceConsent(null);
      await refresh();
    });
  const hold=async(source:SourceKey,revision:number)=>
    operate("hold"+source,async()=>{
      if(holdReason.trim().length<24)
        throw new Error("Give a source-specific hold reason (at least 24 characters).");
      const result=await invokeStudio("review_method",{
        source_key:source,action:"hold",probe_id:null,expected_revision:revision,
        acknowledgement:holdReason.trim(),
      });
      setNotice(SOURCE_LABEL[source]+": "+String(result.review_state)+".");
      setHoldReason("");
      await refresh();
    });
  const lookUpTrack=async()=>operate("track-search",async()=>{
    if(!admin.can("manage_registry"))throw new Error("Registry review permission is required to associate a Registry recording.");
    const result=await invokeStudio("studio_track_search",{query:registryQuery});
    setRegistryMatches(result.tracks??[]);
  });
  const clearDraft=()=>{
    setReviewOpen(false);setReviewView("appearances");setAppearanceQuery("");
    setSelected(null);setEditing(null);setDraftRows([]);setDraftSuggestions([]);setRejectedRow(null);setDraftFields([]);setDraftCredits([]);
    setSelectedTrack(null);setRegistryMatches([]);setRegistryQuery("");
    setReviewNote("");setEvidenceUrl("");setReviewConsent(false);
    setSplit(false);setSplitTitle("");setSplitArtist("");setRevoke(false);
    setDraftReceiptSet([]);pendingSave.current=null;
  };
  const startDraft=async(rows:EvidenceRow[],recording:Recording|null=null,suggestions:EvidenceRow[]=rows,attachment?:ReviewedAppearance[])=>{
    if(!snapshot?.determination||!snapshot.preview||pendingBatch||busy||loading||choosingDraft.current)return;
    const available=rows.flatMap(row=>{
      const source=snapshot.preview?.source_coverage.find(x=>x.source_key===row.source_key&&x.receipt_id===row.receipt_id);
      return source?[{...row,original_sha256:source.original_sha256,observed_at:source.observed_at,reuse:false}]:[];
    });
    if(!recording&&!available.length)return;
    let attached:ReviewedAppearance[]|undefined;
    if(attachment){
      if(!recording||editing||!selected||!admin.can("manage_charts")||revoke||rejectedRow||pendingSave.current)return;
      if(JSON.stringify(draftReceiptSet)!==JSON.stringify(snapshot.determination.expected_receipts)){
        setError("The source receipts changed. Reopen the review.");return;
      }
      try {
        attached=planExistingRecordingAttachment(recording,attachment,snapshot.preview);
        if(attachment.some(row=>recording.rejected_appearances?.some(a=>rejectedAppearanceMatches(row,a,snapshot.preview?.source_coverage??[]))))
          throw new Error("This association was previously rejected. Open the saved recording and use Review Again to reconsider it.");
      } catch(e){setError(e instanceof Error?e.message:"The appearances could not be attached.");return;}
    }
    const anchor=available.find(row=>row.artist)??available[0];
    const nextKey=recordingDraftKey(recording?.recording_id,anchor);
    if(!nextKey)return;
    const currentKey=recordingDraftKey(editing?.recording_id,selected);
    const currentTitle=draftFields.find(f=>f.field==="title")?.value||selected?.title||"the current recording";
    const nextTitle=recording?fieldValue(recording,"title"):anchor?.title??"the selected recording";
    choosingDraft.current=true;
    try {
      const decision=await chooseRecordingDraft(currentKey?{key:currentKey,title:currentTitle}:null,{key:nextKey,title:nextTitle},!!attachment);
      if(decision==="keep")return;
      if(decision==="resume"){setReviewOpen(true);return;}
    } catch(e) {
      setError(e instanceof Error?e.message:"Recording selection could not be changed.");return;
    } finally {choosingDraft.current=false;}
    clearDraft();setError("");
    setDraftReceiptSet(snapshot.determination.expected_receipts);
    setEditing(recording);
    const proposed=(recording?crossSourceLeads.find(lead=>lead.recording_id===recording.recording_id)?.observations??[]:[]) as EvidenceRow[];
    const ownedConflicts=recording?(snapshot.preview.conflicts??[]).filter(row=>!!row.provider_track_id&&recording.appearances.some(a=>a.source_key===row.source_key&&a.provider_track_id===row.provider_track_id)):[];
    const combined=[...new Map([...suggestions,...proposed,...ownedConflicts].map(row=>[appearanceKey(row),row])).values()].filter(row=>
      !(recording?.rejected_appearances??[]).some(a=>rejectedAppearanceMatches(row,a,snapshot.preview?.source_coverage??[])));
    setDraftSuggestions(combined.flatMap(row=>{
      const source=snapshot.preview?.source_coverage.find(x=>x.source_key===row.source_key&&x.receipt_id===row.receipt_id);
      return source?[{...row,original_sha256:source.original_sha256,observed_at:source.observed_at,reuse:false}]:[];
    }));
    setDraftRows(attached??(recording?recording.appearances:anchor?[anchor]:[]));
    setSelected(anchor??null);
    const title=recording?fieldValue(recording,"title"):anchor?.title??"";
    const artist=recording?fieldValue(recording,"artist_display"):anchor?.artist??"";
    setDraftFields(FIELD_KEYS.map(field=>{
      const previous=recording?.assertions.find(a=>a.field===field);
      return {field,value:previous?String(previous.value):field==="title"?title:field==="artist_display"?artist:"",
        evidence:previous?.evidence};
    }));
    setDraftCredits((recording?.assertions??[]).flatMap(a=>{
      if(a.field!=="credit"||typeof a.value!=="object"||!["primary","featured","unresolved"].includes(a.value.role))return [];
      return [{key:crypto.randomUUID(),name:a.value.name,role:a.value.role as DraftCredit["role"],evidence:a.evidence}];
    }));
    setRegistryQuery(title);
    setSelectedTrack(recording?.canonical_track_id?{
      id:recording.canonical_track_id,title:"Existing Registry association",isrc:null,status:"unverified"
    }:null);
    setEvidenceUrl(attachment&&evidenceUrl.trim().startsWith("https://")?evidenceUrl:recording?.evidence_url??"");
    setReviewOpen(true);
  };
  const toggleRow=(row:ReviewedAppearance,checked:boolean)=>{
    if(checked&&draftRows.some(a=>a.receipt_id===row.receipt_id&&a.rank!==row.rank)){
      setError("Remove the other position from this source receipt before selecting a different one.");return;
    }
    setError("");
    setDraftRows(old=>checked?
      [...old.filter(item=>appearanceKey(item)!==appearanceKey(row)),row]:
      old.filter(item=>appearanceKey(item)!==appearanceKey(row)));
    if(!checked&&evidenceUrl===capturedRecordingEvidenceUrl(row))setEvidenceUrl("");
    setReviewConsent(false);
  };
  const editField=(field:string,value:string)=>{
    setDraftFields(old=>old.map(item=>item.field===field?{field,value}:item));
    setReviewConsent(false);
  };
  const editCredit=(key:string,patch:Partial<Pick<DraftCredit,"name"|"role">>)=>{
    setDraftCredits(old=>old.map(item=>item.key===key?{...item,...patch,evidence:undefined}:item));
    setReviewConsent(false);
  };
  const lookupApple=async()=>operate("apple-lookup",async()=>{
    const row=currentReviewAppearances(draftRows,snapshot?.preview?.source_coverage??[]).find(item=>item.source_key==="apple_ke"&&item.provider_track_id);
    if(!row?.provider_track_id)throw new Error("Select an exact Apple Music chart appearance first.");
    const songs=await loadVerifiedAppleChartSongs([{id:row.provider_track_id,title:row.title}]);
    const song=songs[row.provider_track_id];
    if(!song)throw new Error("No matching Apple catalogue result was returned. No metadata has changed.");
    setAppleSongs(old=>({...old,...songs}));
    const url="https://api.music.apple.com/v1/catalog/ke/songs/"+song.id;
    const proof:FieldEvidence={kind:"reviewed_reference",url,
      note:"Operator-selected Apple catalogue result for exact captured song ID "+song.id+
        "; title checked by the catalogue helper. Human confirmation required."};
    const values:Record<string,string>={title:song.title,artist_display:song.artist??"",
      release_title:song.album??"",duration_ms:song.durationMs===null?"":String(song.durationMs),
      artwork_url:song.artworkUrl??""};
    setDraftFields(old=>old.map(field=>!field.value&&values[field.field]?
      {...field,value:values[field.field],evidence:proof}:field));
    if(!evidenceUrl)setEvidenceUrl(url);
    setReviewConsent(false);
    setNotice("Apple catalogue returned matching metadata. Review the filled fields before saving. No chart or Registry changes yet.");
  });
  const applyImportedApple=()=>{
    const rows=currentReviewAppearances(draftRows,snapshot?.preview?.source_coverage??[]).filter(row=>row.source_key==="apple_ke"&&row.provider_track_id);
    const title=draftFields.find(f=>f.field==="title")?.value??"";
    const artist=draftFields.find(f=>f.field==="artist_display")?.value??"";
    const song=rows.length===1?matchImportedAppleSong(importedApple,rows[0],title,artist):null;
    if(!song){setError("Imported Apple evidence does not match the selected song ID, title or artist. Check the recording before continuing.");return;}
    const url="https://itunes.apple.com/lookup?id="+song.id+"&country=ke";
    const note="Reviewer-imported Apple Kenya lookup metadata for exact captured song ID "+song.id+": "+song.title+" by "+song.artist+"; release "+song.release+", date "+song.releaseDate+", duration "+song.durationMs+" milliseconds. Catalogue metadata corroborates identity, not historical chart position. Review all selected appearances before approval.";
    const proof:FieldEvidence={kind:"reviewed_reference",url,note};
    const values:Record<string,string>={title:song.title,artist_display:song.artist,release_title:song.release,
      duration_ms:String(song.durationMs),release_date:song.releaseDate};
    setDraftFields(old=>old.map(f=>!f.value.trim()&&values[f.field]?{...f,value:values[f.field],evidence:proof}:f));
    if(!evidenceUrl.trim())setEvidenceUrl(url);
    if(!reviewNote.trim())setReviewNote(note);
    setReviewConsent(false);setError("");
    setNotice("Imported Apple metadata filled missing fields. Check the evidence and selected appearances before saving.");
  };
  const routineConfirmation=!revoke&&!split&&!rejectedRow&&!removedRows.length&&
    (selectedTrack?.id??null)===(editing?.canonical_track_id??null);
  const effectiveReviewNote=recordingReviewDecisionNote(reviewNote,routineConfirmation,draftRows.length);
  const commitReview=async()=>operate("save-determination",async()=>{
    if(pendingBatch)throw new Error("Check the pending batch before saving another determination.");
    if(!snapshot?.determination||!snapshot.preview||!reviewConsent||!admin.can("manage_charts"))
      throw new Error("Review the exact source set and confirm the determination.");
    if(JSON.stringify(draftReceiptSet)!==JSON.stringify(snapshot.determination.expected_receipts))
      throw new Error("The source receipts changed. Reopen the review against current evidence.");
    if(effectiveReviewNote.length<40||!evidenceUrl.trim().startsWith("https://"))
      throw new Error(routineConfirmation?"Provide a recording evidence link.":"Provide a recording evidence link and at least 40 characters explaining the decision.");
    if(rejectedRow){
      if(!editing||editing.state!=="confirmed"||revoke||split||!snapshot.preview.unresolved.some(row=>appearanceKey(row)===appearanceKey(rejectedRow)))
        throw new Error("Reopen the saved recording and select an unresolved appearance.");
      const change={recording_id:editing.recording_id,expected_event_id:editing.id,
        canonical_track_id:editing.canonical_track_id,state:"confirmed",appearances:editing.appearances.map(refFor),
        assertions:editing.assertions.map(({field,value,evidence})=>({field,value,evidence})),
        review_note:effectiveReviewNote,evidence_url:evidenceUrl.trim(),rejected_appearance:refFor({...rejectedRow,reuse:false})};
      const payload={expected_receipts:draftReceiptSet,changes:[change]};
      const signature=JSON.stringify(payload);
      if(pendingSave.current?.signature!==signature)pendingSave.current={signature,requestId:crypto.randomUUID()};
      const result=await invokeStudio("studio_save_determination",{...payload,request_id:pendingSave.current.requestId});
      if(result.state!=="determination_saved"||!Array.isArray(result.events)||result.events.length!==1||result.events[0].recording_id!==editing.recording_id)
        throw new Error("Save outcome could not be confirmed. Refresh before making another decision.");
      clearDraft();setNotice("Different recording remembered. Chart points are unchanged.");await refresh();return;
    }
    if(selectedTrack&&selectedTrack.id!==editing?.canonical_track_id&&!admin.can("manage_registry"))
      throw new Error("Registry review permission is required for a new Registry association.");
    const removed=editing?.appearances.filter(a=>!draftRows.some(row=>appearanceKey(row)===appearanceKey(a)))??[];
    if(!revoke&&!draftRows.length)throw new Error("Keep at least one appearance, or explicitly revoke the determination.");
    if(split&&(!editing||revoke||!removed.length||!splitTitle.trim()||!splitArtist.trim()))
      throw new Error("A split requires removed appearances and the reviewed title and Artist credit of the other recording.");
    const reference:FieldEvidence={kind:"reviewed_reference",url:evidenceUrl.trim(),note:effectiveReviewNote};
    const assertionsFor=(fields:DraftField[],rows:ReviewedAppearance[])=>{
      const assertions:FieldAssertion[]=fields.filter(f=>f.value.trim()).map(f=>{
        const value=f.field==="duration_ms"?Number(f.value):f.value.trim();
        if(f.field==="duration_ms"&&(!Number.isSafeInteger(value)||Number(value)<=0))
          throw new Error("Duration must be a positive integer in milliseconds.");
        const receiptRow=rows.find(row=>
          (f.field==="title"&&row.title===value)||(f.field==="artist_display"&&row.artist===value));
        const observed:FieldEvidence|undefined=receiptRow?{kind:"receipt_observation",
          receipt_id:receiptRow.receipt_id,rank:receiptRow.rank,original_sha256:receiptRow.original_sha256}:undefined;
        const prior=f.evidence;
        const stillAttached=prior?.kind!=="receipt_observation"||rows.some(row=>
          row.receipt_id===prior.receipt_id&&row.rank===prior.rank&&row.original_sha256===prior.original_sha256);
        // Removed observations no longer establish provenance for this recording.
        if(prior&&!stillAttached&&!observed)
          throw new Error("The receipt supporting "+FIELD_LABELS[f.field]+" was removed. Clear the field or explicitly use the new reviewed reference.");
        const evidence=prior&&stillAttached?prior:observed??reference;
        return {field:f.field,value,evidence};
      });
      if(!assertions.some(a=>a.field==="title")||!assertions.some(a=>a.field==="artist_display"))
        throw new Error("A reviewed recording title and Artist display credit are required.");
      return assertions;
    };
    const change={
      recording_id:editing?.recording_id??null,expected_event_id:editing?.id??null,
      canonical_track_id:revoke?null:selectedTrack?.id??null,state:revoke?"revoked":"confirmed",
      appearances:revoke?[]:draftRows.map(refFor),
      assertions:revoke?[]:[...assertionsFor(draftFields,draftRows),
        ...draftCredits.filter(credit=>credit.name.trim()).map((credit):FieldAssertion=>{
          const prior=credit.evidence;
          if(prior?.kind==="receipt_observation"&&!draftRows.some(row=>
            row.receipt_id===prior.receipt_id&&row.rank===prior.rank&&row.original_sha256===prior.original_sha256))
            throw new Error("The receipt supporting credit "+credit.name+" was removed. Remove or re-review that credit.");
          return {field:"credit",value:{name:credit.name.trim(),role:credit.role},evidence:prior??reference};
        })],
      review_note:effectiveReviewNote,evidence_url:evidenceUrl.trim(),
    };
    const changes=[change];
    if(split)changes.push({...change,recording_id:null,expected_event_id:null,canonical_track_id:null,
      state:"confirmed",appearances:removed.map(refFor),assertions:assertionsFor([
        {field:"title",value:splitTitle},{field:"artist_display",value:splitArtist}],removed)});
    const payload={expected_receipts:draftReceiptSet,changes};
    const signature=JSON.stringify(payload);
    if(pendingSave.current?.signature!==signature)
      pendingSave.current={signature,requestId:crypto.randomUUID()};
    const result=await invokeStudio("studio_save_determination",{
      ...payload,request_id:pendingSave.current.requestId,
    });
    if(result.state!=="determination_saved"||!Array.isArray(result.events)||result.events.length!==changes.length)
      throw new Error("Save outcome could not be confirmed. Refresh before making another decision.");
    clearDraft();
    setNotice(split?"Split saved atomically.":revoke?"Determination revoked.":"Recording determination saved.");
    await refresh();
  });
  const sendBatch=async(payload:AppleBatchPayload)=>{
    if(!admin.can("manage_charts"))throw new Error("Recording review permission is required.");
    setPendingBatch(payload);
    const result=await invokeStudio("studio_save_determination",payload);
    const eligibility=payload.changes.every(change=>"appearance" in change);
    const validEvents=Array.isArray(result.events)&&result.events.length===payload.changes.length&&
      (eligibility?payload.changes.every(change=>"appearance" in change&&result.events.some((event:{recording_id:string|null;eligibility_key?:string})=>event.recording_id===null&&event.eligibility_key===appearanceKey(change.appearance))):
      new Set(result.events.map((event:{recording_id:string})=>event.recording_id)).size===payload.changes.length&&payload.changes.every(change=>!("appearance" in change)&&(!change.recording_id||result.events.some((event:{recording_id:string})=>event.recording_id===change.recording_id))));
    if(result.state!=="determination_saved"||!validEvents)
      throw new Error("Batch save outcome could not be confirmed. Check saved results before starting again.");
    setPendingBatch(null);setBatchEpoch(n=>n+1);
    setNotice(payload.changes.length+(eligibility?" eligibility decisions saved. Nothing is published.":" recording determinations saved. Nothing is published."));
    await refresh();
  };
  const saveBatch=(changes:DeterminationBatchChange[])=>void operate("save-determination-batch",async()=>{
    if(pendingBatch||selected||editing||loading||!snapshot?.determination||!snapshot.preview||!admin.can("manage_charts"))
      throw new Error("Close individual review and check the current batch first.");
    if(changes.length<1||changes.length>APPLE_BATCH_LIMIT||new TextEncoder().encode(JSON.stringify(changes)).length>250000)
      throw new Error("This batch exceeds the save limit.");
    await sendBatch({request_id:crypto.randomUUID(),expected_receipts:snapshot.determination.expected_receipts,changes});
  });
  const checkBatch=()=>void operate("check-determination-batch",async()=>{
    if(!pendingBatch||!admin.can("manage_charts"))return;
    const current=await invokeStudio("studio_determination_preview") as StudioResponse;
    if(!current.preview||!current.determination)throw new Error("Could not check saved recordings. Keep the pending batch.");
    setSnapshot(current);setPendingBatch(null);setBatchEpoch(n=>n+1);
    setNotice("Saved recordings refreshed. Check the current worklist before approving again.");
  });
  const preview=snapshot?.preview;
  const eligibilityReady=preview?.eligibility_policy_version==="charts2-editorial-eligibility-v1"&&Array.isArray(preview.excluded)&&Array.isArray(snapshot?.determination?.eligibility_decisions);
  const saveEligibility=(rows:EvidenceRow[],reason:EligibilityReason|"reconsidered",note:string,consent:boolean)=>{
    if(!eligibilityReady||!preview||!snapshot?.determination||busy||loading||pendingBatch||selected||editing||!admin.can("manage_charts"))return;
    try {saveBatch(buildEligibilityChanges(rows,preview,snapshot.determination,reason,note,consent));}
    catch(e){setError(e instanceof Error?e.message:"Eligibility review could not be prepared.");}
  };
  const filteredReviewSongs=useMemo(()=>{
    const q=reviewSongQuery.trim().toLocaleLowerCase("en");
    return (snapshot?.native_review?.entries??[]).filter(entry=>
      (!reviewMultipleOnly||entry.contributions.length>1) &&
      (!q||(entry.title+" "+(entry.artist??"")).toLocaleLowerCase("en").includes(q))
    );
  },[snapshot?.native_review,reviewSongQuery,reviewMultipleOnly]);
  const songForEntry=(entry:NativeReviewEntry)=>{
    const apple=entry.contributions.find(c=>c.source_key==="apple_ke");
    return apple?.provider_track_id?appleSongs[apple.provider_track_id]??null:null;
  };

  const duplicateGroups=useMemo(()=>suggestRecordingReviewGroups(
    preview?.unresolved??[],artistAliases,registryArtists,
  ),[preview?.unresolved,artistAliases,registryArtists]);
  const recordingList=useMemo(()=>(snapshot?.determination?.recordings??[]).filter(r=>r.state==="confirmed"),[snapshot?.determination]);
  const reviewLeads=useMemo(()=>buildRecordingReviewWorklist(preview?.unresolved??[],duplicateGroups,
    (preview?.candidates??[]).flatMap(candidate=>{
      const record=recordingList.find(r=>r.recording_id===candidate.recording_id);
      return record?[{recording_id:record.recording_id,title:fieldValue(record,"title"),
        artist:fieldValue(record,"artist_display"),score_units:candidate.score_units,
        source_keys:candidate.source_contributions.map(c=>c.source_key),rejected_appearances:record.rejected_appearances}]:[];
    }),preview?.source_coverage??[],artistAliases,registryArtists),[preview,duplicateGroups,recordingList,artistAliases,registryArtists]);
  const crossSourceLeads=useMemo(()=>discoverCrossSourceReviewLeads(preview?.unresolved??[],
    recordingList.map(record=>{
      const candidate=preview?.candidates.find(c=>c.recording_id===record.recording_id);
      return {recording_id:record.recording_id,title:fieldValue(record,"title"),
        artist:fieldValue(record,"artist_display"),score_units:candidate?.score_units??0,
        source_keys:candidate?.source_contributions.map(c=>c.source_key)??[],
        labels:record.appearances.map(a=>({title:a.title,artist:a.artist})),
        reviewed_appearances:record.appearances,rejected_appearances:record.rejected_appearances};
    }),preview?.source_coverage??[],artistAliases,registryArtists),[preview,recordingList,artistAliases,registryArtists]);
  const savedPairs=useMemo(()=>discoverSavedRecordingPairs(recordingList.map(r=>({
    recording_id:r.recording_id,title:fieldValue(r,"title"),artist:fieldValue(r,"artist_display"),
    score_units:0,source_keys:[],labels:r.appearances.map(a=>({title:a.title,artist:a.artist}))
  })),artistAliases,registryArtists),[recordingList,artistAliases,registryArtists]);
  const openReviewLead=(lead:RecordingReviewLead)=>{
    const record=lead.recording_id?recordingList.find(r=>r.recording_id===lead.recording_id):null;
    if(lead.recording_id&&!record)return;
    startDraft(lead.observations as EvidenceRow[],record??null);
  };
  const draftActive=!!selected||!!editing;
  const batchCards=useMemo(()=>buildUnifiedBatchCards(importedApple,preview?.unresolved??[],preview?.conflicts??[],
    reviewLeads,recordingList.map(r=>({title:fieldValue(r,"title"),artist:fieldValue(r,"artist_display")})),
    preview?.source_coverage??[]).map(card=>card.rows.some(row=>crossSourceLeads.some(lead=>lead.recording_id&&
      lead.observations.some(a=>appearanceKey(a)===appearanceKey(row))))?
      {...card,hold:"Possible saved recording. Review its identity first.",units:null}:card),
    [importedApple,preview,reviewLeads,recordingList,crossSourceLeads]);
  // Any changed receipt, lead, import or successful refresh invalidates approvals.
  const batchKey=JSON.stringify([batchEpoch,batchCards]);
  const toReviewAppearance=(row:EvidenceRow):ReviewedAppearance|null=>{
    const source=preview?.source_coverage.find(x=>x.source_key===row.source_key&&x.receipt_id===row.receipt_id);
    return source?{...row,original_sha256:source.original_sha256,observed_at:source.observed_at,reuse:false}:null;
  };
  const coverage=preview?.source_coverage??[];
  const depthQualification=charts2SourceSetCoverage(coverage);
  const partialMdundo=depthQualification.state==="qualified_partial"?coverage.find(row=>row.source_key==="mdundo_ke"):undefined;
  const methods=snapshot?.source_methods??[];
  const unresolved=useMemo(()=>{
    const q=search.trim().toLocaleLowerCase("en");
    return [...(preview?.unresolved??[]),...(preview?.conflicts??[])].filter(x=>
      (reviewFilter==="all"||x.source_key===reviewFilter) &&
      (!q||(x.title+" "+(x.artist??"")+" "+(x.provider_track_id??"")).toLocaleLowerCase("en").includes(q)))
      .sort((a,b)=>(reviewPriorityUnits([b],preview?.source_coverage??[])??-1)-
        (reviewPriorityUnits([a],preview?.source_coverage??[])??-1)||appearanceKey(a).localeCompare(appearanceKey(b)));
  },[preview,search,reviewFilter]);
  const savedProviderOwner=(row:EvidenceRow)=>{
    if(!row.provider_track_id)return undefined;
    const owners=recordingList.filter(r=>r.appearances.some(a=>a.source_key===row.source_key&&a.provider_track_id===row.provider_track_id));
    return owners.length===1?owners[0]:undefined;
  };
  const displayPage=Math.min(page,Math.max(0,Math.ceil(unresolved.length/20)-1));
  const displayed=unresolved.slice(displayPage*20,(displayPage+1)*20);
  const queryMatches=(...values:(string|null|undefined)[])=>values.filter(Boolean).join(" ").toLocaleLowerCase("en").includes(search.trim().toLocaleLowerCase("en"));
  const sourceMatches=(rows:{source_key:string}[])=>reviewFilter==="all"||rows.some(row=>row.source_key===reviewFilter);
  const filteredCrossSource=crossSourceLeads.filter(lead=>
    (reviewQueue==="additions"?!!lead.recording_id:!lead.recording_id)&&sourceMatches(lead.observations)&&
    queryMatches(lead.title,...lead.observations.flatMap(row=>[row.title,row.artist,row.provider_track_id])));
  const filteredReviewLeads=reviewLeads.filter(lead=>sourceMatches(lead.observations)&&
    queryMatches(lead.title,...lead.observations.flatMap(row=>[row.title,row.artist,row.provider_track_id])));
  const manualAppearances=[...(preview?.unresolved??[]),...(preview?.conflicts??[])].filter(row=>appearanceQuery.trim()&&
    !draftRows.some(a=>appearanceKey(a)===appearanceKey(row))&&
    (row.title+" "+(row.artist??"")+" "+(row.provider_track_id??"")).toLocaleLowerCase("en").includes(appearanceQuery.trim().toLocaleLowerCase("en")));
  const activeCount=methods.filter(x=>x.review_state==="collector_admitted"&&
    x.authorization_expires_at&&Date.parse(x.authorization_expires_at)>Date.now()).length;

  return (
    <main className="mx-auto max-w-[1440px] space-y-3 p-4 pb-8 sm:p-5" aria-label="Private Charts Studio">
      <AdminCollectionHeader eyebrow="WAKILISHA / Charts 2.0" title="Charts Studio"
        description={tab==="review"?undefined:"Review the recordings behind the chart and their source evidence."}
        actions={<WkButton variant="ghost" onClick={()=>void refresh()} disabled={loading||!!busy||draftActive||!!pendingBatch}>
          {loading?"Checking Originals…":"Refresh Verified Evidence"}
        </WkButton>}/>
      {draftActive&&!reviewOpen&&<WkSurface className="flex flex-wrap items-center justify-between gap-3 p-3" role="status">
        <div><p className="text-[13px] font-bold text-wk-text">Unfinished Recording Review</p>
          <p className="text-[12px] text-wk-text-muted">{draftFields.find(f=>f.field==="title")?.value||"Recording"} · Your draft is retained in this session.</p></div>
        <WkButton onClick={()=>setReviewOpen(true)}>Resume Review</WkButton>
      </WkSurface>}
      <div className="flex flex-wrap items-center gap-2" role="status" aria-live="polite">
        <WkStateBadge tone={loading?"neutral":depthQualification.state==="complete"?"success":"warning"}>{loading?"Checking sources":depthQualification.state==="complete"?"Source coverage complete":partialMdundo?"Qualified partial coverage":preview?"Source coverage held":"Sources unavailable"}</WkStateBadge>
        <span className="text-[12px] text-wk-text-muted">
          A private review or freeze does not publish. Public release requires separate approval. {eligibilityReady?`${preview?.excluded?.length??0} excluded source appearances.`:""}
        </span>
      </div>
      {!loading&&partialMdundo&&<WkSurface role="status" className="p-3 text-[12px] text-wk-text-muted">
        Mdundo: {partialMdundo.observed_depth}/{partialMdundo.expected_depth} verified positions. The final {partialMdundo.expected_depth-partialMdundo.observed_depth} positions are unavailable. We do not invent rankings or scores. Source coverage qualification is not freeze or publication approval.
      </WkSurface>}
      {!loading&&preview&&depthQualification.state==="hold"&&<WkSurface role="status" className="p-3 text-[12px] text-wk-warning">
        Source coverage is incomplete or unqualified for a new private freeze. Check the Sources tab.
      </WkSurface>}
      {error && !reviewOpen && <WkSurface role="alert" className="border border-wk-danger p-4 text-[13px] text-wk-danger">{error}</WkSurface>}
      {notice && <div role="status" className="flex items-center justify-between gap-2 rounded-lg border border-wk-border px-3 py-1.5 text-[12px] text-wk-text"><span className="min-w-0 break-words">{notice}</span><WkButton variant="ghost" className="wk-button-sm shrink-0" onClick={()=>setNotice("")}>Dismiss</WkButton></div>}
      {!loading && snapshot?.state==="incomplete_source_set" &&
        <WkSurface className="p-5 text-wk-warning">
          Only {snapshot.receipt_count??0} of five original receipts are available. Private scoring is blocked.
        </WkSurface>}
      <div className={tab==="review"?"grid grid-cols-2 gap-2 sm:grid-cols-4":"grid grid-cols-2 gap-3 lg:grid-cols-4"}>
        {[
          ["Music Sources",coverage.length+" / 5"],
          ["Chart Positions",coverage.reduce((n,x)=>n+x.observed_depth,0)+" / 600"],
          ["Confirmed Recordings",String(preview?.candidates.length??0)],
          ["Songs to Check",String((preview?.unresolved.length??0)+(preview?.conflicts.length??0))],
        ].map(([label,value])=><AdminChartsKpiCard key={label} label={label} value={loading?"…":value} compact={tab==="review"}/>)}
      </div>
      <EditorialWorkflowRail activeId={tab} onChange={id=>setTab(id as Tab)} groups={[
        {label:"Edition",items:[{id:"sources",label:"Sources"},{id:"review",label:"Recording Review"},{id:"preview",label:"Top 100"}]},
        {label:"Evidence",items:[{id:"history",label:"Source History"},{id:"freeze",label:"Private Freeze"}]},
      ]}/>
      {tab==="sources" &&
        <section aria-label="Source health" className="space-y-3">
          <WkSurface className="p-4 text-[12px] text-wk-text-muted">
            A source's 24-hour admission can expire while its immutable evidence remains valid.
            New collection requires a fresh first-party probe and explicit approval.
            No collection is scheduled; every attempt requires an operator action.
          </WkSurface>
          {SOURCES.map(source=>{
            const cov=coverage.find(x=>x.source_key===source.key);
            const method=methods.find(x=>x.source_key===source.key);
            const admitted=method?.review_state==="collector_admitted"&&
              !!method.authorization_expires_at&&
              Date.parse(method.authorization_expires_at)>Date.now();
            const probe=probes[source.key];
            return <WkSurface key={source.key} className="space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-[15px] font-black text-wk-text">{source.label}</h2>
                  <p className="mt-1 text-[12px] text-wk-text-muted">
                    {source.weight}% · {source.method==="Official CSV"?source.method:"Native "+source.method} ·
                    {" "}{cov?cov.observed_depth+" / "+cov.expected_depth+" ranks":"No accepted receipt"}
                  </p>
                  <p className="mt-1 text-[11px] text-wk-text-muted">
                    Observed {DATE(cov?.observed_at)} · Provider week {DATE(cov?.provider_week_ending_date)}
                    {cov?.provider_updated_at?" · Provider updated "+DATE(cov.provider_updated_at):""}
                  </p>
                </div>
                <WkStateBadge tone={admitted?"success":"warning"}>{admitted?"Admission active":"Method held or expired"}</WkStateBadge>
              </div>
              {source.key==="youtube_ke" ? <div className="space-y-3">
                <p className="text-[12px] text-wk-text-muted">Upload the unmodified YouTube Charts Kenya Weekly Top Songs CSV. The file is retained privately with its SHA-256 and your attestation.</p>
                <div className="max-w-sm space-y-1">
                  <label htmlFor="charts2-week" className="text-[11px] font-bold text-wk-text">Native YouTube provider week</label>
                  <input id="charts2-week" value={week} onChange={e=>{setWeek(e.target.value);setYoutubeConsent(false);}}
                    placeholder="weekly:YYYYMMDD:YYYYMMDD:ke" className={fieldClass}/>
                </div>
                <WkUploadField id="charts2-youtube-export" accept=".csv,text/csv"
                  label="Choose YouTube CSV" ariaLabel="Choose YouTube official CSV"
                  description={youtubeFile?youtubeFile.name:"Official Kenya Weekly Top Songs export"}
                  disabled={!!busy||loading||draftActive||!!pendingBatch||!admin.can("manage_charts")}
                  onSelect={files=>{setYoutubeFile(files?.[0]??null);setYoutubeConsent(false);}}/>
                <WkCheckbox checked={youtubeConsent} onChange={setYoutubeConsent}>{YOUTUBE_EXPORT_ACK}</WkCheckbox>
                <WkButton type="button" className="wk-button-sm"
                  disabled={!youtubeFile||!youtubeConsent||!week.trim()||!!busy||loading||draftActive||!!pendingBatch||!admin.can("manage_charts")}
                  onClick={()=>void uploadYouTube()}>Upload official CSV</WkButton>
              </div> : <div className="flex flex-wrap gap-2">
                <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy||loading||draftActive||!!pendingBatch}
                  onClick={()=>void sourceAction(source.key,"verify_method")}>Verify first-party original</WkButton>
                <WkButton type="button" className="wk-button-sm" disabled={!admitted||!!busy||loading||draftActive||!!pendingBatch}
                  onClick={()=>void sourceAction(source.key,"collect")}>Collect / retry</WkButton>
              </div>}
              {source.key==="mdundo_ke" && <div className="space-y-3">
                <p className="text-[12px] text-wk-text-muted">If automatic collection returns fewer than 98 positions, upload the unmodified Mdundo Kenya Top Songs HTML captured within 24 hours. This records private evidence only; it does not admit automated collection.</p>
                <label htmlFor="charts2-mdundo-time" className="text-[11px] font-bold text-wk-text">Actual capture time (UTC ISO format)</label>
                <input id="charts2-mdundo-time" type="text" placeholder="2026-12-22T10:00:00.000Z" value={mdundoTime}
                  onChange={e=>{setMdundoTime(e.target.value);setMdundoConsent(false);}} className={fieldClass}/>
                <WkUploadField id="charts2-mdundo-page" accept=".html,.htm,text/html"
                  label="Choose Mdundo HTML" ariaLabel="Choose original Mdundo Kenya HTML"
                  description={mdundoFile?mdundoFile.name:"Original first-party page response"}
                  disabled={!!busy||loading||draftActive||!!pendingBatch||!admin.can("manage_charts")}
                  onSelect={files=>{setMdundoFile(files?.[0]??null);setMdundoConsent(false);}}/>
                <WkCheckbox checked={mdundoConsent} onChange={setMdundoConsent}>{MDUndo_ACK}</WkCheckbox>
                <WkButton type="button" className="wk-button-sm"
                  disabled={!mdundoFile||!mdundoTime||!mdundoConsent||!!busy||loading||draftActive||!!pendingBatch||!admin.can("manage_charts")}
                  onClick={()=>void uploadMdundo()}>Upload Mdundo page</WkButton>
              </div>}
              {probe && <div className="space-y-3 rounded-xl border border-wk-border bg-wk-surface-raised p-3">
                <p className="text-[12px] font-black text-wk-text">
                  Real probe verified · {probe.observed_depth}/{probe.expected_depth} ranks
                </p>
                <p className="break-all font-mono text-[11px] text-wk-text-muted">
                  SHA-256: {probe.original_sha256}
                </p>
                <WkCheckbox checked={sourceConsent===source.key}
                  onChange={checked=>setSourceConsent(checked?source.key:null)}>
                  I inspected this source, endpoint and original evidence, and explicitly approve a 24-hour evidence-only admission.
                </WkCheckbox>
                <WkButton type="button" className="wk-button-sm" disabled={sourceConsent!==source.key||!!busy||draftActive||!!pendingBatch}
                  onClick={()=>void approval(source.key)}>Approve exact method</WkButton>
              </div>}
              {method && <WkDisclosure className="text-[12px] text-wk-text-muted"
                summary="Method controls and revocation"
                triggerClassName="min-h-11 text-left font-bold text-wk-text underline underline-offset-4"
                contentClassName="space-y-2 pt-2">
                <p className="mt-2">Revision {method.method_revision} · Expires {DATE(method.authorization_expires_at)}</p>
                <label className="mt-2 block" htmlFor={"hold-"+source.key}>Reason for audited HOLD</label>
                <input id={"hold-"+source.key} value={holdReason} onChange={e=>setHoldReason(e.target.value)}
                  placeholder="Write a source-specific, factual hold reason" className={fieldClass}/>
                <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy||draftActive||!!pendingBatch||holdReason.trim().length<24}
                  onClick={()=>void hold(source.key,method.method_revision)}>Hold / revoke method</WkButton>
              </WkDisclosure>}
            </WkSurface>;
          })}
        </section>
      }
      <section hidden={tab!=="review"} aria-label="Recording identity review" className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
        <ReviewQueueNavigation value={reviewQueue} onChange={setReviewQueue} counts={{
          matches:crossSourceLeads.filter(l=>!l.recording_id).length,
          additions:crossSourceLeads.filter(l=>l.recording_id).length,
          priority:reviewLeads.length, bulk:batchCards.filter(c=>!c.hold).length,
          duplicates:savedPairs.length, saved:recordingList.length,
          appearances:(preview?.unresolved.length??0)+(preview?.conflicts.length??0),
          eligibility:preview?.unresolved.length??0,excluded:preview?.excluded?.length??0,
        }}/>
        {reviewQueue!=="bulk"&&reviewQueue!=="duplicates"&&<>
          <WkSearchField value={search} onChange={value=>{setSearch(value);setPage(0);}} ariaLabel="Filter identity observations"
            placeholder="Search titles, Artists, or provider IDs" className="flex-1 min-w-[min(100%,12rem)]"/>
          <WkSelect ariaLabel="Filter by Source" value={reviewFilter} className="w-full sm:w-56"
            onChange={value=>{setReviewFilter(value as SourceKey|"all");setPage(0);}}
            options={[{value:"all",label:"All Sources"},...SOURCES.map(source=>({value:source.key,label:source.label}))]}/>
        </>}
        </div>
        <div hidden={reviewQueue!=="bulk"}>
          <WkSurface className="space-y-2 p-4">
            <WkUploadField id="studio-apple-import" accept=".json,application/json" disabled={!!busy||loading||!!pendingBatch||!admin.can("manage_charts")}
              label="Import Apple Evidence" ariaLabel="Import Apple evidence" description="Choose the reviewed Apple catalogue JSON file."
              onSelect={files=>{const file=files?.[0];if(file)void importAppleEvidence(file);}}/>
            <p className="text-[11px] text-wk-text-muted">{Object.keys(importedApple).length} songs loaded. Available until you reload this page. Nothing is saved by importing.</p>
          </WkSurface>
        </div>
        {pendingBatch&&<WkSurface className="space-y-2 border border-wk-border p-4" role="status">
          <p className="text-[13px] font-bold text-wk-text">Batch Save Needs Confirmation</p>
          <p className="text-[12px] text-wk-text-muted">Check saved results first. A retry sends the same request ID and cannot create a second save for that request.</p>
          <div className="flex flex-wrap gap-2">
            <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy||loading||!admin.can("manage_charts")} onClick={checkBatch}>Check Saved Results</WkButton>
            <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy||loading||!admin.can("manage_charts")} onClick={()=>void operate("retry-determination-batch",()=>sendBatch(pendingBatch))}>Retry Same Batch</WkButton>
          </div>
        </WkSurface>}
        {(reviewQueue==="eligibility"||reviewQueue==="excluded")&&<>
          {!eligibilityReady?<WkSurface className="p-3 text-[13px] text-wk-warning" role="status">Eligibility review requires the updated local scoring runtime. Refresh verified evidence before making decisions.</WkSurface>:
            <EligibilityReview key={JSON.stringify([batchEpoch,reviewQueue,reviewFilter,search])} excluded={reviewQueue==="excluded"}
              rows={reviewQueue==="excluded"?(preview?.excluded??[]).filter(a=>sourceMatches([a])&&queryMatches(a.title,a.artist,a.provider_track_id)):
                unresolved.filter(a=>preview?.unresolved.some(u=>appearanceKey(u)===appearanceKey(a)))}
              disabled={!!busy||loading||!!pendingBatch||draftActive||!admin.can("manage_charts")} onSave={saveEligibility}/>}
        </>}
        {preview&&(reviewQueue==="matches"||reviewQueue==="additions")&&<WkSurface className="space-y-3 p-4" aria-label="Cross-source recording discovery">
          <WkDisclosure defaultExpanded={true}
            triggerClassName="flex w-full items-center justify-between gap-3 text-left text-[15px] font-black text-wk-text"
            summary={expanded=><><span>Cross-source matches to check · {filteredCrossSource.length}</span><span className="text-[12px] text-wk-text-muted">{expanded?"Collapse":"Expand"}</span></>}>
            <p className="py-2 text-[12px] text-wk-text-muted">Compare source evidence before confirming. Similar labels are leads, not proof; possible points count at most one appearance per source.</p>
            <div className="divide-y divide-wk-border">
              {filteredCrossSource.map(lead=>{
                const record=recordingList.find(r=>r.recording_id===lead.recording_id);
                return <StudioChartMusicRow key={lead.key} compact
                  entry={{title:lead.title,artist:record?fieldValue(record,"artist_display"):lead.observations.find(row=>row.artist)?.artist??null,
                    contributions:lead.observations.map(row=>({source_key:row.source_key,native_rank:row.rank,provider_track_id:row.provider_track_id??null}))}}
                  reviewedArtwork={record?fieldValue(record,"artwork_url"):undefined}
                  metadata={lead.recording_id?"Saved recording":"Possible match"}
                  supporting={<><p className="text-[11px] text-wk-text-muted">{lead.reason}</p>
                    <p className="text-[12px] font-semibold tabular-nums text-wk-text">Confirmed: {(lead.confirmed_units/200).toFixed(2)} · Possible additional: {lead.additional_units===null?"Unavailable":(lead.additional_units/200).toFixed(2)}{lead.additional_units!==null?" · Possible total: "+((lead.confirmed_units+lead.additional_units)/200).toFixed(2):""}</p></>}
                  expandedContent={<div className="mt-2 space-y-1">{lead.observations.map(row=><p key={appearanceKey(row)} className="break-words text-[12px] text-wk-text-muted">{SOURCE_LABEL[row.source_key as SourceKey]} #{row.rank} · {row.title} · {row.artist??"Artist not supplied"}</p>)}</div>}
                  action={<WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy||loading||!!pendingBatch||!admin.can("manage_charts")}
                    onClick={()=>openReviewLead(lead)}>{lead.recording_id?"Review Additions":"Compare Appearances"}</WkButton>}/>;
              })}
              {!filteredCrossSource.length&&<p className="py-2 text-[12px] text-wk-text-muted">No cross-source suggestions from the current labels. Unresolved appearances still need evidence review.</p>}
            </div>
          </WkDisclosure>
        </WkSurface>}
        <div hidden={reviewQueue!=="duplicates"}>
        {preview&&snapshot?.determination&&recordingList.length>1&&<SavedRecordingReconciliation
          key={JSON.stringify([batchEpoch,snapshot.determination.expected_receipts,recordingList.map(r=>r.id)])}
          records={recordingList} pairs={savedPairs} disabled={!!busy||loading||!!pendingBatch||draftActive||!admin.can("manage_charts")} onSave={saveBatch}/>}
        </div>
        <div hidden={reviewQueue!=="bulk"}>
        {preview&&snapshot?.determination&&<>
          {draftActive&&<p className="text-[12px] text-wk-text-muted">Save or cancel individual review before saving a batch.</p>}
          <AppleBatchReview key={batchKey} cards={batchCards} coverage={preview.source_coverage} operationError={error}
            disabled={!!busy||loading||!!pendingBatch||draftActive||!admin.can("manage_charts")} onSave={saveBatch}/>
        </>}
        </div>
        {reviewQueue==="saved"&&<WkSurface className="space-y-2 p-4">
          <h3 className="text-[15px] font-black text-wk-text">Saved Recordings</h3>
          <Link className="text-[12px] font-bold text-wk-brand underline" to="/admin/registry/tracks">Open Existing Registry Tracks</Link>
          <div className="max-h-[64dvh] divide-y divide-wk-border overflow-y-auto overscroll-contain">
            {recordingList.filter(r=>sourceMatches(r.appearances)&&queryMatches(fieldValue(r,"title"),fieldValue(r,"artist_display")))
              .map(r=><StudioChartMusicRow key={r.recording_id} compact
                entry={{title:fieldValue(r,"title"),artist:fieldValue(r,"artist_display")||null,contributions:r.appearances.map(a=>({source_key:a.source_key,native_rank:a.rank,provider_track_id:a.provider_track_id}))}}
                reviewedArtwork={fieldValue(r,"artwork_url")} metadata={"Revision "+r.revision}
                action={<WkButton type="button" disabled={!!busy||loading||!!pendingBatch} variant="ghost" className="wk-button-sm" onClick={()=>startDraft([],r)}>Review or Correct</WkButton>}/>)}
          </div>
        </WkSurface>}
        {reviewQueue==="priority"&&<WkSurface className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-[15px] font-black text-wk-text">Review by Possible Chart Points</h3>
              <p className="mt-1 text-[12px] text-wk-text-muted">
                {filteredReviewLeads.length} review leads, ordered by possible points. Leads can overlap. These estimates do not establish the final chart cutoff.
              </p>
            </div>
            {filteredReviewLeads.length>12 &&
              <WkButton type="button" variant="ghost" className="wk-button-sm"
                onClick={()=>setShowAllDuplicateGroups(value=>!value)}>
                {showAllDuplicateGroups?"Show Fewer":"Show All"}
              </WkButton>}
          </div>
          {aliasLookupWarning &&
            <p className="text-[12px] text-wk-warning" role="status">
              We couldn’t check every artist alias. Please review the names carefully.
            </p>}
          <div className="max-h-[64dvh] divide-y divide-wk-border overflow-y-auto overscroll-contain">
            {filteredReviewLeads.slice(0,showAllDuplicateGroups?undefined:12).map(group=>{
              const record=recordingList.find(r=>r.recording_id===group.recording_id);
              return <StudioChartMusicRow key={group.key} compact
                entry={{title:group.title,artist:record?fieldValue(record,"artist_display"):group.observations.find(row=>row.artist)?.artist??null,
                  contributions:group.observations.map(row=>({source_key:row.source_key,native_rank:row.rank,provider_track_id:row.provider_track_id??null}))}}
                reviewedArtwork={record?fieldValue(record,"artwork_url"):undefined}
                supporting={<><p className="text-[11px] text-wk-text-muted">{group.reason}</p>
                  {group.possible_existing&&<p className="text-[11px] text-wk-warning">Check saved recordings before creating a new one.</p>}
                  <p className="text-[12px] font-semibold tabular-nums text-wk-text">Confirmed points: {(group.confirmed_units/200).toFixed(2)} · Possible additional points: {group.additional_units===null?"Unavailable":(group.additional_units/200).toFixed(2)}</p>
                  {group.additional_units!==null&&<p className="text-[11px] text-wk-text-muted">Possible total if matches are confirmed: {((group.confirmed_units+group.additional_units)/200).toFixed(2)}</p>}</>}
                expandedContent={<div className="mt-2 space-y-1">{group.observations.map(row=><p key={appearanceKey(row)} className="break-words text-[12px] text-wk-text-muted">{SOURCE_LABEL[row.source_key as SourceKey]} #{row.rank} · {row.title} · {row.artist??"Artist not supplied"}</p>)}</div>}
                action={<WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy||loading||!!pendingBatch||!admin.can("manage_charts")} onClick={()=>openReviewLead(group)}>{group.recording_id?"Review Saved Recording":"Review Matches"}</WkButton>}/>;
            })}
            {!filteredReviewLeads.length &&
              <p className="py-3 text-[12px] text-wk-text-muted">No unresolved song leads to review right now.</p>}
          </div>
          <Link to="/admin/registry/artist-aliases" className="text-[12px] font-bold text-wk-brand underline">
            Manage Artist Aliases
          </Link>
        </WkSurface>}
        {reviewQueue==="appearances"&&<div>
          <WkSurface className="overflow-hidden">
            <div className="border-b border-wk-border px-4 py-3 text-[12px] font-semibold text-wk-text-muted">
              {unresolved.length} unresolved · {preview?.conflicts.length??0} conflicts · page {displayPage+1}
            </div>
            <div className="max-h-[64dvh] divide-y divide-wk-border overflow-y-auto overscroll-contain">
              {displayed.map(row=><StudioChartMusicRow key={appearanceKey(row)} compact
                entry={{title:row.title,artist:row.artist,contributions:[{source_key:row.source_key,native_rank:row.rank,provider_track_id:row.provider_track_id}]}}
                supporting={<p className="text-[11px] text-wk-warning">{row.reason.replaceAll("_"," ")}</p>}
                action={<WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy||loading||!!pendingBatch||!admin.can("manage_charts")}
                  onClick={()=>startDraft([row],savedProviderOwner(row)??null,(duplicateGroups.find(group=>group.observations.some(item=>appearanceKey(item)===appearanceKey(row)))?.observations??[row]) as EvidenceRow[])}>{savedProviderOwner(row)?"Review Saved Recording":"Review Recording"}</WkButton>}/>)}
              {unresolved.length===0 && <p className="p-5 text-[13px] text-wk-text-muted">No unresolved observations in this filter.</p>}
            </div>
            <div className="flex items-center justify-between border-t border-wk-border p-3">
              <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={displayPage===0}
                onClick={()=>setPage(Math.max(0,displayPage-1))}>Previous</WkButton>
              <span className="text-[12px] text-wk-text-muted">
                {Math.min(unresolved.length,displayPage*20+1)}–{Math.min(unresolved.length,(displayPage+1)*20)} of {unresolved.length}
              </span>
              <WkButton type="button" variant="ghost" className="wk-button-sm" disabled={(displayPage+1)*20>=unresolved.length}
                onClick={()=>setPage(displayPage+1)}>Next</WkButton>
            </div>
          </WkSurface>
        </div>}
      </section>
      {draftActive&&<RecordingReviewPanel
        reviewOpen={reviewOpen} busy={busy} loading={loading}
        canManageCharts={admin.can("manage_charts")} canManageRegistry={admin.can("manage_registry")} pendingBatch={!!pendingBatch}
        reviewView={reviewView} setReviewView={setReviewView} onClose={()=>{if(!busy)setReviewOpen(false);}}
        onDiscard={clearDraft} selected={selected} editing={editing}
        savedRecordings={recordingList} onUseSavedRecording={recordingId=>{
          const target=recordingList.find(record=>record.recording_id===recordingId);
          if(target)void startDraft([],target,[],draftRows);
        }}
        draftRows={draftRows} draftSuggestions={draftSuggestions} removedRows={removedRows}
        rejectedRow={rejectedRow} draftFields={draftFields} draftCredits={draftCredits}
        split={split} splitTitle={splitTitle} splitArtist={splitArtist}
        revoke={revoke} preview={preview} coverage={coverage}
        appearanceQuery={appearanceQuery} manualAppearances={manualAppearances} importedApple={importedApple}
        selectedTrack={selectedTrack} registryQuery={registryQuery} registryMatches={registryMatches}
        evidenceUrl={evidenceUrl} reviewNote={reviewNote} routineConfirmation={routineConfirmation}
        effectiveReviewNote={effectiveReviewNote} reviewConsent={reviewConsent} error={error}
        toggleRow={toggleRow} setRejectedRow={setRejectedRow} setAppearanceQuery={setAppearanceQuery}
        toReviewAppearance={toReviewAppearance} setSplit={setSplit} setSplitTitle={setSplitTitle}
        setSplitArtist={setSplitArtist} setRevoke={setRevoke} setReviewConsent={setReviewConsent}
        setReviewNote={setReviewNote} setEvidenceUrl={setEvidenceUrl} lookupApple={lookupApple}
        applyImportedApple={applyImportedApple} editField={editField} editCredit={editCredit}
        setDraftCredits={setDraftCredits} setSelectedTrack={setSelectedTrack} setRegistryQuery={setRegistryQuery}
        lookUpTrack={lookUpTrack} commitReview={commitReview}/>}


      {tab==="preview" && (preview?.candidates.length??0)>0 &&
        <section aria-label="Reviewed recording determinations" className="space-y-4">
          <WkSurface className="overflow-hidden">
            <div className="border-b border-wk-border p-4">
              <h2 className="text-[15px] font-black text-wk-text">Confirmed Recordings</h2>
              <p className="mt-1 text-[12px] text-wk-text-muted">
                These are the scores for reviewed recordings. The order can change as you review more songs.
              </p>
            </div>
            {(preview?.candidates??[]).slice(0,100).map((candidate,i)=>{
              const r=recordingList.find(item=>item.recording_id===candidate.recording_id);
              return <StudioChartMusicRow key={candidate.recording_id}
                entry={{position:i+1,title:fieldValue(r,"title")||"Recording identity unavailable",
                  artist:fieldValue(r,"artist_display")||null,score_points:candidate.score_points,
                  source_count:candidate.source_count,contributions:candidate.source_contributions.map(c=>({
                    source_key:c.source_key,native_rank:c.rank,provider_track_id:r?.appearances.find(a=>a.source_key===c.source_key&&a.rank===c.rank)?.provider_track_id??null}))}}
                reviewedArtwork={fieldValue(r,"artwork_url")}
                metadata={candidate.track_id?"Registry associated":"No Registry association"}
                action={r?<WkButton type="button" variant="ghost" className="wk-button-sm" disabled={!!busy||loading||!!pendingBatch} onClick={()=>startDraft([],r)}>Review</WkButton>:null}/>;
            })}
          </WkSurface>
        </section>}
      {tab==="preview" && snapshot?.native_review?.contract==="charts2-private-native-review/v1" &&
        <section aria-label="Recording chart review" className="space-y-5">
          <WkSurface className="overflow-hidden">
            <div className="border-b border-wk-border bg-wk-surface-raised/60 p-4 sm:p-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="font-[var(--wk-font-display)] text-[24px] font-black tracking-[-0.04em] text-wk-text sm:text-[30px]">
                    Provisional Song Leads
                  </h2>
                  <p className="mt-1 text-[12px] text-wk-text-muted">
                    These are suggested matches, not confirmed chart positions. Review the recordings before combining them.
                  </p>
                </div>
                <span className="text-[13px] font-semibold tabular-nums text-wk-text-soft">
                  {filteredReviewSongs.length} of {snapshot.native_review.count}
                </span>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <WkSearchField ariaLabel="Find a song or artist" value={reviewSongQuery} onChange={setReviewSongQuery}
                  placeholder="Find a song or artist" className="flex-1 sm:max-w-[360px]"/>
                <WkButton type="button" aria-pressed={!reviewMultipleOnly}
                  variant={!reviewMultipleOnly?"primary":"ghost"} className="wk-button-sm"
                  onClick={()=>setReviewMultipleOnly(false)}>All Songs</WkButton>
                <WkButton type="button" aria-pressed={reviewMultipleOnly}
                  variant={reviewMultipleOnly?"primary":"ghost"} className="wk-button-sm"
                  onClick={()=>setReviewMultipleOnly(true)}>Multiple Charts</WkButton>
              </div>
            </div>
            <div>
              {filteredReviewSongs.map((entry,i)=>
                <StudioChartMusicRow key={entry.position??i} entry={entry}
                  catalogSong={songForEntry(entry)}/>)}
              {!filteredReviewSongs.length &&
                <p className="px-5 py-8 text-center text-[13px] text-wk-text-muted">
                  No songs match this search.
                </p>}
            </div>
          </WkSurface>
          <WkSurface className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-wk-border px-4 py-4 sm:px-5">
              <div>
                <h3 className="text-[16px] font-black text-wk-text">Across More Than One Chart</h3>
                <p className="mt-1 text-[12px] text-wk-text-muted">
                  {snapshot.native_review.multi_source_occurrences.length} songs to check across charts.
                </p>
              </div>
              <WkButton type="button" variant="ghost" className="wk-button-sm"
                onClick={()=>setShowAllAppearances(v=>!v)}>
                {showAllAppearances?"Show Fewer":"Show All Matches"}
              </WkButton>
            </div>
            <div>
              {snapshot.native_review.multi_source_occurrences
                .slice(0,showAllAppearances?undefined:12).map((entry,i)=>
                <StudioChartMusicRow key={entry.title+"-"+i} entry={entry}
                  catalogSong={songForEntry(entry)} compact/>)}
            </div>
          </WkSurface>
          <WkSurface className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-wk-border px-4 py-4 sm:px-5">
              <div>
                <h3 className="text-[16px] font-black text-wk-text">Apple Music Matches to Check</h3>
                <p className="mt-1 text-[12px] text-wk-text-muted">
                  {snapshot.native_review.apple_title_review.length} possible matches. Check before combining songs.
                </p>
              </div>
              <WkButton type="button" variant="ghost" className="wk-button-sm"
                onClick={()=>setShowAllAppleLeads(v=>!v)}>
                {showAllAppleLeads?"Show Fewer":"Show All Titles"}
              </WkButton>
            </div>
            <div>
              {snapshot.native_review.apple_title_review
                .slice(0,showAllAppleLeads?undefined:8).map((lead,i)=>
                <div key={lead.apple_provider_track_id??i}>
                  <StudioChartMusicRow compact
                    entry={{title:lead.title,artist:null,
                      contributions:[{source_key:"apple_ke",native_rank:lead.apple_rank,
                        provider_track_id:lead.apple_provider_track_id}]}}
                    catalogSong={lead.apple_provider_track_id?
                      appleSongs[lead.apple_provider_track_id]??null:null}/>
                  <p className="-mt-2 px-4 pb-3 pl-[84px] text-[11px] text-wk-text-muted sm:pl-[102px]">
                    Also on {lead.possible_sources.map(k=>SOURCE_LABEL[k].split(" ")[0]).join(", ")}
                  </p>
                </div>)}
            </div>
          </WkSurface>
        </section>}
      {tab==="history" && <section aria-label="Immutable capture receipt history" className="space-y-3">
        <WkSurface className="p-4 text-[12px] text-wk-text-muted">
          The latest 35 immutable original-receipt records, without exposing raw Storage objects.
          The Edge worker independently rehashed the five selected originals for this Studio snapshot.
        </WkSurface>
        {(snapshot?.history??[]).map(row=>
          <WkSurface key={row.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div>
              <p className="font-black text-wk-text">{SOURCE_LABEL[row.source_key]}</p>
              <p className="text-[12px] text-wk-text-muted">{DATE(row.observed_at)} · {row.observed_depth}/{row.expected_depth} ranks · {row.observed_status}</p>
              <p className="mt-1 font-mono text-[11px] text-wk-text-muted">SHA {shorthand(row.original_sha256)} · Receipt {shorthand(row.id)}</p>
            </div>
            <WkStateBadge tone={row.observed_status==="succeeded"?"success":"warning"}>{row.native_period_authority.replaceAll("_"," ")}</WkStateBadge>
          </WkSurface>)}
      </section>}
      {tab==="freeze" && <RecordingReleasePanel key={batchEpoch} blocked={loading||draftActive||!!pendingBatch} busy={busy}
        canReview={admin.can("manage_charts")&&admin.can("manage_registry")} canPublish={admin.can("publish_charts")} operate={operate}/>}
      <footer className="border-t border-wk-border pt-4 text-[11px] text-wk-text-muted">
        Five-source evidence is private. Recording determination does not require Registry admission.
        A private freeze does not publish. Public release requires separate approval.
        {" "}Verified methods active: {activeCount}/5.
      </footer>
    </main>
  );
}

