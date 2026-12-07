import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/lib/supabase";
import { useAdminUser } from "@/hooks/useAdminUser";
import { WkSurface } from "@/components/design-system/primitives/Surface";
import { WkCheckbox } from "@/components/design-system/primitives/Checkbox";
import { WkDisclosure } from "@/components/design-system/primitives/Disclosure";
import { AdminChartsPageHeader } from "@/pages/admin/charts/components/AdminChartsPageHeader";
import { StudioChartMusicRow } from "@/components/admin/charts/StudioChartMusicRow";
import { loadVerifiedAppleChartSongs, type VerifiedAppleChartSong } from "@/services/chartsPrivate/appleCatalogReview";
import { suggestRecordingReviewGroups, type ReviewedArtistAlias, type ReviewedArtist } from "@/services/chartsPrivate/recordingReviewSuggestions";

type SourceKey = "youtube_ke" | "mdundo_ke" | "apple_ke" | "audiomack_ke" | "shazam_ke";
type Tab = "sources" | "review" | "preview" | "history" | "freeze";
type EvidenceRow = {
  source_key: SourceKey; receipt_id: string; rank: number;
  title: string; artist: string | null; provider_track_id: string | null;
  reason: string;
};
type Coverage = {
  source_key: SourceKey; receipt_id: string; source_weight_points: number;
  observed_depth: number; expected_depth: number; observed_status: string;
  original_sha256: string; observed_at: string;
  provider_updated_at: string | null;
  provider_week_ending_date: string | null;
  native_period_authority: string;
};
type SourceMethod = {
  source_key: SourceKey; review_state: string;
  reviewed_method: string | null; method_revision: number;
  authorization_expires_at: string | null;
};
type Candidate = {
  recording_id: string; track_id: string | null; score_points: string; source_count: number;
  source_contributions: Array<{
    source_key: SourceKey; credit_points: string; rank: number;
  }>;
};
type ReceiptHistory = {
  id: string; source_key: SourceKey; observed_at: string;
  original_sha256: string; observed_depth: number; expected_depth: number;
  observed_status: string; native_period_authority: string;
  provider_week_ending_date: string | null;
};
type Preview = {
  methodology_version: string; scoring_policy_version: string;
  review_status: string; frozen: false; can_publish: false;
  source_coverage: Coverage[]; candidates: Candidate[];
  unresolved: EvidenceRow[]; conflicts: EvidenceRow[];
};
type AppearanceRef = {receipt_id:string;original_sha256:string;rank:number;reuse:boolean};
type ReviewedAppearance = AppearanceRef & {
  source_key:SourceKey;provider_track_id:string|null;title:string;artist:string|null;
};
type FieldEvidence =
  | {kind:"receipt_observation";receipt_id:string;original_sha256:string;rank:number}
  | {kind:"reviewed_reference";url:string;note:string};
type FieldAssertion = {field:string;value:string|number|{name:string;role:string};evidence:FieldEvidence;status?:string};
type Recording = {
  id:string;recording_id:string;revision:number;canonical_track_id:string|null;
  state:"confirmed"|"revoked";appearances:ReviewedAppearance[];assertions:FieldAssertion[];
  review_note:string;evidence_url:string;
};
type Determination = {
  contract:string;recordings:Recording[];
  expected_receipts:Array<{receipt_id:string;original_sha256:string}>;
};
type DraftField = {field:string;value:string;evidence?:FieldEvidence};
type DraftCredit = {key:string;name:string;role:"primary"|"featured"|"unresolved";evidence?:FieldEvidence};
const FIELD_LABELS:Record<string,string> = {
  title:"Recording title",artist_display:"Artist display credit",version:"Version",
  release_title:"Release title",duration_ms:"Duration (milliseconds)",isrc:"ISRC",
  release_date:"Release date",artwork_url:"Artwork URL",
};
const FIELD_KEYS=Object.keys(FIELD_LABELS);
const appearanceKey=(a:{receipt_id:string;rank:number})=>a.receipt_id+":"+a.rank;
const refFor=(a:ReviewedAppearance):AppearanceRef=>({
  receipt_id:a.receipt_id,original_sha256:a.original_sha256,rank:a.rank,reuse:a.reuse,
});
const fieldValue=(recording:Recording|undefined,field:string)=>
  String(recording?.assertions.find(a=>a.field===field)?.value??"");
type SourceAppearance = {
  source_key: SourceKey; native_rank: number; provider_track_id: string | null;
  title: string; artist: string | null; credit_units: number;
};
type NativeReviewEntry = {
  position?: number; title: string; artist: string | null;
  source_count: number; score_points: string; needs_recording_review: boolean;
  contributions: SourceAppearance[];
};
type AppleTitleLead = {
  title: string; apple_rank: number; apple_provider_track_id: string | null;
  possible_sources: SourceKey[]; possible_artists: string[];
  contributes_extra_score: false;
};
type NativeReview = {
  contract: string; count: number; candidate_count: number;
  entries: NativeReviewEntry[]; multi_source_occurrences: NativeReviewEntry[];
  apple_title_review: AppleTitleLead[]; freeze_ready: false; can_publish: false;
};
type StudioResponse = {
  ok: boolean; state: string; preview?: Preview; native_review?: NativeReview | null; determination?: Determination;
  server_verified_originals?: number; source_methods?: SourceMethod[];
  history?: ReceiptHistory[]; read_at?: string;
  receipt_count?: number; error?: string;
};
type RegistryTrack = { id: string; title: string; isrc: string | null; status: string };
type Probe = {
  source_key: SourceKey; probe_id: string; expected_revision: number;
  original_sha256: string; observed_depth: number; expected_depth: number;
  provider_week_ending_date: string | null;
};

