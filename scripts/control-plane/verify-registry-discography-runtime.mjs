#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = process.cwd();
const read = (path) => readFileSync(resolve(root, path), "utf8");
const requireText = (source, fragment, label) => {
  if (!source.includes(fragment)) {
    throw new Error(`${label}: missing required fragment: ${fragment}`);
  }
};
const forbidText = (source, fragment, label) => {
  if (source.includes(fragment)) {
    throw new Error(`${label}: forbidden fragment present: ${fragment}`);
  }
};

const providerPath = "supabase/functions/registry-discography-provider-fetch/index.ts";
const governedBrokerPath = "supabase/functions/ingest-artist-discography/governedBroker.ts";
const governedHandlerPath = "supabase/functions/ingest-artist-discography/governedHandler.ts";
const governedPlanPath = "supabase/functions/ingest-artist-discography/governedPlan.ts";
const brokerEntrypointPath = "supabase/functions/ingest-artist-discography/index.ts";
const adminClientPath = "src/services/registry/admin/discography.ts";
const publicReadPath = "supabase/functions/public-content-read/index.ts";
const publicClientPath = "src/services/publicContent/client.ts";
const intakeDrawerPath = "src/components/admin/registry/artist-discography/ArtistDiscographyIntakeDrawer.tsx";
const discographyPanelPath = "src/pages/admin/registry/artists/detail/components/DiscographyPanel.tsx";
const artistDetailPath = "src/pages/admin/registry/artists/detail/page.tsx";
const manifestPath = "scripts/control-plane/registry-privileged-writer-manifest.json";
const reviewedAdmissionMigrationPath = "supabase/migrations/20261002162223_discography_review_publication_convergence_v1.sql";
const atomicAdmissionRecoveryMigrationPath = "supabase/migrations/20261004072423_discography_atomic_reviewed_admission_collision_recovery_v1.sql";

const provider = read(providerPath);
const governedBroker = read(governedBrokerPath);
const governedHandler = read(governedHandlerPath);
const governedPlan = read(governedPlanPath);
const brokerEntrypoint = read(brokerEntrypointPath);
const adminClient = read(adminClientPath);
const reviewConflictMigration = read("supabase/migrations/20261121061234_registry_discography_review_conflict_nonretryable_v1.sql");
const publicRead = read(publicReadPath);
const publicClient = read(publicClientPath);
const intakeDrawer = read(intakeDrawerPath);
const discographyPanel = read(discographyPanelPath);
const artistDetail = read(artistDetailPath);
const manifest = JSON.parse(read(manifestPath));
const reviewedAdmissionMigration = read(reviewedAdmissionMigrationPath);
const atomicAdmissionRecoveryMigration = read(atomicAdmissionRecoveryMigrationPath);
const writers = Array.isArray(manifest.writers) ? manifest.writers : [];

// Provider credentials may exist only in the evidence-acquisition boundary.
requireText(provider, 'SUPABASE_SERVICE_ROLE_KEY', providerPath);
requireText(provider, 'required_capability: "manage_registry"', providerPath);
requireText(provider, '.from("admin_settings_secrets")', providerPath);
requireText(provider, 'artist_id?: string', providerPath);
requireText(provider, 'source_payload_fingerprint', providerPath);
requireText(provider, 'provider: "apple_music"', providerPath);
requireText(provider, 'acquired_at: acquiredAt', providerPath);
requireText(provider, 'album_ids?: string[]', providerPath);

// The source-payload hash is a stable hash of normalized provider facts. The
// acquisition timestamp belongs to the immutable observation, not the payload
// hash, and concurrent Album fetch completion order must not perturb identity.
requireText(provider, 'const providerPayload = {', providerPath);
requireText(provider, 'const observation = {', providerPath);
requireText(provider, '...providerPayload,', providerPath);
requireText(provider, 'sha256Hex(providerPayload)', providerPath);
requireText(provider, '.sort((left, right) =>', providerPath);
forbidText(provider, 'sha256Hex(observation)', providerPath);

