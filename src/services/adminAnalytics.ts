import { supabase } from "@/lib/supabase";

export type DateRange = { start: string; end: string };

export interface AnalyticsFilterOptions {
  /**
   * true/default = hide internal, localhost, private-network, and tagged internal events.
   * false = raw analytics for debugging.
   */
  clean?: boolean;
}


export interface AnalyticsKpis {
  totalPageViews: number;
  uniqueSessions: number;
  newsletterSignups: number;
  searchQueries: number;
  avgDailyViews: number;
  topPageType: string;
  totalVideoPlays: number;
  totalScrollEvents: number;
}

export interface TimelinePoint {
  date: string;
  [pageType: string]: string | number;
}

export interface TopPage {
  page_url: string;
  page_type: string;
  views: number;
}

export interface TopEntity {
  entity_slug: string;
  entity_type: string;
  views: number;
}

export interface EventDistribution {
  event_name: string;
  count: number;
}

export interface PageTypeDistribution {
  page_type: string;
  count: number;
}

export interface SearchQueryRow {
  query: string;
  count: number;
  zero_results: boolean;
}

export interface NewsletterSource {
  page_type: string;
  source_section: string;
  count: number;
}

export interface VideoStat {
  platform: string;
  count: number;
}

export interface ScrollDepthBucket {
  scroll_percent: number;
  count: number;
}

export interface FunnelStep {
  step: string;
  count: number;
}

export interface AttributionBreakdown {
  label: string;
  events: number;
  pageViews: number;
  signups: number;
  shareEvents: number;
  sessions: number;
  percentage: number;
}

export interface AttributionLandingPage {
  page_url: string;
  source: string;
  campaign: string;
  pageViews: number;
  sessions: number;
}

export interface ShareAttributionRow {
  platform: string;
  source: string;
  medium: string;
  campaign: string;
  content: string;
  shares: number;
}

export interface AttributionSummary {
  totalEvents: number;
  totalPageViews: number;
  attributedEvents: number;
  attributedPageViews: number;
  unattributedPageViews: number;
  attributedSessions: number;
  sources: AttributionBreakdown[];
  mediums: AttributionBreakdown[];
  campaigns: AttributionBreakdown[];
  contents: AttributionBreakdown[];
  referrers: AttributionBreakdown[];
  landingPages: AttributionLandingPage[];
  shareOutbounds: ShareAttributionRow[];
}

export interface BrokenPageRow {
  id: string;
  path: string;
  url: string;
  hits: number;
  sessions: number;
  referrers: string[];
  firstSeenAt: string | null;
  lastSeenAt: string | null;
  routeGuess: string;
  suggestedFix: string;
  severity: "low" | "medium" | "high";
  status: "hard_404" | "suspected_soft_404";
  sampleUserAgent?: string | null;
}

export interface BrokenPagesSummary {
  totalHits: number;
  uniquePages: number;
  highSeverityCount: number;
  legacyFixCount: number;
  lastSeenAt: string | null;
}

export interface BrokenPagesResponse {
  generatedAt: string;
  range: DateRange | number;
  summary: BrokenPagesSummary;
  rows: BrokenPageRow[];
}

export interface BrokenPageScanResponse extends BrokenPagesResponse {
  scanned: number;
  skipped: number;
  failed: number;
}

export interface RealtimeAnalyticsSnapshot {
  generatedAt: string;
  activeSessions: number;
  pageViews5m: number;
  pageViews30m: number;
  events30m: number;
  topLivePages: TopPage[];
  topReferrers: Array<{ referrer: string; count: number }>;
  eventStream: Array<{
    id: number;
    event_name: string;
    page_url: string | null;
    page_type: string | null;
    entity_slug: string | null;
    entity_type: string | null;
    session_id: string | null;
    referrer: string | null;
    created_at: string;
  }>;
  minuteSeries: Array<{ minute: string; pageViews: number }>;
}

export interface SignalBoardRowBase {
  id: string;
  score: number;
  evidence: string[];
  recommendedAction: string;
  adminUrl?: string;
  targetUrl?: string;
}

