import { ROUTING_FILES, writeRoutingArtifacts } from "./governed-origin-routing.mjs";
import fs from "node:fs";
import {semanticBlock} from './governed-semantic-publication.mjs';
import {semanticMeta,injectSemantic} from './governed-semantic-seal.mjs';
import { INVENTORY_FILE, NONINDEX_UTILITY_PATHS, makeInventory, auditInventory } from "./governed-artifact-inventory.mjs";
import { PUBLICATION_EVIDENCE_PROTOCOL, assertPublicationFresh } from "./governed-publication-evidence.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const SITE_NAME = "WAKILISHA";
const SITE_URL = "https://wakilisha.africa";
const DEFAULT_IMAGE = `${SITE_URL}/assets/logos/wakilisha-social-card.png`;
const BRAND_LOGO = `${SITE_URL}/assets/logos/wakilisha-organization-logo.png`;
const DEFAULT_DESCRIPTION =
  "WAKILISHA maps African music culture through charts, artists, releases, Playlists, guides, and stories from the continent and diaspora.";

const DIST_DIR = path.resolve("dist");
const INDEX_PATH = path.join(DIST_DIR, "index.html");
const ROUTE_MANIFEST_PATH = path.resolve("public/seo-prerender-routes.txt");
const DB_METADATA_OUTPUT_PATH = path.join(DIST_DIR, "seo-metadata-manifest.json");

let DB_METADATA_BY_PATH = new Map();
let semanticStories = new Map(), semanticRoutes = new Set(), semanticCache = new Map();
function routeSemantic(pagePath,model){
  const route=cleanPath(pagePath);
  if(!semanticRoutes.has(route)||route==='/sitemap.html')return '';
  if(!semanticCache.has(route))semanticCache.set(route,semanticBlock({route,model:model||mergeDbMetadata(modelFromPath(route),route),story:semanticStories.get(route),metadata:DB_METADATA_BY_PATH,stories:semanticStories,routes:semanticRoutes}));
  return semanticCache.get(route);
}
let ARTICLE_IMAGE_BY_PATH = new Map();
let ARTICLE_METADATA_BY_PATH = new Map();
let ARTIST_METADATA_BY_PATH = new Map();
let RELEASE_METADATA_BY_PATH = new Map();
let TRACK_METADATA_BY_PATH = new Map();
let CHART_METADATA_BY_PATH = new Map();
const NON_CANONICAL_PUBLIC_PATHS = new Set();

const EXTRA_NOINDEX_PATHS = [
  "/search",
  "/admin",
  "/admin/settings",
  "/admin/settings/seo",
  "/auth",
  "/profile",
  "/player/full",
  "/preview",
];

const STATIC_ROUTES = {
  "/": {
    title: "African music charts, stories and culture",
    description: DEFAULT_DESCRIPTION,
    robots: "index, follow",
    ogType: "website",
    kind: "home",
  },
  "/magazine": {
    title: "African music stories and culture",
    description: DEFAULT_DESCRIPTION,
    robots: "index, follow",
    ogType: "website",
    kind: "collection",
  },
  "/charts/methodology": {
    title: "Chart methodology",
    description: "Understand what the WAKILISHA Kenya Top 100 measures, how rankings are determined and how to interpret chart history.",
    robots: "index, follow",
    ogType: "website",
    kind: "utility",
  },
  "/charts": {
    title: "African music charts",
    description: "Explore WAKILISHA charts across African music scenes, markets, artists, tracks, and releases.",
    robots: "index, follow",
    ogType: "website",
    kind: "collection",
  },
  "/artists": {
    title: "African artists",
    description: "Discover artists shaping African music, from emerging voices to established names across the continent and diaspora.",
    robots: "index, follow",
    ogType: "website",
    kind: "collection",
  },
  "/artist-studio": {
    title: "Artist Studio",
    description: "Find your Artist in the WAKILISHA Registry, claim your profile, submit music, and manage your Artist presence.",
    robots: "index, follow",
    ogType: "website",
    kind: "utility",
  },
  "/releases": {
    title: "African music releases",
    description: "Browse albums, EPs, singles, and releases from artists across African music culture.",
    robots: "index, follow",
    ogType: "website",
    kind: "collection",
  },
  "/playlists": {
    title: "Playlists",
    description: "Curated Playlists from WAKILISHA. New releases, deep cuts, scenes, moods, and moments worth hearing.",
    robots: "index, follow",
    ogType: "website",
    kind: "collection",
  },
  "/genres": {
    title: "Genres",
    description: "Explore African music genres, scenes, sounds, and cultural movements on WAKILISHA.",
    robots: "index, follow",
    ogType: "website",
    kind: "collection",
  },
  "/labels": {
    title: "Labels",
    description: "Explore record labels and music companies connected to African music culture.",
    robots: "index, follow",
    ogType: "website",
    kind: "collection",
  },
  "/briefings": {
    title: "Email briefings and newsletters",
    description: "Subscribe to WAKILISHA briefings and newsletters covering charts, artists, field guides, labels, scenes, language, memory, and African creative life.",
    robots: "index, follow",
    ogType: "website",
    kind: "collection",
  },
  "/guides": {
    title: "Guides",
    description: "Read WAKILISHA guides for navigating African music scenes, artists, songs, releases, and culture.",
    robots: "index, follow",
    ogType: "website",
    kind: "collection",
  },
  "/categories": {
    title: "Categories",
    description: "Browse WAKILISHA stories and culture coverage by category.",
    robots: "index, follow",
    ogType: "website",
    kind: "collection",
  },
  "/tags": {
    title: "Tags",
    description: "Browse WAKILISHA stories and culture coverage by tag.",
    robots: "index, follow",
    ogType: "website",
    kind: "collection",
  },
  "/about": {
    title: "About",
    description: "Learn about WAKILISHA and how it maps African music culture through data, stories, and context.",
    robots: "index, follow",
    ogType: "website",
    kind: "utility",
  },
  "/contact": {
    title: "Contact",
    description: "Contact WAKILISHA for editorial, partnerships, corrections, and platform enquiries.",
    robots: "index, follow",
    ogType: "website",
    kind: "utility",
  },
  "/faqs": {
    title: "FAQs",
    description: "Frequently asked questions about WAKILISHA, charts, registry pages, music coverage, and platform features.",
    robots: "index, follow",
    ogType: "website",
    kind: "utility",
  },
  "/privacy": {
    title: "Privacy Policy",
    description: "Read the WAKILISHA privacy policy.",
    robots: "index, follow",
    ogType: "website",
    kind: "legal",
  },
  "/terms": {
    title: "Terms",
    description: "Read the WAKILISHA terms of use.",
    robots: "index, follow",
    ogType: "website",
    kind: "legal",
  },
  "/api-docs": {
    title: "API Docs",
    description: "Explore WAKILISHA public API documentation.",
    robots: "index, follow",
    ogType: "website",
    kind: "utility",
  },
  "/sitemap.html": {
    title: "Sitemap",
    description: "Links to public WAKILISHA pages.",
    robots: "index, follow",
    ogType: "website",
    kind: "utility",
  },
  "/search": {
    title: "Search",
    description: "Search WAKILISHA artists, tracks, releases, charts, guides, and stories.",
    robots: "noindex, follow",
    ogType: "website",
    kind: "utility",
  },
};

