/** Read-only inspection of retained Admin intake and Registry membership. */
import { pathToFileURL } from "node:url";
import { openRecordingWorkerDatabase } from "./recording-worker-database-v1";
import { assessDiscographyReuseV1, type DiscographyAlbumObservation, type RegistryDiscographyLink } from "./recording-discography-reuse-v1";

type Row = {
  recordingId: string; status: "inspect" | "deferred";
  isrc?: string; songId?: string; sourceRef?: string;
  registryLinks?: RegistryDiscographyLink[];
  snapshot?: { snapshotId: string; fingerprint: string; album: DiscographyAlbumObservation } | null;
};

/** Reports provenance references and decisions without emitting media URLs. */
export function summarizeDiscographyInspectionV1(raw: unknown) {
  if (!Array.isArray(raw) || raw.length !== 100) throw new Error("MIZIZI_DISCOGRAPHY_COHORT_INVALID");
  const rows = raw as Row[];
  if (new Set(rows.map(r => r.recordingId)).size !== 100) throw new Error("MIZIZI_DISCOGRAPHY_DUPLICATE_RECORDING");
  const results = rows.map(r => {
    if (r.status !== "inspect" || !r.isrc || !r.songId || !r.sourceRef)
      return { recordingId:r.recordingId, status:"deferred" };
    const decision = assessDiscographyReuseV1(
      {isrc:r.isrc,songId:r.songId,sourceRef:r.sourceRef},
      r.snapshot ? [r.snapshot.album] : [], r.registryLinks ?? [],
    );
    return { recordingId:r.recordingId, status:decision.status,
      ...("albumId" in decision ? {albumId:decision.albumId} : {}),
      ...("existingRegistry" in decision ? {existingRegistry:decision.existingRegistry} : {}),
      ...(r.snapshot ? {snapshotId:r.snapshot.snapshotId, snapshotFingerprint:r.snapshot.fingerprint} : {}) };
  });
  const counts: Record<string,number> = {};
  for (const r of results) counts[r.status] = (counts[r.status] ?? 0) + 1;
  return { contract:"mizizi.recording_discography_inspection.v1", counts, results,
    canonicalMutationAllowed:false, networkRequests:0 };
}

async function main() {
  if (process.argv.length !== 2) throw new Error("MIZIZI_DISCOGRAPHY_ARGUMENTS_DENIED");
  const db = await openRecordingWorkerDatabase(process.env);
  try {
    await db.client.query("set statement_timeout = 120000");
    const query = {text:"select mizizi_private.read_recording_discography_cohort_v1() as result", query_timeout:150000};
    const result = await db.client.query(query);
    if (result.rows.length !== 1) throw new Error("MIZIZI_DISCOGRAPHY_RESPONSE_INVALID");
    console.log(JSON.stringify(summarizeDiscographyInspectionV1(result.rows[0].result)));
  } finally { await db.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main().catch(() => { console.error("MIZIZI_DISCOGRAPHY_INSPECTION=FAILED"); process.exitCode=1; });