export interface SignalEntityRow extends SignalBoardRowBase {
  entityType: string;
  entitySlug: string;
  label: string;
  metric: number;
  metricLabel: string;
}

export interface SearchGapSignalRow extends SignalBoardRowBase {
  query: string;
  count: number;
  zeroResults: boolean;
}

export interface ShareVelocitySignalRow extends SignalBoardRowBase {
  label: string;
  platform: string;
  shares: number;
}

export interface JourneySignalRow extends SignalBoardRowBase {
  path: string;
  sessions: number;
}

export interface PageFixSignalRow extends SignalBoardRowBase {
  pageUrl: string;
  pageType: string;
  views: number;
}

export interface RecommendedSignalAction {
  id: string;
  priority: number;
  title: string;
  reason: string;
  evidence: string[];
  actionLabel: string;
  actionUrl: string;
}

export interface SignalBoard {
  generatedAt: string;
  coverage?: {
    status: "unavailable" | "partial" | "complete";
    startDate: string;
    endDate: string;
    trafficMode: "clean";
    verifiedDays: number;
    expectedDays: number;
    lastSuccessAt: string | null;
    latestDataDate: string | null;
    latestAttempt: { date: string; status: string; startedAt: string; completedAt: string | null } | null;
    includesToday: boolean;
    pageFixMeasured: boolean;
  };
  range: DateRange | number;
  summary: {
    signalCount: number;
    opportunityCount: number;
    risingEntityCount: number;
    searchGapCount: number;
    pageFixCount: number;
  };
  risingEntities: SignalEntityRow[];
  searchGaps: SearchGapSignalRow[];
  shareVelocity: ShareVelocitySignalRow[];
  highIntentJourneys: JourneySignalRow[];
  pagesToFix: PageFixSignalRow[];
  recommendedActions: RecommendedSignalAction[];
}

export interface SignalOsRefreshResponse {
  refresh: Record<string, unknown>;
  board: SignalBoard;
}

export interface AnalyticsSnapshot {
  today: { pageViews: number; newsletterSignups: number; uniqueSessions: number; searchQueries?: number; videoPlays?: number };
  kpis: AnalyticsKpis;
  timeline: TimelinePoint[];
  topPages: TopPage[];
  topEntities: TopEntity[];
  eventDistribution: EventDistribution[];
  pageTypeDistribution: PageTypeDistribution[];
  searchQueries: SearchQueryRow[];
  newsletterSources: NewsletterSource[];
  scrollDepth: ScrollDepthBucket[];
  videoEngagement: VideoStat[];
  referrerBreakdown: Array<{ referrer: string; count: number }>;
  attribution: AttributionSummary;
  funnel: FunnelStep[];
}

function rangeKey(range: DateRange | number): string {
  return typeof range === "number" ? `preset:${range}` : `custom:${range.start}:${range.end}`;
}

function analyticsOptionsKey(options: AnalyticsFilterOptions = {}): string {
  return options.clean === false ? "raw" : "clean";
}

function analyticsPayload(range: DateRange | number, options: AnalyticsFilterOptions = {}): Record<string, unknown> {
  return { range, clean: options.clean !== false };
}

async function callAdminAnalytics<T>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke("admin-analytics-api", {
    body: { action, ...payload },
  });

  if (error) {
    throw new Error(error.message);
  }

  if (!data?.ok) {
    throw new Error(data?.error?.message ?? "Admin analytics request failed.");
  }

  return data.data as T;
}