const singleTitleGuard =
  'const explicitSingleTitle = /(?:\\s[-–—]\\s|\\s*\\()single\\)?$/.test(name);';
const singleGuard =
  'if (isSingle || explicitSingleTitle || trackCount === 1) return "single";';
const epGuard =
  'if (name.includes("ep") || (trackCount >= 2 && trackCount <= 8 && !isComplete)) return "ep";';

requireText(provider, singleTitleGuard, providerPath);
requireText(provider, singleGuard, providerPath);
requireText(provider, epGuard, providerPath);

if (
  provider.indexOf(singleGuard) >
  provider.indexOf(epGuard)
) {
  throw new Error(
    `${providerPath}: Apple Single authority must precede EP track-count heuristic`,
  );
}

// The Admin provider and MIZIZI share the same Apple track projection.
const trackFactsPath = "supabase/functions/_shared/apple-discography-track-facts-v1.ts";
const trackFacts = read(trackFactsPath);
requireText(provider, 'tracks.map(projectAppleDiscographyTrackV1)', providerPath);
requireText(provider, 'from "../_shared/apple-discography-track-facts-v1.ts"', providerPath);
requireText(trackFacts, 'duration_ms: number(a.durationInMillis)', trackFactsPath);
requireText(trackFacts, 'isrc: String(a.isrc ?? "").trim().toUpperCase() || null', trackFactsPath);
requireText(provider, 'const SEARCH_PAGE_SIZE = 25;', providerPath);
requireText(provider, 'const DISCOVERY_SAFETY_LIMIT = 1000;', providerPath);
requireText(provider, 'ids.length === DISCOVERY_SAFETY_LIMIT', providerPath);
requireText(provider, 'skipped_existing_album_ids', providerPath);
requireText(provider, 'artist.metadata?.apple_music_album_ids', providerPath);
requireText(provider, 'targeted: requestedIds.length > 0', providerPath);
requireText(provider, 'apple_music_catalogue_safety_limit_exceeded', providerPath);
forbidText(provider, 'const MAX_ALBUMS = 25;', providerPath);

for (const [path, source] of [
  [publicReadPath, publicRead],
  [publicClientPath, publicClient],
]) {
  requireText(source, 'display_credit', path);
  requireText(source, 'releasePrimaryArtistSlugs', path);
}

requireText(
  publicRead,
  'canonicalReleaseType = String(release.release_type || "").trim().toLowerCase()',
  publicReadPath,
);
requireText(
  publicRead,
  'releaseType: publicReleaseType',
  publicReadPath,
);
requireText(
  publicClient,
  'storedReleaseType',
  publicClientPath,
);

for (const fragment of [
  '.from("registry_artists").insert',
  '.from("registry_artists").update',
  '.from("registry_artists").upsert',
  '.from("registry_artists").delete',
  '.from("registry_releases").insert',
  '.from("registry_releases").update',
  '.from("registry_releases").upsert',
  '.from("registry_releases").delete',
  '.from("registry_tracks").insert',
  '.from("registry_tracks").update',
  '.from("registry_tracks").upsert',
  '.from("registry_tracks").delete',
  '.from("registry_release_artists").insert',
  '.from("registry_release_artists").delete',
  '.from("registry_release_tracks").insert',
  '.from("registry_release_tracks").delete',
  '.from("registry_track_artists").insert',
  '.from("registry_track_artists").delete',
]) {
  forbidText(provider, fragment, providerPath);
}

const providerWriter = writers.find((row) => row.id === "registry-discography-provider-fetch");
if (!providerWriter) {
  throw new Error(`${manifestPath}: missing registry-discography-provider-fetch classification`);
}
for (const [key, expected] of Object.entries({
  authentication: "request_bearer_user",
  authorization: "manage_registry",
  executionAuthority: "service_role_credential_read_only",
  riskClass: "medium",
  disposition: "keep",
  futureBoundary: "provider_evidence_only_no_registry_dml",
  miziziCallable: false,
  humanCallable: true,
  publicCallable: false,
  canonicalMutation: false,
  legacyDebt: false,
})) {
  if (providerWriter[key] !== expected) {
    throw new Error(`${manifestPath}: registry-discography-provider-fetch.${key} drifted`);
  }
}

