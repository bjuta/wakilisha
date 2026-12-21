import type { AppleDiscographyTrackV1 } from "../../../../../supabase/functions/_shared/apple-discography-track-facts-v1.ts";

export type DiscographyAlbumObservation = Readonly<{
  apple_music_id: string;
  title: string;
  release_date: string | null;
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
