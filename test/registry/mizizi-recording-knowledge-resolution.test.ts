import {describe,it,expect,vi} from "vitest";
import {registrySatisfiedDimensionsV1,summarizeRecordingResearchCoverageV1} from "../../scripts/registry/agents/mizizi/runtime/recording-research-coverage-v1";
import {createRecordingResearchHandler} from "../../scripts/registry/agents/mizizi/runtime/run-recording-research-engine-v1";
import {sha} from "../../scripts/registry/agents/mizizi/runtime/recording-research-sources-v1";
const id="12345678-1234-4234-8234-123456789abc";
const subject={recordingId:id,determinationEventId:id,determinationRevision:1,policySha:"test"};
const knowledge={...subject,contract:"mizizi.recording_knowledge.v1",lookupStatus:"confirmed",mutationAllowed:false,playbackAllowed:false,
 satisfiedDimensions:["identity","registry"],dimensions:["identity","registry"].map(d=>({dimension:d,status:"registry_satisfied",reason:"established_registry_fact",facts:[{registryRef:id,verified:true}]}))};
describe("Registry reconciliation",()=>{
 it("only considers exact-bound verified Registry facts satisfied",()=>{
  expect([...registrySatisfiedDimensionsV1(knowledge,subject)]).toEqual(["identity","registry"]);
  expect(registrySatisfiedDimensionsV1(knowledge,{...subject,determinationRevision:2}).size).toBe(0);
  expect(registrySatisfiedDimensionsV1({...knowledge,lookupStatus:"probable"},subject).size).toBe(0);
  expect(registrySatisfiedDimensionsV1({...knowledge,dimensions:[{dimension:"identity",status:"registry_satisfied",facts:[{verified:false}]}]},subject).size).toBe(0);
 });
 it("separates candidate discovery and proven Registry reuse from provider receipts",()=>{
  const rows=summarizeRecordingResearchCoverageV1({known:{},activeRegistryLink:false,findings:[],registryKnowledge:knowledge});
  expect(rows.find(x=>x.dimension==="registry")).toMatchObject({state:"registry_satisfied",evidenceIds:[],registryRefs:[id]});
  const pending=summarizeRecordingResearchCoverageV1({known:{},activeRegistryLink:false,findings:[],registryKnowledge:{dimensions:[{dimension:"registry",status:"supported",facts:[]}]}});
  expect(pending.find(x=>x.dimension==="registry")?.state).toBe("registry_candidate");
 });
 it("performs zero external work when the scoped questions are already satisfied",async()=>{
  const policy={sources:{apple_music:{},spotify:{},musicbrainz:{},web:{}},musicbrainzUserAgent:"fixture"};
  const network=vi.fn(async()=>{throw new Error("unexpected network")});
  const job={jobId:id,caseId:id,workspaceId:id,receiptId:id,expectedRevision:1,attempt:1,maxAttempts:2,leaseExpiresAt:new Date(Date.now()+600000).toISOString()};
  const read={...subject,jobId:id,caseId:id,workspaceId:id,caseRevision:1,policySha:sha(policy),title:"Song",artist:"Artist",leads:[],assertions:[],retained:[],
    grantDimensions:["identity","registry"],registryKnowledge:{...knowledge,policySha:sha(policy)}};
  const query=vi.fn(async(sql:string,args:readonly unknown[])=>{
   if(sql.includes("read_recording_research_job"))return {rowCount:1,rows:[{result:read}]};
   expect(sql).toContain("record_recording_research_source_attempt");
   expect(args.slice(3)).toEqual(["registry_satisfied",0,0]);
   return {rowCount:1,rows:[{}]};
  });
  const h=createRecordingResearchHandler({query,workerId:"fixture",policy,env:{},adapters:{apple_music:network,spotify:network,musicbrainz:network,web:network}});
  const result=await h.research(job);
  expect(network).not.toHaveBeenCalled();
  expect(query).toHaveBeenCalledTimes(5);
  expect(result.sourceReferences).toEqual([]);
 });
});
