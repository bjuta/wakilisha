import {describe,it,expect} from "vitest";
import {validateMdundoUpload,buildMdundoPageForm} from "../../supabase/functions/_shared/charts2-mdundo-page-upload.mjs";
const now=Date.parse("2026-12-22T10:00:00.000Z");
const at=new Date(now-1000).toISOString();
function page(n:number) {
  return Array.from({length:n},(_,i)=>`<div class="md-playlist-song-item" data-playlist-url="/top-charts/ke" data-index="${i+1}" data-id="${1000+i}" data-title="Song ${i+1}" data-artist="Artist"></div>`).join("");
}
describe("Mdundo page upload",()=>{
  it("accepts the qualified depth only and preserves native ranks",()=>{
    for(const n of [98,99,100])expect(validateMdundoUpload(page(n),at,now).observed_depth).toBe(n);
    for(const n of [1,93,97])expect(()=>validateMdundoUpload(page(n),at,now)).toThrow();
    expect(()=>validateMdundoUpload(page(100).replace('data-index="2"','data-index="3"'),at,now)).toThrow();
  });
  it("rejects stale, future, malformed and unrelated pages",()=>{
    for(const t of ["bad",new Date(now+1).toISOString(),new Date(now-86400001).toISOString()])
      expect(()=>validateMdundoUpload(page(100),t,now)).toThrow();
    expect(()=>validateMdundoUpload(page(100).replaceAll("/top-charts/ke","/top-charts/ug"),at,now)).toThrow();
  });
  it("requires attestation and binds the original bytes",async()=>{
    const file=new File([page(100)],"original.html",{type:"text/html"});
    await expect(buildMdundoPageForm(file,at,false,now)).rejects.toThrow();
    const form=await buildMdundoPageForm(file,at,true,now);
    expect(form.get("source_key")).toBe("mdundo_ke");
    expect(form.get("original_sha256")).toMatch(/^[a-f0-9]{64}$/);
    expect(form.get("captured_at")).toBe(at);
  });
});
