export type SourceKey = "youtube_ke" | "mdundo_ke" | "apple_ke" | "audiomack_ke" | "shazam_ke";
export type Tab = "sources" | "review" | "preview" | "history" | "freeze";
export type EvidenceRow = {
  source_key: SourceKey; receipt_id: string; rank: number;
  title: string; artist: string | null; provider_track_id: string | null;
  reason: string;
};
export type Coverage = {
  source_key: SourceKey; receipt_id: string; source_weight_points: number;
  observed_depth: number; expected_depth: number; observed_status: string;
  original_sha256: string; observed_at: string;
  provider_updated_at: string | null;
  provider_week_ending_date: string | null;
  native_period_authority: string;
};
export type SourceMethod = {
  source_key: SourceKey; review_state: string;
  reviewed_method: string | null; method_revision: number;
  authorization_expires_at: string | null;
};
export type Candidate = {
  recording_id: string; track_id: string | null; score_points: string; score_units: number; source_count: number;
  source_contributions: Array<{
    source_key: SourceKey; credit_points: string; rank: number;
  }>;
};
export type ReceiptHistory = {
  id: string; source_key: SourceKey; observed_at: string;
  original_sha256: string; observed_depth: number; expected_depth: number;
  observed_status: string; native_period_authority: string;
  provider_week_ending_date: string | null;
};
export type Preview = {
  methodology_version: string; scoring_policy_version: string;
  review_status: string; frozen: false; can_publish: false;
  source_coverage: Coverage[]; candidates: Candidate[];
  unresolved: EvidenceRow[]; conflicts: EvidenceRow[];
  excluded?: (EvidenceRow & {event_id:string;revision:number})[];
  eligibility_policy_version?: string;
};
export type AppearanceRef = {receipt_id:string;original_sha256:string;rank:number;reuse:boolean};
export type ReviewedAppearance = AppearanceRef & {
  source_key:SourceKey;provider_track_id:string|null;title:string;artist:string|null;observed_at?:string;
};
export type FieldEvidence =
  | {kind:"receipt_observation";receipt_id:string;original_sha256:string;rank:number}
  | {kind:"reviewed_reference";url:string;note:string};
export type FieldAssertion = {field:string;value:string|number|{name:string;role:string};evidence:FieldEvidence;status?:string};
export type Recording = {
  id:string;recording_id:string;revision:number;canonical_track_id:string|null;
  state:"confirmed"|"revoked";appearances:ReviewedAppearance[];assertions:FieldAssertion[];
  review_note:string;evidence_url:string;
  rejected_appearances?: (ReviewedAppearance & {review_note:string;evidence_url:string})[];
};
export type Determination = {
  contract:string;recordings:Recording[];
  eligibility_decisions?: EligibilityDecision[];
  expected_receipts:Array<{receipt_id:string;original_sha256:string}>;
};
export type DraftField = {field:string;value:string;evidence?:FieldEvidence};
export type DraftCredit = {key:string;name:string;role:"primary"|"featured"|"unresolved";evidence?:FieldEvidence};
export const FIELD_LABELS:Record<string,string> = {
  title:"Recording title",artist_display:"Artist display credit",version:"Version",
  release_title:"Release title",duration_ms:"Duration (milliseconds)",isrc:"ISRC",
  release_date:"Release date",artwork_url:"Artwork URL",
};
export const FIELD_KEYS=Object.keys(FIELD_LABELS);
export const appearanceKey=(a:{receipt_id:string;rank:number})=>a.receipt_id+":"+a.rank;
export const refFor=(a:ReviewedAppearance):AppearanceRef=>({
  receipt_id:a.receipt_id,original_sha256:a.original_sha256,rank:a.rank,reuse:a.reuse,
});
export const fieldValue=(recording:Recording|undefined,field:string)=>
  String(recording?.assertions.find(a=>a.field===field)?.value??"");
