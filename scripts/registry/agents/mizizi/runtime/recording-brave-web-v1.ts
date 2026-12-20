import { directUrl, extractDirectCredits, fetchPublicPage, parseRobots, robotsAllows, type WebTransport } from "./recording-direct-web-v1";
import type { Candidate, ResearchIO, ResearchSubject } from "./recording-research-sources-v1";

const ENDPOINT = "https://api.search.brave.com/res/v1/web/search";
const UNAVAILABLE = "MIZIZI_WEB_SOURCE_UNAVAILABLE";
type Search = (url: URL, key: string) => Promise<unknown>;

const search: Search = async (url, key) => {
  const response = await fetch(url, {
    headers: { Accept: "application/json", "X-Subscription-Token": key },
    redirect: "error", signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(UNAVAILABLE);
  return response.json();
};

// Search results are leads. Only an authorized publisher's original page can
// supply factual evidence. Search itself is open to the wider web.
export async function researchBraveWeb(
  subject: ResearchSubject, io: ResearchIO,
  options: { domains: readonly string[]; agent: string; maxRequests: number; key?: string },
  transport: WebTransport = fetchPublicPage, searchApi: Search = search,
): Promise<Candidate[]> {
  if (!options.key) throw new Error("MIZIZI_BRAVE_NOT_CONFIGURED");
  if (options.maxRequests < 1) return [];
  const clean = (s: string) => s.replace(/["\\\r\n]/g, " ").trim().slice(0, 120);
  const url = new URL(ENDPOINT);
  url.searchParams.set("q", '"' + clean(subject.title) + '" "' + clean(subject.artist) + '" producer');
  url.searchParams.set("count", "10");
  let requests = 0;
  const counted: ResearchIO = async (units, task) => {
    requests += units;
    return io(units, task);
  };
  const body = await counted(1, async () => {
    try { return await searchApi(url, options.key!); }
    catch { throw new Error(UNAVAILABLE); }
  }) as { web?: { results?: { url?: unknown }[] } };
  if (!body || !Array.isArray(body.web?.results)) throw new Error(UNAVAILABLE);
  const rows = body.web.results.slice(0, 10);
  const targets = [...new Set(rows.flatMap(row => {
    const parsed = typeof row?.url === "string" ? directUrl(row.url, options.domains) : null;
    return parsed ? [parsed.href] : [];
  }))];
  const rules = new Map<string, ReturnType<typeof parseRobots> | null>();
  const lastRead = new Map<string, number>();
  const found: Candidate[] = [];
  let readablePages = 0;
  const read = async (u: URL, delay = 0) => {
    if (requests >= options.maxRequests) return null;
    const wait = (lastRead.get(u.hostname) ?? 0) + delay - Date.now();
    if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait));
    lastRead.set(u.hostname, Date.now());
    return counted(1, async () => {
      try { return await transport(u, options.agent); } catch { return null; }
    }) as Promise<Awaited<ReturnType<WebTransport>> | null>;
  };
  for (const target of targets) {
    if (requests >= options.maxRequests) break;
    const page = new URL(target);
    if (!rules.has(page.hostname)) {
      const robots = await read(new URL("/robots.txt", page));
      rules.set(page.hostname, robots && [404, 410].includes(robots.status)
        ? { rules: [], delay: 1000 }
        : robots?.status === 200 && robots.contentType === "text/plain" && robots.body.length
          ? parseRobots(robots.body, options.agent) : null);
    }
    const rule = rules.get(page.hostname);
    // This bounded adapter makes at most one page request per host. Avoid
    // exceeding a publisher's declared crawl delay by skipping delayed hosts.
    if (!rule || rule.delay > 15000 || !robotsAllows(rule, page)) continue;
    const original = await read(page, rule.delay);
    if (original?.status === 200 && ["text/html", "application/xhtml+xml"].includes(original.contentType)) {
      readablePages++;
      found.push(...extractDirectCredits(subject, original, page));
    }
    if (found.length >= 3) break;
  }
  if (targets.length && !readablePages) throw new Error(UNAVAILABLE);
  return [...new Map(found.map(c => [c.objectId, c])).values()].slice(0, 3);
}