export async function fetchAnalyticsSnapshot(
  range: DateRange | number = 30,
  options: AnalyticsFilterOptions = {},
): Promise<AnalyticsSnapshot> {
  const report = await callAdminAnalytics<AnalyticsSnapshot>("analytics_snapshot", analyticsPayload(range, options));
  const numericFields = ["totalPageViews", "uniqueSessions", "newsletterSignups", "searchQueries", "avgDailyViews", "totalVideoPlays", "totalScrollEvents"] as const;
  const arrays = ["timeline", "topPages", "topEntities", "eventDistribution", "pageTypeDistribution", "searchQueries", "newsletterSources", "scrollDepth", "videoEngagement", "referrerBreakdown", "funnel"] as const;
  const attributionArrays = ["sources", "mediums", "campaigns", "contents", "referrers", "landingPages", "shareOutbounds"] as const;
  if (!report || !report.kpis || !report.today || !report.attribution ||
      numericFields.some(key => !Number.isFinite(report.kpis[key]) || report.kpis[key] < 0) ||
      typeof report.kpis.topPageType !== "string" ||
      ["pageViews", "uniqueSessions", "newsletterSignups"].some(key => {
        const value = report.today[key as "pageViews" | "uniqueSessions" | "newsletterSignups"];
        return !Number.isFinite(value) || value < 0;
      }) ||
      arrays.some(key => !Array.isArray(report[key])) ||
      attributionArrays.some(key => !Array.isArray(report.attribution[key]))) {
    throw new Error("Analytics returned an incomplete report.");
  }
  return report;
}

export function clearAdminAnalyticsCache(): void {
  // No-op kept for callers. Analytics snapshots must be fresh.
}

export async function fetchRealtimeAnalytics(options: AnalyticsFilterOptions = {}): Promise<RealtimeAnalyticsSnapshot> {
  return callAdminAnalytics<RealtimeAnalyticsSnapshot>("analytics_realtime", { clean: options.clean !== false });
}

export async function fetchSignalBoard(range: DateRange | number = 30, options: AnalyticsFilterOptions = {}): Promise<SignalBoard> {
  return callAdminAnalytics<SignalBoard>("analytics_signal_board", analyticsPayload(range, options));
}

export async function fetchBrokenPages(range: DateRange | number = 30, options: AnalyticsFilterOptions = {}): Promise<BrokenPagesResponse> {
  return callAdminAnalytics<BrokenPagesResponse>("analytics_broken_pages", analyticsPayload(range, options));
}

export async function scanBrokenPages(range: DateRange | number = 30, limit = 80, options: AnalyticsFilterOptions = {}): Promise<BrokenPageScanResponse> {
  return callAdminAnalytics<BrokenPageScanResponse>("analytics_scan_broken_pages", { ...analyticsPayload(range, options), limit });
}

export async function refreshSignalOsRollups(range: DateRange | number = 30, options: AnalyticsFilterOptions = {}): Promise<SignalOsRefreshResponse> {
  return callAdminAnalytics<SignalOsRefreshResponse>("analytics_refresh_signal_os_rollups", analyticsPayload(range, options));
}

export async function fetchDashboardKpis(range: DateRange | number = 30, options: AnalyticsFilterOptions = {}): Promise<AnalyticsKpis> {
  return (await fetchAnalyticsSnapshot(range, options)).kpis;
}

export async function fetchTodayKpis(options: AnalyticsFilterOptions = {}): Promise<{ pageViews: number; newsletterSignups: number; uniqueSessions: number; searchQueries?: number; videoPlays?: number }> {
  return (await fetchAnalyticsSnapshot(1, options)).today;
}

export async function fetchPageViewsTimeline(range: DateRange | number = 30, options: AnalyticsFilterOptions = {}): Promise<TimelinePoint[]> {
  return (await fetchAnalyticsSnapshot(range, options)).timeline;
}

export async function fetchTopPages(range: DateRange | number = 30, limit = 20, options: AnalyticsFilterOptions = {}): Promise<TopPage[]> {
  return (await fetchAnalyticsSnapshot(range, options)).topPages.slice(0, limit);
}

export async function fetchTopEntities(range: DateRange | number = 30, limit = 20, options: AnalyticsFilterOptions = {}): Promise<TopEntity[]> {
  return (await fetchAnalyticsSnapshot(range, options)).topEntities.slice(0, limit);
}

export async function fetchEventDistribution(range: DateRange | number = 30, options: AnalyticsFilterOptions = {}): Promise<EventDistribution[]> {
  return (await fetchAnalyticsSnapshot(range, options)).eventDistribution;
}

