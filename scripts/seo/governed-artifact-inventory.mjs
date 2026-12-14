import {auditRoutingArtifacts} from './governed-origin-routing.mjs';
// One exact indexable route inventory for the governed renderer, sitemap,
// seal/restore and independent receipt verifier. It is not source authority.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {extractSemantic} from './governed-semantic-seal.mjs';

export const INVENTORY_FILE = 'governed-seo-inventory.json';
export const NONINDEX_UTILITY_PATHS = Object.freeze([
  '/search', '/admin', '/admin/settings', '/admin/settings/seo',
  '/auth', '/profile', '/player/full', '/preview',
]);
const ORIGIN = 'https://wakilisha.africa';
const MAX_ROUTES = 6000;
const HEX = /^[a-f0-9]{64}$/;
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
function fail(message) { throw new Error('[governed-artifact-inventory] ' + message); }

export function safePublicRoute(route) {
  return typeof route === 'string' && /^\/[a-zA-Z0-9/._-]{0,319}$/.test(route) &&
    !route.includes('//') && !route.endsWith('/index.html') && (route === '/' || !route.endsWith('/')) &&
    !route.split('/').some(part => part === '.' || part === '..') &&
    !/^\/(?:admin|auth|settings|preview|profile|following|messages|start|player|notifications|briefing|credits|assets)(?:\/|$)/.test(route) &&
    !NONINDEX_UTILITY_PATHS.includes(route) && !route.endsWith('/lyrics/contribute');
}

export function routeFile(route) {
  if (route === '/') return 'index.html';
  if (route === '/sitemap.html') return 'sitemap.html';
  return route.slice(1) + '/index.html';
}

export function makeInventory(manifestBytes, sourceEpoch) {
  if (!HEX.test(sourceEpoch || '')) fail('Invalid source epoch');
  const manifest = JSON.parse(manifestBytes.toString());
  if (!object(manifest)) fail('Invalid metadata manifest');
  const routes = Object.keys(manifest).sort();
  if (!routes.length || routes.length > MAX_ROUTES) fail('Invalid route inventory size');
  for (const route of routes) {
    const entry = manifest[route];
    if (!safePublicRoute(route) || !object(entry) || entry.robots !== 'index, follow' || typeof entry.title !== 'string' || !entry.title.trim()) fail('Invalid indexable metadata route: ' + route);
  }
  return {format:1,sourceEpoch,manifestSha256:sha(manifestBytes),routes};
}

function readFile(root, relative) {
  const file = path.resolve(root, relative);
  if (!file.startsWith(root + path.sep)) fail('Path escaped artifact: ' + relative);
  const stat = fs.lstatSync(file, {throwIfNoEntry:false});
  if (!stat?.isFile() || stat.isSymbolicLink() || !fs.realpathSync(file).startsWith(root + path.sep)) fail('Missing or unsafe artifact: ' + relative);
  return fs.readFileSync(file);
}

export function readInventory(rootDir) {
  const root = fs.realpathSync(rootDir);
  const file = path.join(root, INVENTORY_FILE);
  if (!fs.lstatSync(file, {throwIfNoEntry:false})) return null;
  const inventory = JSON.parse(readFile(root, INVENTORY_FILE).toString());
  const actual = makeInventory(readFile(root, 'seo-metadata-manifest.json'), inventory?.sourceEpoch);
  if (!object(inventory) || inventory.format !== 1 || Object.keys(inventory).length !== 4 ||
      inventory.manifestSha256 !== actual.manifestSha256 || JSON.stringify(inventory.routes) !== JSON.stringify(actual.routes)) fail('Governed manifest inventory mismatch');
  return actual;
}

function htmlHead(root, file) {
  const html = readFile(root,file).toString('utf8');
  const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1];
  if (!head) fail('Missing HTML head: ' + file);
  return {html,head};
}

function checkHead(root, file, route, indexable) {
  const {html,head} = htmlHead(root,file);
  const canonicals = [...head.matchAll(/<link\s+rel="canonical"\s+href="([^"]+)"[^>]*>/gi)];
  const robots = [...head.matchAll(/<meta\s+name="robots"\s+content="([^"]+)"[^>]*>/gi)];
  if (canonicals.length !== 1 || canonicals[0][1] !== ORIGIN+route) fail('Canonical mismatch: ' + route);
  if (robots.length !== 1 || (indexable ? robots[0][1] !== 'index, follow' : !/^noindex(?:,\s*(?:follow|nofollow))?$/.test(robots[0][1]))) fail('Robots mismatch: ' + route);
  const semantic=extractSemantic(html,route);
  if(!indexable&&semantic)fail('Nonindexable route contains public semantic content: '+route);
  return html;
}

