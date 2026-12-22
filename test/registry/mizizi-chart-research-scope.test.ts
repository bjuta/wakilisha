import {describe,expect,it} from "vitest";
import {chartResearchGrants,isChartResearchSelection} from "../../src/services/miziziChartResearchScope";

describe("chart research context",()=>{
 const grants=[
  {id:"a",targetMode:"edition" as const,editionId:"edition-a",targets:[{recordingId:"r1"}]},
  {id:"b",targetMode:"edition" as const,editionId:"edition-b",targets:[{recordingId:"r1"}]},
  {id:"c",targetMode:"selection" as const,editionId:null,targets:[{recordingId:"r1"}]},
  {id:"d",targetMode:"selection" as const,editionId:null,targets:[{recordingId:"r1"},{recordingId:"r3"}]},
  {id:"empty",targetMode:"selection" as const,editionId:null,targets:[]}
 ];
 it("shows exact edition grants and selections wholly within the chart",()=>{
  expect(chartResearchGrants(grants,"edition-a",["r1","r2"]).map(g=>g.id)).toEqual(["a","c"]);
 });
 it("rejects empty or cross-chart selections",()=>{
  expect(isChartResearchSelection([],["r1"])).toBe(false);
  expect(isChartResearchSelection([{recordingId:"r1"},{recordingId:"r3"}],["r1"])).toBe(false);
 });
});
