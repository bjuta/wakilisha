import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const read = (path) =>
  fs.readFileSync(path, "utf8");

const fail = (message) => {
  console.error(
    `Public route splitting audit failed: ${message}`,
  );
  process.exit(1);
};

const config = read("src/router/config.tsx");
const lazyPublic = read("src/router/lazyPublic.tsx");
const app = read("src/App.tsx");
const packageJson = read("package.json");

const resolveLazyModule = (moduleName) => {
  let basePath;

  if (moduleName.startsWith("../")) {
    basePath = path.resolve(
      "src/router",
      moduleName,
    );
  } else if (moduleName.startsWith("@/")) {
    basePath = path.resolve(
      "src",
      moduleName.slice(2),
    );
  } else {
    fail(
      `unsupported lazy module path: ${moduleName}`,
    );
  }

  const candidates = [
    `${basePath}.tsx`,
    `${basePath}.ts`,
    `${basePath}.jsx`,
    `${basePath}.js`,
    path.join(basePath, "index.tsx"),
    path.join(basePath, "index.ts"),
    path.join(basePath, "index.jsx"),
    path.join(basePath, "index.js"),
  ];

  const resolved = candidates.find(
    (candidate) => fs.existsSync(candidate),
  );

  if (!resolved) {
    fail(
      `could not resolve lazy module: ${moduleName}`,
    );
  }

  return resolved;
};

const hasDefaultExport = (moduleSource) => {
  if (
    /\bexport\s+default\b/.test(moduleSource)
  ) {
    return true;
  }

  const exportBlocks = [
    ...moduleSource.matchAll(
      /\bexport\s*\{([^}]*)\}(?:\s*from\s*["'][^"']+["'])?\s*;/g,
    ),
  ];

  for (const exportBlock of exportBlocks) {
    const specifiers = exportBlock[1]
      .split(",")
      .map((specifier) => specifier.trim())
      .filter(Boolean);

    for (const specifier of specifiers) {
      if (
        specifier === "default" ||
        /\bas\s+default$/.test(specifier)
      ) {
        return true;
      }
    }
  }

  return false;
};

const staticPageImports = [
  ...config.matchAll(
    /^import\s+[A-Za-z_$][A-Za-z0-9_$]*\s+from\s+["'](\.\.\/pages\/[^"']+)["'];/gm,
  ),
].map((match) => match[1]);

/*
 * Phase 9A.1 public startup authority:
 * no public page module may remain statically imported by router config.
 * Homepage and Magazine are lazy route boundaries just like other
 * substantial public surfaces.
 */
if (staticPageImports.length !== 0) {
  fail(
    `expected zero eager public page imports, found ${staticPageImports.length}: ${staticPageImports.join(", ")}`,
  );
}

if (
  config.includes(
    'from "@/components/mobile/MobileFullPlayer"',
  )
) {
  fail(
    "MobileFullPlayer remains statically imported",
  );
}

const directLazyImports = [
  ...lazyPublic.matchAll(
    /lazy\(\s*\(\)\s*=>\s*import\("([^"]+)"\),?\s*\)/g,
  ),
].map((match) => match[1]);

