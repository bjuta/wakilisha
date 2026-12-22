import test from "node:test";
import assert from "node:assert/strict";
import { rankChartTracks, findArticleLeads, escapeHtml } from "../../src/services/mizizi/artistResearchPolicy.ts";

test("chart ranking counts a track once per published edition and rejects invalid ranks", () => {
  const rows = [
    { trackId: "a", editionId: "1", editionDate: "2026-12-14", rank: 2 },
    { trackId: "a", editionId: "1", editionDate: "2026-12-14", rank: 4 },
    { trackId: "a", editionId: "2", editionDate: "2026-12-21", rank: 10 },
    { trackId: "b", editionId: "1", editionDate: "2026-12-14", rank: 1 },
    { trackId: "c", editionId: "1", editionDate: "2026-12-14", rank: 0 },
    { trackId: "d", editionId: "1", editionDate: "", rank: 1 },
  ];
  assert.deepEqual(rankChartTracks(rows).map(x => [x.trackId, x.score, x.editions]), [
    ["a", 190, 2], ["b", 100, 1],
  ]);
});

test("ties are deterministic and no uncharted tracks are fabricated", () => {
  const rows = ["b", "a"].map(trackId => ({ trackId, editionId: "1", editionDate: "2026-12-14", rank: 5 }));
  assert.deepEqual(rankChartTracks(rows).map(x => x.trackId), ["a", "b"]);
  assert.deepEqual(rankChartTracks([]), []);
});

test("published content matches yield contextual leads, not asserted relationships", () => {
  const article = { article_id: "1", slug: "story", title: "Music", excerpt: null,
    content_html: "<p>Listen to A.B. Music &amp; friends.</p>", published_at: "2026-12-14" };
  const leads = findArticleLeads("A.B. Music", [article, article]);
  assert.equal(leads.length, 1);
  assert.match(leads[0].context, /A\.B\. Music & friends/);
  assert.equal(findArticleLeads("A.B. Music", [{ ...article, content_html: "<p>XA.B. Musician</p>" }]).length, 0);
  assert.equal(findArticleLeads("A.B. Music", [{ ...article, content_html: "<script>A.B. Music</script>" }]).length, 0);
});

test("draft interpolation escapes markup", () => {
  assert.equal(escapeHtml('<a href="x"> &'), "&lt;a href=&quot;x&quot;&gt; &amp;");
});

test("active Registry aliases produce contextual leads without asserting identity", () => {
  const article = { article_id: "2", slug: "interview", title: "An interview", excerpt: null,
    content_html: "<p>Stage Name spoke about the release.</p>", published_at: null };
  const leads = findArticleLeads("Legal Name", [article], ["Stage Name"]);
  assert.equal(leads.length, 1);
  assert.equal(leads[0].matchedName, "Stage Name");
});
