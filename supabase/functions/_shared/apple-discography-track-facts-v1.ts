/** Shared projection of Apple catalogue track attributes for discography intake. */
export type AppleDiscographyTrackV1 = {
  apple_music_id: string;
  title: string;
  artist_name: string;
  duration_ms: number | null;
  track_number: number | null;
  disc_number: number | null;
  isrc: string | null;
  artwork_url: string | null;
  explicit: boolean;
  preview_url: string | null;
  genre_names: string[];
};

export function projectAppleDiscographyTrackV1(track: {
  id: string;
  attributes?: {
    name?: string; artistName?: string; durationInMillis?: number;
    trackNumber?: number; discNumber?: number; isrc?: string;
    artwork?: { url?: string }; contentRating?: string;
    previews?: Array<{ url?: string }>; genreNames?: string[];
  };
}): AppleDiscographyTrackV1 {
  const a = track.attributes ?? {};
  const number = (value: unknown) =>
    Number.isFinite(Number(value)) ? Number(value) : null;
  return {
    apple_music_id: track.id,
    title: String(a.name ?? "").trim(),
    artist_name: String(a.artistName ?? "").trim(),
    duration_ms: number(a.durationInMillis),
    track_number: number(a.trackNumber),
    disc_number: number(a.discNumber),
    isrc: String(a.isrc ?? "").trim().toUpperCase() || null,
    artwork_url: a.artwork?.url ? a.artwork.url.replace("{w}", "800").replace("{h}", "800") : null,
    explicit: String(a.contentRating ?? "") === "explicit",
    preview_url: String(a.previews?.[0]?.url ?? "").trim() || null,
    genre_names: [...new Set((a.genreNames ?? []).map(String).map(v => v.trim()).filter(Boolean))].sort(),
  };
}
