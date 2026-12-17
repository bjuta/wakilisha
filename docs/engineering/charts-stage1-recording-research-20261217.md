# Stage 1 Recording research, 17 December 2026

The private planner implements part of the [Charts mandate](https://github.com/bjuta/wakilisha/blob/a0573d231280b08d50f79e83feaa44d8bfe09934/docs/engineering/charts-stage1-cultural-research-mandate-v1-20261217.md) on main `5e3b4608ca`. Provider execution, case admission, public projection and the pilot remain open.

## What the latest top ten already tell us

The 14 December Top 100 has ten distinct, currently confirmed Recording determinations in positions 1 to 10. None has a canonical Track link. Five include duration, five Release title, five Release date and three credit assertions. A display artist is available for every row. Those assertions do not establish complete credits.

| Provider | Recordings with an object ID | Exact Registry provider overlaps | Matched links to active Tracks |
| --- | ---: | ---: | ---: |
| Apple Music | 7 | 1 | 0 |
| Audiomack | 7 | 0 | 0 |
| Mdundo | 5 | 0 | 0 |
| YouTube | 10 | 0 | 0 |

A Recording can occur in several rows. No Spotify object appeared in this sample. Exact provider and object comparisons against the three other track evidence sources in the query found no overlap. One Kenyan Apple Music link contains artwork, a preview and an ISRC. Its Track is inactive. It supplies a lead only. Playback, rights and correct version remain untested.

Of 300 published occurrences covering 152 Recordings, all 300 match an original confirmed event. Three have newer determinations, two on 30 November and one on 8 December. Revalidate these before enrichment. Leave the original ranking intact. The latest ranking digest was unchanged across two read-only observations. This is a baseline for the pilot. No provider requests were made.

## Compatibility and boundaries

Main and Production share the ordered list of 306 migration versions through `20261217090239`. This comparison covers version IDs only. No development branch was listed. The October stack through #1251 diverges from main. Its six draft migrations are absent. The [paired replay report](https://github.com/bjuta/wakilisha/blob/df1423f86ec6ce72ae81493e9797fcb07791d07f/docs/engineering/mizizi-chart-branch-lineage-incompatibility-20261025.md) records incompatible baseline checks. Keep those files and their historical guards unchanged.

- The current worker and #1243 use the same source provenance checks. The planner shares that check with the worker and uses its existing job and case revision types. It accepts verified facts from a trusted server only. Never accept an authority snapshot from a request body or a model.
- The existing case table admits Recording UUIDs. The current finding gateway in migration `20261014182214` admits Track and Release findings only. The Registry assertion subject constraint excludes Recording. The #1249 source review scope excludes it too. #1248, #1250 and #1251 supply no deployed Recording permission. No Recording cases were present.
- The planner uses one question key per workspace, Recording, determination event and revision, question, territory and policy. A verifier must rebind retained observations to the active case and validate original context, lineage, exact object, version, independent review and permissions. Search confidence cannot stand in for that review.
- An absent capability means prohibited. An empty list permits reuse only. Each new lookup consumes one planning slot in question order. The next attempt must reload the consumed budget. The ceiling neither reserves nor spends capacity. Do not forward a plan as a worker completion or public response.
- Publication is always held or prohibited. Private research may reuse a conclusion even if public display or playback is forbidden. A direct observation can stand without a canonical Track. A Registry-derived observation additionally requires its own active, matched Track on the same determination.

## Verification and next gate

The existing worker suite passed 45 cases. Three grouped tests cover new Recording authority, reuse and conflict boundaries. Existing lifecycle and transport tests still cover independent behavior. No new test suite or CI workflow. Focused strict TypeScript and the application build passed. The wider MIZIZI and provider identity run passed 414 of 416. Both failing workbench source assertions in `mizizi-recorded-case-subject.test.ts` also failed on unchanged main.

Before a provider pilot, prove a narrowly scoped Recording case and evidence binding in Preview, verify provider access and permitted uses, then test a single Recording without a Track. No grant expansion, historical migration replay, canonical mutation or publication is part of this change. Recheck expiry and revocation before each use. Compare the same edition and digest before and after, report actual requests, reuse, artwork and playable coverage separately, and require independent identity review.

### Private read-only baseline

Run with existing authorized read access. Only aggregates and the digest leave the query. Compare the same edition across runs. Require exactly ten positions and ten distinct current Recordings before the pilot. This query does not replace publication integrity checks.

```sql
WITH published AS (
  SELECT e.edition_date, fr.ranking
  FROM public.wk_chart_editions_v2 e
  JOIN public.admin_audit_events a ON a.target_record_id=e.id
    AND a.event_type='charts2_recording_published_v2'
  JOIN platform_private.charts2_private_freezes_v1 fr ON fr.id::text=a.metadata->>'freeze_id'
  WHERE e.status='published' AND e.program_id='top100'
), cohort AS (
  SELECT p.edition_date, (r->>'position')::int pos, r->>'recording_id' frozen_id,
    d.recording_id, d.canonical_track_id, d.appearances, d.assertions
  FROM published p CROSS JOIN LATERAL jsonb_array_elements(p.ranking) x(r)
  LEFT JOIN platform_private.charts2_current_determinations_v1() d
    ON d.id::text=r->>'determination_event_id' AND d.recording_id::text=r->>'recording_id'
    AND d.revision::text=r->>'determination_revision' AND d.state='confirmed'
), sample AS (
  SELECT * FROM cohort WHERE edition_date=(SELECT max(edition_date) FROM published)
    AND pos BETWEEN 1 AND 10
), objects AS (
  SELECT DISTINCT recording_id, a->>'provider_key' provider, a->>'provider_track_id' item
  FROM sample CROSS JOIN LATERAL jsonb_array_elements(appearances) t(a)
  WHERE nullif(a->>'provider_track_id','') IS NOT NULL
), coverage AS (
  SELECT o.provider, count(DISTINCT o.recording_id) recordings,
    count(DISTINCT o.recording_id) FILTER (WHERE obs.id IS NOT NULL) retained,
    count(DISTINCT o.recording_id) FILTER (WHERE el.id IS NOT NULL) linked,
    count(DISTINCT o.recording_id) FILTER (WHERE src.id IS NOT NULL) sources,
    count(DISTINCT o.recording_id) FILTER (WHERE rtl.id IS NOT NULL) AS registry_links,
    count(DISTINCT o.recording_id) FILTER (WHERE rt.id IS NOT NULL) AS active_matches
  FROM objects o LEFT JOIN public.provider_field_observations obs
    ON obs.provider=o.provider AND obs.provider_item_id=o.item AND obs.entity_type='track'
  LEFT JOIN public.provider_entity_links el
    ON el.provider=o.provider AND el.provider_entity_id=o.item AND el.registry_entity_type='track'
  LEFT JOIN public.registry_provider_sources src
    ON src.provider=o.provider AND src.provider_entity_id=o.item AND src.provider_entity_type='track'
  LEFT JOIN public.registry_track_provider_links rtl
    ON rtl.provider_key=o.provider AND rtl.provider_track_id=o.item
  LEFT JOIN public.registry_tracks rt
    ON rt.id=rtl.track_id AND rt.status='active' AND rtl.match_status='matched'
  GROUP BY o.provider
)
SELECT (SELECT max(edition_date) FROM published) AS edition,
  (SELECT count(*) FROM cohort) AS appearances,
  (SELECT count(DISTINCT frozen_id) FROM cohort) AS distinct_recordings,
  (SELECT count(*) FROM cohort WHERE recording_id IS NULL) AS needs_revalidation,
  (SELECT encode(extensions.digest(ranking::text, 'sha256'), 'hex') FROM published
   WHERE edition_date=(SELECT max(edition_date) FROM published)) AS ranking_sha256,
  count(*) AS sample_size,
  count(DISTINCT pos) AS positions, count(DISTINCT recording_id) AS current_recordings,
  count(canonical_track_id) AS track_links,
  (SELECT jsonb_agg(to_jsonb(c) ORDER BY provider) FROM coverage c) AS provider_overlap,
  (SELECT jsonb_object_agg(field, n) FROM (
    SELECT a->>'field' AS field, count(DISTINCT recording_id) AS n
    FROM sample CROSS JOIN LATERAL jsonb_array_elements(assertions) t(a) GROUP BY 1
  ) counts) AS asserted_fields
FROM sample;
```
