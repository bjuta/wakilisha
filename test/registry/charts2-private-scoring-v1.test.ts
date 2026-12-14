import { charts2SourceDepthQualification, charts2SourceSetCoverage } from "../../supabase/functions/_shared/charts2-source-depth-policy.mjs";
import { buildEligibilityChanges, recordingDraftKey, planExistingRecordingAttachment, currentReviewAppearances, type ReviewedAppearance, type Preview } from "../../src/pages/admin/charts/studio/studioModel";
import {describe,expect,it} from "vitest";
import {inspectCharts2FrozenEditionProjectionV1,inspectCharts2RecordingEditionProjectionV2} from "../../supabase/functions/_shared/charts2-publication-bridge-v1.mjs";
import {buildCharts2PrivateNativeReviewV1} from "../../supabase/functions/_shared/charts2-private-native-review-v1.mjs";
import {suggestRecordingReviewGroups,buildRecordingReviewWorklist,reviewPriorityUnits,parseAppleReviewImport,matchImportedAppleSong,buildAppleBatchCards,buildAppleBatchChanges,buildUnifiedBatchCards,buildUnifiedBatchChanges,unifiedBatchEvidenceNote,capturedRecordingEvidenceUrl,discoverCrossSourceReviewLeads,discoverSavedRecordingPairs,buildRecordingConsolidation,rememberedAppearanceReason,rejectedAppearanceMatches,recordingSplitActive,recordingReviewDecisionNote} from "../../src/services/chartsPrivate/recordingReviewSuggestions";
import { readFileSync } from "node:fs";
import {
  CHARTS2_PRIVATE_METHODOLOGY_V1,
  scoreCharts2PrivatePreviewV1,
  scoreCharts2DeterminedPreviewV2, CHARTS2_DETERMINATION_SCORING_POLICY_V2,
  CHARTS2_DETERMINATION_SNAPSHOT_V1,
} from "../../supabase/functions/_shared/charts2-private-scoring-v1.mjs";

const SOURCE = [
  ["youtube_ke",100,"https://charts.youtube.com/youtubei/v1/browse?alt=json",".json"],
  ["mdundo_ke",100,"https://play.mdundo.com/top-charts/ke",".html"],
  ["apple_ke",100,"https://music.apple.com/ke/playlist/top-100-kenya/pl.0b36ea82865d4adeb9d1d62207aab172",".html"],
  ["audiomack_ke",100,"https://audiomack.com/geo-charts/playlist/kenya",".html"],
  ["shazam_ke",200,"https://www.shazam.com/services/charts/csv/top-200/kenya",".csv"],
] as const;
const KEY:Record<string,string>={
  youtube_ke:"youtube",mdundo_ke:"mdundo",apple_ke:"apple_music",
  audiomack_ke:"audiomack",shazam_ke:"shazam",
};
const UUID=(i:number)=>"00000000-0000-4000-8000-"+String(i).padStart(12,"0");
const fullReceipts=()=>SOURCE.map(([source_key,depth,source_endpoint,ext],i)=>{
  const hash=String(i+1).repeat(64);
  return {
    id:UUID(i+1),receipt_schema:"charts2-original-receipt/v1",
    source_key,market:"KE",source_endpoint,method_revision:1,
    capture_mode:"service_original",original_bucket:"charts2-evidence-private-v1",
    original_sha256:hash,original_byte_length:1000,
    original_object_key:source_key+"/"+hash.slice(0,2)+"/"+hash+ext,
    observed_at:"2026-11-19T09:27:20.000Z",
    original_verified_at:"2026-11-19T09:27:21.000Z",
    native_period_authority:source_key==="youtube_ke"
      ?"provider_declared_end_date":"unknown",
    provider_week_ending_date:source_key==="youtube_ke"?"2026-11-12":null,
    provider_updated_at:source_key==="audiomack_ke"?"2026-11-18T16:57:11Z":null,
    observed_status:"succeeded",observed_depth:depth,expected_depth:depth,
    candidate_only:true,can_score:false,can_publish:false,
    observations:Array.from({length:depth},(_,j)=>({
      rank:j+1,title:"Unresolved recording "+String(j+1),artist:"A",
      provider_track_id:source_key+":"+String(j+1),
    })),
  };
});
function link(source_key:string,rank:number,track:number,version:number=1){
  return {
    id:UUID(version*100000+SOURCE.findIndex(s=>s[0]===source_key)*1000+rank),
    track_id:UUID(track),provider_key:KEY[source_key],
    provider_track_id:source_key+":"+String(rank),
    match_status:"matched",match_method:"manual",
    match_confidence:1,track_status:"active",
    review_evidence:{
      charts2_studio_review_v1:true,source_key,
      receipt_id:fullReceipts().find(r=>r.source_key===source_key)!.id,
      original_sha256:fullReceipts().find(r=>r.source_key===source_key)!.original_sha256,
      provider_track_id:source_key+":"+String(rank),
      review_note:"Independent version-specific recording evidence has been reviewed against the Registry.",
      evidence_url:"https://example.com/recording-evidence",
    },
  };
}
function score(receipts:any[],registry_links:any[]=[]){
  return scoreCharts2PrivatePreviewV1({receipts,registry_links});
}

const STUDIO_SQL=readFileSync("supabase/migrations/20261119101415_charts2_studio_private_reader_v1.sql","utf8");
const FREEZE_SQL=readFileSync("supabase/migrations/20261119111655_charts2_private_freeze_authority_v1.sql","utf8");
const ORIGIN_SQL=readFileSync("supabase/migrations/20261119180542_charts2_top100_origin_neutral_integrity_v1.sql","utf8");
const STUDIO_WORKER=readFileSync("supabase/functions/charts2-capture/index.ts","utf8");
const STUDIO_ROUTE=readFileSync("src/pages/admin/charts/studio/page.tsx","utf8");
const STUDIO_PANEL=readFileSync("src/pages/admin/charts/studio/RecordingReviewPanel.tsx","utf8");
const STUDIO_SHEET=readFileSync("src/pages/admin/charts/studio/RecordingReviewSheet.tsx","utf8");
const STUDIO_BATCH=readFileSync("src/pages/admin/charts/studio/StudioBatchWorkspaces.tsx","utf8");
const STUDIO_QUEUE=readFileSync("src/pages/admin/charts/studio/ReviewQueueNavigation.tsx","utf8");
const STUDIO_MODEL=readFileSync("src/pages/admin/charts/studio/studioModel.ts","utf8");
const STUDIO_PAGE=[STUDIO_ROUTE,STUDIO_PANEL,STUDIO_SHEET,STUDIO_BATCH,STUDIO_QUEUE,STUDIO_MODEL].join("\n");
const MUSIC_ROW=readFileSync("src/components/admin/charts/StudioChartMusicRow.tsx","utf8");
const APPLE_META=readFileSync("src/services/chartsPrivate/appleCatalogReview.ts","utf8");
const PUBLIC_CHART_ROW=readFileSync("src/components/design-system/music/ChartRow.tsx","utf8");
const PUBLIC_CHART_DIRECTORY=readFileSync("src/pages/charts/directory/page.tsx","utf8");
const PUBLIC_CHART_MODELS=readFileSync("src/services/chartsPublic/viewModels.ts","utf8");
const PUBLIC_CHART_EDITION=readFileSync("src/pages/charts/edition/page.tsx","utf8");
const PLAYLIST_ROW=readFileSync("src/pages/playlists/detail/page.tsx","utf8");

const ROUTER=readFileSync("src/router/config.tsx","utf8");
const SHELL=readFileSync("src/pages/admin/AdminShell.tsx","utf8");

