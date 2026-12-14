// PageTitle owns the path-bound, accepted static public head.
// Never derive indexability or approved SEO copy from a slug or a preview.
const ORIGIN = "https://wakilisha.africa";
const META_NAMES = ["description", "robots", "twitter:card", "twitter:title", "twitter:description", "twitter:image", "twitter:image:alt", "twitter:site", "wk-semantic-sha256"];
const META_PROPERTIES = ["og:site_name", "og:title", "og:description", "og:type", "og:url", "og:image", "og:image:secure_url", "og:image:width", "og:image:height", "og:image:alt", "music:musician", "music:release_date"];
type MetaRow = { attribute: "name" | "property"; key: string; content: string };
export type GovernedArticleHead = { path: string; title: string; canonical: string; metas: MetaRow[]; jsonLd: string };

export function governedArticlePath(pathname: string): string | null {
  const path = pathname.replace(/\/+$/, "");
  const slug = /^\/magazine\/([A-Za-z0-9._-]+)$/.exec(path)?.[1];
  return slug && slug !== "." && slug !== ".." ? path : null;
}

// Only the registered public page shapes can acquire a governed head.
// A matching shape is not proof of publication; the static document must verify.
const PUBLIC_LANDINGS = new Set(["/", "/magazine", "/artists", "/releases", "/tracks", "/charts", "/playlists", "/genres", "/labels", "/guides", "/briefings", "/categories", "/tags", "/people", "/organizations", "/authors", "/about", "/contact", "/faqs", "/privacy", "/terms", "/api-docs", "/artist-studio"]);
export function governedPublicPath(pathname: string): string | null {
  if (pathname.startsWith("//")) return null;
  const path = pathname.replace(/\/+$/, "") || "/";
  if (!/^\/[A-Za-z0-9/._-]{0,319}$/.test(path) || path.includes("//") || path.split("/").some(p => p === "." || p === "..")) return null;
  if (PUBLIC_LANDINGS.has(path)) return path;
  if (/^\/(magazine|artists|genres|labels|guides|playlists|people|organizations|categories|tags|authors)\/[^/]+$/.test(path) ||
      /^\/(tracks|releases)\/[^/]+\/[^/]+$/.test(path) ||
      /^\/charts(?:\/[^/]+){1,3}$/.test(path) ||
      /^\/guides\/[^/]+\/field-guide$/.test(path)) return path;
  return null;
}

export function installGovernedBrandIcons(doc: Document): void {
  for (const [rel, sizes, href] of [
    ["icon", "96x96", "/assets/logos/wakilisha-favicon.png"],
    ["apple-touch-icon", "180x180", "/assets/logos/wakilisha-touch-icon.png"],
  ]) {
    const existing = Array.from(doc.head.querySelectorAll<HTMLLinkElement>(`link[rel="${rel}"]`));
    const link = existing.shift() || doc.createElement("link");
    existing.forEach(el => el.remove());
    link.setAttribute("rel", rel);
    link.setAttribute("sizes", sizes);
    link.setAttribute("href", href);
    if (rel === "icon") link.setAttribute("type", "image/png");
    else link.removeAttribute("type");
    if (!link.parentNode) doc.head.appendChild(link);
  }
}

export function articlePreview(search: string): boolean {
  return new URLSearchParams(search).has("preview");
}

function selector(attribute: "name" | "property", key: string): string {
  return `meta[${attribute}="${key}"]`;
}

function readHead(doc: Document, path: string | null, article: boolean, strictPublic: boolean): GovernedArticleHead | null {
  if (!path) return null;
  const canonical = ORIGIN + path;
  const links = doc.head.querySelectorAll('link[rel="canonical"]');
  const titles = doc.head.querySelectorAll("title");
  const scripts = doc.head.querySelectorAll('script[id="wk-jsonld-primary"][type="application/ld+json"]');
  if (links.length !== 1 || links[0].getAttribute("href") !== canonical || titles.length !== 1 || !titles[0].textContent?.trim() || scripts.length !== 1) return null;
  const metas: MetaRow[] = [];
  for (const [attribute, keys] of [["name", META_NAMES], ["property", META_PROPERTIES]] as const) {
    for (const key of keys) {
      const found = doc.head.querySelectorAll(selector(attribute, key));
      if (found.length > 1) return null;
      if (found.length) metas.push({ attribute, key, content: found[0].getAttribute("content") || "" });
    }
  }
  const get = (key: string) => metas.find(row => row.key === key)?.content;
  if (get("robots") !== "index, follow" || (article && get("og:type") !== "article") || get("og:url") !== canonical || get("og:site_name") !== "WAKILISHA") return null;
  const marker = get("wk-semantic-sha256");
  if (marker !== undefined && !/^[a-f0-9]{64}$/.test(marker)) return null;
  if (strictPublic && !["website", "article", "profile", "music.song", "music.album", "music.playlist"].includes(get("og:type") || "")) return null;
  if (!["description", "og:title", "og:description", "og:image", "twitter:title", "twitter:description", "twitter:image"].every(key => get(key)?.trim())) return null;
  const jsonLd = scripts[0].textContent || "";
  try {
    const parsed = JSON.parse(jsonLd);
    const roots = Array.isArray(parsed) ? parsed : [parsed];
    const nodes = roots.flatMap(root => Array.isArray(root?.["@graph"]) ? root["@graph"] : [root]);
    const articles = nodes.filter(node => node?.["@type"] === "Article");
    if (article && (articles.length !== 1 || articles[0].url !== canonical || typeof articles[0].headline !== "string" || !articles[0].headline.trim())) return null;
    if (strictPublic) {
      const pages = nodes.filter(node => node?.["@id"] === `${canonical}#webpage` || node?.["@id"] === `${canonical}#article`);
      if (pages.length !== 1 || pages[0].url !== canonical || typeof pages[0].name !== "string" || !pages[0].name.trim()) return null;
    }
  } catch { return null; }
  return { path, title: titles[0].textContent, canonical, metas, jsonLd };
}

