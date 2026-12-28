import {describe,it,expect} from "vitest";
import {summarizeRecordingResearchCoverageV1 as summarize, hasReusableProviderEvidenceV1 as reusable, providerCanAddEvidenceV1} from "../../scripts/registry/agents/mizizi/runtime/recording-research-coverage-v1";

describe("Recording research coverage",()=>{
  it("reports all dimensions without treating availability as rights",()=>{
    const fields={title:"Song",artist:"Artist",isrc:"USAAA1234567",releaseTitle:"Album",
      releaseDate:"2020-01-02",durationMs:192000,artworkAvailable:true,producer:"Producer",lyricist:"Writer",
      composer:"Composer",previewAvailable:false,destinationAvailable:true};
    const rows=summarize({known:{},activeRegistryLink:true,findings:[
      {standing:"candidate",evidenceId:"e1",fields},
      {standing:"candidate",evidenceId:"e2",fields:{performer:"Performer"}}
    ]});
    expect(rows.map(r=>r.dimension)).toEqual(["identity","isrc","registry","release","duration","artwork","credits","preview","destination"]);
    expect(rows.filter(r=>r.dimension!=="registry").every(r=>r.state==="observed")).toBe(true);
    expect(rows.find(r=>r.dimension==="credits")?.evidenceIds).toEqual(["e1","e2"]);
    expect(rows.find(r=>r.dimension==="registry")?.state).toBe("registry_present");
  });
  it("keeps explicit credit conflicts and missing dimensions unresolved",()=>{
    const rows=summarize({known:{},activeRegistryLink:null,findings:[
      {standing:"conflict",evidenceId:"e1",fields:{producer:"Disputed"}},
      {standing:"candidate",evidenceId:"e2",fields:{composer:"Known"}}
    ]});
    expect(rows.find(r=>r.dimension==="credits")?.state).toBe("contested");
    expect(rows.find(r=>r.dimension==="registry")?.state).toBe("registry_unchecked");
    expect(rows.find(r=>r.dimension==="preview")?.state).toBe("unresolved");
  });
  it("keeps unavailable observations distinct from missing evidence and rights",()=>{
    const r=summarize({known:{},activeRegistryLink:false,findings:[
      {standing:"candidate",evidenceId:"e1",fields:{artworkAvailable:false,previewAvailable:true}}
    ]});
    expect(r.find(x=>x.dimension==="artwork")?.state).toBe("observed");
    expect(r.find(x=>x.dimension==="preview")?.state).toBe("observed");
    expect(r.find(x=>x.dimension==="registry")?.state).toBe("registry_absent");
    expect(r.find(x=>x.dimension==="credits")?.missing).toEqual(["composer","lyricist","producer","performer"]);
  expect(r.find(x=>x.dimension==="credits")?.reason).toBe("no_verified_evidence");
  });
  it("surfaces conflicting evidence instead of treating it as resolved",()=>{
    const r=summarize({known:{isrc:"USAAA1234567"},activeRegistryLink:true,findings:[
      {standing:"candidate",evidenceId:"e1",fields:{isrc:"USAAA1234568"}}
    ]});
    expect(r.find(x=>x.dimension==="isrc")?.state).toBe("contested");
  expect(r.find(x=>x.dimension==="isrc")?.reason).toBe("conflicting_evidence");
    expect(r.find(x=>x.dimension==="registry")?.state).toBe("registry_present");
  });
});

it("reuses evidence only when it covers the requested dimensions",()=>{
 const prior=[{provider:"apple_music",standing:"candidate",fields:{title:"Song",artist:"Artist",isrc:"USAAA1234567"}}];
 expect(reusable("apple_music",["identity","isrc"],prior)).toBe(true);
 expect(reusable("apple_music",["identity","artwork"],prior)).toBe(false);
 expect(reusable("apple_music",["identity","artwork"],[...prior,{provider:"apple_music",standing:"candidate",fields:{artworkAvailable:false}}])).toBe(true);
 expect(reusable("spotify",["identity"],prior)).toBe(false);
 const web=[{provider:"web",standing:"candidate",fields:{credit:"Producer: A"}}];
 expect(reusable("web",["credits"],web)).toBe(false);
 expect(reusable("web",["credits"],[{...web[0],fields:{credit:"Producer: A",creditsChecked:true}}])).toBe(true);
 expect(reusable("web",["duration"],web)).toBe(false);
 expect(reusable("apple_music",["release"],[{provider:"apple_music",standing:"candidate",fields:{releaseTitle:"Album",releaseDate:"2026"}}])).toBe(false);
 expect(reusable("apple_music",["release","credits"],[{provider:"apple_music",standing:"candidate",fields:{releaseDetailsChecked:true,creditsChecked:true}}])).toBe(true);
 expect(reusable("apple_music",["isrc"],[{provider:"apple_music",standing:"conflict",fields:{isrc:"USAAA1234567"}}])).toBe(false);
});

it("plans no provider call when every requested field is known or Registry-satisfied",()=>{
 expect(providerCanAddEvidenceV1("apple_music",["identity","duration"],new Set(["title","artist","durationMs"]))).toBe(false);
 expect(providerCanAddEvidenceV1("apple_music",["release"],new Set(["releaseDetailsChecked"]))).toBe(false);
 expect(providerCanAddEvidenceV1("apple_music",["release"],new Set(),new Set(["release"]))).toBe(false);
 expect(providerCanAddEvidenceV1("musicbrainz",["isrc"],new Set(["isrc"]))).toBe(false);
 expect(providerCanAddEvidenceV1("apple_music",["preview"],new Set(["previewAvailable"]))).toBe(true);
 expect(providerCanAddEvidenceV1("apple_music",["preview"],new Set())).toBe(true);
});

import {extractStructuredRecordingFactsV1} from "../../scripts/registry/agents/mizizi/runtime/recording-web-structured-v1";
it("extracts only explicitly bound structured recording facts",()=>{
 const subject={title:"Song",artist:"Artist",leads:[],assertions:[]};
 const page={status:200,contentType:"text/html",body:'<script type="application/ld+json">'+JSON.stringify({
  "@graph":[{"@type":"MusicRecording",name:"Song",byArtist:{"@type":"MusicGroup",name:"Artist"},
    isrcCode:"US-AAA-12-34567",duration:"PT3M12S",inAlbum:{name:"Album",datePublished:"2026-12-14",gtin13:"1234567890123"},producer:{name:"Producer"},composer:[{name:"Composer A"},{name:"Composer B"}],position:2,discNumber:1},
   {"@type":"MusicRecording",name:"Song",byArtist:{name:"Other"},isrcCode:"USAAA1234568"}]
 })+'</script>'};
 const results=extractStructuredRecordingFactsV1(subject,page,new URL("https://publisher.example/song"));
 expect(results).toHaveLength(1);
 expect(results[0].fields).toMatchObject({isrc:"USAAA1234567",durationMs:192000,releaseTitle:"Album",releaseDate:"2026-12-14",credit:"Producer: Producer",composer:"Composer A · Composer B",releaseUpc:"1234567890123",trackNumber:2,discNumber:1});
 expect(extractStructuredRecordingFactsV1(subject,{...page,status:403},new URL("https://publisher.example/song"))).toEqual([]);
});
