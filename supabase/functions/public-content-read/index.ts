// ── Public Content Read Gateway v18 — public API, no JWT required ──
// v18: Published Article trust enrichment through the server-owned read contract
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { charts2SourceSetCoverage } from "../_shared/charts2-source-depth-policy.mjs";
import { releaseTypeLabelFromActiveTrackCount } from "../_shared/release-taxonomy.ts";
import { slugify, cleanPublicMusicSlug, comparePublicTrackArtists, isBoundPublicMainArtist } from "../_shared/public-music-route.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const ALLOWED_ORIGINS = [
  "https://wakilisha.africa",
  "https://www.wakilisha.africa",
  "https://staging.wakilisha.africa",
  "https://wakilisha.africa",
  "https://wakilisha.africa",
  "https://wakilisha.africa",
  "http://localhost:5173",
  "http://localhost:3000",
];

function getCorsHeaders(origin: string): Record<string, string> {
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, apikey",
    "Vary": "Origin",
  };
}

const securityHeaders = {
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-XSS-Protection": "1; mode=block",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(self)",
};

function fullHeaders(origin: string): Record<string, string> {
  return { ...getCorsHeaders(origin), ...securityHeaders, "Content-Type": "application/json", "Cache-Control": "no-cache, no-store, must-revalidate" };
}

const iso = () => new Date().toISOString();

function jsonResponse(data: unknown, origin: string, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: fullHeaders(origin) });
}

// ── Public admission: no database work before rate limiting ──
// These counters are local to one Edge isolate, not a globally distributed quota.
// The concurrent-request guard bounds this isolate's database work even if a
// client rotates its IP or the database is unavailable.
const RATE_LIMIT_MAX = 1000;
const RATE_LIMIT_WINDOW_SECONDS = 60;
const RATE_LIMIT_MAX_CLIENTS = 2048;
const MAX_IN_FLIGHT_PUBLIC_READS = 6;
const PUBLIC_DB_DEADLINE_MS = 12000;
const rateLimitBuckets = new Map<string, { count: number; resetAtMs: number }>();
let inFlightPublicReads = 0;

function checkRateLimit(key: string): { allowed: boolean; remaining: number; resetAt: string } {
  const now = Date.now();
  const clientKey = key.slice(0, 128);
  const previous = rateLimitBuckets.get(clientKey);
  const current = previous && previous.resetAtMs > now ? previous : { count: 0, resetAtMs: now + RATE_LIMIT_WINDOW_SECONDS * 1000 };
  const allowed = current.count < RATE_LIMIT_MAX;
  if (allowed) current.count += 1;
  if (!previous && rateLimitBuckets.size >= RATE_LIMIT_MAX_CLIENTS) {
    // Bound isolate memory under rotating client identifiers.
    const oldest = rateLimitBuckets.keys().next().value;
    if (oldest) rateLimitBuckets.delete(oldest);
  }
  rateLimitBuckets.set(clientKey, current);
  return {
    allowed,
    remaining: Math.max(0, RATE_LIMIT_MAX - current.count),
    resetAt: new Date(current.resetAtMs).toISOString(),
  };
}

// ── Utility functions ──
function formatDuration(ms: number | null | undefined): string {
  if (!ms || ms <= 0) return "";
  const totalSec = Math.round(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return min + ":" + String(sec).padStart(2, "0");
}

const MUSIC_ENTITY_SELECT = "id, slug, title, duration_ms, artwork_url, isrc, explicit, track_number, disc_number, release_id, metadata, status, preview_url";
const RELEASE_ENTITY_SELECT = "id, slug, title, release_date, release_type, artwork_url, label_id, metadata, status, description";
const PUBLIC_MUSIC_RELATIONSHIP_STATUSES = ["active", "needs_review", "draft"];

async function findTrackByScopedPublicSlug(
  supabase: ReturnType<typeof createClient>,
  artistSlugRaw: string | null,
  publicSlugRaw: string,
): Promise<{ track: any | null; matchCount: number }> {
  const artistSlug = slugify(String(artistSlugRaw || ""));
  const publicSlug = slugify(String(publicSlugRaw || ""));
  if (!artistSlug || !publicSlug) {
    return { track: null, matchCount: 0 };
  }

  const { data: links } = await supabase
    .from("registry_track_artists")
    .select("track_id, artist_slug, is_primary, credit_order, status")
    .eq("artist_slug", artistSlug)
    .eq("is_primary", true)
    .eq("status", "active")
    .order("is_primary", { ascending: false })
    .order("credit_order", { ascending: true })
    .limit(500);

  const trackIds = [...new Set((links ?? []).map((row: any) => String(row.track_id)).filter(Boolean))];
  if (trackIds.length === 0) {
    return { track: null, matchCount: 0 };
  }

  const { data: tracks } = await supabase
    .from("registry_tracks")
    .select(MUSIC_ENTITY_SELECT)
    .in("id", trackIds)
    .eq("status", "active");

  const matches = (tracks ?? []).filter((track: any) => {
    const registrySlug = slugify(String(track.slug || ""));
    const publicTrackSlug = cleanPublicMusicSlug(track.slug, track.title, artistSlug);
    return registrySlug === publicSlug || publicTrackSlug === publicSlug;
  });

  if (matches.length !== 1) {
    return { track: null, matchCount: matches.length };
  }

  return { track: matches[0], matchCount: 1 };
}

type PublicTrackProvenancePayload = {
  recordingContributions: unknown[];
  works: unknown[];
  provenanceReceipt: Record<string, unknown> | null;
};

function emptyPublicTrackProvenance(): PublicTrackProvenancePayload {
  return {
    recordingContributions: [],
    works: [],
    provenanceReceipt: null,
  };
}

async function loadPublicTrackProvenance(
  supabase: ReturnType<typeof createClient>,
  trackId: string,
): Promise<PublicTrackProvenancePayload> {
  const { data, error } = await supabase.rpc(
    "get_public_track_provenance_v1",
    { p_track_id: trackId },
  );

  if (error) {
    console.error(
      "Failed to load public Track provenance:",
      error.message,
    );
    return emptyPublicTrackProvenance();
  }

  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return emptyPublicTrackProvenance();
  }

  const payload = data as Record<string, unknown>;
  return {
    recordingContributions: Array.isArray(payload.recordingContributions)
      ? payload.recordingContributions
      : [],
    works: Array.isArray(payload.works)
      ? payload.works
      : [],
    provenanceReceipt:
      payload.provenanceReceipt &&
      typeof payload.provenanceReceipt === "object" &&
      !Array.isArray(payload.provenanceReceipt)
        ? payload.provenanceReceipt as Record<string, unknown>
        : null,
  };
}

async function findReleaseByScopedPublicSlug(
  supabase: ReturnType<typeof createClient>,
  artistSlugRaw: string | null,
  publicSlugRaw: string,
): Promise<any | null> {
  const artistSlug = slugify(String(artistSlugRaw || ""));
  const publicSlug = slugify(String(publicSlugRaw || ""));
  if (!artistSlug || !publicSlug) return null;

  const { data: links } = await supabase
    .from("registry_release_artists")
    .select("release_id, artist_slug, is_primary, credit_order, status")
    .eq("artist_slug", artistSlug)
    .eq("is_primary", true)
    .in("status", ["active"])
    .order("is_primary", { ascending: false })
    .order("credit_order", { ascending: true })
    .limit(500);

  const releaseIds = [...new Set((links ?? []).map((row: any) => String(row.release_id)).filter(Boolean))];
  if (releaseIds.length === 0) return null;

  const { data: releases } = await supabase
    .from("registry_releases")
    .select(RELEASE_ENTITY_SELECT)
    .in("id", releaseIds)
    .in("status", ["active", "draft"]);

  const matches = (releases ?? []).filter((release: any) => {
    const registrySlug = slugify(String(release.slug || ""));
    const publicReleaseSlug = cleanPublicMusicSlug(release.slug, release.title, artistSlug);
    return registrySlug === publicSlug || publicReleaseSlug === publicSlug;
  });

  return matches.sort((a: any, b: any) => {
    const aClean = cleanPublicMusicSlug(a.slug, a.title, artistSlug) === publicSlug ? 0 : 1;
    const bClean = cleanPublicMusicSlug(b.slug, b.title, artistSlug) === publicSlug ? 0 : 1;
    if (aClean !== bClean) return aClean - bClean;

    const aDate = new Date(String(a.release_date || "1900-01-01")).getTime();
    const bDate = new Date(String(b.release_date || "1900-01-01")).getTime();
    return bDate - aDate;
  })[0] ?? null;
}
function extractYear(dateStr: string): string { if (!dateStr) return ""; const cleaned = String(dateStr).trim(); if (cleaned.includes("-")) return cleaned.split("-")[0]; const spaceParts = cleaned.split(" "); const last = spaceParts[spaceParts.length - 1]; if (/^\d{4}$/.test(last)) return last; return cleaned; }
function releaseTypeLabel(type: string): string { const t = type.toLowerCase(); if (t === "album" || t === "studio album") return "studio album"; if (t === "ep" || t === "extended play") return "extended play"; if (t === "single") return "single"; if (t === "compilation" || t === "mixtape") return t; return t; }
function articleize(word: string): string { const first = word.charAt(0).toLowerCase(); if ("aeiou".includes(first)) return `an ${word}`; return `a ${word}`; }
function formatDateNicely(dateStr: string): string { if (!dateStr) return ""; try { const d = new Date(dateStr); if (isNaN(d.getTime())) return dateStr; return d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }); } catch { return dateStr; } }
function extractFirstImgSrc(html: string): string { const m = html.match(/<img[^>]+src="([^"]+)"/); return m ? m[1] : ""; }
function stripHtml(html: string): string { return String(html || "").replace(/<[^>]+>/g, "").replace(/&[^;]+;/g, "").trim(); }
function generateSmartExcerpt(html: string | null | undefined, maxChars = 280): string { if (!html) return ""; const withoutHeadings = html.replace(/<h[1-6][^>]*>[\s\S]*?<\/h[1-6]>/gi, " "); let plain = withoutHeadings.replace(/<[^>]*>/g, ""); plain = plain.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&#?\w+;/g, ""); plain = plain.replace(/\s+/g, " ").trim(); if (!plain) return ""; if (plain.length <= maxChars) return plain; const chopped = plain.slice(0, maxChars); const lastSpace = chopped.lastIndexOf(" "); if (lastSpace > maxChars * 0.6) return chopped.slice(0, lastSpace).replace(/[,\s]+$/, "") + "\u2026"; return chopped.replace(/[,\s]+$/, "") + "\u2026"; }
function resolveDek(article: Record<string, unknown>, maxChars = 280): string { const manualExcerpt = String(article.excerpt || "").trim(); if (manualExcerpt) return manualExcerpt; return generateSmartExcerpt(String(article.content_html || ""), maxChars); }
function parseCategoryNames(categories: any): string[] { if (!Array.isArray(categories)) return []; return categories.map((c: any) => { if (typeof c === "string") return c; if (c && typeof c === "object" && c.name) return String(c.name); return ""; }).filter(Boolean); }
function parseTagNames(tags: any): string[] { if (!Array.isArray(tags)) return []; return tags.map((t: any) => { if (typeof t === "string") return t; if (t && typeof t === "object" && t.name) return String(t.name); return ""; }).filter(Boolean); }
function normalizeTitleForDedup(title: string): string { return title.toLowerCase().replace(/[^a-z0-9]/g, "").trim(); }

function firstString(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

function readAppleMusicCatalogId(row: any): string | null {
  const meta = (row?.metadata || {}) as Record<string, any>;

  return firstString(
    row?.apple_music_id,
    row?.appleMusicId,
    row?.apple_music_catalog_id,
    row?.appleMusicCatalogId,
    row?.apple_music_provider_id,
    meta.apple_music_id,
    meta.appleMusicId,
    meta.apple_music_catalog_id,
    meta.appleMusicCatalogId,
    meta.apple_music_provider_id,
    meta.appleMusicProviderId,
    meta.apple_music_track_id,
    meta.appleMusicTrackId,
    meta.apple_music?.id,
    meta.apple_music?.catalog_id,
    meta.appleMusic?.id,
    meta.appleMusic?.catalogId,
    meta.providers?.apple_music?.id,
    meta.providers?.apple_music?.catalog_id,
    meta.provider_ids?.apple_music,
    meta.source_ids?.apple_music
  );
}

function normalizePath(raw: string): string { const withoutPrefix = raw.replace(/^(\/functions\/v1)?\/public-content-read/, ""); return withoutPrefix.replace(/\/$/, "") || "/"; }

type PublicVideoProviderSource = {
  sourceId: string;
  providerKey: string;
  providerObjectId: string;
  canonicalUrl: string;
};

function extractYouTubeProviderObjectIds(raw: string): string[] {
  const ids = new Set<string>();
  const patterns = [
    /youtube\.com\/watch\?(?:[^#"'< >]*&)?v=([A-Za-z0-9_-]{11})/gi,
    /youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{11})/gi,
    /youtube\.com\/shorts\/([A-Za-z0-9_-]{11})/gi,
    /youtu\.be\/([A-Za-z0-9_-]{11})/gi,
  ];

  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(raw)) !== null) {
      if (match[1]) ids.add(match[1]);
    }
  }

  if (/^[A-Za-z0-9_-]{11}$/.test(raw.trim())) {
    ids.add(raw.trim());
  }

  return [...ids];
}

async function resolveVideoProviderSources(
  supabase: ReturnType<typeof createClient>,
  providerKey: string,
  providerObjectIds: string[],
): Promise<PublicVideoProviderSource[]> {
  const uniqueIds = [...new Set(providerObjectIds.filter(Boolean))];
  if (uniqueIds.length === 0) return [];

  const { data, error } = await supabase.rpc(
    "resolve_video_provider_sources_for_service",
    {
      p_provider_key: providerKey,
      p_provider_object_ids: uniqueIds,
    },
  );

  if (error) {
    console.error(
      "Failed to resolve canonical Video provider sources:",
      error.message,
    );
    return [];
  }

  return (data ?? []).flatMap((row: any) => {
    const sourceId = String(row.source_id || "").trim();
    const resolvedProviderKey = String(row.provider_key || "").trim();
    const providerObjectId = String(row.provider_object_id || "").trim();
    const canonicalUrl = String(row.canonical_url || "").trim();

    if (
      !sourceId ||
      !resolvedProviderKey ||
      !providerObjectId ||
      !canonicalUrl
    ) {
      return [];
    }

    return [{
      sourceId,
      providerKey: resolvedProviderKey,
      providerObjectId,
      canonicalUrl,
    }];
  });
}


const WP_AUTHOR_MAP: Record<string, string> = { "1": "Wakilisha Staff", "37": "Muiruri Beautah", "38": "Shalom Kendi Mbae", "39": "Michael Mburu", "40": "Kambura Matiri", "41": "Kiuta Faith", "42": "gatwiri_c", "43": "Mary Gathoni", "44": "Timothy Muiruri", "47": "Sarah Wambi", "48": "Frank Njugi", "52": "Victor Muia", "54": "Hafare Segelan", "179": "Wangari Karume" };
function resolveAuthor(article: Record<string, unknown>): string { const storedAuthor = String(article.author || "").trim(); if (storedAuthor && storedAuthor !== "Wakilisha") return storedAuthor; const rawMeta = (article.raw_meta || {}) as Record<string, unknown>; const wpAuthorId = rawMeta.post_author ? String(rawMeta.post_author) : ""; if (wpAuthorId && WP_AUTHOR_MAP[wpAuthorId]) return WP_AUTHOR_MAP[wpAuthorId]; return "Wakilisha Staff"; }
function authorSlugFromName(name: string): string { return name.trim().toLowerCase().replace(/[\s_-]+/g, "-").replace(/[^a-z0-9-]/g, ""); }

type ArticleAuthorPathMap = Map<string, string>;

async function loadPublicArticleAuthorPathMap(
  supabase: ReturnType<typeof createClient>,
  articleSlug?: string | null,
): Promise<ArticleAuthorPathMap> {
  const { data, error } = await supabase.rpc(
    "list_public_article_author_paths",
    {
      p_article_slug: articleSlug || null,
    },
  );

  if (error) {
    console.error(
      "Failed to load public Article author Person paths:",
      error.message,
    );
    return new Map();
  }

  // Use the publication snapshot slug as the Article presentation join key.
  // Snapshot UUIDs are publication-snapshot identity, not wk_articles identity.
  return new Map(
    (data ?? []).flatMap((row: any) => {
      const articleSlug = String(row.article_slug || "").trim();
      const canonicalPath = String(
        row.author_person_path || "",
      ).trim();

      return articleSlug && canonicalPath
        ? [[articleSlug, canonicalPath] as const]
        : [];
    }),
  );
}

type ArticleAuthorOrganizationPathMap = Map<string, string>;

async function loadPublicArticleAuthorOrganizationPathMap(
  supabase: ReturnType<typeof createClient>,
  articleSlug?: string | null,
): Promise<ArticleAuthorOrganizationPathMap> {
  const { data, error } = await supabase.rpc(
    "list_public_article_author_organization_paths",
    {
      p_article_slug: articleSlug || null,
    },
  );

  if (error) {
    console.error(
      "Failed to load public Article author Organization paths:",
      error.message,
    );
    return new Map();
  }

  return new Map(
    (data ?? []).flatMap((row: any) => {
      const articleSlug = String(
        row.article_slug || "",
      ).trim();
      const canonicalPath = String(
        row.author_organization_path || "",
      ).trim();

      return articleSlug && canonicalPath
        ? [[articleSlug, canonicalPath] as const]
        : [];
    }),
  );
}

function buildArticleResponse(
  a: any,
  authorPaths: ArticleAuthorPathMap = new Map(),
) {
  const catNames = parseCategoryNames(a.categories);
  const section = catNames.length > 0 ? catNames[0] : "Music";
  const contentText = stripHtml(String(a.content_html || ""));
  const tagNames = parseTagNames(a.tags);
  const dek = resolveDek(a, 280);
  let heroUrl = String(a.hero_image_url || "");
  if (!heroUrl && a.content_html) {
    heroUrl = extractFirstImgSrc(String(a.content_html));
  }
  const authorName = resolveAuthor(a);

  return {
    id: String(a.id),
    slug: String(a.slug),
    title: String(a.title),
    section,
    dek,
    author: authorName,
    authorPersonPath:
      authorPaths.get(String(a.slug)) || null,
    date: a.published_at
      ? String(a.published_at).split("T")[0]
      : "",
    readingTime: Math.max(
      1,
      Math.ceil(contentText.length / 1500),
    ),
    heroUrl,
    tags: tagNames,
  };
}