export function readGovernedArticleHead(doc: Document, pathname: string): GovernedArticleHead | null {
  return readHead(doc, governedArticlePath(pathname), true, false);
}

export function readGovernedPublicHead(doc: Document, pathname: string): GovernedArticleHead | null {
  const path = governedPublicPath(pathname);
  return readHead(doc, path, Boolean(path && governedArticlePath(path)), true);
}

// A runtime music schema may describe the successfully loaded public entity,
// but must never grant indexability or override a verified static graph.
function runtimeMusicTypes(path: string): readonly string[] {
  if (/^\/artists\/[^/]+$/.test(path)) return ["Person", "MusicGroup"];
  if (/^\/tracks\/[^/]+\/[^/]+$/.test(path)) return ["MusicRecording"];
  if (/^\/releases\/[^/]+\/[^/]+$/.test(path)) return ["MusicAlbum"];
  if (/^\/playlists\/[^/]+$/.test(path)) return ["MusicPlaylist"];
  return [];
}

export function allowRuntimeMusicSchema(doc: Document, pathname: string, search: string, types: readonly string[]): boolean {
  const path = governedPublicPath(pathname);
  return Boolean(path && !articlePreview(search) && types.length === 1 && runtimeMusicTypes(path).includes(types[0]) && !readGovernedPublicHead(doc, path));
}

export function clearGovernedMetadata(doc: Document, preserveRoute?: string): void {
  for (const [attribute, keys] of [["name", META_NAMES], ["property", META_PROPERTIES]] as const) {
    for (const key of keys) doc.head.querySelectorAll(selector(attribute, key)).forEach(el => el.remove());
  }
  doc.head.querySelectorAll('link[rel="canonical"], script[id="wk-jsonld-primary"]').forEach(el => el.remove());
  doc.head.querySelectorAll('script[data-schema-org="true"]').forEach(el => {
    // Preserve a separate current-route graph (for example, an existing Review).
    // Page SchemaOrg cannot emit a duplicate Article node on governed Article routes.
    if (!preserveRoute || el.getAttribute("data-schema-org-route") !== preserveRoute) el.remove();
  });
}

export function installGovernedArticleHead(doc: Document, head: GovernedArticleHead): void {
  clearGovernedMetadata(doc, governedArticlePath(head.path) ? head.path : undefined);
  installGovernedBrandIcons(doc);
  doc.title = head.title;
  for (const row of head.metas) {
    const el = doc.createElement("meta");
    el.setAttribute(row.attribute, row.key);
    el.setAttribute("content", row.content);
    doc.head.appendChild(el);
  }
  const canonical = doc.createElement("link");
  canonical.rel = "canonical";
  canonical.setAttribute("href", head.canonical);
  doc.head.appendChild(canonical);
  const script = doc.createElement("script");
  script.id = "wk-jsonld-primary";
  script.type = "application/ld+json";
  script.textContent = head.jsonLd;
  doc.head.appendChild(script);
}

export function installUnverifiedPublicHead(doc: Document, preview: boolean, article: boolean, path?: string): void {
  // Page effects can run before or after PageTitle. Preserve only a same-route
  // music graph while the accepted static head is absent; preview clears it.
  const publicPath = path && governedPublicPath(path);
  clearGovernedMetadata(doc, !preview && !article && publicPath && runtimeMusicTypes(publicPath).length ? publicPath : undefined);
  installGovernedBrandIcons(doc);
  doc.title = preview ? "Preview | WAKILISHA" : article ? "Magazine | WAKILISHA" : "WAKILISHA";
  for (const [name, content] of [["robots", "noindex, nofollow"], ["description", preview ? "Preview." : "WAKILISHA."]]) {
    const el = doc.createElement("meta");
    el.name = name;
    el.content = content;
    doc.head.appendChild(el);
  }
}

export function installUnverifiedArticleHead(doc: Document, preview: boolean): void {
  installUnverifiedPublicHead(doc, preview, true);
}

// SPA navigation uses at most one same-origin static HTML read per effect.
// No publication API, credentials, query parameters, implicit publish or retries.
export async function fetchGovernedPublicHead(pathname: string, signal: AbortSignal): Promise<GovernedArticleHead | null> {
  const path = governedPublicPath(pathname);
  if (!path) return null;
  const response = await fetch(path, { credentials: "omit", redirect: "error", cache: "no-cache", signal, headers: { Accept: "text/html" } });
  if (response.status !== 200 || response.redirected || !response.headers.get("content-type")?.toLowerCase().includes("text/html")) return null;
  const reader = response.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let size = 0;
  let html = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return null;
      size += value.byteLength;
      if (size > 512 * 1024) return null;
      html += decoder.decode(value, { stream: true });
      const head = /<head\b[^>]*>([\s\S]*?)<\/head\s*>/i.exec(html);
      if (head) {
        const doc = new DOMParser().parseFromString(`<html><head>${head[1]}</head></html>`, "text/html");
        return readGovernedPublicHead(doc, path);
      }
    }
  } finally {
    // Stop after the bounded head, not the entire body of the document.
    await reader.cancel().catch(() => undefined);
  }
}

export async function fetchGovernedArticleHead(pathname: string, signal: AbortSignal): Promise<GovernedArticleHead | null> {
  return governedArticlePath(pathname) ? fetchGovernedPublicHead(pathname, signal) : null;
}
