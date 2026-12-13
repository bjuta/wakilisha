// Pure lifecycle planning. No network, mutation, event acquisition or activation.
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const HEX=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const SOURCE={wk_article_publication_snapshots:'magazine',registry_artists:'artists',registry_releases:'releases',registry_tracks:'tracks',registry_genres:'genres',registry_labels:'labels',wk_guides:'guides',wk_chart_programs_v2:'charts',wk_chart_editions_v2:'charts',public_playlist:'playlists',public_person:'people',public_organization:'organizations',registry_authors:'authors'};
const PREFIX={magazine:'/magazine/',artists:'/artists/',releases:'/releases/',tracks:'/tracks/',genres:'/genres/',labels:'/labels/',guides:'/guides/',charts:'/charts/',playlists:'/playlists/',people:'/people/',organizations:'/organizations/',authors:'/authors/'};
const sha=v=>crypto.createHash('sha256').update(v).digest('hex');
const obj=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const fail=m=>{throw Error('[seo-lifecycle] '+m)};
const key=r=>r.source+':'+r.subjectId;
function stable(v){if(Array.isArray(v))return '['+v.map(stable).join(',')+']';if(obj(v))return '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+stable(v[k])).join(',')+'}';if(v===null||['string','boolean','number'].includes(typeof v)&&!(typeof v==='number'&&!Number.isFinite(v)))return JSON.stringify(v);fail('Invalid canonical receipt value');}
function validPath(p){return typeof p==='string'&&/^\/[a-zA-Z0-9/._-]{0,319}$/.test(p)&&!p.includes('//')&&(p==='/'||!p.endsWith('/'))&&!p.split('/').some(x=>x==='.'||x==='..')&&!/^\/(?:admin|auth|settings|preview|following|messages|profile|start)(?:\/|$)/.test(p);}
function requirePath(p){if(!validPath(p))fail('Unsafe public route: '+p);}
function requireHash(v){if(typeof v!=='string'||!HEX.test(v))fail('Missing or invalid evidence checksum');}
function owners(metadata){
  if(!obj(metadata)||Object.keys(metadata).length<1||Object.keys(metadata).length>6000)fail('Incomplete route metadata');
  const rows=[],seen=new Set();
  for(const [path,entry] of Object.entries(metadata)){
    requirePath(path);if(!obj(entry)||typeof entry.title!=='string'||!entry.title.trim()||entry.robots!=='index, follow')fail('Nonindexable or incomplete metadata: '+path);
    let source,subjectId;
    if(!entry.sourceTable&&!entry.sourceId){source='static';subjectId='route:'+sha(path);}
    else{
      source=SOURCE[entry.sourceTable];if(!source||!path.startsWith(PREFIX[source]))fail('Unknown or inconsistent source: '+path);
      const id=entry.sourceId;
      if(entry.sourceTable==='wk_chart_programs_v2'||entry.sourceTable==='wk_chart_editions_v2'){
        if(typeof id!=='string'||!/^[a-zA-Z0-9_.:-]{1,120}$/.test(id))fail('Invalid Chart identity: '+path);
        // Latest is a programme landing, not the dated edition subject.
        if(entry.sourceTable==='wk_chart_programs_v2'&&!path.endsWith('/latest'))fail('Legacy Chart ownership requires explicit reconciliation: '+path);
        subjectId=(entry.sourceTable==='wk_chart_programs_v2'?'program:':'edition:')+id;
      }else{
        if(typeof id!=='string'||!UUID.test(id))fail('Invalid source UUID: '+path);
        if(source==='magazine'){
          // sourceId identifies the immutable publication snapshot, never the Article.
          if(typeof entry.subjectId!=='string'||!UUID.test(entry.subjectId)||typeof entry.revisionId!=='string'||!UUID.test(entry.revisionId))fail('Missing immutable Article identity binding: '+path);
          subjectId=entry.subjectId.toLowerCase();
        }else subjectId=id.toLowerCase();
      }
    }
    const row={path,source,subjectId,revision:sha(stable(entry))};
    if(seen.has(key(row)))fail('Multiple canonical paths for subject: '+path);
    seen.add(key(row));rows.push(row);
  }
  return rows.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
}
// An event envelope is independently sealed by the acquisition/review step.
// This function does NOT establish that an operator-supplied event is true.
// No status, alias, disappearance or same-slug guess generates an event here.
function planLifecycle({accepted,current,sourceEpoch,eventEnvelope,eventEnvelopeSha256}){
  requireHash(accepted?.sourceEpoch);
  return planTransition({accepted,current,sourceEpoch,eventEnvelope,eventEnvelopeSha256});
}
function planTransition({accepted,current,sourceEpoch,eventEnvelope,eventEnvelopeSha256,legacyBaselineSha256}){
  requireHash(sourceEpoch);if(!obj(accepted)||!Array.isArray(accepted.routes)||!Array.isArray(accepted.retired))fail('Accepted route authority required');
  const legacy=legacyBaselineSha256!==undefined;
  if(!Array.isArray(current)||current.length>6000||accepted.routes.length>6000||accepted.retired.length>6000)fail('Invalid route inventory');
  const prior=new Map(),next=new Map(),bySubject=new Map(),retired=new Map(),events=new Map();
  const checkRow=r=>{if(!obj(r)||typeof r.source!=='string'||typeof r.subjectId!=='string'||!r.subjectId)fail('Invalid route ownership');requirePath(r.path);};
  for(const r of accepted.routes){checkRow(r);if(!legacy)requireHash(r.revision);if(prior.has(r.path))fail('Duplicate accepted path');prior.set(r.path,r);}
  for(const r of current){checkRow(r);requireHash(r.revision);if(next.has(r.path)||bySubject.has(key(r)))fail('Duplicate current route or subject');next.set(r.path,r);bySubject.set(key(r),r);}
  for(const r of accepted.retired){checkRow(r);requireHash(r.eventSha256);if(prior.has(r.path)||retired.has(r.path)||next.has(r.path))fail('Retired path resurrection or collision: '+r.path);retired.set(r.path,{...r});}
  if(eventEnvelope!==undefined){
    requireHash(eventEnvelopeSha256);if(sha(stable(eventEnvelope))!==eventEnvelopeSha256)fail('Retirement envelope checksum mismatch');
    if(!obj(eventEnvelope)||eventEnvelope.format!==1||eventEnvelope.sourceEpoch!==sourceEpoch||(legacy?(eventEnvelope.legacyBaselineSha256!==legacyBaselineSha256||Object.hasOwn(eventEnvelope,'acceptedSourceEpoch')):(eventEnvelope.acceptedSourceEpoch!==accepted.sourceEpoch||Object.hasOwn(eventEnvelope,'legacyBaselineSha256')))||!Array.isArray(eventEnvelope.events)||eventEnvelope.events.length>6000)fail('Retirement envelope epoch or shape mismatch');
    for(const e of eventEnvelope.events){checkRow(e);requireHash(e.eventSha256);if(!['withdrawn','private','superseded','redirected'].includes(e.reason)||events.has(e.path))fail('Ambiguous retirement event: '+e.path);if(e.reason==='redirected')requirePath(e.target);else if(Object.hasOwn(e,'target'))fail('Unexpected retirement target');events.set(e.path,e);}
  }else if(eventEnvelopeSha256!==undefined)fail('Retirement envelope missing');
  const changes=[],unresolved=[];
  for(const [path,old] of prior){
    const now=next.get(path);
    if(now){if(key(now)!==key(old))fail('Canonical path reused for a different subject: '+path);if(!legacy&&now.revision!==old.revision)changes.push({path,kind:'correction'});continue;}
    const e=events.get(path),target=bySubject.get(key(old));
    if(!e){unresolved.push({path,source:old.source,subjectId:old.subjectId,candidateTarget:target?.path??null});continue;}
    if(key(e)!==key(old))fail('Retirement event subject mismatch: '+path);
    if(e.reason==='redirected'){if(!target||target.path!==e.target||target.path===path)fail('Redirect target must be the exact current same-subject route: '+path);}
    else if(target)fail('Nonredirect retirement still has an active subject: '+path);
    const record={path,source:old.source,subjectId:old.subjectId,reason:e.reason,eventSha256:e.eventSha256};if(e.reason==='redirected')record.target=e.target;
    retired.set(path,record);events.delete(path);changes.push({path,kind:e.reason});
  }
  if(events.size)fail('Unused or conflicting retirement authority: '+[...events.keys()][0]);
  for(const [path,r] of next)if(!prior.has(path))changes.push({path,kind:'publication'});
  // Existing redirects must remain coherent. No silent retarget/republish.
  for(const r of retired.values()){
    if(r.reason==='redirected'&&(!next.has(r.target)||key(next.get(r.target))!==key(r)))fail('Historical redirect target changed; explicit history policy required: '+r.path);
    if(['private','withdrawn'].includes(r.reason)&&bySubject.has(key(r)))fail('Retired nonpublic subject became active; explicit republication policy required: '+r.path);
  }
  if(!legacy&&(changes.length||unresolved.length)&&sourceEpoch===accepted.sourceEpoch)fail('Lifecycle changed inside one source epoch');
  return {complete:unresolved.length===0,changes,unresolved,retired:[...retired.values()].sort((a,b)=>a.path.localeCompare(b.path)),publicationActivationAuthority:false};
}
// A normalized first-adoption baseline is NOT a governed source receipt.
// The operator adapter must independently verify the actual artifact, origin
// observation, complete indexable inventory, identity bindings and existing
// retirement evidence before constructing and pinning this envelope.
// This pure planner cannot authenticate those external observations.
function planLegacyAdoption({legacy,legacySha256,current,sourceEpoch,eventEnvelope,eventEnvelopeSha256}){
  requireHash(legacySha256);
  if(!obj(legacy)||legacy.format!==1||legacy.kind!=='wakilisha-normalized-legacy-adoption-baseline'||legacy.origin!=='https://wakilisha.africa'||Object.hasOwn(legacy,'sourceEpoch')||Object.hasOwn(legacy,'surfaces'))fail('Legacy observation is not a governed epoch');
  if(sha(stable(legacy))!==legacySha256)fail('Legacy baseline checksum mismatch');
  for(const field of ['observationSha256','manifestSha256','artifactIndexSha256','identityEvidenceSha256','originRetirementEvidenceSha256'])requireHash(legacy[field]);
  if(!Array.isArray(legacy.paths)||!legacy.paths.length||legacy.paths.length>6000||!Array.isArray(legacy.routes)||legacy.routes.length!==legacy.paths.length||!Array.isArray(legacy.retired)||legacy.retired.length>6000||!Array.isArray(current)||!current.length||current.length>6000)fail('Incomplete legacy inventory or current route authority');
  const sources=new Set(['static','briefings','taxonomy',...Object.values(SOURCE)]);
  function checkOwner(r){
    if(!obj(r)||!sources.has(r.source)||typeof r.subjectId!=='string'||!/^[a-zA-Z0-9_:.-]{1,160}$/.test(r.subjectId))fail('Unbound legacy route identity');
    requirePath(r.path);
    if(r.source==='static'&&r.subjectId!=='route:'+sha(r.path))fail('Invalid static route identity');
    if(PREFIX[r.source]&&!r.path.startsWith(PREFIX[r.source]))fail('Route source prefix mismatch');
    if(r.source==='charts'&&(!/^(program|edition):[a-zA-Z0-9_.:-]{1,120}$/.test(r.subjectId)||(r.path.endsWith('/latest')!==r.subjectId.startsWith('program:'))))fail('Unreconciled Chart ownership');
    if(r.source==='magazine'&&!UUID.test(r.subjectId))fail('Unreconciled Article ownership');
  }
  const paths=new Set(),bound=new Set(),subjects=new Set();
  for(const p of legacy.paths){requirePath(p);if(paths.has(p))fail('Duplicate legacy observed path');paths.add(p);}
  for(const row of legacy.routes){
    checkOwner(row);
    if(!paths.has(row.path)||bound.has(row.path)||subjects.has(key(row)))fail('Incomplete or conflicting legacy identity binding');
    bound.add(row.path);subjects.add(key(row));
  }
  for(const row of current)checkOwner(row);
  for(const row of legacy.retired){
    checkOwner(row);requireHash(row.eventSha256);
    if(!['withdrawn','private','superseded','redirected'].includes(row.reason))fail('Invalid legacy retirement reason');
    if(row.reason==='redirected'){requirePath(row.target);if(row.target===row.path)fail('Legacy self redirect');}
    else if(Object.hasOwn(row,'target'))fail('Unexpected legacy retirement target');
  }
  const result=planTransition({accepted:legacy,current,sourceEpoch,eventEnvelope,eventEnvelopeSha256,legacyBaselineSha256:legacySha256});
  return {...result,kind:'wakilisha-legacy-adoption-plan',legacyBaselineSha256:legacySha256,sourceEpoch};
}
export {owners,planLifecycle,planLegacyAdoption,stable,sha};

