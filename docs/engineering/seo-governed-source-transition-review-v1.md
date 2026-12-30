# Governed SEO source-transition review

This review path covers a single large, source-changing publication transition. It extends the existing pre-activation review record and keeps activation, postflight, workload acceptance, and Finish as separate operations.

## Decision

The reviewer accepts or rejects the complete transition once. Route sections of 100 entries make a large packet easier to inspect; they do not create separate approvals.

The private packet binds:

- the exact accepted receipt and its source epoch;
- the candidate's semantic receipt, excluding capture timestamps and per-scan epoch IDs so an identical fresh replay can reproduce the packet while retaining the exact source-surface fingerprints;
- the accepted and candidate manifest digests;
- every added, changed, or removed route, including its before/after owner, metadata, revision, and rendered SEO digest;
- changed source-surface fingerprints and retirement decisions (path, owner, reason, and redirect target); and
- the candidate's public brand asset digests.

Retirement event hashes remain pinned in the candidate receipt and retirement evidence. A fresh capture changes that proof hash, so it is not itself a semantic retirement change in the review packet. The fresh stage still reacquires and validates current retirement evidence before applying the accepted decision.

The reviewer decision names the packet digest, reviewer, decision time, and whole-transition scope. It carries no activation authority. If the fresh stage changes any reviewed content, its regenerated packet digest will differ and the decision will not apply.

## Operator flow

1. Run the canonical governed repeat stage. If the candidate exceeds the ordinary 100-route review budget and the presentation-only review cannot prove that source and route ownership stayed fixed, staging retains `source-transition-review.UNAPPROVED.json`, its absolute path, and SHA-256. No activation is attempted.
2. Inspect the complete packet. Its 100-entry sections are inspection groupings only.
3. After accepting the whole packet, create the decision file:

   ```bash
   node scripts/seo/governed-presentation-review.mjs \
     --approve-source-transition \
     /absolute/private/source-transition-review.UNAPPROVED.json \
     /absolute/private/source-transition-review.approval.json \
     "JB" ACCEPT
   ```

4. Rerun the same canonical governed repeat stage with the existing paired inputs:
   `WAKILISHA_PRESENTATION_REVIEW_FILE` points to `source-transition-review.approval.json`, and `WAKILISHA_PRESENTATION_REVIEW_SHA256` is the printed approval-file digest. The stage takes a fresh source capture and admits the decision only when it regenerates the same semantic packet. The resulting `presentation-review.json` archives the packet and decision under the existing review pin used by activation and historical Finish.
5. Continue through the existing separate activation, postflight, workload review, and Finish steps.

The stage retains the existing route maximum and retirement ceiling. It still requires exact receipt/manifest ownership, valid source epochs, lifecycle-complete retirements, fresh source evidence, and matching public assets. Missing or ambiguous ownership remains held.
