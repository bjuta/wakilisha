# Governed source-transition capacity review v1

## Purpose

The normal publication postflight reviews up to 100 changed routes and 200 retirement rows. A larger source-changing transition uses one exact, separately reviewed packet before staging. It does not turn a source receipt into publication authority.

## Packet

When a candidate exceeds the ordinary route limit and the presentation-only review does not apply, the governed stage writes `source-transition-review.UNAPPROVED.json` in its private candidate directory.

The packet binds:

- the accepted receipt digest and source epoch;
- the candidate source epoch and a semantic candidate digest;
- accepted and candidate manifests;
- every added or changed route, with exact source identity, revision and rendered SEO digests, plus before and after public route metadata;
- removed routes and their exact retirement events;
- changed source-surface digests and row counts; and
- the candidate’s public brand asset digests.

Route rows are grouped into sections of at most 100. These sections organize review and later byte probes. They do not require separate decisions. The packet is limited to 6,000 affected routes and 200 candidate retirement rows.

## One review decision

Review the whole packet, including each route section, the removed-route list and surface changes. Then create one private decision file:

```bash
node scripts/seo/governed-presentation-review.mjs \
  --approve-source-transition \
  /absolute/private/source-transition-review.UNAPPROVED.json \
  /absolute/private/source-transition-review-approval.json \
  "Reviewer name" ACCEPT
```

The final `ACCEPT` is the explicit whole-packet decision. The command writes the approval with mode 0600 and prints its SHA-256.

Stage with the existing paired inputs:

```bash
WAKILISHA_PRESENTATION_REVIEW_FILE=/absolute/private/source-transition-review-approval.json
WAKILISHA_PRESENTATION_REVIEW_SHA256=<printed approval SHA-256>
```

The stage recomputes the packet from its accepted receipt and fresh candidate. It accepts only an exact match to the approved parent, source transition, route metadata, source surfaces, retirement events and assets. A different transition requires a new review.

## Release boundary

The accepted review is archived with the staged candidate and bound into the existing route postflight batches. It authorizes staging only. Existing independent activation, origin probes, workload review, rollback evidence and Finish remain in force. No source collection or application writes are authorized by the review itself.
