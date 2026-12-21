import { describe, expect, it, vi } from "vitest";
import { retainRecordingDiscographyEvidenceV1 } from "../../scripts/registry/agents/mizizi/runtime/recording-discography-evidence-v1";
import { acquireRecordingDiscographyV1 } from "../../scripts/registry/agents/mizizi/runtime/recording-discography-acquisition-v1";

const album={apple_music_id:"12345",title:"Release",release_date:"2024-01-01",upc:null,artwork_url:null,
  tracks:[{apple_music_id:"67890",title:"Track",artist_name:"Artist",duration_ms:180000,
    track_number:1,disc_number:1,isrc:"USAAA1234567",artwork_url:"https://example.com/art",
    explicit:false,preview_url:"https://example.com/preview",genre_names:[]}]};
const cohort=[{recordingId:"r0",status:"inspect",isrc:"USAAA1234567",songId:"67890",
  sourceRef:"https://music.apple.com/ke/album/release/12345?i=67890",registryLinks:[]},
  ...Array.from({length:99},(_,i)=>({recordingId:"r"+(i+1),status:"deferred"}))];
const now=()=>"2026-12-21T00:00:00.000Z";
const request=vi.fn() as unknown as typeof fetch;

describe("private discography evidence",()=>{
  it("retains matching observations without enabling writes or playback",async()=>{
    const prior=await acquireRecordingDiscographyV1(cohort,{fetchAlbum:async()=>album,request,now});
    const fetchAlbum=vi.fn(async()=>album);
    const evidence=await retainRecordingDiscographyEvidenceV1(prior,cohort,fetchAlbum,request,now);
    expect(fetchAlbum).toHaveBeenCalledTimes(1);
    expect(evidence.results).toHaveLength(1);
    expect(evidence.albums[0].album).toEqual(album);
    expect(evidence.canonicalMutationAllowed).toBe(false);
    expect(evidence.playbackAllowed).toBe(false);
  });
  it("holds on provider drift",async()=>{
    const prior=await acquireRecordingDiscographyV1(cohort,{fetchAlbum:async()=>album,request,now});
    const changed={...album,title:"Changed"};
    await expect(retainRecordingDiscographyEvidenceV1(prior,cohort,async()=>changed,request,now))
      .rejects.toThrow("MIZIZI_EVIDENCE_FACT_DRIFT");
  });
  it("rejects duplicate receipts before contacting the provider",async()=>{
    const prior=await acquireRecordingDiscographyV1(cohort,{fetchAlbum:async()=>album,request,now});
    prior.results[1]=prior.results[0];
    const fetchAlbum=vi.fn(async()=>album);
    await expect(retainRecordingDiscographyEvidenceV1(prior,cohort,fetchAlbum,request,now))
      .rejects.toThrow("MIZIZI_EVIDENCE_RECEIPT_INVALID");
    expect(fetchAlbum).not.toHaveBeenCalled();
  });
  it("never fetches a newly required album outside the retained receipt",async()=>{
    const prior=await acquireRecordingDiscographyV1(cohort,{fetchAlbum:async()=>album,request,now});
    const changed=cohort.map((r,i)=>i===0?{...r,sourceRef:"https://music.apple.com/ke/album/release/99999?i=67890"}:r);
    const fetchAlbum=vi.fn(async()=>album);
    await expect(retainRecordingDiscographyEvidenceV1(prior,changed,fetchAlbum,request,now)).rejects.toThrow();
    expect(fetchAlbum).not.toHaveBeenCalled();
  });
});