// Canonical Discography mutation is caller-JWT only and consumes immutable
// evidence through typed RPCs. The Edge broker itself owns no Registry DML and
// no service-role credential.
for (const [path, source] of [
  [brokerEntrypointPath, brokerEntrypoint],
  [governedBrokerPath, governedBroker],
  [governedHandlerPath, governedHandler],
]) {
  forbidText(source, 'SUPABASE_SERVICE_ROLE_KEY', path);
  for (const table of [
    "registry_artists",
    "registry_releases",
    "registry_tracks",
    "registry_release_artists",
    "registry_release_tracks",
    "registry_track_artists",
  ]) {
    forbidText(source, `.from(\"${table}\").insert`, path);
    forbidText(source, `.from(\"${table}\").update`, path);
    forbidText(source, `.from(\"${table}\").upsert`, path);
    forbidText(source, `.from(\"${table}\").delete`, path);
  }
}

requireText(brokerEntrypoint, 'handleGovernedDiscographyRequest', brokerEntrypointPath);
requireText(brokerEntrypoint, 'Deno.serve(handleGovernedDiscographyRequest)', brokerEntrypointPath);
requireText(governedBroker, 'required_capability: "manage_registry"', governedBrokerPath);
requireText(governedBroker, '/functions/v1/registry-discography-provider-fetch', governedBrokerPath);
requireText(governedBroker, 'admin_prepare_registry_discography_evidence_v1', governedBrokerPath);
requireText(governedBroker, 'admin_preview_registry_discography_evidence_v1', governedBrokerPath);
requireText(governedBroker, 'admin_execute_registry_discography_evidence_v1', governedBrokerPath);
requireText(governedBroker, 'admin_create_registry_discography_artist_shell_v1', governedBrokerPath);
requireText(governedHandler, 'evidence_assertion_id', governedHandlerPath);
requireText(governedHandler, 'body.album_ids', governedHandlerPath);
requireText(governedHandler, 'albumIds: requestedAlbumIds.length ? requestedAlbumIds : undefined', governedHandlerPath);
requireText(governedHandler, 'invalid_album_ids', governedHandlerPath);
requireText(adminClient, 'albumIds?: string[]', adminClientPath);
requireText(adminClient, 'album_ids: normalizedAlbumIds', adminClientPath);
requireText(governedHandler, 'approved !== true', governedHandlerPath);
requireText(governedHandler, 'executeReviewedDiscographyEvidence', governedHandlerPath);

// The reviewed plan must reject browser invention and bind exact Artist authority.
for (const fragment of [
  'Provider observation is bound to a different Artist.',
  'was not present in the immutable provider observation.',
  'Provider observation fingerprint must be SHA-256 hex.',
  'Additional primary Artist identity is inconsistent inside one reviewed plan.',
]) {
  requireText(governedPlan, fragment, governedPlanPath);
}
requireText(governedPlan, 'exact_artist_id', governedPlanPath);
requireText(governedPlan, 'provider_source_payload_fingerprint', governedPlanPath);
requireText(governedPlan, 'reviewed_decisions', governedPlanPath);
requireText(governedPlan, 'At least one reviewed selection is required.', governedPlanPath);
forbidText(governedPlan, 'Every observed release must be explicitly reviewed before Apply.', governedPlanPath);
requireText(governedBroker, 'admin_execute_registry_discography_evidence_v1', governedBrokerPath);
requireText(governedHandler, 'invalid_review_action:', governedHandlerPath);
forbidText(governedHandler, 'row.action ?? "ignore"', governedHandlerPath);
forbidText(governedPlan, 'has no albums selected for canonical action', governedPlanPath);

