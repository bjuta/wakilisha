import type { AppleDiscographyTrackV1 } from "../../../../../supabase/functions/_shared/apple-discography-track-facts-v1.ts";

export type DiscographyAlbumObservation = Readonly<{
  apple_music_id: string;
  title: string;
  release_date: string | null;
  release_type?: string | null;
  upc: string | null;
  artwork_url: string | null;
  tracks: readonly AppleDiscographyTrackV1[];
}>;

/** Rows must come from an authoritative Registry read, including active membership. */
export type RegistryDiscographyLink = Readonly<{
  releaseId: string;
  trackId: string;
  appleAlbumId: string;
  isrc: string;
  releaseActive: boolean;
  trackActive: boolean;
  membershipActive: boolean;
}>;

export type AppleRecordingAnchor = Readonly<{
  isrc: string;
  songId: string;
  sourceRef: string;
}>;

/** Parse only a provider destination whose track identity is bound to the receipt. */
export function appleAlbumIdFromReceiptV1(anchor: AppleRecordingAnchor): string | null {
  if (!/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(anchor.isrc) || !/^[0-9]{4,24}$/.test(anchor.songId)) return null;
  try {
    const url = new URL(anchor.sourceRef);
    const ids = url.searchParams.getAll("i");
    const match = /^\/[a-z]{2}(?:-[a-z]{2})?\/album\/(?:[^/]+\/)?([0-9]{4,24})\/?$/i.exec(url.pathname);
    if (url.protocol !== "https:" || url.hostname !== "music.apple.com" || url.port ||
        url.username || url.password || !match || ids.length !== 1 || ids[0] !== anchor.songId) return null;
    return match[1];
  } catch { return null; }
}

/**
 * Inspect a server-retained Admin discography observation against a verified
 * recording anchor. Results are proposals only. Snapshot authenticity,
 * current decisions, Registry identity and execution authority are checked
 * separately by the governed broker.
 */
