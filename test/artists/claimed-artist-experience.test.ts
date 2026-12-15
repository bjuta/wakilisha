import { artistSlugVerificationKey, readVerifiedArtistSlugs } from "../../src/services/artists/verificationBatch";
import { followingArtistActorIds, isVerifiedArtistActor, isVerifiedFollowingActor, postVerificationArtistIds } from "../../src/services/artists/postVerification";
import type { FollowingFeedItem } from "../../src/services/community/followingFeed";
import type { CommunityPost } from "../../src/services/community/posts";
import { artistVerificationKey, readVerifiedArtistIds } from "../../src/services/artists/verificationBatch";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ArtistVerificationMark } from "../../src/components/design-system/registry/ArtistVerificationMark";

const migration = readFileSync(
  "docs/engineering/replay-baseline/legacy-migrations/20260814164000_claimed_artist_experience.sql",
  "utf8",
);
const verifier = readFileSync(
  "scripts/control-plane/verify-claimed-artist-experience.sql",
  "utf8",
);
const service = readFileSync(
  "src/services/artists/claimedArtist.ts",
  "utf8",
);
const artistUpdatesService = readFileSync(
  "src/services/artists/artistUpdates.ts",
  "utf8",
);
const artistMusicSubmissionsService = readFileSync(
  "src/services/artists/artistMusicSubmissions.ts",
  "utf8",
);
const artistLaunchToolsService = readFileSync(
  "src/services/artists/artistLaunchTools.ts",
  "utf8",
);
const artistPage = readFileSync(
  "src/pages/artists/detail/page.tsx",
  "utf8",
);
const artistHero = readFileSync(
  "src/pages/artists/detail/components/ArtistDetailHero.tsx",
  "utf8",
);
const authorityPanel = readFileSync(
  "src/pages/artists/detail/components/ArtistAuthorityPanel.tsx",
  "utf8",
);
const managePage = readFileSync(
  "src/pages/artists/manage/page.tsx",
  "utf8",
);
const artistImageField = readFileSync(
  "src/components/artists/ArtistImageField.tsx",
  "utf8",
);
const artistPostComposer = readFileSync(
  "src/components/artists/ArtistPostComposer.tsx",
  "utf8",
);
const artistMediaService = readFileSync(
  "src/services/artists/artistMedia.ts",
  "utf8",
);
const adminClaimsPage = readFileSync(
  "src/pages/admin/community/artist-claims/page.tsx",
  "utf8",
);
const adminCommunityPage = readFileSync(
  "src/pages/admin/community/page.tsx",
  "utf8",
);
const router = readFileSync(
  "src/router/config.tsx",
  "utf8",
);
const lazyPublic = readFileSync(
  "src/router/lazyPublic.tsx",
  "utf8",
);
const lazyAdmin = readFileSync(
  "src/router/lazyAdmin.tsx",
  "utf8",
);
const packageJson = readFileSync("package.json", "utf8");

