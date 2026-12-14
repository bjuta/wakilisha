import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabase: { functions: { invoke } } }));

import { fetchAnalyticsSnapshot, fetchTodayKpis, fetchExportEvents } from "../../src/services/adminAnalytics";

describe("admin reporting read boundary", () => {
  it("fetches one complete period response and one separate today response", async () => {
    invoke.mockReset();
    const report = {
      kpis: { totalPageViews: 12, uniqueSessions: 2, newsletterSignups: 0, searchQueries: 0, avgDailyViews: 1, totalVideoPlays: 0, totalScrollEvents: 0, topPageType: "article" },
      timeline: [], today: { pageViews: 2, uniqueSessions: 2, newsletterSignups: 0 },
      topPages: [], topEntities: [], eventDistribution: [], pageTypeDistribution: [], searchQueries: [],
      newsletterSources: [], scrollDepth: [], videoEngagement: [], referrerBreakdown: [], funnel: [],
      attribution: { sources: [], mediums: [], campaigns: [], contents: [], referrers: [], landingPages: [], shareOutbounds: [] },
    };
    invoke.mockResolvedValue({ data: { ok: true, data: report }, error: null });
    expect(await fetchAnalyticsSnapshot(30, { clean: true })).toEqual(report);
    expect(await fetchTodayKpis({ clean: false })).toEqual(report.today);
    expect(invoke.mock.calls).toEqual([
      ["admin-analytics-api", { body: { action: "analytics_snapshot", range: 30, clean: true } }],
      ["admin-analytics-api", { body: { action: "analytics_snapshot", range: 1, clean: false } }],
    ]);
  });

  it("rejects a malformed successful response rather than fabricating empty widgets", async () => {
    invoke.mockReset();
    invoke.mockResolvedValue({ data: { ok: true, data: { kpis: { totalPageViews: 0 } } }, error: null });
    await expect(fetchAnalyticsSnapshot(30)).rejects.toThrow("incomplete report");
  });

  it("does not translate a failed report into zero traffic", async () => {
    invoke.mockReset();
    invoke.mockResolvedValue({ data: null, error: { message: "Resource limit exceeded" } });
    await expect(fetchAnalyticsSnapshot(30)).rejects.toThrow("Resource limit exceeded");
  });

  it("keeps dashboard and SEO period requests consolidated", () => {
    const page = readFileSync("src/pages/admin/analytics/page.tsx", "utf8");
    const seo = readFileSync("src/pages/admin/settings/seo/page.tsx", "utf8");
    expect(page).toContain("const period = fetchAnalyticsSnapshot(range, options)");
    expect(page).toContain("range === 1 ? period.then");
    expect(page).toContain("Promise.allSettled([period, today])");
    expect(page).toContain("if (cancelled) return");
    expect(page).toContain('board?.summary.signalCount.toLocaleString() ?? "—"');
    expect(page).not.toContain("fetchDashboardKpis(");
    expect(seo).toContain("await fetchAnalyticsSnapshot(30)");
    expect(seo).not.toContain("fetchTopPages(30");
  });

  it("uses the actual run schema and fails closed on read or completion errors", () => {
    const source = readFileSync("supabase/functions/search-console-sync/index.ts", "utf8");
    expect(source).not.toContain('.order("created_at"');
    expect(source).toContain('.order("completed_at", { ascending: false, nullsFirst: false })');
    expect(source).toContain("if (runError) throw");
    expect(source).toContain("if (rowsError) throw");
    expect(source).toContain("if (completionError || !completedRun) throw");
    expect(source).toContain("run: completedRun");
  });
});


describe("Search Console import bounds", () => {
  it("keeps Pacific reporting dates, bounded query pages and durable success separate", () => {
    const source = readFileSync("supabase/functions/search-console-sync/index.ts", "utf8");
    const page = readFileSync("src/pages/admin/settings/seo/page.tsx", "utf8");
    expect(source).toContain('timeZone: "America/Los_Angeles"');
    expect(source).toContain("MAX_IMPORT_DAYS = 28");
    expect(source).toContain("Math.min(GOOGLE_PAGE_SIZE, remaining || 1)");
    expect(source).toContain("remaining === 0 && rows.length");
    expect(source).toContain("await storeRows(rows.slice(offset, offset + DB_INSERT_SIZE))");
    expect(source).not.toContain("allRows.push");
    expect(source).toContain("Search Console imports must use the configured property.");
    expect(page).toContain("not complete property-wide Search Console totals");
    expect(page).toContain("This report has not been synchronized in the last 3 days.");
  });
});


