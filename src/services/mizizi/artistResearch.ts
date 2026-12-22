import { supabase } from "@/lib/supabase";
import { findArticleLeads, rankChartTracks, type ArticleSnapshot, type ChartObservation } from "./artistResearchPolicy";

type QueryResult<T> = { data: T[] | null; error: { message: string } | null };

async function pages<T>(read: (from: number, to: number) => PromiseLike<QueryResult<T>>): Promise<T[]> {
  const result: T[] = [];
  const size = 500;
  for (let offset = 0; ; offset += size) {
    const { data, error } = await read(offset, offset + size - 1);
    if (error) throw new Error(error.message);
    const rows = data ?? [];
    result.push(...rows);
    if (rows.length < size) return result;
  }
}

function chunks<T>(items: T[], size = 100): T[][] {
  const result: T[][] = [];
  for (let i = 0; i < items.length; i += size) result.push(items.slice(i, i + size));
  return result;
}

export async function loadArtistResearch(artistId: string, artistName: string) {
  // All IDs come from active Registry credits. No title matching for chart identity.
  const credits = await pages<{ id: string; track_id: string | null; is_primary: boolean; is_featured: boolean }>((from, to) =>
    supabase.from("registry_track_artists").select("id,track_id,is_primary,is_featured").eq("artist_id", artistId)
      .eq("status", "active").order("id").range(from, to));
  const ids = [...new Set(credits.flatMap(c => c.track_id ? [c.track_id] : []))];
  const tracks: Array<{ id: string; title: string; slug: string }> = [];
  for (const group of chunks(ids)) {
    tracks.push(...await pages<{ id: string; title: string; slug: string }>((from, to) =>
      supabase.from("registry_tracks").select("id,title,slug").in("id", group)
        .eq("status", "active").order("id").range(from, to)));
  }
  const editions = await pages<{ id: string | null; edition_date: string | null }>((from, to) =>
    supabase.from("wk_chart_editions_v2").select("id,edition_date").eq("status", "published")
      .order("id").range(from, to));
  const dates = new Map(editions.flatMap(e => e.id && e.edition_date ? [[e.id, e.edition_date] as const] : []));
  const observations: ChartObservation[] = [];
  for (const group of chunks(tracks.map(t => t.id))) {
    const entries = await pages<{ id: string | null; canonical_track_id: string | null; edition_id: string | null; rank: number | null }>((from, to) =>
      supabase.from("wk_chart_entries_v2").select("id,canonical_track_id,edition_id,rank")
        .in("canonical_track_id", group).order("id").range(from, to));
    for (const e of entries) {
      const date = e.edition_id && dates.get(e.edition_id);
      if (e.canonical_track_id && e.edition_id && date && e.rank !== null) {
        observations.push({ trackId: e.canonical_track_id, editionId: e.edition_id, editionDate: date, rank: e.rank });
      }
    }
  }
  // Read the published snapshot, never the mutable article draft.
  const articles = await pages<ArticleSnapshot>((from, to) =>
    supabase.from("wk_article_publication_snapshots")
      .select("article_id,slug,title,excerpt,content_html,published_at")
      .eq("is_active", true).eq("wp_status", "publish").order("id").range(from, to));
  const aliases = await pages<{ id: string; alias_display_name: string | null }>((from, to) =>
    supabase.from("registry_artist_aliases").select("id,alias_display_name").eq("canonical_artist_id", artistId)
      .eq("status", "active").order("id").range(from, to));
  const primary = new Set(credits.filter(c => c.is_primary && c.track_id).map(c => c.track_id));
  const featured = new Set(credits.filter(c => c.is_featured && c.track_id).map(c => c.track_id));
  const byId = new Map(tracks.map(t => [t.id, t]));
  const ranked = rankChartTracks(observations).flatMap(r => {
    const track = byId.get(r.trackId);
    return track ? [{ ...r, title: track.title, slug: track.slug }] : [];
  });
  return {
    ranked: ranked.filter(t => primary.has(t.trackId)),
    appearances: ranked.filter(t => featured.has(t.trackId) && !primary.has(t.trackId)),
    articles: findArticleLeads(artistName, articles, aliases.flatMap(a => a.alias_display_name ? [a.alias_display_name] : [])),
    scannedArticles: articles.length,
  };
}
