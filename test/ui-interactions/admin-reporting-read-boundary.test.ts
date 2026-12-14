import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabase: { functions: { invoke } } }));

import { fetchAnalyticsSnapshot, fetchTodayKpis } from "../../src/services/adminAnalytics";

describe("admin reporting read boundary", () => {
  it("fetches one complete period response and one separate today response", async () => {
    invoke.mockReset();
    const report = { kpis: { totalPageViews: 12 }, timeline: [], today: { pageViews: 2 } };
    invoke.mockResolvedValue({ data: { ok: true, data: report }, error: null });
    expect(await fetchAnalyticsSnapshot(30, { clean: true })).toEqual(report);
    expect(await fetchTodayKpis({ clean: false })).toEqual(report.today);
    expect(invoke.mock.calls).toEqual([
      ["admin-analytics-api", { body: { action: "analytics_snapshot", range: 30, clean: true } }],
      ["admin-analytics-api", { body: { action: "analytics_snapshot", range: 1, clean: false } }],
    ]);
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
