/** Shared Apple catalogue acquisition used by Admin and bounded MIZIZI inspection. */
const RELATIONSHIP_PAGE_LIMIT = 100;

type AppleTrack = {
  id: string;
  attributes?: {
    name?: string;
    artistName?: string;
    durationInMillis?: number;
    trackNumber?: number;
    discNumber?: number;
    isrc?: string;
    artwork?: { url?: string };
    contentRating?: string;
    previews?: Array<{ url?: string }>;
    genreNames?: string[];
  };
};

export type AppleAlbum = {
  id: string;
  attributes?: {
    name?: string;
    artistName?: string;
    artwork?: { url?: string };
    releaseDate?: string;
    trackCount?: number;
    isSingle?: boolean;
    isComplete?: boolean;
    upc?: string;
    genreNames?: string[];
    url?: string;
    recordLabel?: string;
  };
  relationships?: {
    tracks?: AppleRelationship<AppleTrack>;
    artists?: AppleRelationship<AppleArtist>;
  };
};

type AppleArtist = {
  id: string;
  attributes?: { name?: string; url?: string };
};

type AppleRelationship<T> = {
  data?: T[];
  next?: string;
};

export function appleContinuation(cursor: string, expectedPath: string): URL {
  const url = new URL(cursor, "https://api.music.apple.com");
  if (
    url.origin !== "https://api.music.apple.com" ||
    url.pathname !== expectedPath ||
    url.username || url.password || url.hash
  ) {
    throw new Error("Invalid Apple Music continuation.");
  }
  return url;
}

async function fetchCompleteRelationship<T extends { id: string }>(
  token: string,
  path: string,
  initial: AppleRelationship<T> | undefined,
  request: typeof fetch,
): Promise<T[]> {
  const rows: T[] = [];
  const seenIds = new Set<string>();
  const seenPages = new Set<string>();

  function addPage(page: AppleRelationship<T>) {
    if (!Array.isArray(page.data)) {
      throw new Error("Invalid Apple Music relationship.");
    }

    for (const row of page.data) {
      if (!row.id || seenIds.has(row.id)) {
        throw new Error("Invalid or duplicate relationship identity.");
      }
      seenIds.add(row.id);
      rows.push(row);
    }
  }

  let next: URL | null;

  if (initial && Array.isArray(initial.data)) {
    addPage(initial);
    next = initial.next
      ? appleContinuation(initial.next, path)
      : null;
  } else {
    next = appleContinuation(path, path);
  }

  while (next) {
    if (
      seenPages.size >= RELATIONSHIP_PAGE_LIMIT ||
      seenPages.has(next.href)
    ) {
      throw new Error("Apple Music relationship was not exhausted.");
    }
    seenPages.add(next.href);

    const response = await request(next, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: "error",
    });

    if (!response.ok) {
      throw new Error("Apple Music relationship retrieval failed.");
    }

    const page = await response.json() as AppleRelationship<T>;
    addPage(page);

    next = page.next
      ? appleContinuation(page.next, path)
      : null;
  }

  return rows;
}

export async function fetchAppleDiscographyAlbumV1(
  token: string,
  storefront: string,
  albumId: string,
  request: typeof fetch = fetch,
): Promise<AppleAlbum | null> {
  const path = `/v1/catalog/${storefront}/albums/${encodeURIComponent(albumId)}`;
  const url = `https://api.music.apple.com${path}?include=tracks,artists`;

  const response = await request(url, {
    headers: { Authorization: `Bearer ${token}` },
    redirect: "error",
  });

  if (!response.ok) return null;

  const payload = await response.json() as { data?: AppleAlbum[] };
  const album = payload.data?.[0];

  if (!album || album.id !== albumId || !album.attributes?.name?.trim()) {
    return null;
  }

  const initialArtists = album.relationships?.artists;
  const artistsWithAttributes = initialArtists?.data?.every(
    (artist) => Boolean(artist.attributes?.name?.trim()),
  ) ? initialArtists : undefined;

  const [tracks, artists] = await Promise.all([
    fetchCompleteRelationship<AppleTrack>(
      token, `${path}/tracks`, album.relationships?.tracks, request,
    ),
    fetchCompleteRelationship<AppleArtist>(
      token, `${path}/artists`, artistsWithAttributes, request,
    ),
  ]);

  const expectedTrackCount = album.attributes.trackCount;

  if (
    tracks.length === 0 ||
    tracks.some((track) => !track.attributes?.name?.trim()) ||
    artists.some((artist) => !artist.attributes?.name?.trim()) ||
    (expectedTrackCount !== undefined &&
      expectedTrackCount !== tracks.length)
  ) {
    return null;
  }

  album.relationships = {
    tracks: { data: tracks },
    artists: { data: artists },
  };

  return album;
}

