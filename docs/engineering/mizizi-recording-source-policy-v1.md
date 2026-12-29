# Recording source assessment

The worker remains disabled until the policy, replay and deployment gates are
accepted. Discovery, factual admission and publication are separate decisions.
Brave discovers the open web. The active policy is host-managed, not copied
into this repository. The Mac audit on 2026-12-29 reported policy SHA
`9ca4015af2d5b5e5e9031ede676cd21262f0733ec258d082898c49889f4a3011`, 100
unique approved web domains and three ISRC rules, all classified `lead`:
Apple Music, Spotify and MusicBrainz. That audit found no primary-authority or
independent-reporting ISRC rules. `ops/mizizi/recording-research-policy.template.json`
is a template and must not be treated as the active 100-source policy.

The Brave adapter follows at most one citation hop. Each page remains subject
to the existing HTTPS, public-address, robots, size, timeout and request-budget
controls. A failed page can be skipped while other sources remain available.
The legacy direct adapter retains its configured-domain behavior. Search
results remain leads, never evidence of a claim.

## Source classes

Each `isrcEvidenceRules` entry selects one authenticated provider or one exact
HTTPS web source, an `originGroup`, and a `sourceClass`. The canonical policy
hash is bound to the authorized job. Rules are updateable with the existing
policy provisioning process.

YouTube Data API may be added as a fourth lead rule while preserving the
existing 100-domain directory and the three current classifications. Its
policy entry is `sources.youtube: {}` plus
`{"provider":"youtube","originGroup":"youtube-data-api","sourceClass":"lead"}`.
The parser rejects every YouTube provider rule with another class and requires
Apple Music to be authorized for independent confirmation. Adding the API key
in Admin does not authorize the source: MIZIZI still requires this explicit
hash-bound policy entry.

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

## YouTube lead handling

The worker makes at most one `search.list` request for a Recording job, with no
pagination. It reads only an explicitly labelled ISRC from a returned video
description. The ISRC is held in process memory and passed to an Apple Music
catalogue re-query. The worker discards the YouTube video ID, title, channel,
description, URL and response before persistence. The attempt journal records
only the provider, no-retained-evidence status and request count. The SQL observation
writer continues to reject YouTube, and YouTube findings are never inputs to
ISRC admission or provider-link execution.

The Admin YouTube API key is shared with the MIZIZI worker through the existing
secret store. The `Enable YouTube Fallback Search` product toggle remains
separate from MIZIZI's policy authorization.

Adding the key or classifying YouTube as a `lead` does not by itself qualify
this access method. The proposed worker reads an API-provided description ISRC
and uses it to issue a separate Apple catalogue lookup. Google's current
YouTube API developer policy says API Data must not be used to create new or
derived data ([Google YouTube API Developer Policies, section III.E.3.8](https://developers.google.com/youtube/terms/developer-policies)).
The cross-provider lookup must be reviewed against that exact restriction and
the API client's published privacy disclosures before anyone adds YouTube to
the deployed host policy. The reported active policy on
2026-12-29 did not include YouTube, so this code change makes no production
YouTube request.

Google documents a default daily limit of 100 `search.list` calls. The worker
therefore makes one bounded request per job and does not paginate; batches must
respect the shared project quota used by the existing YouTube integration.
This worker does not persist YouTube API Data, avoiding a refresh queue for
stored result metadata.

## Review and correction

Admin shows retained factual fields, source links, observation times, lineage
and fingerprints. Authorized reviewers may approve or reject the legitimacy of
an exact retained observation with a reason. This records a separate immutable
decision. Rejection or source withdrawal invalidates dependent admission
authority on reassessment. Display approval remains separate. Deferred evidence
does not create a mandatory review task.

The current web extractor retains explicit producer credits only. General web
ISRC extraction and automatic lineage inference are not enabled. YouTube ISRCs
are transient leads and never enter that admission assessment. Conflicts remain
held and independently retained observations stay available for subsequent
research.

## Release gate

Run the focused contracts and disposable Docker replay, including the existing
grant and verifier tests. Bind the successful replay to the migration and
generated types before merging. Keep production research stopped until the
normal deployment process has completed. Do not place credentials or the live
policy contents in the repository.
