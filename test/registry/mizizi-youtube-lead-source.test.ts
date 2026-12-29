import { afterEach, describe, expect, it, vi } from "vitest";
import { researchYouTube } from "../../scripts/registry/agents/mizizi/runtime/recording-research-sources-v1";

const subject={title:"Finale",artist:"Example Artist",leads:[],assertions:[]};

describe("YouTube Data API Recording lead adapter",()=>{
 afterEach(()=>vi.unstubAllGlobals());

 it("extracts only an explicitly labelled ISRC and returns a lead",async()=>{
  const response=vi.fn().mockResolvedValue(new Response(JSON.stringify({items:[{
   id:{videoId:"abcdefghijk"},snippet:{description:"Official upload. ISRC: USAAA1234567. Contact: example."},
  }]}),{status:200,headers:{"content-type":"application/json"}}));
  vi.stubGlobal("fetch",response);
  const io=vi.fn(async(_units:number,task:()=>Promise<unknown>)=>task());
  const leads=await researchYouTube(subject,io,{YOUTUBE_API_KEY:"fixture-key"});
  expect(io).toHaveBeenCalledTimes(1);
  expect(leads).toHaveLength(1);
  expect(leads[0]).toMatchObject({provider:"youtube",sourceClass:"lead",standing:"candidate",fields:{isrc:"USAAA1234567"}});
  expect(Object.keys(leads[0].fields)).toEqual(["isrc"]);
  const request=new URL(String(response.mock.calls[0][0]));
  expect(request.pathname).toBe("/youtube/v3/search");
  expect(request.searchParams.get("maxResults")).toBe("5");
  expect(request.searchParams.get("type")).toBe("video");
  expect(request.searchParams.get("regionCode")).toBe("KE");
  expect(request.searchParams.has("pageToken")).toBe(false);
 });

 it("does not call YouTube without the shared API key",async()=>{
  const fetch=vi.fn();vi.stubGlobal("fetch",fetch);
  const io=vi.fn(async(_units:number,task:()=>Promise<unknown>)=>task());
  await expect(researchYouTube(subject,io,{})).rejects.toThrow("MIZIZI_YOUTUBE_NOT_CONFIGURED");
  expect(io).not.toHaveBeenCalled();expect(fetch).not.toHaveBeenCalled();
 });

 it("does not turn unlabelled description text into an ISRC and reports quota exhaustion safely",async()=>{
  const response=vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({items:[{
   id:{videoId:"abcdefghijk"},snippet:{description:"USAAA1234567"},
  }]}),{status:200})).mockResolvedValueOnce(new Response(JSON.stringify({error:{errors:[{reason:"quotaExceeded"}]}}),{status:403}));
  vi.stubGlobal("fetch",response);
  const io=async(_units:number,task:()=>Promise<unknown>)=>task();
  expect(await researchYouTube(subject,io,{YOUTUBE_API_KEY:"fixture-key"})).toEqual([]);
  await expect(researchYouTube(subject,io,{YOUTUBE_API_KEY:"fixture-key"})).rejects.toThrow("MIZIZI_YOUTUBE_QUOTA_EXHAUSTED");
 });
});
