import { supabase } from "@/lib/supabase";

export type DiscographyAlbumAction = "merge" | "canonicalize" | "ignore";

export interface DiscographyAdditionalPrimaryArtist {
  artist_id: string;
  artist_slug: string;
  artist_name: string;
}

export interface DiscographySelection {
  apple_music_id: string;
  action: DiscographyAlbumAction;
  additional_primary_artists: DiscographyAdditionalPrimaryArtist[];
}

export interface DiscographyPreviewTrack {
  apple_music_id: string;
  title: string;
  track_number: number | null;
  disc_number: number | null;
  duration_ms: number | null;
  duration_display: string;
  isrc: string | null;
  artist_name: string;
  explicit: boolean;
  preview_url: string | null;
}

export interface DiscographyPreviewAlbum {
  apple_music_id: string;
  title: string;
  slug: string;
  release_type: string;
  release_date: string | null;
  upc: string | null;
  record_label: string | null;
  genre_names: string[];
  artwork_url: string | null;
  apple_music_url: string | null;
  track_count: number;
  tracks: DiscographyPreviewTrack[];
  match_status: "existing" | "new";
  existing_release: {
    id: string;
    slug: string;
    title: string;
    source: string;
  } | null;
  album_artist_name: string;
}

export interface DiscographyPreviewResponse {
  ok: boolean;
  mode: "preview";
  artist: { id: string; slug: string; name: string };
  storefront: string;
  albums_searched: number;
  albums_fetched: number;
  albums_failed: string[];
  albums: DiscographyPreviewAlbum[];
  evidence_assertion_id: string;
  provider_source_payload_fingerprint: string;
  duration_ms: number;
  error?: string;
  detail?: string;
}

export interface DiscographyApplySummary {
  merged: number;
  canonicalized: number;
  ignored: number;
  tracks_created: number;
  featured_artist_links: number;
  operations?: Array<{
    operation_id: string;
    verifier_status: string;
    idempotent_replay: boolean;
  }>;
  errors: string[];
}

export interface DiscographyApplyResponse {
  ok: boolean;
  mode: "apply";
  summary: DiscographyApplySummary;
  error?: string;
  detail?: string;
}

export interface DiscographyArtistShellResponse {
  ok: boolean;
  mode: "create_artist_shell";
  created: boolean;
  artist: DiscographyAdditionalPrimaryArtist;
  operation_id?: string | null;
  verifier_status?: string | null;
  error?: string;
  detail?: string;
}

async function extractInvokeError(error: unknown): Promise<string> {
  if (!error || typeof error !== "object") return "Discography request failed.";
  const record = error as Record<string, unknown>;
  let message = String(record.message ?? "Discography request failed.");
  const context = record.context;
  if (!context || typeof context !== "object") return message;
  if (typeof Response !== "undefined" && context instanceof Response) {
    try {
      const parsed = await context.clone().json() as {
        detail?: unknown;
        error?: unknown;
        stage?: unknown;
      };
      if (typeof parsed?.detail === "string" && parsed.detail.trim()) return parsed.detail;
      if (typeof parsed?.error === "string" && parsed.error.trim()) {
        return typeof parsed.stage === "string"
          ? `[${parsed.stage}] ${parsed.error}`
          : parsed.error;
      }
    } catch {
      // The response may be empty or non-JSON. Keep the original error.
    }
  }
  const body = (context as Record<string, unknown>).body;
  if (typeof body !== "string" || !body.trim()) return message;
  try {
    const parsed = JSON.parse(body) as { detail?: string; error?: string; stage?: string };
    if (parsed.detail) return parsed.detail;
    if (parsed.error) return parsed.stage ? `[${parsed.stage}] ${parsed.error}` : parsed.error;
  } catch {
    // Keep the connector error when the response body is not JSON.
  }
  return message;
}

export class DiscographyRequestError extends Error {
  constructor(message: string, readonly status: number | null) {
    super(message);
    this.name = "DiscographyRequestError";
  }
}

async function invokeDiscography<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(
    "ingest-artist-discography",
    {
      body,
      timeout: ["discover", "acquire", "apply"].includes(String(body.mode))
        ? 60000
        : 15000,
    },
  );
  if (error) {
    const status = error.context instanceof Response
      ? error.context.status
      : null;
    throw new DiscographyRequestError(
      await extractInvokeError(error),
      status,
    );
  }
  return data as T;
}

export const DISCOGRAPHY_ACQUISITION_BATCH_SIZE = 10;

export interface DiscographyDiscoveryResponse {
  ok: boolean;
  mode: "discover";
  storefront: string;
  evidence_assertion_id: string;
  provider_source_payload_fingerprint: string;
  discovery: {
    discovery_only: true;
    discovery_exhausted: true;
    discovered_album_ids: string[];
    skipped_existing_album_ids: string[];
    pending_album_ids: string[];
  };
  duration_ms: number;
}