describe("Charts 2.0 Phase 2 private deterministic ordinal scoring",()=>{
  it("keeps the native Top 100 preview private and visible only through Studio",()=>{
    expect(STUDIO_WORKER).toContain('import {buildCharts2PrivateNativeReviewV1}');
    expect(STUDIO_WORKER).toContain('native_review=buildCharts2PrivateNativeReviewV1({receipts})');
    expect(STUDIO_WORKER).toContain('return {state:"private_review",preview,native_review');
    expect(STUDIO_WORKER).toContain('await Promise.all(receipts.map((r:any)=>verifyPrivateOriginal(server,r)))');
    expect(STUDIO_WORKER).toContain('charts2_private_freeze_score_disagreement');
    expect(STUDIO_WORKER).not.toContain('mode==="studio_native_publish"');
    expect(STUDIO_PAGE).toContain('Provisional Song Leads');
    expect(STUDIO_PAGE.indexOf('aria-label="Reviewed recording determinations"'))
      .toBeLessThan(STUDIO_PAGE.indexOf('Provisional Song Leads'));
    expect(STUDIO_PAGE).toContain('Across More Than One Chart');
    expect(STUDIO_PAGE).toContain('Apple Music Matches to Check');
    expect(STUDIO_PAGE).toContain('Show All Matches');
    expect(STUDIO_PAGE).toContain('Show All Titles');
    expect(STUDIO_PAGE).toContain('snapshot.native_review.multi_source_occurrences');
    expect(STUDIO_PAGE).toContain('snapshot.native_review.apple_title_review');
    expect(STUDIO_PAGE).toContain('StudioChartMusicRow');
    expect(STUDIO_PAGE).toContain('Find a song or artist');
    expect(STUDIO_PAGE).toContain('Multiple Charts');
    expect(STUDIO_PAGE).toContain('Check before combining songs.');
    expect(STUDIO_PAGE).toContain('loadVerifiedAppleChartSongs');
    expect(MUSIC_ROW).toContain('entry.contributions.map');
    expect(MUSIC_ROW).toContain('WkRecordingArtwork');
    expect(MUSIC_ROW).toContain('fit="contain"');
    expect(MUSIC_ROW).toContain('catalogSong?.durationMs');
    expect(MUSIC_ROW).toContain('catalogSong?.artist');
    expect(MUSIC_ROW).toContain('Chart Appearances');
    expect(MUSIC_ROW).not.toContain('playTrack(');
    expect(APPLE_META).toContain('/v1/catalog/ke/songs');
    expect(APPLE_META).toContain('normalizeTitle(attributes.name) !== normalizeTitle(wantedTitle)');
    expect(APPLE_META).toContain('validateWkArtworkUrl(');
    expect(APPLE_META).not.toContain('/search?term=');
    expect(APPLE_META).not.toContain('title.ilike');
    expect(APPLE_META).toContain('batch.map(([id]) => id).join(",")');
    expect(PUBLIC_CHART_ROW).toContain('object-contain');
    expect(PUBLIC_CHART_ROW).toContain('visibleDuration');
    expect(PUBLIC_CHART_DIRECTORY).toContain('object-contain');
    expect(PUBLIC_CHART_EDITION).toContain('chart-podium-v2-img object-contain');
    expect(PUBLIC_CHART_MODELS).toContain('duration: rich.duration,');
    expect(PUBLIC_CHART_MODELS).not.toContain('180 + ((entry.trackTitle.length * 7) % 120)');
    expect(STUDIO_PAGE).not.toContain('consumption_led_cultural_presence_v1 ·');
    expect(STUDIO_PAGE).toContain('A private review or freeze does not publish. Public release requires separate approval.');
    expect(PLAYLIST_ROW).toContain('h-full w-full object-contain');
  });

  it("locks five weights, exact 200-unit scale and never publishes",()=>{
    expect(CHARTS2_PRIVATE_METHODOLOGY_V1.version)
      .toBe("consumption_led_cultural_presence_v1");
    const p=CHARTS2_PRIVATE_METHODOLOGY_V1.sources;
    expect(Object.fromEntries(Object.entries(p).map(([k,v]:any)=>[k,v.weight_points])))
      .toEqual({
        youtube_ke:30,mdundo_ke:25,apple_ke:20,audiomack_ke:15,shazam_ke:10,
      });
    expect(CHARTS2_PRIVATE_METHODOLOGY_V1.score_unit_denominator).toBe(200);
  });

  it("requires all five genuine, distinct, privately verified receipts",()=>{
    const r=fullReceipts();
    expect(()=>score(r.slice(0,4))).toThrow("charts2_scoring_receipt_set_incomplete");
    expect(()=>score([...r.slice(0,4),r[0]])).toThrow("charts2_scoring_duplicate_source_receipt");
    expect(()=>score([...r.slice(0,4),{...r[4],can_publish:true}]))
      .toThrow("charts2_scoring_unqualified_receipt");
    expect(()=>score([...r.slice(0,4),{...r[4],original_sha256:"a".repeat(64)}]))
      .toThrow("charts2_scoring_original_key_mismatch");
    expect(()=>score([...r.slice(0,4),{...r[4],source_endpoint:"https://untrusted.example/chart"}]))
      .toThrow("charts2_scoring_unqualified_receipt");
    expect(()=>score([...r.slice(0,4),{...r[4],original_verified_at:"2026-11-19T09:26:00Z"}]))
      .toThrow("charts2_scoring_unqualified_receipt");
  });

  it("retains every provisional multi-source occurrence, without making Registry identity claims",()=>{
    const receipts=fullReceipts();
    receipts.find(r=>r.source_key==="apple_ke")!.observations.forEach(o=>{o.artist=null as any;});
    receipts.find(r=>r.source_key==="shazam_ke")!.observations.forEach(o=>{o.provider_track_id=null as any;});
    expect(score(receipts).candidates).toHaveLength(0);
    const review=buildCharts2PrivateNativeReviewV1({receipts});
    expect(review.contract).toBe("charts2-private-native-review/v1");
    expect(review.count).toBe(100);
    expect(review.candidate_count).toBe(200);
    expect(review.multi_source_occurrences).toHaveLength(100);
    expect(review.multi_source_by_count["4"]).toBe(100);
    expect(review.source_occurrences_in_groups).toBe(400);
    expect(review.entries[0].score_units).toBe(16000);
    expect(review.entries[0].source_count).toBe(4);
    expect(review.entries[0].score_points).toBe("80.00");
    expect(review.native_recording_ids.shazam_ke).toBe(0);
    expect(review.native_recording_ids.apple_ke).toBe(100);
    expect(review.apple_title_review).toHaveLength(100);
    expect(review.apple_title_review.every(x=>x.contributes_extra_score===false)).toBe(true);
    expect(review.can_publish).toBe(false);
    expect(review.freeze_ready).toBe(false);
    expect(review.review_required).toBe(true);
  });

  it("suggests alias-aware duplicates for governed bulk review without claiming identity",()=>{
    const rows=[
      {source_key:"youtube_ke",receipt_id:UUID(1),rank:14,
        title:"Mboka",artist:"Mejja Genge",provider_track_id:"youtube:mboka"},
      {source_key:"audiomack_ke",receipt_id:UUID(2),rank:25,
        title:"Mboka",artist:"Mejja",provider_track_id:"audiomack:mboka"},
      {source_key:"youtube_ke",receipt_id:UUID(1),rank:1,
        title:"I'll Be Okay",artist:"Bien",provider_track_id:"youtube:bien"},
      {source_key:"apple_ke",receipt_id:UUID(3),rank:1,
        title:"I’ll Be Okay",artist:null,provider_track_id:"apple:bien"},
      {source_key:"mdundo_ke",receipt_id:UUID(4),rank:38,
        title:"I’ll Be Okey",artist:"Bien",provider_track_id:"mdundo:bien"},
      {source_key:"shazam_ke",receipt_id:UUID(5),rank:5,
        title:"I'll Be Okay",artist:"Bien",provider_track_id:null},
      {source_key:"mdundo_ke",receipt_id:UUID(4),rank:26,
        title:"Mboka",artist:"Unrelated Artist",provider_track_id:"mdundo:unrelated"},
      {source_key:"mdundo_ke",receipt_id:UUID(4),rank:10,
        title:"Mboka (Live)",artist:"Mejja",provider_track_id:"mdundo:live"},
    ];
    const proposed=suggestRecordingReviewGroups(rows);
    expect(proposed).toHaveLength(2);
    const mboka=proposed.find(group=>group.title==="Mboka");
    expect(mboka?.observations).toHaveLength(2);
    expect(mboka?.reason).toContain("Check Artist Alias");
    expect(mboka?.observations.some(row=>row.artist==="Unrelated Artist")).toBe(false);
    expect(mboka?.observations.some(row=>row.title==="Mboka (Live)")).toBe(false);
    const bien=proposed.find(group=>group.title==="I'll Be Okay");
    expect(bien?.observations).toHaveLength(4);
    expect(bien?.observations.find(row=>row.source_key==="shazam_ke")?.provider_track_id).toBeNull();
    expect(bien?.reason).toContain("Check Similar Titles");
    const alias=suggestRecordingReviewGroups(rows,
      [{alias_slug:"mejja-genge",alias_display_name:"Mejja Genge",canonical_artist_id:UUID(99)}],
      [{id:UUID(99),display_name:"Mejja"}]);
    expect(alias.find(group=>group.title==="Mboka")?.reason).toContain("Known Artist Alias");
    // Missing artist cannot join two independently named recordings.
    const ambiguous = [
      {...rows[0],title:"Same Name",artist:"Artist One"},
      {...rows[1],title:"Same Name",artist:"Artist Two"},
      {...rows[3],title:"Same Name",artist:null},
    ];
    expect(suggestRecordingReviewGroups(ambiguous)).toHaveLength(0);
    const coverage = fullReceipts().map(r=>({source_key:r.source_key,receipt_id:r.id,
      expected_depth:r.expected_depth,source_weight_points:({youtube_ke:30,mdundo_ke:25,apple_ke:20,audiomack_ke:15,shazam_ke:10})[r.source_key]}));
    const observations = [
      {...rows[2],receipt_id:UUID(1)},
      {...rows[3],receipt_id:UUID(3)},
      {...rows[3],receipt_id:UUID(3),rank:2,provider_track_id:"apple:other"},
      {...rows[5],receipt_id:UUID(5)},
      {...rows[0],receipt_id:UUID(1),rank:2,title:"Unrelated",artist:"Other"},
    ];
    expect(reviewPriorityUnits(observations.slice(1,3),coverage)).toBe(4000);
    expect(reviewPriorityUnits([{...observations[0],rank:101}],coverage)).toBeNull();
    const leads=buildRecordingReviewWorklist(observations,suggestRecordingReviewGroups(observations),
      [{recording_id:UUID(99),title:"I'll Be Okay",artist:"Bien",score_units:6000,source_keys:["youtube_ke"]}],coverage);
    expect(leads[0]).toMatchObject({recording_id:UUID(99),confirmed_units:6000,additional_units:5960});
    expect(leads[0].observations.every(row=>row.source_key!=="youtube_ke")).toBe(true);
    expect(leads.some(lead=>lead.title==="Unrelated"&&lead.additional_units===5940)).toBe(true);
    expect(leads.some(lead=>lead.recording_id===null&&lead.possible_existing)).toBe(true);
    expect(buildRecordingReviewWorklist(ambiguous,[],[],coverage)).toHaveLength(3);
    expect(STUDIO_PAGE).toContain("Possible additional points:");
    expect(STUDIO_PAGE).toContain("These estimates do not establish the final chart cutoff.");
    const importRow={kind:"song",country:"KEN",trackId:1846452662,trackName:"Finale",artistName:"Bien & Alikiba",collectionName:"Finale - Single",trackTimeMillis:206613,releaseDate:"2026-03-25T07:00:00Z"};
    const imported=parseAppleReviewImport(JSON.stringify({resultCount:1,results:[importRow]}));
    const appleRow={source_key:"apple_ke",receipt_id:UUID(3),rank:9,title:"Finale",artist:null,provider_track_id:"1846452662"};
    expect(matchImportedAppleSong(imported,appleRow,"Finale","Bien & Alikiba")).toMatchObject({durationMs:206613,releaseDate:"2026-03-25"});
    expect(matchImportedAppleSong(imported,{...appleRow,provider_track_id:"1846452663"},"Finale", "Bien & Alikiba")).toBeNull();
    expect(matchImportedAppleSong(imported,appleRow,"Finale","Other Artist")).toBeNull();
    expect(matchImportedAppleSong(imported,{...appleRow,title:"Finale (Live)"},"Finale", "Bien & Alikiba")).toBeNull();
    expect(()=>parseAppleReviewImport(JSON.stringify({resultCount:2,results:[importRow,importRow]}))).toThrow();
    expect(()=>parseAppleReviewImport(JSON.stringify({resultCount:1,results:[{...importRow,country:"USA"}]}))).toThrow();
    expect(STUDIO_PAGE).toContain("Fill draft from imported Apple evidence");
    const batchCoverage=coverage.map(c=>({...c,original_sha256:fullReceipts().find(r=>r.id===c.receipt_id)!.original_sha256}));
    const finaleRows=[appleRow,{...appleRow,source_key:"youtube_ke",receipt_id:UUID(1),rank:5,artist:"Bien & Alikiba",provider_track_id:"youtube:finale"}];
    const cards=buildAppleBatchCards(imported,finaleRows,[],[],[],batchCoverage);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({hold:null,units:9440});
    const selection={id:"1846452662",rowKeys:finaleRows.map(r=>r.receipt_id+":"+r.rank),reuse:false};
    const changes=buildAppleBatchChanges(cards,[selection],batchCoverage);
    expect(changes[0]).toMatchObject({recording_id:null,expected_event_id:null,canonical_track_id:null,state:"confirmed"});
    expect(changes[0].appearances).toHaveLength(2);
    expect(changes[0].assertions.find(a=>a.field==="artist_display")?.evidence.kind).toBe("receipt_observation");
    expect(changes[0].assertions.find(a=>a.field==="duration_ms")?.evidence.kind).toBe("reviewed_reference");
    expect(changes[0]).not.toHaveProperty("score_units");
    expect(()=>buildAppleBatchChanges(cards,[selection,selection],batchCoverage)).toThrow();
    expect(()=>buildAppleBatchChanges(cards,Array(11).fill(selection),batchCoverage)).toThrow();
    expect(()=>buildAppleBatchChanges(cards,[{...selection,rowKeys:[selection.rowKeys[1]]}],batchCoverage)).toThrow();
    expect(buildAppleBatchCards(imported,[...finaleRows,{...finaleRows[1],rank:6}],[],[],[],batchCoverage)[0].hold).not.toBeNull();
    expect(buildAppleBatchCards(imported,finaleRows,[],[],[{title:"Finale",artist:"Bien & Alikiba"}],batchCoverage)[0].hold).not.toBeNull();
    expect(buildAppleBatchCards(imported,[...finaleRows,{...finaleRows[1],source_key:"shazam_ke",receipt_id:UUID(5),artist:"Another artist"}],[],[],[],batchCoverage)[0].hold).not.toBeNull();
    expect(STUDIO_PAGE).toContain("I have independently reviewed those recordings, their selected appearances and the evidence for those fields. Nothing is published.");
    expect(STUDIO_PAGE).toContain('await invokeStudio("studio_save_determination",payload)');
    expect(STUDIO_PAGE).toContain("Retry Same Batch");
    const receiptRows=[{...finaleRows[1],title:"Receipt Song",artist:"Artist",rank:12,provider_track_id:"youtube:receipt-song"},{...finaleRows[1],source_key:"shazam_ke",receipt_id:UUID(5),rank:6,title:"Receipt Song",artist:"Artist",provider_track_id:null}];
    const receiptLead={key:"receipt-test",title:"Receipt Song",reason:"Exact labels",observations:receiptRows,recording_id:null,confirmed_units:0,additional_units:0,possible_existing:false};
    const unified=buildUnifiedBatchCards({},receiptRows,[],[receiptLead],[],batchCoverage);
    expect(unified).toHaveLength(1);
    expect(unified[0]).toMatchObject({hold:null,apple:null});
    const receiptSelection={id:unified[0].id,rowKeys:receiptRows.map(r=>r.receipt_id+":"+r.rank),reuse:false,evidenceUrl:"https://example.com/recording",note:unifiedBatchEvidenceNote(unified[0],receiptRows)};
    const receiptChange=buildUnifiedBatchChanges(unified,[receiptSelection],batchCoverage)[0];
    expect(receiptChange.assertions.map(a=>a.field)).toEqual(["title","artist_display"]);
    expect(receiptChange.assertions.every(a=>a.evidence.kind==="receipt_observation")).toBe(true);
    expect(()=>buildUnifiedBatchChanges(unified,[{...receiptSelection,evidenceUrl:""}],batchCoverage)).toThrow();
    expect(()=>buildUnifiedBatchChanges(unified,[{...receiptSelection,rowKeys:[receiptSelection.rowKeys[1]]}],batchCoverage)).toThrow();
    expect(buildUnifiedBatchCards({},receiptRows,[],[receiptLead],[{title:"Receipt Song",artist:"Artist"}],batchCoverage)[0].hold).not.toBeNull();
    const combined=buildUnifiedBatchCards(imported,[...finaleRows,...receiptRows],[],[receiptLead],[],batchCoverage);
    expect(combined.filter(c=>!c.hold)).toHaveLength(2);
    const mixed=buildUnifiedBatchChanges(combined,[{...selection,id:"apple:1846452662",evidenceUrl:"",note:""},receiptSelection],batchCoverage);
    expect(mixed).toHaveLength(2);
    expect(mixed[0].assertions.find(a=>a.field==="duration_ms")?.evidence.kind).toBe("reviewed_reference");
    expect(STUDIO_PAGE).toContain("Review across all five music sources.");
    expect(capturedRecordingEvidenceUrl({source_key:"youtube_ke",provider_track_id:"951O1nUEKOE"})).toBe("https://www.youtube.com/watch?v=951O1nUEKOE");
    expect(capturedRecordingEvidenceUrl({source_key:"apple_ke",provider_track_id:"1846452662"})).toBe("https://itunes.apple.com/lookup?id=1846452662&country=ke");
    expect(capturedRecordingEvidenceUrl({source_key:"audiomack_ke",provider_track_id:"artist/song/title"})).toBe("https://audiomack.com/artist/song/title");
    for(const row of [
      {source_key:"youtube_ke",provider_track_id:"bad?redirect=evil"},
      {source_key:"youtube_ke",provider_track_id:"951O1nUEKOE\n"},
      {source_key:"apple_ke",provider_track_id:"1846452662&country=us"},
      {source_key:"audiomack_ke",provider_track_id:"104491376"},
      {source_key:"audiomack_ke",provider_track_id:"artist/song/../x"},
      {source_key:"shazam_ke",provider_track_id:null},
      {source_key:"mdundo_ke",provider_track_id:"1234567"},
      {source_key:"unknown",provider_track_id:"951O1nUEKOE"},
    ])expect(capturedRecordingEvidenceUrl(row)).toBeNull();
    expect(STUDIO_PAGE).toContain("Suggested recording evidence");
    expect(STUDIO_PAGE).toContain("evidenceUrl:href,accepted:false");
    // The second pass discovers direct cross-source leads without approving them.
    const crossRows=[
      {source_key:"youtube_ke",receipt_id:UUID(1),rank:1,title:"Akili",artist:"Elisha Toto",provider_track_id:"abcdefghijk"},
      {source_key:"mdundo_ke",receipt_id:UUID(2),rank:1,title:"Akili",artist:"Elisha Toto Official",provider_track_id:"1234567"},
      {source_key:"shazam_ke",receipt_id:UUID(5),rank:11,title:"Akilli",artist:"Elisha Toto",provider_track_id:null},
      {source_key:"apple_ke",receipt_id:UUID(3),rank:3,title:"Akili (Live)",artist:"Elisha Toto",provider_track_id:"12345678"},
      {source_key:"audiomack_ke",receipt_id:UUID(4),rank:2,title:"Akili",artist:"Elisha Toto",provider_track_id:"12345679"},
      {source_key:"youtube_ke",receipt_id:UUID(1),rank:2,title:"Collab Song",artist:"Artist A & Artist B",provider_track_id:"abcdefghij1"},
      {source_key:"audiomack_ke",receipt_id:UUID(4),rank:3,title:"Collab Song",artist:"Artist B and Artist A",provider_track_id:"12345680"},
    ];
    const crossCoverage=SOURCE.map(([source_key,expected_depth],i)=>({source_key,receipt_id:UUID(i+1),expected_depth,
      source_weight_points:CHARTS2_PRIVATE_METHODOLOGY_V1.sources[source_key].weight_points}));
    const secondPass=discoverCrossSourceReviewLeads(crossRows,[],crossCoverage);
    expect(secondPass.some(l=>l.observations.length===5&&l.reason.includes("version")&&l.reason.includes("Similar titles"))).toBe(true);
    expect(secondPass.some(l=>l.observations.length===2&&l.reason.includes("reordered artist credits"))).toBe(true);
    const savedPass=discoverCrossSourceReviewLeads(crossRows,[{recording_id:UUID(999),title:"Akili",artist:"Elisha Toto",score_units:6000,source_keys:["youtube_ke"]}],crossCoverage);
    const additions=savedPass.find(l=>l.recording_id===UUID(999));
    expect(additions?.observations).toHaveLength(4);
    expect(additions?.observations.some(r=>r.source_key==="youtube_ke")).toBe(false);
    expect(additions?.confirmed_units).toBe(6000);
    expect(savedPass.filter(l=>!l.recording_id).every(l=>l.observations.every(r=>!r.title.startsWith("Akil")))).toBe(true);
    expect(STUDIO_PAGE).toContain("Cross-source matches to check");
    // An earlier receipt may identify review work even when the recording has zero current points.
    const previous={source_key:"shazam_ke",receipt_id:UUID(800),rank:19,title:"Rewor",artist:"Jeffstar",provider_track_id:null,observed_at:"2026-11-20T00:00:00Z"};
    const next={...previous,receipt_id:UUID(801),rank:31,observed_at:"2026-11-27T00:00:00Z"};
    const memoryCoverage=[{source_key:next.source_key,receipt_id:next.receipt_id,expected_depth:200,source_weight_points:10,observed_at:next.observed_at}];
    const memoryRecord={recording_id:UUID(802),title:"Rewot",artist:"Jeffstar Chizi",score_units:0,source_keys:[],reviewed_appearances:[previous]};
    const memory=discoverCrossSourceReviewLeads([next],[memoryRecord],memoryCoverage);
    expect(memory).toHaveLength(1);
    expect(memory[0]).toMatchObject({recording_id:UUID(802),confirmed_units:0,additional_units:1700});
    expect(memory[0].reason).toContain("Previously reviewed source labels");
    expect(rememberedAppearanceReason({...next,title:"Rewor (Live)"},previous,memoryCoverage)).toBeNull();
    expect(rememberedAppearanceReason({...next,artist:null},{...previous,artist:null},memoryCoverage)).toBeNull();
    expect(rememberedAppearanceReason({...next,source_key:"mdundo_ke"},previous,memoryCoverage)).toBeNull();
    expect(rememberedAppearanceReason({...next,provider_track_id:"other"},previous,memoryCoverage)).toBeNull();
    expect(rememberedAppearanceReason({...next,receipt_id:previous.receipt_id},previous,memoryCoverage)).toBeNull();
    expect(rememberedAppearanceReason(next,{...previous,observed_at:next.observed_at},memoryCoverage)).toBeNull();
    expect(rememberedAppearanceReason({...next,title:"Changed",provider_track_id:"id"},{...previous,provider_track_id:"id"},memoryCoverage)).toContain("source labels changed");
    const occupiedMemory=discoverCrossSourceReviewLeads([next],[{...memoryRecord,source_keys:["shazam_ke"],score_units:1000}],memoryCoverage);
    expect(occupiedMemory[0]).toMatchObject({recording_id:UUID(802),additional_units:0});
    expect(occupiedMemory[0].reason).toContain("Source already counted");
    const rejected={...memoryRecord,rejected_appearances:[previous]};
    expect(rejectedAppearanceMatches(next,previous,memoryCoverage)).toBe(true);
    expect(rejectedAppearanceMatches({...next,title:"Rewor (Live)"},previous,memoryCoverage)).toBe(false);
    expect(rejectedAppearanceMatches({...next,provider_track_id:"changed"},previous,memoryCoverage)).toBe(false);
    expect(rejectedAppearanceMatches({...next,source_key:"mdundo_ke"},previous,memoryCoverage)).toBe(false);
    expect(rejectedAppearanceMatches({...next,artist:null},{...previous,artist:null},memoryCoverage)).toBe(false);
    expect(rejectedAppearanceMatches({...next,receipt_id:previous.receipt_id,rank:previous.rank},previous,memoryCoverage)).toBe(true);
    expect(discoverCrossSourceReviewLeads([next],[rejected],memoryCoverage).some(lead=>lead.recording_id===rejected.recording_id)).toBe(false);
    expect(discoverCrossSourceReviewLeads([next],[rejected,{...memoryRecord,recording_id:UUID(803)}],memoryCoverage).some(lead=>lead.recording_id===UUID(803))).toBe(true);
    const exactRecord={...memoryRecord,title:next.title,artist:next.artist};
    expect(buildRecordingReviewWorklist([next],[],[exactRecord],memoryCoverage).some(lead=>lead.recording_id===exactRecord.recording_id)).toBe(true);
    expect(buildRecordingReviewWorklist([next],[],[{...exactRecord,rejected_appearances:[previous]}],memoryCoverage).some(lead=>lead.recording_id===exactRecord.recording_id)).toBe(false);
    expect(recordingSplitActive(true,1)).toBe(true);
    expect(recordingSplitActive(true,0)).toBe(false);
    expect(recordingSplitActive(false,1)).toBe(false);
    expect(recordingReviewDecisionNote("",true,3)).toContain("Selected appearances: 3.");
    expect(recordingReviewDecisionNote("Same recording",true,3)).toContain("Reviewer note: Same recording");
    expect(recordingReviewDecisionNote("",false,3)).toBe("");
    expect(recordingReviewDecisionNote("Different recording",false,3)).toBe("Different recording");
    const manualNote="Reviewed source evidence and supplied an explicit correction rationale.";
    expect(recordingReviewDecisionNote(manualNote,true,3)).toBe(manualNote);
    expect(STUDIO_PAGE).toContain("recordingSplitActive(splitRequested,removedRows.length)");
    expect(STUDIO_PAGE).toContain("if(splitRequested&&!removedRows.length)");
    expect(STUDIO_PAGE).toContain("Review Note (Optional)");
    expect(STUDIO_SHEET).toContain('side="right"');
    expect(STUDIO_SHEET).toContain('footer={<div');
    expect(STUDIO_SHEET).toContain('Close and Keep Draft');
    expect(STUDIO_SHEET).toContain('WkTabs');
    expect(STUDIO_ROUTE).toContain('if(decision==="keep")return;');
    const switchSelection = STUDIO_ROUTE.slice(STUDIO_ROUTE.indexOf("const startDraft=async"), STUDIO_ROUTE.indexOf("const toggleRow="));
    expect(switchSelection.indexOf('if(decision==="keep")return;')).toBeLessThan(switchSelection.indexOf('clearDraft();setError("");'));
    expect(switchSelection.indexOf('if(decision==="resume"){setReviewOpen(true);return;}')).toBeLessThan(switchSelection.indexOf('clearDraft();setError("");'));
    expect(STUDIO_SHEET).toContain('if(current.key===next.key)return "resume";');
    expect(STUDIO_SHEET).toContain('return confirmed?"open":"keep";');
    expect(STUDIO_ROUTE).toContain('WkUploadField');
    expect(STUDIO_ROUTE).toContain('WkSearchField');
    expect(STUDIO_BATCH).toContain('SearchableSelect');
    expect(STUDIO_PANEL).toContain('WkSelect');
    expect(STUDIO_QUEUE).toContain('WkSelect');
    expect(STUDIO_ROUTE).toContain('EditorialWorkflowRail');
    expect(STUDIO_PANEL.indexOf('draftSuggestions.map')).toBeLessThan(STUDIO_PANEL.indexOf('Selected Source Evidence and Future Reuse'));
    expect(STUDIO_PAGE).not.toMatch(/<select\b|<input[^>]*type="file"/);
    expect(STUDIO_ROUTE).not.toContain('clearDraft();setPage(0)');
    expect(STUDIO_PAGE).toContain("review_note:effectiveReviewNote");
    expect(STUDIO_PAGE).toContain("Remember Different Recording");
    expect(STUDIO_PAGE).toContain("rejected_appearance:refFor");
    expect(STUDIO_PAGE).toContain("reviewed_appearances:record.appearances");
    expect(STUDIO_PAGE).toContain("score_units:candidate?.score_units??0");
    const savedPair=discoverSavedRecordingPairs([
      {recording_id:UUID(990),title:"Akili",artist:"Elisha Toto",score_units:6000,source_keys:["youtube_ke"]},
      {recording_id:UUID(991),title:"Akili",artist:"Elisha Toto Official",score_units:5000,source_keys:["mdundo_ke"]},
    ]);
    expect(savedPair).toHaveLength(1);
    const receiptHash="a".repeat(64);
    const ref={kind:"reviewed_reference",url:"https://example.com/recording",note:"Reviewed independent recording evidence."};
    const keep={id:UUID(992),recording_id:UUID(990),state:"confirmed",canonical_track_id:null,
      appearances:[{receipt_id:UUID(1),original_sha256:receiptHash,rank:1,reuse:true,provider_track_id:"abcdefghijk"}],
      assertions:[{field:"title",value:"Akili",evidence:ref,status:"reviewer_asserted"},{field:"artist_display",value:"Elisha Toto",evidence:ref}]};
    const other={id:UUID(993),recording_id:UUID(991),state:"confirmed",canonical_track_id:null,
      appearances:[{receipt_id:UUID(2),original_sha256:receiptHash,rank:1,reuse:false,provider_track_id:null}],
      assertions:[{field:"title",value:"Akili",evidence:ref},{field:"artist_display",value:"Elisha Toto Official",evidence:ref},
        {field:"release_title",value:"Akili - Single",evidence:ref}]};
    const mergeNote="Both recordings were reviewed against independent evidence and represent the same version.";
    const merged=buildRecordingConsolidation(keep,other,ref.url,mergeNote);
    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({recording_id:keep.recording_id,expected_event_id:keep.id,state:"confirmed"});
    expect(merged[0].appearances).toHaveLength(2);
    expect(merged[0].assertions).toContainEqual({field:"release_title",value:"Akili - Single",evidence:ref});
    expect(merged[0].assertions[0]).not.toHaveProperty("status");
    expect(merged[1]).toMatchObject({recording_id:other.recording_id,expected_event_id:other.id,state:"revoked",appearances:[],assertions:[]});
    expect(()=>buildRecordingConsolidation(keep,{...other,appearances:keep.appearances},ref.url,mergeNote)).toThrow(/share a source receipt/);
    expect(()=>buildRecordingConsolidation(keep,{...other,canonical_track_id:UUID(994)},ref.url,mergeNote)).toThrow(/Registry/);
    expect(()=>buildRecordingConsolidation(keep,keep,ref.url,mergeNote)).toThrow(/different/);
    // Selection uses identity/receipt coordinates, not titles or the existence of any draft.
    const anchor={receipt_id:UUID(301),rank:36};
    expect(recordingDraftKey(null,anchor)).toBe(`appearance:${anchor.receipt_id}:36`);
    expect(recordingDraftKey(null,{...anchor,rank:37})).not.toBe(recordingDraftKey(null,anchor));
    expect(recordingDraftKey(keep.recording_id,anchor)).toBe(recordingDraftKey(keep.recording_id,null));
    expect(recordingDraftKey(null,null)).toBeNull();
    const savedAppearance:ReviewedAppearance={receipt_id:UUID(1),original_sha256:receiptHash,rank:36,reuse:true,source_key:"youtube_ke",provider_track_id:"abcdefghijk",title:"Akili",artist:"Elisha Toto"};
    const incoming:ReviewedAppearance={...savedAppearance,receipt_id:UUID(2),rank:27,source_key:"mdundo_ke",provider_track_id:"mdundo-id",reuse:false};
    const existing={recording_id:keep.recording_id,state:"confirmed" as const,appearances:[savedAppearance]};
    const attachmentPreview:Pick<Preview,"unresolved"|"source_coverage"|"candidates">={
      unresolved:[{...incoming,reason:"recording_determination_missing"}],
      source_coverage:[{source_key:incoming.source_key,receipt_id:incoming.receipt_id,original_sha256:receiptHash} as Preview["source_coverage"][number]],candidates:[]};
    expect(planExistingRecordingAttachment(existing,[incoming],attachmentPreview)).toEqual([savedAppearance,incoming]);
    expect(existing.appearances).toEqual([savedAppearance]);
    const nextWeek={...savedAppearance,receipt_id:UUID(3),rank:51,artist:"Elisha  Toto",reuse:false};
    const nextCoverage={...attachmentPreview.source_coverage[0],source_key:nextWeek.source_key,receipt_id:nextWeek.receipt_id};
    const nextPreview={...attachmentPreview,source_coverage:[nextCoverage],unresolved:[],conflicts:[{...nextWeek,reason:"recording_determination_conflict"}]};
    expect(planExistingRecordingAttachment(existing,[nextWeek],nextPreview)).toEqual([savedAppearance,nextWeek]);
    expect(currentReviewAppearances([savedAppearance,nextWeek],nextPreview.source_coverage)).toEqual([nextWeek]);
    expect(()=>planExistingRecordingAttachment({...existing,appearances:[{...savedAppearance,provider_track_id:"different01"}]},[nextWeek],nextPreview)).toThrow(/no longer unresolved/);
    expect(()=>planExistingRecordingAttachment({...existing,appearances:[savedAppearance,nextWeek]},[nextWeek],nextPreview)).toThrow(/already has a position/);
    expect(()=>planExistingRecordingAttachment(existing,[nextWeek],{...nextPreview,candidates:[{source_contributions:[{source_key:"youtube_ke"}],recording_id:existing.recording_id} as Preview["candidates"][number]]})).toThrow(/already has a position/);
    expect(()=>planExistingRecordingAttachment(existing,[incoming,incoming],attachmentPreview)).toThrow(/already has a position/);
    expect(()=>planExistingRecordingAttachment({...existing,appearances:[incoming]},[incoming],attachmentPreview)).toThrow(/already has a position/);
    expect(()=>planExistingRecordingAttachment(existing,[{...incoming,original_sha256:"b".repeat(64)}],attachmentPreview)).toThrow(/no longer unresolved/);
    expect(()=>planExistingRecordingAttachment(existing,[incoming],{...attachmentPreview,unresolved:[]})).toThrow(/no longer unresolved/);
    expect(STUDIO_PANEL).toContain("Use an Existing Recording");
    expect(STUDIO_ROUTE).toContain("startDraft([],target,[],draftRows)");
    expect(STUDIO_ROUTE).toContain("setDraftRows(attached??");
    expect(STUDIO_ROUTE).toContain("const decision=await chooseRecordingDraft");
    expect(STUDIO_ROUTE).toContain('if(decision==="resume"){setReviewOpen(true);return;}');
    expect(STUDIO_ROUTE).not.toContain("if(selected||editing){setReviewOpen(true);return;}");
    expect(STUDIO_PAGE).toContain("Confirm Same Recording");
    // These are leads only. Source receipts and Registry scoring remain unchanged.
    expect(score(fullReceipts()).candidates).toHaveLength(0);
    expect(STUDIO_PAGE).toContain("Review Matches");
    expect(STUDIO_PAGE).toContain("Before You Approve");
    expect(STUDIO_PAGE).toContain("Manage Artist Aliases");
    expect(STUDIO_PAGE).toContain('await invokeStudio("studio_save_determination"');
    expect(STUDIO_PAGE).not.toContain('invokeStudio("studio_review_link"');
    expect(STUDIO_PANEL).toContain("Keep earlier receipts. Choose one position per receipt and check the recording.");
    expect(STUDIO_PANEL).not.toContain("Choose only one source position per recording");
    expect(STUDIO_PANEL).toContain("draftRows.some(row=>row.receipt_id===a.receipt_id)");
    expect(STUDIO_PANEL).toContain("draftRows.some(a=>a.receipt_id===row.receipt_id)");
    expect(STUDIO_PANEL).toContain("reviewPriorityUnits(currentReviewAppearances(draftRows,coverage),coverage)");
    expect(STUDIO_ROUTE).toContain("savedProviderOwner(row)??null");
    expect(STUDIO_PAGE).toContain("recording_id:editing?.recording_id??null");
    expect(STUDIO_PAGE).toContain("expected_event_id:editing?.id??null");
    expect(STUDIO_PAGE).toContain("pendingSave.current.requestId");
    expect(STUDIO_PAGE).toContain("Split removed appearances into a separate recording in the same save");
    expect(STUDIO_PAGE).toContain("Look up selected Apple song");
    expect(STUDIO_PAGE).toContain("Artist not supplied");
    expect(STUDIO_PAGE).not.toContain('studio_bulk_publish');
  });

  it("quarantines duplicate native IDs, incomplete receipts, and repeated same-source labels",()=>{
    const fixtures=fullReceipts();
    fixtures.find(r=>r.source_key==="shazam_ke")!.observations.forEach(o=>{o.provider_track_id=null as any;});
    const duplicate=structuredClone(fixtures);
    duplicate[0].observations[1].provider_track_id=duplicate[0].observations[0].provider_track_id;
    expect(()=>buildCharts2PrivateNativeReviewV1({receipts:duplicate}))
      .toThrow("charts2_native_review_duplicate_provider_recording");
    const partial=structuredClone(fixtures);
    partial[0].observed_status="partial_depth";
    expect(()=>buildCharts2PrivateNativeReviewV1({receipts:partial}))
      .toThrow("charts2_scoring_unqualified_receipt");
    const repeated=structuredClone(fixtures);
    repeated[0].observations[1].title=repeated[0].observations[0].title;
    const review=buildCharts2PrivateNativeReviewV1({receipts:repeated});
    expect(review.ambiguous_source_labels).toBe(2);
    expect(review.multi_source_occurrences).toHaveLength(100);
    expect(review.multi_source_occurrences.find(x=>x.title==="Unresolved recording 1")?.source_count)
      .toBe(3);
    expect(review.can_publish).toBe(false);
  });

  it("does not infer recording identity or award invented zero ranks",()=>{
    const r=score(fullReceipts());
    expect(r.candidates).toHaveLength(0);
    expect(r.unresolved).toHaveLength(600);
    expect(r.conflicts).toHaveLength(0);
    expect(r.review_status).toBe("identity_review_required");
    expect(r.can_publish).toBe(false);
    expect(r.frozen).toBe(false);
    expect(r.source_coverage).toHaveLength(5);
    expect(r.source_coverage.find((s:any)=>s.source_key==="apple_ke")
      .native_period_authority).toBe("unknown");
  });


  it("scores persisted recording determinations without compulsory Registry admission",()=>{
    const receipts=fullReceipts();
    receipts.find(r=>r.source_key==="shazam_ke")!.observations[0].provider_track_id=null as any;
    const row=(source:string,rank:number,recording:number,track:number|null,revision=1)=>{
      const r=receipts.find(r=>r.source_key===source)!;
      return {source_key:source,receipt_id:r.id,original_sha256:r.original_sha256,rank,
        provider_track_id:r.observations[rank-1].provider_track_id,
        state:"resolved",recording_id:UUID(recording),canonical_track_id:track===null?null:UUID(track),
        determination_event_id:UUID(recording+10000+revision),revision,binding_kind:"receipt_review"};
    };
    const evaluate=(resolutions:any[],input=receipts)=>scoreCharts2DeterminedPreviewV2({
      receipts:input,determination_snapshot:{contract:CHARTS2_DETERMINATION_SNAPSHOT_V1,resolutions},
    });
    const rows=SOURCE.map(([source])=>row(source,1,700,null));
    const chartOnly=evaluate(rows);
    expect(chartOnly.candidates).toHaveLength(1);
    expect(chartOnly.candidates[0]).toMatchObject({recording_id:UUID(700),track_id:null,
      score_units:20000,score_points:"100.00",source_count:5});
    expect(chartOnly.unresolved).toHaveLength(595);
    expect(chartOnly.freeze_ready).toBe(false);
    expect(chartOnly.can_publish).toBe(false);
    expect(chartOnly.scoring_policy_version).toBe(CHARTS2_DETERMINATION_SCORING_POLICY_V2);
    expect(evaluate([...rows].reverse(),[...receipts].reverse())).toEqual(chartOnly);
    const adopted=evaluate(SOURCE.map(([source])=>row(source,1,700,701,2)));
    expect(adopted.candidates[0]).toMatchObject({recording_id:UUID(700),track_id:UUID(701),
      score_units:20000,determination_revision:2});
    const later=structuredClone(receipts);later[0].id=UUID(777);
    const reused={...rows[0],receipt_id:later[0].id,binding_kind:"provider_reuse"};
    expect(evaluate([reused,...rows.slice(1)],later).candidates[0].score_units).toBe(20000);
    expect(()=>evaluate(rows,later)).toThrow("charts2_determination_observation_mismatch");
    expect(()=>evaluate([...rows,rows[0]])).toThrow("charts2_determination_duplicate_observation");
    expect(()=>evaluate([{...rows[0],original_sha256:"f".repeat(64)}]))
      .toThrow("charts2_determination_observation_mismatch");
    expect(()=>evaluate([{...rows[4],binding_kind:"provider_reuse"}]))
      .toThrow("charts2_determination_resolution_invalid");
    expect(()=>evaluate([rows[0],{...rows[1],revision:2}]))
      .toThrow("charts2_determination_inconsistent_revision");
    expect(()=>evaluate([row("youtube_ke",1,700,701),row("apple_ke",1,702,701)]))
      .toThrow("charts2_determination_duplicate_canonical");
    const repeated=evaluate([rows[0],row("youtube_ke",2,700,null)]);
    expect(repeated.conflicts[0].reason).toBe("duplicate_source_recording");
    expect(repeated.candidates[0].score_units).toBe(6000);
    expect(evaluate(rows.slice(0,4)).candidates[0].score_units).toBe(18000);
    const conflict={...rows[4],state:"conflict",recording_id:null,canonical_track_id:null};
    expect(evaluate([...rows.slice(0,4),conflict]).review_status).toBe("identity_conflict");
    expect(evaluate([]).candidates).toHaveLength(0);

    const r=receipts.find(r=>r.source_key==="mdundo_ke")!;
    const o=r.observations[1];
    const d={event_id:UUID(999999),revision:1,state:"excluded",reason:"non_musical_sound",appearance:{source_key:r.source_key,receipt_id:r.id,original_sha256:r.original_sha256,rank:o.rank,title:o.title,artist:o.artist,provider_track_id:o.provider_track_id,reuse:false}};
    const project=(eligibility_decisions:any[],resolutions=rows)=>scoreCharts2DeterminedPreviewV2({receipts,determination_snapshot:{contract:CHARTS2_DETERMINATION_SNAPSHOT_V1,resolutions,eligibility_decisions}});
    const excluded=project([d]);
    expect(excluded.candidates).toEqual(chartOnly.candidates);
    expect(excluded.excluded).toHaveLength(1);
    expect(excluded.unresolved).toHaveLength(594);
    expect(excluded.unresolved.some((a:any)=>a.receipt_id===r.id&&a.rank===2)).toBe(false);
    expect(excluded.source_coverage).toEqual(chartOnly.source_coverage);
    expect(project([{...d,state:"reopened",reason:"reconsidered",revision:2}]).unresolved).toEqual(chartOnly.unresolved);
    expect(()=>project([d,d])).toThrow("charts2_eligibility_duplicate_decision");
    expect(()=>project([{...d,appearance:{...d.appearance,original_sha256:"f".repeat(64)}}])).toThrow("charts2_eligibility_observation_mismatch");
    expect(()=>project([d],[...rows,row("mdundo_ke",2,701,null)])).toThrow("charts2_eligibility_resolution_conflict");
    const input={receipts,excluded:excluded.excluded};
    const raw=buildCharts2PrivateNativeReviewV1({receipts});
    const eligible=buildCharts2PrivateNativeReviewV1(input);
    expect(eligible.entries.flatMap((e:any)=>e.contributions).some((a:any)=>a.receipt_id===r.id&&a.native_rank===2)).toBe(false);
    expect(raw.native_recording_ids).toEqual(eligible.native_recording_ids);
    const det:any={contract:CHARTS2_DETERMINATION_SNAPSHOT_V1,recordings:[],eligibility_decisions:[],expected_receipts:receipts.map(r=>({receipt_id:r.id,original_sha256:r.original_sha256}))};
    const unresolvedRow=chartOnly.unresolved.find((a:any)=>a.receipt_id===r.id&&a.rank===2)!;
    const change=buildEligibilityChanges([unresolvedRow],chartOnly as Preview,det,"non_musical_sound","",true)[0];
    expect(change).toMatchObject({state:"excluded",expected_event_id:null,appearance:{receipt_id:r.id,rank:2,reuse:false}});
    expect(()=>buildEligibilityChanges([unresolvedRow],chartOnly as Preview,det,"non_musical_sound","",false)).toThrow();
    expect(()=>buildEligibilityChanges([unresolvedRow],chartOnly as Preview,det,"other_ineligible","",true)).toThrow();
    expect(()=>buildEligibilityChanges([unresolvedRow],excluded as Preview,{...det,eligibility_decisions:[d]},"non_musical_sound","",true)).toThrow();
    expect(buildEligibilityChanges([excluded.excluded[0]],excluded as Preview,{...det,eligibility_decisions:[d]},"reconsidered","",true)[0]).toMatchObject({state:"reopened",expected_event_id:d.event_id});

  });

  it("credits 30/25/20/15/10 exactly for the same proven recording at rank 1",()=>{
    const links=SOURCE.map(([name])=>link(name,1,900));
    const result=score(fullReceipts(),links);
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0].score_units).toBe(20000);
    expect(result.candidates[0].score_points).toBe("100.00");
    expect(result.candidates[0].source_count).toBe(5);
    expect(result.candidates[0].source_contributions.reduce(
      (n:number,x:any)=>n+x.credit_units,0)).toBe(20000);
    expect(result.unresolved).toHaveLength(595);
  });

  it("uses 200 native Shazam ranks and never treats recognitions as streams",()=>{
    const result=score(fullReceipts(),[
      link("shazam_ke",200,18),link("youtube_ke",100,19),
    ]);
    expect(result.candidates.find((c:any)=>c.track_id===UUID(18))?.score_points)
      .toBe("0.05");
    expect(result.candidates.find((c:any)=>c.track_id===UUID(19))?.score_points)
      .toBe("0.30");
  });

  it("rejects holes, duplicate ranks, and fake full-depth responses",()=>{
    const original=fullReceipts();
    const dup=fullReceipts(); dup[1].observations[1].rank=1;
    expect(()=>score(dup)).toThrow("charts2_scoring_observation_unqualified");
    const hole=fullReceipts();hole[1].observations[1].rank=3;
    expect(()=>score(hole)).toThrow("charts2_scoring_observation_unqualified");
    const partial=fullReceipts();
    partial[1].observations.pop();partial[1].observed_depth=99;
    partial[1].observed_status="partial_depth";
    expect(score(partial).source_coverage.find((s:any)=>s.source_key==="mdundo_ke")
      .observed_depth).toBe(99);
    expect(()=>score([...partial.slice(0,1),{
      ...partial[1],observed_status:"succeeded",
    },...partial.slice(2)])).toThrow("charts2_scoring_unqualified_receipt");
    expect(original).toHaveLength(5);
  });

  it("never merges based on existing weak title/artist Registry links",()=>{
    const weak={...link("apple_ke",1,67),match_method:"exact_title_artist"};
    const result=score(fullReceipts(),[weak]);
    expect(result.candidates).toHaveLength(0);
    expect(result.unresolved).toHaveLength(600);
  });

  it("does not guess Shazam provider IDs from title/artist strings",()=>{
    const r=fullReceipts();
    for(const o of r[4].observations)o.provider_track_id=null as any;
    const result=score(r,[link("shazam_ke",1,88)]);
    expect(result.candidates).toHaveLength(0);
    expect(result.unresolved.filter((o:any)=>o.source_key==="shazam_ke"))
      .toHaveLength(200);
    expect(result.unresolved.find((o:any)=>o.source_key==="shazam_ke")
      ?.reason).toBe("provider_recording_id_missing");
  });

  it("fails closed on ambiguous Registry links and double-counted source tracks",()=>{
    const conflict=score(fullReceipts(),[
      link("apple_ke",1,20,1),link("apple_ke",1,21,2),
    ]);
    expect(conflict.review_status).toBe("identity_conflict");
    expect(conflict.conflicts[0].reason).toBe("registry_provider_identity_conflict");
    const duplicate=score(fullReceipts(),[
      link("mdundo_ke",1,45),link("mdundo_ke",2,45),
    ]);
    expect(duplicate.review_status).toBe("identity_conflict");
    expect(duplicate.conflicts[0].reason).toBe("duplicate_source_recording");
    expect(duplicate.candidates[0].source_count).toBe(1);
  });

  it("keeps the exact deterministic tie-break and ignores input order",()=>{
    const r=fullReceipts(),links=[
      link("apple_ke",1,100),link("mdundo_ke",1,101),
    ];
    const a=score(r,links),b=score([...r].reverse(),[...links].reverse());
    expect(a).toEqual(b);
    // Equal-scoring independent videos tie by Track UUID, not artist/title.
    const c=score(r,[link("youtube_ke",1,300),link("youtube_ke",2,301)]);
    expect(c.candidates.map((x:any)=>x.score_units))
      .toEqual([6000,5940]);
  });

  it("credits only receipt-bound, exact corroborated manual Registry admission",()=>{
    const receipts=fullReceipts();
    const method={
      ...link("mdundo_ke",1,701),match_method:"manual",match_confidence:1,
      review_evidence:{
        charts2_studio_review_v1:true,source_key:"mdundo_ke",
        receipt_id:receipts[1].id,
        original_sha256:receipts[1].original_sha256,
        provider_track_id:"mdundo_ke:1",
        review_note:"Independent recording version identity was verified against reliable source metadata.",
        evidence_url:"https://example.com/recording",
      },
    };
    expect(score(receipts,[method]).candidates[0].score_points).toBe("25.00");
    expect(score(receipts,[{...method,review_evidence:{
      ...method.review_evidence,receipt_id:UUID(789),
    }}]).candidates).toHaveLength(0);
    expect(score(receipts,[{...method,match_confidence:0.5}]).candidates).toHaveLength(0);
    expect(score(receipts,[{...method,review_evidence:{
      ...method.review_evidence,evidence_url:"http://example.com/",
    }}]).candidates).toHaveLength(0);
  });

  it("protects private Studio snapshot, real JWT broker and no-publication route",()=>{
    expect(STUDIO_SQL).toContain("charts2_studio_private_snapshot_v1");
    expect(STUDIO_SQL).toContain("to service_role;");
    expect(STUDIO_SQL).toContain("from public,anon,authenticated,service_role;");
    expect(STUDIO_SQL).toContain("consumption_led_cultural_presence_v1");
    expect(STUDIO_SQL).toContain("platform_private.charts2_capture_receipts_v1");
    expect(STUDIO_SQL).not.toContain("insert into public.wk_chart_editions_v2");
    expect(STUDIO_SQL).not.toContain("insert into public.wk_chart_entries_v2");
    expect(STUDIO_WORKER).toContain('server.rpc("charts2_studio_private_snapshot_v1"');
    expect(STUDIO_WORKER).toContain('required_capability:"manage_registry"');
    expect(STUDIO_WORKER).toContain('crypto.subtle.digest("SHA-256",bytes)');
    expect(STUDIO_WORKER).toContain('authClient.rpc("admin_admit_registry_track_provider_link_v1"');
    expect(STUDIO_WORKER).not.toContain('server.rpc("admin_admit_registry_track_provider_link_v1"');
    expect(STUDIO_WORKER).toContain('p_match_method:"manual",p_match_confidence:1');
    expect(STUDIO_WORKER).toContain('storedWeights[name]!==policy.weight_points');
    expect(ROUTER).toContain('path: "studio", element: <AdminGuard capabilities={["manage_charts"]}><AdminChartsStudioPage /></AdminGuard>');
    expect(SHELL).toContain('path: "/admin/charts/studio"');
    for (const action of ["studio_determination_preview","studio_save_determination","studio_track_search","verify_method","review_method"]) {
      expect(STUDIO_PAGE).toContain(action);
    }
    expect(STUDIO_PAGE).toContain("Collect / retry");
    expect(STUDIO_PAGE).not.toContain("publish_edition");
  });

  it("allows 100 separately reviewed canonical recordings while preserving 500 unresolved observations",()=>{
    const receipts=fullReceipts();
    const links=Array.from({length:100},(_,i)=>link("apple_ke",i+1,1000+i));
    const preview=score(receipts,links);
    expect(preview.candidates).toHaveLength(100);
    expect(preview.unresolved).toHaveLength(500);
    expect(preview.conflicts).toHaveLength(0);
    expect(preview.review_status).toBe("eligible_for_private_review");
    expect(preview.candidates[0].score_points).toBe("20.00");
    expect(preview.candidates[99].score_points).toBe("0.20");
    expect(preview.frozen).toBe(false);
    expect(preview.can_publish).toBe(false);
  });

  it("freezes only an immutable reviewed private 100 with exact SQL digest and revision",()=>{
    expect(FREEZE_SQL).toContain("create table platform_private.charts2_private_freezes_v1");
    expect(FREEZE_SQL).toContain("before update or delete");
    expect(FREEZE_SQL).toContain("charts2_private_freezes_immutable_v1");
    expect(FREEZE_SQL).toContain("enable row level security");
    expect(FREEZE_SQL).toContain("jsonb_array_length(ranking)=100");
    expect(FREEZE_SQL).toContain("to authenticated;");
    expect(FREEZE_SQL).toContain("to service_role;");
    expect(FREEZE_SQL).toContain("from public,anon,authenticated,service_role;");
    expect(FREEZE_SQL).toContain("public.current_user_has_capability('manage_charts')");
    expect(FREEZE_SQL).toContain("public.current_user_has_capability('manage_registry')");
    expect(FREEZE_SQL).toContain("auth.uid()");
    expect(FREEZE_SQL).toContain("pg_advisory_xact_lock");
    expect(FREEZE_SQL).toContain("charts2_private_freeze_stale_snapshot");
    expect(FREEZE_SQL).toContain("charts2_private_freeze_revision_conflict");
    expect(FREEZE_SQL).toContain("charts2_private_freeze_insufficient_registry_authority");
    expect(FREEZE_SQL).toContain("charts2_private_freeze_digest_conflict");
    expect(FREEZE_SQL).toContain("return jsonb_build_object('id',duplicate.id");
    expect(FREEZE_SQL).toContain("source_receipts jsonb not null");
    expect(FREEZE_SQL).toContain("input_sha256 text not null unique");
    expect(FREEZE_SQL).toContain("can_publish boolean not null default false");
    expect(FREEZE_SQL).toContain("jsonb_array_length(material->'ranking')<>100");
    expect(FREEZE_SQL).not.toContain("insert into public.wk_chart_entries_v2");
    expect(FREEZE_SQL).not.toContain("insert into public.wk_chart_editions_v2");
  });

  it("never accepts browser-crafted ranks or a service-role actor for freezing",()=>{
    expect(STUDIO_WORKER).toContain('mode==="studio_freeze"');
    expect(STUDIO_WORKER).toContain('await requireRegistryReviewer(authClient)');
    expect(STUDIO_WORKER).toContain('authClient.rpc("charts2_freeze_private_candidate_v1"');
    expect(STUDIO_WORKER).not.toContain('server.rpc("charts2_freeze_private_candidate_v1"');
    expect(STUDIO_WORKER).toContain('server.rpc("charts2_private_freeze_preflight_v1"');
    expect(STUDIO_WORKER).toContain('charts2_private_freeze_score_disagreement');
    expect(STUDIO_WORKER).toContain('await Promise.all(receipts.map((r:any)=>verifyPrivateOriginal(server,r)))');
    expect(STUDIO_PAGE).toContain('invokeStudio("studio_recording_freeze_preflight"');
    expect(STUDIO_PAGE).toContain('invokeStudio("studio_recording_workflow"');
    expect(STUDIO_PAGE).toContain('consent!=="freeze"');
    expect(STUDIO_PAGE).toContain('consent!==action');
    expect(STUDIO_PAGE).toContain('read.publisher_authorized!==true');
    expect(STUDIO_WORKER).toContain('required_capability:"publish_charts"');
    expect(STUDIO_PAGE).toContain('WkCheckbox');
    expect(STUDIO_PAGE).not.toContain('invokeStudio("studio_freeze"');
    expect(STUDIO_WORKER).toContain('authClient.rpc("admin_save_charts2_recording_determination_v1"');
    expect(STUDIO_WORKER).not.toContain('server.rpc("admin_save_charts2_recording_determination_v1"');
    expect(STUDIO_PAGE).not.toContain('publish_edition');
  });

  it("limits artist-origin neutrality to the new top100 method and blocks its publisher",()=>{
    expect(ORIGIN_SQL).toContain("CREATE OR REPLACE FUNCTION public.chart_get_edition_integrity_report");
    for(const term of [
      "public.chart_get_edition_integrity_report(p_edition_id text)",
      "e.program_id='top100'",
      "p.public_slug='top100'",
      "p.market_slug='KE'",
      "e.methodology_version='consumption_led_cultural_presence_v1'",
      "e.scoring_policy_version='charts2-private-ordinal-v1'",
      "then true else false end as charts2_origin_neutral",
      "s.unresolved_origin_entries > 0 and not s.charts2_origin_neutral",
      "s.country_ineligible_entries > 0 and not s.charts2_origin_neutral",
      "not ed.charts2_origin_neutral",
      "'charts2_requires_exact_100'",
      "'charts2_publisher_not_enabled'",
    ]) expect(ORIGIN_SQL).toContain(term);
    expect(ORIGIN_SQL).not.toContain("update public.wk_chart_programs_v2");
    expect(ORIGIN_SQL).not.toContain("insert into public.wk_chart_editions_v2");
    expect(ORIGIN_SQL).not.toContain("insert into public.wk_chart_entries_v2");
    expect(ORIGIN_SQL).not.toContain("create or replace function public.chart_assert_publishable_edition");
    expect(ORIGIN_SQL).not.toContain("create or replace function public.wk_chart_editions_publish_integrity_guard");
    expect(ORIGIN_SQL).not.toContain("create policy");
    // No frontend copy or wording is changed by the migration.
  });

  it("preserves provider time without inventing synchronized weeks",()=>{
    const r=fullReceipts();
    const result=score(r);
    expect(result.source_coverage.find((s:any)=>s.source_key==="youtube_ke")
      ?.provider_week_ending_date).toBe("2026-11-12");
    for(const k of ["apple_ke","mdundo_ke","audiomack_ke","shazam_ke"]){
      const c=result.source_coverage.find((s:any)=>s.source_key===k);
      expect(c.provider_week_ending_date).toBeNull();
      expect(c.native_period_authority).toBe("unknown");
    }
    expect(result.source_coverage.find((s:any)=>s.source_key==="audiomack_ke")
      ?.provider_updated_at).toBe("2026-11-18T16:57:11Z");
  });
  it("preflights only an actual immutable private 100-recording freeze for an offline Chart V2 projection",()=>{
    const ROW_UUID=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
    const READ_RECEIPTS=SOURCE.map(([source_key],i)=>({
      source_key,receipt_id:ROW_UUID(500+i),original_sha256:String(i+1).repeat(64),
      observed_at:"2026-11-19T09:27:00+00:00",
      native_period_authority:source_key==="youtube_ke"?"provider_declared_end_date":"unknown",
      provider_week_ending_date:source_key==="youtube_ke"?"2026-11-12":null,
      provider_updated_at:null,
    }));
    const rows=Array.from({length:100},(_,i)=>{
      const rank=i+1,units=40*(101-rank);
      return {position:rank,track_id:ROW_UUID(1001+i),score_units:units,
        score_points:(units/200).toFixed(2),source_contributions:[{
          source_key:"apple_ke",receipt_id:READ_RECEIPTS[2].receipt_id,
          original_sha256:READ_RECEIPTS[2].original_sha256,rank,
          source_weight_points:20,credit_units:units,
          registry_provider_link_id:ROW_UUID(4001+i),
        }]};
    });
    const freeze={id:ROW_UUID(200),frozen_by:ROW_UUID(300),frozen_at:"2026-11-19T18:30:00Z",
      lifecycle:"frozen_private",can_publish:false,
      methodology_version:"consumption_led_cultural_presence_v1",
      scoring_policy_version:"charts2-private-ordinal-v1",
      input_sha256:"a".repeat(64),ranking_sha256:"b".repeat(64),
      source_receipts:READ_RECEIPTS,ranking:rows,unresolved_observations:500};
    const preflight={contract:"charts2-private-freeze-preflight/v1",freeze_ready:true,
      can_publish:false,eligible_count:100,conflict_count:0,
      input_sha256:freeze.input_sha256,ranking_sha256:freeze.ranking_sha256,
      latest_freeze_id:freeze.id,
      recent_freezes:[{id:freeze.id,input_sha256:freeze.input_sha256,
        ranking_sha256:freeze.ranking_sha256,frozen_private:true}],
      source_receipts:structuredClone(READ_RECEIPTS),ranking:structuredClone(rows)};
    const programme={id:"top100",series_slug:"top100",public_slug:"top100",
      market_slug:"KE",chart_size:100,default_methodology_version:"weighted_streaming_v1"};
    const methodology={methodology_version:freeze.methodology_version,
      scoring_policy_version:freeze.scoring_policy_version,
      rule_set:{scope:"private_review_only",can_publish:false,unit_denominator:200,
        weights:{youtube_ke:30,mdundo_ke:25,apple_ke:20,audiomack_ke:15,shazam_ke:10}}};
    const registryTracks=Array.from({length:100},(_,i)=>({
      id:ROW_UUID(1001+i),slug:"recording-"+(i+1),title:"Recording "+(i+1),status:"active"}));
    const fixture={freeze,preflight,programme,methodology,registryTracks};
    const clone=()=>structuredClone(fixture);
    const projection=inspectCharts2FrozenEditionProjectionV1(clone());
    expect(projection.contract).toBe("charts2-chart-v2-projection/v1");
    expect(projection.entries).toHaveLength(100);
    expect(projection.entries[0].score_points).toBe("20.00");
    expect(projection.entries[99].score_points).toBe("0.20");
    expect(projection.can_stage).toBe(false);
    expect(projection.can_publish).toBe(false);
    expect(projection.artist_origin_policy).toBe("informational_non_blocking");
    expect(projection.outstanding_gates).toContain("top100_scoped_origin_neutral_integrity");
    expect(projection.outstanding_gates).not.toContain("actual_registry_artist_origin_integrity");
    // No artist country-of-origin is supplied by the valid 100-row fixture.
    // Missing, unknown or non-KE origins must never reject a Chart 2.0 track.
    expect(projection).not.toHaveProperty("edition_id");
    expect(projection).not.toHaveProperty("publish");
    const deny=(mutate:(x:any)=>void,reason:string)=>{
      const candidate=clone(); mutate(candidate);
      expect(()=>inspectCharts2FrozenEditionProjectionV1(candidate))
        .toThrow("charts2_bridge_"+reason);
    };
    deny(x=>{delete x.freeze;},"immutable_private_freeze_required");
    deny(x=>{x.freeze.can_publish=true;},"immutable_private_freeze_required");
    deny(x=>{x.freeze.frozen_by="browser";},"immutable_private_freeze_required");
    deny(x=>{x.preflight.freeze_ready=false;},"current_authority_or_digest_missing");
    deny(x=>{x.preflight.input_sha256="c".repeat(64);},"current_authority_or_digest_missing");
    deny(x=>{x.preflight.latest_freeze_id=ROW_UUID(201);},"current_authority_or_digest_missing");
    deny(x=>{x.programme.id="toprnb";},"programme_not_prospectively_authorized");
    deny(x=>{x.methodology.rule_set.weights.youtube_ke=40;},"methodology_authority_drift");
    deny(x=>{x.freeze.source_receipts.pop();},"five_receipts_required");
    deny(x=>{x.preflight.source_receipts[2].original_sha256="f".repeat(64);},"source_original_changed");
    deny(x=>{x.freeze.ranking.pop();},"exact_100_rank_required");
    deny(x=>{x.freeze.ranking[1].track_id=x.freeze.ranking[0].track_id;},"ranking_or_track_identity_invalid");
    deny(x=>{x.freeze.ranking[0].score_units=3900;x.freeze.ranking[0].score_points="19.50";},"current_ranking_changed");
    deny(x=>{x.freeze.ranking[0].source_contributions[0].credit_units=3999;},"source_credit_invalid");
    deny(x=>{x.freeze.ranking[0].source_contributions[0].registry_provider_link_id=null;},"source_credit_invalid");
    deny(x=>{x.registryTracks[0].status="needs_review";},"registry_track_invalid");
    // Governed recording identity is a separate offline contract. No fake Registry
    // rows or origin gates, no new publication authority and no private evidence.
    const v2Rows=rows.map((r,i)=>{
      const event=ROW_UUID(6000+i),recording_id=ROW_UUID(7000+i);
      return {position:r.position,recording_id,track_id:null,determination_event_id:event,determination_revision:1,
        score_units:r.score_units,score_points:r.score_points,source_count:1,
        recording:{id:event,recording_id,state:"confirmed",revision:1,canonical_track_id:null,
          assertions:[{field:"title",value:"Reviewed song "+i,status:"source_observed",evidence:{kind:"receipt_observation"}},
            {field:"artist_display",value:"Reviewed artist",status:"source_observed",evidence:{kind:"receipt_observation"}}]},
        source_contributions:[{source_key:"apple_ke",receipt_id:READ_RECEIPTS[2].receipt_id,
          original_sha256:READ_RECEIPTS[2].original_sha256,rank:r.position,depth:100,weight_points:20,
          credit_units:r.score_units,credit_points:r.score_points,determination_event_id:event,determination_revision:1,binding_kind:"receipt_review"}]};
    });
    const v2Manifest={closure_policy_version:"charts2-governed-editorial-closure-v1",scoring_policy_version:"charts2-private-ordinal-determination-v2",can_publish:false,
      methodology:{version:methodology.methodology_version,scoring_policy_version:methodology.scoring_policy_version,rule_set:methodology.rule_set},
      receipts:READ_RECEIPTS.map((r,i)=>({...r,id:r.receipt_id,expected_depth:SOURCE[i][1],observed_depth:SOURCE[i][1],observed_status:"succeeded"})),
      source_receipts:READ_RECEIPTS,ranking:v2Rows,all_candidates:v2Rows,
      disclosure:{confirmed_candidates:100,conflicts:0,resolved_appearances:100,excluded_appearances:0,unresolved_appearances:500,
        mathematical_completeness_claimed:false,bounds_are_not_identity_or_eligibility_evidence:true,rank_100_cutoff_units:40,
        sources:SOURCE.map(([source_key,depth])=>({source_key,resolved:source_key==="apple_ke"?100:0,excluded:0,conflict:0,unresolved:source_key==="apple_ke"?0:depth}))}};
    const v2Freeze={...freeze,scoring_policy_version:v2Manifest.scoring_policy_version,closure_manifest:v2Manifest,ranking:v2Rows};
    const v2Fixture={freeze:v2Freeze,verifiedDigests:{freeze_id:freeze.id,input_sha256:freeze.input_sha256,ranking_sha256:freeze.ranking_sha256},programme,registryTracks:[] as {id:string;status:string;slug:string}[]};
    const v2=inspectCharts2RecordingEditionProjectionV2(v2Fixture);
    expect(v2.entries).toHaveLength(100);
    expect(v2.entries[0]).toMatchObject({track_title:"Reviewed song 0",artist_name:"Reviewed artist",canonical_track_id:null,track_slug:null,score_points:"20.00"});
    expect(v2.can_stage).toBe(false); expect(v2.can_publish).toBe(false);
    expect(v2.coverage.reduce((n,c)=>n+c.observed_depth,0)).toBe(600);
    const partial=structuredClone(v2Fixture);
    const manifest=partial.freeze.closure_manifest;
    const md=manifest.receipts.find(row=>row.source_key==="mdundo_ke")!;
    md.observed_depth=98;md.observed_status="partial_depth";
    manifest.disclosure.sources.find(row=>row.source_key==="mdundo_ke")!.unresolved=98;
    manifest.disclosure.unresolved_appearances=498;
    partial.freeze.unresolved_observations=498;
    const projected=inspectCharts2RecordingEditionProjectionV2(partial);
    expect(projected.entries).toEqual(v2.entries);
    expect(projected.coverage.reduce((n,c)=>n+c.observed_depth,0)).toBe(598);
    expect(JSON.stringify(v2)).not.toMatch(/review_note|evidence_url|provider_track_id|original_sha256|determination_event_id|frozen_by|assertions/);
    const rejectV2=(mutate:(x:any)=>void,reason:string)=>{
      const f=structuredClone(v2Fixture);mutate(f);
      expect(()=>inspectCharts2RecordingEditionProjectionV2(f)).toThrow("charts2_bridge_"+reason);
    };
    rejectV2(x=>{x.freeze.can_publish=true;},"recording_freeze_required");
    rejectV2(x=>{x.verifiedDigests.ranking_sha256="c".repeat(64);},"recording_freeze_digest_missing");
    rejectV2(x=>{x.programme.id="toprnb";},"recording_programme_invalid");
    rejectV2(x=>{x.freeze.closure_manifest.disclosure.conflicts=1;},"recording_disclosure_invalid");
    rejectV2(x=>{x.freeze.closure_manifest.receipts[0].observed_depth=1;},"recording_source_invalid");
    rejectV2(x=>{x.freeze.ranking[0].source_contributions[0].credit_units++;},"recording_source_credit_invalid");
    rejectV2(x=>{x.freeze.ranking[0].recording.assertions=[];},"recording_metadata_missing");
    rejectV2(x=>{x.freeze.ranking[0].track_id=ROW_UUID(9000);x.freeze.ranking[0].recording.canonical_track_id=ROW_UUID(9000);},"recording_canonical_link_invalid");
    const linked=structuredClone(v2Fixture);
    linked.freeze.ranking[0].track_id=ROW_UUID(9000) as any;
    linked.freeze.ranking[0].recording.canonical_track_id=ROW_UUID(9000) as any;
    linked.registryTracks=[{id:ROW_UUID(9000),status:"active",slug:"real-registry-track"}];
    expect(inspectCharts2RecordingEditionProjectionV2(linked).entries[0].track_slug).toBe("real-registry-track");
    // The private projection is never permission to mutate retained Chart V2 tables.
    const contract=readFileSync("supabase/functions/_shared/charts2-publication-bridge-v1.mjs","utf8");
    expect(contract).not.toMatch(/\b(?:INSERT|UPDATE|DELETE)\s+INTO\s+public\.wk_chart_/i);
    expect(contract).not.toContain("supabase.functions.invoke");
  });

});


