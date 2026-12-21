# Recording source assessment

The worker remains disabled until the policy, replay and deployment gates are
accepted. Discovery, factual admission and publication are separate decisions.
Brave discovers the open web. The 100-domain directory prioritizes relevant
results and provides a starting network. Research may also follow relevant
original-page citations outside the directory without individual publisher
certification. Search results remain leads, never evidence of a claim.

The Brave adapter follows at most one citation hop. Each page remains subject
to the existing HTTPS, public-address, robots, size, timeout and request-budget
controls. A failed page can be skipped while other sources remain available.
The legacy direct adapter retains its configured-domain behavior.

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

Research can retain supported observations from any relevant source without
preclassifying its publisher. Only designate a provider or exact source as a
field authority after verifying its authority for the relevant claims. Assign the same origin group to sources sharing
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
admission requires matching classified evidence and the existing Apple Chart
association. General web ISRC extraction and automatic lineage inference are
not enabled. A policy must explicitly attest source authority and independence
for canonical admission. Conflicts remain held and observations stay available
for subsequent research.

## Release gate

Run the focused contracts and disposable unlinked Supabase replay, including
the existing grant and verifier tests. Bind the actual successful replay to
the migration and generated types before merging. Keep production research stopped until the normal deployment process has completed. Do not place credentials in the policy or repository.