describe("analytics measurement semantics", () => {
  it("groups page views by Nairobi midnight", async () => {
    const m = await import("../../supabase/functions/_shared/admin-analytics-measurement.mjs");
    const events = [
      { event_name: "page_view", page_type: "article", created_at: "2026-12-13T20:59:59Z" },
      { event_name: "page_view", page_type: "article", created_at: "2026-12-13T21:00:00Z" },
      { event_name: "page_view", page_type: "track_detail", created_at: "2026-12-14T08:00:00Z" },
    ];
    const now = new Date("2026-12-14T08:00:00Z");
    expect(m.buildNairobiTimeline(events, 2, now).map(row => [row.date, row.article, row.track_detail])).toEqual([
      ["2026-12-13", 1, 0], ["2026-12-14", 1, 1],
    ]);
    expect(m.buildNairobiTimeline(events, 1, now)[0].article).toBe(1);
  });
  it("never substitutes raw traffic under the clean label", async () => {
    const m = await import("../../supabase/functions/_shared/admin-analytics-measurement.mjs");
    const internal = [
      { context: { analytics_is_internal: true } },
      { context: { analytics_traffic_type: " INTERNAL " } },
      { page_url: "http://[::1]/" },
      { context: { raw_page_url: "http://127.0.0.2/" } },
      { page_url: "http://localhost./" },
      { context: { canonical_page_url: "https://192.168.1.3/" } },
    ];
    expect(m.filterInternalEvents(internal, true)).toEqual([]);
    expect(m.filterInternalEvents(internal, false)).toBe(internal);
    expect(m.filterInternalEvents([...internal, { page_url: "https://wakilisha.africa/" }], true)).toHaveLength(1);
  });
  it("separates report reads from rollup rebuilds", async () => {
    const m = await import("../../supabase/functions/_shared/admin-analytics-measurement.mjs");
    const role = (capability_key: string) => [{ role_key: "custom", role_definitions: { role_capabilities: [{ capability_key }] } }];
    expect(m.analyticsAuthority(role("view_analytics"))).toEqual({ read: true, refresh: false });
    expect(m.analyticsAuthority(role("view_community"))).toEqual({ read: true, refresh: false });
    expect(m.analyticsAuthority(role("manage_registry"))).toEqual({ read: true, refresh: true });
    expect(m.analyticsAuthority(null)).toEqual({ read: false, refresh: false });
  });
  it("uses the complete report RPC, separates export and gates the refresh RPC", () => {
    const source = readFileSync("supabase/functions/admin-analytics-api/index.ts", "utf8");
    expect(source).toContain('db.rpc("admin_reporting_period_aggregation_v1", args)');
    expect(source).toContain('db.rpc("admin_reporting_export_page_v1"');
    expect(source).not.toContain('buildSnapshot(');
    expect(source).not.toContain("cleanLooksOverFiltered");
    expect(source).toContain('if (!authority.refresh) return fail("permission_denied"');
  });
  it("validates Nairobi reporting periods and rejects invalid dates or cursors", async () => {
    const m = await import("../../supabase/functions/_shared/admin-analytics-measurement.mjs");
    const now = new Date("2026-12-13T21:00:00Z");
    expect(m.reportingPeriod(2, now)).toEqual({ start: "2026-12-13", end: "2026-12-14" });
    expect(m.reportingPeriod(0, now)).toEqual({ start: null, end: "2026-12-14" });
    expect(m.reportingPeriod({ start: "2026-02-30", end: "2026-12-14" }, now)).toBeNull();
    expect(m.reportingPeriod(367, now)).toBeNull();
    expect(m.reportingPeriod({ start: "2026-12-14", end: "2026-12-15" }, now)).toBeNull();
    expect(m.validExportId("9223372036854775807")).toBe(true);
    expect(m.validExportId("9223372036854775808")).toBe(false);
  });
  it("pages CSV data separately with fixed dates and a stable watermark", async () => {
    invoke.mockReset();
    const common = { watermark: "4", startDate: "2026-12-13", endDate: "2026-12-14" };
    invoke.mockResolvedValueOnce({ data: { ok: true, data: { ...common, rows: [{ id: "1" }, { id: "2" }], nextAfterId: "2", hasMore: true } }, error: null });
    invoke.mockResolvedValueOnce({ data: { ok: true, data: { ...common, rows: [{ id: "4" }], nextAfterId: "4", hasMore: false } }, error: null });
    const batches: unknown[][] = [];
    for await (const batch of fetchExportEvents(2)) batches.push(batch);
    expect(batches.flat()).toEqual([{ id: "1" }, { id: "2" }, { id: "4" }]);
    expect(invoke.mock.calls.map(call => call[1].body)).toEqual([
      { action: "analytics_export_page", range: 2, clean: true, afterId: "0", watermark: null },
      { action: "analytics_export_page", range: { start: "2026-12-13", end: "2026-12-14" }, clean: true, afterId: "2", watermark: "4" },
    ]);
  });

});