describe("claimed Artist experience", () => {
  it("keeps claimed presentation separate from canonical Registry Artist writes", () => {
    expect(migration).toContain("create table public.artist_profile_presentations");
    expect(migration).toContain("community_save_artist_profile_presentation");
    expect(migration).toContain("community_submit_artist_registry_correction");
    expect(migration).toContain("community_create_contribution");
    expect(migration).toContain("can_manage_profile");
    expect(migration).not.toMatch(/update\s+public\.registry_artists/i);
    expect(migration).not.toMatch(/insert\s+into\s+public\.registry_artists/i);
    expect(migration).not.toMatch(/delete\s+from\s+public\.registry_artists/i);
    expect(verifier).toContain("claimed Artist command can write canonical Registry Artist rows");
  });

  it("uses M2 claims, representation, team, and review authority instead of duplicating it", () => {
    expect(service).toContain('"community_get_artist_representation_state"');
    expect(service).toContain('"community_submit_artist_claim_v3"');
    expect(service).toContain('"community_withdraw_artist_claim"');
    expect(service).toContain('"community_artist_invite_representative"');
    expect(service).toContain('"community_artist_accept_representation"');
    expect(service).toContain('"community_artist_update_representative"');
    expect(service).toContain('"community_artist_revoke_representation"');
    expect(service).toContain('"community_admin_get_artist_claims_v3"');
    expect(service).toContain('"community_admin_decide_artist_claim"');
    expect(migration).toContain("profile_presentation_updated");
    expect(migration).toContain("or not v_actor_rep.can_manage_team");
    expect(migration).toContain("insufficient_artist_team_privilege");
    expect(verifier).toContain("team reader is not bound to team-management permission");
  });

  it("keeps Supabase RPC calls bound to the client across Artist services", () => {
    for (const artistService of [
      service,
      artistUpdatesService,
      artistMusicSubmissionsService,
      artistLaunchToolsService,
    ]) {
      expect(artistService).toContain("supabase.rpc.bind(supabase)");
      expect(artistService).not.toMatch(/supabase\.rpc\s+as\s+unknown\s+as/);
    }
  });

  it("keeps one canonical Artist page and adds a bounded management route", () => {
    expect(router).toContain('path: "/artists/:slug"');
    expect(router).toContain('path: "/artists/:slug/manage"');
    expect(router).toContain("ArtistManagePage");
    expect(lazyPublic).toContain("ArtistManagePage");
    expect(lazyPublic).toContain("../pages/artists/manage/page");
    expect(artistPage).toContain("ArtistAuthorityPanel");
    expect(artistPage).toContain("getArtistPublicPresentation");
    expect(artistPage).toContain("displayProfileImage");
    expect(artistPage).toContain("displayHeroImage");
  });

  it("keeps public ownership actions quiet without removing claim or management capability", () => {
    expect(artistPage).toContain("artistAuthority?.artistId === artist.id");
    expect(artistPage.match(/official=\{currentArtistAuthority\?\.official === true\}/g)).toHaveLength(2);
    expect(artistHero).toContain("official = false");
    expect(artistHero).toContain("{official && (");
    expect(artistHero).toContain("<ArtistVerificationMark");
    expect(artistHero).toContain('tone="dark"');
    expect(artistHero).toContain("official={official}");
    expect(authorityPanel).toContain("authority?.artistId === artistId && authority.official === true");
    expect(authorityPanel).toContain("authority?.artistId === artistId && authority.official === false");
    expect(authorityPanel).toContain("<ArtistVerificationMark");
    expect(authorityPanel).toContain("visibleLabel");
    expect(authorityPanel).toContain("Request representation");
    expect(authorityPanel).toContain(": unclaimed && canStartClaim ? (");
    expect(authorityPanel).toContain("Claim this Artist");
    expect(authorityPanel).toContain("ri-user-add-line");
    expect(authorityPanel).toContain("Claim under review");
    expect(authorityPanel).toContain("Withdraw Claim");
    expect(authorityPanel).toContain("Withdraw this claim?");
    expect(authorityPanel).toContain("Keep Claim");
    expect(authorityPanel).toContain("Confirm Withdrawal");
    expect(authorityPanel).toContain("withdrawArtistClaim");
    expect(authorityPanel).not.toContain("window.confirm");
    expect(authorityPanel).toContain("Artist Studio");
    expect(authorityPanel).toContain("Edit Profile");
    expect(authorityPanel).toContain("ArtistPostComposer");
    expect(authorityPanel).toContain("Accept Invitation");

    expect(authorityPanel).not.toContain("Official Artist");
    expect(authorityPanel).not.toContain("Managed by the Artist or their team.");
    expect(authorityPanel).not.toContain("WAKILISHA Registry");
    expect(authorityPanel).not.toContain("Built from WAKILISHA's reviewed music records.");
    expect(authorityPanel).not.toContain("Claim This Artist");
  });

  it("recomposes claimed Artist capabilities into one profile-led Artist Studio", () => {
    expect(managePage).toContain("Artist Studio");
    expect(managePage).toContain('label="Home"');
    expect(managePage).not.toContain('label="Posts"');
    expect(managePage).toContain('label="Music"');
    expect(managePage).toContain('label="Insights"');
    expect(managePage).toContain('label="Settings"');
    expect(managePage).toContain('settingsSection === "profile"');
    expect(managePage).toContain('settingsSection === "team"');
    expect(managePage).toContain('settingsSection === "registry"');
    expect(managePage).toContain("Suggest a Registry Correction");
    expect(managePage).toContain("Manage Team");
    expect(managePage).toContain("Add Music");
    expect(managePage).toContain("Create Post");
    expect(managePage).not.toContain('openStudioSection("posts")');
    expect(managePage).not.toContain("Artist Actions");
    expect(managePage).not.toContain("Profile Image URL");
    expect(managePage).not.toContain("Hero Image URL");
    expect(managePage).not.toContain('.from("registry_artists")');

    expect(artistPostComposer).toContain("Create Post");
    expect(artistPostComposer).toContain("Share an update from");
    expect(artistPostComposer).toContain("Photo");
    expect(artistPostComposer).toContain("Link");
    expect(artistPostComposer).toContain("publishArtistUpdate");
    expect(artistPostComposer).toContain("editArtistUpdate");

    expect(artistImageField).toContain("Upload Image");
    expect(artistImageField).toContain("Choose From Your Media");
    expect(artistImageField).toContain("Your Media");
    expect(artistMediaService).toContain("media-upload-api");
    expect(artistMediaService).toContain(
      "uploads/profiles/${safeUserId}/artists/${safeArtistId}",
    );
    expect(artistMediaService).not.toContain("uploads/artists/");
    expect(artistMediaService).not.toContain(
      'form.append("storage_path"',
    );
  });

  it("makes claim review reachable in admin without SQL", () => {
    expect(lazyAdmin).toContain("AdminArtistClaimsPage");
    expect(router).toContain('path: "community/artist-claims"');
    expect(adminCommunityPage).toContain("Artist Claims");
    expect(adminClaimsPage).toContain("Verify Claim");
    expect(adminClaimsPage).toContain("Reject Claim");
    expect(adminClaimsPage).toContain("listArtistClaims");
    expect(adminClaimsPage).toContain("decideArtistClaim");
  });

  it("keeps the M3 contract in the critical suite and public copy free of em dashes", () => {
    expect(packageJson).toContain("test/artists/claimed-artist-experience.test.ts");
    for (const surface of [
      authorityPanel,
      managePage,
      artistImageField,
      artistPostComposer,
      artistMediaService,
    ]) {
      expect(surface).not.toContain("—");
      expect(surface).not.toContain("–");
    }
  });
});