export function assessDiscographyReuseV1(
  anchor: AppleRecordingAnchor,
  albums: readonly DiscographyAlbumObservation[],
  registryLinks: readonly RegistryDiscographyLink[] = [],
) {
  const albumId = appleAlbumIdFromReceiptV1(anchor);
  if (!albumId) return { status: "deferred" as const, reason: "unbound_album_receipt" };
  const links = registryLinks.filter(link => link.releaseActive && link.trackActive &&
    link.membershipActive && link.appleAlbumId === albumId && link.isrc.trim().toUpperCase() === anchor.isrc);
  const unique = [...new Map(links.map(link => [link.releaseId + ":" + link.trackId, link])).values()];
  if (unique.length > 1) return { status: "deferred" as const, reason: "ambiguous_registry_membership" };
  const existingRegistry = unique.length === 1 ? { releaseId: unique[0].releaseId, trackId: unique[0].trackId } : null;
  const selected = albums.filter(a => a.apple_music_id === albumId);
  if (!selected.length) return existingRegistry
    ? { status: "registry_match" as const, albumId, existingRegistry }
    : { status: "needs_acquisition" as const, albumId };
  if (selected.length !== 1) return { status: "deferred" as const, reason: "duplicate_album_observation" };
  const album = selected[0];
  const tracks = album.tracks.filter(t => t.apple_music_id === anchor.songId);
  if (tracks.length !== 1 || tracks[0].isrc?.trim().toUpperCase() !== anchor.isrc)
    return { status: "deferred" as const, reason: "track_identity_conflict" };
  return {
    status: "candidate" as const,
    albumId,
    album: { title: album.title, releaseDate: album.release_date, upc: album.upc, artworkUrl: album.artwork_url },
    track: tracks[0],
    existingRegistry,
    registryMutationAllowed: false as const,
    playbackAllowed: false as const,
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256 = /^[a-f0-9]{64}$/;
const object = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown> : null;

export type BoundDiscographySubjectV2 = Readonly<{
  jobId: string;
  caseId: string;
  workspaceId: string;
  recordingId: string;
  caseRevision: number;
  determinationEventId: string;
  determinationRevision: number;
  policySha: string;
}>;

export type DiscographyResearchProjectionV2 = Readonly<{
  status: "matched" | "not_found" | "deferred";
  snapshotId?: string;
  fingerprint?: string;
  fields?: Readonly<Record<string, unknown>>;
  finding?: Readonly<{ fields: Readonly<Record<string, unknown>>; standing: "candidate"|"conflict";
    provider: "apple_music"; sourceId: string; fingerprint: string }>;
}>;

/**
 * Project the one SQL-verified album returned for a leased job into planner
 * facts. This validates the job, determination and snapshot pins again and
 * never returns provider media URLs or authorizes a Registry mutation.
 */
export function projectDiscographyResearchContextV2(
  raw: unknown,
  expected: BoundDiscographySubjectV2,
): DiscographyResearchProjectionV2 {
  const context = object(raw);
  if (!context || context.contract !== "mizizi.recording_discography_job_context.v2" ||
      context.jobId !== expected.jobId || context.caseId !== expected.caseId ||
      context.workspaceId !== expected.workspaceId || context.recordingId !== expected.recordingId ||
      context.caseRevision !== expected.caseRevision ||
      context.determinationEventId !== expected.determinationEventId ||
      context.determinationRevision !== expected.determinationRevision || context.policySha !== expected.policySha) {
    throw new Error("MIZIZI_RESEARCH_UNBOUND_DISCOGRAPHY");
  }
  if (context.status === "not_found" || context.status === "deferred")
    return { status: context.status };
  if (context.status !== "matched") throw new Error("MIZIZI_RESEARCH_DISCOGRAPHY_STATUS_INVALID");

  const anchor = object(context.anchor), snapshot = object(context.snapshot);
  const snapshotId = snapshot?.snapshotId, fingerprint = snapshot?.fingerprint;
  const album = object(snapshot?.album);
  if (!anchor || typeof anchor.isrc !== "string" || !/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(anchor.isrc) ||
      typeof anchor.songId !== "string" || !/^[0-9]{4,24}$/.test(anchor.songId) ||
      typeof anchor.sourceRef !== "string" || typeof anchor.evidenceId !== "string" || !UUID.test(anchor.evidenceId) ||
      typeof snapshotId !== "string" || !UUID.test(snapshotId) ||
      typeof fingerprint !== "string" || !SHA256.test(fingerprint) || !album ||
      typeof album.apple_music_id !== "string" || typeof album.title !== "string" ||
      !Array.isArray(album.tracks)) {
    throw new Error("MIZIZI_RESEARCH_DISCOGRAPHY_SNAPSHOT_INVALID");
  }
  const linksRaw = context.registryLinks;
  if (!Array.isArray(linksRaw)) throw new Error("MIZIZI_RESEARCH_DISCOGRAPHY_LINKS_INVALID");
  const links = linksRaw.map((value) => {
    const link = object(value);
    if (!link || typeof link.releaseId !== "string" || typeof link.trackId !== "string" ||
        typeof link.appleAlbumId !== "string" || typeof link.isrc !== "string" ||
        typeof link.releaseActive !== "boolean" || typeof link.trackActive !== "boolean" ||
        typeof link.membershipActive !== "boolean") {
      throw new Error("MIZIZI_RESEARCH_DISCOGRAPHY_LINKS_INVALID");
    }
    return link as unknown as RegistryDiscographyLink;
  });
  const decision = assessDiscographyReuseV1({
    isrc: anchor.isrc,
    songId: anchor.songId,
    sourceRef: anchor.sourceRef,
  }, [album as unknown as DiscographyAlbumObservation], links);
  if (decision.status !== "candidate") throw new Error("MIZIZI_RESEARCH_DISCOGRAPHY_BINDING_INVALID");

  const track = decision.track;
  const fields: Record<string, unknown> = {
    providerObjectId: anchor.songId,
    isrc: anchor.isrc,
    releaseTitle: decision.album.title,
    artworkAvailable: typeof track.artwork_url === "string" && track.artwork_url.length > 0,
    previewAvailable: typeof track.preview_url === "string" && track.preview_url.length > 0,
    destinationAvailable: true,
  };
  const releaseDate = decision.album.releaseDate;
  const releaseType = album.release_type;
  const releaseUpc = decision.album.upc;
  if (typeof releaseDate === "string") fields.releaseDate = releaseDate;
  if (typeof releaseType === "string") fields.releaseType = releaseType;
  if (typeof releaseUpc === "string") fields.releaseUpc = releaseUpc;
  if (typeof track.track_number === "number" && Number.isSafeInteger(track.track_number) && track.track_number > 0)
    fields.trackNumber = track.track_number;
  if (typeof track.disc_number === "number" && Number.isSafeInteger(track.disc_number) && track.disc_number > 0)
    fields.discNumber = track.disc_number;
  if (typeof track.duration_ms === "number" && Number.isSafeInteger(track.duration_ms) && track.duration_ms > 0)
    fields.durationMs = track.duration_ms;
  return {
    status: "matched",
    snapshotId,
    fingerprint,
    fields,
    finding: { fields, standing: "candidate", provider: "apple_music", sourceId: snapshotId, fingerprint },
  };
}