function readEnvFileValue(key) {
  for (const fileName of [".env.local", ".env"]) {
    const filePath = path.resolve(fileName);
    if (!fs.existsSync(filePath)) continue;

    const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;

      const [name, ...rest] = trimmed.split("=");
      if (name.trim() !== key) continue;

      return rest.join("=").trim().replace(/^["']|["']$/g, "");
    }
  }

  return "";
}

function envValue(key) {
  return process.env[key] || readEnvFileValue(key) || "";
}

const PRERENDER_FETCH_TIMEOUT_MS = Math.max(
  1000,
  Number(
    envValue("SEO_PRERENDER_FETCH_TIMEOUT_MS")
      || 5000,
  ),
);

const PRERENDER_MANIFEST_TIMEOUT_MS = Math.max(
  PRERENDER_FETCH_TIMEOUT_MS,
  Number(
    envValue("SEO_PRERENDER_MANIFEST_TIMEOUT_MS")
      || 60000,
  ),
);

const PRERENDER_MANIFEST_RETRY_COUNT = Math.max(
  1,
  Number(
    envValue("SEO_PRERENDER_MANIFEST_RETRY_COUNT")
      || 3,
  ),
);

function writeDbMetadataManifest(metadata = {}) {
  fs.mkdirSync(path.dirname(DB_METADATA_OUTPUT_PATH), { recursive: true });
  fs.writeFileSync(DB_METADATA_OUTPUT_PATH, JSON.stringify(metadata, null, 2) + "\n");
}

function mapFromDbMetadata(metadata = {}) {
  const entries = Object.entries(metadata).map(([routePath, value]) => [cleanPath(routePath), value]);
  return new Map(entries);
}

async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(
  url,
  options = {},
  timeoutMs = PRERENDER_FETCH_TIMEOUT_MS,
) {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    timeoutMs,
  );

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDbMetadataManifest() {
  const explicitUrl = envValue("SEO_METADATA_MANIFEST_URL");
  const supabaseUrl = envValue("VITE_PUBLIC_SUPABASE_URL").replace(/\/+$/, "");
  const anonKey = envValue("VITE_PUBLIC_SUPABASE_ANON_KEY");
  const metadataUrl = explicitUrl || (supabaseUrl ? `${supabaseUrl}/functions/v1/seo-sitemap-admin?action=metadata` : "");

  if (!metadataUrl) {
    writeDbMetadataManifest({});
    console.warn("SEO metadata manifest skipped: no SEO_METADATA_MANIFEST_URL or VITE_PUBLIC_SUPABASE_URL.");
    return new Map();
  }

  let lastError = null;

  for (let attempt = 1; attempt <= PRERENDER_MANIFEST_RETRY_COUNT; attempt += 1) {
    try {
      const response = await fetchWithTimeout(
        metadataUrl,
        {
          headers: {
            Accept: "application/json",
            ...(anonKey ? { apikey: anonKey, Authorization: `Bearer ${anonKey}` } : {}),
          },
        },
        PRERENDER_MANIFEST_TIMEOUT_MS,
      );

      if (!response.ok) {
        lastError = new Error(`${response.status} ${response.statusText}`);
      } else {
        const payload = await response.json();
        const metadata = payload?.data?.metadata || payload?.metadata || {};
        const entries = mapFromDbMetadata(metadata);

        writeDbMetadataManifest(metadata);

        console.log(`SEO metadata manifest loaded: ${entries.size.toLocaleString()} entries.`);
        return entries;
      }
    } catch (error) {
      lastError = error;
    }

    if (attempt < PRERENDER_MANIFEST_RETRY_COUNT) {
      const waitMs = attempt * 1000;
      console.warn(
        `SEO metadata manifest retry ${attempt}/${PRERENDER_MANIFEST_RETRY_COUNT} failed: ${
          lastError instanceof Error ? lastError.message : String(lastError)
        }`,
      );
      await sleep(waitMs);
    }
  }

  writeDbMetadataManifest({});
  console.warn(
    `SEO metadata manifest unavailable after ${PRERENDER_MANIFEST_RETRY_COUNT} attempt(s): ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`,
  );
  return new Map();
}


function publicContentHeaders(anonKey) {
  return {
    Accept: "application/json",
    ...(anonKey ? { apikey: anonKey, Authorization: `Bearer ${anonKey}` } : {}),
  };
}

function articlePathFromSlug(slug) {
  const clean = String(slug || "").trim().replace(/^\/+|\/+$/g, "");
  return clean ? `/magazine/${clean}` : "";
}

function publicArticleImage(article) {
  if (!article || typeof article !== "object") return "";

  const seo = article.seo && typeof article.seo === "object" ? article.seo : {};
  const meta = article.metadata && typeof article.metadata === "object" ? article.metadata : {};

  return firstNonEmpty(
    article.heroUrl,
    article.heroImageUrl,
    article.hero_image_url,
    article.image,
    article.imageUrl,
    article.featuredImageUrl,
    article.featured_image_url,
    article.coverImageUrl,
    article.cover_image_url,
    article.thumbnailUrl,
    article.thumbnail_url,
    seo.image,
    seo.imageUrl,
    seo.ogImage,
    seo.og_image,
    meta.image,
    meta.imageUrl,
    meta.heroUrl,
    meta.hero_image_url,
    meta.featured_image_url,
  );
}

async function fetchArticleManifests() {
  const supabaseUrl = envValue("VITE_PUBLIC_SUPABASE_URL").replace(/\/+$/, "");
  const anonKey = envValue("VITE_PUBLIC_SUPABASE_ANON_KEY");
  const explicitBase = envValue("VITE_PUBLIC_API_BASE").replace(/\/+$/, "");
  const apiBase = explicitBase || (supabaseUrl ? `${supabaseUrl}/functions/v1/public-content-read` : "");

  if (!apiBase) {
    console.warn("Article manifests skipped: no VITE_PUBLIC_API_BASE or VITE_PUBLIC_SUPABASE_URL.");
    return {
      imageByPath: new Map(),
      metadataByPath: new Map(),
    };
  }

  let lastError = null;
  for (let attempt = 1; attempt <= PRERENDER_MANIFEST_RETRY_COUNT; attempt += 1) {
    try {
      const response = await fetchWithTimeout(`${apiBase}/magazine?limit=1000`, {
      headers: publicContentHeaders(anonKey),
    });

    if (!response.ok) {
      throw new Error(`${response.status} ${response.statusText}`);
    }

    const payload = await response.json();
    const stories =
      payload?.data?.stories ||
      payload?.stories ||
      payload?.data ||
      [];

    const {imageByPath, metadataByPath} = articleManifestsFromRows(
      Array.isArray(stories) ? stories : [],
    );

    console.log(`Article image manifest loaded: ${imageByPath.size.toLocaleString()} article images.`);
    console.log(`Article metadata manifest loaded: ${metadataByPath.size.toLocaleString()} article rows.`);

    if (imageByPath.size === 0) {
      throw new Error("Article response contained no preloadable hero image authority");
    }
    return { imageByPath, metadataByPath };
    } catch (error) {
      lastError = error;
    }
    if (attempt < PRERENDER_MANIFEST_RETRY_COUNT) {
      console.warn(`Article manifest retry ${attempt}/${PRERENDER_MANIFEST_RETRY_COUNT} failed: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
      await sleep(attempt * 1000);
    }
  }
  throw new Error(`Article prerender manifest unavailable after ${PRERENDER_MANIFEST_RETRY_COUNT} attempt(s); refusing partial SEO output: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}


/**
 * Governing rule: offline publication inputs are separately acquired and
 * pinned. Loading them never grants publication/activation authority.
 * A source scan ALONE is not a complete route publication receipt.
 */
function readGovernedOfflineProjection(options = process.env) {
  const filename = options.WAKILISHA_GOVERNED_SEO_PROJECTION;
  const expectedSha = String(options.WAKILISHA_GOVERNED_SEO_PROJECTION_SHA256 || "").toLowerCase();
  const acceptedSourceEpoch = String(options.WAKILISHA_APPROVED_SOURCE_EPOCH || "").toLowerCase();
  const acceptedScanSha = String(options.WAKILISHA_APPROVED_SOURCE_SCAN_SHA256 || "").toLowerCase();
  const isDigest = (value) => /^[a-f0-9]{64}$/.test(value);

  if (typeof filename !== "string" || !path.isAbsolute(filename)) {
    throw new Error("Governed SEO input requires an absolute projection file path");
  }
  if (![expectedSha, acceptedSourceEpoch, acceptedScanSha].every(isDigest)) {
    throw new Error("Governed SEO projection, epoch and source scan require independent SHA-256 pins");
  }
  const stat = fs.lstatSync(filename, { throwIfNoEntry: false });
  if (!stat || !stat.isFile() || stat.isSymbolicLink() || stat.size > 32 * 1024 * 1024) {
    throw new Error("Missing, unsafe or oversized governed SEO input");
  }
  const bytes = fs.readFileSync(filename);
  if (crypto.createHash("sha256").update(bytes).digest("hex") !== expectedSha) {
    throw new Error("Governed SEO input checksum mismatch");
  }
  const projection = JSON.parse(bytes.toString("utf8"));
  if (!projection || typeof projection !== "object" || Array.isArray(projection) ||
      ![1,2].includes(projection.format) || projection.origin !== SITE_URL || projection.complete !== true ||
      projection.sourceEpoch !== acceptedSourceEpoch ||
      projection.sourceScanSha256 !== acceptedScanSha) {
    throw new Error("Incomplete or unapproved governed SEO source epoch");
  }
  if (projection.format===2) {
    if (projection.generatedFrom!=="managed-source-replay-and-readonly-publication-projections" ||
        projection.publicationEvidenceProtocol!==PUBLICATION_EVIDENCE_PROTOCOL || projection.publicationActivationAuthority!==false) {
      throw new Error("Missing restricted publication evidence authority");
    }
    const captured=Date.parse(projection.capturedAt);
    if (!Number.isFinite(captured) || new Date(captured).toISOString()!==projection.capturedAt || captured>Date.now()) throw new Error("Invalid full-source capture timestamp");
    if (Date.parse(projection.sourceEvidenceValidUntil)-captured>900000) throw new Error("Invalid full-source evidence validity interval");
    assertPublicationFresh(projection.sourceEvidenceValidUntil,captured);
    assertPublicationFresh(projection.sourceEvidenceValidUntil);
  } else if (projection.generatedFrom==="managed-source-replay-and-readonly-publication-projections" || Object.hasOwn(projection,"sourceEvidenceValidUntil") || Object.hasOwn(projection,"publicationEvidenceProtocol")) {
    throw new Error("Legacy full-source projection requires restricted evidence recapture");
  }
  for (const name of ["metadata", "artists", "releases", "tracks", "charts"]) {
    if (!projection[name] || typeof projection[name] !== "object" || Array.isArray(projection[name])) {
      throw new Error("Incomplete governed SEO projection surface: " + name);
    }
  }
  if (!Array.isArray(projection.articles) || !projection.articles.length || !Array.isArray(projection.nonCanonicalPaths)) {
    throw new Error("Incomplete governed SEO Article or canonical route projection");
  }
  const allRoutes = [
    ...Object.keys(projection.metadata),
    ...Object.keys(projection.artists),
    ...Object.keys(projection.releases),
    ...Object.keys(projection.tracks),
    ...Object.keys(projection.charts),
    ...projection.nonCanonicalPaths,
  ];
  for (const route of allRoutes) {
    if (typeof route !== "string" || !/^\/[a-zA-Z0-9/._-]{0,319}$/.test(route) ||
        route.includes("//") || (route !== "/" && route.endsWith("/")) ||
        route.split("/").some(part => part === "." || part === "..")) {
      throw new Error("Unsafe or noncanonical governed SEO route: " + String(route));
    }
  }
  const articlePaths = new Set();
  for (const article of projection.articles) {
    const articlePath = articlePathFromSlug(article?.slug);
    if (!articlePath || articlePaths.has(articlePath) ||
        !/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(String(article?.slug || ""))) {
      throw new Error("Duplicate or unsafe governed Article identity");
    }
    articlePaths.add(articlePath);
    const selectedImage = firstNonEmpty(article.heroUrl, article.hero_image_url, article.heroImageUrl);
    if (selectedImage) {
      let url;
      try {url = new URL(selectedImage);} catch {throw new Error("Invalid Article selected Media URL: " + articlePath);}
      if (url.protocol !== "https:" || url.username || url.password) {
        throw new Error("Nonpublic Article selected Media URL: " + articlePath);
      }
    }
    const published = projection.metadata[articlePath];
    if (!published || published.sourceTable !== "wk_article_publication_snapshots" ||
        String(published.sourceId || "") !== String(article.id || "")) {
      throw new Error("Governed Article source must match the active immutable publication snapshot: " + articlePath);
    }
  }
  const publishedRouteCount = Object.values(projection.metadata)
    .filter(row => row?.sourceTable === "wk_article_publication_snapshots").length;
  if (publishedRouteCount !== projection.articles.length) {
    throw new Error("Governed Article metadata/list membership divergence");
  }
  return projection;
}

function articleManifestsFromRows(stories) {
  const imageByPath = new Map();
  const metadataByPath = new Map();
  for (const story of stories) {
    const slug = firstNonEmpty(story.slug, story.path, story.url);
    const pagePath = articlePathFromSlug(slug);
    if (!pagePath) continue;
    const cleanPagePath = cleanPath(pagePath);
    const image = publicArticleImage(story);
    if (image) imageByPath.set(cleanPagePath, image);
    metadataByPath.set(cleanPagePath, {
      id: firstNonEmpty(story.id),
      slug: firstNonEmpty(story.slug),
      title: firstNonEmpty(story.title),
      description: firstNonEmpty(story.dek, story.description, story.excerpt),
      author: firstNonEmpty(story.author, story.authorName, story.byline),
      authorAuthority: Object.hasOwn(story,"articleId") && Object.hasOwn(story,"versionId"),
      authorPersonPath: firstNonEmpty(story.authorPersonPath, story.author_person_path),
      authorOrganizationPath: firstNonEmpty(story.authorOrganizationPath, story.author_organization_path),
      date: firstNonEmpty(story.date, story.publishedAt, story.datePublished),
      modifiedAt: firstNonEmpty(story.modifiedAt, story.updatedAt, story.dateModified),
      image,
    });
  }
  return {imageByPath, metadataByPath};
}

function assertFreshGovernedViteShell(root = DIST_DIR) {
  const stack = [root];
  const forbidden = new Set([
    "seo-metadata-manifest.json",
    "public-magazine-fallback.json",
    "sitemap.xml",
    "wakilisha-accepted-prerender-index.json",
    "sitemap.html",
    INVENTORY_FILE,
    ...ROUTING_FILES,
  ]);
  while (stack.length) {
    const directory = stack.pop();
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const absolute = path.join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error("Governed source shell contains a symlink");
      if (entry.isDirectory()) {stack.push(absolute); continue;}
      const relative = path.relative(root, absolute).replaceAll(path.sep, "/");
      if ((entry.name === "index.html" && relative !== "index.html") ||
          forbidden.has(relative)) {
        throw new Error("Governed candidate requires a fresh Vite shell, not a prior SEO snapshot: " + relative);
      }
    }
  }
}

function activateGovernedOfflineProjection(projection) {
  DB_METADATA_BY_PATH = mapFromDbMetadata(projection.metadata);
  semanticStories=new Map(projection.articles.map(story=>['/magazine/'+story.slug,story]));
  semanticRoutes=new Set(projection.format===2?Object.keys(projection.metadata):[]);
  semanticCache=new Map();
  const articleManifests = articleManifestsFromRows(projection.articles);
  ARTICLE_IMAGE_BY_PATH = articleManifests.imageByPath;
  ARTICLE_METADATA_BY_PATH = articleManifests.metadataByPath;
  ARTIST_METADATA_BY_PATH = mapFromDbMetadata(projection.artists);
  RELEASE_METADATA_BY_PATH = mapFromDbMetadata(projection.releases);
  TRACK_METADATA_BY_PATH = mapFromDbMetadata(projection.tracks);
  CHART_METADATA_BY_PATH = mapFromDbMetadata(projection.charts);
  NON_CANONICAL_PUBLIC_PATHS.clear();
  for (const p of projection.nonCanonicalPaths) NON_CANONICAL_PUBLIC_PATHS.add(cleanPath(p));
  return articleManifests.imageByPath.size;
}

function mergeDbMetadata(model, pagePath) {
  const db = DB_METADATA_BY_PATH.get(cleanPath(pagePath));
  if (!db || typeof db !== "object") return model;

  // Only DB-backed entries should override local static SEO copy.
  // Static sitemap rows from the Edge Function do not have a source table/id and
  // are intentionally generic, so keep the richer local metadata for those.
  if (!db.sourceTable || !db.sourceId) return model;

  return {
    ...model,
    ...Object.fromEntries(
      Object.entries(db).filter(([, value]) => value !== null && value !== undefined && value !== "")
    ),
  };
}

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function escapeAttr(value) {
  return escapeHtml(value)
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}


function socialUrlListFromArtist(artist) {
  const urls = [
    artist.sameAs,
    artist.website,
    artist.websiteUrl,
    artist.spotifyUrl,
    artist.appleMusicUrl,
    artist.youtubeChannel,
    artist.youtubeUrl,
    artist.instagram,
    artist.instagramUrl,
    artist.twitter,
    artist.twitterUrl,
    artist.xUrl,
    artist.tiktok,
    artist.tiktokUrl,
    artist.facebook,
    artist.facebookUrl,
  ];

  return urls
    .flatMap((value) => Array.isArray(value) ? value : [value])
    .map((value) => String(value || "").trim())
    .filter((value) => /^https?:\/\//i.test(value));
}

async function fetchArtistMetadataManifest() {
  const supabaseUrl = envValue("VITE_PUBLIC_SUPABASE_URL").replace(/\/+$/, "");
  const anonKey = envValue("VITE_PUBLIC_SUPABASE_ANON_KEY");
  const explicitBase = envValue("VITE_PUBLIC_API_BASE").replace(/\/+$/, "");
  const apiBase = explicitBase || (supabaseUrl ? `${supabaseUrl}/functions/v1/public-content-read` : "");

  if (!apiBase) {
    console.warn("Artist metadata manifest skipped: no VITE_PUBLIC_API_BASE or VITE_PUBLIC_SUPABASE_URL.");
    return new Map();
  }

  let lastError = null;

  for (let attempt = 1; attempt <= PRERENDER_MANIFEST_RETRY_COUNT; attempt += 1) {
    try {
      const response = await fetchWithTimeout(
        `${apiBase}/artists?limit=3000`,
        {
          headers: publicContentHeaders(anonKey),
        },
        PRERENDER_MANIFEST_TIMEOUT_MS,
      );

      if (!response.ok) {
        lastError = new Error(`${response.status} ${response.statusText}`);
      } else {
        const payload = await response.json();
        const artists =
          payload?.data?.artists ||
          payload?.artists ||
          payload?.data ||
          [];

        const metadataByPath = new Map();

        for (const artist of Array.isArray(artists) ? artists : []) {
          const slug = firstNonEmpty(artist.slug, artist.path, artist.url);
          const cleanSlug = String(slug || "").trim().replace(/^\/+|\/+$/g, "");
          if (!cleanSlug) continue;

          metadataByPath.set(cleanPath(`/artists/${cleanSlug}`), {
            id: firstNonEmpty(artist.id),
            slug: cleanSlug,
            name: firstNonEmpty(artist.name, artist.title),
            description: firstNonEmpty(artist.bio, artist.fullBio, artist.description),
            country: firstNonEmpty(artist.country, artist.countryCode, artist.country_code),
            image: firstNonEmpty(artist.imageUrl, artist.profileImageUrl, artist.image, artist.photoUrl, artist.avatarUrl),
            genres: Array.isArray(artist.genres) ? artist.genres.filter(Boolean) : [],
            sameAs: socialUrlListFromArtist(artist),
            trackCount: artist.trackCount,
            releaseCount: artist.releaseCount,
            isChartArtist: artist.isChartArtist,
            isRising: artist.isRising,
          });
        }

        console.log(`Artist metadata manifest loaded: ${metadataByPath.size.toLocaleString()} artist rows.`);
        return metadataByPath;
      }
    } catch (error) {
      lastError = error;
    }

    if (attempt < PRERENDER_MANIFEST_RETRY_COUNT) {
      const waitMs = attempt * 1000;
      console.warn(
        `Artist metadata manifest retry ${attempt}/${PRERENDER_MANIFEST_RETRY_COUNT} failed: ${
          lastError instanceof Error ? lastError.message : String(lastError)
        }`,
      );
      await sleep(waitMs);
    }
  }

  console.warn(
    `Artist metadata manifest unavailable after ${PRERENDER_MANIFEST_RETRY_COUNT} attempt(s): ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`,
  );
  return new Map();
}


function cleanPath(input) {
  const clean = String(input || "/").split("?")[0].split("#")[0].replace(/\/+$/, "");
  return clean || "/";
}

function titleCase(value) {
  return String(value || "")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

function firstSentence(value) {
  const clean = String(value || "").replace(/\s+/g, " ").trim();
  return clean.length > 158 ? `${clean.slice(0, 155).trim()}...` : clean;
}

function formatPageTitle(title) {
  const clean = String(title || "").trim();
  if (!clean || clean.toUpperCase() === SITE_NAME) return SITE_NAME;

  const brandedPattern = new RegExp(`\\s*[|–—-]\\s*${SITE_NAME}$`, "i");
  if (brandedPattern.test(clean)) {
    return clean.replace(brandedPattern, ` | ${SITE_NAME}`).trim();
  }

  return `${clean} | ${SITE_NAME}`;
}

function schemaEntityName(model) {
  const explicit = String(model.entityName || "").trim();
  if (explicit) return explicit;

  const clean = String(model.title || "").trim();
  const brandedPattern = new RegExp(`\\s*[|–—-]\\s*${SITE_NAME}$`, "i");
  return clean.replace(brandedPattern, "").trim() || SITE_NAME;
}

function canonicalUrl(pagePath) {
  const clean = cleanPath(pagePath);
  return `${SITE_URL}${clean === "/" ? "/" : clean}`;
}

function firstNonEmpty(...values) {
  for (const value of values) {
    const clean = String(value ?? "").trim();
    if (clean) return clean;
  }
  return "";
}

function absoluteImageUrl(raw) {
  const value = String(raw || "").trim();
  if (!value) return "";
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("//")) return `https:${value}`;
  if (value.startsWith("/")) return `${SITE_URL}${value}`;
  return `${SITE_URL}/${value.replace(/^\/+/, "")}`;
}

function socialImageForModel(model) {
  const articleImage = ARTICLE_IMAGE_BY_PATH.get(cleanPath(model.canonicalPath));

  return absoluteImageUrl(firstNonEmpty(
    articleImage,
    model.image,
    model.imageUrl,
    model.heroUrl,
    model.heroImageUrl,
    model.hero_image_url,
    model.featuredImageUrl,
    model.featured_image_url,
    model.coverImageUrl,
    model.cover_image_url,
    model.thumbnailUrl,
    model.thumbnail_url,
    model.artworkUrl,
    model.artwork_url,
    model.posterUrl,
    model.poster_url,
    DEFAULT_IMAGE,
  ));
}

// A site-level social card is not an entity's artwork or Article image.
function entityImageUrl(...values) {
  const brand = new Set([DEFAULT_IMAGE, BRAND_LOGO, `${SITE_URL}/assets/logos/wakilisha-logo-dark.svg`, `${SITE_URL}/assets/logos/wakilisha-logo-light.svg`, `${SITE_URL}/assets/logos/wakilisha-favicon.png`, `${SITE_URL}/assets/logos/wakilisha-touch-icon.png`, `${SITE_URL}/favicon.ico`]);
  return values.map(absoluteImageUrl).find(value => value && !brand.has(value)) || "";
}
function entityImageForModel(model, ...preferred) {
  return entityImageUrl(...preferred, socialImageForModel(model));
}

const LCP_MEDIA_ORIGIN =
  "https://media.wakilisha.africa";

const LCP_HERO_WIDTHS = [
  640,
  768,
  960,
  1280,
  1600,
];

function lcpMediaUrl(raw) {
  const value =
    String(raw || "").trim();

  if (!value) return null;

  try {
    if (
      value.startsWith(
        "/uploads/",
      )
    ) {
      return new URL(
        value,
        LCP_MEDIA_ORIGIN,
      );
    }

    return new URL(
      value,
    );
  } catch {
    return null;
  }
}

function isTransformableLcpMedia(
  url,
) {
  return Boolean(
    url
    && url.protocol === "https:"
    && url.hostname === "media.wakilisha.africa"
    && url.pathname.startsWith(
      "/uploads/",
    )
    && /\.(?:jpe?g|png|webp)$/i.test(
      url.pathname,
    )
  );
}

function lcpMediaVariant(
  url,
  width,
) {
  return (
    `${LCP_MEDIA_ORIGIN}/__image/w${width}`
    + `${url.pathname}${url.search}`
  );
}

function imagePreloadForSource(
  source,
  kind,
  pagePath,
) {
  const parsed =
    lcpMediaUrl(
      source,
    );

  if (!parsed) return "";

  if (
    isTransformableLcpMedia(
      parsed,
    )
  ) {
    const srcSet =
      LCP_HERO_WIDTHS
        .map(
          (width) =>
            `${lcpMediaVariant(parsed, width)} ${width}w`,
        )
        .join(", ");

    return `    <link rel="preload" as="image" href="${escapeAttr(
      lcpMediaVariant(
        parsed,
        1280,
      ),
    )}" imagesrcset="${escapeAttr(
      srcSet,
    )}" imagesizes="100vw" fetchpriority="high" data-wakilisha-lcp-preload="${kind}" data-wakilisha-lcp-path="${escapeAttr(
      pagePath,
    )}" />`;
  }

  if (
    !/^https?:$/i.test(
      parsed.protocol,
    )
  ) {
    return "";
  }

  return `    <link rel="preload" as="image" href="${escapeAttr(
    parsed.href,
  )}" fetchpriority="high" data-wakilisha-lcp-preload="${kind}" data-wakilisha-lcp-path="${escapeAttr(
    pagePath,
  )}" />`;
}

function lcpPreloadForPath(
  pagePath,
  model,
) {
  const page =
    cleanPath(
      pagePath,
    );

  if (
    page.startsWith(
      "/magazine/",
    )
  ) {
    const source =
      firstNonEmpty(
        ARTICLE_IMAGE_BY_PATH.get(
          page,
        ),
        model.image,
        model.imageUrl,
        model.heroUrl,
        model.heroImageUrl,
      );

    return imagePreloadForSource(
      source,
      "article",
      page,
    );
  }

  if (
    page.startsWith(
      "/artists/",
    )
  ) {
    const artistMeta =
      ARTIST_METADATA_BY_PATH.get(
        page,
      ) || {};

    const source =
      firstNonEmpty(
        artistMeta.image,
        model.image,
        model.imageUrl,
        model.heroUrl,
        model.heroImageUrl,
      );

    return imagePreloadForSource(
      source,
      "artist",
      page,
    );
  }

  if (
    page.startsWith(
      "/releases/",
    )
    && page.split("/").filter(Boolean).length === 3
  ) {
    const releaseMeta =
      RELEASE_METADATA_BY_PATH.get(
        page,
      ) || {};

    const source =
      firstNonEmpty(
        releaseMeta.image,
        model.image,
        model.imageUrl,
        model.artworkUrl,
        model.artwork_url,
      );

    return imagePreloadForSource(
      source,
      "release",
      page,
    );
  }

  return "";
}

function breadcrumbItems(pagePath) {
  const clean = cleanPath(pagePath);
  const parts = clean.split("/").filter(Boolean);

  const items = [
    {
      "@type": "ListItem",
      position: 1,
      name: SITE_NAME,
      item: `${SITE_URL}/`,
    },
  ];

  let running = "";
  parts.forEach((part, index) => {
    running += `/${part}`;
    items.push({
      "@type": "ListItem",
      position: index + 2,
      name: titleCase(part),
      item: canonicalUrl(running),
    });
  });

  return items;
}


function compactSchema(value) {
  if (Array.isArray(value)) {
    return value
      .map((item) => compactSchema(item))
      .filter((item) => item !== undefined && item !== "" && !(Array.isArray(item) && item.length === 0));
  }

  if (value && typeof value === "object") {
    const entries = Object.entries(value)
      .map(([key, item]) => [key, compactSchema(item)])
      .filter(([, item]) => {
        if (item === undefined || item === "") return false;
        if (Array.isArray(item) && item.length === 0) return false;
        if (item && typeof item === "object" && !Array.isArray(item) && Object.keys(item).length === 0) return false;
        return true;
      });

    return Object.fromEntries(entries);
  }

  return value;
}

function slugifySchema(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function schemaArtistEntity(name, slug) {
  const cleanName = firstNonEmpty(name);
  const cleanSlug = firstNonEmpty(slug);
  const route=cleanSlug ? `/artists/${cleanSlug}` : '';
  const known=ARTIST_METADATA_BY_PATH.get(route);
  const type=known?.artistType==='solo'?'Person':['band','group','collective'].includes(known?.artistType)?'MusicGroup':null;
  if(!cleanName||!type||!DB_METADATA_BY_PATH.has(route))return undefined;
  return {"@type":type,name:cleanName,url:canonicalUrl(route),"@id":canonicalUrl(route)+"#artist"};
}

function schemaArtistEntitiesFromCredits(credits, fallbackName, fallbackSlug) {
  const artists = Array.isArray(credits) ? credits : [];
  const primary = artists.filter((artist) => artist?.isPrimary || artist?.role === "primary" || artist?.role === "primary_artist");
  const selected = primary.length ? primary : artists;

  const entities = selected
    .map((artist) => schemaArtistEntity(artist?.name, artist?.slug))
    .filter(Boolean);

  if (entities.length) return entities.length === 1 ? entities[0] : entities;

  return schemaArtistEntity(fallbackName, fallbackSlug);
}

function isoDurationFromSecondsOrMs(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return "";

  const totalSeconds = number > 10000 ? Math.round(number / 1000) : Math.round(number);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  return `PT${hours ? `${hours}H` : ""}${minutes ? `${minutes}M` : ""}${seconds || (!hours && !minutes) ? `${seconds}S` : ""}`;
}

function publicContentApiBase() {
  const supabaseUrl = envValue("VITE_PUBLIC_SUPABASE_URL").replace(/\/+$/, "");
  const explicitBase = envValue("VITE_PUBLIC_API_BASE").replace(/\/+$/, "");
  return explicitBase || (supabaseUrl ? `${supabaseUrl}/functions/v1/public-content-read` : "");
}

async function fetchPublicContentJson(apiBase, anonKey, pagePath) {
  const response = await fetchWithTimeout(
    `${apiBase}${pagePath}`,
    {
      headers: publicContentHeaders(anonKey),
    },
  );

  if (!response.ok) return null;
  return response.json();
}

function structuredDataTargetPaths(section) {
  return [...new Set([...readCanonicalSeedPaths(), ...DB_METADATA_BY_PATH.keys()].filter(isCanonicalPublicPath))]
    .map(cleanPath)
    .filter((pagePath) => pagePath.startsWith(`/${section}/`));
}

async function promisePool(
  items,
  concurrency,
  worker,
  label = "Prerender metadata",
) {
  const queue = [...items];
  let completed = 0;

  console.log(`${label}: 0/${items.length}`);

  const workers = Array.from(
    { length: Math.max(1, concurrency) },
    async () => {
      while (queue.length) {
        const item = queue.shift();

        try {
          await worker(item);
        } finally {
          completed += 1;

          if (
            completed % 100 === 0
            || completed === items.length
          ) {
            console.log(
              `${label}: ${completed}/${items.length}`,
            );
          }
        }
      }
    },
  );

  await Promise.all(workers);
}

async function fetchReleaseMetadataManifest() {
  const apiBase = publicContentApiBase();
  const anonKey = envValue("VITE_PUBLIC_SUPABASE_ANON_KEY");
  const metadataByPath = new Map();

  if (!apiBase) {
    console.warn("Release metadata manifest skipped: no public content API base.");
    return metadataByPath;
  }

  const paths = structuredDataTargetPaths("releases").filter((pagePath) => pagePath.split("/").filter(Boolean).length === 3);

  await promisePool(paths, 6, async (pagePath) => {
    try {
      const payload = await fetchPublicContentJson(apiBase, anonKey, pagePath);
      const release = payload?.data?.release || payload?.release;
      if (!release) return;

      const releaseTrackCount = Number(
        release.trackCount ??
        release.track_count ??
        0,
      );

      if (
        !Number.isFinite(releaseTrackCount) ||
        releaseTrackCount <= 1
      ) {
        NON_CANONICAL_PUBLIC_PATHS.add(
          cleanPath(pagePath),
        );
        return;
      }

      const parts = pagePath.split("/").filter(Boolean);
      const artistSlugFromPath = parts[1];

      metadataByPath.set(cleanPath(pagePath), {
        title: firstNonEmpty(release.title),
        artist: firstNonEmpty(release.artist),
        artistSlug: slugifySchema(firstNonEmpty(release.artist)) || artistSlugFromPath,
        releaseDate: firstNonEmpty(release.releaseDate, release.datePublished, release.year),
        image: firstNonEmpty(release.artworkUrl, release.imageUrl, release.coverImageUrl),
        releaseType: firstNonEmpty(release.releaseType),
        labelName: firstNonEmpty(release.labelName),
        trackCount: releaseTrackCount,
        tracks: Array.isArray(release.tracks) ? release.tracks : [],
      });
    } catch {
      return;
    }
  }, "Release metadata");

  console.log(`Release metadata manifest loaded: ${metadataByPath.size.toLocaleString()} release rows.`);
  return metadataByPath;
}

async function fetchTrackMetadataManifest() {
  const apiBase = publicContentApiBase();
  const anonKey = envValue("VITE_PUBLIC_SUPABASE_ANON_KEY");
  const metadataByPath = new Map();

  if (!apiBase) {
    console.warn("Track metadata manifest skipped: no public content API base.");
    return metadataByPath;
  }

  const paths = [
    ...new Set(
      [
        ...readCanonicalSeedPaths(),
        ...DB_METADATA_BY_PATH.keys(),
      ]
        .filter(isCanonicalPublicPath)
        .map(cleanPath),
    ),
  ].filter((pagePath) => {
    const parts = pagePath.split("/").filter(Boolean);

    return (
      parts[0] === "tracks" &&
      parts.length === 3
    );
  });

  await promisePool(paths, 6, async (pagePath) => {
    try {
      const payload = await fetchPublicContentJson(apiBase, anonKey, pagePath);
      const data = payload?.data || payload;
      const track = data?.track;
      if (!track) return;

      const parts = pagePath.split("/").filter(Boolean);
      const artistSlugFromPath = parts[1];
      const primaryArtist = data?.artist || {};
      const release = data?.release || {};
      const releaseTrackCount = Number(
        release.trackCount ??
        release.track_count ??
        0,
      );

      metadataByPath.set(cleanPath(pagePath), {
        title: firstNonEmpty(track.title),
        image: firstNonEmpty(track.artworkUrl, release.artworkUrl),
        duration: firstNonEmpty(track.durationMs, track.duration),
        isrc: firstNonEmpty(track.isrc, track.isrcCode),
        artists: Array.isArray(data?.artists) ? data.artists : [],
        primaryArtistName: firstNonEmpty(primaryArtist.name),
        primaryArtistSlug: firstNonEmpty(primaryArtist.slug, artistSlugFromPath),
        releaseTitle: firstNonEmpty(release.title),
        releaseSlug: firstNonEmpty(release.slug),
        releaseDate: firstNonEmpty(release.releaseDate),
        releaseType: firstNonEmpty(release.releaseType),
        releaseTrackCount:
          Number.isFinite(releaseTrackCount)
            ? releaseTrackCount
            : 0,
      });
    } catch {
      return;
    }
  }, "Track metadata");

  console.log(`Track metadata manifest loaded: ${metadataByPath.size.toLocaleString()} track rows.`);
  return metadataByPath;
}

async function fetchChartMetadataManifest() {
  const apiBase = publicContentApiBase();
  const anonKey = envValue("VITE_PUBLIC_SUPABASE_ANON_KEY");
  const metadataByPath = new Map();

  if (!apiBase) {
    console.warn("Chart metadata manifest skipped: no public content API base.");
    return metadataByPath;
  }

  const paths = structuredDataTargetPaths("charts").filter((pagePath) => pagePath.split("/").filter(Boolean).length >= 4);

  await promisePool(paths, 4, async (pagePath) => {
    try {
      const payload = await fetchPublicContentJson(apiBase, anonKey, pagePath);
      const data = payload?.data || payload;
      const program = data?.program || {};
      const edition = data?.edition || {};
      const entries = Array.isArray(data?.entries) ? data.entries : [];

      if (!entries.length) return;

      metadataByPath.set(cleanPath(pagePath), {
        name: firstNonEmpty(program.publicLabel, program.shortLabel, edition.label),
        date: firstNonEmpty(edition.date, edition.periodStart),
        entries,
      });
    } catch {
      return;
    }
  }, "Chart metadata");

  console.log(`Chart metadata manifest loaded: ${metadataByPath.size.toLocaleString()} chart rows.`);
  return metadataByPath;
}


function pageSchema(model, url) {
  const entityName = schemaEntityName(model);
  const base = {
    "@type": "WebPage",
    "@id": `${url}#webpage`,
    url,
    name: formatPageTitle(model.title),
    description: model.description,
    isPartOf: { "@id": `${SITE_URL}/#website` },
  };

  if (model.kind === "article") {
    const articleMeta = ARTICLE_METADATA_BY_PATH.get(cleanPath(model.canonicalPath)) || {};
    const image = entityImageForModel(model);
    const authorName = articleMeta.authorAuthority ? articleMeta.author : firstNonEmpty(model.author, model.authorName, model.byline, articleMeta.author, "WAKILISHA Editorial");
    const authorPersonPath = articleMeta.authorAuthority ? articleMeta.authorPersonPath : firstNonEmpty(model.authorPersonPath, model.author_person_path, articleMeta.authorPersonPath);
    const authorOrganizationPath = articleMeta.authorAuthority ? articleMeta.authorOrganizationPath : firstNonEmpty(
      model.authorOrganizationPath,
      model.author_organization_path,
      articleMeta.authorOrganizationPath,
    );
    const publishedAt = firstNonEmpty(model.publishedAt, model.datePublished, model.date, articleMeta.date);
    const modifiedAt = firstNonEmpty(model.modifiedAt, model.updatedAt, model.dateModified, articleMeta.modifiedAt, publishedAt);
    const article = {
      ...base,
      "@type": "Article",
      "@id": `${url}#article`,
      headline: entityName,
      description: firstNonEmpty(model.description, articleMeta.description),
      image: image ? [image] : undefined,
      author: authorPersonPath ? {
        "@type": "Person",
        name: authorName,
        url: canonicalUrl(authorPersonPath),
      } : authorOrganizationPath ? {
        "@type": "Organization",
        name: authorName,
        url: canonicalUrl(authorOrganizationPath),
      } : undefined,
      datePublished: publishedAt || undefined,
      dateModified: modifiedAt || undefined,
      publisher: { "@id": `${SITE_URL}/#organization` },
      mainEntityOfPage: url,
    };

    return Object.fromEntries(Object.entries(article).filter(([, value]) => value !== undefined && value !== ""));
  }
  if (model.kind === "artist") {
    const artistMeta = ARTIST_METADATA_BY_PATH.get(cleanPath(model.canonicalPath)) || {};
    const image = entityImageForModel(model, model.image, artistMeta.image);
    const description = firstNonEmpty(model.description, artistMeta.description);
    const genres = Array.isArray(artistMeta.genres) ? artistMeta.genres.filter(Boolean) : [];
    const sameAs = Array.isArray(artistMeta.sameAs) ? artistMeta.sameAs.filter(Boolean) : [];
    const country = firstNonEmpty(model.country, artistMeta.country);
    const artistEntity = {
      "@type": artistMeta.artistType === "solo" ? "Person" : ["band","group","collective"].includes(artistMeta.artistType) ? "MusicGroup" : "Thing",
      "@id": `${url}#artist`,
      name: firstNonEmpty(model.entityName, model.title, artistMeta.name, entityName),
      url,
      description,
      image: image || undefined,
      genre: genres.length ? genres : undefined,
      sameAs: sameAs.length ? sameAs : undefined,
      homeLocation: country ? { "@type": "Country", name: country } : undefined,

    };

    const cleanArtistEntity = Object.fromEntries(
      Object.entries(artistEntity).filter(([, value]) => {
        if (value === undefined || value === "") return false;
        if (Array.isArray(value) && value.length === 0) return false;
        return true;
      })
    );

    return {
      ...base,
      "@type": "ProfilePage",
      image: image || undefined,
      about: cleanArtistEntity,
      mainEntity: cleanArtistEntity,
    };
  }
  if (model.kind === "track") {
    const trackMeta = TRACK_METADATA_BY_PATH.get(cleanPath(model.canonicalPath)) || {};
    const parts = cleanPath(model.canonicalPath).split("/").filter(Boolean);
    const artistSlugFromPath = parts[1];
    const image = entityImageForModel(model, model.image, trackMeta.image);
    const byArtist = schemaArtistEntitiesFromCredits(trackMeta.artists, trackMeta.primaryArtistName, trackMeta.primaryArtistSlug || artistSlugFromPath);
    const releaseArtistSlug = firstNonEmpty(trackMeta.primaryArtistSlug, artistSlugFromPath);
    const recording = compactSchema({
      "@type": "MusicRecording",
      "@id": `${url}#recording`,
      name: firstNonEmpty(model.entityName, model.title, trackMeta.title, entityName),
      url,
      description: model.description,
      image: image || undefined,
      byArtist,
      inAlbum:
        trackMeta.releaseTitle &&
        Number(trackMeta.releaseTrackCount || 0) > 1
          ? {
              "@type": "MusicAlbum",
              name: trackMeta.releaseTitle,
              url:
                trackMeta.releaseSlug &&
                releaseArtistSlug
                  ? canonicalUrl(
                      `/releases/${releaseArtistSlug}/${trackMeta.releaseSlug}`,
                    )
                  : undefined,
              datePublished:
                trackMeta.releaseDate ||
                undefined,
            }
          : undefined,
      duration: isoDurationFromSecondsOrMs(trackMeta.duration),
      isrcCode: trackMeta.isrc || undefined,
    });

    return compactSchema({
      ...base,
      image: image || undefined,
      about: recording,
      mainEntity: recording,
    });
  }
  if (model.kind === "release") {
    const releaseMeta = RELEASE_METADATA_BY_PATH.get(cleanPath(model.canonicalPath)) || {};
    const image = entityImageForModel(model, model.image, releaseMeta.image);
    const byArtist = schemaArtistEntity(releaseMeta.artist, releaseMeta.artistSlug);
    const tracks = Array.isArray(releaseMeta.tracks) ? releaseMeta.tracks : [];
    const album = compactSchema({
      "@type": "MusicAlbum",
      "@id": `${url}#album`,
      name: firstNonEmpty(model.entityName, model.title, releaseMeta.title, entityName),
      url,
      description: firstNonEmpty(model.description),
      image: image || undefined,
      byArtist,
      datePublished: releaseMeta.releaseDate || undefined,
      numTracks: Number.isFinite(Number(releaseMeta.trackCount)) ? Number(releaseMeta.trackCount) : undefined,
      recordLabel: releaseMeta.labelName ? { "@type": "Organization", name: releaseMeta.labelName } : undefined,
      track: tracks.map((track) => compactSchema({
        "@type": "MusicRecording",
        name: firstNonEmpty(track.title),
        position: Number.isFinite(Number(track.trackNumber)) ? Number(track.trackNumber) : undefined,
        byArtist: track.artist ? schemaArtistEntity(track.artist,track.artistSlug) : byArtist,
        image: entityImageUrl(track.artworkUrl, image) || undefined,
        duration: isoDurationFromSecondsOrMs(firstNonEmpty(track.duration, track.durationMs)),
      })).filter((track) => track.name),
    });

    return compactSchema({
      ...base,
      "@type": "WebPage",
      image: image || undefined,
      about: album,
      mainEntity: album,
    });
  }
  if (model.kind === "playlist") {
    const image =
      entityImageForModel(
        model,
      );

    const playlist =
      compactSchema({
        "@type":
          "MusicPlaylist",
        "@id":
          `${url}#playlist`,
        name:
          firstNonEmpty(
            model.entityName,
            model.title,
            entityName,
          ),
        url,
        description:
          model.description,
        image:
          image ||
          undefined,
        numTracks:
          Number.isFinite(
            Number(
              model.itemCount,
            ),
          )
            ? Number(
                model.itemCount,
              )
            : undefined,
        creator:
          firstNonEmpty(
            model.curatorLabel,
          )
            ? {
                "@type":
                  "Organization",
                name:
                  model.curatorLabel,
              }
            : undefined,
      });

    return compactSchema({
      ...base,
      image:
        image ||
        undefined,
      about:
        playlist,
      mainEntity:
        playlist,
    });
  }

  if (model.kind === "person") {
    const image =
      entityImageForModel(
        model,
      );

    const person =
      compactSchema({
        "@type":
          "Person",
        "@id":
          `${url}#person`,
        name:
          firstNonEmpty(
            model.entityName,
            model.title,
            entityName,
          ),
        url,
        description:
          model.description,
        image:
          image ||
          undefined,
      });

    return compactSchema({
      ...base,
      "@type":
        "ProfilePage",
      image:
        image ||
        undefined,
      about:
        person,
      mainEntity:
        person,
    });
  }

  if (model.kind === "organization") {
    const image =
      entityImageForModel(
        model,
      );

    const organization =
      compactSchema({
        "@type":
          "Organization",
        "@id":
          `${url}#organization`,
        name:
          firstNonEmpty(
            model.entityName,
            model.title,
            entityName,
          ),
        url,
        description:
          model.description,
        image:
          image ||
          undefined,
      });

    return compactSchema({
      ...base,
      "@type":
        "ProfilePage",
      image:
        image ||
        undefined,
      about:
        organization,
      mainEntity:
        organization,
    });
  }

  if (model.kind === "chart" || model.kind === "collection") {
    const chartMeta = CHART_METADATA_BY_PATH.get(cleanPath(model.canonicalPath)) || {};
    const entries = Array.isArray(chartMeta.entries) ? chartMeta.entries : [];
    const itemList = compactSchema({
      "@type": "ItemList",
      "@id": `${url}#itemlist`,
      name: firstNonEmpty(chartMeta.name, entityName),
      datePublished: chartMeta.date || undefined,
      itemListOrder: "https://schema.org/ItemListOrderAscending",
      numberOfItems: entries.length || undefined,
      itemListElement: entries.map((entry) => {
        const artistSlug = Array.isArray(entry.artistSlugs) ? entry.artistSlugs[0] : "";
        const artistName = Array.isArray(entry.artistNames) ? entry.artistNames.join(", ") : "";
        const linkedToRegistry = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(entry.canonicalTrackId || ""));
        const trackUrl = linkedToRegistry && artistSlug && entry.trackSlug
          ? canonicalUrl(`/tracks/${artistSlug}/${entry.trackSlug}`) : undefined;

        return compactSchema({
          "@type": "ListItem",
          position: Number.isFinite(Number(entry.rank)) ? Number(entry.rank) : undefined,
          url: trackUrl,
          item: {
            "@type": "MusicRecording",
            name: firstNonEmpty(entry.trackTitle),
            url: trackUrl,
            image: firstNonEmpty(entry.artworkUrl) || undefined,
            byArtist: artistName ? { "@type": "MusicGroup", name: artistName } : undefined,
          },
        });
      }).filter((item) => item.position && item.item?.name),
    });

    return compactSchema({
      ...base,
      "@type": "CollectionPage",
      mainEntity: itemList.itemListElement?.length ? itemList : undefined,
    });
  }
  if (model.kind === "profile") return { ...base, "@type": "ProfilePage", about: { "@type": "Person", name: entityName } };

  return base;
}

function buildJsonLd(model) {
  const url = canonicalUrl(model.canonicalPath);

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${SITE_URL}/#organization`,
        name: SITE_NAME,
        url: SITE_URL,
        logo: BRAND_LOGO,
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        name: SITE_NAME,
        url: SITE_URL,
        publisher: { "@id": `${SITE_URL}/#organization` },
        potentialAction: {
          "@type": "SearchAction",
          target: `${SITE_URL}/search?q={search_term_string}`,
          "query-input": "required name=search_term_string",
        },
      },
      pageSchema(model, url),
      {
        "@type": "BreadcrumbList",
        "@id": `${url}#breadcrumb`,
        itemListElement: breadcrumbItems(model.canonicalPath),
      },
    ],
  };
}

function modelFromPath(pagePath) {
  const page = cleanPath(pagePath);

  if (STATIC_ROUTES[page]) {
    return { ...STATIC_ROUTES[page], canonicalPath: page };
  }

  const parts = page.split("/").filter(Boolean);
  const section = parts[0] || "";

  const noIndexSections = new Set(["admin", "auth", "settings", "profile", "preview", "player", "briefing"]);

  if (noIndexSections.has(section) || page.includes("/lyrics/contribute")) {
    return {
      title: parts.length ? titleCase(parts[parts.length - 1] || section) : SITE_NAME,
      description: "This WAKILISHA page is not intended for public search indexing.",
      canonicalPath: page,
      robots: "noindex, nofollow",
      ogType: "website",
      kind: "utility",
    };
  }

  if (section === "magazine" && parts[1]) {
    const title = titleCase(parts[1]);
    return {
      title,
      description: firstSentence(`Read ${title} on WAKILISHA, with context from African music, charts, artists, and culture.`),
      canonicalPath: page,
      robots: "index, follow",
      ogType: "article",
      kind: "article",
    };
  }

  if (section === "artists" && parts[1]) {
    const title = titleCase(parts[1]);
    return {
      title,
      description: firstSentence(`Explore ${title} on WAKILISHA, including music, releases, chart context, and cultural signals.`),
      canonicalPath: page,
      robots: "index, follow",
      ogType: "profile",
      kind: "artist",
    };
  }

  if (section === "tracks" && parts.length >= 3) {
    const artist = titleCase(parts[1]);
    const track = titleCase(parts[2]);
    return {
      title: `${track} by ${artist}`,
      description: firstSentence(`Explore ${track} by ${artist} on WAKILISHA, including chart context, credits, and music metadata.`),
      canonicalPath: page,
      robots: "index, follow",
      ogType: "music.song",
      kind: "track",
    };
  }

  if (section === "releases" && parts.length >= 4) {
    const artist = titleCase(parts[1]);
    const track = titleCase(parts[3]);
    return {
      title: `${track} by ${artist}`,
      description: firstSentence(`Explore ${track} by ${artist} on WAKILISHA, including release context, credits, chart context, and music metadata.`),
      canonicalPath: page,
      robots: "index, follow",
      ogType: "music.song",
      kind: "track",
    };
  }

  if (section === "releases" && parts.length >= 3) {
    const artist = titleCase(parts[1]);
    const release = titleCase(parts[2]);
    return {
      title: `${release} by ${artist}`,
      description: firstSentence(`Explore ${release} by ${artist} on WAKILISHA, including release context, tracks, credits, and music metadata.`),
      canonicalPath: page,
      robots: "index, follow",
      ogType: "music.album",
      kind: "release",
    };
  }

  if (
    section ===
      "playlists" &&
    parts[1]
  ) {
    const title =
      titleCase(
        parts[1],
      );

    return {
      title,
      description:
        firstSentence(
          `Listen to ${title} on WAKILISHA.`,
        ),
      canonicalPath:
        page,
      robots:
        "index, follow",
      ogType:
        "music.playlist",
      kind:
        "playlist",
    };
  }

  if (
    section ===
      "people" &&
    parts[1]
  ) {
    const title =
      titleCase(
        parts[1],
      );

    return {
      title,
      description:
        firstSentence(
          `Read work by ${title} on WAKILISHA.`,
        ),
      canonicalPath:
        page,
      robots:
        "index, follow",
      ogType:
        "profile",
      kind:
        "person",
    };
  }

  if (section === "charts") {
    const title = parts.length > 1 ? titleCase(parts[parts.length - 1] || "Charts") : "Charts";
    return {
      title: `${title} chart`,
      description: firstSentence(`Explore the ${title} chart on WAKILISHA, including ranked tracks, artists, movement, and cultural context.`),
      canonicalPath: page,
      robots: "index, follow",
      ogType: "website",
      kind: "chart",
    };
  }

  if (["genres", "labels", "categories", "tags", "guides", "u"].includes(section) && parts[1]) {
    const title = titleCase(parts[1]);
    const kind = section === "u" ? "profile" : section === "guides" ? "guide" : "collection";

    return {
      title,
      description: firstSentence(`Explore ${title} on WAKILISHA, with related music, stories, artists, releases, and cultural context.`),
      canonicalPath: page,
      robots: "index, follow",
      ogType: section === "u" ? "profile" : "website",
      kind,
    };
  }

  const fallbackTitle = titleCase(parts[parts.length - 1] || SITE_NAME);

  return {
    title: fallbackTitle,
    description: firstSentence(`${fallbackTitle} on WAKILISHA, mapping African music culture through data, stories, artists, charts, and releases.`),
    canonicalPath: page,
    robots: "index, follow",
    ogType: "website",
    kind: "article",
  };
}

function stripExistingSeo(html) {
  return html
    .replace(/\n?\s*<title>[\s\S]*?<\/title>/i, "")
    .replace(/\n?\s*<meta\s+name="(?:description|robots|twitter:card|twitter:title|twitter:description|twitter:image|twitter:image:alt|twitter:site|wk-semantic-sha256)"[^>]*>/gi, "")
    .replace(/\n?\s*<meta\s+property="(?:og:site_name|og:title|og:description|og:type|og:url|og:image|og:image:secure_url|og:image:width|og:image:height|og:image:alt)"[^>]*>/gi, "")
    .replace(/\n?\s*<link\s+rel="canonical"[^>]*>/gi, "")
    .replace(/\n?\s*<link\b[^>]*data-wakilisha-lcp-preload="(?:article|artist|release)"[^>]*>/gi, "")
    .replace(/\n?\s*<script\s+id="wk-jsonld-primary"[^>]*>[\s\S]*?<\/script>/gi, "");
}

function seoBlockForPath(pagePath) {
  const model = mergeDbMetadata(modelFromPath(pagePath), pagePath);
  const url = canonicalUrl(model.canonicalPath);
  const title = formatPageTitle(model.title);
  const socialTitle = formatPageTitle(firstNonEmpty(model.socialTitle, model.title));
  const socialDescription = firstNonEmpty(model.socialDescription, model.description);
  const image = socialImageForModel(model);
  const jsonLd = JSON.stringify(buildJsonLd(model)).replace(/</g, "\\u003c");
  const lcpPreload = lcpPreloadForPath(
    pagePath,
    model,
  );

  const semantic=semanticMeta(routeSemantic(pagePath,model));
  return `    <title>${escapeHtml(title)}</title>${semantic?"\n    "+semantic:""}
    <meta name="description" content="${escapeAttr(model.description)}" />
    <meta name="robots" content="${escapeAttr(model.robots)}" />
    <link rel="canonical" href="${escapeAttr(url)}" />
    <meta property="og:site_name" content="${SITE_NAME}" />
    <meta property="og:title" content="${escapeAttr(socialTitle)}" />
    <meta property="og:description" content="${escapeAttr(socialDescription)}" />
    <meta property="og:type" content="${escapeAttr(model.ogType)}" />
    <meta property="og:url" content="${escapeAttr(url)}" />
    <meta property="og:image" content="${escapeAttr(image)}" />
    <meta property="og:image:secure_url" content="${escapeAttr(image)}" />
    <meta property="og:image:alt" content="${escapeAttr(schemaEntityName(model))}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:site" content="@wakilisha" />
    <meta name="twitter:title" content="${escapeAttr(socialTitle)}" />
    <meta name="twitter:description" content="${escapeAttr(socialDescription)}" />
    <meta name="twitter:image" content="${escapeAttr(image)}" />
    <meta name="twitter:image:alt" content="${escapeAttr(schemaEntityName(model))}" />
${lcpPreload ? `${lcpPreload}\n` : ""}    <script id="wk-jsonld-primary" type="application/ld+json">${jsonLd}</script>`;
}

function htmlForPath(baseHtml, pagePath) {
  const stripped = stripExistingSeo(baseHtml);
  const block = seoBlockForPath(pagePath);

  if (!stripped.includes("</head>")) {
    throw new Error("dist/index.html is missing </head>");
  }

  return injectSemantic(stripped.replace("</head>", () => `${block}\n  </head>`),routeSemantic(pagePath));
}

function publicPathToFile(pagePath) {
  const clean = cleanPath(pagePath);
  if (clean === "/") return INDEX_PATH;

  const safe = clean
    .split("/")
    .filter(Boolean)
    .map((part) => decodeURIComponent(part).replace(/[^a-zA-Z0-9._-]/g, "-"))
    .join(path.sep);

  return path.join(DIST_DIR, safe, "index.html");
}

function readExtraRouteManifest() {
  if (!fs.existsSync(ROUTE_MANIFEST_PATH)) return [];

  return fs
    .readFileSync(ROUTE_MANIFEST_PATH, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"))
    .map(cleanPath);
}

function isCanonicalPublicPath(pagePath) {
  const clean = cleanPath(pagePath);
  const parts = clean.split("/").filter(Boolean);

  if (clean === "/sitemap.html") {
    return false;
  }

  if (parts[0] === "tracks") {
    return parts.length >= 3;
  }

  return true;
}

function readCanonicalSeedPaths() {
  const extraPaths = readExtraRouteManifest();

  return [
    ...new Set([
      ...Object.keys(STATIC_ROUTES).map(cleanPath),
      ...extraPaths,
      ...EXTRA_NOINDEX_PATHS.map(cleanPath),
    ]),
  ];
}

async function main() {
  if (!fs.existsSync(INDEX_PATH)) {
    throw new Error("dist/index.html was not found. Run vite build first.");
  }

  if (process.argv.length > 3 ||
      (process.argv.length === 3 && process.argv[2] !== "--governed-offline")) {
    throw new Error("Use --governed-offline for source-pinned out-of-band publication, or no argument for legacy maintenance");
  }
  const offlineMode = process.argv[2] === "--governed-offline";
  let strictInventory = null;
  if (offlineMode) {
    assertFreshGovernedViteShell();
    const projection = readGovernedOfflineProjection();
    if (projection.format === 2) {
      strictInventory = makeInventory(Buffer.from(JSON.stringify(projection.metadata, null, 2) + "\n"), projection.sourceEpoch);
      for (const required of ["/", "/magazine", "/sitemap.html"]) {
        if (!strictInventory.routes.includes(required)) throw new Error("Missing governed static route: " + required);
      }
      if (projection.nonCanonicalPaths.some(route => strictInventory.routes.includes(route))) {
        throw new Error("Noncanonical route present in governed indexable inventory");
      }
    }
    activateGovernedOfflineProjection(projection);
    writeDbMetadataManifest(projection.metadata);
    console.log("GOVERNED_SEO_OFFLINE_SOURCE_EPOCH=" + projection.sourceEpoch);
    console.log("GOVERNED_SEO_NETWORK_READS=0");
    console.log("PUBLICATION_ACTIVATION_AUTHORITY=NONE");
  } else {
  DB_METADATA_BY_PATH = await fetchDbMetadataManifest();

  const playlistMetadataCount =
    [...DB_METADATA_BY_PATH.values()]
      .filter(
        (entry) =>
          entry?.kind ===
            "playlist",
      )
      .length;

  const personMetadataCount =
    [...DB_METADATA_BY_PATH.values()]
      .filter(
        (entry) =>
          entry?.kind ===
            "person",
      )
      .length;

  const organizationMetadataCount =
    [...DB_METADATA_BY_PATH.values()]
      .filter(
        (entry) =>
          entry?.kind ===
            "organization",
      )
      .length;

  console.log(
    `Playlist metadata manifest loaded: ${playlistMetadataCount.toLocaleString()} playlist rows.`,
  );

  console.log(
    `Person metadata manifest loaded: ${personMetadataCount.toLocaleString()} Person rows.`,
  );

  console.log(
    `Organization metadata manifest loaded: ${organizationMetadataCount.toLocaleString()} Organization rows.`,
  );

  const articleManifests = await fetchArticleManifests();
  ARTICLE_IMAGE_BY_PATH = articleManifests.imageByPath;
  ARTICLE_METADATA_BY_PATH = articleManifests.metadataByPath;
  ARTIST_METADATA_BY_PATH = await fetchArtistMetadataManifest();
  RELEASE_METADATA_BY_PATH = await fetchReleaseMetadataManifest();
  TRACK_METADATA_BY_PATH = await fetchTrackMetadataManifest();
  CHART_METADATA_BY_PATH = await fetchChartMetadataManifest();
  }

  const baseHtml = fs.readFileSync(INDEX_PATH, "utf8");
  const candidatePaths = strictInventory ? [...strictInventory.routes.filter(route => route !== "/sitemap.html"), ...NONINDEX_UTILITY_PATHS] : [
    ...new Set(
      [
        ...readCanonicalSeedPaths(),
        ...DB_METADATA_BY_PATH.keys(),
      ].filter(isCanonicalPublicPath),
    ),
  ];
  const paths = candidatePaths.filter(
    (pagePath) =>
      !NON_CANONICAL_PUBLIC_PATHS.has(
        cleanPath(pagePath),
      ),
  );

  console.log(
    `SEO canonicalization suppressed ${(
      candidatePaths.length - paths.length
    ).toLocaleString()} non-canonical one-track paths.`,
  );

  let written = 0;

  for (const pagePath of paths) {
    const outputPath = publicPathToFile(pagePath);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, htmlForPath(baseHtml, pagePath));
    written += 1;
  }

  if (strictInventory) {
    writeRoutingArtifacts(DIST_DIR, baseHtml);
    fs.writeFileSync(path.join(DIST_DIR, INVENTORY_FILE), JSON.stringify(strictInventory, null, 2) + "\n", {flag:"wx"});
    auditInventory(DIST_DIR, strictInventory, {requireSitemap:false});
  }
  console.log(`SEO prerender complete: ${written.toLocaleString()} HTML files written.`);
  if (offlineMode) console.log("PUBLICATION_ACTIVATION_AUTHORITY=NONE");
}

export {readGovernedOfflineProjection, assertFreshGovernedViteShell, activateGovernedOfflineProjection, articleManifestsFromRows, seoBlockForPath, htmlForPath};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