describe("Artist verification identity presentation (#1479)", () => {
  const render = (official: boolean | null | undefined, placement: "inline" | "avatar" = "inline") =>
    renderToStaticMarkup(createElement(ArtistVerificationMark, { official, placement }));

  it("renders the Workbook mark only for explicit current verification", () => {
    const html = render(true);
    expect(html).toContain('data-wk-artist-verification="inline"');
    expect(html).toContain("wk-lucide-badge-check");
    expect(html).toContain("Verified Artist profile");
    expect(html).toContain("sr-only");
    for (const official of [false, null, undefined]) {
      expect(render(official)).toBe("");
      expect(render(official, "avatar")).toBe("");
    }
  });

  it("supports an accessible avatar overlay without introducing another icon", () => {
    const html = render(true, "avatar");
    expect(html).toContain('data-wk-artist-verification="avatar"');
    expect(html).toContain("absolute");
    expect(html).toContain("pointer-events-none");
    expect(html).toContain("wk-lucide-badge-check");
    expect(html).toContain("Verified Artist profile");
  });

  it("keeps the accepted hero and profile line color semantics", () => {
    const hero = renderToStaticMarkup(createElement(ArtistVerificationMark, { official: true, tone: "dark" }));
    expect(hero).toContain("--wk-brand-dot");
    const panel = renderToStaticMarkup(createElement(ArtistVerificationMark, { official: true, visibleLabel: true }));
    expect(panel).toContain("--wk-brand");
    expect(panel).not.toContain("sr-only");
    expect(panel).toContain("Verified Artist profile");
  });

  it("does not introduce Artist claim marks on music work presentation components", () => {
    for (const path of [
      "src/components/design-system/registry/ReleaseCard.tsx",
      "src/components/design-system/music/TrackRow.tsx",
      "src/components/design-system/music/ChartRow.tsx",
      "src/components/design-system/music/PlayerDock.tsx",
      "src/components/design-system/player/PlayerFullSurface.tsx",
      "src/components/design-system/player/PlayerCompactSurface.tsx",
      "src/components/design-system/player/PlayerQueuePanel.tsx",
      "src/pages/releases/detail/components/ReleaseDetailHero.tsx",
      "src/pages/mobile/releases/detail/page.tsx",
      "src/pages/tracks/detail/page.tsx",
      "src/pages/playlists/detail/page.tsx",
      "src/pages/playlists/person/detail/page.tsx",
    ]) {
      expect(readFileSync(path, "utf8"), path).not.toContain("ArtistVerificationMark");
    }
  });
});