export interface DiscographyAcquisitionResponse
  extends Omit<DiscographyPreviewResponse, "mode"> {
  mode: "acquire";
  discovery_evidence_assertion_id: string;
  requested_album_ids: string[];
  failed_album_ids: string[];
}

function validIdSet(value: unknown): value is string[] {
  return Array.isArray(value) &&
    value.every((id) => typeof id === "string" && /^[0-9]+$/.test(id)) &&
    new Set(value).size === value.length;
}

export async function discoverGovernedArtistDiscography(
  artistId: string,
): Promise<DiscographyDiscoveryResponse> {
  const response = await invokeDiscography<DiscographyDiscoveryResponse>({
    artist_id: artistId,
    mode: "discover",
  });

  const discovery = response.discovery;

  if (
    !response.ok ||
    !response.evidence_assertion_id ||
    !response.provider_source_payload_fingerprint ||
    !discovery?.discovery_only ||
    !discovery.discovery_exhausted ||
    !validIdSet(discovery.discovered_album_ids) ||
    !validIdSet(discovery.pending_album_ids) ||
    !validIdSet(discovery.skipped_existing_album_ids)
  ) {
    throw new Error("Invalid catalogue discovery response.");
  }

  const partition = [
    ...discovery.pending_album_ids,
    ...discovery.skipped_existing_album_ids,
  ];

  if (
    !validIdSet(partition) ||
    partition.length !== discovery.discovered_album_ids.length ||
    partition.some((id) => !discovery.discovered_album_ids.includes(id))
  ) {
    throw new Error("Incomplete catalogue discovery response.");
  }

  return response;
}

export async function acquireGovernedArtistDiscography(input: {
  artistId: string;
  discoveryEvidenceAssertionId: string;
  albumIds: string[];
}): Promise<DiscographyAcquisitionResponse> {
  const response = await invokeDiscography<DiscographyAcquisitionResponse>({
    artist_id: input.artistId,
    mode: "acquire",
    discovery_evidence_assertion_id: input.discoveryEvidenceAssertionId,
    album_ids: input.albumIds,
  });

  if (
    !response.ok ||
    response.artist?.id !== input.artistId ||
    response.discovery_evidence_assertion_id !== input.discoveryEvidenceAssertionId ||
    !response.evidence_assertion_id ||
    !response.provider_source_payload_fingerprint ||
    !Array.isArray(response.albums) ||
    !validIdSet(response.failed_album_ids) ||
    !validIdSet(response.requested_album_ids)
  ) {
    throw new Error("Invalid catalogue acquisition response.");
  }

  const accounted = [
    ...response.albums.map((album) => album.apple_music_id),
    ...response.failed_album_ids,
  ];

  if (
    !validIdSet(accounted) ||
    accounted.length !== input.albumIds.length ||
    response.requested_album_ids.length !== input.albumIds.length ||
    response.requested_album_ids.some((id) => !input.albumIds.includes(id)) ||
    accounted.some((id) => !input.albumIds.includes(id))
  ) {
    throw new Error("Incomplete catalogue acquisition response.");
  }

  return response;
}

export async function previewGovernedArtistDiscography(
  artistId: string,
  albumIds?: string[],
): Promise<DiscographyPreviewResponse> {
  const normalizedAlbumIds = albumIds
    ? [...new Set(
      albumIds
        .map((value) => String(value ?? "").trim())
        .filter(Boolean),
    )]
    : [];

  const response = await invokeDiscography<DiscographyPreviewResponse>({
    artist_id: artistId,
    mode: "preview",
    ...(normalizedAlbumIds.length > 0
      ? { album_ids: normalizedAlbumIds }
      : {}),
  });
  if (!response.ok) {
    throw new Error(response.detail ?? response.error ?? "Discography preview failed.");
  }
  if (!response.evidence_assertion_id || !response.provider_source_payload_fingerprint) {
    throw new Error("Discography preview did not return immutable evidence authority.");
  }
  return response;
}

export async function createGovernedDiscographyArtistShell(input: {
  currentArtistId: string;
  artistName: string;
}): Promise<DiscographyArtistShellResponse> {
  const response = await invokeDiscography<DiscographyArtistShellResponse>({
    artist_id: input.currentArtistId,
    mode: "create_artist_shell",
    artist_name: input.artistName,
    approved: true,
  });
  if (!response.ok || !response.artist) {
    throw new Error(response.detail ?? response.error ?? "Artist shell creation failed.");
  }
  return response;
}

export async function applyReviewedArtistDiscography(input: {
  artistId: string;
  evidenceAssertionId: string;
  selections: DiscographySelection[];
}): Promise<DiscographyApplyResponse> {
  const response = await invokeDiscography<DiscographyApplyResponse>({
    artist_id: input.artistId,
    mode: "apply",
    approved: true,
    evidence_assertion_id: input.evidenceAssertionId,
    selected_albums: input.selections,
  });
  if (!response.ok) {
    throw new Error(response.detail ?? response.error ?? "Discography apply failed.");
  }
  return response;
}
