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