export async function fetchPageTypeDistribution(range: DateRange | number = 30, options: AnalyticsFilterOptions = {}): Promise<PageTypeDistribution[]> {
  return (await fetchAnalyticsSnapshot(range, options)).pageTypeDistribution;
}

export async function fetchSearchQueries(range: DateRange | number = 30, limit = 20, options: AnalyticsFilterOptions = {}): Promise<SearchQueryRow[]> {
  return (await fetchAnalyticsSnapshot(range, options)).searchQueries.slice(0, limit);
}

export async function fetchNewsletterSources(range: DateRange | number = 30, options: AnalyticsFilterOptions = {}): Promise<NewsletterSource[]> {
  return (await fetchAnalyticsSnapshot(range, options)).newsletterSources;
}

export async function fetchScrollDepth(range: DateRange | number = 30, options: AnalyticsFilterOptions = {}): Promise<ScrollDepthBucket[]> {
  return (await fetchAnalyticsSnapshot(range, options)).scrollDepth;
}

export async function fetchVideoEngagement(range: DateRange | number = 30, options: AnalyticsFilterOptions = {}): Promise<VideoStat[]> {
  return (await fetchAnalyticsSnapshot(range, options)).videoEngagement;
}

export async function fetchReferrerBreakdown(range: DateRange | number = 30, options: AnalyticsFilterOptions = {}): Promise<Array<{ referrer: string; count: number }>> {
  return (await fetchAnalyticsSnapshot(range, options)).referrerBreakdown;
}

export async function fetchAttributionSummary(range: DateRange | number = 30, options: AnalyticsFilterOptions = {}): Promise<AttributionSummary> {
  return (await fetchAnalyticsSnapshot(range, options)).attribution;
}

export async function fetchConversionFunnel(range: DateRange | number = 30, options: AnalyticsFilterOptions = {}): Promise<FunnelStep[]> {
  return (await fetchAnalyticsSnapshot(range, options)).funnel;
}

interface AnalyticsExportPage {
  rows: unknown[];
  watermark: string;
  nextAfterId: string;
  startDate: string;
  endDate: string;
  hasMore: boolean;
}

// Request pages only for an explicit export. Keep one fixed date window and ID watermark.
export async function* fetchExportEvents(range: DateRange | number = 30, options: AnalyticsFilterOptions = {}): AsyncGenerator<unknown[]> {
  let afterId = "0";
  let watermark: string | null = null;
  let fixedRange = range;
  const validId = (value: unknown): value is string => typeof value === "string" && /^(0|[1-9]\d{0,18})$/.test(value);
  while (true) {
    const page: AnalyticsExportPage = await callAdminAnalytics<AnalyticsExportPage>("analytics_export_page", {
      ...analyticsPayload(fixedRange, options), afterId, watermark,
    });
    if (!page || !Array.isArray(page.rows) || page.rows.length > 500 || typeof page.hasMore !== "boolean" ||
        !validId(page.watermark) || !validId(page.nextAfterId) ||
        (watermark !== null && page.watermark !== watermark) ||
        (watermark !== null && typeof fixedRange === "object" && (page.startDate !== fixedRange.start || page.endDate !== fixedRange.end)) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(page.startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(page.endDate) ||
        BigInt(page.nextAfterId) < BigInt(afterId) || BigInt(page.nextAfterId) > BigInt(page.watermark) ||
        (page.hasMore && (!page.rows.length || BigInt(page.nextAfterId) <= BigInt(afterId)))) {
      throw new Error("Export page verification failed.");
    }
    let last = BigInt(afterId);
    for (const row of page.rows) {
      const id = (row as { id?: unknown } | null)?.id;
      if (!validId(id) || BigInt(id) <= last || BigInt(id) > BigInt(page.watermark)) throw new Error("Export row order verification failed.");
      last = BigInt(id);
    }
    if (last !== BigInt(page.nextAfterId)) throw new Error("Export cursor verification failed.");
    fixedRange = { start: page.startDate, end: page.endDate };
    watermark = page.watermark;
    afterId = page.nextAfterId;
    yield page.rows;
    if (!page.hasMore) return;
  }
}