const SOURCES: Array<{key: SourceKey; label: string; weight: number; method: string}> = [
  {key:"youtube_ke",label:"YouTube Kenya Weekly Top Songs",weight:30,method:"POST"},
  {key:"mdundo_ke",label:"Mdundo Kenya Top Songs",weight:25,method:"GET"},
  {key:"apple_ke",label:"Apple Music Kenya Top 100",weight:20,method:"GET"},
  {key:"audiomack_ke",label:"Audiomack Kenya Weekly 100",weight:15,method:"GET"},
  {key:"shazam_ke",label:"Shazam Kenya Top 200",weight:10,method:"GET"},
];
const SOURCE_LABEL = Object.fromEntries(SOURCES.map(s=>[s.key,s.label])) as Record<SourceKey,string>;
const DECLARATION = "I have independently reviewed this recording, its selected appearances and the evidence for these fields. Nothing is published.";
const DATE = (value?:string|null) => value
  ? new Date(value).toLocaleString("en-KE",{dateStyle:"medium",timeStyle:"short",timeZone:"Africa/Nairobi"})
  : "Not declared";
const shorthand = (text:string) => text.length>20
  ? text.slice(0,12)+"…"+text.slice(-6):text;
const chip=(kind:"good"|"warn"|"muted")=>kind==="good"
  ?"bg-wk-success-soft text-wk-success":
  kind==="warn"?"bg-wk-warning-soft text-wk-warning":"bg-wk-surface-raised text-wk-text-muted";
const buttonPrimary = "rounded-xl bg-wk-brand px-4 py-2.5 text-[12px] font-black text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40";
const buttonSecondary = "rounded-xl border border-wk-border bg-wk-surface-raised px-3 py-2.5 text-[12px] font-bold text-wk-text hover:bg-wk-surface-raised/70 disabled:cursor-not-allowed disabled:opacity-40";
const fieldClass = "w-full min-w-0 rounded-xl border border-wk-border bg-wk-surface px-3 py-2.5 text-[13px] text-wk-text outline-none focus:border-wk-brand";

async function invokeStudio(mode:string,body:Record<string,unknown> = {}) {
  const {data,error}=await supabase.functions.invoke("charts2-capture?mode="+mode,{
    body,
  });
  if(error || !data?.ok) {
    throw new Error(
      (data && typeof data.error==="string" ? data.error : error?.message)
      ?? "charts2_studio_operation_failed"
    );
  }
  return data;
}