describe("Bounded Artist identity verification reads (#1479)", () => {
  const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  it("deduplicates exact IDs and uses at most 100 per request without reordering the caller's collection", async () => {
    const ids = Array.from({ length: 201 }, (_, i) => id(i + 1)).reverse();
    const key = artistVerificationKey([...ids, ids[0], "name-only", null]);
    const sizes: number[] = [];
    const result = await readVerifiedArtistIds(key, async batch => {
      sizes.push(batch.length);
      return batch.map(artist_id => ({ artist_id, official: artist_id === id(101) }));
    }, new AbortController().signal);
    expect(sizes).toEqual([100, 100, 1]);
    expect([...result]).toEqual([id(101)]);
    expect(ids[0]).toBe(id(201));
  });
  it("never grants a mark from unknown, false, duplicate or malformed responses", async () => {
    const signal = new AbortController().signal;
    const key = artistVerificationKey([id(1), id(2)]);
    expect([...await readVerifiedArtistIds(key, async () => [{ artist_id: id(1), official: false }], signal)]).toEqual([]);
    for (const rows of [[{ artist_id: id(3), official: true }], [{ artist_id: id(1), official: "true" }], [{ artist_id: id(1), official: true }, { artist_id: id(1), official: false }], null]) {
      await expect(readVerifiedArtistIds(key, async () => rows, signal)).rejects.toThrow();
    }
  });
  it("does not fetch empty collections or accept an aborted response", async () => {
    const controller = new AbortController();
    const request = async () => { throw new Error("unexpected request"); };
    expect([...await readVerifiedArtistIds("", request, controller.signal)]).toEqual([]);
    await expect(readVerifiedArtistIds(id(1), async () => {
      controller.abort();
      return [{ artist_id: id(1), official: true }];
    }, controller.signal)).rejects.toThrow();
  });
});


