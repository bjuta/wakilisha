// Canonical Track route identity shared by public resolution and SEO enumeration.
// Pure functions: no database, HTTP or write authority.
export function slugify(text: string): string { return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-$/g, "").slice(0, 200); }

export function cleanPublicMusicSlug(storedSlugRaw: unknown, titleRaw: unknown, artistSlugRaw: unknown): string {
  const storedSlug = slugify(String(storedSlugRaw || ""));
  const titleSlug = slugify(String(titleRaw || ""));
  const artistSlug = slugify(String(artistSlugRaw || ""));

  if (!storedSlug && titleSlug) return titleSlug;
  if (!storedSlug || !titleSlug || !artistSlug) return storedSlug || titleSlug;
  if (storedSlug === titleSlug) return titleSlug;
  const titleThenArtist = `${titleSlug}-${artistSlug}`;
  const artistThenTitle = `${artistSlug}-${titleSlug}`;
  if (storedSlug === titleThenArtist || storedSlug.startsWith(`${titleThenArtist}-`)) return titleSlug;
  if (storedSlug === artistThenTitle || storedSlug.startsWith(`${artistThenTitle}-`)) return titleSlug;
  return storedSlug;
}

type MainArtist = { artistId: string; slug: string; isPrimary: boolean; creditOrder: number };
type TrackRow = { id: unknown; slug: unknown; title: unknown };
type CreditRow = { track_id: unknown; artist_id: unknown; artist_slug: unknown; artist_name_text?: unknown; is_primary: unknown; credit_order: unknown; status: unknown };
type RouteArtist = MainArtist & { name: string; semanticSlug: string };

export function comparePublicTrackArtists(a: MainArtist, b: MainArtist): number {
  return a.creditOrder - b.creditOrder || a.artistId.localeCompare(b.artistId);
}

export function isBoundPublicMainArtist(a: MainArtist): boolean {
  return Boolean(a.isPrimary && a.artistId && a.slug);
}

// Mirror the scoped public lookup, including alternate primary credits and
// legacy stored/semantic slug matches. The resolver currently reads at most
// 500 credit rows per artist; refuse to issue a route if it could truncate.
export function buildCanonicalTrackRoutes(tracks: TrackRow[], credits: CreditRow[]): Map<string, RouteArtist> {
  const tracksById = new Map(tracks.map(row => [String(row.id), row]));
  if (tracksById.size !== tracks.length) throw new Error("Duplicate Track source identity");
  const primaryCounts = new Map<string, number>();
  const lookup = new Map<string, Set<string>>();
  const selected = new Map<string, RouteArtist>();
  for (const row of credits) {
    if (row.status !== "active" || !row.is_primary) continue;
    const id = String(row.track_id || "");
    const slug = String(row.artist_slug || "");
    if (!slug) continue;
    primaryCounts.set(slug, (primaryCounts.get(slug) || 0) + 1);
    const track = tracksById.get(id);
    if (!track) continue;
    const semanticSlug = cleanPublicMusicSlug(track.slug, track.title, slug);
    const storedSlug = slugify(String(track.slug || ""));
    for (const acceptedSlug of new Set([semanticSlug, storedSlug])) {
      if (!acceptedSlug) continue;
      const key = `${slug}/${acceptedSlug}`;
      const ids = lookup.get(key) || new Set<string>();
      ids.add(id);
      lookup.set(key, ids);
    }
    const candidate = {artistId:String(row.artist_id || ""),slug,name:String(row.artist_name_text || slug),isPrimary:true,creditOrder:Number(row.credit_order || 0),semanticSlug};
    if (!isBoundPublicMainArtist(candidate)) continue;
    if (!Number.isFinite(candidate.creditOrder)) throw new Error("Invalid canonical Track credit order");
    const old = selected.get(id);
    if (old && comparePublicTrackArtists(candidate, old) === 0 && (old.slug !== candidate.slug || old.name !== candidate.name)) {
      throw new Error("Conflicting equal-ranked Track credit identity");
    }
    if (!old || comparePublicTrackArtists(candidate, old) < 0) selected.set(id, candidate);
  }
  for (const [id, artist] of selected) {
    if (artist.slug !== slugify(artist.slug) || !artist.semanticSlug) throw new Error("Invalid canonical Track route identity: " + id);
    if ((primaryCounts.get(artist.slug) || 0) > 500) throw new Error("Scoped Track resolver credit budget exceeded: " + artist.slug);
    const ids = lookup.get(`${artist.slug}/${artist.semanticSlug}`);
    if (!ids || ids.size !== 1 || !ids.has(id)) throw new Error("Ambiguous canonical Track lookup: " + artist.slug + "/" + artist.semanticSlug);
  }
  return selected;
}