function buildArticleIdentityResponse(
  article: any,
  authorPaths: ArticleAuthorPathMap = new Map(),
  authorOrganizationPaths: ArticleAuthorOrganizationPathMap = new Map(),
) {
  return {
    ...buildArticleResponse(article, authorPaths),
    authorOrganizationPath:
      authorOrganizationPaths.get(String(article.slug)) || null,
  };
}

type PublicArticleTrust = {
  sources: unknown[];
  credits: unknown[];
};

function emptyPublicArticleTrust(): PublicArticleTrust {
  return { sources: [], credits: [] };
}

function normalizePublicArticleTrust(value: unknown): PublicArticleTrust {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return emptyPublicArticleTrust();
  }

  const row = value as Record<string, unknown>;
  return {
    sources: Array.isArray(row.sources) ? row.sources : [],
    credits: Array.isArray(row.credits) ? row.credits : [],
  };
}

type ReleaseEntry = { slug: string; title: string; releaseType: string; year: string; releaseDate: string; trackCount: number; artworkUrl: string; labelName?: string; genres?: string[]; tracks: Array<{ id?: string; slug?: string; artistSlug?: string; title: string; duration: string; previewUrl?: string }> };
interface TrackOut { id?: string; slug?: string; artistSlug?: string; title: string; duration: string; artists?: string; previewUrl?: string; }
interface ReleaseOut { slug: string; title: string; releaseType: string; year: string; releaseDate: string; trackCount: number; artworkUrl: string; artist?: string; labelName?: string; genres?: string[]; tracks: TrackOut[]; }

async function getArtistDiscography(supabase: ReturnType<typeof createClient>, artistId: string, artistName: string, artistSlug: string, metadataAlbums: any[], metadataEps: any[]): Promise<ReleaseEntry[]> {
  const releases: ReleaseEntry[] = []; const seenTitles = new Set<string>();
  const { data: releaseArtistRows } = await supabase.from("registry_release_artists").select("release_id, is_primary, role").eq("artist_id", artistId).eq("status", "active").order("credit_order", { ascending: true });
  if (releaseArtistRows && releaseArtistRows.length > 0) {
    const releaseIds = [...new Set(releaseArtistRows.map((r: any) => String(r.release_id)))];
    const { data: relRows } = await supabase.from("registry_releases").select("id, slug, title, release_type, release_date, artwork_url, label_id, metadata").in("id", releaseIds).in("status", ["active", "draft"]).order("release_date", { ascending: false });
    if (relRows && relRows.length > 0) {
      const { data: releaseTracks } = await supabase.from("registry_release_tracks").select("release_id, track_id, track_number").in("release_id", releaseIds).eq("status", "active").order("track_number", { ascending: true });
      const tracksByRelease = new Map<string, Array<{ track_id: string; track_number: number }>>();
      for (const rt of (releaseTracks ?? [])) { const rid = String(rt.release_id); if (!tracksByRelease.has(rid)) tracksByRelease.set(rid, []); tracksByRelease.get(rid)!.push({ track_id: String(rt.track_id), track_number: Number(rt.track_number || 0) }); }
      const trackIds = (releaseTracks ?? []).map((rt: any) => String(rt.track_id));
      const { data: trackRows } = trackIds.length > 0 ? await supabase.from("registry_tracks").select("id, slug, title, duration_ms, preview_url").in("id", trackIds) : { data: [] };
      const { data: trackArtistRows } = trackIds.length > 0
        ? await supabase
            .from("registry_track_artists")
            .select("track_id, artist_slug, is_primary, credit_order")
            .in("track_id", trackIds)
            .eq("status", "active")
            .order("credit_order", { ascending: true })
        : { data: [] };
      const primaryArtistSlugByTrack = new Map<string, string>();
      for (const credit of trackArtistRows ?? []) {
        const trackId = String(credit.track_id || "");
        const creditArtistSlug = String(credit.artist_slug || "");
        if (!trackId || !creditArtistSlug) continue;
        if (credit.is_primary || !primaryArtistSlugByTrack.has(trackId)) {
          primaryArtistSlugByTrack.set(trackId, creditArtistSlug);
        }
      }
      const trackById = new Map((trackRows ?? []).map((t: any) => [String(t.id), t]));
      const labelIds = [...new Set((relRows ?? []).map((r: any) => r.label_id).filter(Boolean).map(String))];
      const { data: labels } = labelIds.length > 0 ? await supabase.from("registry_labels").select("id, name").in("id", [...new Set(labelIds)]) : { data: [] };
      const labelById = new Map((labels ?? []).map((l: any) => [String(l.id), String(l.name)]));
      for (const r of relRows as any[]) {
        const releaseTrackList = tracksByRelease.get(String(r.id)) ?? [];
        const tracks = releaseTrackList.sort((a, b) => (a.track_number || 0) - (b.track_number || 0)).map((rt) => { const t = trackById.get(rt.track_id); if (!t) return null; const dms = Number(t.duration_ms || 0); const minutes = Math.floor(dms / 60000); const seconds = Math.floor((dms % 60000) / 1000); return { id: String(t.id), slug: String(t.slug || ""), artistSlug: primaryArtistSlugByTrack.get(String(t.id)) || artistSlug, title: String(t.title || ""), duration: dms > 0 ? `${minutes}:${String(seconds).padStart(2, "0")}` : "", previewUrl: t.preview_url || undefined }; }).filter(Boolean) as Array<{ title: string; duration: string; previewUrl?: string }>;
        const trackCount = tracks.length || releaseTrackList.length;
        const releaseMeta = (r.metadata || {}) as Record<string, unknown>;
        const labelName = r.label_id ? (labelById.get(String(r.label_id)) || String(releaseMeta.record_label || "") || "Independent") : (String(releaseMeta.record_label || "") || "Independent");
        const genres = Array.isArray(releaseMeta.genre_names) ? (releaseMeta.genre_names as string[]).map(String) : [];
        seenTitles.add(normalizeTitleForDedup(String(r.title)));
        releases.push({ slug: String(r.slug), title: String(r.title), releaseType: releaseTypeLabelFromActiveTrackCount(trackCount) || "Release", year: r.release_date ? String(r.release_date).split("-")[0] : "", releaseDate: r.release_date || "", trackCount, artworkUrl: String(r.artwork_url || ""), labelName, genres, tracks });
      }
    }
  }
  for (const al of metadataAlbums) { const title = String(al.title || ""); if (!title) continue; const trackCount = Number(al.track_count || al.trackCount || 0); if (trackCount === 0) continue; const key = normalizeTitleForDedup(title); if (seenTitles.has(key)) continue; seenTitles.add(key); releases.push({ slug: slugify(title), title, releaseType: releaseTypeLabelFromActiveTrackCount(trackCount) || "Release", year: extractYear(String(al.release_date || al.year || "")), releaseDate: String(al.release_date || al.year || ""), trackCount, artworkUrl: String(al.image || al.artwork || al.artworkUrl || al.artwork_url || ""), tracks: Array.isArray(al.tracks) ? al.tracks.map((tr: any) => ({ title: String(tr.title || ""), duration: String(tr.duration || "") })) : [] }); }
  for (const ep of metadataEps) { const title = String(ep.title || ""); if (!title) continue; const trackCount = Number(ep.track_count || ep.trackCount || 0); if (trackCount === 0) continue; const key = normalizeTitleForDedup(title); if (seenTitles.has(key)) continue; seenTitles.add(key); releases.push({ slug: slugify(title), title, releaseType: releaseTypeLabelFromActiveTrackCount(trackCount) || "Release", year: extractYear(String(ep.release_date || ep.year || "")), releaseDate: String(ep.release_date || ep.year || ""), trackCount, artworkUrl: String(ep.image || ep.artwork || ep.artworkUrl || ep.artwork_url || ""), tracks: Array.isArray(ep.tracks) ? ep.tracks.map((tr: any) => ({ title: String(tr.title || ""), duration: String(tr.duration || "") })) : [] }); }
  return releases;
}

async function getTopSongsFromPresentationAuthority(
  supabase: ReturnType<typeof createClient>,
  artistSlug: string,
): Promise<Array<{
  id: string;
  slug: string;
  artistSlug: string;
  title: string;
  artists: string;
  image: string;
  duration: string;
  songUrl: string;
}>> {
  const { data, error } = await supabase.rpc(
    "get_artist_top_songs_v1",
    {
      p_artist_id: null,
      p_artist_slug: artistSlug,
    },
  );

  if (error || !data || typeof data !== "object") return [];

  const payload = data as Record<string, any>;
  const rows = Array.isArray(payload.tracks) ? payload.tracks : [];
  const trackIds = rows
    .map((row: Record<string, any>) => String(row.trackId || ""))
    .filter(Boolean);

  const { data: pageMainArtistRows } = trackIds.length > 0
    ? await supabase
        .from("registry_track_artists")
        .select("track_id, artist_slug, is_primary, credit_order, status")
        .in("track_id", trackIds)
        .eq("artist_slug", artistSlug)
        .eq("is_primary", true)
        .eq("status", "active")
    : { data: [] };

  const pageMainArtistTrackIds = new Set(
    (pageMainArtistRows ?? [])
      .map((row: any) => String(row.track_id || ""))
      .filter(Boolean),
  );

  return rows
    .map((row: Record<string, any>) => {
      const durationMs = Number(row.durationMs || 0);
      const minutes = Math.floor(durationMs / 60000);
      const seconds = Math.floor((durationMs % 60000) / 1000);
      const trackId = String(row.trackId || "");
      const routeArtistSlug = pageMainArtistTrackIds.has(trackId)
        ? artistSlug
        : String(row.primaryArtistSlug || "");

      return {
        id: trackId,
        slug: String(row.trackSlug || ""),
        artistSlug: routeArtistSlug,
        title: String(row.title || ""),
        artists: String(row.artistNames || ""),
        image: String(row.artworkUrl || ""),
        duration: durationMs > 0 ? `${minutes}:${String(seconds).padStart(2, "0")}` : "",
        songUrl: String(row.previewUrl || ""),
      };
    })
    .filter((row) => row.id && row.slug && row.title && row.artistSlug);
}

async function getArtistPublicTracksFromCredits(
  supabase: ReturnType<typeof createClient>,
  artistSlug: string,
): Promise<{
  trackCount: number;
  topSongs: Array<{
    id: string;
    slug: string;
    artistSlug: string;
    title: string;
    artists: string;
    image: string;
    duration: string;
    songUrl: string;
  }>;
}> {
  const { data: pageArtistCredits } = await supabase
    .from("registry_track_artists")
    .select("track_id, artist_slug, artist_name_text, is_primary, is_featured, credit_order, status")
    .eq("artist_slug", artistSlug)
    .eq("status", "active")
    .order("is_primary", { ascending: false })
    .order("credit_order", { ascending: true })
    .limit(500);

  const trackIds = [
    ...new Set(
      (pageArtistCredits ?? [])
        .map((row: any) => String(row.track_id || ""))
        .filter(Boolean),
    ),
  ];

  if (trackIds.length === 0) {
    return { trackCount: 0, topSongs: [] };
  }

  const { data: trackRows } = await supabase
    .from("registry_tracks")
    .select("id, slug, title, duration_ms, artwork_url, preview_url, updated_at, status")
    .in("id", trackIds)
    .eq("status", "active")
    .order("updated_at", { ascending: false });

  if (!trackRows || trackRows.length === 0) {
    return { trackCount: 0, topSongs: [] };
  }

  const publicTrackIds = trackRows.map((track: any) => String(track.id));
  const { data: allCredits } = await supabase
    .from("registry_track_artists")
    .select("track_id, artist_id, artist_slug, artist_name_text, is_primary, is_featured, credit_order, status")
    .in("track_id", publicTrackIds)
    .eq("status", "active")
    .order("credit_order", { ascending: true });

  const creditsByTrack = new Map<string, any[]>();

  for (const credit of (allCredits ?? [])) {
    const trackId = String(credit.track_id || "");
    if (!trackId) continue;
    if (!creditsByTrack.has(trackId)) creditsByTrack.set(trackId, []);
    creditsByTrack.get(trackId)!.push(credit);
  }

  const topSongs = trackRows.flatMap((track: any) => {
    const trackId = String(track.id);
    const credits = (creditsByTrack.get(trackId) ?? [])
      .slice()
      .sort(
        (left, right) =>
          Number(left.credit_order || 0)
          - Number(right.credit_order || 0),
      );

    const mainArtists = credits.filter(
      (credit: any) =>
        Boolean(credit.is_primary)
        && String(credit.artist_slug || "").trim(),
    );

    if (mainArtists.length === 0) return [];

    const sequenceOneMainArtist = mainArtists[0];
    const pageMainArtist = mainArtists.find(
      (credit: any) =>
        String(credit.artist_slug || "") === artistSlug,
    );
    const routeArtist = pageMainArtist ?? sequenceOneMainArtist;

    const mainNames = mainArtists
      .map((credit: any) =>
        String(
          credit.artist_name_text
          || credit.artist_slug
          || "",
        ).trim()
      )
      .filter(Boolean);

    const featuredNames = credits
      .filter((credit: any) => !credit.is_primary)
      .map((credit: any) =>
        String(
          credit.artist_name_text
          || credit.artist_slug
          || "",
        ).trim()
      )
      .filter(Boolean);

    const artistDisplay =
      mainNames.join(", ")
      + (
        featuredNames.length > 0
          ? ` (feat. ${featuredNames.join(", ")})`
          : ""
      );

    const durationMs = Number(track.duration_ms || 0);
    const duration =
      durationMs > 0
        ? `${Math.floor(durationMs / 60000)}:${String(
            Math.floor((durationMs % 60000) / 1000),
          ).padStart(2, "0")}`
        : "";

    return [{
      id: trackId,
      slug: cleanPublicMusicSlug(
        track.slug,
        track.title,
        sequenceOneMainArtist.artist_slug,
      ),
      artistSlug: String(routeArtist.artist_slug),
      title: String(track.title || ""),
      artists: artistDisplay,
      image: String(track.artwork_url || ""),
      duration,
      songUrl: String(track.preview_url || ""),
    }];
  }).slice(0, 10);

  return {
    trackCount: trackRows.length,
    topSongs,
  };
}

function buildProgramSummary(p: any) { return { id: String(p.id), publicSlug: String(p.public_slug), publicLabel: String(p.public_label), shortLabel: String(p.public_label), sourceFamilySlug: String(p.source_family_slug || p.public_slug), seriesSlug: String(p.series_slug || ""), seriesLabel: String(p.series_slug || ""), marketSlug: String(p.market_slug || ""), marketLabel: String(p.market_slug || ""), periodType: String(p.default_period_type || "weekly"), methodologyVersion: String(p.default_methodology_version || "legacy-import-v1"), eligibilityRulesVersion: "legacy-import-v1" }; }
// This gateway uses service-role reads, so RLS alone cannot hide withdrawn charts.
// The Entries table has no FK to Editions. Scope every public Entry query by
// currently published Edition IDs rather than assuming a relational join.
async function loadPublishedChartEditionIds(db: ReturnType<typeof createClient>): Promise<string[]> {
  const ids: string[] = [];
  const pageSize = 500;
  for (let offset = 0; offset < 10000; offset += pageSize) {
    const { data, error } = await db.from("wk_chart_editions_v2")
      .select("id").eq("status", "published")
      .order("id", { ascending: true }).range(offset, offset + pageSize - 1);
    if (error) throw new Error("Public Chart publication state unavailable");
    ids.push(...(data ?? []).map((row: any) => String(row.id)));
    if ((data?.length ?? 0) < pageSize) return ids;
  }
  throw new Error("Public Chart published Edition inventory exceeds read limit");
}

function isGovernedRecordingEdition(e: any) {
  return e.program_id === "top100" && String(e.id || "").startsWith("charts2-recording-");
}
function publicEditionSlug(e: any) {
  return isGovernedRecordingEdition(e) ? String(e.edition_date) : String(e.edition_slug);
}
function publicEditionLabel(e: any) {
  return isGovernedRecordingEdition(e) ? "Kenya Top 100" : String(e.edition_label || "");
}
function buildEditionSummary(e: any) {
  return { id: publicEditionSlug(e), slug: publicEditionSlug(e), label: publicEditionLabel(e), date: String(e.edition_date), periodStart: e.period_start || null, periodEnd: e.period_end || null, entryCount: e.entry_count || 0,
    ...(isGovernedRecordingEdition(e) ? {methodologyVersion:e.methodology_version,scoringPolicyVersion:e.scoring_policy_version,eligibilityRulesVersion:e.eligibility_policy_version} : {}) };
}
function buildEntryItem(e: any) {
  const artistName = String(e.artist_name || "");
  const publicArtistSlugs = Array.isArray(e.__publicArtistSlugs)
    ? e.__publicArtistSlugs.map((slug: string) => String(slug)).filter(Boolean)
    : [];

  const publicArtistNames = Array.isArray(e.__publicArtistNames)
    ? e.__publicArtistNames.map((name: string) => String(name)).filter(Boolean)
    : artistName.split(",").map((part: string) => part.trim()).filter(Boolean);

  return {
    id: String(e.id),
    rank: Number(e.rank || 0),
    previousRank: e.previous_rank != null ? Number(e.previous_rank) : null,
    movement: String(e.movement || "same"),
    trackSlug: String(e.track_slug || ""),
    trackTitle: String(e.track_title || ""),
    canonicalTrackId: e.canonical_track_id ? String(e.canonical_track_id) : null,
    artistNames: publicArtistNames,
    artistSlugs: publicArtistSlugs,
    artworkUrl: e.artwork_url || null,
    score: e.total_score != null ? Number(e.total_score) : null,
    sourceEntryId: String(e.id),
  };
}