// Artifact binding is deliberately separate from event acquisition and origin activation.
// The caller must pin the already validated projection and separately captured source scan.
async function composeCandidateReceipt({projection,scan,scanSha256,artifactDir,retired=[]}){
  const fs=await import('node:fs');const path=await import('node:path');
  const {SURFACES,verifyReceipt,extractSeo,auditArtifact}=await import('./verify-governed-publication.mjs');
  const {routeFile}=await import('./governed-artifact-inventory.mjs');
  const {verifyManagedScan}=await import('./collect-governed-managed-sql.mjs');
  const {assertPublicationFresh}=await import('./governed-publication-evidence.mjs');
  if(projection?.format!==2||projection.complete!==true||projection.publicationActivationAuthority!==false||projection.sourceScanSha256!==scanSha256||projection.sourceEpoch!==scan?.sourceEpoch||projection.capturedAt!==scan.capturedAt)fail('Unbound projection and managed source scan');
  requireHash(scanSha256);if(sha(JSON.stringify(scan,null,2)+"\n")!==scanSha256)fail('Managed source scan bytes differ from pin');verifyManagedScan(scan);assertPublicationFresh(projection.sourceEvidenceValidUntil);
  const root=fs.realpathSync(artifactDir);
  function read(relative){const target=path.resolve(root,relative);const st=fs.lstatSync(target);if(!target.startsWith(root+path.sep)||!st.isFile()||st.isSymbolicLink()||fs.realpathSync(target)!==target)fail('Unsafe artifact path: '+relative);return fs.readFileSync(target);}
  const manifest=read('seo-metadata-manifest.json');
  if(stable(JSON.parse(manifest.toString('utf8')))!==stable(projection.metadata))fail('Artifact metadata differs from approved projection');
  const surfaces=Object.fromEntries(SURFACES.map(source=>{const r=scan.surfaces[source];if(!r)fail('Missing managed surface: '+source);return [source,{complete:true,sourceEpoch:scan.sourceEpoch,rowCount:r.rowCount,digest:r.digest}];}));
  const routes=owners(projection.metadata).map(r=>({...r,seoSha256:extractSeo(read(routeFile(r.path)).toString('utf8'),r.path)}));
  const receipt={format:1,origin:'https://wakilisha.africa',complete:true,sourceEpoch:projection.sourceEpoch,capturedAt:projection.capturedAt,sourceEvidenceValidUntil:projection.sourceEvidenceValidUntil,manifestSha256:sha(manifest),surfaces,routes,retired,publicationActivationAuthority:false};
  if(projection.lifecycle?.kind==='wakilisha-legacy-adoption-plan'){
    requireHash(projection.lifecycle.legacyBaselineSha256);
    if(projection.lifecycle.complete!==true||projection.lifecycle.sourceEpoch!==receipt.sourceEpoch||stable(retired)!==stable(projection.lifecycle.retired))fail('Unbound legacy adoption candidate');
    receipt.legacyBaselineSha256=projection.lifecycle.legacyBaselineSha256;
  }
  verifyReceipt(receipt,'candidate');auditArtifact(root,receipt,{requireInventory:true});return receipt;
}
export {composeCandidateReceipt};

