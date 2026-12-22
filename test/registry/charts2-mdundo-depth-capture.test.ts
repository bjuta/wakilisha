import { describe, expect, it } from "vitest";
import { parseMdundoKenya } from "../../supabase/functions/_shared/charts2-source-parsers.mjs";
import { charts2SourceDepthQualification } from "../../supabase/functions/_shared/charts2-source-depth-policy.mjs";

function page(depth:number) {
  const row=(rank:number,playlist:string)=>
    `<div class="md-playlist-song-item" data-playlist-url="${playlist}" data-index="${rank}" data-id="${rank}" data-title="Song" data-artist="Artist"></div>`;
  return Array.from({length:depth},(_,i)=>row(i+1,"/top-charts/ke")).join("")+
    row(1,"/top-charts/new-releases/ke");
}
describe("Mdundo Kenya source depth",()=>{
  it("keeps all actual Kenya chart ranks and excludes other playlists",()=>{
    const parsed=parseMdundoKenya(page(100));
    expect(parsed.observed_depth).toBe(100);
    expect(parsed.rows[99].rank).toBe(100);
  });
  it.each([[93,"hold"],[98,"qualified_partial"],[99,"qualified_partial"],[100,"complete"]])(
    "qualifies %i observed positions under the existing policy",(depth,qualification)=>{
      const parsed=parseMdundoKenya(page(Number(depth)));
      expect(charts2SourceDepthQualification({source_key:"mdundo_ke",expected_depth:100,
        observed_depth:parsed.observed_depth,observed_status:parsed.status})).toBe(qualification);
    });
});