export type SourceAppearance = {
  source_key: SourceKey; native_rank: number; provider_track_id: string | null;
  title: string; artist: string | null; credit_units: number;
};
export type NativeReviewEntry = {
  position?: number; title: string; artist: string | null;
  source_count: number; score_points: string; needs_recording_review: boolean;
  contributions: SourceAppearance[];
};
export type AppleTitleLead = {
  title: string; apple_rank: number; apple_provider_track_id: string | null;
  possible_sources: SourceKey[]; possible_artists: string[];
  contributes_extra_score: false;
};
export type NativeReview = {
  contract: string; count: number; candidate_count: number;
  entries: NativeReviewEntry[]; multi_source_occurrences: NativeReviewEntry[];
  apple_title_review: AppleTitleLead[]; freeze_ready: false; can_publish: false;
};
export type StudioResponse = {
  ok: boolean; state: string; preview?: Preview; native_review?: NativeReview | null; determination?: Determination;
  server_verified_originals?: number; source_methods?: SourceMethod[];
  history?: ReceiptHistory[]; read_at?: string;
  receipt_count?: number; error?: string;
};
export type RegistryTrack = { id: string; title: string; isrc: string | null; status: string };
export type Probe = {
  source_key: SourceKey; probe_id: string; expected_revision: number;
  original_sha256: string; observed_depth: number; expected_depth: number;
  provider_week_ending_date: string | null;
};

export const SOURCES: Array<{key: SourceKey; label: string; weight: number; method: string}> = [
  {key:"youtube_ke",label:"YouTube Kenya Weekly Top Songs",weight:30,method:"Official CSV"},
  {key:"mdundo_ke",label:"Mdundo Kenya Top Songs",weight:25,method:"GET"},
  {key:"apple_ke",label:"Apple Music Kenya Top 100",weight:20,method:"GET"},
  {key:"audiomack_ke",label:"Audiomack Kenya Weekly 100",weight:15,method:"GET"},
  {key:"shazam_ke",label:"Shazam Kenya Top 200",weight:10,method:"GET"},
];
export const SOURCE_LABEL = Object.fromEntries(SOURCES.map(s=>[s.key,s.label])) as Record<SourceKey,string>;
export const DECLARATION = "I have independently reviewed this recording, its selected appearances and the evidence for these fields. Nothing is published.";
export const DATE = (value?:string|null) => value
  ? new Date(value).toLocaleString("en-KE",{dateStyle:"medium",timeStyle:"short",timeZone:"Africa/Nairobi"})
  : "Not declared";
export const shorthand = (text:string) => text.length>20
  ? text.slice(0,12)+"…"+text.slice(-6):text;
export const fieldClass = "wk-input w-full min-w-0 text-[13px]";

/** Draft navigation uses saved identity or exact receipt coordinates, never a fuzzy label. */
export function recordingDraftKey(recordingId:string|null|undefined,anchor:Pick<EvidenceRow,"receipt_id"|"rank">|null|undefined):string|null {
  return recordingId?`recording:${recordingId}`:anchor?`appearance:${appearanceKey(anchor)}`:null;
}

/** Explicit reviewer selection only. Never infer identity from matching labels. */
export function planExistingRecordingAttachment(recording:Pick<Recording,"state"|"appearances"|"recording_id">,
  incoming:ReviewedAppearance[],preview:Pick<Preview,"unresolved"|"source_coverage"|"candidates">&Partial<Pick<Preview,"conflicts">>):ReviewedAppearance[] {
  if(recording.state!=="confirmed"||!incoming.length)throw new Error("Choose a saved recording and at least one unresolved appearance.");
  // Evidence belongs to a receipt, not a source for all time.
  const receipts=new Set(recording.appearances.map(row=>row.receipt_id));
  const sources=new Set<string>();
  for(const contribution of preview.candidates.find(row=>row.recording_id===recording.recording_id)?.source_contributions??[])
    sources.add(contribution.source_key);
  for(const row of incoming){
    const conflicts=(preview.conflicts??[]).filter(item=>!!item.provider_track_id&&recording.appearances.some(a=>
      a.source_key===item.source_key&&a.provider_track_id===item.provider_track_id));
    const exact=[...preview.unresolved,...conflicts].find(item=>appearanceKey(item)===appearanceKey(row)&&item.source_key===row.source_key&&
      item.provider_track_id===row.provider_track_id&&item.title===row.title&&item.artist===row.artist);
    const receipt=preview.source_coverage.find(item=>item.source_key===row.source_key&&item.receipt_id===row.receipt_id&&item.original_sha256===row.original_sha256);
    if(!exact||!receipt)throw new Error("An appearance is no longer unresolved in the reviewed receipts. Reopen the review.");
    if(receipts.has(row.receipt_id)||sources.has(row.source_key))throw new Error("The saved recording already has a position in this source receipt. Review the competing positions.");
    receipts.add(row.receipt_id);
    if(row.reuse&&!row.provider_track_id)throw new Error("An appearance without a provider ID cannot be reused automatically.");
    sources.add(row.source_key);
  }
  return [...recording.appearances,...incoming];
}

