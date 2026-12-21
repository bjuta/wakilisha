import test from "node:test";
import assert from "node:assert/strict";
import { projectAppleDiscographyTrackV1 } from "../../supabase/functions/_shared/apple-discography-track-facts-v1.ts";
import { appleAlbumIdFromReceiptV1, assessDiscographyReuseV1 } from "../../scripts/registry/agents/mizizi/runtime/recording-discography-reuse-v1.ts";

const anchor = { isrc:"KEAAA2600001", songId:"1846452662",
  sourceRef:"https://music.apple.com/ke/album/example/1846452660?i=1846452662" };
const track = projectAppleDiscographyTrackV1({id:anchor.songId,attributes:{
  name:"Example",artistName:"Artist",isrc:anchor.isrc,durationInMillis:200000,
  artwork:{url:"https://example.org/{w}x{h}.jpg"},previews:[{url:"https://example.org/preview"}],
  genreNames:["B","A","B"],
}});
const album = {apple_music_id:"1846452660",title:"Example Album",release_date:"2026-01-01",
  upc:null,artwork_url:null,tracks:[track]};
test("Admin projection preserves provider fields",()=>{
  assert.equal(track.duration_ms,200000);
  assert.equal(track.artwork_url,"https://example.org/800x800.jpg");
  assert.deepEqual(track.genre_names,["A","B"]);
});
test("only exact Apple album and song binding is eligible",()=>{
  assert.equal(appleAlbumIdFromReceiptV1(anchor),album.apple_music_id);
  assert.equal(assessDiscographyReuseV1(anchor,[album]).status,"candidate");
  assert.equal(assessDiscographyReuseV1(anchor,[]).status,"needs_acquisition");
  assert.equal(assessDiscographyReuseV1(anchor,[album,album]).status,"deferred");
  assert.equal(assessDiscographyReuseV1(anchor,[{...album,tracks:[{...track,isrc:"KEAAA2600002"}]}]).status,"deferred");
  assert.equal(assessDiscographyReuseV1(anchor,[{...album,tracks:[track,track]}]).status,"deferred");
});
test("rejects spoofed hosts, mismatched and repeated track IDs",()=>{
  for(const sourceRef of [
    anchor.sourceRef.replace("music.apple.com","music.apple.com.evil.test"),
    anchor.sourceRef.replace("1846452662","1846452663"),
    anchor.sourceRef+"&i=1846452662",
    anchor.sourceRef.replace("https:","http:"),
  ]) assert.equal(appleAlbumIdFromReceiptV1({...anchor,sourceRef}),null);
});
test("reuses only active exact Registry memberships and defers ambiguity",()=>{
  const link = {releaseId:"release-1",trackId:"track-1",appleAlbumId:album.apple_music_id,
    isrc:anchor.isrc,releaseActive:true,trackActive:true,membershipActive:true};
  const result=assessDiscographyReuseV1(anchor,[album],[link]);
  assert.equal(result.status,"candidate");
  if(result.status==="candidate") assert.deepEqual(result.existingRegistry,{releaseId:"release-1",trackId:"track-1"});
  assert.equal(assessDiscographyReuseV1(anchor,[],[link]).status,"registry_match");
  const inactive=assessDiscographyReuseV1(anchor,[album],[{...link,membershipActive:false}]);
  if(inactive.status==="candidate") assert.equal(inactive.existingRegistry,null);
  assert.equal(assessDiscographyReuseV1(anchor,[album],[link,{...link,trackId:"track-2"}]).status,"deferred");
});