async function main(){
  const fs=await import('node:fs');
  const {readGovernedOfflineProjection}=await import('./prerender-metadata.mjs');
  if(process.argv.length!==6||process.argv[2]!=='--compose-candidate-receipt')fail('Use --compose-candidate-receipt SECOND_SCAN ARTIFACT_DIR OUTPUT.json with approved offline projection pins');
  const [scanFile,artifactDir,output]=process.argv.slice(3);
  if(![scanFile,artifactDir,output].every(x=>path.isAbsolute(x))||path.extname(output)!=='.json')fail('Absolute evidence and artifact paths required');
  const root=fs.realpathSync(artifactDir),outDir=fs.realpathSync(path.dirname(output));
  if(outDir===root||outDir.startsWith(root+path.sep))fail('Receipt output must be private and outside public artifact');
  const pin=process.env.WAKILISHA_APPROVED_SOURCE_SCAN_SHA256;requireHash(pin);
  const st=fs.lstatSync(scanFile);if(!st.isFile()||st.isSymbolicLink()||st.size>1024*1024)fail('Unsafe source scan');
  const bytes=fs.readFileSync(scanFile);if(sha(bytes)!==pin)fail('Independent source scan pin mismatch');
  const projection=readGovernedOfflineProjection();
  if(projection.lifecycle&&projection.lifecycle.complete!==true)fail('Incomplete lifecycle plan');
  const receipt=await composeCandidateReceipt({projection,scan:JSON.parse(bytes),scanSha256:pin,artifactDir,retired:projection.lifecycle?.retired??[]});
  const result=JSON.stringify(receipt,null,2)+'\n';fs.writeFileSync(output,result,{flag:'wx',mode:0o600});
  console.log('CANDIDATE_PUBLICATION_RECEIPT_SHA256='+sha(result));
  console.log('CANDIDATE_PUBLICATION_RECEIPT_ROUTES='+receipt.routes.length);
  console.log('PUBLICATION_ACTIVATION_AUTHORITY=NONE');
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(err=>{console.error(err instanceof Error?err.message:String(err));process.exitCode=1;});