async function resolvePublicChartEntryArtists(
  supabase: any,
  entries: any[],
): Promise<any[]> {
  const sourceEntries = entries ?? [];
  if (sourceEntries.length === 0) return sourceEntries;

  const directTrackIds = sourceEntries
    .map((entry: any) => String(entry.canonical_track_id || "").trim())
    .filter(Boolean);

  const allTrackIds = Array.from(new Set(directTrackIds));

  const { data: trackArtistRows } = allTrackIds.length > 0
    ? await supabase
        .from("registry_track_artists")
        .select("track_id, artist_slug, artist_name_text, is_primary, is_featured, credit_order, role, status")
        .in("track_id", allTrackIds)
        .eq("status", "active")
        .order("credit_order", { ascending: true })
    : { data: [] };

  const artistsByTrackId = new Map<string, any[]>();

  for (const row of (trackArtistRows ?? [])) {
    const trackId = String(row.track_id);
    if (!artistsByTrackId.has(trackId)) artistsByTrackId.set(trackId, []);
    artistsByTrackId.get(trackId)!.push(row);
  }

  const relationshipSlugs = Array.from(new Set(
    (trackArtistRows ?? [])
      .map((row: any) => String(row.artist_slug || "").trim())
      .map((value: string) => slugify(value))
      .filter(Boolean),
  ));

  const { data: activeArtists } = relationshipSlugs.length > 0
    ? await supabase
        .from("registry_artists")
        .select("id, slug, display_name, status")
        .in("slug", relationshipSlugs)
        .eq("status", "active")
    : { data: [] };

  const activeBySlug = new Map(
    (activeArtists ?? []).map((artist: any) => [
      String(artist.slug),
      {
        slug: String(artist.slug),
        name: String(artist.display_name || artist.slug),
      },
    ])
  );

  const { data: aliasRows } = relationshipSlugs.length > 0
    ? await supabase
        .from("registry_artist_aliases")
        .select("alias_slug, alias_display_name, canonical_artist_id, status")
        .in("alias_slug", relationshipSlugs)
        .eq("status", "active")
    : { data: [] };

  const canonicalIds = Array.from(new Set(
    (aliasRows ?? [])
      .map((alias: any) => String(alias.canonical_artist_id || ""))
      .filter(Boolean)
  ));

  const { data: canonicalArtists } = canonicalIds.length > 0
    ? await supabase
        .from("registry_artists")
        .select("id, slug, display_name, status")
        .in("id", canonicalIds)
        .eq("status", "active")
    : { data: [] };

  const canonicalById = new Map(
    (canonicalArtists ?? []).map((artist: any) => [
      String(artist.id),
      {
        slug: String(artist.slug),
        name: String(artist.display_name || artist.slug),
      },
    ])
  );

  const aliasBySlug = new Map(
    (aliasRows ?? []).flatMap((alias: any) => {
      const canonical = canonicalById.get(String(alias.canonical_artist_id || ""));
      if (!canonical?.slug) return [];
      return [[
        String(alias.alias_slug),
        {
          slug: canonical.slug,
          name: String(alias.alias_display_name || canonical.name || canonical.slug),
        },
      ]];
    })
  );

  function resolveArtist(
    sourceSlug: string,
    displayName: string,
  ): { slug: string; name: string } | null {
    const cleanSlug = slugify(sourceSlug);
    const resolved = activeBySlug.get(cleanSlug) ?? aliasBySlug.get(cleanSlug);
    if (!resolved?.slug) return null;

    return {
      slug: resolved.slug,
      name: displayName || resolved.name,
    };
  }

  return sourceEntries.map((entry: any) => {
    const entryTrackId = String(entry.canonical_track_id || "").trim();
    const trackArtists = entryTrackId
      ? artistsByTrackId.get(entryTrackId) ?? []
      : [];

    const publicArtistSlugs: string[] = [];
    const publicArtistNames: string[] = [];

    for (const artistRow of trackArtists) {
      const displayName = String(artistRow.artist_name_text || "").trim();
      const sourceSlug = String(artistRow.artist_slug || "").trim();
      const resolved = resolveArtist(sourceSlug, displayName);

      if (!resolved?.slug || publicArtistSlugs.includes(resolved.slug)) {
        continue;
      }

      publicArtistSlugs.push(resolved.slug);
      publicArtistNames.push(displayName || resolved.name);
    }

    const fallbackDisplayNames = String(entry.artist_name || "")
      .split(",")
      .map((part: string) => part.trim())
      .filter(Boolean);

    return {
      ...entry,
      __publicArtistSlugs: publicArtistSlugs,
      __publicArtistNames:
        publicArtistNames.length > 0
          ? publicArtistNames
          : fallbackDisplayNames,
    };
  });
}

function extractLabelAndGenres(releaseRow: Record<string, unknown>, labelById: Map<string, string>): { labelName: string; genres: string[] } {
  const releaseMeta = (releaseRow.metadata || {}) as Record<string, unknown>;
  const labelName = releaseRow.label_id ? (labelById.get(String(releaseRow.label_id)) || String(releaseMeta.record_label || "") || "Independent") : (String(releaseMeta.record_label || "") || "Independent");
  const genres = Array.isArray(releaseMeta.genre_names) ? (releaseMeta.genre_names as string[]).map(String) : [];
  return { labelName, genres };
}

function addToSetMap(map: Map<string, Set<string>>, key: string, value: string) {
  if (!key || !value) return;
  const set = map.get(key) || new Set<string>();
  set.add(value);
  map.set(key, set);
}

async function fetchAllRows(
  queryFactory: (from: number, to: number) => any,
  pageSize = 1000
): Promise<any[]> {
  const rows: any[] = [];

  for (let from = 0; ; from += pageSize) {
    const to = from + pageSize - 1;
    const { data, error } = await queryFactory(from, to);

    if (error) {
      console.warn(`Public content read paginated lookup failed: ${error.message}`);
      break;
    }

    const page = data ?? [];
    rows.push(...page);

    if (page.length < pageSize) break;
  }

  return rows;
}


async function fetchCuratedArtistGenresByArtistId(
  supabase: ReturnType<typeof createClient>,
  artistIdsRaw: string[],
): Promise<Map<string, string[]>> {
  const artistIds = [...new Set((artistIdsRaw || []).map(String).filter(Boolean))];
  const genresByArtistId = new Map<string, string[]>();

  for (const artistId of artistIds) {
    genresByArtistId.set(artistId, []);
  }

  if (artistIds.length === 0) return genresByArtistId;

  const artistIdSet = new Set(artistIds);
  const queryAllActiveRows = artistIds.length > 50;

  const relationshipRows = await fetchAllRows((from, to) => {
    let query = supabase
      .from("registry_artist_genres")
      .select("artist_id, genre_id, raw_genre_name, genre_role, sort_order, status")
      .eq("status", "active")
      .range(from, to);

    if (!queryAllActiveRows) {
      query = query.in("artist_id", artistIds);
    }

    return query;
  });

  const filteredRows = relationshipRows.filter((row: any) =>
    artistIdSet.has(String(row.artist_id || ""))
  );

  const genreIds = [...new Set(
    filteredRows
      .map((row: any) => String(row.genre_id || ""))
      .filter(Boolean)
  )];

  if (genreIds.length === 0) return genresByArtistId;

  const { data: genreRows } = await supabase
    .from("registry_genres")
    .select("id, slug, name, status")
    .in("id", genreIds)
    .eq("status", "active");

  const genreNameById = new Map(
    (genreRows ?? []).map((genre: any) => [
      String(genre.id),
      String(genre.name || genre.slug || "").trim(),
    ])
  );

  const roleRank: Record<string, number> = {
    primary: 0,
    secondary: 1,
    influence: 2,
    legacy: 3,
  };

  const sortedRows = filteredRows.sort((a: any, b: any) => {
    const aRole = roleRank[String(a.genre_role || "secondary")] ?? 99;
    const bRole = roleRank[String(b.genre_role || "secondary")] ?? 99;
    if (aRole !== bRole) return aRole - bRole;

    const aSort = Number(a.sort_order ?? 100);
    const bSort = Number(b.sort_order ?? 100);
    if (aSort !== bSort) return aSort - bSort;

    return String(a.raw_genre_name || "").localeCompare(String(b.raw_genre_name || ""));
  });

  for (const row of sortedRows) {
    const artistId = String(row.artist_id || "");
    const genreId = String(row.genre_id || "");
    const genreName = genreNameById.get(genreId) || String(row.raw_genre_name || "").trim();

    if (!artistId || !genreName) continue;

    const current = genresByArtistId.get(artistId) || [];
    if (!current.includes(genreName)) current.push(genreName);
    genresByArtistId.set(artistId, current);
  }

  return genresByArtistId;
}