// One dynamic import shared by the direct visit and in-app navigation.
const releasesPath = "../pages/releases/page";
const releasesLoader = /function loadReleasesPage\(\) \{\s*warmFirstCatalogue\(\);\s*return import\("\.\.\/pages\/releases\/page"\);\s*\}/;
const directVisit = String.raw`if (typeof window !== "undefined" && /^\/releases\/?$/.test(window.location.pathname)) {`;
if (
  !releasesLoader.test(lazyPublic) ||
  !lazyPublic.includes(directVisit + "\n  directReleases = loadReleasesPage();") ||
  !lazyPublic.includes("export const Releases = lazy(() => directReleases ?? loadReleasesPage());") ||
  [...lazyPublic.matchAll(/["']\.\.\/pages\/releases\/page["']/g)].length !== 1 ||
  [...lazyPublic.matchAll(/\bloadReleasesPage\(\)/g)].length !== 3 ||
  directLazyImports.includes(releasesPath)
) {
  fail("expected one shared lazy Releases import warmed only on direct collection visits");
}
directLazyImports.push(releasesPath);

/*
 * The accepted authority was 51 direct lazy public imports.
 * Following added one direct lazy public import.
 * Registry-led onboarding adds one more direct lazy public import.
 *
 * Claimed Artist management adds:
 * - ../pages/artists/manage/page
 *
 * Artist Posts add:
 * - ../pages/artists/update/page
 *
 * Universal Posts add:
 * - ../pages/posts/detail/page
 *
 * Music discovery adds:
 * - ../pages/music/page
 *
 * Personal Playlists add two direct lazy public imports:
 * - ../pages/playlists/person/page
 * - ../pages/playlists/person/detail/page
 *
 * Notifications adds one more direct lazy public import:
 * - ../pages/notifications/page
 *
 * Organization public surface adds one direct lazy public import:
 * - ../pages/organizations/detail/page
 *
 * Phase 6B M1 adds one direct lazy public Audio import:
 * - ../pages/audio/detail/page
 *
 * Phase 6B M2 adds two shared Show imports:
 * - ../pages/shows/detail/page
 * - ../pages/shows/episode/page
 *
 * Public Audio directory convergence adds one direct lazy public import:
 * - ../pages/audio/page
 *
 * Phase 7B V1 adds two public Video imports:
 * - ../pages/video/page
 * - ../pages/video/detail/page
 *
 * Shared Show public-route convergence adds one Show directory import:
 * - ../pages/shows/page
 *
 * Artist Studio Registry Entry Convergence adds one public landing import:
 * - ../pages/artist-studio/page
 *
 * Phase 8A.4 adds one authenticated Field intake import:
 * - ../pages/field/page
 *
 * Phase 8B.3 adds one signed-in Messages import:\n * - ../pages/messages/page\n *\n * Phase 9A.1 removes the final two eager public page modules:
 * - ../pages/magazine/page
 * - ../pages/mobile/magazine/page
 *
 * Phase 9A.3 retires two compatibility-only lazy modules:
 * - ../pages/LegacyArticleRedirect
 * - ../pages/authors/legacy-redirect/page
 *
 * Music Provenance Slice 2 adds two creator-facing lazy modules:
 * - ../pages/credits/page
 * - ../pages/credits/invite/page
 *
 * The current authority is therefore 73 direct lazy imports.
 */
// Engineering Software adds one shared methodology page.
const expectedDirectLazyImportCount = 73;

if (
  directLazyImports.length !==
  expectedDirectLazyImportCount
) {
  fail(
    `expected ${expectedDirectLazyImportCount} direct lazy imports, found ${directLazyImports.length}`,
  );
}

if (
  new Set(directLazyImports).size !==
  directLazyImports.length
) {
  fail(
    "duplicate direct lazy public imports were found",
  );
}

for (const retiredModule of [
  "../pages/music/page",
  "../pages/LegacyArticleRedirect",
  "../pages/authors/legacy-redirect/page",
]) {
  if (directLazyImports.includes(retiredModule)) {
    fail(
      `retired compatibility lazy module returned: ${retiredModule}`,
    );
  }
}

const defaultExportFailures =
  directLazyImports
    .map((moduleName) => {
      const modulePath =
        resolveLazyModule(moduleName);

      const moduleSource =
        fs.readFileSync(
          modulePath,
          "utf8",
        );

      return {
        moduleName,
        modulePath,
        valid:
          hasDefaultExport(moduleSource),
      };
    })
    .filter((result) => !result.valid);

if (defaultExportFailures.length) {
  fail(
    "lazy modules without default exports: " +
    defaultExportFailures
      .map(
        ({ moduleName, modulePath }) =>
          `${moduleName} -> ${modulePath}`,
      )
      .join(", "),
  );
}

for (const requiredModule of [
  "../pages/magazine/page",
  "../pages/mobile/magazine/page",
  "../pages/playlists/page",
  "../pages/playlists/detail/page",
  "../pages/audio/page",
  "../pages/audio/detail/page",
  "../pages/shows/page",
  "../pages/shows/detail/page",
  "../pages/shows/episode/page",
  "../pages/video/page",
  "../pages/video/detail/page",
  "../pages/people/detail/page",
  "../pages/organizations/detail/page",
  "../pages/artists/detail/page",
  "../pages/artist-studio/page",
  "../pages/field/page",
  "../pages/artists/manage/page",
  "../pages/artists/update/page",
  "../pages/posts/detail/page",
  "../pages/charts/edition/page",
  "../pages/charts/methodology/page",
  "../pages/magazine/article/page",
  "../pages/mobile/magazine/article/page",
  "../pages/releases/detail/page",
  "../pages/mobile/releases/detail/page",
  "../pages/following/page",
  "../pages/notifications/page",
  "../pages/credits/page",
  "../pages/credits/invite/page",
  "../pages/messages/page",
  "../pages/start/page",
  "../pages/settings/page",
  "../pages/mobile/settings/page",
  "../pages/api-docs/page",
]) {
  if (!directLazyImports.includes(requiredModule)) {
    fail(
      `required lazy module is missing: ${requiredModule}`,
    );
  }
}

for (const marker of [
  'import("@/components/mobile/MobileFullPlayer").then(',
  "({ MobileFullPlayer }) => ({",
  "default: MobileFullPlayer",
]) {
  if (!lazyPublic.includes(marker)) {
    fail(
      `MobileFullPlayer named-export bridge is missing: ${marker}`,
    );
  }
}

for (const removedBinding of [
  "MobileHome",
  "MobileChartsDirectory",
  "MobileLyricContribution",
]) {
  if (
    config.includes(removedBinding) ||
    lazyPublic.includes(removedBinding)
  ) {
    fail(
      `unused public binding remains: ${removedBinding}`,
    );
  }
}

const routePaths = [
  ...config.matchAll(
    /\bpath:\s*"([^"]+)"/g,
  ),
].map((match) => match[1]);

/*
 * Commit af3dda15 established 147 public route paths.
 * Commit d5c81f32 added two release-scoped track routes,
 * bringing the authority to 149.
 *
 * Commit 6b1388f4 intentionally retired five WordPress
 * runtime paths:
 * - migrate
 * - imports
 * - jobs
 * - jobs/:id
 * - scraper
 *
 * The post-retirement authority was therefore 144 paths.
 *
 * Phase 5A adds three canonical Playlist Admin Studio paths:
 * - playlists
 * - playlists/new
 * - playlists/:playlistId
 *
 * Removing those three paths reproduces the accepted 144-path
 * baseline checksum exactly.
 *
 * The accepted pre-Phase-5B authority is 148 paths.
 * Phase 5B adds two public Playlist routes:
 * - /playlists
 * - /playlists/:slug
 *
 * The current pre-People frontend authority is therefore 150 paths.
 *
 * Person frontend M1 adds one canonical role-neutral public route:
 * - /people/:slug
 *
 * That established 151 paths.
 *
 * Following adds one canonical signed-in route:
 * - /following
 *
 * Registry-led onboarding adds two route paths:
 * - /start
 * - Admin Settings onboarding
 *
 * Claimed Artist experience adds two route paths:
 * - /artists/:slug/manage
 * - community/artist-claims
 *
 * Artist Posts add one public route path:
 * - /artists/:slug/updates/:updateId
 *
 * Universal Posts add one public Person Post route path:
 * - /people/:slug/posts/:postId
 *
 * Music discovery adds one public route path:
 * - /music
 *
 * Personal Playlists add two canonical Person Playlist routes:
 * - /u/:username/playlists
 * - /u/:username/playlists/:playlistSlug
 *
 * Notifications adds one signed-in public route:
 * - /notifications
 *
 * Organization public surface adds one canonical public route:
 * - /organizations/:slug
 *
 * Phase 6A final Audio adds two internal Admin Content paths:
 * - audio
 * - audio/:publicationId
 *
 * These are Admin Studio routes only; Phase 6B public Audio routes remain absent.
 * The accepted pre-M1 authority is therefore 165 paths.
 *
 * Phase 6B M1 adds one Standalone Audio-capable path:
 * - /audio/:slug
 *
 * Phase 6B M2 adds two shared Show identity paths:
 * - /shows/:showSlug
 * - /shows/:showSlug/:episodeSlug
 *
 * Shared Show public-route convergence adds the Show directory:
 * - /shows
 *
 * Public Audio directory convergence adds one public route:
 * - /audio
 *
 * Phase 7A K5B adds two internal Admin Content paths:
 * - video
 * - video/:publicationId
 *
 * These are Admin Studio routes only. They must not change the preserved
 * pre-M1 public route sequence.
 *
 * Phase 7B V1 originally added three public Video routes. Shared Show
 * convergence removes the competing episodic Video path and keeps only:
 * - /video
 * - /video/:slug
 *
 * Artist Studio Registry Entry Convergence adds one public route:
 * - /artist-studio
 *
 * Phase 8A.4 adds one authenticated Field intake path:
 * - /field
 *
 * Phase 8B.3 adds two route paths:\n * - /messages\n * - messages (Admin Messages Control Center)\n *\n * Phase 8B.4 Candidate B adds one Admin Field path:
 * - field
 *
 * Phase 9A.3 later retired the two Release-scoped Track compatibility paths.
 *
 * Public music identity convergence also retires the two UUID-bearing Track
 * paths. Registry UUID remains internal identity; the public Track grammar is:
 * - /tracks/:artistSlug/:trackSlug
 * - /tracks/:artistSlug/:trackSlug/lyrics/contribute
 *
 * Dedicated MIZIZI Admin workflow adds one internal Review path:
 * - mizizi
 *
 * Music Provenance Slice 2 adds two creator-facing paths:
 * - /credits
 * - /credits/invite/:inviteRef
 *
 * PR #1274 added one private WK100 Admin Charts path (wk100-preview) and
 * three WK100 Operations paths. The 2026-11-17 Charts reset retired those four
 * paths together with the legacy Admin Charts engine routes (dashboard,
 * families, ingest, backfill, editions, artist-resolution, snapshots,
 * integration-map, public-api-qa, review-queue, no-match, canon-gaps,
 * ingest-runs, ingest-health, scoring-runs, edition detail) and the two
 * Chart Defaults settings routes. Admin charts analytics paths remain.
 *
 * The Charts reset left 160 paths; Charts 2.0 Phase 2 adds the guarded
 * private Admin Charts Studio path (studio), bringing route authority to 161.
 * Removing the new Studio path and the Credits paths,
 * the Messages paths, the Artist Studio path, the Field intake path, the Admin
 * MIZIZI path, the five declared public Audio and Show paths, the two K5B Admin
 * Video paths, and the two public Video paths reproduces the exact 143-path
 * preserved pre-M1 sequence.
 */
const expectedRoutePathCount = 161;
const publicChartMethodologyPath = "/charts/methodology";
const publicAudioIndexPath = "/audio";
const publicAudioPath = "/audio/:slug";
const publicShowIndexPath = "/shows";
const publicShowPath = "/shows/:showSlug";
const publicShowEpisodePath = "/shows/:showSlug/:episodeSlug";
const publicArtistStudioPath = "/artist-studio";
const publicFieldPath = "/field";
const publicCreditsPath = "/credits";
const publicCreditInvitePath = "/credits/invite/:inviteRef";
const publicMessagesPath = "/messages";
const adminMessagesPath = "messages";
const adminFieldPath = "field";
const adminMiziziPath = "mizizi";
const adminChartsStudioPath = "studio";
const adminVideoIndexPath = "video";
const adminVideoDetailPath = "video/:publicationId";
const publicVideoIndexPath = "/video";
const publicVideoStandalonePath = "/video/:slug";

if (routePaths.length !== expectedRoutePathCount) {
  fail(
    `expected ${expectedRoutePathCount} route paths, found ${routePaths.length}`,
  );
}

for (const retiredChartsAdminPath of [
  "wk100-preview",
  "wk100-operations",
  "wk100-operations/sources",
  "wk100-operations/collection",
  "ingest",
  "ingest/:jobId",
  "scoring-runs",
  "chart-defaults",
]) {
  if (routePaths.includes(retiredChartsAdminPath)) {
    fail(`retired Charts Admin route returned: ${retiredChartsAdminPath}`);
  }
}

for (const retiredRoutePath of [
  "/music",
  "/releases/:artistSlug/:releaseSlug/:trackSlug/lyrics/contribute",
  "/releases/:artistSlug/:releaseSlug/:trackSlug",
]) {
  if (routePaths.includes(retiredRoutePath)) {
    fail(
      `retired Release-scoped Track route returned: ${retiredRoutePath}`,
    );
  }
}

for (const retiredTrackIdentityPath of [
  "/tracks/:artistSlug/:trackSlug/:trackId",
  "/tracks/:artistSlug/:trackSlug/:trackId/lyrics/contribute",
]) {
  if (routePaths.includes(retiredTrackIdentityPath)) {
    fail(
      `retired UUID-bearing Track route returned: ${retiredTrackIdentityPath}`,
    );
  }
}

for (const [routePath, label] of [
  [publicChartMethodologyPath, "Chart Methodology"],
  [publicAudioIndexPath, "Audio Directory"],
  [publicAudioPath, "Standalone Audio"],
  [publicShowIndexPath, "Show Directory"],
  [publicShowPath, "Show"],
  [publicShowEpisodePath, "Show Episode"],
  [publicArtistStudioPath, "Artist Studio"],
  [publicFieldPath, "Field Intake"],
  [publicCreditsPath, "Credits"],
  [publicCreditInvitePath, "Credit Invite"],
  [publicMessagesPath, "Messages"],
  [adminMessagesPath, "Admin Messages Control Center"],
  [adminFieldPath, "Admin Field"],
  [adminMiziziPath, "Admin MIZIZI"],
  [adminChartsStudioPath, "Private Charts Studio"],
  [adminVideoIndexPath, "Admin Video Directory"],
  [adminVideoDetailPath, "Admin Video Detail"],
  [publicVideoIndexPath, "Public Video Directory"],
  [publicVideoStandalonePath, "Public Standalone Video"],
]) {
  if (
    routePaths.filter((candidate) => candidate === routePath).length !== 1
  ) {
    fail(
      `Declared Credits, Artist Studio, Field, Audio, Show, Admin Video, and public Video authority must retain exactly one ${label} route at ${routePath}`,
    );
  }
}

if (
  routePaths.some((routePath) => routePath.startsWith("/audio/shows/")) ||
  routePaths.some((routePath) => routePath.includes("/episodes/")) ||
  routePaths.includes("/video/:showSlug/:episodeSlug")
) {
  fail(
    "rejected Audio-bucket, competing Video Episode, or redundant Episode route grammar returned",
  );
}

const preM1RoutePaths = routePaths.filter(
  (routePath) =>
    routePath !== publicChartMethodologyPath &&
    routePath !== publicAudioIndexPath &&
    routePath !== publicAudioPath &&
    routePath !== publicShowIndexPath &&
    routePath !== publicShowPath &&
    routePath !== publicShowEpisodePath &&
    routePath !== publicArtistStudioPath &&
    routePath !== publicFieldPath &&
    routePath !== publicCreditsPath &&
    routePath !== publicCreditInvitePath &&
    routePath !== publicMessagesPath &&
    routePath !== adminMessagesPath &&
    routePath !== adminFieldPath &&
    routePath !== adminMiziziPath &&
    routePath !== adminChartsStudioPath &&
    routePath !== adminVideoIndexPath &&
    routePath !== adminVideoDetailPath &&
    routePath !== publicVideoIndexPath &&
    routePath !== publicVideoStandalonePath,
);

if (preM1RoutePaths.length !== 142) {
  fail(
    `expected 142 preserved pre-M1 route paths after removing declared later route families, found ${preM1RoutePaths.length}`,
  );
}

const routePayload =
  `${preM1RoutePaths.join("\n")}\n`;

const routeChecksum = crypto
  .createHash("sha256")
  .update(routePayload)
  .digest("hex");

const expectedRouteChecksum =
  "6fb9815f3548f1c5272420abb6e68d7bc2e416675d75a96226d35b74954fa9d5";

if (
  routeChecksum !==
  expectedRouteChecksum
) {
  fail(
    `pre-M1 route path sequence changed: ${routeChecksum}`,
  );
}

if (!/<Suspense\s+fallback=\{\s*<div\s+role="status"\s+aria-live="polite"\s+aria-label="Loading WAKILISHA"\s+className="wk-startup-state"\s*\/\s*>\s*\}/.test(app)) {
  fail(
    "application Suspense boundary is missing",
  );
}

if (
  !packageJson.includes(
    '"performance:audit:public-routes"',
  )
) {
  fail(
    "public route audit is not registered",
  );
}

if (
  !packageJson.includes(
    "npm run performance:audit:public-routes",
  )
) {
  fail(
    "public route audit is not part of the build",
  );
}

console.log(
  "Public route splitting audit passed: " +
  `${directLazyImports.length} lazy imports, ${expectedRoutePathCount} route paths, human-readable Track authority sealed, preserved pre-M1 sequence minus retired Music route.`,
);