describe("Artist identity surface convergence (#1479)", () => {
  it("uses a single directory authority for cards and shelves without altering ranking", () => {
    const page = readFileSync("src/pages/artists/components/ArtistsPageContent.tsx", "utf8");
    expect(page.match(/useArtistVerification\(/g)).toHaveLength(1);
    for (const group of ["paginated", "featured", "chartArtists", "risingArtists", "genreShelves", "originGroups"]) {
      expect(page.slice(page.indexOf("const verifiedDirectoryArtists"), page.indexOf('if (status === "loading")'))).toContain(group);
    }
    for (const file of ["CoverStories", "ChartList", "OriginBento", "RisingStars", "GenreRows"]) {
      const source = readFileSync(`src/pages/artists/components/${file}.tsx`, "utf8");
      expect(source).toContain("ArtistVerificationMark");
      expect(source).not.toContain("useArtistVerification");
    }
  });
  it("only collects actual Artist authors and available quoted Artist authors", () => {
    const artist = { type: "artist", id: "artist-1" };
    const person = { type: "person", id: "artist-1" };
    const quoted = { type: "artist", id: "artist-2" };
    const posts = [
      { actor: artist, quotedPost: { available: true, actor: quoted }, track: { artistId: "music-only" } },
      { actor: person, quotedPost: { available: false, actor: { type: "artist", id: "unavailable" } } },
    ] as unknown as CommunityPost[];
    expect(postVerificationArtistIds(posts)).toEqual(["artist-1", "artist-2"]);
    const verified = new Set(["artist-1"]);
    expect(isVerifiedArtistActor(artist, verified)).toBe(true);
    expect(isVerifiedArtistActor(person, verified)).toBe(false);
    expect(isVerifiedArtistActor(quoted, verified)).toBe(false);
    expect(isVerifiedArtistActor(null, verified)).toBe(false);
  });
  it("does not consult legacy Post official flags or add marks to music attachments", () => {
    for (const file of ["src/components/community/PostDetailSurface.tsx", "src/pages/artists/detail/components/ArtistPostsTimeline.tsx"]) {
      const source = readFileSync(file, "utf8");
      expect(source).toContain("postVerificationArtistIds");
      expect(source).not.toContain("actor.official");
      expect(source.match(/useArtistVerification\(/g)).toHaveLength(1);
    }
    expect(readFileSync("src/components/community/PostTrackAttachment.tsx", "utf8")).not.toContain("ArtistVerificationMark");
  });
});


describe("Following Artist identity boundary (#1479)", () => {
  it("marks only the actual displayed Artist Post or repost actor, not a matched follow or music work", () => {
    const artist = { type: "artist", id: "a" };
    const person = { type: "person", id: "a" };
    const post = { actor: artist };
    const item = { itemType: "post", post, repostActor: null } as unknown as FollowingFeedItem;
    const subject = { targetType: "artist", targetId: "a" };
    const verified = new Set(["a", "b"]);
    expect(isVerifiedFollowingActor(item, subject, verified)).toBe(true);
    expect(isVerifiedFollowingActor(item, { ...subject, targetId: "b" }, verified)).toBe(false);
    expect(isVerifiedFollowingActor(item, { ...subject, targetType: "person" }, verified)).toBe(false);
    expect(isVerifiedFollowingActor(item, subject, new Set())).toBe(false);
    expect(isVerifiedFollowingActor({ ...item, itemType: "release" }, subject, verified)).toBe(false);
    expect(isVerifiedFollowingActor({ ...item, post: null }, subject, verified)).toBe(false);
    expect(isVerifiedFollowingActor({ ...item, repostActor: person } as unknown as FollowingFeedItem, subject, verified)).toBe(false);
    expect(followingArtistActorIds([item, { ...item, itemType: "release" }, { ...item, post: null }])).toEqual(["a"]);
  });
  it("keeps one verification batch per Following or guest identity collection", () => {
    for (const path of ["src/pages/following/page.tsx", "src/components/feature/community/GuestFollowingPicker.tsx"]) {
      const source = readFileSync(path, "utf8");
      expect(source.match(/useArtistVerification\(/g)).toHaveLength(1);
      expect(source).toContain("ArtistVerificationMark");
    }
    const following = readFileSync("src/pages/following/page.tsx", "utf8");
    expect(following).toContain("isVerifiedFollowingActor(item, primarySubject, verifiedArtists)");
    expect(following.slice(following.indexOf('aria-label="New releases from your circle"'), following.indexOf('aria-label="People in your feed"'))).not.toContain("ArtistVerificationMark");
  });
});


describe("Structured Artist identity verification (#1479)", () => {
  it("uses a bounded identity collection for signed-in onboarding and Studio", () => {
    for (const path of ["src/pages/start/page.tsx", "src/pages/artist-studio/page.tsx"]) {
      const source = readFileSync(path, "utf8");
      expect(source.match(/useArtistVerification\(/g)).toHaveLength(1);
      expect(source).toContain("ArtistVerificationMark");
    }
  });
  it("keeps profile Following marks restricted to Artists", () => {
    for (const path of ["src/pages/profile/page.tsx", "src/pages/mobile/profile/page.tsx"]) {
      const source = readFileSync(path, "utf8");
      expect(source).toContain('follow.targetType === "artist" ? [follow.targetId] : []');
      expect(source).toContain('follow.targetType === "artist" && verifiedArtists.has(follow.targetId.toLowerCase())');
    }
  });
  it("does not infer Composer verification from legacy flags or music attachments", () => {
    const source = readFileSync("src/components/community/PostComposer.tsx", "utf8");
    expect(source).toContain('actor.type === "artist" && verifiedArtists.has(actor.id.toLowerCase())');
    expect(source).not.toContain("actor.official");
    const spotlight = readFileSync("src/pages/magazine/components/RegistrySpotlight.tsx", "utf8");
    expect(spotlight).toContain("official={verifiedArtists.has(artist.id.toLowerCase())}");
    expect(spotlight.slice(spotlight.indexOf("export function ReleaseSpotlightSpread"))).not.toContain("verifiedArtists");
  });
});


describe("Canonical Artist slug identity (#1479)", () => {
  it("preserves exact slugs, deduplicates and bounds the transport", async () => {
    const slugs = Array.from({ length: 203 }, (_, i) => `artist-${i}`);
    const key = artistSlugVerificationKey([...slugs, slugs[0], "Artist-0", "a,b", "", null, "é".repeat(513)]);
    const sizes: number[] = [];
    const result = await readVerifiedArtistSlugs(key, async batch => {
      sizes.push(batch.length);
      return batch.map(artist_slug => ({ artist_slug, official: artist_slug === "artist-0" || artist_slug === "a,b" }));
    }, new AbortController().signal);
    expect(sizes).toEqual([100, 100, 5]);
    expect([...result].sort()).toEqual(["a,b", "artist-0"]);
    expect(JSON.parse(key)).toContain("Artist-0");
    expect(JSON.parse(key)).not.toContain("é".repeat(513));
  });
  it("fails closed for wrong keys, duplicate rows, malformed booleans and cancellation", async () => {
    const key = artistSlugVerificationKey(["a", "b"]);
    const signal = new AbortController().signal;
    expect([...await readVerifiedArtistSlugs(key, async () => [{ artist_slug: "a", official: false }], signal)]).toEqual([]);
    for (const rows of [[{ artist_slug: "A", official: true }], [{ artist_slug: "a", official: "true" }], [{ artist_slug: "a", official: true }, { artist_slug: "a", official: false }], [{ artist_id: "a", official: true }]]) {
      await expect(readVerifiedArtistSlugs(key, async () => rows, signal)).rejects.toThrow();
    }
    const controller = new AbortController();
    await expect(readVerifiedArtistSlugs(key, async () => { controller.abort(); return [{ artist_slug: "a", official: true }]; }, controller.signal)).rejects.toThrow();
  });
  it("reads only independent canonical Artist surfaces, not work cards or name-only guides", () => {
    for (const path of [
      "src/pages/artists/detail/components/RelatedArtistsShelf.tsx",
      "src/pages/genres/detail/page.tsx", "src/pages/labels/detail/page.tsx",
      "src/pages/magazine/components/FeaturedArtistSpotlight.tsx",
      "src/pages/magazine/article/page.tsx", "src/pages/magazine/article/components/ArticleArtistEmbeds.tsx",
    ]) {
      const source = readFileSync(path, "utf8");
      expect(source.match(/useArtistSlugVerification\(/g), path).toHaveLength(1);
      expect(source, path).toContain("ArtistVerificationMark");
    }
    const renderer = readFileSync("src/pages/magazine/article/components/ArticleVideoEmbeds.tsx", "utf8");
    expect(renderer).toContain("verifiedArtistSlugs?.has(seg.data.slug)");
    expect(renderer).not.toContain("useArtistSlugVerification");
    for (const path of ["src/pages/guides/detail/sections/ArtistsGridSection.tsx", "src/pages/magazine/article/components/ArticleTrackEmbeds.tsx", "src/pages/magazine/article/components/ArticleReleaseEmbeds.tsx"]) {
      expect(readFileSync(path, "utf8"), path).not.toMatch(/ArtistVerificationMark|useArtistSlugVerification/);
    }
  });
});


describe("Final standalone Artist identity boundaries (#1479)", () => {
  it("keeps Playlist and chart Artist discovery separate from ranked work rows", () => {
    const discovery = readFileSync("src/components/design-system/music/MusicArtistDiscovery.tsx", "utf8");
    expect(discovery.match(/useArtistVerification\(/g)).toHaveLength(1);
    expect(discovery).toContain("artists.map(artist => artist.artistId)");
    expect(discovery).toContain("verifiedArtists.has(artist.artistId.toLowerCase())");
    const rolodex = readFileSync("src/pages/charts/directory/components/ArtistRolodex.tsx", "utf8");
    expect(rolodex).toContain("slugs.length === names.length && slug ? slug : null");
    expect(rolodex).toContain("artist.verificationSlug !== verificationSlug");
    expect(rolodex).toContain("useArtistSlugVerification(artists.map(artist => artist.verificationSlug))");
    expect(rolodex.slice(rolodex.indexOf("function ArtistTrackRow"), rolodex.indexOf("interface ArtistRolodexProps"))).not.toContain("ArtistVerificationMark");
    for (const path of ["src/pages/charts/edition/page.tsx", "src/pages/playlists/detail/page.tsx"]) {
      expect(readFileSync(path, "utf8"), path).not.toContain("ArtistVerificationMark");
    }
  });
  it("fails closed for stale or malformed original profile verification and keeps invitation refresh bounded", () => {
    expect(artistPage).toContain("Date.now() < authoritySnapshot.expiresAt");
    expect(artistPage).toContain("authoritySnapshot.viewer === user.id");
    expect(artistPage).toContain("authoritySnapshot.revision === authorityRevision");
    expect(artistPage).toContain("getArtistPublicPresentation(artistId, controller.signal)");
    expect(artistPage).toContain("ARTIST_VERIFICATION_MAX_AGE_MS");
    expect(artistPage).toContain('document.addEventListener("visibilitychange", onVisibility)');
    expect(authorityPanel).toContain("onAuthorityChanged?.()");
    const service = readFileSync("src/services/artists/claimedArtist.ts", "utf8");
    expect(service).toContain('record.artist_id !== artistId || typeof record.official !== "boolean"');
    expect(service).toContain("request.abortSignal(signal)");
  });
  it("does not infer official status from Artist management or composer permissions", () => {
    expect(artistPostComposer).not.toContain("Official Artist");
    expect(artistPostComposer).toContain("official = false");
    expect(authorityPanel).toContain("official={official}");
    expect(managePage).not.toContain("Official Artist");
    expect(managePage).toContain("verifiedArtists.has(artist.id.toLowerCase())");
  });
});
