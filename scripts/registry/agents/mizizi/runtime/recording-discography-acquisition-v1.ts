import { fetchAppleDiscographyAlbumV1 } from "../../../../../supabase/functions/_shared/apple-discography-catalog-v1";
import { projectAppleDiscographyTrackV1 } from "../../../../../supabase/functions/_shared/apple-discography-track-facts-v1";
import { assessDiscographyReuseV1, appleAlbumIdFromReceiptV1, type DiscographyAlbumObservation, type RegistryDiscographyLink } from "./recording-discography-reuse-v1";
import { appleMusicDeveloperToken } from "./run-recording-apple-music-pilot-v1";
import { sha } from "./recording-research-sources-v1";

type Row = {
  recordingId:string; status:"inspect"|"deferred"; isrc?:string; songId?:string; sourceRef?:string;
  registryLinks?:RegistryDiscographyLink[];
  snapshot?:{snapshotId:string;fingerprint:string;album:DiscographyAlbumObservation}|null;
};
type Dependencies = {
  fetchAlbum:(id:string, request:typeof fetch)=>Promise<DiscographyAlbumObservation|null>;
  request:typeof fetch;
  now:()=>string;
};

/** A bounded inspection. No Registry writes, media downloads or publication. */
export async function acquireRecordingDiscographyV1(raw:unknown, deps:Dependencies) {
  if (!Array.isArray(raw) || raw.length!==100) throw new Error("MIZIZI_DISCOGRAPHY_COHORT_INVALID");
  const rows=raw as Row[];
  if (new Set(rows.map(r=>r.recordingId)).size!==100) throw new Error("MIZIZI_DISCOGRAPHY_DUPLICATE_RECORDING");
  const cache=new Map<string, {album:DiscographyAlbumObservation|null; fingerprint:string|null; observedAt:string}>();
  let requests=0;
  const request:typeof fetch=async (input,init)=>{
    if (requests>=40) throw new Error("MIZIZI_DISCOGRAPHY_REQUEST_BUDGET");
    requests++;
    return deps.request(input,{...init,redirect:"error",signal:AbortSignal.timeout(12000)});
  };
  const results=[];
  for (const row of rows) {
    if (row.status!=="inspect" || !row.isrc || !row.songId || !row.sourceRef) {
      results.push({recordingId:row.recordingId,status:"deferred"});
      continue;
    }
    const anchor={isrc:row.isrc,songId:row.songId,sourceRef:row.sourceRef};
    const prior=assessDiscographyReuseV1(anchor,row.snapshot?[row.snapshot.album]:[],row.registryLinks??[]);
    if (prior.status!=="needs_acquisition") {
      results.push({recordingId:row.recordingId,status:prior.status,
        ...(row.snapshot?{snapshotId:row.snapshot.snapshotId}:{}),
        ...("existingRegistry" in prior?{existingRegistry:prior.existingRegistry}:{})});
      continue;
    }
    const albumId=appleAlbumIdFromReceiptV1(anchor);
    if (!albumId) continue;
    if (!cache.has(albumId)) {
      if (cache.size>=20) throw new Error("MIZIZI_DISCOGRAPHY_ALBUM_BUDGET");
      let album:DiscographyAlbumObservation|null=null;
      try { album=await deps.fetchAlbum(albumId,request); } catch { /* retain a failed attempt without retry */ }
      cache.set(albumId,{album,fingerprint:album?sha(album):null,observedAt:deps.now()});
    }
    const acquired=cache.get(albumId)!;
    const assessment=assessDiscographyReuseV1(anchor,acquired.album?[acquired.album]:[]);
    if (assessment.status!=="candidate") {
      results.push({recordingId:row.recordingId,albumId,status:"deferred"});
      continue;
    }
    // Preserve factual metadata and provenance. Media URLs remain outside this report.
    results.push({recordingId:row.recordingId,albumId,status:"acquired_candidate",
      sourceRef:anchor.sourceRef,observedAt:acquired.observedAt,normalizedAlbumSha256:acquired.fingerprint,
      releaseTitle:assessment.album.title,releaseDate:assessment.album.releaseDate,upc:assessment.album.upc,
      songId:assessment.track.apple_music_id,isrc:assessment.track.isrc,durationMs:assessment.track.duration_ms,
      artworkAvailable:!!assessment.track.artwork_url,previewAvailable:!!assessment.track.preview_url});
  }
  return {contract:"mizizi.recording_discography_acquisition.v1",networkRequests:requests,
    distinctAlbums:cache.size,canonicalMutationAllowed:false,playbackAllowed:false,results};
}

export function appleDiscographyFetcherV1(env:NodeJS.ProcessEnv):Dependencies["fetchAlbum"] {
  const token=appleMusicDeveloperToken(env);
  return async(id,request)=>{
    if (!/^[0-9]{4,24}$/.test(id)) throw new Error("MIZIZI_DISCOGRAPHY_ALBUM_ID_INVALID");
    const album=await fetchAppleDiscographyAlbumV1(token,"ke",id,request);
    if (!album || album.id!==id || !album.attributes?.name?.trim()) return null;
    const a=album.attributes;
    const rawDate=String(a.releaseDate??"").trim();
    return {apple_music_id:id,title:String(a.name??"").trim(),
      release_date:rawDate && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(rawDate)?rawDate:null,
      upc:String(a.upc??"").trim()||null,artwork_url:null,
      tracks:(album.relationships?.tracks?.data??[]).map(projectAppleDiscographyTrackV1)
        .filter(t=>!!t.title).sort((x,y)=>x.apple_music_id.localeCompare(y.apple_music_id))};
  };
}