// Frontend contract is exact-Artist + evidence-id based. Apply sends only reviewed
// selection authority, never the provider observation or a caller-authored source fingerprint.
requireText(adminClient, 'artist_id: artistId', adminClientPath);
requireText(adminClient, 'evidence_assertion_id: input.evidenceAssertionId', adminClientPath);
requireText(adminClient, 'selected_albums: input.selections', adminClientPath);
requireText(adminClient, 'approved: true', adminClientPath);
requireText(adminClient, 'await context.clone().json()', adminClientPath);
requireText(adminClient, 'await extractInvokeError(error)', adminClientPath);
requireText(intakeDrawer, 'Review selections', intakeDrawerPath);
requireText(intakeDrawer.slice(intakeDrawer.indexOf('{/* Apply error */}'), intakeDrawer.indexOf('{/* Stats summary bar */}')), '() => setApplyError(null)}', intakeDrawerPath);
requireText(reviewConflictMigration, 'Unresolved provider Artist identity collides with an existing credited-name identity; review is required.', 'review-conflict migration');
if ((reviewConflictMigration.match(/errcode='PT409'/g) ?? []).length !== 2) {
  throw new Error('review-conflict migration: two non-retryable SQL states are required');
}
forbidText(reviewConflictMigration, "errcode='40001'", 'review-conflict migration');
for (const fragment of [
  'provider_album: input.',
  'observation: input.',
  'provider_source_payload_fingerprint: input.',
  'source_payload_fingerprint: input.',
]) {
  forbidText(adminClient, fragment, adminClientPath);
}

// The Artist detail route owns canonical Artist UUID authority. Slug remains
// routing/display context only and cannot be used as Discography mutation authority.
requireText(intakeDrawer, 'discoverGovernedArtistDiscography(artistId)', intakeDrawerPath);
requireText(intakeDrawer, 'currentArtistId: artistId', intakeDrawerPath);
requireText(intakeDrawer, 'evidenceAssertionId', intakeDrawerPath);
requireText(intakeDrawer, 'applyReviewedArtistDiscography({', intakeDrawerPath);
requireText(intakeDrawer, 'Select at least one album to apply.', intakeDrawerPath);
requireText(intakeDrawer, 'action !== "merge" && action !== "canonicalize"', intakeDrawerPath);
forbidText(intakeDrawer, 'Review every release before applying.', intakeDrawerPath);
requireText(intakeDrawer, 'disabled={applying || retryPending || mergeCount + canonCount === 0}', intakeDrawerPath);
requireText(intakeDrawer, 'setAdditionalPrimaryArtists({});', intakeDrawerPath);
requireText(intakeDrawer, 'Apply review', intakeDrawerPath);
requireText(intakeDrawer, 'Confirm Discography review', intakeDrawerPath);
requireText(intakeDrawer, 'Yes, apply review', intakeDrawerPath);
requireText(intakeDrawer, 'onClick={() => setShowConfirm(true)}', intakeDrawerPath);
requireText(intakeDrawer, '{track.artist_name}', intakeDrawerPath);
forbidText(intakeDrawer, 'if (mergeCount > 0)', intakeDrawerPath);
forbidText(intakeDrawer, 'onClick={handleApply}', intakeDrawerPath);
requireText(intakeDrawer, 'Leave', intakeDrawerPath);
forbidText(intakeDrawer, 'Reset defaults', intakeDrawerPath);
forbidText(intakeDrawer, 'autoActions', intakeDrawerPath);
forbidText(intakeDrawer, 'unset will be skipped', intakeDrawerPath);
forbidText(intakeDrawer, 'supabase.functions.invoke(', intakeDrawerPath);
requireText(discographyPanel, 'artistId: string', discographyPanelPath);
requireText(discographyPanel, 'artistId={artistId}', discographyPanelPath);
requireText(artistDetail, 'artistId={artist.id}', artistDetailPath);

