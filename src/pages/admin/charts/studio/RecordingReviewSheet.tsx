import { useEffect, useRef, type ReactNode } from "react";
import { Sheet } from "@/components/design-system/primitives/Sheet";
import { WkTabs, type WkTabItem } from "@/components/design-system/primitives/Tabs";
import { wakilishaDialog } from "@/components/design-system/primitives/DialogProvider";
import { WkButton } from "@/components/design-system/primitives/Button";
import { AdminSaveState } from "@/components/design-system/admin/AdminSaveState";
import { AdminWorkspaceSection } from "@/components/design-system/admin/AdminWorkspaceSection";
import { WkRecordingArtwork } from "@/components/data-viz/WkRecordingArtwork";

export type RecordingReviewView = "appearances" | "details" | "credits" | "evidence" | "advanced";
const views: readonly WkTabItem<RecordingReviewView>[] = [
  {id:"appearances",label:"Appearances"},{id:"details",label:"Details"},
  {id:"credits",label:"Credits"},{id:"evidence",label:"Evidence"},
  {id:"advanced",label:"Advanced"},
];

export type RecordingDraftTarget = {key:string;title:string};

/** The route owns the draft; this shared dialog decides whether it may replace it. */
export async function chooseRecordingDraft(current:RecordingDraftTarget|null,next:RecordingDraftTarget,attachment=false):Promise<"open"|"resume"|"keep"> {
  if(!current)return "open";
  if(current.key===next.key)return "resume";
  const confirmed=await wakilishaDialog.confirm({
    title:attachment?"Use Saved Recording?":"Switch Recording?",
    message:attachment?`Move the selected source appearances into ${next.title} for review? Its saved metadata and credits will replace unsaved metadata edits. Nothing is saved until you approve the revised determination.`:`Your unfinished review of ${current.title} is retained. Discard that draft and open ${next.title}? Saved recording decisions will not be changed.`,
    confirmLabel:attachment?"Review With Saved Recording":"Discard and Open",cancelLabel:"Keep Current Draft",destructive:!attachment,
  });
  return confirmed?"open":"keep";
}

/** Domain composition only. All drafts and governed commands remain with the route. */
export function RecordingReviewSheet({open,busy,saving,onClose,onDiscard,view,onViewChange,title,artist,artwork,
  revision,selectedCount,possiblePoints,appearances,details,credits,evidence,advanced,approval,footer}: {
  open:boolean;busy:boolean;saving:boolean;onClose:()=>void;onDiscard:()=>void;
  view:RecordingReviewView;onViewChange:(view:RecordingReviewView)=>void;
  title:string;artist:string;artwork?:string;revision?:number;selectedCount:number;possiblePoints:number|null;
  appearances:ReactNode;details:ReactNode;credits:ReactNode;evidence:ReactNode;advanced:ReactNode;
  approval:ReactNode;footer:ReactNode;
}) {
  const identityRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(open){const body=identityRef.current?.closest<HTMLElement>("[data-wk-sheet-body]");if(body)body.scrollTop=0;}
  },[open,view]);
  const close=()=>{if(!busy)onClose();};
  const discard=async()=>{
    if(busy)return;
    if(await wakilishaDialog.confirm({title:"Discard Recording Draft?",message:"Unsaved changes to this recording will be lost. Existing saved decisions will remain.",confirmLabel:"Discard Draft",cancelLabel:"Keep Editing",destructive:true}))onDiscard();
  };
  const points=possiblePoints===null?"Not available":(possiblePoints/200).toFixed(2);
  const sections:Record<RecordingReviewView,ReactNode>={
    appearances:<div className="space-y-3">
      <AdminWorkspaceSection icon="Music" title="Source Appearances"> <div className="space-y-3">{appearances}</div></AdminWorkspaceSection>
      <AdminWorkspaceSection icon="Check" title="Recording Evidence"><div className="space-y-3">{evidence}</div></AdminWorkspaceSection>
    </div>,
    details:<AdminWorkspaceSection icon="Music" title="Recording Details"><div className="space-y-3">{details}</div></AdminWorkspaceSection>,
    credits:<AdminWorkspaceSection icon="Music" title="Artist Credits"><div className="space-y-3">{credits}</div></AdminWorkspaceSection>,
    evidence:<AdminWorkspaceSection icon="Check" title="Evidence and Decision"><div className="space-y-3">{evidence}{approval}</div></AdminWorkspaceSection>,
    advanced:<AdminWorkspaceSection icon="GitPullRequest" title="Recording Corrections"><div className="space-y-3">{advanced}</div></AdminWorkspaceSection>,
  };
  return <Sheet open={open} onClose={close} side="right" maxWidth="3xl" title="Recording Review" dismissable={!busy}
    bodyClassName="space-y-2" footer={<div className="space-y-1" data-charts-review-actions>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 text-[12px] font-semibold tabular-nums text-wk-text">{selectedCount} selected · {points} possible points</p>
        <AdminSaveState isDirty isSaving={saving}/>
      </div>
      <div className="flex flex-wrap items-center gap-1 [&>*]:min-w-0">
        {footer}
        <WkButton variant="ghost" className="wk-button-sm" disabled={busy} onClick={close}>Close and Keep Draft</WkButton>
        <WkButton variant="ghost" className="wk-button-sm" disabled={busy} onClick={()=>void discard()}>Discard…</WkButton>
      </div>
    </div>}>
    <div ref={identityRef} className="flex items-center gap-2" data-charts-review-identity>
      <WkRecordingArtwork url={artwork} title={title}/>
      <div className="min-w-0 flex-1"><h3 className="break-words text-lg font-bold text-wk-text">{title}</h3>
        <p className="break-words text-sm text-wk-text-soft">{artist}</p>
        <p className="text-[11px] text-wk-text-muted">{revision?`Editing Revision ${revision}`:"New Recording"}</p></div>
    </div>
    <WkTabs items={views} value={view} onChange={onViewChange} ariaLabel="Recording Review Sections" tabListClassName="sticky top-0 z-10 bg-wk-surface" panelClassName="pt-3">
      {sections[view]}
    </WkTabs>
  </Sheet>;
}
