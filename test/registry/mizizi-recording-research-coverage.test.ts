import {describe,it,expect} from "vitest";
import {summarizeRecordingResearchCoverageV1 as summarize} from "../../scripts/registry/agents/mizizi/runtime/recording-research-coverage-v1";

describe("Recording research coverage",()=>{
  it("keeps unavailable observations distinct from missing evidence and rights",()=>{
    const r=summarize({known:{},activeRegistryLink:false,findings:[
      {standing:"candidate",evidenceId:"e1",fields:{artworkAvailable:false,previewAvailable:true}}
    ]});
    expect(r.find(x=>x.dimension==="artwork")?.state).toBe("observed");
    expect(r.find(x=>x.dimension==="preview")?.state).toBe("observed");
    expect(r.find(x=>x.dimension==="registry")?.state).toBe("registry_absent");
    expect(r.find(x=>x.dimension==="credits")?.missing).toEqual(["credit"]);
  });
  it("surfaces conflicting evidence instead of treating it as resolved",()=>{
    const r=summarize({known:{isrc:"USAAA1234567"},activeRegistryLink:true,findings:[
      {standing:"candidate",evidenceId:"e1",fields:{isrc:"USAAA1234568"}}
    ]});
    expect(r.find(x=>x.dimension==="isrc")?.state).toBe("contested");
    expect(r.find(x=>x.dimension==="registry")?.state).toBe("registry_present");
  });
});
