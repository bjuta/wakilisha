import { describe, expect, it, vi } from "vitest";
import {
  parseAppleMusicSongV1, parseRecordingPilotArgumentsV1,
  runRecordingAppleMusicPilotV1, appleMusicCatalogSearchTermV1,
} from "../../scripts/registry/agents/mizizi/runtime/run-recording-apple-music-pilot-v1";

const WORKSPACE="11111111-1111-4111-8111-111111111111";
const RECORDING="22222222-2222-4222-8222-222222222222";
const EVENT="33333333-3333-4333-8333-333333333333";
const CASE="44444444-4444-4444-8444-444444444444";
const EVIDENCE="55555555-5555-4555-8555-555555555555";
const ID="1846452662";
it("uses a verified ISRC for catalogue lookup and falls back to labels only when it is invalid",()=>{
 expect(appleMusicCatalogSearchTermV1("Song","Artist","us-aaa-1234567")).toBe("USAAA1234567");
 expect(appleMusicCatalogSearchTermV1("Song","Artist","unverified")).toBe("Song Artist");
});
it("retains only an album relation bound to the exact Apple song object",()=>{
 const parsed=parseAppleMusicSongV1({data:[{...song.data[0],relationships:{albums:{data:[{id:"1723456789",type:"albums"}]}},
  attributes:{...song.data[0].attributes,trackNumber:3,discNumber:2}}],included:[{id:"1723456789",type:"albums",
   attributes:{name:"The Album",releaseDate:"2026-12-01",albumType:"single",upc:"123456789012",recordLabel:"Label"}}]},ID);
 expect(parsed).toMatchObject({albumId:"1723456789",releaseTitle:"The Album",releaseDate:"2026-12-01",releaseType:"single",
  releaseUpc:"123456789012",label:"Label",trackNumber:3,discNumber:2});
 const ambiguous=parseAppleMusicSongV1({data:[{...song.data[0],relationships:{albums:{data:[
  {id:"1723456789",type:"albums"},{id:"1723456790",type:"albums"}]}}}],included:[]},ID);
 expect(ambiguous.albumId).toBeNull();
});
const input={
  mode:"inspect" as const, workspaceId:WORKSPACE,recordingId:RECORDING,
  determinationEventId:EVENT,determinationRevision:1,
};
const rights={
  ...input,mode:"record" as const,sourceUseBasis:"documented_contract" as const,
  sourceUseDetail:"Documented permission to retain private provider metadata for this research pilot.",
  verificationRef:"authority:apple_music:research:contract-reviewed-2026",
};
const lead={recordingId:RECORDING,determinationEventId:EVENT,
  determinationRevision:1,title:"I'll Be Okay",artist:"Bien",
  leads:[{provider:"apple_music",objectId:ID}]};
const song={data:[{id:ID,type:"songs",attributes:{
  name:"I'll Be Okay",artistName:"Bien",albumName:"The Album",
  durationInMillis:231000,isrc:"KEAAA2600001",
  artwork:{url:"https://is1-ssl.mzstatic.com/art/{w}x{h}bb.jpg"},
  previews:[{url:"https://audio-ssl.itunes.apple.com/preview.m4a"}],
  url:"https://music.apple.com/ke/song/ill-be-okay/"+ID,
}}]};
const response=(value:unknown)=>({rowCount:1,rows:[value]});
function queryMock(options:{lead?:unknown;role?:string;revision?:number;failWrite?:boolean}={}) {
  return vi.fn(async (sql:string,params:readonly unknown[])=>{
    if(sql.includes("session_user"))return response({login_role:options.role??"mizizi_executor"});
    if(sql.includes("read_recording_research_lead_v1"))return response({lead:options.lead??lead});
    if(sql==="begin"||sql==="commit"||sql==="rollback")
      return {rowCount:null,rows:[]};
    if(sql.includes("open_recording_research_case_v1"))return response({case_id:CASE});
    if(sql.includes("read_recording_research_case_revision_v1"))
      return response({revision:options.revision??1});
    if(sql.includes("record_recording_research_evidence_v1")) {
      if(options.failWrite)throw new Error("simulated database denial");
      return response({evidence_id:EVIDENCE});
    }
    throw new Error("Unexpected SQL: "+sql);
  });
}

