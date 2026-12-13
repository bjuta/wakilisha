// Read the independently sealed historical bundle, not an accepted source receipt.
import fs from 'node:fs';
import path from 'node:path';
import {stable,sha} from './governed-publication-lifecycle.mjs';
const HEX=/^[a-f0-9]{64}$/;
const fail=m=>{throw Error('[legacy-adoption-input] '+m)};
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function pinned(bytes,pin,label){
  if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>48*1024*1024||typeof pin!=='string'||!HEX.test(pin)||sha(bytes)!==pin)fail(label+' checksum mismatch');
  return JSON.parse(bytes.toString('utf8'));
}
function read(p){const s=fs.lstatSync(p);if(!path.isAbsolute(p)||!s.isFile()||s.isSymbolicLink()||fs.realpathSync(p)!==p||s.size>48*1024*1024)fail('Unsafe evidence input');return fs.readFileSync(p);}
export function verifyLegacyAdoptionInputs({baselineBytes,legacySha256,manifestBytes,manifestSha256,indexBytes,redirectBytes}){
  const legacy=pinned(baselineBytes,legacySha256,'Legacy baseline');
  if(!obj(legacy)||legacy.format!==1||legacy.kind!=='wakilisha-normalized-legacy-adoption-baseline'||legacy.origin!=='https://wakilisha.africa'||legacy.publicationActivationAuthority!==false||Object.hasOwn(legacy,'sourceEpoch')||Object.hasOwn(legacy,'surfaces')||sha(stable(legacy))!==legacySha256||legacy.manifestSha256!==manifestSha256)fail('Invalid legacy baseline boundary');
  const acceptedManifest=pinned(manifestBytes,manifestSha256,'Historical manifest');
  const index=pinned(indexBytes,legacy.artifactIndexSha256,'Historical artifact index');
  const redirects=pinned(redirectBytes,legacy.originRetirementEvidenceSha256,'Historical redirect evidence');
  if(!obj(index)||index.format!==1||index.kind!=='wk-seo-observed-legacy-artifact-index'||index.publicationActivationAuthority!==false||!obj(index.files)||!HEX.test(index.originContinuitySha256||'')||!obj(redirects)||redirects.format!==1||redirects.kind!=='wk-seo-historical-numbered-track-redirect-evidence'||redirects.publicationActivationAuthority!==false||redirects.manifestSha256!==manifestSha256||!Array.isArray(redirects.events))fail('Invalid historical evidence contract');
  if(!obj(acceptedManifest)||!Array.isArray(legacy.paths)||!Array.isArray(legacy.routes)||!Array.isArray(legacy.retired)||legacy.paths.length<1||legacy.paths.length>6000||legacy.routes.length!==legacy.paths.length||legacy.retired.length>6000||stable([...legacy.paths].sort())!==stable(Object.keys(acceptedManifest).sort()))fail('Historical manifest membership mismatch');
  const file=index.files['seo-metadata-manifest.json'];
  if(file?.sha256!==manifestSha256||file.size!==manifestBytes.length)fail('Manifest not bound to observed artifact index');
  const owners=new Map(legacy.routes.map(r=>[r.path,r]));
  if(owners.size!==legacy.routes.length||legacy.paths.some(p=>!owners.has(p)))fail('Historical route ownership mismatch');
  for(const p of legacy.paths){
    if(typeof p!=='string'||!/^\/[a-zA-Z0-9/._-]{0,319}$/.test(p)||p.includes('//')||(p!=='/'&&p.endsWith('/'))||p.split('/').some(x=>x==='.'||x==='..'))fail('Unsafe historical route');
    const relative=p==='/'?'index.html':p.slice(1)+'/index.html';const f=index.files[relative];
    if(!obj(f)||!HEX.test(f.sha256||'')||!Number.isSafeInteger(f.size)||f.size<=0)fail('Historical route missing observed artifact: '+p);
  }
  const expected=new Map();
  for(const event of redirects.events){
    const {path:p,target,source,subjectId,reason}=event;
    if(expected.has(p)||owners.has(p)||!owners.has(target)||source!=='tracks'||reason!=='redirected'||owners.get(target).source!==source||owners.get(target).subjectId!==subjectId||event.historicalMigrationSha256!==redirects.historicalMigrationSha256||event.historicalTriplesSha256!==redirects.historicalTriplesSha256)fail('Unbound historical redirect: '+p);
    expected.set(p,{path:p,target,source,subjectId,reason,eventSha256:sha(stable(event))});
  }
  if(expected.size!==legacy.retired.length||legacy.retired.some(r=>!expected.has(r.path)||stable(expected.get(r.path))!==stable(r))||new Set(legacy.retired.map(r=>r.path)).size!==expected.size)fail('Historical retirement evidence differs from baseline');
  return {legacy,legacySha256,acceptedManifest};
}
export function readLegacyAdoptionInputs(baselineFile,manifestFile,legacySha256,manifestSha256){
  const dir=path.dirname(baselineFile);
  return verifyLegacyAdoptionInputs({baselineBytes:read(baselineFile),legacySha256,manifestBytes:read(manifestFile),manifestSha256,indexBytes:read(path.join(dir,'legacy-artifact-index.json')),redirectBytes:read(path.join(dir,'legacy-redirect-evidence.json'))});
}
export function readLegacyAdoptionEvents(eventFile,pin){
  if(eventFile===undefined){if(pin!==undefined)fail('Retirement evidence file required');return {};}
  const eventEnvelope=pinned(read(eventFile),pin,'Retirement evidence');
  return {eventEnvelope,eventEnvelopeSha256:sha(stable(eventEnvelope))};
}
