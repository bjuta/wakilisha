# Artist verification: public identity and Registry neutrality

Status: owner-approved product boundary, 15 December 2026. Implementation and runtime acceptance tracked in [#1479](https://github.com/bjuta/wakilisha/issues/1479). Baseline: accepted Generation 8, [#1478](https://github.com/bjuta/wakilisha/pull/1478), main b77afa7056b40942f271f96376f27f0dd10bdec3.

## Binding product decision

Verification confirms that WAKILISHA has verified active representation for a canonical Artist. It belongs to that Artist's public identity, not their music, cultural importance, Registry standing or the truth of their credits. Unclaimed does not mean untrustworthy. Every Artist has equal standing in Registry presentation.

- Use the existing Workbook BadgeCheck and semantic green tokens, either beside the Artist name or on the actual Artist portrait/avatar. Prefer one signal per identity presentation. Preserve the accepted #1478 profile hero and authority panel.
- Apply to Artist discovery cards, Artist search/autocomplete, onboarding/Your People, Related Artists, Following and follower identity lists, Artist-authored Posts, quotes/reposts, structured mentions, notifications, messaging/comments where Artist actors are supported, Artist Studio selection, structured editorial Artist embeds, Artist spotlights, Guides, genre/label Artist directories and other genuine canonical Artist identity presentations.
- No claim-verification badge in Release or Recording presentation: cards, detail headers, billing/credit lists, Track rows, Top Songs, ranked Chart recordings, Playlist Track rows, Track/Release search results, media attachments presenting music, Now Playing, player dock, queue, saved music/history or music pickers. A separately presented Artist discovery/actor identity is not a music credit. Default to no badge for ambiguous contexts. This owner decision supersedes the Now Playing badge example in the 17 October Workbook. Do not add marks to editorial prose or historical quotes.
- No effect on search/discovery ranking, editorial selection, Chart scoring/eligibility, music billing order, admission, MIZIZI trust/provenance, metadata integrity, rights or popularity. No automatic propagation to Person, Organization, Label, group member, manager, writer, producer or work.

## Authority and implementation constraints

Reuse the existing public Artist presentation predicate: active canonical registry_artists row and EXISTS active artist_representations row for its exact UUID. No second ledger, manually editable Registry flag, name matching, provider string inference, Person linkage, actor-type inference or new writer. Pending/rejected/withdrawn claims do not verify; revocation removes verification when no active representation remains. Preserve private claim and representative details.

For collections use a bounded, deduplicated batched read or existing set-based projection, not one RPC per card. Read only public Artist identity and status, preserve order and existing query boundaries, exclude unknown/inactive IDs. Treat missing/error/stale status as unconfirmed. Define bounded freshness, invalidate on claim/representation change where supported, and revalidate on navigation/session focus; no persisted or indefinite positive assertion. No extra reads in music-only surfaces. No public SEO regeneration required solely for a claim status change.

Reuse/extend Workbook primitives (existing WkIcon BadgeCheck; brand-dot on dark, text green on light; accessible label; responsive alignment). A badge component is presentational and must not fetch or infer authority. An avatar overlay must not clip or obstruct the identity action; fallback images follow the same rules.

## Initial audited gaps (not exhaustive)

- src/components/design-system/registry/ArtistCard.tsx accepts slug/name but not UUID/status; callers need canonical identity propagation.
- src/components/search/GlobalSearchSurface.tsx has direct Artist results; src/pages/search/page.tsx uses ArtistCard; separate music results remain neutral.
- src/pages/music/page.tsx has a separate EditorialArtistCard; src/pages/genres/detail/page.tsx and src/pages/labels/detail/page.tsx have direct Artist rows.
- src/components/design-system/music/MusicArtistDiscovery.tsx and registry onboarding models carry Artist IDs.
- src/services/community/posts.ts parses an official field; src/components/community/PostDetailSurface.tsx displays Official Artist text. Audit actual SQL projection before trusting it.
- src/pages/following/page.tsx currently synthesizes official from actorType === "artist"; remove this inference and resolve current exact Artist authority before showing a badge.
- src/pages/artists/detail/components/ArtistDetailHero.tsx and ArtistAuthorityPanel.tsx already use #1478 authority; converge without changing accepted appearance.
- ArticleArtistEmbeds, FeaturedArtistSpotlight, RelatedArtistsShelf, ArtistRolodex, QuotedPostCard, ArtistPostsTimeline, mention/notification/Studio surfaces require call-site inventory. Do not assume Artist actors exist in every social surface.

## Gates

1. Establish exact live and repository read contracts, inventory call sites and existing avatar/name primitives. Design bounded batch authority and freshness policy; validate SQL in disposable replay if needed.
2. Implement shared identity presentation and positive/negative component tests; retain existing profile contract.
3. Converge discovery and social identities, then structured editorial/other identity surfaces. Document each surface as eligible, excluded or unsupported, with source path and proof.
4. Test canonical ID collisions, mixed/unknown IDs, active/unclaimed/revoked/partially revoked representation, anonymous/authenticated readers, expiry/error/race behaviour, long names, avatar fallback, desktop/mobile and request budgets. Negative tests must demonstrate no claim badge or ranking/ordering/eligibility effect on Release/Recording surfaces. Preserve existing credit/provenance signals independently.
5. Local test and actual browser acceptance before PR, then protected checks and governed layer-specific deployment/Finish. SQL/Edge need is determined by the data contract audit; no new Registry schema/ledger, no reporting scheduler change. No Production change is authorized by this document alone.

## Live authority inspection, 15 December 2026

Read-only inspection of Production function definitions confirmed that public.community_get_artist_public_presentation(uuid) uses an active Registry Artist plus EXISTS active representation. Current public.community_get_post(uuid) delegates through legacy_m8c4 and legacy_m8c3 to private.community_present_post_actor(text,uuid,uuid); the latter emits literal 'official',true for active Artist actors, with no active-representation check. This is not current claim verification and must not be trusted for a badge. Following also synthesizes official from actor type. Before modifying either contract, audit all consumers and distinguish historical authorship from current representation. No historical Post should disappear after revocation.

Initial presentation candidate: shared ArtistVerificationMark supports inline and avatar placements and explicit true-only rendering. Refactors only the accepted profile hero and status line; no new identity surface consumes unverified data. Avatar overlay requires a positioned, non-clipping identity container. Collection integration, SQL authority, freshness and complete negative surface coverage remain subsequent gates.