export const ELIGIBILITY_REASONS = [
  {value:"non_musical_sound",label:"Non-musical sound"},
  {value:"nonqualifying_reproduction",label:"Non-qualifying reproduction"},
  {value:"misattributed_or_misleading",label:"Misattributed or misleading recording"},
  {value:"other_ineligible",label:"Other evidenced ineligibility"},
] as const;
export type EligibilityReason=typeof ELIGIBILITY_REASONS[number]["value"];
export type EligibilityDecision={event_id:string;revision:number;state:"excluded"|"reopened";reason:EligibilityReason|"reconsidered";appearance:ReviewedAppearance;review_note:string;evidence_url:string;recorded_at:string};
export type EligibilityChange={state:"excluded"|"reopened";appearance:AppearanceRef;expected_event_id:string|null;reason:EligibilityReason|"reconsidered";review_note:string;evidence_url:string};
/** Exact active coordinates only, never an automatic title-based exclusion. */
export function buildEligibilityChanges(rows:EvidenceRow[],preview:Preview,determination:Determination,reason:EligibilityReason|"reconsidered",note:string,consent:boolean):EligibilityChange[]{
  if(!consent||!rows.length||rows.length>10||new Set(rows.map(appearanceKey)).size!==rows.length||preview.eligibility_policy_version!=="charts2-editorial-eligibility-v1"||!Array.isArray(determination.eligibility_decisions))throw new Error("Review and approve one to ten current appearances.");
  const reopen=reason==="reconsidered";
  const label=reopen?"Reconsidered previously excluded appearance":ELIGIBILITY_REASONS.find(r=>r.value===reason)?.label;
  if(!label||(reason==="other_ineligible"&&note.trim().length<40)||note.trim().length>1750)throw new Error("Choose a reason and provide specific evidence for other ineligibility.");
  return rows.map(row=>{
    const receipt=preview.source_coverage.find(c=>c.source_key===row.source_key&&c.receipt_id===row.receipt_id);
    const prior=determination.eligibility_decisions!.find(d=>appearanceKey(d.appearance)===appearanceKey(row));
    const live=(reopen?preview.excluded??[]:preview.unresolved).find(a=>appearanceKey(a)===appearanceKey(row)&&a.source_key===row.source_key&&a.title===row.title&&a.artist===row.artist&&a.provider_track_id===row.provider_track_id);
    if(!receipt||!live||!determination.expected_receipts.some(r=>r.receipt_id===receipt.receipt_id&&r.original_sha256===receipt.original_sha256)|| (reopen?prior?.state!=="excluded":prior?.state==="excluded"))throw new Error("The appearance changed. Refresh the current review.");
    if(prior&&prior.appearance.original_sha256!==receipt.original_sha256)throw new Error("Eligibility receipt changed.");
    return {state:reopen?"reopened":"excluded",appearance:{receipt_id:row.receipt_id,rank:row.rank,original_sha256:receipt.original_sha256,reuse:false},expected_event_id:prior?.event_id??null,reason,review_note:`Reviewer checked the selected source appearance and determined: ${label}.${note.trim()?" "+note.trim():""}`,evidence_url:""};
  });
}

/** Historical appearances remain evidence but cannot contribute to today's points. */
export function currentReviewAppearances<T extends Pick<ReviewedAppearance,"receipt_id"|"source_key">>(rows:T[],coverage:Pick<Coverage,"receipt_id"|"source_key">[]):T[]{
  return rows.filter(row=>coverage.some(c=>c.receipt_id===row.receipt_id&&c.source_key===row.source_key));
}