describe("MIZIZI exact Apple Music Recording provider pilot",()=>{
  it("inspects the exact recorded provider ID without writing or publishing",async()=>{
    const query=queryMock(),fetch=vi.fn(async()=>song);
    const r=await runRecordingAppleMusicPilotV1(query,fetch,input);
    expect(r).toMatchObject({status:"candidate_observed",persisted:false,
      independentReviewRequired:true,publicationAllowed:false,playbackAllowed:false,
      objectId:ID,labelMatch:{title:true,artist:true}});
    expect(fetch).toHaveBeenCalledWith(ID);
    expect(r.observation.artworkUrl).toBe("https://is1-ssl.mzstatic.com/art/600x600bb.jpg");
    expect(r.observation.previewUrl).toContain("audio-ssl.itunes.apple.com");
    expect(query.mock.calls).toHaveLength(2);
  });
  it("records only held, unreviewed provenance after exact authority recheck",async()=>{
    const query=queryMock();
    const r=await runRecordingAppleMusicPilotV1(query,async()=>song,rights,
      ()=>"2026-12-17T12:00:00.000Z");
    expect(r).toMatchObject({status:"candidate_observed",persisted:true,
      caseId:CASE,evidenceId:EVIDENCE,publicationAllowed:false,playbackAllowed:false});
    const calls=query.mock.calls;
    expect(calls.map(x=>x[0]).join("|")).toContain("begin");
    expect(calls.map(x=>x[0]).join("|")).toContain("commit");
    expect(calls.filter(x=>x[0].includes("read_recording_research_lead_v1"))).toHaveLength(2);
    const write=calls.find(x=>x[0].includes("record_recording_research_evidence_v1"));
    expect(write).toBeTruthy();
    expect(write?.[1][0]).toBe(WORKSPACE);
    expect(write?.[1][3]).toBe(RECORDING);
    expect(write?.[1][9]).toBe(ID);
    expect(write?.[1][12]).toMatch(/^[a-f0-9]{64}$/);
    const claim=JSON.parse(String(write?.[1][7]));
    expect(claim).toMatchObject({identity_status:"pending_independent_review",
      display_allowed:false,playback_allowed:false,title_artist_exact:true});
    expect(write?.[1][15]).toBe("documented_contract");
  });
  it("keeps mismatched artist or title out of evidence admission",async()=>{
    const query=queryMock();
    const r=await runRecordingAppleMusicPilotV1(query,async()=>({
      data:[{...song.data[0],attributes:{...song.data[0].attributes,artistName:"Other Artist"}}],
    }),rights);
    expect(r.status).toBe("identity_conflict");
    expect(r.persisted).toBe(false);
    expect(query.mock.calls).toHaveLength(2);
  });
  it("rejects multiple Apple leads rather than choosing the first",async()=>{
    const q=queryMock({lead:{...lead,leads:[...lead.leads,{provider:"apple_music",objectId:"12345678"}]}});
    await expect(runRecordingAppleMusicPilotV1(q,async()=>song,input))
      .rejects.toThrow("AMBIGUOUS_APPLE_LEAD");
  });
  it("rejects forged privilege, unrelated subject, missing source use or provider object drift",async()=>{
    await expect(runRecordingAppleMusicPilotV1(queryMock({role:"postgres"}),async()=>song,input))
      .rejects.toThrow("JIT_LOGIN_REQUIRED");
    await expect(runRecordingAppleMusicPilotV1(queryMock({lead:{...lead,recordingId:CASE}}),async()=>song,input))
      .rejects.toThrow("STALE_LEAD");
    await expect(runRecordingAppleMusicPilotV1(queryMock(),async()=>song,{...rights,sourceUseDetail:""}))
      .rejects.toThrow("SOURCE_USE_PROOF_REQUIRED");
    await expect(runRecordingAppleMusicPilotV1(queryMock(),async()=>({
      data:[{...song.data[0],id:"12345678"}],
    }),input)).rejects.toThrow("OBJECT_DRIFT");
  });
  it("rolls back on writer denial",async()=>{
    const query=queryMock({failWrite:true});
    await expect(runRecordingAppleMusicPilotV1(query,async()=>song,rights))
      .rejects.toThrow("simulated database denial");
    expect(query.mock.calls.map(x=>x[0])).toContain("rollback");
    expect(query.mock.calls.map(x=>x[0])).not.toContain("commit");
  });
  it("rejects untrusted provider URLs and invalid artwork templates",()=>{
    const o=parseAppleMusicSongV1({data:[{...song.data[0],attributes:{
      ...song.data[0].attributes,
      artwork:{url:"https://example.org/unlicensed.jpg"},
      previews:[{url:"http://example.org/preview.mp3"}],
      url:"https://evil.example.org/redirect",
    }}]},ID);
    expect(o.artworkUrl).toBeNull();
    expect(o.previewUrl).toBeNull();
    expect(o.providerUrl).toBeNull();
  });
  it("requires explicit record confirmation and no extra CLI arguments",()=>{
    expect(()=>parseRecordingPilotArgumentsV1([
      "--mode=record","--workspace-id="+WORKSPACE,"--recording-id="+RECORDING,
      "--event-id="+EVENT,"--revision=1",
    ])).toThrow("EXPLICIT_CONFIRMATION_REQUIRED");
    expect(()=>parseRecordingPilotArgumentsV1(["--unexpected=value"]))
      .toThrow("UNREVIEWED_ARGUMENT");
    expect(parseRecordingPilotArgumentsV1([
      "--workspace-id="+WORKSPACE,"--recording-id="+RECORDING,
      "--event-id="+EVENT,"--revision=1",
    ])).toMatchObject({...input});
  });
});