const selectedReleaseAuthorityMigration = read("supabase/migrations/20261121170827_registry_discography_selected_release_authority_v1.sql");
for (const fragment of ["review_decision_set_not_observed_subset", "release_operations_not_exact_selected_set", "v_reviewed_artist_rows", "linked to a different Registry Artist", "At least one reviewed selection is required"]) {
  requireText(selectedReleaseAuthorityMigration, fragment, "selected-release authority migration");
}
// Historical Reviewed Registry Admission Spine remains active-ingest,
// artist-scoped, and MIZIZI-sentry guarded.
for (const fragment of [
  "Every observed Release requires one explicit Discography review decision.",
  "registry.draft_identity.reconcile",
  "registry.track.activate",
  "registry.release.activate",
  "active_ingest_v1",
  "mizizi_private.registry_reviewed_admission_sentry_v1",
  "accepted_release_not_active",
  "accepted_track_not_active",
]) {
  requireText(reviewedAdmissionMigration, fragment, reviewedAdmissionMigrationPath);
}
forbidText(
  reviewedAdmissionMigration,
  "|| v_artist_slug",
  reviewedAdmissionMigrationPath,
);

for (const fragment of [
  "registry_reviewed_release_slug_v2",
  "registry.release.identity.reconcile",
  "active_ingest_v2",
  "registry-reviewed-release-identity-v1",
  "Canonical admission is one savepoint-bounded unit",
  "release_identity_reconciliation",
]) {
  requireText(
    atomicAdmissionRecoveryMigration,
    fragment,
    atomicAdmissionRecoveryMigrationPath,
  );
}

const atomicApplyFunctionMatch = atomicAdmissionRecoveryMigration.match(
  /create or replace function\s+public\.admin_execute_registry_discography_evidence_v1\([\s\S]*?\n\$\$;/,
);
if (!atomicApplyFunctionMatch) {
  throw new Error(
    `${atomicAdmissionRecoveryMigrationPath}: atomic Apply function definition missing`,
  );
}
const atomicApplyFunction = atomicApplyFunctionMatch[0];
forbidText(
  atomicApplyFunction,
  "v_errors:=v_errors||to_jsonb(v_child_ref",
  "public.admin_execute_registry_discography_evidence_v1",
);

const brokerWriter = writers.find((row) => row.id === "ingest-artist-discography");
if (!brokerWriter) {
  throw new Error(`${manifestPath}: missing ingest-artist-discography classification`);
}
for (const [key, expected] of Object.entries({
  authentication: "request_bearer_user",
  authorization: "manage_registry",
  executionAuthority: "caller_jwt_reviewed_evidence_typed_exact_grants",
  riskClass: "high",
  disposition: "keep",
  futureBoundary: "reviewed_evidence_exact_set_discography_authority",
  miziziCallable: false,
  humanCallable: true,
  publicCallable: false,
  canonicalMutation: true,
  legacyDebt: false,
})) {
  if (brokerWriter[key] !== expected) {
    throw new Error(`${manifestPath}: ingest-artist-discography.${key} drifted`);
  }
}

const catalogPath = "supabase/functions/_shared/apple-discography-catalog-v1.ts";
const catalog = read(catalogPath);
requireText(provider, "fetchAppleDiscographyAlbumV1 as fetchAlbum", providerPath);
requireText(provider, "appleContinuation", providerPath);
requireText(catalog, "fetchCompleteRelationship", catalogPath);
requireText(catalog, 'url.origin !== "https://api.music.apple.com"', catalogPath);
requireText(catalog, 'redirect: "error"', catalogPath);
requireText(governedHandler, 'mode === "discover"', governedHandlerPath);
requireText(governedHandler, 'mode === "acquire"', governedHandlerPath);
requireText(governedBroker, "admin_validate_registry_discography_acquisition_v1", governedBrokerPath);
requireText(adminClient, "acquireGovernedArtistDiscography", adminClientPath);
requireText(intakeDrawer, "evidenceByAlbumId", intakeDrawerPath);
requireText(intakeDrawer, "pendingApply.current.shift()", intakeDrawerPath);
requireText(intakeDrawer, "Retry same selections", intakeDrawerPath);

console.log("REGISTRY_DISCOGRAPHY_RUNTIME_CONVERGENCE_PASS");
