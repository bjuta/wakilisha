import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
export const ROUTING_FILES = Object.freeze(['wk-origin-routing-v2.json','_wk-runtime.htm','_wk-not-found.htm']);
const LEGACY_ROUTER_SHA = "869ba1e2baf89abad8d9679f95f28afa9a6875bcc91ac6792ba2b0e46a82f277";
const ROUTER_SHA = "e53d7930e6c11756d0e86684809145ed01b29ad483994674a8793d0726521fb8";
const LEGACY_ROUTES = Object.freeze([
  "/admin",
  "/admin/analytics",
  "/admin/api-docs",
  "/admin/charts",
  "/admin/charts/analytics",
  "/admin/charts/share-analytics",
  "/admin/charts/studio",
  "/admin/community",
  "/admin/community/artist-claims",
  "/admin/content",
  "/admin/content/archive",
  "/admin/content/articles",
  "/admin/content/articles/:slug",
  "/admin/content/articles/new",
  "/admin/content/articles/trash",
  "/admin/content/audio",
  "/admin/content/audio/:publicationId",
  "/admin/content/categories",
  "/admin/content/guides",
  "/admin/content/guides/:slug/edit",
  "/admin/content/lyrics",
  "/admin/content/magazine/featured-artists",
  "/admin/content/magazine/featured-guides",
  "/admin/content/pages",
  "/admin/content/playlists",
  "/admin/content/playlists/:playlistId",
  "/admin/content/playlists/new",
  "/admin/content/publishing",
  "/admin/content/tags",
  "/admin/content/video",
  "/admin/content/video/:publicationId",
  "/admin/field",
  "/admin/institute/inquiry-interface",
  "/admin/login",
  "/admin/media",
  "/admin/media/broken",
  "/admin/media/library",
  "/admin/media/missing",
  "/admin/messages",
  "/admin/registry",
  "/admin/registry/artist-aliases",
  "/admin/registry/artist-aliases/decouple",
  "/admin/registry/artists",
  "/admin/registry/artists/:slug",
  "/admin/registry/artists/intake",
  "/admin/registry/authors",
  "/admin/registry/authors/:slug",
  "/admin/registry/genres",
  "/admin/registry/genres/:slug",
  "/admin/registry/labels",
  "/admin/registry/labels/:slug",
  "/admin/registry/releases",
  "/admin/registry/releases/:slug",
  "/admin/registry/tracks",
  "/admin/registry/tracks/:slug",
  "/admin/registry/tracks/intake",
  "/admin/relationships",
  "/admin/relationships/duplicates",
  "/admin/relationships/viewer",
  "/admin/review",
  "/admin/review/mizizi",
  "/admin/review/queue",
  "/admin/settings",
  "/admin/settings/airplay",
  "/admin/settings/audience",
  "/admin/settings/audit",
  "/admin/settings/design-system",
  "/admin/settings/email-briefings",
  "/admin/settings/frontend-appearance",
  "/admin/settings/gsc-data",
  "/admin/settings/integrations",
  "/admin/settings/maintenance",
  "/admin/settings/navigation",
  "/admin/settings/onboarding",
  "/admin/settings/player-playback",
  "/admin/settings/registry",
  "/admin/settings/seo",
  "/admin/settings/site-identity",
  "/admin/users",
  "/artists/:slug",
  "/artists/:slug/manage",
  "/artists/:slug/updates/:updateId",
  "/audio",
  "/audio/:slug",
  "/auth",
  "/auth/reset-password",
  "/briefing/confirm",
  "/briefing/issue/:issueId",
  "/briefing/preferences",
  "/briefing/unsubscribe",
  "/categories/:slug",
  "/charts/:series",
  "/charts/:series/:edition",
  "/charts/:series/:market/:edition",
  "/credits",
  "/credits/invite/:inviteRef",
  "/field",
  "/following",
  "/genres/:slug",
  "/guides/:slug",
  "/guides/:slug/field-guide",
  "/labels/:slug",
  "/magazine/:slug",
  "/messages",
  "/music",
  "/notifications",
  "/organizations/:slug",
  "/people/:slug",
  "/people/:slug/posts/:postId",
  "/player/full",
  "/playlists/:slug",
  "/preview/:nonce",
  "/profile",
  "/releases/:artistSlug/:releaseSlug",
  "/search",
  "/settings",
  "/shows",
  "/shows/:showSlug",
  "/shows/:showSlug/:episodeSlug",
  "/start",
  "/tags/:slug",
  "/tracks/:artistSlug/:trackSlug",
  "/tracks/:artistSlug/:trackSlug/lyrics/contribute",
  "/u/:username",
  "/u/:username/playlists",
  "/u/:username/playlists/:playlistSlug",
  "/video",
  "/video/:slug"
]);
// Gen9 remains auditable; new artifacts cannot admit the retired runtime route.
const WITHDRAWN_RUNTIME_PATHS = Object.freeze(["/music"]);
const ROUTES = Object.freeze(LEGACY_ROUTES.filter(route => !WITHDRAWN_RUNTIME_PATHS.includes(route)));
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const notFound = '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>Page not found | WAKILISHA</title></head><body><main><h1>Page not found</h1><p>We couldn’t find that page.</p><a href="/">Return to WAKILISHA</a></main></body></html>\n';
// Fresh Vite shell, before public semantic prerendering.
// Reuse existing app assets/CSP, never derive this shell from published HTML.
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
export function neutralRuntimeShell(html) {
  check(typeof html==='string'&&html.length<=1024*1024,'Unsafe shell input');
  const heads=[...html.matchAll(/<head\b[^>]*>([\s\S]*?)<\/head>/gi)];
  check(heads.length===1,'Expected exactly one shell head');
  const roots=[...html.matchAll(/<div\s+id=["']root["']\s*>\s*<\/div>/gi)];
  check(roots.length===1,'Fresh empty application root required');
  check(!/wk-semantic|application\/ld\+json|data-wakilisha-lcp-preload/i.test(html),'Expected fresh Vite shell, not rendered publication');
  const head=heads[0][1].replace(/<title\b[^>]*>[\s\S]*?<\/title>/gi,'')
    .replace(/<meta\b[^>]*\b(?:name|property)\s*=\s*["'](?:description|robots|og:[^"']+|twitter:[^"']+)["'][^>]*>/gi,'')
    .replace(/<link\b[^>]*\brel\s*=\s*["']canonical["'][^>]*>/gi,'');
  check(!/\b(?:name|property)\s*=\s*["']?(?:description|robots|og:|twitter:)|\brel\s*=\s*["']?canonical|<title\b/i.test(head),'Unexpected SEO markup');
  const next=head+'\n    <title>WAKILISHA</title>\n    <meta name="robots" content="noindex, nofollow" />\n  ';
  return html.slice(0,heads[0].index)+heads[0][0].replace(heads[0][1],()=>next)+html.slice(heads[0].index+heads[0][0].length);
}

function spec(runtime, error, historical=false) {
  const base={format:historical?2:3,routerSha256:historical?LEGACY_ROUTER_SHA:ROUTER_SHA,runtimePatterns:historical?LEGACY_ROUTES:ROUTES,entityAdmission:'deferred',runtimeSha256:sha(runtime),notFoundSha256:sha(error)};
  return historical?base:{...base,withdrawnRuntimePaths:WITHDRAWN_RUNTIME_PATHS};
}
function safeRead(root,name) {const p=path.join(root,name);const st=fs.lstatSync(p);check(st.isFile()&&!st.isSymbolicLink()&&st.size<1024*1024,'Unsafe routing artifact: '+name);return fs.readFileSync(p);}
export function writeRoutingArtifacts(root,baseHtml) {
  const router = fileURLToPath(new URL('../../src/router/config.tsx',import.meta.url));
  check(sha(fs.readFileSync(router))===ROUTER_SHA,'Router changed; review route classification before rendering');
  const runtime=neutralRuntimeShell(baseHtml);
  for (const [name,data] of [[ROUTING_FILES[1],runtime],[ROUTING_FILES[2],notFound],[ROUTING_FILES[0],JSON.stringify(spec(runtime,notFound),null,2)+'\n']]) fs.writeFileSync(path.join(root,name),data,{flag:'wx'});
  auditRoutingArtifacts(root);
}
export function auditRoutingArtifacts(root) {
  const present=ROUTING_FILES.map(name=>!!fs.lstatSync(path.join(root,name),{throwIfNoEntry:false}));
  if(!present.some(Boolean))return false; // Generation 1/2 artifacts remain valid.
  check(present.every(Boolean),'Incomplete routing artifact set');
  const policy=JSON.parse(safeRead(root,ROUTING_FILES[0]));
  const runtime=safeRead(root,ROUTING_FILES[1]).toString('utf8');
  const error=safeRead(root,ROUTING_FILES[2]).toString('utf8');
  check(JSON.stringify(policy)===JSON.stringify(spec(runtime,error,policy.format===2)),'Routing policy or shell digest mismatch');
  if(policy.format===3)check(!fs.existsSync(path.join(root,'music')),'Retired runtime artifact present');
  check(error===notFound,'Unexpected 404 document');
  const head=runtime.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1]??'';
  check((head.match(/<meta name="robots" content="noindex, nofollow"\s*\/>/g)||[]).length===1,'Runtime robots mismatch');
  check(!/<link\s+rel="canonical"|(?:name|property)=["'](?:og:|twitter:|description)|application\/ld\+json|wk-semantic/i.test(runtime),'Runtime inherited public SEO');
  check(/<div\s+id="root"\s*>\s*<\/div>/.test(runtime),'Runtime mount missing');
  return true;
}

// The accepted-prerender bridge seals policy documents, then regenerates the
// neutral runtime against the new Vite entry. Never copy a stale app shell.
export function routingSealFiles(root) {
  return auditRoutingArtifacts(root) ? [...ROUTING_FILES] : [];
}
export function restoreRoutingArtifacts(source, target, freshShell, sealedFiles) {
  const files=routingSealFiles(source);
  const declared=ROUTING_FILES.filter(name=>sealedFiles.includes(name));
  check(declared.length===files.length,'Accepted seal omits routing artifacts');
  check(ROUTING_FILES.every(name=>!fs.lstatSync(path.join(target,name),{throwIfNoEntry:false})),'Restore target already has routing artifacts');
  if (!files.length) return false;
  writeRoutingArtifacts(target,freshShell);
  return true;
}
