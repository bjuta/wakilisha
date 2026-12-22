import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { WkButton } from "@/components/design-system/primitives/Button";
import { WkCheckbox } from "@/components/design-system/primitives/Checkbox";
import { WkSurface } from "@/components/design-system/primitives/Surface";
import { loadArtistResearch } from "@/services/mizizi/artistResearch";
import { escapeHtml } from "@/services/mizizi/artistResearchPolicy";
import { loadAdminArtistTopSongs, replaceAdminArtistTopSongs } from "@/services/registry/admin/topSongsClient";
import { clearDiscographyCache } from "@/services/publicContent/client";
import {
  previewArtistEnrichment, applyReviewedArtistEnrichment, type ArtistEnrichmentResponse,
} from "@/services/registry/admin/artistEnrichment";
import { createArticleDraftForAdmin, saveArticle } from "@/services/articles/articleAdminService";

type Research = Awaited<ReturnType<typeof loadArtistResearch>>;

export function ArtistResearchPanel({ artistId, artistName, artistSlug }: {
  artistId: string; artistName: string; artistSlug: string;
}) {
  const [research, setResearch] = useState<Research | null>(null);
  const [profile, setProfile] = useState<ArtistEnrichmentResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [message, setMessage] = useState("");
  const [draftLink, setDraftLink] = useState("");
  useEffect(() => {
    setResearch(null); setProfile(null); setConfirmed(false); setMessage(""); setDraftLink(""); setSongFingerprint("");
  }, [artistId]);

  async function run(action: () => Promise<void>) {
    setBusy(true); setMessage(""); setConfirmed(false);
    try { await action(); }
    catch (e) { setMessage(e instanceof Error ? e.message : "Research action failed."); }
    finally { setBusy(false); }
  }

  async function scan() {
    await run(async () => {
      setSongFingerprint("");
      setResearch(await loadArtistResearch(artistId, artistName));
      setProfile(null);
    });
  }
  async function previewProfile(mode: "profile" | "type") {
    await run(async () => {
      setProfile(await previewArtistEnrichment({
        mode, artistIds: [artistId], artistId, filter: "all", batchSize: 1,
      }));
    });
  }
  async function applyProfile() {
    if (!confirmed || !profile?.reviewed_evidence_ids?.length) return;
    await run(async () => {
      const result = await applyReviewedArtistEnrichment(profile);
      setProfile(null);
      setMessage(`Profile admission returned ${result.updated} updated and ${result.errors} errors. Reload the artist to see current values.`);
    });
  }
  async function applySongs() {
    if (!confirmed || !research?.ranked.length) return;
    await run(async () => {
      const current = await loadAdminArtistTopSongs(artistId);
      // A fresh fingerprint protects against concurrent edits. Do not silently
      // replace an existing set after the operator reviewed a different one.
      if (!songFingerprint || current.fingerprint !== songFingerprint) {
        setSongFingerprint("");
        setMessage("Top Songs changed. Review the current selection before applying.");
        return;
      }
      await replaceAdminArtistTopSongs(artistId, research.ranked.slice(0, 20).map(t => t.trackId), current.fingerprint);
      clearDiscographyCache(artistSlug);
      setMessage("Top Songs updated through Registry authority. Reload the page to refresh the editor.");
    });
  }
  const [songFingerprint, setSongFingerprint] = useState("");
  async function reviewSongs() {
    await run(async () => {
      const current = await loadAdminArtistTopSongs(artistId);
      setSongFingerprint(current.fingerprint);
      setMessage("Current Top Songs: " + (current.tracks.map(t => t.title).join(", ") || "none"));
    });
  }
  async function createDraft() {
    if (!confirmed || !research) return;
    await run(async () => {
      const title = `Artist research: ${artistName}`;
      const songs = research.ranked.slice(0, 20).map(t =>
        `<li>${escapeHtml(t.title)} · best chart rank #${t.bestRank} across ${t.editions} published editions</li>`).join("");
      const leads = research.articles.map(a =>
        `<li><a href="/magazine/${encodeURIComponent(a.slug)}">${escapeHtml(a.title)}</a> · name match, identity needs review</li>`).join("");
      const html = `<p>Editorial research notes for ${escapeHtml(artistName)}. Verify identity and context before writing.</p>` +
        `<h2>Chart evidence</h2><ul>${songs || "<li>No linked published chart observations.</li>"}</ul>` +
        `<h2>Published article leads</h2><ul>${leads || "<li>No exact name matches found.</li>"}</ul>`;
      const draft = await createArticleDraftForAdmin({
        title, excerpt: `Research brief for ${artistName}`,
        metadata: { miziziArtistId: artistId, researchSource: "published-chart-and-article-leads-v1" },
      });
      // Preserve the link even if saving the first version fails.
      setDraftLink(`/admin/content/articles/${encodeURIComponent(draft.slug)}`);
      const saved = await saveArticle(draft.id, { title, content_html: html }, draft.draftVersion);
      if (!saved.ok) throw new Error(saved.error || "Draft created, but the research notes could not be saved.");
      setMessage("Private article draft created. Review and edit it in the article workbench.");
    });
  }

  return <WkSurface className="space-y-4 p-5">
    <div>
      <h2 className="text-lg font-bold text-wk-text">MIZIZI artist research</h2>
      <p className="text-sm text-wk-text-muted">Research this Registry artist using linked chart history and published Magazine content.</p>
    </div>
    <div className="flex flex-wrap gap-2">
      <WkButton variant="soft" disabled={busy} onClick={scan}>Research artist</WkButton>
      <WkButton variant="soft" disabled={busy} onClick={() => void previewProfile("profile")}>Preview provider profile</WkButton>
      <WkButton variant="soft" disabled={busy} onClick={() => void previewProfile("type")}>Preview artist type</WkButton>
    </div>
    {message && <p role="status" className="text-sm text-wk-text">{message}</p>}
    {draftLink && <Link className="text-sm text-wk-brand underline" to={draftLink}>Open article draft</Link>}
    {research && <>
      <section className="space-y-2">
        <h3 className="font-bold">Chart-based Top Songs</h3>
        <p className="text-sm text-wk-text-muted">Each published edition contributes 101 minus rank. Duplicate track and edition observations count once. Ties use best rank, latest date, then ID.</p>
        {research.ranked.length ? <ol className="list-decimal space-y-1 pl-5 text-sm">
          {research.ranked.slice(0, 20).map(t => <li key={t.trackId}>{t.title} · {t.score} points · best #{t.bestRank} · {t.editions} editions</li>)}
        </ol> : <p className="text-sm">No linked chart observations found.</p>}
        {!!research.ranked.length && <>
          <WkButton variant="soft" disabled={busy} onClick={reviewSongs}>Review current Top Songs</WkButton>
          {songFingerprint && <WkButton variant="soft" disabled={busy || !confirmed} onClick={applySongs}>Apply proposed Top Songs</WkButton>}
        </>}
      </section>
      <section className="space-y-2">
        <h3 className="font-bold">Charted featured appearances</h3>
        {research.appearances.length ? <ul className="list-disc space-y-1 pl-5 text-sm">
          {research.appearances.slice(0, 20).map(t => <li key={t.trackId}>{t.title} · best #{t.bestRank} · {t.editions} editions</li>)}
        </ul> : <p className="text-sm">No linked featured appearances found.</p>}
      </section>
      <section className="space-y-2">
        <h3 className="font-bold">Published article leads</h3>
        <p className="text-sm text-wk-text-muted">Scanned {research.scannedArticles} published snapshots. Name and Registry alias matches need identity review.</p>
        {research.articles.length ? <ul className="space-y-2 text-sm">{research.articles.map(a =>
          <li key={a.articleId} className="rounded-lg border border-wk-border p-3">
            <Link className="font-semibold underline" to={`/magazine/${encodeURIComponent(a.slug)}`}>{a.title}</Link>
            <p className="text-wk-text-muted">Matched {a.matchedName} · {a.context}</p>
          </li>)}</ul> : <p className="text-sm">No exact name matches found.</p>}
      </section>
      <WkButton variant="soft" disabled={busy || !confirmed} onClick={createDraft}>Create private research article draft</WkButton>
    </>}
    {profile && <section className="space-y-2">
      <h3 className="font-bold">Provider profile proposals</h3>
      <p className="text-sm text-wk-text-muted">Review the exact evidence before admitting changes through Registry authority.</p>
      <pre className="max-h-64 overflow-auto whitespace-pre-wrap text-xs">{JSON.stringify(profile.results, null, 2)}</pre>
      <WkButton variant="soft" disabled={busy || !confirmed || !profile.reviewed_evidence_ids?.length} onClick={applyProfile}>Apply reviewed profile evidence</WkButton>
    </section>}
    {(research || profile) && <WkCheckbox checked={confirmed} onChange={setConfirmed}>
      I have reviewed the proposed action and its evidence.
    </WkCheckbox>}
  </WkSurface>;
}