export default function ChartsStudioPage() {
  const admin=useAdminUser();
  const [tab,setTab]=useState<Tab>("sources");
  const [snapshot,setSnapshot]=useState<StudioResponse|null>(null);
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState("");
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  const [week,setWeek]=useState("");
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
  const [draftFields,setDraftFields]=useState<DraftField[]>([]);
  const [draftCredits,setDraftCredits]=useState<DraftCredit[]>([]);
  const [split,setSplit]=useState(false);
  const [splitTitle,setSplitTitle]=useState("");
  const [splitArtist,setSplitArtist]=useState("");
  const [revoke,setRevoke]=useState(false);
  const [draftReceiptSet,setDraftReceiptSet]=useState<Determination["expected_receipts"]>([]);
  const pendingSave=useRef<{signature:string;requestId:string}|null>(null);
  const [showAllAppearances,setShowAllAppearances]=useState(false);
  const [showAllAppleLeads,setShowAllAppleLeads]=useState(false);
  const [reviewSongQuery,setReviewSongQuery]=useState("");
  const [reviewMultipleOnly,setReviewMultipleOnly]=useState(false);
  const [appleSongs,setAppleSongs]=useState<Record<string,VerifiedAppleChartSong>>({});
  const [artistAliases,setArtistAliases]=useState<ReviewedArtistAlias[]>([]);
  const [registryArtists,setRegistryArtists]=useState<ReviewedArtist[]>([]);
  const [aliasLookupWarning,setAliasLookupWarning]=useState(false);
  const [showAllDuplicateGroups,setShowAllDuplicateGroups]=useState(false);

  const refresh=useCallback(async()=>{
    setLoading(true);setError("");
    try {setSnapshot(await invokeStudio("studio_determination_preview") as StudioResponse);}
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
        setNotice(SOURCE_LABEL[source]+": "+String(result.status)+". Evidence receipt recorded.");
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
    setSelected(null);setEditing(null);setDraftRows([]);setDraftFields([]);setDraftCredits([]);
    setSelectedTrack(null);setRegistryMatches([]);setRegistryQuery("");
    setReviewNote("");setEvidenceUrl("");setReviewConsent(false);
    setSplit(false);setSplitTitle("");setSplitArtist("");setRevoke(false);
    setDraftReceiptSet([]);pendingSave.current=null;
  };
  const startDraft=(rows:EvidenceRow[],recording:Recording|null=null)=>{
    if(!snapshot?.determination||!snapshot.preview)return;
    const available=rows.flatMap(row=>{
      const source=snapshot.preview?.source_coverage.find(x=>x.source_key===row.source_key&&x.receipt_id===row.receipt_id);
      return source?[{...row,original_sha256:source.original_sha256,reuse:false}]:[];
    });
    if(!recording&&!available.length)return;
    clearDraft();
    setDraftReceiptSet(snapshot.determination.expected_receipts);
    setEditing(recording);
    const anchor=available.find(row=>row.artist)??available[0];
    setDraftRows(recording?recording.appearances:anchor?[anchor]:[]);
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
    setEvidenceUrl(recording?.evidence_url??"");
    setTab("review");
  };
  const toggleRow=(row:ReviewedAppearance,checked:boolean)=>{
    if(checked&&draftRows.some(a=>a.receipt_id===row.receipt_id&&a.rank!==row.rank)){
      setError("Remove the other position from this source receipt before selecting a different one.");return;
    }
    setError("");
    setDraftRows(old=>checked?
      [...old.filter(item=>appearanceKey(item)!==appearanceKey(row)),row]:
      old.filter(item=>appearanceKey(item)!==appearanceKey(row)));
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
    const row=draftRows.find(item=>item.source_key==="apple_ke"&&item.provider_track_id);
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
  const commitReview=async()=>operate("save-determination",async()=>{
    if(!snapshot?.determination||!snapshot.preview||!reviewConsent||!admin.can("manage_charts"))
      throw new Error("Review the exact source set and confirm the determination.");
    if(JSON.stringify(draftReceiptSet)!==JSON.stringify(snapshot.determination.expected_receipts))
      throw new Error("The source receipts changed. Reopen the review against current evidence.");
    if(reviewNote.trim().length<40||!evidenceUrl.trim().startsWith("https://"))
      throw new Error("Give the independent recording evidence URL and at least 40 characters explaining the decision.");
    if(selectedTrack&&selectedTrack.id!==editing?.canonical_track_id&&!admin.can("manage_registry"))
      throw new Error("Registry review permission is required for a new Registry association.");
    const removed=editing?.appearances.filter(a=>!draftRows.some(row=>appearanceKey(row)===appearanceKey(a)))??[];
    if(!revoke&&!draftRows.length)throw new Error("Keep at least one appearance, or explicitly revoke the determination.");
    if(split&&(!editing||revoke||!removed.length||!splitTitle.trim()||!splitArtist.trim()))
      throw new Error("A split requires removed appearances and the reviewed title and Artist credit of the other recording.");
    const reference:FieldEvidence={kind:"reviewed_reference",url:evidenceUrl.trim(),note:reviewNote.trim()};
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
      review_note:reviewNote.trim(),evidence_url:evidenceUrl.trim(),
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
    clearDraft();setPage(0);
    setNotice(split?"Split saved atomically.":revoke?"Determination revoked.":"Recording determination saved.");
    await refresh();
  });
  const preview=snapshot?.preview;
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
  const openDuplicateGroup=(rows: EvidenceRow[])=>startDraft(rows);
  const recordingList=(snapshot?.determination?.recordings??[]).filter(r=>r.state==="confirmed");
  const draftActive=!!selected||!!editing;
  const removedRows=editing?.appearances.filter(a=>!draftRows.some(row=>appearanceKey(row)===appearanceKey(a)))??[];
  const toReviewAppearance=(row:EvidenceRow):ReviewedAppearance|null=>{
    const source=preview?.source_coverage.find(x=>x.source_key===row.source_key&&x.receipt_id===row.receipt_id);
    return source?{...row,original_sha256:source.original_sha256,reuse:false}:null;
  };
  const coverage=preview?.source_coverage??[];
  const methods=snapshot?.source_methods??[];
  const unresolved=useMemo(()=>{
    const q=search.trim().toLocaleLowerCase("en");
    return [...(preview?.unresolved??[]),...(preview?.conflicts??[])].filter(x=>
      (reviewFilter==="all"||x.source_key===reviewFilter) &&
      (!q||(x.title+" "+(x.artist??"")+" "+(x.provider_track_id??"")).toLocaleLowerCase("en").includes(q)));
  },[preview,search,reviewFilter]);
  const displayed=unresolved.slice(page*20,(page+1)*20);
  const activeCount=methods.filter(x=>x.review_state==="collector_admitted"&&
    x.authorization_expires_at&&Date.parse(x.authorization_expires_at)>Date.now()).length;

  return (
    <main className="mx-auto max-w-[1440px] space-y-5 p-4 pb-16 sm:p-6" aria-label="Private Charts Studio">
      <AdminChartsPageHeader eyebrow="WAKILISHA / Charts 2.0"
        title="Charts Studio"
        description="Review the songs behind the chart and check their sources.">
        <button type="button" onClick={()=>void refresh()} disabled={loading||!!busy} className={buttonSecondary}>
          {loading?"Checking originals…":"Refresh verified evidence"}
        </button>
      </AdminChartsPageHeader>
      <div className="flex flex-wrap items-center gap-2" role="status" aria-live="polite">
        <span className={"rounded-full px-3 py-1 text-[11px] font-black "+chip(preview?"good":"warn")}>
          {loading?"Checking sources":preview?"Sources ready":"Sources unavailable"}
        </span>
        <span className="text-[12px] text-wk-text-muted">
          Private review only. Nothing is published from this page.
        </span>
      </div>
      {error && <WkSurface role="alert" className="border border-wk-danger p-4 text-[13px] text-wk-danger">{error}</WkSurface>}
      {notice && <WkSurface role="status" className="p-4 text-[13px] font-semibold text-wk-text">{notice}</WkSurface>}
      {!loading && snapshot?.state==="incomplete_source_set" &&
        <WkSurface className="p-5 text-wk-warning">
          Only {snapshot.receipt_count??0} of five original receipts are available. Private scoring is blocked.
        </WkSurface>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Music Sources",coverage.length+" / 5"],
          ["Chart Positions",String(coverage.reduce((n,x)=>n+x.observed_depth,0))],
          ["Confirmed Recordings",String(preview?.candidates.length??0)],
          ["Songs to Check",String((preview?.unresolved.length??0)+(preview?.conflicts.length??0))],
        ].map(([label,value])=>
          <WkSurface key={label} className="p-4">
            <p className="text-[11px] font-black uppercase tracking-wider text-wk-text-muted">{label}</p>
            <p className="mt-2 text-[27px] font-black tabular-nums text-wk-text">{loading?"…":value}</p>
          </WkSurface>
        )}
      </div>
      <nav aria-label="Charts Studio work areas" className="flex flex-wrap gap-2">
        {([
          ["sources","Sources"],["review","Recording Review"],
          ["preview","Top 100"],["history","Source History"],
          ["freeze","Private Freeze"],
        ] as Array<[Tab,string]>).map(([id,label])=>
          <button type="button" key={id} onClick={()=>setTab(id)} aria-current={tab===id?"page":undefined}
            className={"rounded-xl px-4 py-2.5 text-[12px] font-bold transition-colors "+
              (tab===id?"bg-wk-brand text-white":"border border-wk-border bg-wk-surface text-wk-text")}>{label}</button>
        )}
      </nav>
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
                    {source.weight}% · Native {source.method} ·
                    {" "}{cov?cov.observed_depth+" / "+cov.expected_depth+" ranks":"No accepted receipt"}
                  </p>
                  <p className="mt-1 text-[11px] text-wk-text-muted">
                    Observed {DATE(cov?.observed_at)} · Provider week {DATE(cov?.provider_week_ending_date)}
                    {cov?.provider_updated_at?" · Provider updated "+DATE(cov.provider_updated_at):""}
                  </p>
                </div>
                <span className={"rounded-full px-3 py-1 text-[11px] font-black "+chip(admitted?"good":"warn")}>
                  {admitted?"Admission active":"Method held or expired"}
                </span>
              </div>
              {source.key==="youtube_ke" &&
                <div className="max-w-sm space-y-1">
                  <label htmlFor="charts2-week" className="text-[11px] font-bold text-wk-text">Native YouTube provider week</label>
                  <input id="charts2-week" value={week} onChange={e=>setWeek(e.target.value)}
                    placeholder="weekly:YYYYMMDD:YYYYMMDD:ke" className={fieldClass}/>
                </div>}
              <div className="flex flex-wrap gap-2">
                <button type="button" className={buttonSecondary} disabled={!!busy||loading}
                  onClick={()=>void sourceAction(source.key,"verify_method")}>Verify first-party original</button>
                <button type="button" className={buttonPrimary} disabled={!admitted||!!busy||loading}
                  onClick={()=>void sourceAction(source.key,"collect")}>Collect / retry</button>
              </div>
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
                <button type="button" className={buttonPrimary} disabled={sourceConsent!==source.key||!!busy}
                  onClick={()=>void approval(source.key)}>Approve exact method</button>
              </div>}
              {method && <WkDisclosure className="text-[12px] text-wk-text-muted"
                summary="Method controls and revocation"
                triggerClassName="min-h-11 text-left font-bold text-wk-text underline underline-offset-4"
                contentClassName="space-y-2 pt-2">
                <p className="mt-2">Revision {method.method_revision} · Expires {DATE(method.authorization_expires_at)}</p>
                <label className="mt-2 block" htmlFor={"hold-"+source.key}>Reason for audited HOLD</label>
                <input id={"hold-"+source.key} value={holdReason} onChange={e=>setHoldReason(e.target.value)}
                  placeholder="Write a source-specific, factual hold reason" className={fieldClass}/>
                <button type="button" className={buttonSecondary} disabled={!!busy||holdReason.trim().length<24}
                  onClick={()=>void hold(source.key,method.method_revision)}>Hold / revoke method</button>
              </WkDisclosure>}
            </WkSurface>;
          })}
        </section>
      }
      {tab==="review" && <section aria-label="Recording identity review" className="space-y-4">
        <WkSurface className="p-4">
          <h2 className="text-[15px] font-black text-wk-text">Review Recordings</h2>
          <p className="mt-1 text-[12px] text-wk-text-muted">
            Compare source appearances, confirm the recording and save its evidence together.
            A Registry association is optional. A missing provider ID does not prevent an exact receipt review.
          </p>
          <Link className="text-[12px] font-bold text-wk-brand underline" to="/admin/registry/tracks">Open existing Registry tracks</Link>
        </WkSurface>
        {recordingList.length>0&&<WkSurface className="space-y-2 p-4">
          <h3 className="text-[15px] font-black text-wk-text">Saved Recordings</h3>
          <div className="max-h-64 divide-y divide-wk-border overflow-y-auto">
            {recordingList.filter(r=>!search.trim()||
              (fieldValue(r,"title")+" "+fieldValue(r,"artist_display")).toLowerCase().includes(search.trim().toLowerCase()))
              .map(r=><div key={r.recording_id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0"><p className="text-[13px] font-bold text-wk-text">{fieldValue(r,"title")}</p>
                  <p className="text-[11px] text-wk-text-muted">{fieldValue(r,"artist_display")} · Revision {r.revision}</p></div>
                <button type="button" disabled={!!busy||loading} className={buttonSecondary}
                  onClick={()=>startDraft([],r)}>Review or correct</button>
              </div>)}
          </div>
        </WkSurface>}
        <WkSurface className="space-y-3 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-[15px] font-black text-wk-text">Songs That Might Match</h3>
              <p className="mt-1 text-[12px] text-wk-text-muted">
                {duplicateGroups.length} possible groups. Song titles and known artist names help us find them.
              </p>
            </div>
            {duplicateGroups.length>12 &&
              <button type="button" className={buttonSecondary}
                onClick={()=>setShowAllDuplicateGroups(value=>!value)}>
                {showAllDuplicateGroups?"Show Fewer":"Show All"}
              </button>}
          </div>
          {aliasLookupWarning &&
            <p className="text-[12px] text-wk-warning" role="status">
              We couldn’t check every artist alias. Please review the names carefully.
            </p>}
          <div className="divide-y divide-wk-border">
            {duplicateGroups.slice(0,showAllDuplicateGroups?undefined:12).map(group=>
              <div key={group.key} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-black text-wk-text">{group.title}</p>
                  <p className="text-[11px] text-wk-text-muted">{group.reason}</p>
                  <p className="mt-1 text-[11px] text-wk-text-muted">
                    {group.observations.map(row=>SOURCE_LABEL[row.source_key as SourceKey].split(" ")[0]+
                      " #"+row.rank+" ("+(row.artist??"Artist not given")+")").join(" · ")}
                  </p>
                </div>
                <button type="button" className={buttonSecondary}
                  disabled={!!busy||loading||!admin.can("manage_charts")}
                  onClick={()=>openDuplicateGroup(group.observations as EvidenceRow[])}>
                  Review Matches
                </button>
              </div>)}
            {!duplicateGroups.length &&
              <p className="py-3 text-[12px] text-wk-text-muted">No matching songs to review right now.</p>}
          </div>
          <Link to="/admin/registry/artist-aliases" className="text-[12px] font-bold text-wk-brand underline">
            Manage Artist Aliases
          </Link>
        </WkSurface>
        <div className="flex flex-wrap gap-2">
          <input aria-label="Filter identity observations" value={search}
            onChange={e=>{setSearch(e.target.value);setPage(0);}}
            placeholder="Search titles, artists, provider IDs" className={fieldClass+" max-w-md"}/>
          {(["all",...SOURCES.map(x=>x.key)] as Array<SourceKey|"all">).map(s=>
            <button key={s} type="button"
              onClick={()=>{setReviewFilter(s);setPage(0);}}
              className={s===reviewFilter?buttonPrimary:buttonSecondary}>
              {s==="all"?"All":SOURCE_LABEL[s].split(" ")[0]}
            </button>
          )}
        </div>
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
          <WkSurface className="overflow-hidden">
            <div className="border-b border-wk-border px-4 py-3 text-[12px] font-semibold text-wk-text-muted">
              {unresolved.length} unresolved · {preview?.conflicts.length??0} conflicts · page {page+1}
            </div>
            <div className="divide-y divide-wk-border">
              {displayed.map(row=>
                <div key={row.receipt_id+":"+row.rank} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-[12px] font-black text-wk-text">#{row.rank} {row.title}</p>
                    <p className="text-[11px] text-wk-text-muted">{row.artist??"Artist not given"} · {SOURCE_LABEL[row.source_key]}</p>
                    <p className="mt-1 text-[11px] text-wk-warning">{row.reason.replaceAll("_"," ")}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className={buttonSecondary}
                      disabled={!!busy||loading||!admin.can("manage_charts")}
                      onClick={()=>startDraft([row])}>Review exact identity</button>
                    {draftActive&&<button type="button" className={buttonSecondary}
                      disabled={!!busy||loading||draftRows.some(a=>appearanceKey(a)===appearanceKey(row))}
                      onClick={()=>{const a=toReviewAppearance(row);if(a)toggleRow(a,true);}}>Add to review</button>}
                  </div>
                </div>)}
              {unresolved.length===0 && <p className="p-5 text-[13px] text-wk-text-muted">No unresolved observations in this filter.</p>}
            </div>
            <div className="flex items-center justify-between border-t border-wk-border p-3">
              <button type="button" className={buttonSecondary} disabled={page===0}
                onClick={()=>setPage(Math.max(0,page-1))}>Previous</button>
              <span className="text-[12px] text-wk-text-muted">
                {Math.min(unresolved.length,page*20+1)}–{Math.min(unresolved.length,(page+1)*20)} of {unresolved.length}
              </span>
              <button type="button" className={buttonSecondary} disabled={(page+1)*20>=unresolved.length}
                onClick={()=>setPage(page+1)}>Next</button>
            </div>
          </WkSurface>
          <WkSurface className="space-y-3 p-4">
            <h2 className="text-[15px] font-black text-wk-text">Recording Determination</h2>
            {!draftActive?<p className="text-[12px] text-wk-text-muted">Choose a song or a saved recording to review.</p>:<>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[12px] font-bold text-wk-text">{editing?"Correct revision "+editing.revision:"New determination"}</p>
                <button type="button" className={buttonSecondary} disabled={!!busy} onClick={clearDraft}>Cancel</button>
              </div>
              {editing&&<WkCheckbox checked={revoke} disabled={!!busy} onChange={value=>{
                setRevoke(value);setSplit(false);setReviewConsent(false);
              }}>Revoke this recording determination</WkCheckbox>}
              {!revoke&&<>
                <p className="text-[12px] font-black text-wk-text">Selected appearances ({draftRows.length})</p>
                <p className="text-[11px] text-wk-text-muted">Keep only the appearances that represent this recording. Choose only one source position per recording in the current chart.</p>
                {draftRows.map(row=><div key={appearanceKey(row)} className="space-y-1 rounded-lg border border-wk-border p-2">
                  <WkCheckbox checked disabled={!!busy} onChange={value=>toggleRow(row,value)}>
                    {SOURCE_LABEL[row.source_key]} #{row.rank} · {row.title} · {row.artist??"Artist not supplied"}
                  </WkCheckbox>
                  {row.provider_track_id?<WkCheckbox checked={row.reuse} disabled={!!busy}
                    onChange={value=>toggleRow({...row,reuse:value},true)}>
                    Reuse this exact provider ID in later weeks if the source labels still agree
                  </WkCheckbox>:<p className="text-[11px] text-wk-text-muted">Receipt-only review (no provider ID).</p>}
                </div>)}
                {selected&&duplicateGroups.find(group=>group.observations.some(row=>appearanceKey(row)===appearanceKey(selected)))?.observations.map(row=>{
                  if(draftRows.some(a=>appearanceKey(a)===appearanceKey(row)))return null;
                  const a=toReviewAppearance(row as EvidenceRow);
                  return a?<WkCheckbox key={appearanceKey(a)} checked={false} disabled={!!busy}
                    onChange={value=>toggleRow(a,value)}>
                    Possible match: {SOURCE_LABEL[a.source_key]} #{a.rank} · {a.title} · {a.artist??"Artist not supplied"}
                  </WkCheckbox>:null;
                })}
                {removedRows.length>0&&<div className="space-y-2 rounded-lg border border-wk-border p-3">
                  <p className="text-[12px] text-wk-text-muted">{removedRows.length} removed appearance(s) will no longer count for this recording.</p>
                  {removedRows.map(row=><button key={appearanceKey(row)} type="button" className={buttonSecondary}
                    disabled={!!busy} onClick={()=>toggleRow(row,true)}>Restore {SOURCE_LABEL[row.source_key]} #{row.rank}</button>)}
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
                <h3 className="text-[12px] font-black text-wk-text">Recording metadata</h3>
                <p className="text-[11px] text-wk-text-muted">
                  Leave unknown fields blank. Matching source labels retain exact receipt provenance.
                  Other fields require the reviewed reference below. Apple results are reviewer-asserted, not canonical truth.
                </p>
                <button type="button" className={buttonSecondary} disabled={!!busy||!draftRows.some(a=>a.source_key==="apple_ke"&&a.provider_track_id)}
                  onClick={()=>void lookupApple()}>Look up selected Apple song</button>
                {draftFields.map(f=><div key={f.field} className="space-y-1">
                  <label htmlFor={"determination-"+f.field} className="text-[12px] font-bold text-wk-text">{FIELD_LABELS[f.field]}</label>
                  <input id={"determination-"+f.field} className={fieldClass} value={f.value}
                    disabled={!!busy} onChange={e=>editField(f.field,e.target.value)}/>
                  {f.evidence&&<div className="space-y-1">
                    <p className="break-all text-[11px] text-wk-text-muted">
                      {f.evidence.kind==="receipt_observation"?"Exact receipt observation":f.evidence.url}
                    </p>
                    <button type="button" className={buttonSecondary} disabled={!!busy}
                      onClick={()=>editField(f.field,f.value)}>Re-review field evidence</button>
                  </div>}
                </div>)}
                <h3 className="text-[12px] font-black text-wk-text">Individual credits (optional)</h3>
                <p className="text-[11px] text-wk-text-muted">Add a name and role only when your reviewed evidence supports it. Do not split a combined Artist label by guessing.</p>
                {draftCredits.map((credit,i)=><div key={credit.key} className="space-y-2 rounded-lg border border-wk-border p-2">
                  <label htmlFor={"credit-name-"+i} className="text-[12px] font-bold text-wk-text">Credit name</label>
                  <input id={"credit-name-"+i} className={fieldClass} value={credit.name} disabled={!!busy}
                    onChange={event=>editCredit(credit.key,{name:event.target.value})}/>
                  <label htmlFor={"credit-role-"+i} className="text-[12px] font-bold text-wk-text">Credit role</label>
                  <select id={"credit-role-"+i} className={fieldClass} value={credit.role} disabled={!!busy}
                    onChange={event=>editCredit(credit.key,{role:event.target.value as DraftCredit["role"]})}>
                    <option value="unresolved">Role not determined</option><option value="primary">Primary</option><option value="featured">Featured</option>
                  </select>
                  {credit.evidence&&<p className="break-all text-[11px] text-wk-text-muted">{credit.evidence.kind==="receipt_observation"?"Exact receipt observation":credit.evidence.url}</p>}
                  <button type="button" className={buttonSecondary} disabled={!!busy}
                    onClick={()=>{setDraftCredits(old=>old.filter(item=>item.key!==credit.key));setReviewConsent(false);}}>Remove credit</button>
                </div>)}
                <button type="button" className={buttonSecondary} disabled={!!busy||draftCredits.length>=32}
                  onClick={()=>{setDraftCredits(old=>[...old,{key:crypto.randomUUID(),name:"",role:"unresolved"}]);setReviewConsent(false);}}>Add evidenced credit</button>
                <h3 className="text-[12px] font-black text-wk-text">Registry association (optional)</h3>
                <p className="text-[11px] text-wk-text-muted">No new Registry Track is created by this decision.</p>
                {selectedTrack&&<div className="space-y-1 rounded-lg border border-wk-border p-2">
                  <p className="break-all text-[12px] font-bold text-wk-text">{selectedTrack.title} · {selectedTrack.id}</p>
                  {admin.can("manage_registry")&&<button type="button" disabled={!!busy} className={buttonSecondary}
                    onClick={()=>{setSelectedTrack(null);setReviewConsent(false);}}>Remove association</button>}
                </div>}
                {admin.can("manage_registry")&&<>
                  <label htmlFor="studio-registry-query" className="text-[12px] font-bold text-wk-text">Find an existing Registry recording</label>
                  <div className="flex gap-2">
                    <input id="studio-registry-query" value={registryQuery} onChange={e=>setRegistryQuery(e.target.value)} className={fieldClass}/>
                    <button type="button" className={buttonSecondary} disabled={!!busy||registryQuery.trim().length<2}
                      onClick={()=>void lookUpTrack()}>Search</button>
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
              <label htmlFor="studio-evidence" className="text-[12px] font-bold text-wk-text">Link To Recording Evidence</label>
              <input id="studio-evidence" type="url" className={fieldClass} value={evidenceUrl} disabled={!!busy}
                onChange={e=>{setEvidenceUrl(e.target.value);setReviewConsent(false);}} placeholder="https://… specific recording evidence"/>
              <label htmlFor="studio-note" className="text-[12px] font-bold text-wk-text">Evidence and decision</label>
              <textarea id="studio-note" rows={4} className={fieldClass} value={reviewNote} disabled={!!busy}
                onChange={e=>{setReviewNote(e.target.value);setReviewConsent(false);}}
                placeholder="Explain the recording identity, any differences and the evidence for metadata not supplied in a chart receipt."/>
              <div className="space-y-2 rounded-xl border border-wk-border bg-wk-surface-raised p-3">
                <h3 className="text-[12px] font-black text-wk-text">Before You Approve</h3>
                <p className="text-[12px] text-wk-text">{revoke?"Remove this determination from scoring.":split?
                  "Save both recording revisions together.": "Save one recording and recalculate its chart contributions."}
                  {" "}Original evidence stays intact. Nothing is published.</p>
              </div>
              <WkCheckbox checked={reviewConsent} disabled={!!busy} onChange={setReviewConsent}>{DECLARATION}</WkCheckbox>
              <button type="button" className={buttonPrimary} disabled={!!busy||loading||!snapshot?.preview||
                !reviewConsent||(!revoke&&!draftRows.length)||reviewNote.trim().length<40||!evidenceUrl.startsWith("https://")}
                onClick={()=>void commitReview()}>
                {revoke?"Revoke determination":split?"Save recording split":"Save determination"}
              </button>
            </>}
          </WkSurface>
        </div>
      </section>}


      {tab==="preview" && snapshot?.native_review?.contract==="charts2-private-native-review/v1" &&
        <section aria-label="Recording chart review" className="space-y-5">
          <WkSurface className="overflow-hidden">
            <div className="border-b border-wk-border bg-wk-surface-raised/60 p-4 sm:p-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="font-[var(--wk-font-display)] text-[24px] font-black tracking-[-0.04em] text-wk-text sm:text-[30px]">
                    Top 100 to Review
                  </h2>
                  <p className="mt-1 text-[12px] text-wk-text-muted">
                    Songs from Kenya’s leading music charts. Check the recording before approval.
                  </p>
                </div>
                <span className="text-[13px] font-semibold tabular-nums text-wk-text-soft">
                  {filteredReviewSongs.length} of {snapshot.native_review.count}
                </span>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <label htmlFor="charts-studio-track-search" className="sr-only">Find a song or artist</label>
                <input id="charts-studio-track-search" type="text" inputMode="search"
                  value={reviewSongQuery} onChange={event=>setReviewSongQuery(event.target.value)}
                  placeholder="Find a song or artist"
                  className={fieldClass+" min-w-[180px] flex-1 sm:max-w-[360px]"}/>
                {reviewSongQuery &&
                  <button type="button" onClick={()=>setReviewSongQuery("")}
                    className={buttonSecondary} aria-label="Clear Song Search">Clear</button>}
                <button type="button" aria-pressed={!reviewMultipleOnly}
                  className={!reviewMultipleOnly?buttonPrimary:buttonSecondary}
                  onClick={()=>setReviewMultipleOnly(false)}>All Songs</button>
                <button type="button" aria-pressed={reviewMultipleOnly}
                  className={reviewMultipleOnly?buttonPrimary:buttonSecondary}
                  onClick={()=>setReviewMultipleOnly(true)}>Multiple Charts</button>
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
              <button type="button" className={buttonSecondary}
                onClick={()=>setShowAllAppearances(v=>!v)}>
                {showAllAppearances?"Show Fewer":"Show All Matches"}
              </button>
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
              <button type="button" className={buttonSecondary}
                onClick={()=>setShowAllAppleLeads(v=>!v)}>
                {showAllAppleLeads?"Show Fewer":"Show All Titles"}
              </button>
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
      {tab==="preview" && (preview?.candidates.length??0)>0 &&
        <section aria-label="Reviewed recording determinations" className="space-y-4">
          <WkSurface className="overflow-hidden">
            <div className="border-b border-wk-border p-4">
              <h2 className="text-[15px] font-black text-wk-text">Confirmed Recordings</h2>
              <p className="mt-1 text-[12px] text-wk-text-muted">
                These scores come from saved recording determinations. The ranking is private and not yet freeze-ready.
              </p>
            </div>
            {(preview?.candidates??[]).slice(0,100).map((candidate,i)=>{
              const r=recordingList.find(item=>item.recording_id===candidate.recording_id);
              return <div key={candidate.recording_id} className="flex items-center gap-3 border-b border-wk-border px-4 py-3 last:border-0">
                <strong className="w-7 text-[13px] tabular-nums text-wk-text">{i+1}</strong>
                <div className="min-w-0 flex-1">
                  <p className="text-[13px] font-bold text-wk-text">{fieldValue(r,"title")||"Recording identity unavailable"}</p>
                  <p className="text-[11px] text-wk-text-muted">{fieldValue(r,"artist_display")} · {candidate.source_count} sources · {candidate.track_id?"Registry associated":"No Registry association"}</p>
                </div>
                <strong className="text-[14px] tabular-nums text-wk-text">{candidate.score_points}</strong>
                {r&&<button type="button" className={buttonSecondary} disabled={!!busy||loading} onClick={()=>startDraft([],r)}>Review</button>}
              </div>;
            })}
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
            <span className={"rounded-full px-3 py-1 text-[11px] font-bold "+chip(row.observed_status==="succeeded"?"good":"warn")}>
              {row.native_period_authority.replaceAll("_"," ")}
            </span>
          </WkSurface>)}
      </section>}
      {tab==="freeze" && <section aria-label="Private chart freeze controls">
        <WkSurface className="space-y-2 p-5">
          <h2 className="text-[16px] font-black text-wk-text">Private Freeze</h2>
          <p className="text-[13px] text-wk-text-muted">Freezing is held until the recording-aware database ranking and material cutoff checks are verified. Saved determinations remain available for review.</p>
        </WkSurface>
      </section>}
      <footer className="border-t border-wk-border pt-4 text-[11px] text-wk-text-muted">
        Five-source evidence is private. Recording determination does not require Registry admission.
        No public edition is staged, frozen or published here.
        {" "}Verified methods active: {activeCount}/5.
      </footer>
    </main>
  );
}