function exactSet(actual, expected, label) {
  const values = new Set(actual);
  if (values.size !== actual.length || values.size !== expected.size || [...expected].some(value => !values.has(value))) fail(label + ' membership mismatch');
}

export function auditInventory(rootDir, inventory, {requireSitemap=true} = {}) {
  const root = fs.realpathSync(rootDir);
  auditRoutingArtifacts(root);
  const actual = readInventory(root);
  if (!actual || actual.sourceEpoch !== inventory.sourceEpoch || actual.manifestSha256 !== inventory.manifestSha256 || JSON.stringify(actual.routes) !== JSON.stringify(inventory.routes)) fail('Unbound governed inventory');
  const expected = new Map(actual.routes.map(route => [routeFile(route),route]));
  if (expected.size !== actual.routes.length) fail('Artifact file identity collision');
  const allowedNoindex = new Map(NONINDEX_UTILITY_PATHS.map(route => [routeFile(route),route]));
  const found = new Set();
  const stack = [''];
  while (stack.length) {
    const dir = stack.pop();
    for (const entry of fs.readdirSync(path.join(root,dir),{withFileTypes:true})) {
      const relative = path.posix.join(dir,entry.name);
      if (entry.isSymbolicLink()) fail('Artifact symlink: ' + relative);
      if (entry.isDirectory()) {stack.push(relative); continue;}
      if (!entry.isFile() || !/\.html$/i.test(entry.name)) continue;
      const route = expected.get(relative);
      if (route) {
        checkHead(root,relative,route,true);
        found.add(route);
      } else if (allowedNoindex.has(relative)) {
        checkHead(root,relative,allowedNoindex.get(relative),false);
      } else fail('Unexpected HTML outside governed inventory: ' + relative);
    }
  }
  const expectedRoutes = new Set(actual.routes);
  // The sitemap builder is responsible for its one special flat HTML file.
  if (!requireSitemap) expectedRoutes.delete('/sitemap.html');
  if (!requireSitemap) found.delete('/sitemap.html');
  exactSet([...found],expectedRoutes,'Indexable HTML');
  if (requireSitemap) {
    const xml = readFile(root,'sitemap.xml').toString('utf8');
    if (!/<urlset\b[^>]*>/.test(xml) || !/<\/urlset>\s*$/.test(xml)) fail('Invalid sitemap XML');
    exactSet([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(match=>match[1]),new Set(actual.routes.map(route=>ORIGIN+route)),'XML sitemap');
    if (expectedRoutes.has('/sitemap.html')) {
      const html = readFile(root,'sitemap.html').toString('utf8');
      exactSet([...html.matchAll(/<a\s+href="([^"]+)"[^>]*>/g)].map(match=>match[1]),expectedRoutes,'HTML sitemap');
    }
  }
  return actual.routes.length;
}

// Emit only exact old-route locations from reviewed retirement lineage.
// The caller must independently verify the full receipt transition first.
// No server config installation, reload or activation is performed here.
export function renderRetirementLocations(current) {
  if (!Array.isArray(current?.routes) || !Array.isArray(current?.retired)) fail('Incomplete retirement inventory');
  const active = new Map(current.routes.map(row => [row.path,row]));
  const seen = new Set();
  const lines = ['# WAKILISHA governed retirement locations; review before server inclusion.'];
  for (const row of [...current.retired].sort((a,b)=>a.path.localeCompare(b.path))) {
    const route = row.path;
    if (!safePublicRoute(route) || route === '/' || active.has(route) || seen.has(route) || !HEX.test(row.eventSha256 || '')) fail('Unsafe or conflicting retirement route: ' + route);
    seen.add(route);
    let directive;
    if (row.reason === 'redirected') {
      const target = active.get(row.target);
      if (!target || !safePublicRoute(row.target) || target.source !== row.source || target.subjectId !== row.subjectId || row.target === route) fail('Retirement redirect changes public subject: ' + route);
      directive = 'return 308 ' + ORIGIN + row.target + '$is_args$args;';
    } else if (['withdrawn','private','superseded'].includes(row.reason) && !Object.hasOwn(row,'target')) {
      directive = 'return 410;';
    } else fail('Unsupported retirement decision: ' + route);
    for (const variant of [route,route+'/']) lines.push('location = '+variant+' { '+directive+' }');
  }
  return lines.join('\n')+'\n';
}
