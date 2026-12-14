// First-party report semantics. Clean never silently becomes raw.
export function nairobiDateString(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const part = (type) => parts.find((p) => p.type === type).value;
  return part("year") + "-" + part("month") + "-" + part("day");
}
export function utcFromNairobiDate(value) {
  return new Date(value + "T00:00:00+03:00");
}
export function shiftNairobiDate(value, days) {
  const date = utcFromNairobiDate(value);
  date.setUTCDate(date.getUTCDate() + days);
  return nairobiDateString(date);
}
const readString = (v) => typeof v === "string" ? v.trim() : "";
function hostnameFromUrl(value) {
  try { return new URL(readString(value)).hostname.toLowerCase(); }
  catch { return ""; }
}
export function isInternalHostname(value) {
  const host = readString(value).toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  return host === "localhost" || host === "::1" || host === "[::1]" ||
    host.endsWith(".local") || /^127\./.test(host) || /^10\./.test(host) ||
    /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
}
export function isInternalAnalyticsEvent(row) {
  const ctx = row?.context || {};
  return ctx.analytics_is_internal === true ||
    readString(ctx.analytics_traffic_type).toLowerCase() === "internal" ||
    isInternalHostname(ctx.analytics_hostname) ||
    [row?.page_url, ctx.raw_page_url, ctx.canonical_page_url].some(v => isInternalHostname(hostnameFromUrl(v)));
}
export function filterInternalEvents(events, clean = true) {
  return clean ? events.filter(row => !isInternalAnalyticsEvent(row)) : events;
}
export function analyticsAuthority(roles) {
  if (!Array.isArray(roles)) return { read: false, refresh: false };
  const admin = roles.some(r => r.role_key === "administrator");
  const caps = new Set(roles.flatMap(r => (r.role_definitions?.role_capabilities ?? []).map(c => c.capability_key)));
  const refresh = admin || caps.has("manage_analytics") || caps.has("manage_registry");
  return { read: refresh || caps.has("view_analytics") || caps.has("view_community"), refresh };
}
export function buildNairobiTimeline(events, range, now = new Date()) {
  const pageViews = events.filter(e => e.event_name === "page_view");
  if (!pageViews.length) return [];
  const types = ["home", "article", "artist_detail", "artist_listing", "release_detail",
    "genre_detail", "label_detail", "track_detail", "charts_edition", "charts_directory",
    "guide_detail", "guides_listing", "search", "magazine_issue", "category_detail",
    "tag_detail", "author_detail", "other"];
  const today = nairobiDateString(now);
  const observedDays = pageViews.map(row => nairobiDateString(new Date(row.created_at))).sort();
  const start = typeof range === "number" ? (range === 0 ? observedDays[0] : shiftNairobiDate(today, 1 - range)) : range.start;
  const end = typeof range === "number" ? today : range.end;
  const map = new Map();
  for (let date = start; date <= end; date = shiftNairobiDate(date, 1)) {
    map.set(date, Object.assign({ date }, Object.fromEntries(types.map(type => [type, 0]))));
  }
  for (const row of pageViews) {
    const entry = map.get(nairobiDateString(new Date(row.created_at)));
    if (entry) entry[types.includes(row.page_type) ? row.page_type : "other"]++;
  }
  return Array.from(map.values());
}


export function reportingPeriod(range, now = new Date()) {
  const today = nairobiDateString(now);
  const valid = (date) => {
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    const parsed = utcFromNairobiDate(date);
    return Number.isFinite(parsed.getTime()) && nairobiDateString(parsed) === date;
  };
  if (Number.isInteger(range) && range >= 0 && range <= 366) {
    return { start: range === 0 ? null : shiftNairobiDate(today, 1 - range), end: today };
  }
  if (range && typeof range === "object" && valid(range.start) && valid(range.end)
      && range.start <= range.end && range.end <= today
      && (utcFromNairobiDate(range.end) - utcFromNairobiDate(range.start)) / 86400000 <= 365) {
    return { start: range.start, end: range.end };
  }
  return null;
}
export function validExportId(value) {
  return typeof value === "string" && /^(0|[1-9]\d{0,18})$/.test(value)
    && BigInt(value) <= 9223372036854775807n;
}
