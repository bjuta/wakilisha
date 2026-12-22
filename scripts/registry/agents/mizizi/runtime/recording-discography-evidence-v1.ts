import { sha } from "./recording-research-sources-v1";
import { acquireRecordingDiscographyV1 } from "./recording-discography-acquisition-v1";

type Acquisition = Awaited<ReturnType<typeof acquireRecordingDiscographyV1>>;
type Album = NonNullable<Awaited<ReturnType<Parameters<typeof acquireRecordingDiscographyV1>[1]["fetchAlbum"]>>>;
type FetchAlbum = Parameters<typeof acquireRecordingDiscographyV1>[1]["fetchAlbum"];
type Receipt = Record<string, unknown>;

function receipts(raw: unknown): Receipt[] {
  if (!raw || typeof raw !== "object") throw new Error("MIZIZI_EVIDENCE_RECEIPT_INVALID");
  const r=raw as Record<string,unknown>;
  if (r.contract!=="mizizi.recording_discography_acquisition.v1" ||
      r.canonicalMutationAllowed!==false || r.playbackAllowed!==false ||
      !Array.isArray(r.results) || r.results.length!==100 ||
      r.results.some(x=>!x || typeof x!=="object" ||
        typeof x.recordingId!=="string" || !["acquired_candidate","candidate","deferred","registry_match"].includes(x.status)) ||
      new Set(r.results.map(x=>x.recordingId)).size!==100)
    throw new Error("MIZIZI_EVIDENCE_RECEIPT_INVALID");
  return r.results;
}

/** Reacquire only previously acquired albums. This produces private evidence, never write authority. */
export async function retainRecordingDiscographyEvidenceV1(
  previous: unknown, cohort: unknown, fetchAlbum: FetchAlbum, request: typeof fetch, now: ()=>string,
) {
  const old=receipts(previous);
  const allowed=new Set(old.filter(r=>r.status==="acquired_candidate").map(r=>r.albumId));
  if ([...allowed].some(id=>typeof id!=="string" || !/^[0-9]{4,24}$/.test(id)) || allowed.size>20)
    throw new Error("MIZIZI_EVIDENCE_ALBUM_SET_INVALID");
  const albums=new Map<string,Album>();
  const fresh=await acquireRecordingDiscographyV1(cohort,{
    request,now,fetchAlbum:async(id,req)=>{
      if (!allowed.has(id)) throw new Error("MIZIZI_EVIDENCE_ALBUM_NOT_ALLOWED");
      const album=await fetchAlbum(id,req);
      if (album) albums.set(id,album);
      return album;
    },
  });
  const verified=verifyRecordingDiscographyEvidenceV1(previous,fresh,albums);
  return {contract:"mizizi.recording_discography_evidence.v1",
    canonicalMutationAllowed:false,playbackAllowed:false,
    priorReceiptSha256:sha(previous),results:verified,
    albums:[...albums.entries()].sort(([a],[b])=>a.localeCompare(b))
      .map(([albumId,album])=>({albumId,sha256:sha(album),album}))};
}

export function verifyRecordingDiscographyEvidenceV1(
  previous:unknown, fresh:Acquisition, albums:ReadonlyMap<string,Album>,
) {
  const old=receipts(previous);
  const current=new Map(receipts(fresh).map(r=>[r.recordingId,r]));
  const verified=[];
  for (const r of old) {
    const n=current.get(r.recordingId);
    if (!n) throw new Error("MIZIZI_EVIDENCE_COHORT_DRIFT");
    if (r.status!=="acquired_candidate") {
      // Existing snapshots and links remain subject to the authoritative DB read.
      if (n.status!==r.status || n.snapshotId!==r.snapshotId ||
          sha(n.existingRegistry??null)!==sha(r.existingRegistry??null))
        throw new Error("MIZIZI_EVIDENCE_COHORT_DRIFT");
      continue;
    }
    const fields=["status","albumId","sourceRef","normalizedAlbumSha256","releaseTitle",
      "releaseDate","upc","songId","isrc","durationMs","artworkAvailable","previewAvailable"];
    if (fields.some(k=>n[k]!==r[k])) throw new Error("MIZIZI_EVIDENCE_FACT_DRIFT");
    const album=albums.get(String(r.albumId));
    if (!album || album.apple_music_id!==r.albumId || sha(album)!==r.normalizedAlbumSha256)
      throw new Error("MIZIZI_EVIDENCE_HASH_MISMATCH");
    const tracks=album.tracks.filter(t=>t.apple_music_id===r.songId && t.isrc===r.isrc);
    if (tracks.length!==1) throw new Error("MIZIZI_EVIDENCE_IDENTITY_MISMATCH");
    verified.push({...n});
  }
  return verified;
}