async function fetchLabelMapForReleases(supabase: ReturnType<typeof createClient>, releases: Array<{ label_id?: string | null }>): Promise<Map<string, string>> {
  const labelIds = [...new Set(releases.map((r) => r.label_id).filter(Boolean).map(String))];
  if (!labelIds.length) return new Map();
  const { data: labels } = await supabase.from("registry_labels").select("id, name").in("id", labelIds);
  return new Map((labels ?? []).map((l: any) => [String(l.id), String(l.name)]));
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin") ?? "";
  const corsHeaders = getCorsHeaders(origin);

  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { ...corsHeaders, ...securityHeaders } });
  }

  if (inFlightPublicReads >= MAX_IN_FLIGHT_PUBLIC_READS) {
    return new Response(JSON.stringify({ error: "Public read capacity reached" }), {
      status: 503,
      headers: { ...fullHeaders(origin), "Retry-After": "2" },
    });
  }

  inFlightPublicReads += 1;
  const deadline = AbortSignal.timeout(PUBLIC_DB_DEADLINE_MS);
  try {
    const clientIp = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
    const rateLimitKey = `public:${clientIp}`;
    const rl = checkRateLimit(rateLimitKey);
    if (!rl.allowed) {
      return new Response(JSON.stringify({ error: "Too many requests", retryAfter: rl.resetAt }), { status: 429, headers: { ...fullHeaders(origin), "Retry-After": String(RATE_LIMIT_WINDOW_SECONDS), "X-RateLimit-Remaining": String(rl.remaining), "X-RateLimit-Reset": rl.resetAt } });
    }

    const supabase = createClient(SUPABASE_URL, SERVICE_KEY, {
      global: {
        fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, {
          ...init,
          signal: init?.signal ? AbortSignal.any([init.signal, deadline]) : deadline,
        }),
      },
    });

  const url = new URL(req.url);
  const path = normalizePath(url.pathname);
  const trackPathSegments = path.startsWith("/tracks/")
    ? path.replace(/^\/tracks\//, "").split("/").filter(Boolean)
    : [];

  try {
    let data: unknown;

    if (path === "/health" || path === "/health/") {
      data = { ok: true, service: "public-content-read", version: "15.0.0", timestamp: iso() };
    }

    else if (path.endsWith("/discography") && path.includes("/artists/")) {
      const artistSlug = path.replace(/^\/artists\//, "").replace(/\/discography\/?$/, "");
      if (!artistSlug) return jsonResponse({ error: "Missing artist slug" }, origin, 400);
      const { data: artist, error: artistErr } = await supabase.from("registry_artists").select("id, slug, display_name").eq("slug", artistSlug).eq("status", "active").maybeSingle();
      if (artistErr || !artist) return jsonResponse({ error: artistErr?.message || "Artist not found" }, origin, 404);
      const artistId = String(artist.id);
      const displayName = String(artist.display_name);
      const { data: primaryLinks } = await supabase.from("registry_release_artists").select("release_id").eq("artist_id", artistId).eq("is_primary", true).eq("status", "active");
      const primaryReleaseIds = (primaryLinks ?? []).map((r: any) => String(r.release_id));
      // Batch the complete ordered Track/credit graph once for each release set.
      // Per-Release RPC fan-out previously multiplied network round-trips by
      // the number of albums and held the entire discography response hostage.
      const batchDiscographyTracks = async (releaseIds: string[]) => {
        const ordered = new Map<string, Array<{ track_id: string; track_number: number; disc_number: number }>>();
        const tracksById = new Map<string, any>();
        const creditsByTrack = new Map<string, Array<{ artist_slug: string; artist_name_text: string; is_primary: boolean }>>();
        if (releaseIds.length === 0) return { ordered, tracksById, creditsByTrack };
        // Bounded IN requests avoid PostgREST URI and row limits for prolific Artists.
        for (let offset = 0; offset < releaseIds.length; offset += 100) {
          const batch = releaseIds.slice(offset, offset + 100);
          const { data: links, error: linksError } = await supabase.from("registry_release_tracks")
            .select("release_id, track_id, track_number, disc_number")
            .in("release_id", batch).eq("status", "active")
            .order("disc_number").order("track_number");
          if (linksError) throw linksError;
          for (const row of links ?? []) {
            const rid = String(row.release_id);
            if (!ordered.has(rid)) ordered.set(rid, []);
            ordered.get(rid)!.push({ track_id: String(row.track_id), track_number: Number(row.track_number || 0), disc_number: Number(row.disc_number || 0) });
          }
        }
        const ids = [...new Set([...ordered.values()].flat().map((row) => row.track_id))];
        for (let offset = 0; offset < ids.length; offset += 100) {
          const batch = ids.slice(offset, offset + 100);
          const [tracksResult, creditsResult] = await Promise.all([
            supabase.from("registry_tracks").select("id, title, slug, duration_ms, preview_url").in("id", batch),
            supabase.from("registry_track_artists").select("track_id, artist_slug, artist_name_text, is_primary, credit_order")
              .in("track_id", batch).eq("status", "active").order("credit_order"),
          ]);
          if (tracksResult.error) throw tracksResult.error;
          if (creditsResult.error) throw creditsResult.error;
          for (const track of tracksResult.data ?? []) tracksById.set(String(track.id), track);
          for (const credit of creditsResult.data ?? []) {
            const id = String(credit.track_id);
            if (!creditsByTrack.has(id)) creditsByTrack.set(id, []);
            creditsByTrack.get(id)!.push({ artist_slug: String(credit.artist_slug || ""), artist_name_text: String(credit.artist_name_text || ""), is_primary: Boolean(credit.is_primary) });
          }
        }
        return { ordered, tracksById, creditsByTrack };
      };
      const renderDiscographyTracks = (
        releaseId: string,
        graph: Awaited<ReturnType<typeof batchDiscographyTracks>>,
        fallbackArtistSlug: string,
      ): TrackOut[] => (graph.ordered.get(releaseId) || []).map((link) => {
        const track = graph.tracksById.get(link.track_id);
        if (!track) return null;
        const credits = graph.creditsByTrack.get(link.track_id) || [];
        const primary = credits.find((credit) => credit.is_primary && credit.artist_slug) || credits.find((credit) => credit.artist_slug);
        const names = credits.map((credit) => credit.artist_name_text).filter((name) => name && name !== displayName);
        return {
          id: String(track.id), slug: String(track.slug || ""),
          artistSlug: primary?.artist_slug || fallbackArtistSlug,
          title: String(track.title || ""), duration: formatDuration(track.duration_ms ?? null),
          artists: names.length ? names.join(", ") : undefined,
          previewUrl: track.preview_url || undefined,
        };
      }).filter(Boolean) as TrackOut[];
      let ownReleases: ReleaseOut[] = [];
      if (primaryReleaseIds.length > 0) {
        const { data: releases, error: releasesError } = await supabase.from("registry_releases")
          .select("id, title, slug, release_type, release_date, artwork_url, label_id, metadata")
          .in("id", primaryReleaseIds).in("status", ["active", "draft"])
          .order("release_date", { ascending: false });
        if (releasesError) throw releasesError;
        const [labelMap, graph] = await Promise.all([
          fetchLabelMapForReleases(supabase, releases ?? []),
          batchDiscographyTracks((releases ?? []).map((rel: any) => String(rel.id))),
        ]);
        ownReleases = (releases ?? []).map((rel: any) => {
          const tracks = renderDiscographyTracks(String(rel.id), graph, artistSlug);
          const { labelName, genres } = extractLabelAndGenres(rel, labelMap);
          return { slug: rel.slug, title: rel.title, releaseType: releaseTypeLabelFromActiveTrackCount(tracks.length) || "Release", year: extractYear(rel.release_date), releaseDate: rel.release_date || "", trackCount: tracks.length, artworkUrl: rel.artwork_url || "", labelName, genres, tracks };
        });
      }

      const featuredReleaseIdsFromBoth = new Set<string>();
      const { data: featuredReleaseArtists } = await supabase.from("registry_release_artists").select("release_id").eq("artist_slug", artistSlug).eq("is_featured", true).eq("status", "active");
      if (featuredReleaseArtists) { for (const fra of featuredReleaseArtists) { const rid = String(fra.release_id); if (!primaryReleaseIds.includes(rid)) featuredReleaseIdsFromBoth.add(rid); } }
      const { data: featuredTrackArtists } = await supabase.from("registry_track_artists").select("track_id").eq("artist_slug", artistSlug).eq("is_primary", false).eq("status", "active");
      if (featuredTrackArtists && featuredTrackArtists.length > 0) {
        const featuredTrackIds = featuredTrackArtists.map((t: any) => t.track_id);
        const { data: featuredReleaseTracks } = await supabase.from("registry_release_tracks").select("release_id").in("track_id", featuredTrackIds).eq("status", "active");
        for (const frt of (featuredReleaseTracks ?? [])) { const rid = String(frt.release_id); if (!primaryReleaseIds.includes(rid)) featuredReleaseIdsFromBoth.add(rid); }
      }

      let appearsOn: ReleaseOut[] = [];
      if (featuredReleaseIdsFromBoth.size > 0) {
        const featuredReleaseIds = [...featuredReleaseIdsFromBoth];
        const { data: featuredReleases, error: featuredError } = await supabase.from("registry_releases")
          .select("id, title, slug, release_type, release_date, artwork_url, label_id, metadata")
          .in("id", featuredReleaseIds).in("status", ["active", "draft"])
          .order("release_date", { ascending: false });
        if (featuredError) throw featuredError;
        const [featLabelMap, graph, primaryRows] = await Promise.all([
          fetchLabelMapForReleases(supabase, featuredReleases ?? []),
          batchDiscographyTracks((featuredReleases ?? []).map((rel: any) => String(rel.id))),
          supabase.from("registry_release_artists")
            .select("release_id, artist_name_text, artist_slug, credit_order")
            .in("release_id", featuredReleaseIds).eq("is_primary", true)
            .eq("status", "active").order("credit_order"),
        ]);
        if (primaryRows.error) throw primaryRows.error;
        const primaryByRelease = new Map<string, { artist_name_text: string; artist_slug: string }>();
        for (const row of primaryRows.data ?? []) {
          const id = String(row.release_id);
          if (!primaryByRelease.has(id)) primaryByRelease.set(id, { artist_name_text: String(row.artist_name_text || ""), artist_slug: String(row.artist_slug || "") });
        }
        const seenTitles = new Set<string>();
        appearsOn = (featuredReleases ?? []).flatMap((rel: any) => {
          const titleKey = String(rel.title || "").toLowerCase().trim();
          if (seenTitles.has(titleKey)) return [];
          seenTitles.add(titleKey);
          const primary = primaryByRelease.get(String(rel.id));
          const tracks = renderDiscographyTracks(String(rel.id), graph, primary?.artist_slug || "");
          const { labelName, genres } = extractLabelAndGenres(rel, featLabelMap);
          return [{ slug: rel.slug, title: rel.title, releaseType: releaseTypeLabelFromActiveTrackCount(tracks.length) || "Release", year: extractYear(rel.release_date), releaseDate: rel.release_date || "", trackCount: tracks.length, artworkUrl: rel.artwork_url || "", artist: primary?.artist_name_text || "Various Artists", labelName, genres, tracks }];
        });
      }

      return jsonResponse({ artist: { id: artistId, slug: artistSlug, name: displayName }, releases: ownReleases, appearsOn }, origin);
    }

    else if (path === "/authors" || path === "/authors/") {
      const limitParam = url.searchParams.get("limit");
      const limit = limitParam ? Math.min(parseInt(limitParam, 10) || 50, 500) : 50;
      const { data: authors } = await supabase.from("registry_authors").select("id, slug, name, bio, role, location, avatar_url, cover_url, social_links, joined_date").order("name", { ascending: true }).limit(limit);
      data = { authors: (authors ?? []).map((a: any) => ({ id: String(a.id), slug: String(a.slug), name: String(a.name), bio: a.bio || null, role: a.role || "Contributor", location: a.location || null, avatarUrl: a.avatar_url || null, coverUrl: a.cover_url || null, socialLinks: a.social_links || [], joinedDate: a.joined_date || null })) };
    }
    else if (path.startsWith("/authors/")) {
      const authorSlug = path.replace(/^\/authors\//, "").replace(/\/$/, "");
      if (!authorSlug) return jsonResponse({ data: null }, origin, 404);
      const { data: author } = await supabase.from("registry_authors").select("id, slug, name, bio, role, location, avatar_url, cover_url, social_links, joined_date").eq("slug", authorSlug).maybeSingle();
      if (!author) return jsonResponse({ data: null }, origin, 404);
      const authorName = String(author.name);
      const asn = authorSlugFromName(authorName);
      const { data: allArticles } = await supabase.from("wk_article_publication_snapshots").select("id, slug, title, excerpt, author, published_at, content_html, categories, tags, hero_image_url, seo, raw_meta").eq("is_active", true).order("published_at", { ascending: false }).limit(500);
      const matchedArticles = (allArticles ?? []).filter((a: any) => authorSlugFromName(resolveAuthor(a)) === asn);
      const authorPaths = await loadPublicArticleAuthorPathMap(supabase);
      const authorOrganizationPaths = await loadPublicArticleAuthorOrganizationPathMap(supabase);
      const articleList = matchedArticles.map((a: any) => buildArticleIdentityResponse(a, authorPaths, authorOrganizationPaths));
      data = { author: { id: String(author.id), slug: String(author.slug), name: String(author.name), bio: author.bio || null, role: author.role || "Contributor", location: author.location || null, avatarUrl: author.avatar_url || null, coverUrl: author.cover_url || null, socialLinks: author.social_links || [], joinedDate: author.joined_date || null }, articles: articleList, articleCount: articleList.length };
    }

    else if (path.startsWith("/preview/")) {
      const nonce = path.replace(/^\/preview\//, "").replace(/\/$/, "");
      const { data: article } = await supabase.rpc("resolve_article_preview_nonce", { p_nonce: nonce }).maybeSingle();
      if (!article) return jsonResponse({ data: null, meta: { reason: "expired_or_invalid" } }, origin, 404);
      const authorPaths = await loadPublicArticleAuthorPathMap(
        supabase,
        String(article.slug || ""),
      );
      const authorOrganizationPaths = await loadPublicArticleAuthorOrganizationPathMap(
        supabase,
        String(article.slug || ""),
      );

      const previewContentHtml = String(article.content_html || "");
      const previewVideoSources = await resolveVideoProviderSources(
        supabase,
        "youtube",
        extractYouTubeProviderObjectIds(previewContentHtml),
      );

      data = {
        article: {
          ...buildArticleIdentityResponse(
            article,
            authorPaths,
            authorOrganizationPaths,
          ),
          contentHtml: previewContentHtml,
          videoSources: previewVideoSources,
          seo: (article.seo || {}) as Record<string, unknown>,
          categories: parseCategoryNames(article.categories),
          wpStatus: String(article.wp_status || "draft"),
          trust: emptyPublicArticleTrust(),
        },
      };
    }

    else if (path === "/magazine/site-content" || path === "/magazine/site-content/") {
      const limitParam = url.searchParams.get("limit");
      const limit = limitParam ? Math.min(parseInt(limitParam, 10) || 50, 500) : 200;
      const publishedChartIds = await loadPublishedChartEditionIds(supabase);
      const [articleResult, artistResult, releaseResult, chartResult] = await Promise.all([
        supabase.from("wk_article_publication_snapshots").select("id, slug, title, excerpt, author, published_at, content_html, categories, tags, hero_image_url, seo, raw_meta").eq("is_active", true).order("published_at", { ascending: false }).limit(limit),
        supabase.from("registry_artists").select("id, slug, display_name, origin_iso2, public_image_url, metadata, status").eq("status", "active").order("display_name", { ascending: true }).limit(50),
        supabase.from("registry_releases").select("id, slug, title, release_date, release_type, artwork_url, label_id, description, status").in("status", ["active", "draft"]).order("release_date", { ascending: false }).limit(30),
        publishedChartIds.length > 0
          ? supabase.from("wk_chart_entries_v2").select("rank, track_title, track_slug, artist_name, artwork_url, edition_id").in("edition_id", publishedChartIds).order("rank", { ascending: true }).limit(20)
          : Promise.resolve({ data: [] })
      ]);
      const authorPaths = await loadPublicArticleAuthorPathMap(supabase);
      const authorOrganizationPaths = await loadPublicArticleAuthorOrganizationPathMap(supabase);
      const articles = (articleResult.data ?? []).map((a: any) => ({ contentType: "article" as const, ...buildArticleIdentityResponse(a, authorPaths, authorOrganizationPaths) }));
      const artists = (artistResult.data ?? []).map((a: any) => { const meta = (a.metadata || {}) as Record<string, unknown>; const ag: string[] = Array.isArray(meta.genres) ? (meta.genres as string[]).map(String) : []; return { contentType: "artist" as const, id: String(a.id), slug: String(a.slug), title: String(a.display_name), section: ag[0] || "Artist", dek: ag.slice(0, 3).join(" / ") || "Artist in the registry", author: "", authorSlug: "", date: "", readingTime: 0, heroUrl: String(a.public_image_url || ""), tags: ag, originIso2: a.origin_iso2 || null }; });
      const releases = (releaseResult.data ?? []).map((r: any) => ({ contentType: "release" as const, id: String(r.id), slug: String(r.slug), title: String(r.title), section: String(r.release_type || "Release"), dek: r.description || "", author: "", authorSlug: "", date: r.release_date ? String(r.release_date).split("T")[0] : "", readingTime: 0, heroUrl: String(r.artwork_url || ""), tags: [], releaseType: String(r.release_type || "album") }));
      const chartHighlights = (chartResult.data ?? []).map((c: any) => ({ contentType: "chart_entry" as const, id: String(c.track_slug || c.edition_id), slug: String(c.track_slug || ""), title: String(c.track_title || ""), section: "Chart Entry", dek: `#${c.rank} \u00B7 ${c.artist_name || ""}`, author: String(c.artist_name || ""), authorSlug: "", date: "", readingTime: 0, heroUrl: String(c.artwork_url || ""), tags: [], rank: Number(c.rank), artistName: String(c.artist_name || "") }));
      data = { articles, artists, releases, chartHighlights };
    }

    else if (path.startsWith("/magazine/public/issues/")) {
      const issueSlug = path.replace(/^\/magazine\/public\/issues\//, "").replace(/\/$/, "");
      const { data: issue } = await supabase.from("wk_magazine_issues").select("*").eq("slug", issueSlug).eq("status", "published").maybeSingle();
      if (!issue) return jsonResponse({ data: null, meta: { reason: "not_found_or_not_published" } }, origin, 404);
      const { data: sections } = await supabase.from("wk_magazine_issue_sections").select("*").eq("issue_id", String(issue.id)).order("sort_order", { ascending: true });
      const { data: entities } = await supabase.from("wk_magazine_issue_entities").select("*").eq("issue_id", String(issue.id)).order("sort_order", { ascending: true });
      const visualAssetIds = (sections ?? []).map((s: any) => s.visual_asset_id).filter(Boolean) as string[];
      let visualAssets: any[] = [];
      if (visualAssetIds.length > 0) { const { data: visuals } = await supabase.from("wk_magazine_visual_assets").select("*").in("id", visualAssetIds).in("status", ["approved", "locked"]); visualAssets = visuals ?? []; }
      data = { issue: { id: String(issue.id), slug: String(issue.slug), title: String(issue.title), dek: issue.dek || null, status: String(issue.status), timeframeStart: issue.timeframe_start || null, timeframeEnd: issue.timeframe_end || null, issueType: String(issue.issue_type), visualFamily: issue.visual_family || null, treatment: issue.treatment || null, palette: issue.palette || null, contrastMode: issue.contrast_mode || null, createdBy: String(issue.created_by), publishedAt: issue.published_at || null }, sections: (sections ?? []).map((s: any) => ({ id: String(s.id), spreadId: String(s.spread_id), sectionType: String(s.section_type), title: String(s.title), deck: s.deck || null, body: s.body || null, layout: String(s.layout), sortOrder: Number(s.sort_order), status: String(s.status), visualAssetId: s.visual_asset_id || null })), entities: (entities ?? []).map((e: any) => ({ id: String(e.id), sectionId: e.section_id || null, entityType: String(e.entity_type), entityId: String(e.entity_id), role: String(e.role), selectionState: String(e.selection_state), sortOrder: Number(e.sort_order), sourceReason: e.source_reason || null })), visualAssets: visualAssets.map((v: any) => ({ id: String(v.id), spreadId: String(v.spread_id), visualFamily: String(v.visual_family), visualType: String(v.visual_type), editorialIntent: String(v.editorial_intent), treatment: String(v.treatment), palette: String(v.palette), contrastMode: String(v.contrast_mode), status: String(v.status) })) };
    }

    else if (path.startsWith("/magazine/") && path !== "/magazine" && path !== "/magazine/") {
      const artSlug = path.replace(/^\/magazine\//, "").replace(/\/$/, "");
      const { data: article } = await supabase.from("wk_article_publication_snapshots").select("id, slug, title, excerpt, content_html, author, published_at, modified_at, categories, tags, hero_image_url, seo, wp_status, raw_meta").eq("is_active", true).eq("slug", artSlug).maybeSingle();
      if (!article) return jsonResponse({ data: null }, origin, 404);

      const authorPaths = await loadPublicArticleAuthorPathMap(
        supabase,
        artSlug,
      );
      const authorOrganizationPaths = await loadPublicArticleAuthorOrganizationPathMap(
        supabase,
        artSlug,
      );

      const { data: trust, error: trustError } = await supabase.rpc(
        "public_get_article_trust",
        { p_article_slug: artSlug },
      );

      if (trustError) {
        console.error("Failed to load public Article trust:", trustError.message);
      }

      const publishedContentHtml = String(article.content_html || "");
      const publishedVideoSources = await resolveVideoProviderSources(
        supabase,
        "youtube",
        extractYouTubeProviderObjectIds(publishedContentHtml),
      );

      data = {
        article: {
          ...buildArticleIdentityResponse(
            article,
            authorPaths,
            authorOrganizationPaths,
          ),
          contentHtml: publishedContentHtml,
          videoSources: publishedVideoSources,
          seo: (article.seo || {}) as Record<string, unknown>,
          categories: parseCategoryNames(article.categories),
          trust: trustError
            ? emptyPublicArticleTrust()
            : normalizePublicArticleTrust(trust),
        },
      };
    }

    else if (path === "/magazine" || path === "/magazine/") {
      const limitParam = url.searchParams.get("limit");
      const limit = limitParam ? Math.min(parseInt(limitParam, 10) || 50, 500) : 500;
      const now = new Date().toISOString();
      await supabase.rpc("publish_due_article_publications", { p_limit: 50 });
      const { data: articles } = await supabase.from("wk_article_publication_snapshots").select("id, slug, title, excerpt, author, published_at, content_html, categories, tags, hero_image_url, seo, raw_meta").eq("is_active", true).order("published_at", { ascending: false }).limit(limit);
      const authorPaths = await loadPublicArticleAuthorPathMap(supabase);
      const authorOrganizationPaths = await loadPublicArticleAuthorOrganizationPathMap(supabase);
      data = { stories: (articles ?? []).map((a: any) => buildArticleIdentityResponse(a, authorPaths, authorOrganizationPaths)) };
    }

    else if (path.startsWith("/artists/")) {
      const slug = path.replace(/^\/artists\//, "").replace(/\/$/, "");
      const artistColumns = "id, slug, display_name, artist_type, gender, origin_iso2, public_image_url, bio, status, metadata";
      const { data: directArtist, error: directArtistError } = await supabase.from("registry_artists").select(artistColumns).eq("slug", slug).eq("status", "active").maybeSingle();
      if (directArtistError) return jsonResponse({ error: "Artist resolution unavailable" }, origin, 503);
      let artist = directArtist;
      if (!artist) {
        // Exact accepted alias evidence may resolve to a public canonical Artist.
        // Never promote an alias into public Artist identity or expose a draft target.
        const { data: aliases, error: aliasError } = await supabase
          .from("registry_artist_aliases")
          .select("canonical_artist_id")
          .eq("alias_slug", slug)
          .eq("status", "active")
          .limit(2);
        if (aliasError) return jsonResponse({ error: "Artist resolution unavailable" }, origin, 503);
        if (aliases?.length === 1 && aliases[0].canonical_artist_id) {
          const { data: canonicalArtist, error: canonicalError } = await supabase
            .from("registry_artists")
            .select(artistColumns)
            .eq("id", aliases[0].canonical_artist_id)
            .eq("status", "active")
            .maybeSingle();
          if (canonicalError) return jsonResponse({ error: "Artist resolution unavailable" }, origin, 503);
          artist = canonicalArtist;
        }
      }
      if (!artist) return jsonResponse({ data: null }, origin, 404);
      const meta = (artist.metadata || {}) as Record<string, unknown>;
      const displayName = String(artist.display_name || "");
      const socialInstagram = String(meta.social_instagram || meta.instagram_url || "");
      const socialSpotify = String(meta.social_spotify || "");
      const youtubeChannel = String(meta.youtube_channel || "");
      const spotifyImage = String(meta.spotify_image || meta.portrait_image || "");
      if (url.searchParams.get("view") === "core") {
        // The public identity must be useful without waiting for Discography,
        // chart, provenance or related-Artist queries. Use the same exact
        // active Registry/alias resolution above; never publish draft Artists.
        const bio = String(meta.tagline || stripHtml(String(artist.bio || "")).split(".")[0] || displayName);
        const heroImage = String(meta.portrait_image || artist.public_image_url || spotifyImage || "");
        return jsonResponse({ data: { artist: {
          id: String(artist.id), slug: String(artist.slug), name: displayName,
          country: String(meta.country || artist.origin_iso2 || ""),
          imageUrl: heroImage, profileImageUrl: heroImage, genres: [],
          trackCount: 0, releaseCount: 0, isChartArtist: false,
          isRising: false, topChartPosition: null,
          bio, fullBio: String(artist.bio || ""), artistType: String(artist.artist_type || ""),
          followerCount: Number(meta.spotify_followers || 0),
          popularity: Number(meta.spotify_popularity || 0),
          spotifyUrl: meta.spotify_artist_id ? "https://open.spotify.com/artist/" + meta.spotify_artist_id : socialSpotify,
          instagram: socialInstagram, youtubeChannel,
          chartEntries: [], releases: [], topSongs: [], relatedArtists: [], videos: [],
          musicProvenance: { artistId: String(artist.id), recordingCredits: [], workCredits: [], groupMembers: [] },
          discographySource: "deferred",
        } } }, origin);
      }
      // Independent canonical reads must not form a serial network waterfall.
      // All original authority/error semantics and final response shape remain.
      const [curatedGenresByArtistId, curatedTopSongs, publicCreditTracks, provenanceResult] = await Promise.all([
        fetchCuratedArtistGenresByArtistId(supabase, [String(artist.id)]),
        getTopSongsFromPresentationAuthority(supabase, artist.slug),
        getArtistPublicTracksFromCredits(supabase, artist.slug),
        supabase.rpc("get_public_artist_music_provenance_v1", { p_artist_id: artist.id }),
      ]);
      const curatedGenres = curatedGenresByArtistId.get(String(artist.id)) ?? [];
      const { data: musicProvenanceRaw, error: musicProvenanceError } = provenanceResult;
      if (musicProvenanceError) {
        console.error("Failed to load public Artist music provenance:", musicProvenanceError.message);
      }
      const musicProvenance =
        musicProvenanceRaw &&
        typeof musicProvenanceRaw === "object" &&
        !Array.isArray(musicProvenanceRaw)
          ? musicProvenanceRaw
          : {
              artistId: String(artist.id),
              recordingCredits: [],
              workCredits: [],
              groupMembers: [],
            };
      const topSongs =
        curatedTopSongs.length > 0
          ? curatedTopSongs
          : publicCreditTracks.topSongs;
      const wpBio = String(artist.bio || "");
      const tagline = String(meta.tagline || "");
      const shortBio = tagline || stripHtml(wpBio).split(".")[0] + "." || "";
      const fullBio = wpBio || (tagline ? `<p>${tagline}</p>` : "");
      const videos: any[] = [];
      const youtubeVideos = meta.youtube_videos;
      if (Array.isArray(youtubeVideos)) {
        for (const item of youtubeVideos) {
          let videoId = "";
          let title = "";
          if (typeof item === "string") {
            videoId = extractYouTubeProviderObjectIds(item)[0] || "";
          } else if (item && typeof item === "object") {
            const objectItem = item as any;
            const rawIdentity = String(
              objectItem.youtubeId ||
              objectItem.youtube_id ||
              objectItem.url ||
              "",
            );
            videoId = extractYouTubeProviderObjectIds(rawIdentity)[0] || "";
            title = String(objectItem.title || "");
          }

          if (videoId) {
            videos.push({
              id: videoId,
              title,
              providerKey: "youtube",
              providerObjectId: videoId,
              canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
              sourceId: "",
              url: `https://www.youtube.com/embed/${videoId}?rel=0&modestbranding=1`,
              thumbnail: `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
              platform: "youtube",
            });
          }
        }
      }

      if (videos.length === 0) {
        const videoUrlsRaw = meta.video_urls;
        if (typeof videoUrlsRaw === "string" && videoUrlsRaw) {
          try {
            const parsed = JSON.parse(videoUrlsRaw);
            const urls = Array.isArray(parsed) ? parsed : [];
            for (const item of urls) {
              const videoUrl = String(item.url || item || "");
              const videoId =
                extractYouTubeProviderObjectIds(videoUrl)[0] || "";
              if (!videoId) continue;
              videos.push({
                id: videoId,
                title: String(item.title || ""),
                providerKey: "youtube",
                providerObjectId: videoId,
                canonicalUrl: `https://www.youtube.com/watch?v=${videoId}`,
                sourceId: "",
                url: `https://www.youtube.com/embed/${videoId}?rel=0&modestbranding=1`,
                thumbnail: `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
                platform: "youtube",
              });
            }
          } catch {
            // Legacy fallback stays non-authoritative and must not block Artist reads.
          }
        }
      }

      if (videos.length > 0) {
        const canonicalSources = await resolveVideoProviderSources(
          supabase,
          "youtube",
          videos.map((video: any) => String(video.providerObjectId || "")),
        );
        const sourceByObjectId = new Map(
          canonicalSources.map((source) => [
            source.providerObjectId,
            source,
          ]),
        );

        for (const video of videos) {
          const source = sourceByObjectId.get(video.providerObjectId);
          if (!source) continue;
          video.sourceId = source.sourceId;
          video.canonicalUrl = source.canonicalUrl;
        }

        const untitled = videos.filter((video: any) => !video.title);
        if (untitled.length > 0) {
          await Promise.all(untitled.map(async (video: any) => {
            try {
              const response = await fetch(
                `https://www.youtube.com/oembed?url=${video.canonicalUrl}&format=json`,
              );
              if (response.ok) {
                const body = await response.json();
                video.title = String(body.title || "YouTube Video");
              } else {
                video.title = "YouTube Video";
              }
            } catch {
              video.title = "YouTube Video";
            }
          }));
        }
      }
      const metaAlbums = Array.isArray(meta.studio_albums) ? meta.studio_albums as any[] : [];
      const metaEps = Array.isArray(meta.eps_compilations) ? meta.eps_compilations as any[] : [];
      // Discography and initial chart evidence are independent canonical reads.
      // Fetch the publication allowlist inside the Chart promise, so that
      // verification never serializes an unrelated Registry discography read.
      let publishedChartIds: string[] = [];
      const [releases, chartResult] = await Promise.all([
        getArtistDiscography(supabase, String(artist.id), displayName, slug, metaAlbums, metaEps),
        (async () => {
          publishedChartIds = await loadPublishedChartEditionIds(supabase);
          return publishedChartIds.length > 0
            ? await supabase.from("wk_chart_entries_v2").select("rank, track_title, track_slug, movement, previous_rank, artwork_url, edition_id, artist_name").eq("artist_slug", slug).in("edition_id", publishedChartIds).order("rank", { ascending: true }).limit(50)
            : { data: [] };
        })(),
      ]);
      const allGenres = curatedGenres;
      const { data: chartEntriesBySlug } = chartResult;
      let chartEntries = chartEntriesBySlug ?? [];
      if (chartEntries.length === 0 && displayName) {
        // Artist-name fallback is permitted only within the same verified
        // published Edition set. No unrestricted fallback is ever issued.
        if (publishedChartIds.length > 0) {
          const { data: chartEntriesByName } = await supabase.from("wk_chart_entries_v2").select("rank, track_title, track_slug, movement, previous_rank, artwork_url, edition_id, artist_name").ilike("artist_name", displayName).in("edition_id", publishedChartIds).order("rank", { ascending: true }).limit(50);
          chartEntries = chartEntriesByName ?? [];
        }
      }
      const chartEntryList = chartEntries.map((e: any) => { const prev = Number(e.previous_rank || 0); const curr = Number(e.rank || 0); let movement: string = String(e.movement || "same"); let movementAmount = 0; if (prev > 0 && curr > 0) { if (curr < prev) { movement = "up"; movementAmount = prev - curr; } else if (curr > prev) { movement = "down"; movementAmount = curr - prev; } } return { rank: curr, title: String(e.track_title || ""), artist: String(e.artist_name || ""), slug: String(e.track_slug || ""), movement, movementAmount, peakPosition: curr, weeksOnChart: 1, artworkUrl: e.artwork_url || "" }; });
      const relatedArtistsMap = new Map<string, any>();

      const {
        data: proximityRows,
        error: proximityError,
      } = await supabase.rpc(
        "get_public_artist_structural_proximity",
        {
          p_artist_id: artist.id,
        },
      );

      if (proximityError) {
        console.warn(
          "get_public_artist_structural_proximity failed:",
          proximityError.message,
        );
      }

      for (const row of (proximityRows ?? [])) {
        const relatedSlug =
          String(
            row.related_artist_slug
            || "",
          ).trim();

        if (
          !relatedSlug
          || relatedSlug === slug
        ) {
          continue;
        }

        relatedArtistsMap.set(
          relatedSlug,
          {
            slug: relatedSlug,
            name:
              String(
                row.related_artist_name
                || relatedSlug,
              ),
            imageUrl:
              String(
                row.related_artist_image_url
                || "",
              ),
            score:
              Number(
                row.proximity_score
                || 0,
              ),
            sharedTracksAll:
              Number(
                row.shared_track_count
                || 0,
              ),
            sharedChartTracks:
              0,
            featuresThem:
              Number(
                row.features_them
                || 0,
              ),
            theyFeature:
              Number(
                row.they_feature
                || 0,
              ),
            sharedTitles:
              Array.isArray(
                row.shared_titles,
              )
                ? row.shared_titles
                    .map(String)
                    .filter(Boolean)
                    .slice(0, 5)
                : [],
          },
        );
      }

      const relatedArtists =
        Array.from(
          relatedArtistsMap.values(),
        )
          .sort(
            (left, right) => {
              const scoreDifference =
                Number(
                  right.score
                  || 0,
                )
                - Number(
                    left.score
                    || 0,
                  );

              if (scoreDifference !== 0) {
                return scoreDifference;
              }

              return String(
                left.name
                || "",
              ).localeCompare(
                String(
                  right.name
                  || "",
                ),
              );
            },
          )
          .slice(
            0,
            8,
          );

      const followerCount = meta.spotify_followers ? Number(meta.spotify_followers) : 0;
      const popularity = meta.spotify_popularity ? Number(meta.spotify_popularity) : 0;
      const country = String(meta.country || artist.origin_iso2 || "");
      const heroImage = String(meta.portrait_image || artist.public_image_url || spotifyImage || "");
      const releaseTrackCount = releases.reduce(
        (sum: number, r: any) => sum + (Number(r.trackCount) || 0),
        0,
      );
      const trackCount = Math.max(
        releaseTrackCount,
        publicCreditTracks.trackCount,
      );
      const isChartArtist = chartEntryList.length > 0;
      const topChartPosition = isChartArtist ? Math.min(...chartEntryList.map((e: any) => Number(e.rank))) : null;
      data = { artist: { id: String(artist.id), slug: String(artist.slug), name: displayName, country, imageUrl: heroImage || artist.public_image_url || "", profileImageUrl: heroImage || artist.public_image_url || "", genres: allGenres, trackCount, releaseCount: releases.length, isChartArtist, isRising: popularity > 0 && popularity < 40, topChartPosition, bio: shortBio || displayName + " is an artist in the WAKILISHA registry.", fullBio: fullBio || wpBio || "", artistType: String(artist.artist_type || ""), followerCount, popularity, spotifyUrl: meta.spotify_artist_id ? "https://open.spotify.com/artist/" + meta.spotify_artist_id : socialSpotify || "", instagram: socialInstagram, youtubeChannel, chartEntries: chartEntryList, releases, topSongs, relatedArtists, videos, musicProvenance, discographySource: "live_registry" } };
    }

    else if (path === "/artists" || path === "/artists/") {
      const { data: artists } = await supabase
        .from("registry_artists")
        .select("id, slug, display_name, origin_iso2, public_image_url, status, metadata")
        .eq("status", "active")
        .order("display_name", { ascending: true });

      if (!artists || artists.length === 0) {
        data = { artists: [] };
      } else {
        const artistIdSet = new Set(artists.map((a: any) => String(a.id)).filter(Boolean));
        const artistSlugSet = new Set(artists.map((a: any) => String(a.slug)).filter(Boolean));
        const curatedGenresByArtistId = await fetchCuratedArtistGenresByArtistId(supabase, Array.from(artistIdSet));

        const trackCountByArtistId = new Map<string, Set<string>>();
        const trackCountByArtistSlug = new Map<string, Set<string>>();
        const releaseCountByArtistId = new Map<string, Set<string>>();
        const releaseCountByArtistSlug = new Map<string, Set<string>>();

        const trackArtistRows = await fetchAllRows((from, to) =>
          supabase
            .from("registry_track_artists")
            .select("artist_id, artist_slug, track_id")
            .in("status", PUBLIC_MUSIC_RELATIONSHIP_STATUSES)
            .range(from, to)
        );

        for (const row of trackArtistRows) {
          const trackId = String(row.track_id || "");
          const artistId = String(row.artist_id || "");
          const artistSlug = String(row.artist_slug || "");

          if (artistIdSet.has(artistId)) addToSetMap(trackCountByArtistId, artistId, trackId);
          if (artistSlugSet.has(artistSlug)) addToSetMap(trackCountByArtistSlug, artistSlug, trackId);
        }

        const releaseArtistRows = await fetchAllRows((from, to) =>
          supabase
            .from("registry_release_artists")
            .select("artist_id, artist_slug, release_id")
            .eq("status", "active")
            .range(from, to)
        );

        for (const row of releaseArtistRows) {
          const releaseId = String(row.release_id || "");
          const artistId = String(row.artist_id || "");
          const artistSlug = String(row.artist_slug || "");

          if (artistIdSet.has(artistId)) addToSetMap(releaseCountByArtistId, artistId, releaseId);
          if (artistSlugSet.has(artistSlug)) addToSetMap(releaseCountByArtistSlug, artistSlug, releaseId);
        }

        const publishedChartIds = await loadPublishedChartEditionIds(supabase);
        const chartRows = publishedChartIds.length > 0
          ? await fetchAllRows((from, to) =>
              supabase
                .from("wk_chart_entries_v2")
                .select("artist_slug, rank")
                .in("edition_id", publishedChartIds)
                .range(from, to)
            )
          : [];

        const topChartPositionByArtistSlug =
          new Map<string, number>();

        for (const row of chartRows) {
          const chartArtistSlug =
            String(row.artist_slug || "");

          const chartRank =
            Number(row.rank);

          if (
            !artistSlugSet.has(chartArtistSlug)
            || !Number.isFinite(chartRank)
            || chartRank <= 0
          ) {
            continue;
          }

          const currentBest =
            topChartPositionByArtistSlug.get(
              chartArtistSlug,
            );

          if (
            currentBest === undefined
            || chartRank < currentBest
          ) {
            topChartPositionByArtistSlug.set(
              chartArtistSlug,
              chartRank,
            );
          }
        }

        data = {
          artists: artists.map((a: any) => {
            const aid = String(a.id);
            const ag: string[] = curatedGenresByArtistId.get(aid) ?? [];
            const aSlug = String(a.slug);

            const trackCount = Math.max(
              trackCountByArtistId.get(aid)?.size || 0,
              trackCountByArtistSlug.get(aSlug)?.size || 0,
            );

            const releaseCount = Math.max(
              releaseCountByArtistId.get(aid)?.size || 0,
              releaseCountByArtistSlug.get(aSlug)?.size || 0,
            );

            const topChartPosition =
              topChartPositionByArtistSlug.get(
                aSlug,
              ) ?? null;

            return {
              id: aid,
              slug: aSlug,
              name: String(a.display_name),
              country: a.origin_iso2 || null,
              imageUrl: a.public_image_url || null,
              genres: ag,
              trackCount,
              releaseCount,
              isChartArtist:
                topChartPosition !== null,
              isRising: false,
              topChartPosition,
            };
          }),
        };
      }
    }

    else if (path.startsWith("/releases/")) {
      const relSegments = path.replace(/^\/releases\//, "").split("/").filter(Boolean);
      if (relSegments.length !== 2) {
        return jsonResponse(
          { data: null, meta: { reason: "invalid_release_path" } },
          origin,
          404,
        );
      }
      const releaseSlug = relSegments[1] || "";
      const urlArtistSlug = relSegments.length > 1 ? relSegments[0] : null;
      let release: any = null;

      if (urlArtistSlug) {
        release = await findReleaseByScopedPublicSlug(supabase, urlArtistSlug, releaseSlug);
      }

      if (!release) return jsonResponse({ data: null }, origin, 404);
      if (urlArtistSlug) { const { data: releaseArtist } = await supabase.from("registry_release_artists").select("artist_slug").eq("release_id", String(release.id)).eq("artist_slug", urlArtistSlug).eq("is_primary", true).eq("status", "active").maybeSingle(); if (!releaseArtist) return jsonResponse({ data: null, meta: { reason: "release_not_found_for_artist" } }, origin, 404); }
      const releaseId = String(release.id);
      const releaseMeta = (release.metadata || {}) as Record<string, unknown>;
      // Track membership and Release Artist credits are independent canonical reads.
      const [{ data: releaseTracks }, { data: releaseArtists }] = await Promise.all([
        supabase.from("registry_release_tracks").select("track_id, track_number, disc_number").eq("release_id", releaseId).eq("status", "active").order("track_number", { ascending: true }),
        supabase.from("registry_release_artists").select("artist_id, artist_name_text, display_credit, is_primary, is_featured, artist_slug, credit_order").eq("release_id", releaseId).eq("status", "active").order("credit_order", { ascending: true }).limit(20),
      ]);
      const releaseArtistIds = [...new Set(
        (releaseArtists ?? [])
          .map((row: any) => String(row.artist_id || "").trim())
          .filter(Boolean),
      )];
      const { data: releaseArtistEntities } = releaseArtistIds.length > 0
        ? await supabase
            .from("registry_artists")
            .select("id, artist_type")
            .in("id", releaseArtistIds)
            .eq("status", "active")
        : { data: [] };
      const releaseArtistTypeById = new Map(
        (releaseArtistEntities ?? []).map((artist: any) => [
          String(artist.id),
          String(artist.artist_type || ""),
        ]),
      );
      const publicReleaseArtists = (releaseArtists ?? [])
        .map((row: any) => ({
          artistId: String(row.artist_id || ""),
          name: String(row.display_credit || row.artist_name_text || row.artist_slug || ""),
          slug: String(row.artist_slug || ""),
          isPrimary: Boolean(row.is_primary),
          isFeatured: Boolean(row.is_featured),
          creditOrder: Number.isFinite(Number(row.credit_order))
            ? Number(row.credit_order)
            : 999,
          artistType:
            releaseArtistTypeById.get(String(row.artist_id || "")) || null,
        }))
        .filter((artist: any) => artist.name && artist.slug)
        .sort(
          (a: any, b: any) =>
            a.creditOrder - b.creditOrder
            || a.artistId.localeCompare(b.artistId),
        );
      const primaryArtistRow = (releaseArtists ?? []).find((ra: any) => ra.is_primary) || (releaseArtists ?? [])[0];
      const artistName = primaryArtistRow ? String(primaryArtistRow.display_credit || primaryArtistRow.artist_name_text || primaryArtistRow.artist_slug || "Unknown") : "Unknown";
      const primaryArtistSlug = primaryArtistRow ? String(primaryArtistRow.artist_slug || "") : "";
      const releasePrimaryArtistSlugs = new Set(
        (releaseArtists ?? [])
          .filter((ra: any) => Boolean(ra.is_primary && ra.artist_slug))
          .map((ra: any) => String(ra.artist_slug)),
      );
      const releaseFeaturedSeen = new Map<string, { name: string; slug: string }>();
      for (const ra of (releaseArtists ?? [])) {
        if (!ra.is_featured || !ra.artist_slug || releasePrimaryArtistSlugs.has(String(ra.artist_slug))) continue;
        const key = String(ra.artist_slug || ra.artist_name_text || "");
        if (key && !releaseFeaturedSeen.has(key)) {
          releaseFeaturedSeen.set(key, {
            name: String(ra.display_credit || ra.artist_name_text || ra.artist_slug || ""),
            slug: String(ra.artist_slug || ""),
          });
        }
      }
      let trackList: any[] = [];
      if (releaseTracks && releaseTracks.length > 0) {
        const trackIds = releaseTracks.map((rt: any) => String(rt.track_id));
        // Track entities and their ordered credits do not depend on one another.
        const [{ data: tracks }, { data: trackArtistRows }] = await Promise.all([
          supabase.from("registry_tracks").select("id, slug, title, duration_ms, track_number, artwork_url, preview_url, metadata").in("id", trackIds).eq("status", "active"),
          supabase.from("registry_track_artists").select("track_id, artist_name_text, display_credit, artist_slug, is_primary, is_featured, credit_order").in("track_id", trackIds).eq("status", "active").order("credit_order", { ascending: true }),
        ]);
        const trackById = new Map((tracks ?? []).map((t: any) => [String(t.id), t]));
        const artistsByTrackId = new Map<string, Array<{ name: string; slug: string; isPrimary: boolean; isFeatured: boolean }>>();
        for (const ta of (trackArtistRows ?? [])) { const tid = String(ta.track_id); if (!artistsByTrackId.has(tid)) artistsByTrackId.set(tid, []); artistsByTrackId.get(tid)!.push({ name: String(ta.display_credit || ta.artist_name_text || ta.artist_slug || ""), slug: String(ta.artist_slug || ""), isPrimary: Boolean(ta.is_primary), isFeatured: Boolean(ta.is_featured) }); }
        for (const ta of (trackArtistRows ?? [])) {
          if (!ta.is_featured || !ta.artist_slug || releasePrimaryArtistSlugs.has(String(ta.artist_slug))) continue;
          const key = String(ta.artist_slug || ta.artist_name_text || "");
          if (key && !releaseFeaturedSeen.has(key)) {
            releaseFeaturedSeen.set(key, {
              name: String(ta.display_credit || ta.artist_name_text || ta.artist_slug || ""),
              slug: String(ta.artist_slug || ""),
            });
          }
        }
        trackList = releaseTracks.map((rt: any) => { const t = trackById.get(String(rt.track_id)); if (!t) return null; const tArtists = artistsByTrackId.get(String(t.id)) || []; const tPrimary = tArtists.find((a) => a.isPrimary) || tArtists[0]; const tFeatured = tArtists.filter((a) => a.isFeatured && !a.isPrimary && a.name).map((a) => a.name); const artistStr = tFeatured.length > 0 ? `${tPrimary?.name || artistName} (feat. ${tFeatured.join(", ")})` : (tPrimary?.name || artistName); return { id: String(t.id), slug: cleanPublicMusicSlug(t.slug || t.id, t.title || "", tPrimary?.slug || primaryArtistSlug || ""), artistSlug: String(tPrimary?.slug || ""), title: String(t.title), artist: artistStr, duration: Number(t.duration_ms || 0) / 1000, trackNumber: Number(rt.track_number || t.track_number || 0), artworkUrl: t.artwork_url || "", previewUrl: t.preview_url || null, appleMusicId: readAppleMusicCatalogId(t), appleMusicCatalogId: readAppleMusicCatalogId(t) }; }).filter(Boolean);
      } else {
        const { data: tracks } = await supabase.from("registry_tracks").select("id, slug, title, duration_ms, track_number, artwork_url, preview_url, metadata").eq("release_id", releaseId).eq("status", "active").order("track_number", { ascending: true });
        const fallbackTrackIds = (tracks ?? []).map((track: any) => String(track.id || "")).filter(Boolean);
        const { data: fallbackTrackArtists } = fallbackTrackIds.length > 0
          ? await supabase
              .from("registry_track_artists")
              .select("track_id, artist_slug, artist_name_text, is_primary, credit_order")
              .in("track_id", fallbackTrackIds)
              .eq("is_primary", true)
              .eq("status", "active")
              .order("credit_order", { ascending: true })
          : { data: [] };
        const routeArtistByTrack = new Map<string, { slug: string; name: string }>();
        for (const credit of fallbackTrackArtists ?? []) {
          const trackId = String(credit.track_id || "");
          const routeSlug = String(credit.artist_slug || "");
          if (!trackId || !routeSlug || routeArtistByTrack.has(trackId)) continue;
          routeArtistByTrack.set(trackId, {
            slug: routeSlug,
            name: String(credit.artist_name_text || routeSlug),
          });
        }
        trackList = (tracks ?? []).map((t: any) => {
          const routeArtist = routeArtistByTrack.get(String(t.id));
          return {
            id: String(t.id),
            slug: cleanPublicMusicSlug(t.slug || t.id, t.title || "", routeArtist?.slug || ""),
            artistSlug: routeArtist?.slug || "",
            title: String(t.title),
            artist: routeArtist?.name || artistName,
            duration: Number(t.duration_ms || 0) / 1000,
            trackNumber: t.track_number || 0,
            artworkUrl: t.artwork_url || "",
            previewUrl: t.preview_url || null,
          };
        });
      }
      if (trackList.length <= 1) {
        return jsonResponse(
          {
            data: null,
            meta: { reason: "release_has_no_dedicated_public_page" },
          },
          origin,
          404,
        );
      }

      const releaseProvenanceTracks = await Promise.all(
        trackList.map(async (track: any) => {
          const provenance =
            await loadPublicTrackProvenance(
              supabase,
              String(track.id),
            );

          return {
            trackId: String(track.id),
            trackSlug: String(track.slug || ""),
            artistSlug: String(track.artistSlug || ""),
            title: String(track.title || ""),
            artworkUrl: String(track.artworkUrl || ""),
            recordingContributions:
              provenance.recordingContributions,
            works: provenance.works,
            provenanceReceipt:
              provenance.provenanceReceipt,
          };
        }),
      );
      const releaseRecordingCreditCount =
        releaseProvenanceTracks.reduce(
          (sum: number, track: any) =>
            sum +
            (
              Array.isArray(
                track.recordingContributions,
              )
                ? track.recordingContributions.length
                : 0
            ),
          0,
        );
      const releaseWorkCreditCount =
        releaseProvenanceTracks.reduce(
          (sum: number, track: any) =>
            sum +
            (
              Array.isArray(track.works)
                ? track.works.reduce(
                    (
                      workSum: number,
                      work: any,
                    ) =>
                      workSum +
                      (
                        Array.isArray(
                          work?.contributions,
                        )
                          ? work.contributions.length
                          : 0
                      ),
                    0,
                  )
                : 0
            ),
          0,
        );
      const releaseMusicProvenance = {
        tracks: releaseProvenanceTracks,
        recordingCreditCount:
          releaseRecordingCreditCount,
        workCreditCount:
          releaseWorkCreditCount,
        hasCanonicalCredits:
          releaseRecordingCreditCount > 0 ||
          releaseWorkCreditCount > 0,
      };

      let releaseChartStats = null;
      if (trackList.length > 0) {
        const releaseTrackIds = trackList.map((t: any) => String(t.id));
        const publishedChartIds = await loadPublishedChartEditionIds(supabase);
        const { data: releaseChartEntries } = publishedChartIds.length > 0
          ? await supabase.from("wk_chart_entries_v2").select("canonical_track_id, rank").in("canonical_track_id", releaseTrackIds).in("edition_id", publishedChartIds)
          : { data: [] };
        if (releaseChartEntries && releaseChartEntries.length > 0) {
          const allRanks = releaseChartEntries.map((e: any) => Number(e.rank || 0)).filter((r: number) => r > 0);
          const entriesByTrack = new Map<string, number>();
          for (const e of releaseChartEntries) { const tid = String(e.canonical_track_id); entriesByTrack.set(tid, (entriesByTrack.get(tid) || 0) + 1); }
          releaseChartStats = { totalChartAppearances: releaseChartEntries.length, topPeakPosition: allRanks.length > 0 ? Math.min(...allRanks) : null, totalWeeksOnChart: Math.max(...Array.from(entriesByTrack.values()), 0) };
        }
      }
      const allFeaturedArtists = [...releaseFeaturedSeen.values()].filter(a => a.name);
      const canonicalReleaseType = String(release.release_type || "").trim().toLowerCase();
      const publicReleaseType =
        canonicalReleaseType === "single"
          ? "Single"
          : canonicalReleaseType === "ep"
            ? "EP"
            : canonicalReleaseType === "album"
              ? "Album"
              : releaseTypeLabelFromActiveTrackCount(trackList.length) || "Release";
      const { data: label } = release.label_id ? await supabase.from("registry_labels").select("id, slug, name, country_code").eq("id", String(release.label_id)).maybeSingle() : { data: null };
      const totalDuration = trackList.reduce((sum: number, tr: any) => sum + (Number(tr.duration) || 0), 0);
      const labelName = label?.name || String(releaseMeta.record_label || releaseMeta.wp_label || "Independent");
      let description = release.description || "";
      if (!description || description.trim().length === 0) { const rType = releaseTypeLabel(String(release.release_type || "album")); const niceDate = formatDateNicely(String(release.release_date || "")); const yearOnly = release.release_date ? String(release.release_date).split("-")[0] : ""; let desc = release.title + " is " + articleize(rType) + " by " + artistName; if (niceDate && niceDate !== yearOnly) desc += ", released on " + niceDate; else if (yearOnly) desc += ", released in " + yearOnly; if (labelName && labelName !== "Independent" && labelName !== "Unknown") desc += " through " + labelName; desc += "."; description = desc; }
      data = { release: { id: releaseId, slug: cleanPublicMusicSlug(release.slug, release.title, primaryArtistSlug || urlArtistSlug || ""), title: String(release.title), artist: artistName, year: release.release_date ? String(release.release_date).split("-")[0] : "", releaseDate: release.release_date || "", releaseType: publicReleaseType, labelName, labelSlug: label?.slug || "", artworkUrl: release.artwork_url || "", trackCount: trackList.length, tracks: trackList, totalDuration, description, artists: publicReleaseArtists, musicProvenance: releaseMusicProvenance, featuredArtists: allFeaturedArtists, chartStats: releaseChartStats, metadata: { ...releaseMeta, wpLabel: releaseMeta.wp_label || null, wpDistributor: releaseMeta.wp_distributor || null, wpWriters: releaseMeta.wp_writers || null, wpProducers: releaseMeta.wp_producers || null } } };
    }

    else if (path === "/releases" || path === "/releases/") {
      const { data: releases } = await supabase
        .from("registry_releases")
        .select("id, slug, title, release_date, release_type, artwork_url, label_id, status, description")
        .in("status", ["active", "draft"])
        .order("release_date", { ascending: false })
        .limit(500);

      const releaseIds = (releases ?? []).map(
        (release: any) => String(release.id),
      );
      const { data: memberships } = releaseIds.length > 0
        ? await supabase
            .from("registry_release_tracks")
            .select("release_id, track_id")
            .in("release_id", releaseIds)
            .eq("status", "active")
        : { data: [] };

      const membershipTrackIds = [
        ...new Set(
          (memberships ?? [])
            .map((membership: any) => String(membership.track_id || ""))
            .filter(Boolean),
        ),
      ];
      const { data: activeMembershipTracks } = membershipTrackIds.length > 0
        ? await supabase
            .from("registry_tracks")
            .select("id")
            .in("id", membershipTrackIds)
            .eq("status", "active")
        : { data: [] };
      const activeMembershipTrackIds = new Set(
        (activeMembershipTracks ?? []).map((track: any) => String(track.id)),
      );

      const trackCountByRelease = new Map<string, number>();
      const trackIdsByRelease = new Map<string, string[]>();
      for (const membership of memberships ?? []) {
        const releaseId = String(membership.release_id || "");
        const trackId = String(membership.track_id || "");
        if (
          !releaseId ||
          !trackId ||
          !activeMembershipTrackIds.has(trackId)
        ) continue;
        trackCountByRelease.set(
          releaseId,
          (trackCountByRelease.get(releaseId) || 0) + 1,
        );
        const ids = trackIdsByRelease.get(releaseId) || [];
        ids.push(trackId);
        trackIdsByRelease.set(releaseId, ids);
      }

      const publicReleases = (releases ?? []).filter(
        (release: any) =>
          (trackCountByRelease.get(String(release.id)) || 0) > 0,
      );
      const publicReleaseIds = publicReleases.map(
        (release: any) => String(release.id),
      );

      const { data: releaseArtists } = publicReleaseIds.length > 0
        ? await supabase
            .from("registry_release_artists")
            .select("release_id, artist_name_text, artist_slug, is_primary, credit_order")
            .in("release_id", publicReleaseIds)
            .eq("status", "active")
            .order("is_primary", { ascending: false })
            .order("credit_order", { ascending: true })
        : { data: [] };

      const artistByRelease = new Map<string, string>();
      const artistSlugByRelease = new Map<string, string>();
      for (const credit of releaseArtists ?? []) {
        const releaseId = String(credit.release_id || "");
        if (!releaseId || artistByRelease.has(releaseId)) continue;
        artistByRelease.set(
          releaseId,
          String(
            credit.artist_name_text ||
            credit.artist_slug ||
            "Unknown",
          ),
        );
        artistSlugByRelease.set(
          releaseId,
          String(credit.artist_slug || ""),
        );
      }

      const singleTrackIds = [...trackIdsByRelease.entries()]
        .filter(([, ids]) => ids.length === 1)
        .map(([, ids]) => ids[0])
        .filter(Boolean);
      const { data: singleTracks } = singleTrackIds.length > 0
        ? await supabase
            .from("registry_tracks")
            .select("id, slug")
            .in("id", singleTrackIds)
            .eq("status", "active")
        : { data: [] };
      const singleTrackSlugById = new Map(
        (singleTracks ?? []).map((track: any) => [
          String(track.id),
          String(track.slug || ""),
        ]),
      );
      const { data: singleTrackCredits } = singleTrackIds.length > 0
        ? await supabase
            .from("registry_track_artists")
            .select("track_id, artist_slug, is_primary, credit_order")
            .in("track_id", singleTrackIds)
            .eq("status", "active")
            .order("credit_order", { ascending: true })
        : { data: [] };
      const singleTrackArtistSlugById = new Map<string, string>();
      for (const credit of singleTrackCredits ?? []) {
        const trackId = String(credit.track_id || "");
        const creditArtistSlug = String(credit.artist_slug || "");
        if (!trackId || !creditArtistSlug) continue;
        if (credit.is_primary || !singleTrackArtistSlugById.has(trackId)) {
          singleTrackArtistSlugById.set(trackId, creditArtistSlug);
        }
      }

      const labelIds = publicReleases
        .map((release: any) => release.label_id)
        .filter(Boolean)
        .map(String);
      const { data: labels } = labelIds.length > 0
        ? await supabase
            .from("registry_labels")
            .select("id, name")
            .in("id", [...new Set(labelIds)])
        : { data: [] };
      const labelMap = new Map(
        (labels ?? []).map(
          (label: any) => [
            String(label.id),
            String(label.name),
          ],
        ),
      );

      data = {
        releases: publicReleases.map((release: any) => ({
          id: String(release.id),
          slug: String(release.slug),
          title: String(release.title),
          artist:
            artistByRelease.get(String(release.id)) ||
            "Unknown",
          year: release.release_date
            ? String(release.release_date).split("-")[0]
            : "",
          artistSlug:
            artistSlugByRelease.get(String(release.id)) ||
            "",
          releaseType:
            releaseTypeLabelFromActiveTrackCount(
              trackCountByRelease.get(String(release.id)) || 0,
            ) || "Release",
          labelName:
            labelMap.get(String(release.label_id)) ||
            "Independent",
          artworkUrl: release.artwork_url || "",
          trackCount:
            trackCountByRelease.get(String(release.id)) || 0,
          singleTrackSlug: (() => {
            const ids = trackIdsByRelease.get(String(release.id)) || [];
            return ids.length === 1
              ? singleTrackSlugById.get(ids[0]) || null
              : null;
          })(),
          singleTrackArtistSlug: (() => {
            const ids = trackIdsByRelease.get(String(release.id)) || [];
            return ids.length === 1
              ? singleTrackArtistSlugById.get(ids[0]) ||
                  artistSlugByRelease.get(String(release.id)) ||
                  null
              : null;
          })(),
          description: release.description || "",
        })),
      };
    }

    else if (path.startsWith("/genres/")) { const gSlug = path.replace(/^\/genres\//, "").replace(/\/$/, ""); const { data: genre } = await supabase.from("registry_genres").select("id, slug, name, description, status").eq("slug", gSlug).eq("status", "active").maybeSingle(); if (!genre) return jsonResponse({ data: null }, origin, 404); const { data: artistGenreRows } = await supabase.from("wk_import_staging_records").select("mapped_record").eq("target_entity", "artist_genres").eq("target_status", "ready").filter("mapped_record->>genre_slug", "eq", gSlug); const artistSlugsFromStaging = [...new Set((artistGenreRows ?? []).map((r: any) => { const mr = (r.mapped_record || {}) as Record<string, unknown>; return String(mr.artist_slug || ""); }).filter(Boolean))]; let registryArtists: any[] = []; if (artistSlugsFromStaging.length > 0) { const { data: regArtists } = await supabase.from("registry_artists").select("slug, display_name, public_image_url").in("slug", artistSlugsFromStaging).eq("status", "active").limit(18); registryArtists = regArtists ?? []; } let topTracks: any[] = []; if (artistSlugsFromStaging.length > 0) { const publishedChartIds = await loadPublishedChartEditionIds(supabase); if (publishedChartIds.length > 0) { const { data: entries } = await supabase.from("wk_chart_entries_v2").select("track_slug, track_title, artist_name, artwork_url, rank").in("artist_slug", artistSlugsFromStaging).in("edition_id", publishedChartIds).order("rank", { ascending: true }).limit(24); topTracks = entries ?? []; } } const { data: relatedGenres } = await supabase.from("registry_genres").select("slug, name").eq("status", "active").neq("slug", gSlug).limit(8); data = { genre: { id: String(genre.id), slug: String(genre.slug), name: String(genre.name), description: genre.description || null }, artists: registryArtists.map((a: any) => ({ slug: String(a.slug), name: String(a.display_name), imageUrl: a.public_image_url || "" })), topTracks: topTracks.map((t: any) => ({ slug: String(t.track_slug), title: String(t.track_title), artistName: String(t.artist_name), artworkUrl: t.artwork_url || "", peakRank: Number(t.rank) })), relatedGenres: (relatedGenres ?? []).map((g: any) => ({ slug: String(g.slug), name: String(g.name) })) }; }

    else if (path === "/genres" || path === "/genres/") { const { data: genres } = await supabase.from("registry_genres").select("id, slug, name, description, status").eq("status", "active").order("name", { ascending: true }); const { data: artistGenreAll } = await supabase.from("wk_import_staging_records").select("mapped_record").eq("target_entity", "artist_genres").eq("target_status", "ready"); const genreArtistCounts = new Map(); const genreRepresentatives = new Map(); for (const r of (artistGenreAll ?? [])) { const mr = (r.mapped_record || {}) as Record<string, unknown>; const gs = String(mr.genre_slug || ""); const artistName2 = String(mr.artist_slug || "").replace(/-/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase()); if (gs) { genreArtistCounts.set(gs, (genreArtistCounts.get(gs) || 0) + 1); const existing = genreRepresentatives.get(gs) || []; if (existing.length < 4) existing.push(artistName2); genreRepresentatives.set(gs, existing); } } data = { genres: (genres ?? []).map((g: any) => { const gs = String(g.slug); return { id: String(g.id), slug: gs, name: String(g.name), artistCount: genreArtistCounts.get(gs) || 0, trackCount: 0, representativeArtists: genreRepresentatives.get(gs) || [] }; }) }; }

    else if (path.startsWith("/labels/")) {
      const lSlug = path
        .replace(/^\/labels\//, "")
        .replace(/\/$/, "");
      const { data: label } = await supabase
        .from("registry_labels")
        .select("id, slug, name, description, country_code, status")
        .eq("slug", lSlug)
        .eq("status", "active")
        .maybeSingle();

      if (!label) {
        return jsonResponse({ data: null }, origin, 404);
      }

      const labelId = String(label.id);
      const labelName = String(label.name);
      const [byLabelId, byMeta] = await Promise.all([
        supabase
          .from("registry_releases")
          .select("id, slug, title, release_date, release_type, artwork_url, label_id, metadata")
          .eq("label_id", labelId)
          .in("status", ["active", "draft"])
          .order("release_date", { ascending: false })
          .limit(500),
        supabase
          .from("registry_releases")
          .select("id, slug, title, release_date, release_type, artwork_url, label_id, metadata")
          .filter("metadata->>record_label", "eq", labelName)
          .in("status", ["active", "draft"])
          .order("release_date", { ascending: false })
          .limit(500),
      ]);

      const seen = new Set<string>();
      const allLabelReleases: any[] = [];
      for (const row of [
        ...(byLabelId.data ?? []),
        ...(byMeta.data ?? []),
      ]) {
        const id = String(row.id);
        if (seen.has(id)) continue;
        seen.add(id);
        allLabelReleases.push(row);
      }

      const releaseIds = allLabelReleases.map(
        (release: any) => String(release.id),
      );
      const { data: releaseMemberships } = releaseIds.length > 0
        ? await supabase
            .from("registry_release_tracks")
            .select("release_id, track_id")
            .in("release_id", releaseIds)
            .eq("status", "active")
        : { data: [] };

      const releaseTrackCount = new Map<string, number>();
      for (const membership of releaseMemberships ?? []) {
        const releaseId = String(membership.release_id || "");
        if (!releaseId) continue;
        releaseTrackCount.set(
          releaseId,
          (releaseTrackCount.get(releaseId) || 0) + 1,
        );
      }

      const releases = allLabelReleases.filter(
        (release: any) =>
          (releaseTrackCount.get(String(release.id)) || 0) > 1,
      );
      const publicReleaseIds = releases.map(
        (release: any) => String(release.id),
      );

      const artistForRelease = new Map<string, string>();
      if (publicReleaseIds.length > 0) {
        const { data: relArtists } = await supabase
          .from("registry_release_artists")
          .select("release_id, artist_name_text, artist_slug, is_primary, credit_order")
          .in("release_id", publicReleaseIds)
          .eq("status", "active")
          .order("is_primary", { ascending: false })
          .order("credit_order", { ascending: true });

        for (const credit of relArtists ?? []) {
          const releaseId = String(credit.release_id || "");
          if (!releaseId || artistForRelease.has(releaseId)) continue;
          artistForRelease.set(
            releaseId,
            String(
              credit.artist_name_text ||
              credit.artist_slug ||
              "",
            ),
          );
        }
      }

      const rosterMap = new Map<
        string,
        { slug: string; name: string; artworkUrl: string }
      >();
      if (releaseIds.length > 0) {
        const { data: allReleaseArtists } = await supabase
          .from("registry_release_artists")
          .select("artist_slug, artist_name_text, artist_id, release_id")
          .in("release_id", releaseIds)
          .eq("status", "active");

        for (const credit of allReleaseArtists ?? []) {
          const artistSlug = String(credit.artist_slug || "");
          if (!artistSlug || rosterMap.has(artistSlug)) continue;
          rosterMap.set(artistSlug, {
            slug: artistSlug,
            name: String(
              credit.artist_name_text ||
              artistSlug,
            ),
            artworkUrl: "",
          });
        }
      }

      const rosterSlugs = [...rosterMap.keys()];
      if (rosterSlugs.length > 0) {
        const { data: rosterArtists } = await supabase
          .from("registry_artists")
          .select("slug, public_image_url")
          .in("slug", rosterSlugs)
          .eq("status", "active");

        for (const artist of rosterArtists ?? []) {
          const entry = rosterMap.get(String(artist.slug));
          if (entry) {
            entry.artworkUrl =
              artist.public_image_url || "";
          }
        }
      }

      const { data: relatedLabels } = await supabase
        .from("registry_labels")
        .select("slug, name")
        .eq("status", "active")
        .neq("slug", lSlug)
        .limit(8);

      data = {
        label: {
          id: String(label.id),
          slug: String(label.slug),
          name: String(label.name),
          description: label.description || null,
          countryCode: label.country_code || null,
        },
        roster: [...rosterMap.values()],
        releases: releases.map((release: any) => ({
          slug: String(release.slug),
          title: String(release.title),
          releaseDate: release.release_date || "",
          releaseType: String(release.release_type || "album"),
          artworkUrl: release.artwork_url || "",
          trackCount:
            releaseTrackCount.get(String(release.id)) || 0,
          artistName:
            artistForRelease.get(String(release.id)) || "",
        })),
        relatedLabels: (relatedLabels ?? []).map((related: any) => ({
          slug: String(related.slug),
          name: String(related.name),
        })),
      };
    }

    else if (path === "/labels" || path === "/labels/") { const { data: labels } = await supabase.from("registry_labels").select("id, slug, name, country_code, description, status").eq("status", "active").order("name", { ascending: true }).limit(500); data = { labels: (labels ?? []).map((l: any) => ({ id: String(l.id), slug: String(l.slug), name: String(l.name), country: l.country_code || null, logoUrl: null, artistCount: 0, releaseCount: 0, featuredArtists: [], isFeatured: false, description: l.description || null })) }; }

    else if (path.startsWith("/tracks/")) {
      const tSegments = trackPathSegments;
      if (tSegments.length !== 2) {
        return jsonResponse(
          { data: null, meta: { reason: "invalid_track_path" } },
          origin,
          404,
        );
      }

      const urlArtistSlug = tSegments[0] || "";
      const trackSlug = tSegments[1] || "";
      if (!urlArtistSlug || !trackSlug) {
        return jsonResponse(
          { data: null, meta: { reason: "invalid_track_path" } },
          origin,
          404,
        );
      }

      let track: any = null;
      let releaseScopedMembership: any = null;
      const scopedLookup = await findTrackByScopedPublicSlug(
        supabase,
        urlArtistSlug,
        trackSlug,
      );

      if (scopedLookup.matchCount > 1) {
        return jsonResponse(
          {
            data: null,
            meta: {
              reason: "ambiguous_track_slug",
              matchCount: scopedLookup.matchCount,
              identityReviewRequired: true,
            },
          },
          origin,
          409,
        );
      }

      track = scopedLookup.track;

      if (!track) return jsonResponse({ data: null }, origin, 404);
      const trackId = String(track.id);

      let releaseMembership: any =
        releaseScopedMembership ?? null;

      if (!releaseMembership) {
        const { data: membershipRows } = await supabase
          .from("registry_release_tracks")
          .select("release_id, track_number, disc_number")
          .eq("track_id", trackId)
          .eq("status", "active")
          .order("disc_number", { ascending: true })
          .order("track_number", { ascending: true })
          .limit(20);

        if (membershipRows && membershipRows.length > 0) {
          const candidateReleaseIds = [...new Set(membershipRows.map((row: any) => String(row.release_id)).filter(Boolean))];
          const { data: candidateReleases } = candidateReleaseIds.length > 0
            ? await supabase
                .from("registry_releases")
                .select("id, release_type, release_date, status")
                .in("id", candidateReleaseIds)
                .in("status", ["active", "draft"])
            : { data: [] };

          const releaseById = new Map((candidateReleases ?? []).map((releaseRow: any) => [String(releaseRow.id), releaseRow]));
          const longFormTypes = new Set(["album", "ep", "compilation", "mixtape", "soundtrack", "deluxe"]);

          const rankedMemberships = membershipRows
            .map((row: any) => ({
              row,
              release: releaseById.get(String(row.release_id)),
            }))
            .filter((item: any) => item.release)
            .sort((a: any, b: any) => {
              const aType = String(a.release.release_type || "").toLowerCase();
              const bType = String(b.release.release_type || "").toLowerCase();
              const aLongForm = longFormTypes.has(aType) ? 0 : 1;
              const bLongForm = longFormTypes.has(bType) ? 0 : 1;
              if (aLongForm !== bLongForm) return aLongForm - bLongForm;

              const aDate = new Date(String(a.release.release_date || "1900-01-01")).getTime();
              const bDate = new Date(String(b.release.release_date || "1900-01-01")).getTime();
              return bDate - aDate;
            });

          releaseMembership = rankedMemberships[0]?.row || membershipRows[0] || null;
        }
      }

      if (!releaseMembership && track.release_id) {
        releaseMembership = {
          release_id: String(track.release_id),
          track_number: Number(track.track_number || 0),
          disc_number: Number(track.disc_number || 1),
        };
      }

      const releaseIdFromMembership = releaseMembership?.release_id ? String(releaseMembership.release_id) : "";
      const { data: release } = releaseIdFromMembership
        ? await supabase
            .from("registry_releases")
            .select("id, slug, title, release_date, release_type, artwork_url, label_id, metadata")
            .eq("id", releaseIdFromMembership)
            .maybeSingle()
        : { data: null };
      const { data: label } = release && release.label_id ? await supabase.from("registry_labels").select("slug, name, country_code").eq("id", String(release.label_id)).maybeSingle() : { data: null };
      const { data: trackArtists } = await supabase
        .from("registry_track_artists")
        .select("artist_id, artist_name_text, artist_slug, is_primary, is_featured, credit_order, role")
        .eq("track_id", trackId)
        .eq("status", "active")
        .order("credit_order", { ascending: true });
      const trackArtistIds = [...new Set(
        (trackArtists ?? [])
          .map((row: any) => String(row.artist_id || "").trim())
          .filter(Boolean),
      )];
      const { data: trackArtistEntities } = trackArtistIds.length > 0
        ? await supabase
            .from("registry_artists")
            .select("id, artist_type")
            .in("id", trackArtistIds)
            .eq("status", "active")
        : { data: [] };
      const artistTypeById = new Map(
        (trackArtistEntities ?? []).map((artist: any) => [
          String(artist.id),
          String(artist.artist_type || ""),
        ]),
      );
      const releaseTrackCountResult = releaseIdFromMembership ? await supabase.from("registry_release_tracks").select("id", { count: "exact", head: true }).eq("release_id", releaseIdFromMembership).eq("status", "active") : { count: 0 };

      let releaseTracks: any[] = [];
      if (release) {
        const releaseId = String(release.id);
        const { data: relTrackRows } = await supabase.from("registry_release_tracks").select("track_id, track_number, disc_number").eq("release_id", releaseId).eq("status", "active").order("track_number", { ascending: true });
        if (relTrackRows && relTrackRows.length > 0) {
          const relTrackIds = relTrackRows.map((rt: any) => String(rt.track_id));
          const { data: relTracks } = await supabase.from("registry_tracks").select("id, slug, title, duration_ms, artwork_url, preview_url").in("id", relTrackIds).eq("status", "active");
          const trackLookup = new Map((relTracks ?? []).map((t: any) => [String(t.id), t]));
          const { data: relTrackArtists } = await supabase.from("registry_track_artists").select("track_id, artist_name_text, artist_slug, is_primary, is_featured, credit_order").in("track_id", relTrackIds).eq("status", "active").order("credit_order", { ascending: true });
          const artistsByTrack = new Map<string, Array<{ name: string; slug: string; isPrimary: boolean; isFeatured: boolean }>>();
          for (const ta of (relTrackArtists ?? [])) { const tid = String(ta.track_id); if (!artistsByTrack.has(tid)) artistsByTrack.set(tid, []); artistsByTrack.get(tid)!.push({ name: String(ta.artist_name_text || ta.artist_slug || ""), slug: String(ta.artist_slug || ""), isPrimary: Boolean(ta.is_primary), isFeatured: Boolean(ta.is_featured) }); }
          const { data: relPrimaryArtist } = await supabase.from("registry_release_artists").select("artist_name_text, artist_slug").eq("release_id", releaseId).eq("is_primary", true).eq("status", "active").maybeSingle();
          const fallbackArtistName = relPrimaryArtist?.artist_name_text || "";
          const fallbackArtistSlug = relPrimaryArtist?.artist_slug || "";
          releaseTracks = relTrackRows.map((rt: any) => {
            const t = trackLookup.get(String(rt.track_id));
            if (!t) return null;
            const tArtists = artistsByTrack.get(String(t.id)) || [];
            const releasePrimary = tArtists.find((a: any) => a.slug === fallbackArtistSlug && a.isPrimary);
            const firstPrimary = tArtists.find((a: any) => a.isPrimary);
            const firstArtist = tArtists[0];
            const primaryArtist = releasePrimary || firstPrimary || firstArtist;
            const featuredArtists = tArtists.filter((a: any) => a.slug !== (primaryArtist?.slug || "")).map((a: any) => a.name).filter(Boolean);
            const artistStr = featuredArtists.length > 0 ? `${primaryArtist?.name || fallbackArtistName || "Unknown"} (feat. ${featuredArtists.join(", ")})` : (primaryArtist?.name || fallbackArtistName || "Unknown");
            const durationSeconds = t.duration_ms ? Math.round(Number(t.duration_ms) / 1000) : 0;
            return { id: String(t.id), slug: cleanPublicMusicSlug(t.slug || t.id, t.title || "", primaryArtist?.slug || fallbackArtistSlug || ""), title: String(t.title || ""), artist: artistStr, duration: durationSeconds, trackNumber: Number(rt.track_number || 0), artworkUrl: t.artwork_url || "", previewUrl: t.preview_url || undefined };
          }).filter(Boolean);
        }
      }

      const trackMeta = (track.metadata || {}) as Record<string, unknown>;
      const genres2: string[] = Array.isArray(trackMeta.genres) ? (trackMeta.genres as string[]).map(String) : [];
      const publishedChartIds = await loadPublishedChartEditionIds(supabase);
      const { data: chartEntriesList } = publishedChartIds.length > 0
        ? await supabase.from("wk_chart_entries_v2").select("edition_id, rank, previous_rank, movement, track_title, artist_name, artwork_url").eq("canonical_track_id", trackId).in("edition_id", publishedChartIds).order("rank", { ascending: true })
        : { data: [] };
      const editionIds = [...new Set((chartEntriesList ?? []).map((e: any) => String(e.edition_id)).filter(Boolean))];
      let editionMetaBySlug = new Map<string, { editionLabel: string; familySlug: string; slug: string; date: string }>();
      if (editionIds.length > 0) { const { data: editionRows } = await supabase.from("wk_chart_editions_v2").select("id, edition_slug, edition_label, edition_date, program_id").in("id", editionIds).eq("status", "published"); const programIds = [...new Set((editionRows ?? []).map((e: any) => String(e.program_id)).filter(Boolean))]; if (programIds.length > 0) { const { data: programRows } = await supabase.from("wk_chart_programs_v2").select("id, public_slug").in("id", programIds); const publicSlugByProgram = new Map((programRows ?? []).map((p: any) => [String(p.id), String(p.public_slug)])); for (const ed of (editionRows ?? [])) { editionMetaBySlug.set(String(ed.id), { editionLabel: publicEditionLabel(ed) || publicEditionSlug(ed), familySlug: publicSlugByProgram.get(String(ed.program_id)) || "", slug: publicEditionSlug(ed), date: String(ed.edition_date) }); } } }
      let editionLabelsAll: string[] = [];
      if (chartEntriesList && chartEntriesList.length > 0) { const editionIdsArr = [...new Set((chartEntriesList as any[]).map((e: any) => String(e.edition_id)).filter(Boolean))]; if (editionIdsArr.length > 0) { const { data: editionRowsRaw } = await supabase.from("wk_chart_editions_v2").select("id, program_id, edition_label").in("id", editionIdsArr); const elm2 = new Map((editionRowsRaw ?? []).map((e: any) => [String(e.id), publicEditionLabel(e)])); editionLabelsAll = [...new Set((chartEntriesList as any[]).map((e: any) => elm2.get(String(e.edition_id)) || "").filter(Boolean))]; } }
      const { data: historyEntries } = publishedChartIds.length > 0
        ? await supabase.from("wk_chart_entries_v2").select("rank, edition_id, movement, release_date").eq("canonical_track_id", trackId).in("edition_id", publishedChartIds).order("rank", { ascending: true })
        : { data: [] };
      let peakRank: number | null = null; if (historyEntries && historyEntries.length > 0) peakRank = Math.min(...historyEntries.map((e: any) => Number(e.rank || 0)).filter((r: number) => r > 0));
      const bestEntry = chartEntriesList && chartEntriesList.length > 0 ? chartEntriesList[0] : null;
      const chartHistory = (historyEntries ?? []).map((e: any) => Number(e.rank || 0));
      const chartHistoryUnique = chartHistory.filter((r: number, i: number) => chartHistory.indexOf(r) === i).slice(0, 52);
      const allChartAppearances = (chartEntriesList ?? []).map((e: any) => { const meta = editionMetaBySlug.get(String(e.edition_id)); return { editionSlug: meta?.slug || "", editionLabel: meta?.editionLabel || "", familySlug: meta?.familySlug || "", date: meta?.date || "", rank: Number(e.rank || 0), previousRank: e.previous_rank != null ? Number(e.previous_rank) : null, movement: String(e.movement || "same") }; });
      const prevRank = bestEntry && bestEntry.previous_rank != null ? Number(bestEntry.previous_rank) : null;
      const rawMovement = String(bestEntry?.movement || "").toLowerCase();
      let movement: string = ["up", "down", "new", "same"].includes(rawMovement) ? rawMovement : "same";
      let movementAmount = 0; if (bestEntry) { const curr = Number(bestEntry.rank || 0); if (!rawMovement) { if (!prevRank || prevRank <= 0) movement = "new"; else if (curr > 0 && curr < prevRank) { movement = "up"; movementAmount = prevRank - curr; } else if (curr > 0 && curr > prevRank) { movement = "down"; movementAmount = curr - prevRank; } } else if (prevRank && curr > 0) movementAmount = Math.abs(prevRank - curr); }
      const firstChartedDate = (historyEntries ?? []).length > 0 ? (historyEntries as any[])[0].release_date || "" : "";
      const sourceProviders: string[] = Array.isArray(trackMeta.source_providers) ? (trackMeta.source_providers as string[]) : [];
      const artistsWithRoles = (trackArtists ?? []).map((ta: any) => ({
        artistId: String(ta.artist_id || ""),
        name: String(ta.artist_name_text || ta.artist_slug || ""),
        slug: String(ta.artist_slug || ""),
        isPrimary: Boolean(ta.is_primary),
        isFeatured: Boolean(ta.is_featured),
        creditOrder: Number(ta.credit_order || 0),
        role: String(ta.role || "primary"),
        artistType: artistTypeById.get(String(ta.artist_id || "")) || "",
      }));

      const mainArtists = artistsWithRoles
        .filter(isBoundPublicMainArtist)
        .sort(comparePublicTrackArtists);

      if (mainArtists.length === 0) {
        return jsonResponse(
          {
            data: null,
            meta: {
              reason: "main_artist_route_authority_missing",
              identityReviewRequired: true,
            },
          },
          origin,
          409,
        );
      }

      const canonicalMainArtist = mainArtists[0];
      const semanticTrackSlug = cleanPublicMusicSlug(
        track.slug,
        track.title,
        canonicalMainArtist.slug,
      );
      const routeBindings = mainArtists.map((artist, index) => ({
        artistId: artist.artistId,
        artistSlug: artist.slug,
        artistName: artist.name,
        displaySequence: artist.creditOrder,
        isCanonical: index === 0,
        path: `/tracks/${artist.slug}/${semanticTrackSlug}`,
      }));
      const canonicalPath = routeBindings[0].path;
      const provenance = await loadPublicTrackProvenance(
        supabase,
        trackId,
      );
      data = { track: { id: String(track.id), slug: semanticTrackSlug, title: String(track.title), durationMs: track.duration_ms || 0, artworkUrl: track.artwork_url || "", isrc: track.isrc || null, explicit: track.explicit || false, trackNumber: Number(releaseMembership?.track_number || track.track_number || 0), discNumber: Number(releaseMembership?.disc_number || track.disc_number || 0), metadata: track.metadata || {}, status: track.status || "active", previewUrl: track.preview_url || null, appleMusicId: readAppleMusicCatalogId(track), appleMusicCatalogId: readAppleMusicCatalogId(track) }, artists: artistsWithRoles, artist: { slug: canonicalMainArtist.slug, name: canonicalMainArtist.name, imageUrl: bestEntry?.artwork_url || "", artistType: canonicalMainArtist.artistType }, canonicalPath, routeBindings, recordingContributions: provenance.recordingContributions, works: provenance.works, provenanceReceipt: provenance.provenanceReceipt, release: release ? { id: String(release.id), slug: String(release.slug), title: String(release.title), releaseDate: release.release_date || "", releaseType: String(release.release_type || "single"), artworkUrl: release.artwork_url || "", trackCount: releaseTrackCountResult.count || releaseTracks.length || 0, labelName: label?.name || "", labelSlug: label?.slug || "", tracks: releaseTracks } : null, label: label ? { slug: String(label.slug), name: String(label.name), countryCode: label.country_code || null } : null, genres: genres2, chartHistory: chartHistoryUnique, chartAppearances: allChartAppearances, chartAppearanceCount: allChartAppearances.length, peakRank, weeksOnChart: historyEntries ? historyEntries.length : 0, currentRank: bestEntry ? Number(bestEntry.rank) : null, previousRank: prevRank, movement, movementAmount, previewUrl: track.preview_url || null, appleMusicId: readAppleMusicCatalogId(track), appleMusicCatalogId: readAppleMusicCatalogId(track), firstChartedDate, editionLabels: editionLabelsAll, sourceProviders };
    }

    else if (path === "/charts" || path === "/charts/") {
      const { data: programs } = await supabase.from("wk_chart_programs_v2").select("id, public_slug, public_label, source_family_slug, series_slug, market_slug, chart_size, default_period_type, default_methodology_version").order("public_label", { ascending: true });
      const programsWithEditions = await Promise.all((programs ?? []).map(async (p: any) => {
        const { data: editions } = await supabase.from("wk_chart_editions_v2").select("id, program_id, edition_slug, edition_label, edition_date, period_start, period_end, entry_count, status, methodology_version, scoring_policy_version, eligibility_policy_version").eq("program_id", p.id).eq("status", "published").order("edition_date", { ascending: false });
        return { ...buildProgramSummary(p), latestEdition: editions?.length ? buildEditionSummary(editions[0]) : null, archive: (editions ?? []).map(buildEditionSummary) };
      }));
      data = { programs: programsWithEditions };
    }

    else if (path.startsWith("/charts/")) {
      const chartPath = path.replace(/^\/charts\//, "");
      const segments = chartPath.split("/").filter(Boolean);
      const programColumns = "id, public_slug, public_label, source_family_slug, series_slug, market_slug, chart_size, default_period_type, default_methodology_version";
      const editionColumns = "id, program_id, edition_slug, edition_label, edition_date, period_start, period_end, entry_count, status, methodology_version, scoring_policy_version, eligibility_policy_version";
      const entryColumns = "id, rank, previous_rank, movement, artist_slug, track_slug, track_title, artist_name, artwork_url, total_score, canonical_track_id";

      function publicRecordingEnrichment(raw: unknown): Record<string, string | number | string[]> {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
        const data = raw as Record<string, unknown>;
        const result: Record<string, string | number | string[]> = {};
        for (const key of ["isrc","releaseTitle","releaseDate","releaseType","label","distributor"]) {
          const value = data[key];
          if (typeof value === "string" && value.length <= 500 && !/https?:\/\/|<[^>]*>/i.test(value)) result[key] = value;
        }
        if (typeof data.durationMs === "number" && Number.isSafeInteger(data.durationMs) && data.durationMs > 0) result.durationMs = data.durationMs;
        for (const key of ["credit","context"]) {
          const value = data[key];
          if (Array.isArray(value) && value.length <= 50 && value.every(v => typeof v === "string" && v.length <= 500 && !/https?:\/\/|<[^>]*>/i.test(v))) result[key] = value;
        }
        return result;
      }
      async function loadRecordingProjection(edition: any) {
        const { data: projection, error } = await supabase.rpc("charts2_public_recording_projection_v2", { p_edition_id: edition.id });
        if (error) throw new Error("Public recording edition projection unavailable");
        if (projection === null) return null;
        if (!projection || !projection.edition || !Array.isArray(projection.entries) || projection.entries.length !== 100 || projection.edition.comparisonAvailable !== true && projection.edition.comparisonAvailable !== false || projection.edition.date !== edition.edition_date) throw new Error("Invalid public recording edition projection");
        // Deliberate public schema. Never spread private projection payloads.
        const published = projection.edition;
        // Internal qualification only: never transmit provider depths or scoring inputs.
        const sourceCoverage = Array.isArray(published.sourceCoverage) ? published.sourceCoverage.map((row: any) => ({
          sourceKey: row.sourceKey, expectedDepth: row.expectedDepth, observedDepth: row.observedDepth,
        })) : [];
        const coverage = charts2SourceSetCoverage(sourceCoverage.map((row: any) => ({
          source_key: row.sourceKey, expected_depth: row.expectedDepth, observed_depth: row.observedDepth,
          observed_status: row.expectedDepth===row.observedDepth?"succeeded":"partial_depth",
        })));
        if (coverage.state==="hold") throw new Error("Invalid public recording source coverage");
        return { edition: { ...buildEditionSummary(edition), comparisonAvailable: published.comparisonAvailable, newCount: published.newCount ?? null, droppedCount: published.droppedCount ?? null },
          entries: projection.entries.map((row: any) => ({
            id: `${publicEditionSlug(edition)}-${String(row.rank).padStart(3,"0")}`, rank: row.rank, previousRank: row.previousRank,
            movement: row.movement, comparisonAvailable: row.comparisonAvailable, recordingGoverned: true,
            peakPosition: row.peakPosition, editionAppearances: row.editionAppearances,
            trackSlug: row.trackSlug, trackTitle: row.trackTitle, canonicalTrackId: row.canonicalTrackId,
            artistNames: row.artistNames, artistSlugs: row.artistSlugs, artworkUrl: row.artworkUrl,
            researchEnrichment: publicRecordingEnrichment(row.researchEnrichment),
          })) };
      }

      async function loadProgram(cslug: string, marketSlug?: string | null) {
        const slug = String(cslug || "").trim().toLowerCase();
        const market = String(marketSlug || "").trim().toLowerCase();

        const { data: programs, error } = await supabase
          .from("wk_chart_programs_v2")
          .select(programColumns)
          .limit(200);

        if (error) {
          console.error("chart program lookup failed", {
            slug,
            market,
            message: error.message,
            details: error.details,
            hint: error.hint,
          });
          return null;
        }

        const rows = programs ?? [];

        return rows.find((program: any) => {
          const aliases = [
            program.public_slug,
            program.source_family_slug,
            program.series_slug,
            program.id,
          ].map((value) => String(value || "").trim().toLowerCase()).filter(Boolean);

          const programMarket = String(program.market_slug || "").trim().toLowerCase();

          return aliases.includes(slug) && (!market || programMarket === market);
        }) ?? null;
      }

      async function loadPublishedEditions(programId: string) {
        const { data: editions } = await supabase
          .from("wk_chart_editions_v2")
          .select(editionColumns)
          .eq("program_id", programId)
          .eq("status", "published")
          .order("edition_date", { ascending: false });
        return editions ?? [];
      }

      async function loadProgramPayload(program: any) {
        const editions = await loadPublishedEditions(program.id);
        const latestEdition = editions.length > 0 ? buildEditionSummary(editions[0]) : null;
        return {
          program: {
            ...buildProgramSummary(program),
            latestEdition,
            archive: editions.map((e: any) => buildEditionSummary(e)),
          },
        };
      }

      async function loadLatestPayload(cslug: string, marketSlug?: string | null) {
        const program = await loadProgram(cslug, marketSlug);
        if (!program) return null;
        const editions = await loadPublishedEditions(program.id);
        if (!editions.length) return { notFound: "No editions found" };
        const edition = editions[0];
        if (isGovernedRecordingEdition(edition)) {
          const projection = await loadRecordingProjection(edition);
          return projection ? { program: buildProgramSummary(program), ...projection } : { notFound: "Edition not found" };
        }
        const { data: entries } = await supabase
          .from("wk_chart_entries_v2")
          .select(entryColumns)
          .eq("edition_id", edition.id)
          .order("rank", { ascending: true })
          .limit(150);
        return {
          program: buildProgramSummary(program),
          edition: buildEditionSummary(edition),
          entries: (await resolvePublicChartEntryArtists(supabase, entries ?? [])).map(buildEntryItem),
        };
      }

      async function loadEditionPayload(cslug: string, editionSlug: string, marketSlug?: string | null) {
        const program = await loadProgram(cslug, marketSlug);
        if (!program) return null;

        const lookup = supabase
          .from("wk_chart_editions_v2")
          .select(editionColumns)
          .eq("program_id", program.id)
          .eq("status", "published");
        const isDate = program.id === "top100" && /^\d{4}-\d{2}-\d{2}$/.test(editionSlug);
        // Governed public dates are canonical. Legacy rows keep their stored slug.
        const { data: editions, error } = await (isDate ? lookup.or(`edition_slug.eq.${editionSlug},and(id.like.charts2-recording-*,edition_date.eq.${editionSlug})`) : lookup.eq("edition_slug", editionSlug))
          .order("updated_at", { ascending: false, nullsFirst: false })
          .order("created_at", { ascending: false, nullsFirst: false })
          .limit(1);

        if (error) {
          console.error("chart edition lookup failed", {
            programId: program.id,
            editionSlug,
            marketSlug,
            message: error.message,
            details: error.details,
            hint: error.hint,
          });
          return { notFound: "Edition not found" };
        }

        const edition = editions?.[0];
        if (!edition) return { notFound: "Edition not found" };

        if (isGovernedRecordingEdition(edition)) {
          const projection = await loadRecordingProjection(edition);
          return projection ? { program: buildProgramSummary(program), edition: projection.edition } : { notFound: "Edition not found" };
        }
        return { program: buildProgramSummary(program), edition: buildEditionSummary(edition) };
      }

      async function loadEntriesPayload(cslug: string, editionSlug: string, marketSlug?: string | null) {
        const program = await loadProgram(cslug, marketSlug);
        if (!program) return null;

        const lookup = supabase
          .from("wk_chart_editions_v2")
          .select(editionColumns + ", updated_at, created_at")
          .eq("program_id", program.id)
          .eq("status", "published");
        const isDate = program.id === "top100" && /^\d{4}-\d{2}-\d{2}$/.test(editionSlug);
        // Governed public dates are canonical. Legacy rows keep their stored slug.
        const { data: editions, error } = await (isDate ? lookup.or(`edition_slug.eq.${editionSlug},and(id.like.charts2-recording-*,edition_date.eq.${editionSlug})`) : lookup.eq("edition_slug", editionSlug))
          .order("updated_at", { ascending: false, nullsFirst: false })
          .order("created_at", { ascending: false, nullsFirst: false })
          .limit(1);

        if (error) {
          console.error("chart entries edition lookup failed", {
            programId: program.id,
            editionSlug,
            marketSlug,
            message: error.message,
            details: error.details,
            hint: error.hint,
          });
          return { notFound: "Edition not found" };
        }

        const edition = editions?.[0];
        if (!edition) return { notFound: "Edition not found" };
        if (isGovernedRecordingEdition(edition)) {
          const projection = await loadRecordingProjection(edition);
          return projection ? { entries: projection.entries } : { notFound: "Edition not found" };
        }

        const { data: entries } = await supabase
          .from("wk_chart_entries_v2")
          .select(entryColumns)
          .eq("edition_id", edition.id)
          .order("rank", { ascending: true })
          .limit(150);

        return { entries: (await resolvePublicChartEntryArtists(supabase, entries ?? [])).map(buildEntryItem) };
      }

      if (segments.length === 1) {
        const [cslug] = segments;
        const program = await loadProgram(cslug);
        if (!program) return jsonResponse({ error: "Not found" }, origin, 404);
        data = await loadProgramPayload(program);
      }

      else if (segments.length === 2) {
        const [cslug, second] = segments;

        if (second === "latest") {
          const latest = await loadLatestPayload(cslug);
          if (!latest) return jsonResponse({ error: "Not found" }, origin, 404);
          if ((latest as any).notFound) return jsonResponse({ error: (latest as any).notFound }, origin, 404);
          data = latest;
        } else {
          const marketProgram = await loadProgram(cslug, second);
          if (marketProgram) {
            data = await loadProgramPayload(marketProgram);
          } else {
            const edition = await loadEditionPayload(cslug, second);
            if (!edition) return jsonResponse({ error: "Not found" }, origin, 404);
            if ((edition as any).notFound) return jsonResponse({ error: (edition as any).notFound }, origin, 404);
            data = edition;
          }
        }
      }

      else if (segments.length === 3) {
        const [cslug, second, third] = segments;

        if (third === "entries") {
          const entries = await loadEntriesPayload(cslug, second);
          if (!entries) return jsonResponse({ error: "Not found" }, origin, 404);
          if ((entries as any).notFound) return jsonResponse({ error: (entries as any).notFound }, origin, 404);
          data = entries;
        } else if (third === "latest") {
          const latest = await loadLatestPayload(cslug, second);
          if (!latest) return jsonResponse({ error: "Not found" }, origin, 404);
          if ((latest as any).notFound) return jsonResponse({ error: (latest as any).notFound }, origin, 404);
          data = latest;
        } else {
          const edition = await loadEditionPayload(cslug, third, second);
          if (!edition) return jsonResponse({ error: "Not found" }, origin, 404);
          if ((edition as any).notFound) return jsonResponse({ error: (edition as any).notFound }, origin, 404);
          data = edition;
        }
      }

      else if (segments.length === 4 && segments[3] === "entries") {
        const [cslug, marketSlug, editionSlug] = segments;
        const entries = await loadEntriesPayload(cslug, editionSlug, marketSlug);
        if (!entries) return jsonResponse({ error: "Not found" }, origin, 404);
        if ((entries as any).notFound) return jsonResponse({ error: (entries as any).notFound }, origin, 404);
        data = entries;
      }

      else {
        return jsonResponse({ error: "Not found" }, origin, 404);
      }
    }

    else { return jsonResponse({ error: "Not found" }, origin, 404); }

    return jsonResponse({ data }, origin);
  } catch (err) {
    if (deadline.aborted) {
      return new Response(JSON.stringify({ error: "Public read deadline exceeded" }), {
        status: 503,
        headers: { ...fullHeaders(origin), "Retry-After": "2" },
      });
    }
    const message = err instanceof Error ? err.message : "Unknown error";
    return jsonResponse({ error: message }, origin, 500);
  }
  } finally {
    inFlightPublicReads -= 1;
  }
});
