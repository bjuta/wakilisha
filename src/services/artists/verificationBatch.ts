// Artist identity only. Do not use for music work presentation.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ARTIST_VERIFICATION_BATCH_LIMIT = 100;
export const ARTIST_VERIFICATION_MAX_AGE_MS = 60_000;

export function artistVerificationKey(ids: readonly (string | null | undefined)[]): string {
  return [...new Set(ids.filter((id): id is string => typeof id === "string" && UUID.test(id)).map(id => id.toLowerCase()))].sort().join(",");
}

export async function readVerifiedArtistIds(
  key: string,
  request: (ids: string[], signal: AbortSignal) => Promise<unknown>,
  signal: AbortSignal,
): Promise<ReadonlySet<string>> {
  return readVerifiedArtistKeys(key ? key.split(",") : [], "artist_id", request, signal);
}

export function artistSlugVerificationKey(slugs: readonly (string | null | undefined)[]): string {
  const encoder = new TextEncoder();
  return JSON.stringify([...new Set(slugs.filter((slug): slug is string =>
    typeof slug === "string" && slug.length > 0 && !slug.includes("\u0000") && encoder.encode(slug).length <= 1024
  ))].sort());
}

export async function readVerifiedArtistSlugs(
  key: string,
  request: (slugs: string[], signal: AbortSignal) => Promise<unknown>,
  signal: AbortSignal,
): Promise<ReadonlySet<string>> {
  return readVerifiedArtistKeys(JSON.parse(key), "artist_slug", request, signal);
}

async function readVerifiedArtistKeys(
  ids: string[],
  field: "artist_id" | "artist_slug",
  request: (ids: string[], signal: AbortSignal) => Promise<unknown>,
  signal: AbortSignal,
): Promise<ReadonlySet<string>> {
  const verified = new Set<string>();
  for (let i = 0; i < ids.length; i += ARTIST_VERIFICATION_BATCH_LIMIT) {
    if (signal.aborted) throw new Error("Artist verification request cancelled");
    const batch = ids.slice(i, i + ARTIST_VERIFICATION_BATCH_LIMIT);
    const expected = new Set(batch);
    const rows = await request(batch, signal);
    if (signal.aborted || !Array.isArray(rows)) throw new Error("Invalid Artist verification response");
    const seen = new Set<string>();
    for (const row of rows) {
      if (!row || typeof row[field] !== "string" || typeof row.official !== "boolean" ||
          !expected.has(row[field]) || seen.has(row[field])) {
        throw new Error("Invalid Artist verification row");
      }
      seen.add(row[field]);
      if (row.official === true) verified.add(row[field]);
    }
  }
  return verified;
}
