export type ChartObservation = {
  trackId: string;
  editionId: string;
  editionDate: string;
  rank: number;
};

export type RankedTrack = {
  trackId: string;
  score: number;
  bestRank: number;
  editions: number;
  latestDate: string;
};

export type ArticleSnapshot = {
  article_id: string;
  slug: string;
  title: string | null;
  excerpt: string | null;
  content_html: string | null;
  published_at: string | null;
};

export type ArticleLead = {
  articleId: string;
  slug: string;
  title: string;
  publishedAt: string | null;
  context: string;
  matchedName: string;
};

// One observation per track per published edition. An exact canonical track ID
// is required upstream. Rank points reward both high placement and persistence.
export function rankChartTracks(observations: ChartObservation[]): RankedTrack[] {
  const unique = new Map<string, ChartObservation>();
  for (const o of observations) {
    if (!o.trackId || !o.editionId || !/^\d{4}-\d{2}-\d{2}/.test(o.editionDate)
      || !Number.isInteger(o.rank) || o.rank < 1 || o.rank > 100) continue;
    const key = JSON.stringify([o.trackId, o.editionId]);
    const prev = unique.get(key);
    if (!prev || o.rank < prev.rank) unique.set(key, o);
  }
  const tracks = new Map<string, RankedTrack>();
  for (const o of unique.values()) {
    const item = tracks.get(o.trackId) ?? {
      trackId: o.trackId, score: 0, bestRank: 101, editions: 0, latestDate: "",
    };
    item.score += 101 - o.rank;
    item.bestRank = Math.min(item.bestRank, o.rank);
    item.editions++;
    if (o.editionDate > item.latestDate) item.latestDate = o.editionDate;
    tracks.set(o.trackId, item);
  }
  return [...tracks.values()].sort((a, b) =>
    b.score - a.score || a.bestRank - b.bestRank ||
    b.latestDate.localeCompare(a.latestDate) || a.trackId.localeCompare(b.trackId));
}

function decodeText(html: string): string {
  return html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt|nbsp|rsquo|lsquo|ldquo|rdquo);/gi, (all, code: string) => {
      const named: Record<string, string> = {
        amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " ",
        rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”",
      };
      const key = code.toLowerCase();
      if (key in named) return named[key];
      const value = key.startsWith("#x") ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
      return Number.isInteger(value) && value > 0 && value <= 0x10ffff
        ? String.fromCodePoint(value) : all;
    }).normalize("NFKC").replace(/\s+/g, " ").trim();
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// A name occurrence is a lead, never proof of identity or a relationship.
export function findArticleLeads(name: string, snapshots: ArticleSnapshot[], aliases: string[] = []): ArticleLead[] {
  const names = [...new Set([name, ...aliases].map(n => n.normalize("NFKC").trim()).filter(n => n.length >= 3))];
  const patterns = names.map(n => ({ name: n, pattern: new RegExp("(?<![\\p{L}\\p{N}])" + escapeRegex(n) + "(?![\\p{L}\\p{N}])", "iu") }));
  if (!patterns.length) return [];
  const seen = new Set<string>();
  const leads: ArticleLead[] = [];
  for (const row of snapshots) {
    if (!row.article_id || !row.slug || seen.has(row.article_id)) continue;
    const body = decodeText([row.title, row.excerpt, row.content_html].filter(Boolean).join(" "));
    const found = patterns.map(p => ({ name: p.name, match: p.pattern.exec(body) }))
      .filter(p => p.match !== null).sort((a, b) => a.match!.index - b.match!.index)[0];
    if (!found?.match) continue;
    const match = found.match;
    seen.add(row.article_id);
    const start = Math.max(0, match.index - 140);
    const end = Math.min(body.length, match.index + match[0].length + 200);
    leads.push({
      articleId: row.article_id, slug: row.slug, title: row.title || row.slug,
      publishedAt: row.published_at, matchedName: found.name,
      context: (start ? "…" : "") + body.slice(start, end) + (end < body.length ? "…" : ""),
    });
  }
  return leads;
}

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c] || c);
}
