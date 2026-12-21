import test from "node:test";
import assert from "node:assert/strict";
import { fetchAppleDiscographyAlbumV1 } from "../../supabase/functions/_shared/apple-discography-catalog-v1.ts";
import { acquireRecordingDiscographyV1 } from "../../scripts/registry/agents/mizizi/runtime/recording-discography-acquisition-v1.ts";

const albumId="1846452660", songId="1846452662", isrc="KEAAA2600001";
const album={apple_music_id:albumId,title:"Release",release_date:"2026-01-01",upc:null,artwork_url:null,
  tracks:[{apple_music_id:songId,title:"Track",artist_name:"Artist",isrc,duration_ms:200000,
    track_number:1,disc_number:1,artwork_url:null,preview_url:null,explicit:false,genre_names:[]}]};
const row=(recordingId:string)=>({recordingId,status:"inspect",isrc,songId,
  sourceRef:`https://music.apple.com/ke/album/example/${albumId}?i=${songId}`,registryLinks:[]});
const pad=()=>Array.from({length:97},(_,i)=>({recordingId:"deferred-"+i,status:"deferred"}));

test("acquires each missing album once, reuses snapshots and reports no media URLs",async()=>{
  let calls=0;
  const report=await acquireRecordingDiscographyV1([row("a"),row("b"),
    {...row("c"),snapshot:{snapshotId:"snapshot",fingerprint:"fingerprint",album}},...pad()],{
    request:async()=>new Response("{}"),
    fetchAlbum:async(_id,request)=>{calls++;await request("https://api.music.apple.com/v1/catalog/ke/albums/"+albumId);return album;},
    now:()=>"2026-12-21T00:00:00Z",
  });
  assert.equal(calls,1);
  assert.equal(report.networkRequests,1);
  assert.equal(report.distinctAlbums,1);
  assert.equal(report.results.filter(r=>r.status==="acquired_candidate").length,2);
  assert.equal(report.canonicalMutationAllowed,false);
  assert.ok(!JSON.stringify(report).includes("preview_url"));
});
test("failed albums are not repeatedly fetched",async()=>{
  let calls=0;
  const report=await acquireRecordingDiscographyV1([row("a"),row("b"),row("c"),...pad()],{
    request:async()=>new Response("{}"),
    fetchAlbum:async()=>{calls++;throw new Error("unavailable");},now:()=>"now",
  });
  assert.equal(calls,1);
  assert.equal(report.results.filter(r=>r.status==="deferred").length,100);
});
test("shared Admin fetch rejects continuation to another origin",async()=>{
  const request:typeof fetch=async()=>Response.json({data:[{id:albumId,attributes:{name:"Release"},
    relationships:{tracks:{data:[{id:songId}],next:"https://evil.example/steal"},artists:{data:[]}}}]});
  await assert.rejects(fetchAppleDiscographyAlbumV1("test","ke",albumId,request),/Invalid Apple Music continuation/);
});
test("shared Admin fetch retains complete track relationships",async()=>{
  const request:typeof fetch=async()=>Response.json({data:[{id:albumId,attributes:{name:"Release",trackCount:1},
    relationships:{tracks:{data:[{id:songId,attributes:{name:"Track",isrc}}]},artists:{data:[]}}}]});
  const result=await fetchAppleDiscographyAlbumV1("test","ke",albumId,request);
  assert.equal(result?.relationships?.tracks?.data?.[0].id,songId);
});