describe("bounded Mdundo edition depth qualification",()=>{
  it("admits only 98, 99 or 100 Mdundo positions at the existing score scale",()=>{
    for(const depth of [98,99,100]){
      const receipts=fullReceipts().map(row=>row.source_key==="mdundo_ke"?{...row,observations:row.observations.slice(0,depth),observed_depth:depth,observed_status:depth===100?"succeeded":"partial_depth"}:row);
      expect(charts2SourceSetCoverage(receipts)).toEqual({state:depth===100?"complete":"qualified_partial",expectedTotal:600,observedTotal:500+depth});
      const actual=score(receipts,[link("mdundo_ke",98,123)]);
      expect(actual.candidates).toEqual(score(fullReceipts(),[link("mdundo_ke",98,123)]).candidates);
      expect(actual.candidates[0].score_units).toBe(150);
    }
  });
  it("rejects other-source shortfalls, excessive missingness and status mismatch",()=>{
    const rows=fullReceipts();const md=rows[1];
    for(const row of [{...md,observed_depth:97,observed_status:"partial_depth"},
      {...md,observed_depth:98,observed_status:"succeeded"},
      {...md,observed_depth:100,observed_status:"partial_depth"},
      {...rows[0],observed_depth:99,observed_status:"partial_depth"},
      {...rows[4],observed_depth:199,observed_status:"partial_depth"}]){
      expect(charts2SourceDepthQualification(row)).toBe("hold");
    }
    expect(charts2SourceSetCoverage(rows.slice(1)).state).toBe("hold");
    expect(charts2SourceSetCoverage([...rows.slice(0,4),rows[0]]).state).toBe("hold");
  });
  it("continues to reject internal rank gaps in the scorer",()=>{
    const rows=fullReceipts().map(row=>row.source_key==="mdundo_ke"?{...row,observations:row.observations.filter(o=>o.rank!==50&&o.rank!==100),observed_depth:98,observed_status:"partial_depth"}:row);
    expect(()=>score(rows)).toThrow("charts2_scoring_rank_gap");
  });
});
