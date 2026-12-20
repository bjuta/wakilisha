# Recording source assessment

Status: proposed contract and executable reference. Research remains disabled.
This proposal does not grant database execution, publisher access, publication,
playback, or Registry write authority.

## Separate decisions

Brave may discover open-web leads. Fetching and retaining evidence requires
current access permission, applicable terms and robots checks. The existing
publisher template is unapproved. A publisher's access permission does not
establish the truth of its claims. Do not infer either permission or authority
from a search ranking or domain name.

Assess each exact recording, field and value. The trusted server resolves
publisher identity, original source lineage, applicable field authority and
current permission from governed evidence. A web page or browser request may
not assign its own class or origin group.

## Decision rules

The reference uses integer policy points, not estimated probabilities.
A verified primary authority for the exact field contributes 4 points and can
support a direct recommendation. An independent report contributes 2 points.
A lead contributes 0. Count each verified original lineage once. Syndicated
copies and articles quoting the same source share a lineage. Unknown lineage
cannot contribute to corroboration. Two independent reports with matching
values reach 4 points. Conflicting eligible values require review even if a
primary source exists. No eligible evidence means defer.

Direct and corroborated recommendations are inputs to the existing execution
grant, verifier and audit ledger. They do not replace those checks. For ISRC,
the existing version and Chart determination binding, exact identifier format,
current Registry conflict checks and rollback history remain mandatory.
Weights are policy thresholds and require validation against labelled cases
before they may authorize execution.

## Review

A review must show the exact recording and determination revision, field,
proposed and competing values, source URL, publisher, permitted excerpt,
observation time, original lineage, permission and reason. Show only evidence
the reviewer is authorized to see. Approve and reject must bind to the exact
evidence fingerprints, policy version and current subject revision. Record the
reviewer, decision, timestamp and rationale in the existing immutable history.
A later correction must supersede the decision and reassess dependent claims.
A deferred lead must not automatically create an administrator task.

## Integration gate

The reference assessor is not called by the production worker or database.
Before enabling research, persist trusted provenance and policy versions in
the existing evidence contract, implement the same assessment in the existing
SQL grant/verifier path, and expose the bound review payload and decision
commands in Admin. Test duplicate lineage, conflicts, expiry, revocation,
reassessment and rollback in disposable PostgreSQL. Existing ISRC admission
still requires Apple Music and Spotify; it must not be bypassed by this
reference. Keep the worker stopped until the integration and replay proof pass.