describe("signal and Search Console freshness boundaries", () => {
  it("does not replace unavailable rollups with a truncated live event sample", () => {
    const source = readFileSync("supabase/functions/admin-analytics-api/index.ts", "utf8");
    const signal = source.slice(source.indexOf('if (action === "analytics_signal_board")'), source.indexOf('if (action === "analytics_broken_pages")'));
    expect(signal).toContain("buildSignalBoardFromRollups");
    expect(source).toContain('db.rpc("admin_signal_os_coverage_v1"');
    expect(source).toContain('.in("score_date", verifiedDays)');
    expect(signal).not.toContain("getAnalyticsEvents");
    expect(source).not.toContain('source: "live_events_fallback"');
    const page = readFileSync("src/pages/admin/analytics/page.tsx", "utf8");
    expect(page).toContain("request === signalRequest.current");
    expect(page).toContain("selected Nairobi days verified");
    expect(page).toContain("Page-fix signals have not been measured");
  });
  it("pins successful and attempted Search Console reads to the configured property", () => {
    const source = readFileSync("supabase/functions/search-console-sync/index.ts", "utf8");
    expect(source).toContain('.eq("site_url", siteUrl).eq("status", "succeeded")');
    expect(source).toContain('.order("end_date", { ascending: false })');
    expect(source).toContain("latestAttempt: attempt.data");
    expect(source).toContain("ATTEMPT_FIELDS");
    expect(source).not.toContain('ATTEMPT_FIELDS = "id,status,error_message');
  });
});

describe("durable reporting refresh authority", () => {
  it("uses one selected day for manual Signal OS refresh and rejects direct browser RPCs", () => {
    const api = readFileSync("supabase/functions/admin-analytics-api/index.ts", "utf8");
    const migration = readFileSync("supabase/migrations/20261214183830_admin_reporting_refresh_authority_v1.sql", "utf8");
    expect(api).toContain("const startDate = period.end");
    expect(api).toContain("if (!refreshResult?.ok)");
    expect(migration).toContain("v_start<>v_end");
    expect(migration).toContain("alter table public.signal_os_refresh_runs_v1 enable row level security");
    expect(migration).toContain("revoke all on function public.admin_refresh_signal_os_rollups(date,date) from public,anon,authenticated,service_role");
    expect(migration).toContain("admin_signal_os_refresh_due_v1");
    expect(migration).not.toContain("cron.schedule(");
  });
  it("requires a dedicated scheduler credential and an atomic import claim and completion", () => {
    const api = readFileSync("supabase/functions/search-console-sync/index.ts", "utf8");
    const migration = readFileSync("supabase/migrations/20261214183830_admin_reporting_refresh_authority_v1.sql", "utf8");
    expect(api).toContain('req.headers.get("x-wk-reporting-scheduler")');
    expect(api).toContain("REPORTING_SCHEDULER_TOKEN.length < 32");
    expect(api).toContain('db.rpc("admin_gsc_claim_import_v1"');
    expect(api).toContain('db.rpc("admin_gsc_complete_import_v1"');
    expect(migration).toContain("seo_search_console_one_active_import_v1");
    expect(migration).toContain("v_rows<>p_expected_rows or v_unique<>v_rows");
    expect(migration).toContain("Import lease expired.");
  });
});
