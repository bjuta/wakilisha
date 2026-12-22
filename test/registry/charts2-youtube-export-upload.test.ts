import { describe, expect, it } from "vitest";
import { buildYouTubeOfficialExportForm } from "../../supabase/functions/_shared/charts2-youtube-export-upload-form.mjs";
import { decodeCharts2Original } from "../../supabase/functions/_shared/charts2-original-candidate.mjs";
import { YOUTUBE_EXPORT_ACK, YOUTUBE_EXPORT_ENDPOINT, YOUTUBE_EXPORT_MODE } from "../../supabase/functions/_shared/charts2-youtube-official-export.mjs";

const period="weekly:20261127:20261203:ke";
const observedAt="2026-12-07T09:00:00.000Z";
function csv() {
  return ["Rank,Previous Rank,Track Name,Artist Names,Periods on Chart,Views,Growth,YouTube URL",
    ...Array.from({length:100},(_,i)=>[
      i+1,"n/a",'"Song, '+(i+1)+'"',"Artist",1,10000-i,"n/a",
      "https://www.youtube.com/watch?v="+String(i+1).padStart(11,"0"),
    ].join(","))].join("\r\n");
}
describe("official YouTube CSV upload",()=>{
  it("preserves original bytes and sends the digest and attestation to the existing decoder",async()=>{
    const original=new File([csv()],"export.csv",{type:"application/vnd.ms-excel"});
    const form=await buildYouTubeOfficialExportForm(original,period,true,observedAt);
    expect(form.get("source_key")).toBe("youtube_ke");
    expect(form.get("acknowledgement")).toBe(YOUTUBE_EXPORT_ACK);
    const file=form.get("original") as File;
    expect(file.type).toBe("text/csv");
    expect(await file.text()).toBe(csv());
    const candidate=await decodeCharts2Original({
      source_key:"youtube_ke",original_bytes:new Uint8Array(await file.arrayBuffer()),
      endpoint:YOUTUBE_EXPORT_ENDPOINT,observed_at:observedAt,target_period_key:period,
      capture_mode:YOUTUBE_EXPORT_MODE,operator_export_acknowledgement:form.get("acknowledgement"),
    });
    expect(candidate.payload_sha256).toBe(form.get("original_sha256"));
    expect(candidate.observed_depth).toBe(100);
    expect(candidate.can_publish).toBe(false);
  });
  it("rejects missing consent, wrong periods and incomplete exports",async()=>{
    const file=new File([csv()],"export.csv");
    await expect(buildYouTubeOfficialExportForm(file,period,false,observedAt)).rejects.toThrow("Confirm");
    await expect(buildYouTubeOfficialExportForm(file,"weekly:20261128:20261204:ke",true,observedAt)).rejects.toThrow("CSV");
    await expect(buildYouTubeOfficialExportForm(new File([csv().split("\r\n").slice(0,99).join("\n")],"export.csv"),period,true,observedAt)).rejects.toThrow("CSV");
  });
});
