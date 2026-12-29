import {describe,expect,it} from "vitest";
import {readFileSync} from "node:fs";
import {collectQualifiedMdundo} from "../../supabase/functions/_shared/charts2-mdundo-server-collection.mjs";
import {scoreCharts2DeterminedPreviewV2,CHARTS2_DETERMINATION_SNAPSHOT_V1} from "../../supabase/functions/_shared/charts2-private-scoring-v1.mjs";
import {listCharts2SourceContracts} from "../../supabase/functions/_shared/charts2-original-candidate.mjs";
import {MDUndo_MODE,MDUndo_PARSER} from "../../supabase/functions/_shared/charts2-mdundo-page-upload.mjs";

const STUDIO=readFileSync("src/pages/admin/charts/studio/page.tsx","utf8");
const CAPTURE=readFileSync("supabase/functions/charts2-capture/index.ts","utf8");
const UPLOAD_MIGRATION=readFileSync("supabase/migrations/20261229211303_charts2_mdundo_researcher_origin_upload_v1.sql","utf8");

function page(depth:number) {
  return new TextEncoder().encode(Array.from({length:depth},(_,i)=>
    `<div class="md-playlist-song-item" data-playlist-url="/top-charts/ke" data-index="${i+1}" data-id="${i+1}" data-title="Song" data-artist="Artist"></div>`).join(""));
}
const UUID=(n:number)=>"00000000-0000-4000-8000-"+String(n).padStart(12,"0");
function receipts():any[]{
  return listCharts2SourceContracts().map((c:any,i:number)=>{
    const hash=String(i+1).repeat(64),ext=c.source_key==="youtube_ke"?".json":c.source_key==="shazam_ke"?".csv":".html";
    return {id:UUID(i+1),receipt_schema:"charts2-original-receipt/v1",source_key:c.source_key,
      market:"KE",source_endpoint:c.first_party_endpoint,method_revision:1,capture_mode:"service_original",
      original_bucket:"charts2-evidence-private-v1",original_sha256:hash,original_byte_length:1000,
      original_object_key:c.source_key+"/"+hash.slice(0,2)+"/"+hash+ext,
      observed_at:"2026-12-22T10:00:00.000Z",original_verified_at:"2026-12-22T10:00:01.000Z",
      native_period_authority:c.source_key==="youtube_ke"?"provider_declared_end_date":"unknown",
      provider_week_ending_date:c.source_key==="youtube_ke"?"2026-12-17":null,
      observed_status:"succeeded",observed_depth:c.depth,expected_depth:c.depth,
      candidate_only:true,can_score:false,can_publish:false,
      observations:Array.from({length:c.depth},(_,j)=>({rank:j+1,title:"Song "+(j+1),artist:"Artist",
        provider_track_id:c.source_key+":"+(j+1)}))};
  });
}
function score(r:any[]) {
  return scoreCharts2DeterminedPreviewV2({receipts:r,determination_snapshot:{
    contract:CHARTS2_DETERMINATION_SNAPSHOT_V1,resolutions:[],eligibility_decisions:[]}});
}
describe("Mdundo server collection",()=>{
  it("retries a shallow response and keeps one original intact",async()=>{
    const calls:number[]=[];
    const original={bytes:page(100),contentType:"text/html"};
    const result=await collectQualifiedMdundo(async attempt=>{
      calls.push(attempt);return attempt===0?{bytes:page(93),contentType:"text/html"}:original;
    });
    expect(calls).toEqual([0,1]);expect(result).toBe(original);
  });
  it("holds a persistently shallow response without filling missing ranks",async()=>{
    await expect(collectQualifiedMdundo(async()=>({bytes:page(93),contentType:"text/html"})))
      .rejects.toThrow("charts2_mdundo_depth_unqualified");
  });
  it("accepts the existing 98-position threshold",async()=>{
    const original={bytes:page(98),contentType:"text/html"};
    expect(await collectQualifiedMdundo(async()=>original)).toBe(original);
  });
  it("scores a verified Mdundo page upload alongside the other receipts",()=>{
    const r=receipts(),m=r.find(x=>x.source_key==="mdundo_ke");
    Object.assign(m,{capture_mode:MDUndo_MODE,parser_version:MDUndo_PARSER,original_content_type:"text/html"});
    expect(()=>score(r)).not.toThrow();
    m.parser_version="unrecognized";
    expect(()=>score(r)).toThrow("charts2_scoring_mdundo_upload_unqualified");
  });
});

describe("Mdundo researcher-origin fallback",()=>{
  it("keeps the private upload available without admitting unattended collection",()=>{
    expect(STUDIO).toContain('disabled={!!busy||loading||draftActive||!!pendingBatch||!admin.can("manage_charts")}');
    expect(STUDIO).toContain("This records private evidence only; it does not admit automated collection.");
    expect(CAPTURE).toContain('server.rpc("charts2_get_mdundo_upload_method_context_v1")');
    expect(CAPTURE).toContain('server.rpc("charts2_get_collector_method_v1",{p_source_key:key})');
    expect(UPLOAD_MIGRATION).toContain("method_revision >= 0");
    expect(UPLOAD_MIGRATION).toContain("charts2_mdundo_upload_method_context_invalid");
    const manualBranch=UPLOAD_MIGRATION.split("elsif capture_mode = 'mdundo_page_upload' then")[1]
      ?.split("elsif capture_mode = 'official_export_upload' then")[0]??"";
    expect(manualBranch).toContain("charts2_mdundo_upload_method_context_invalid");
    expect(manualBranch).not.toContain("authorization_expires_at");
    expect(manualBranch).not.toContain("review_state");
  });
});
