import {
  existsSync,
  readFileSync,
} from "node:fs";
import { describe, expect, it } from "vitest";

import {
  canonicalTrackUrl,
  trackUrl,
} from "../src/utils/trackUrl";

describe("canonical public Track and Release routes", () => {
  it("keeps Registry UUID internal and uses Artist-scoped Track URLs", () => {
    expect(
      trackUrl("Legendary", ["Nyashinski"]),
    ).toBe("/tracks/nyashinski/legendary");

    expect(
      canonicalTrackUrl(
        "wakadinali",
        "interlude",
      ),
    ).toBe("/tracks/wakadinali/interlude");

    const trackUrlSource = readFileSync(
      "src/utils/trackUrl.ts",
      "utf8",
    );
    expect(trackUrlSource).not.toContain("trackId");
  });

  it("retires UUID-bearing and Release-scoped Track route ownership without redirects", () => {
    const router = readFileSync(
      "src/router/config.tsx",
      "utf8",
    );
    const trackPage = readFileSync(
      "src/pages/tracks/detail/page.tsx",
      "utf8",
    );
    const lyricsPage = readFileSync(
      "src/pages/tracks/lyrics/contribute/page.tsx",
      "utf8",
    );
    const releasePage = readFileSync(
      "src/pages/releases/detail/page.tsx",
      "utf8",
    );
    const mobileReleasePage = readFileSync(
      "src/pages/mobile/releases/detail/page.tsx",
      "utf8",
    );
    const articlePage = readFileSync(
      "src/pages/magazine/article/page.tsx",
      "utf8",
    );
    const articleService = readFileSync(
      "src/services/articles/articleAdminService.ts",
      "utf8",
    );
    const seoEdge = (readFileSync(
      "supabase/functions/_shared/seo-publication-projection.ts",
      "utf8",
    ) + "\n" + readFileSync(
      "supabase/functions/seo-sitemap-admin/index.ts",
      "utf8",
    ));
    const prerender = readFileSync(
      "scripts/seo/prerender-metadata.mjs",
      "utf8",
    );
    const sitemapBuilder = readFileSync(
      "scripts/seo/build-public-sitemap-html.mjs",
      "utf8",
    );
    const seoAudit = readFileSync(
      "scripts/seo/audit-prerender-output.mjs",
      "utf8",
    );

    expect(router).toContain(
      'path: "/tracks/:artistSlug/:trackSlug"',
    );
    expect(router).toContain(
      'path: "/tracks/:artistSlug/:trackSlug/lyrics/contribute"',
    );
    expect(router).not.toContain(
      'path: "/tracks/:artistSlug/:trackSlug/:trackId"',
    );
    expect(router).not.toContain(
      'path: "/releases/:artistSlug/:releaseSlug/:trackSlug"',
    );

    for (const retiredOwner of [
      "LegacyEntityRedirect",
      "LegacyTaxonomyRedirect",
      "LegacyArticleRedirect",
      "LegacyAuthorPersonRedirect",
    ]) {
      expect(router).not.toContain(retiredOwner);
    }

    expect(trackPage).not.toContain("trackId } = useParams");
    expect(trackPage).not.toContain(
      "[artistSlug, trackSlug, trackId,",
    );
    expect(trackPage).not.toContain(
      "release_slug: releaseSlug",
    );
    expect(lyricsPage).not.toContain("trackId,");
    expect(lyricsPage).not.toContain(
      "trackId ||",
    );
    expect(releasePage).toContain("data.trackCount <= 1");
    expect(releasePage).not.toContain("navigate(");
    expect(mobileReleasePage).toContain("data.trackCount <= 1");
    expect(mobileReleasePage).not.toContain("navigate(");

    expect(articlePage).not.toContain("lookupSlugRedirect");
    expect(articleService).not.toContain("insertSlugRedirect");
    expect(articleService).not.toContain("lookupSlugRedirect");
    expect(articleService).not.toContain("wk_slug_redirects");

    expect(seoEdge).toContain(
      'loc: makeUrl(`/tracks/${artistSlug}/${semanticSlug}`)',
    );
    expect(seoEdge).toContain(
      '.eq("status", "active")',
    );
    expect(seoEdge).toContain(
      "preferredOrderedArtist",
    );
    expect(seoEdge).toContain(
      "normalizedCreditOrder",
    );
    expect(seoEdge).not.toContain(
      "row.credit_order || 999",
    );
    expect(seoEdge).not.toContain(
      'path: `/releases/${releaseArtistSlug}/${releaseSlug}/${row.slug}`',
    );
    expect(seoEdge).not.toContain(
      "const scopedItems:",
    );
    expect(prerender).toContain(
      'parts[0] === "tracks" &&',
    );
    expect(prerender).toContain(
      "parts.length === 3",
    );
    expect(prerender).not.toContain(
      'parts[0] === "releases" && parts.length >= 4',
    );
    expect(sitemapBuilder).toContain(
      "SEO metadata manifest contains retired public music identities",
    );
    expect(seoAudit).toContain(
      "Registry Track metadata must use canonical Artist-scoped Track identity.",
    );

    for (const retiredModule of [
      "src/services/slugRedirects.ts",
      "src/pages/LegacyArticleRedirect.tsx",
      "src/pages/authors/legacy-redirect/page.tsx",
    ]) {
      expect(existsSync(retiredModule)).toBe(false);
    }
  });

  it("fails closed on ambiguous or wrong-Artist Track identity", () => {
    const edge = readFileSync(
      "supabase/functions/public-content-read/index.ts",
      "utf8",
    );

    expect(edge).toContain(
      'reason: "ambiguous_track_slug"',
    );
    expect(edge).toContain(
      "identityReviewRequired: true",
    );
    expect(edge).not.toContain(
      "canonicalIdentityRequired",
    );
    expect(edge).not.toContain(
      "isTrackIdentityPath",
    );
    expect(edge).not.toContain(
      "isReleaseTrackPath",
    );
    expect(edge).not.toContain(
      '.eq("id", urlTrackId)',
    );

    const scopedTrackResolver = edge.slice(
      edge.indexOf("async function findTrackByScopedPublicSlug("),
      edge.indexOf("async function findReleaseByScopedPublicSlug("),
    );
    expect(scopedTrackResolver).toContain(
      "matches.length !== 1",
    );
    expect(scopedTrackResolver).toContain(
      '.eq("is_primary", true)',
    );
    expect(scopedTrackResolver).toContain(
      '.eq("status", "active")',
    );
    expect(scopedTrackResolver).not.toContain(
      "needs_review",
    );
    expect(scopedTrackResolver).not.toContain(
      "draft",
    );
    expect(scopedTrackResolver).not.toContain(
      "return matches.sort",
    );

    const publicTrackBranch = edge.slice(
      edge.indexOf('else if (path.startsWith("/tracks/"))'),
      edge.indexOf('if (path.startsWith("/charts/"))'),
    );
    expect(publicTrackBranch).not.toContain(
      '.eq("slug", trackSlug)',
    );
    expect(publicTrackBranch).not.toContain(
      "Chart-entry fallback",
    );
    expect(publicTrackBranch).toContain(
      '.eq("is_primary", true)',
    );
    expect(publicTrackBranch).not.toContain(
      'reason: "track_not_found_for_artist"',
    );
    expect(publicTrackBranch).not.toContain(
      "artist_slug.ilike.%",
    );
    expect(publicTrackBranch).toContain(
      "const mainArtists = artistsWithRoles",
    );
    expect(publicTrackBranch).toContain(".filter(isBoundPublicMainArtist)");
    expect(publicTrackBranch).toContain(".sort(comparePublicTrackArtists)");
    expect(publicTrackBranch).toContain(
      "const canonicalMainArtist = mainArtists[0]",
    );
    expect(publicTrackBranch).toContain(
      "const routeBindings = mainArtists.map",
    );
    expect(publicTrackBranch).toContain(
      "canonicalPath",
    );
    expect(publicTrackBranch).toContain(
      "loadPublicTrackProvenance",
    );

    const releaseResolver = edge.slice(
      edge.indexOf("async function findReleaseByScopedPublicSlug("),
      edge.indexOf("function extractYear", edge.indexOf("async function findReleaseByScopedPublicSlug(")),
    );
    expect(releaseResolver).toContain(
      '.eq("is_primary", true)',
    );
    expect(edge).not.toContain(
      "byReleaseSlug",
    );

    const chartArtistResolver = edge.slice(
      edge.indexOf("async function resolvePublicChartEntryArtists("),
      edge.indexOf("function extractLabelAndGenres"),
    );
    expect(chartArtistResolver).toContain(
      "canonical_track_id",
    );
    expect(chartArtistResolver).not.toContain(
      "trackSlugsNeedingLookup",
    );
    expect(chartArtistResolver).toContain(
      '.in("track_id", allTrackIds)',
    );
    expect(chartArtistResolver).toContain(
      '.in("slug", relationshipSlugs)',
    );
    expect(chartArtistResolver).toContain(
      '.in("alias_slug", relationshipSlugs)',
    );
  });

  it("converges ordered Artist SEO authority and Person-vs-MusicGroup JSON-LD", () => {
    const publicEdge = readFileSync(
      "supabase/functions/public-content-read/index.ts",
      "utf8",
    );
    const seoEdge = (readFileSync(
      "supabase/functions/_shared/seo-publication-projection.ts",
      "utf8",
    ) + "\n" + readFileSync(
      "supabase/functions/seo-sitemap-admin/index.ts",
      "utf8",
    ));
    const schemaOrg = readFileSync(
      "src/components/seo/SchemaOrg.tsx",
      "utf8",
    );
    const artistPage = readFileSync(
      "src/pages/artists/detail/page.tsx",
      "utf8",
    );
    const trackPage = readFileSync(
      "src/pages/tracks/detail/page.tsx",
      "utf8",
    );

    expect(publicEdge).toContain(
      "artist_type, gender, origin_iso2",
    );
    expect(publicEdge).toContain(
      'artistType: String(artist.artist_type || "")',
    );
    expect(publicEdge).not.toContain(
      "artistType: String(artist.gender",
    );
    expect(publicEdge).toContain(
      '.select("id, artist_type")',
    );
    expect(publicEdge).toContain(
      "artistType: artistTypeById.get",
    );
    expect(publicEdge).toContain(
      "a.artistId.localeCompare(b.artistId)",
    );

    expect(seoEdge).toContain(
      "normalizedCreditOrder",
    );
    expect(seoEdge).toContain(
      "preferredOrderedArtist",
    );
    expect(seoEdge).toContain(
      "value === null",
    );
    expect(seoEdge).not.toContain(
      "row.credit_order || 999",
    );

    expect(schemaOrg).toContain(
      'export interface MusicPersonSchema',
    );
    expect(schemaOrg).toContain(
      'export type MusicArtistSchema',
    );
    expect(schemaOrg).toContain(
      'case "Person":',
    );
    expect(schemaOrg).toContain(
      "MusicArtistSchema | MusicArtistSchema[]",
    );

    expect(artistPage).toContain(
      'artist.artistType === "solo"',
    );
    expect(artistPage).toContain(
      '"@type": "Person"',
    );
    expect(artistPage).toContain(
      '"@type": "MusicGroup"',
    );

    expect(trackPage).toContain(
      "const schemaArtists: MusicArtistSchema[]",
    );
    expect(trackPage).toContain(
      'artist.artistType === "solo"',
    );
    expect(trackPage).toContain(
      "schemaArtists.length === 1",
    );
  });

  it("keeps Track capability and Release context without UUID route material", () => {
    const desktopRelease = readFileSync(
      "src/pages/releases/detail/components/ReleaseTracklist.tsx",
      "utf8",
    );
    const mobileRelease = readFileSync(
      "src/pages/mobile/releases/detail/page.tsx",
      "utf8",
    );
    const trackPage = readFileSync(
      "src/pages/tracks/detail/page.tsx",
      "utf8",
    );
    const trackCreditsSection = readFileSync(
      "src/pages/tracks/detail/components/TrackCreditsSection.tsx",
      "utf8",
    );

    expect(desktopRelease).toContain(
      "canonicalTrackUrl(",
    );
    expect(mobileRelease).toContain(
      "canonicalTrackUrl(",
    );
    expect(desktopRelease).toContain(
      "track.artistSlug",
    );
    expect(desktopRelease).toContain(
      "artistSlug: t.artistSlug || undefined",
    );
    expect(mobileRelease).toContain(
      "track.artistSlug",
    );
    expect(mobileRelease).toContain(
      "artistSlug: track.artistSlug || undefined",
    );

    for (const capability of [
      "From This Release",
      "Track Details",
      "Registry Details",
      "Your Listening",
      "TrackReleaseTracklist",
      "TrackListeningSignalPanel",
      "TrackMomentSummary",
      "TrackChartSparkline",
      "ChartKpiGrid",
      "TrackCreditsSection",
      "TrackLyricsSection",
      "TrackRelatedTracks",
      "ConnectedArtists",
      "ContributionBadges",
      "CommunitySection",
      "TrackActionsMenu",
      "lyricsContributionPath",
    ]) {
      expect(trackPage).toContain(capability);
    }

    const trackMore = readFileSync(
      "src/components/tracks/TrackActionsMenu.tsx",
      "utf8",
    );
    // Chapter 25 preserves Add to Playlist behind More, not in the hero.
    expect(trackPage).toContain("<TrackActionsMenu");
    expect(trackMore).toContain("<AddToPlaylistButton");

    expect(trackCreditsSection).toContain(
      "How we know this",
    );
    expect(trackCreditsSection).toContain(
      "I worked on this",
    );
    expect(trackCreditsSection).toContain(
      "pb-[calc(6rem+env(safe-area-inset-bottom))]",
    );
    expect(trackPage).toContain(
      "artistSlug: artistSlug || track.artistSlug || undefined",
    );
  });
  it("bounds Registry sitemap reads without losing canonical URLs or metadata", () => {
    const seoEdge = (readFileSync(
      "supabase/functions/_shared/seo-publication-projection.ts",
      "utf8",
    ) + "\n" + readFileSync(
      "supabase/functions/seo-sitemap-admin/index.ts",
      "utf8",
    ));
    const sitemapBuilder = readFileSync(
      "scripts/seo/build-public-sitemap-html.mjs",
      "utf8",
    );
    const buildItems = seoEdge.slice(
      seoEdge.indexOf("async function buildInternalItems("),
      seoEdge.indexOf("for (const row of articles.data"),
    );

    expect(buildItems).toMatch(
      /fetchAllPages\(\s*"registry_tracks",\s*\(from, to\) =>\s*db\s*\.from\("registry_tracks"\)\s*\.select\("id, slug, title, updated_at", \{ count: "exact" \}\)\s*\.eq\("status", "active"\)\s*\.order\("id", \{ ascending: true \}\)\s*\.range\(from, to\)/,
    );
    expect(buildItems).toMatch(
      /fetchAllPages\(\s*"registry_releases",\s*\(from, to\) =>\s*db\s*\.from\("registry_releases"\)\s*\.select\("id, slug, metadata, updated_at", \{ count: "exact" \}\)\s*\.in\("status", \["active", "draft"\]\)\s*\.order\("id", \{ ascending: true \}\)\s*\.range\(from, to\)/,
    );
    expect(buildItems).not.toMatch(
      /\.from\("registry_tracks"\)\s*\.select\("\*"\)/,
    );
    expect(buildItems).not.toMatch(
      /\.from\("registry_releases"\)\s*\.select\("\*"\)/,
    );

    const detailLookup = seoEdge.slice(
      seoEdge.indexOf("const SEO_METADATA_DETAIL_PROJECTIONS:"),
      seoEdge.indexOf("async function fetchSeoContentOverrideMap("),
    );
    for (const field of ["title", "normalized_title", "artwork_url", "metadata", "created_at", "updated_at"]) {
      expect(detailLookup).toContain(field);
    }
    expect(detailLookup).toContain('registry_releases: "id, slug, title, normalized_title, release_date, artwork_url, description, metadata, created_at, updated_at"');
    expect(detailLookup).toContain('const batchSize = 250;');
    expect(detailLookup).toContain('requireExactSeoIds(table, batch, data)');
    expect(seoEdge).not.toContain("async function fetchRowsBySlug(");
    expect(detailLookup).toContain('.in("id", batch)');
    expect(detailLookup).toContain('.limit(batch.length)');
    expect(detailLookup).not.toContain('.select("*").in("id", uniqueIds)');

    expect(seoEdge).toContain('loc: makeUrl(`/tracks/${artistSlug}/${semanticSlug}`)');
    expect(seoEdge).toContain('loc: makeUrl(`/releases/${artistSlug}/${row.slug}`)');
    expect(sitemapBuilder).toContain('if (sitemapHtmlLinkCount < 1000)');
  });

});
