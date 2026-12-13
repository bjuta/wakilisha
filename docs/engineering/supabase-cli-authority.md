# Supabase CLI authority and convergence

Status: version responsibility reconciliation, 13 December 2026. Reviewed deployed repository main: `4432163c7b3f04d4813b51ceeb325147fd063fd2`. This is a documented operating policy, not a promotion of a new CLI binary. Existing version-specific runtime guards remain in force until an explicitly reviewed toolchain transition. Do not reinterpret this record as approval to deploy.

## Current version lanes

| Lane | Exact version | Current repository authority |
| --- | --- | --- |
| Canonical migration, schema and Production migration promotion | 2.107.0 | `.github/workflows/critical-control-plane.yml`, `.github/workflows/repository-migration-production-promotion.yml`, `scripts/control-plane/generate-live-schema.sh`, `verify-live-schema.sh`, `verify-live-migration-history.mjs`, `record-migration-replay-proof.mjs`; public runtime watch API-key resolution also pins 2.107.0 |
| Existing Mizizi Release and Track Production control planes | 2.108.0 | `scripts/control-plane/mizizi-release-production-control-plane.mjs` and `mizizi-track-production-control-plane.mjs` explicitly pin this version for link and db query. Preserve their own execution/approval boundaries. |
| Disposable replay, Docker and Auth acceptance | 2.121.0 | `.github/workflows/mizizi-slice1-disposable-postgres.yml`, selected acceptance scripts including Terms and governed SEO evidence; immutable historical operator proofs also record this version. Never use an acceptance fixture as Production promotion authority. |
| Governed SEO managed read-only acquisition | 3.1.0 | `scripts/seo/collect-governed-managed-sql.mjs` requires exact accepted version and capabilities; private scheduler config selects the existing absolute binary path. Only authenticated read-only managed statements with explicit Production project and JSON output are admitted. |
| Upgrade advertisement | 3.6.0 | Observed in operator CLI notice; no acceptance or authorization established. |

A bare PATH lookup, Homebrew update, npm latest tag, global version override or a newer version notice is not deployment authority. Do not substitute the globally installed CLI for a pinned invocation. The v2 and v3 CLIs address different tested contracts. CLI version is not PostgreSQL, Auth, Edge runtime or Supabase project version.

For existing Edge deployments, use the exact accepted per-function deployment workflow and its tool provenance; the audit above did not establish a universal separate Edge CLI pin. No CLI version is itself authority to deploy an Edge function.

## Operator rule

Before any CLI-dependent operation, identify its lane and exact target, resolve the actual executable or exact package pin, verify its version and command capabilities, and verify the already approved authentication and target boundary without exposing secrets. If an override conflicts with a lane, HOLD. A local inventory may inspect executable locations, hashes, versions and cached package metadata; do not install software, relink projects, modify shell startup files, change authentication, restart a stack or query Production merely to inventory the toolchain. Preserve historical proof versions exactly as recorded. Never rewrite migration history or generated schema to conceal tooling drift.

For the current SEO incident: preserve the private 3.1.0 binary, accepted scheduler, earlier checkpoint and failed acquisition journal. On 13 December the new v2-body SQL (body envelope version, not CLI major version) reached Production with the approved read-only role and a 19.70-second logged SELECT; CLI response failed, with original underlying error unavailable. The subsequent diagnostic patch passed locally and made zero Production calls. No evidence yet attributes the failure to CLI version. Do not upgrade or retry the expensive capture to test a guess. Resource qualification #1371 still applies.

## Permanent convergence gate

The desired end state is one maintained, machine-readable repository version registry and fail-closed version/target checks in all active CLI entrypoints; retain explicitly scoped exceptions until independently retired. A single registry is not a requirement to force one binary into incompatible roles. Prefer one tested supported major/version after compatibility is established, not before.

Consolidate the migration, schema and replay consumers only through a separately reviewed toolchain change. Establish v3 command/flag/config parity with the official migration guide, test in an unlinked disposable stack, compare exact migration filenames and ledger, schema/types and ACLs, verify Auth/Edge packaging and target/confirmation guards where used, exercise negative wrong-version/wrong-target checks, and prove any managed read-only transport changes with bounded representative responses. Protected CI, independently reviewed evidence and a coordinated release are required before changing a pinned lane. Do not change the accepted Mac LaunchAgent binary or configuration without exact-main/checkpoint reconciliation. Keep historical proof validators compatible with historical receipts; new pins must not rewrite those receipts.

Source: [official v3 migration guide](https://supabase.com/docs/guides/local-development/cli/migrating-to-v3), [official local/hosted command guide](https://supabase.com/docs/guides/local-development/local-and-hosted-projects), [#1377](https://github.com/bjuta/wakilisha/issues/1377), [#1371](https://github.com/bjuta/wakilisha/pull/1371).

## Operator binary inventory (13 December 2026)

Operator readback (not a vendor signature attestation):

| Executable | Version | Observed SHA-256 |
| --- | --- | --- |
| Homebrew PATH CLI, resolving to `/opt/homebrew/Cellar/supabase/2.107.0/bin/supabase` | 2.107.0 | `ce144c21c06e5ad5b9bdb6566fabcdadb15f32d72c8fbe8ba77eae994753a601` |
| Dedicated absolute-path managed SEO executable selected by the accepted scheduler configuration | 3.1.0 | `9a20366df5eff359fbbbf85aa0befc8a39d2b0a74daa5bfc3812f92d21aa876e` |

The two PATH listings resolve to the same Homebrew executable. Cached npm package versions: 2.107.0, 2.108.0, 2.114.0, 2.115.0, 2.116.0, 2.118.0, 2.121.0, 3.1.0, 3.2.0. Cache presence is not an executable admission or permission to use an unreviewed version. Do not delete historical caches or upgrade either accepted executable. No installations, upgrades, database calls or scheduler changes in the inventory.

The reviewed version registry is [supabase-cli-authority.json](supabase-cli-authority.json). The draft offline verifier `node scripts/control-plane/verify-supabase-cli-pins.mjs` checks 18 reviewed literal pin anchors and is wired into `npm run control-plane:verify` in the draft. Exact-main source inspection and a wrong-version negative fixture passed. This is a static drift check for the listed entrypoints, not runtime authentication/target enforcement, exhaustive detection of future new CLI callers, or vendor binary attestation. Full repository execution/protected CI and coordinated merge remain pending. Existing runtime pins remain unchanged; do not claim a unified CLI runtime or completed upgrade.

The SEO acquisition failure remains unresolved and is not attributable to a version conflict on the basis of this inventory. Preserve the diagnostic correction and do not initiate another full-source capture before the resource gate under #1371.
