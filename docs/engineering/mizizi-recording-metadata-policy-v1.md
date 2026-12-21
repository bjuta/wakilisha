# Recording metadata assessment policy v1

This policy evaluates private candidates from retained evidence. It does not grant
execution authority, write Registry assertions, create releases or tracks, or
authorize publication. The existing ISRC admission remains unchanged.

## Duration

Require a current verified chart-anchored ISRC decision and its two unchanged
Apple Music and Spotify evidence receipts. Reject conflicting observations,
different ISRCs, explicit version disagreements and duration spreads above 2,000
ms. Where an existing Registry duration agrees within tolerance, retain it.
Otherwise use the chart-anchored Apple observation as the candidate value and
retain the observed range and both evidence IDs. A candidate is not an exact
measurement of the audio file.

## Release

Require provider release identifiers verified against their source responses,
matching canonical release mappings or a valid matching GTIN, matching title
and matching date precision and value. Conflicting identifiers defer the
assessment. Matching recording ISRCs or release titles alone do not establish
that two releases are the same. Preserve release-specific dates and precision.

The retained observations currently contain release titles and dates but no
verified release IDs or GTINs. They cannot establish release identity under
this policy. Obtain missing identifiers only when needed, using the existing
research budget and source governance.

## Integration and authority

The caller must supply receipts bound to the same current recording,
determination and case revision, with verified fingerprints and revocations
checked. The assessment function cannot authenticate caller-supplied evidence.

Before persisting decisions, implement the restricted database admission and
verification path with separate scoped authority for duration and release
knowledge, idempotent receipts and governed supersession. Release identity
requires verified release-level evidence. Public display and canonical Registry
mutation remain separately governed.
