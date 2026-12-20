# Recording source assessment

The worker remains disabled until the policy, replay and deployment gates are
accepted. Discovery, access permission, factual admission and publication are
separate decisions. Brave can discover the open web. The existing page reader
only fetches permitted domains after its robots checks. A search result is a
lead, never evidence of a claim.

## Source classes

The existing worker policy can include `isrcEvidenceRules`. Each entry selects
one authenticated provider or one exact HTTPS web source, an `originGroup`,
and a `sourceClass`. The canonical policy hash is bound to the authorized job.
Rules are updateable with the existing policy provisioning process. Example
shape only, with no authority granted by this document

```json
{
  "isrcEvidenceRules": [
    {"provider":"apple_music","originGroup":"catalogue-a","sourceClass":"primary_authority"},
    {"provider":"spotify","originGroup":"catalogue-b","sourceClass":"independent_reporting"}
  ]
}
```

Only designate a provider as a field authority after verifying its authority
for the relevant claims. Assign the same origin group to sources sharing
upstream data. Separate providers do not automatically imply independent
origins. Exact URL rules apply to retained web evidence only.

| Class | Points | Decision |
| --- | ---: | --- |
| Primary authority | 4 | Direct, when bound to the current recording |
| Independent reporting | 2 | Two independently established origins must agree |
| Lead | 0 | Defer or request an explicit evidence-legitimacy review |

These are policy points, not probabilities. Count an origin once at its
highest weight. Conflicts block admission. The existing Chart determination,
recording identity, policy hash, grant, executor, verifier and immutable
decision checks remain in force. No Registry entity is created and no
publication or playback permission is granted.

## Review and correction

Admin shows the retained field, source link, observation time, lineage and
fingerprints. Authorized reviewers may approve or reject the legitimacy of
that exact observation with a reason. This records a separate immutable
decision. Rejection or source withdrawal invalidates dependent admission
authority on reassessment. Display approval remains separate. Deferred
evidence does not create a mandatory review task.

The current web extractor retains explicit producer credits only. ISRC
admission currently uses provider observations and requires the existing
Apple Chart association. General web extraction and automatic lineage
inference are not enabled. A policy must explicitly attest source authority
and independence before use.

## Release gate

Run the focused contracts and disposable unlinked Supabase replay, including
the existing grant and verifier tests. Bind the actual successful replay to
the migration and generated types before merging. Keep production research
stopped until the policy is approved and the normal deployment process has
completed. Do not place credentials in the policy or repository.
