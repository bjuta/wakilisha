// Offline historical ownership reconciliation. No source epoch or activation authority.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const HEX=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const fail=m=>{throw Error('[legacy-observation] '+m)};
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const source={wk_article_publication_snapshots:'magazine',registry_artists:'artists',registry_releases:'releases',registry_tracks:'tracks',registry_genres:'genres',registry_labels:'labels',wk_guides:'guides',wk_chart_programs_v2:'charts',public_playlist:'playlists',public_person:'people',public_organization:'organizations',registry_authors:'authors'};
const staticPaths=new Set(['/','/about','/api-docs','/artist-studio','/artists','/briefings','/categories','/charts','/charts/methodology','/contact','/faqs','/genres','/guides','/labels','/magazine','/playlists','/privacy','/releases','/tags','/terms']);
const exceptions={'/player/full':'robots_mismatch','/search':'robots_mismatch','/sitemap.html':'missing_primary_seo_block'};
const extraHtml=new Set(['admin/index.html','admin/settings/index.html','admin/settings/seo/index.html','auth/index.html','preview/index.html','profile/index.html']);
function pinned(bytes,pin){if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>48*1024*1024||typeof pin!=='string'||!HEX.test(pin)||sha(bytes)!==pin)fail('Independent input checksum mismatch');return JSON.parse(bytes.toString('utf8'));}
function sameSet(values,expected){return Array.isArray(values)&&values.length===expected.size&&new Set(values).size===values.length&&values.every(v=>expected.has(v));}
function routePath(p){return typeof p==='string'&&/^\/[a-zA-Z0-9/._-]{0,319}$/.test(p)&&!p.includes('//')&&(p==='/'||!p.endsWith('/'))&&!p.split('/').some(x=>x==='.'||x==='..');}
function uuid(v){return typeof v==='string'&&UUID.test(v);}
export function reconcileLegacyObservation({observationBytes,observationSha256,identityBytes,identitySha256}){
  const o=pinned(observationBytes,observationSha256),b=pinned(identityBytes,identitySha256);
  if(!obj(o)||o.format!==1||o.kind!=='wk-seo-legacy-origin-observation'||o.origin!=='https://wakilisha.africa'||o.sourceEpoch!==null||o.publicationActivationAuthority!==false||Object.hasOwn(o,'surfaces')||!obj(b)||b.format!==1||b.kind!=='legacy-identity-observation'||b.sourceEpoch!==null||b.publicationActivationAuthority!==false||Object.hasOwn(b,'surfaces')||b.databaseIsolation!=='read committed'||b.transport!=='managed-read-only'||typeof b.statementSnapshot!=='string'||!/^\d+:\d+:(?:\d+(?:,\d+)*)?$/.test(b.statementSnapshot))fail('Invalid historical evidence boundary');
  if(!HEX.test(o.manifestSha256||'')||b.manifestSha256!==o.manifestSha256||![o.nginxDumpSha256,o.entryAssetSha256,o.sitemapSha256].every(v=>typeof v==='string'&&HEX.test(v)))fail('Historical manifest or artifact pin mismatch');
  if(!Array.isArray(o.routes)||o.routes.length<1||o.routes.length>6000||!sameSet(o.extraHtml,extraHtml)||o.htmlCount!==o.routes.length+o.extraHtml.length||!Array.isArray(o.manifestOnly)||o.manifestOnly.length||!sameSet(o.sitemapOnly,new Set(Object.keys(exceptions))))fail('Unexpected legacy HTML or sitemap inventory');
  const s=o.sitemapObservation;
  if(!obj(s)||o.legacyRootWithoutSlash!==true||s.uniqueSafePaths!==o.routes.length||s.locElements!==o.routes.length+1||s.urlElements!==s.locElements||s.validLocationOccurrences!==s.locElements||s.candidateInventoryConformant!==false||!Array.isArray(s.invalidLocationSamples)||s.invalidLocationSamples.length||s.aliases?.root_without_slash!==1||Object.keys(s.aliases).length!==1||s.issues?.duplicate_canonical_locations!==1||Object.keys(s.issues).length!==1||!Array.isArray(s.duplicatePaths)||s.duplicatePaths.length!==1||s.duplicatePaths[0]?.path!=='/'||s.duplicatePaths[0]?.count!==2)fail('Unexpected legacy sitemap anomaly');
  if(!Array.isArray(b.articles)||!Array.isArray(b.charts)||b.articles.length>6000||b.charts.length>6000)fail('Missing historical identity bindings');
  const articles=new Map(),charts=new Map(),snapshots=new Set(),revisions=new Set();
  for(const r of b.articles){if(!obj(r)||!routePath(r.path)||!r.path.startsWith('/magazine/')||r.active!==true||r.status!=='publish'||![r.subjectId,r.snapshotId,r.revisionId].every(uuid)||articles.has(r.path)||snapshots.has(r.snapshotId.toLowerCase())||revisions.has(r.revisionId.toLowerCase()))fail('Invalid or duplicate Article binding');articles.set(r.path,r);snapshots.add(r.snapshotId.toLowerCase());revisions.add(r.revisionId.toLowerCase());}
  for(const r of b.charts){if(!obj(r)||!routePath(r.path)||!/^\/charts\/[^/]+\/\d{4}-\d{2}-\d{2}$/.test(r.path)||typeof r.editionId!=='string'||!/^[a-zA-Z0-9_.:-]{1,120}$/.test(r.editionId)||r.subjectId!=='edition:'+r.editionId||typeof r.legacySourceId!=='string'||!/^[a-zA-Z0-9_.:-]{1,120}$/.test(r.legacySourceId)||charts.has(r.path))fail('Invalid dated Chart binding');charts.set(r.path,r);}
  const observed=new Set(),subjects=new Set(),excluded=new Set(),routes=[];
  for(const r of o.routes){
    if(!obj(r)||!routePath(r.path)||observed.has(r.path)||r.sitemapMember!==true||typeof r.htmlSha256!=='string'||!HEX.test(r.htmlSha256)||!Array.isArray(r.issues)||r.subjectId!==null||r.revisionId!==null)fail('Invalid observed route');observed.add(r.path);
    if(Object.hasOwn(exceptions,r.path)){
      if(r.manifestMember!==false||r.issues.length!==1||r.issues[0]!==exceptions[r.path]||r.sourceTable!==null||r.sourceId!==null||(r.path==='/sitemap.html'?r.seoSha256!==null:typeof r.seoSha256!=='string'||!HEX.test(r.seoSha256)))fail('Unexpected sitemap-only route evidence');excluded.add(r.path);continue;
    }
    if(r.manifestMember!==true||r.issues.length||typeof r.seoSha256!=='string'||!HEX.test(r.seoSha256))fail('Unresolved manifest route');
    let surface,subjectId;
    if(r.sourceTable===null&&r.sourceId===null){if(!staticPaths.has(r.path))fail('Unreviewed static path: '+r.path);surface='static';subjectId='route:'+sha(r.path);}
    else{
      if(typeof r.sourceTable!=='string'||!Object.hasOwn(source,r.sourceTable))fail('Unknown observed source');surface=source[r.sourceTable];if(!r.path.startsWith('/'+surface+'/'))fail('Observed source/path mismatch');
      if(r.sourceTable==='wk_article_publication_snapshots'){const a=articles.get(r.path);if(!a||a.snapshotId!==r.sourceId)fail('Article snapshot binding mismatch: '+r.path);subjectId=a.subjectId.toLowerCase();articles.delete(r.path);}
      else if(r.sourceTable==='wk_chart_programs_v2'){if(typeof r.sourceId!=='string'||!/^[a-zA-Z0-9_.:-]{1,120}$/.test(r.sourceId))fail('Invalid legacy Chart source');if(r.path.endsWith('/latest'))subjectId='program:'+r.sourceId;else{const c=charts.get(r.path);if(!c||c.legacySourceId!==r.sourceId)fail('Dated Chart binding mismatch: '+r.path);subjectId=c.subjectId;charts.delete(r.path);}}
      else{if(!uuid(r.sourceId))fail('Invalid observed source UUID');subjectId=r.sourceId.toLowerCase();}
    }
    const key=surface+':'+subjectId;if(subjects.has(key))fail('Duplicate historical subject: '+r.path);subjects.add(key);routes.push({path:r.path,source:surface,subjectId});
  }
  if(articles.size||charts.size||excluded.size!==Object.keys(exceptions).length||!observed.has('/'))fail('Incomplete or unused historical bindings');
  routes.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  return {format:1,kind:'wk-seo-reconciled-legacy-ownership-observation',origin:o.origin,observationSha256,identityEvidenceSha256:identitySha256,observedManifestSha256:o.manifestSha256,observedNginxDumpSha256:o.nginxDumpSha256,observedSitemapSha256:o.sitemapSha256,paths:routes.map(r=>r.path),routes,sitemapOnlyExceptions:[...excluded].sort(),articleBindings:b.articles.length,datedChartBindings:b.charts.length,artifactIndexVerified:false,originRetirementsVerified:false,publicationActivationAuthority:false};
}
function main(){
  if(process.argv.length!==6||process.argv[2]!=='--reconcile')fail('Use --reconcile OBSERVATION.json IDENTITY.json OUTPUT.json with independent checksum pins');
  const [observation,identity,output]=process.argv.slice(3);
  if(![observation,identity,output].every(p=>path.isAbsolute(p)&&path.extname(p)==='.json'))fail('Absolute JSON paths required');
  const dir=path.dirname(output);if(fs.realpathSync(dir)!==dir||(fs.statSync(dir).mode&0o077))fail('Private output directory required (0700)');
  const read=p=>{const s=fs.lstatSync(p);if(!s.isFile()||s.isSymbolicLink()||s.size>48*1024*1024||fs.realpathSync(p)!==p)fail('Unsafe historical input');return fs.readFileSync(p);};
  const result=reconcileLegacyObservation({observationBytes:read(observation),identityBytes:read(identity),observationSha256:process.env.WAKILISHA_LEGACY_OBSERVATION_SHA256,identitySha256:process.env.WAKILISHA_LEGACY_IDENTITY_SHA256});
  const bytes=JSON.stringify(result,null,2)+'\n';fs.writeFileSync(output,bytes,{flag:'wx',mode:0o600});console.log('LEGACY_OBSERVED_OWNERSHIP_ROUTES='+result.routes.length);console.log('LEGACY_ARTICLE_BINDINGS='+result.articleBindings);console.log('LEGACY_DATED_CHART_BINDINGS='+result.datedChartBindings);console.log('LEGACY_OWNERSHIP_OBSERVATION_SHA256='+sha(bytes));console.log('PUBLICATION_ACTIVATION_AUTHORITY=NONE');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{main();}catch(e){console.error(e.message);process.exitCode=1;}}
