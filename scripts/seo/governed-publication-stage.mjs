#!/usr/bin/env node
// Bounded, out-of-band publication staging. Does not activate the origin.
// Only the source collector gets the existing authenticated managed CLI path.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {owners,planLifecycle,planLegacyAdoption,stable,sha} from './governed-publication-lifecycle.mjs';
import {readLegacyAdoptionInputs,readLegacyAdoptionEvents} from './governed-legacy-adoption-input.mjs';
import {verifyReceipt} from './verify-governed-publication.mjs';
import {assertFreshGovernedViteShell,readGovernedOfflineProjection} from './prerender-metadata.mjs';
import {assembleManagedProjection} from './assemble-governed-publication-projection.mjs';
import {validateReplay,verifyProjectionBinding} from './collect-governed-managed-sql.mjs';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const HEX=/^[a-f0-9]{64}$/;
const fail=m=>{throw new Error('[seo-stage] '+m)};
const hash=b=>crypto.createHash('sha256').update(b).digest('hex');
function regular(p,limit=48*1024*1024){const s=fs.lstatSync(p);if(!path.isAbsolute(p)||!s.isFile()||s.isSymbolicLink()||fs.realpathSync(p)!==p||s.size>limit)fail('Unsafe evidence input: '+p);return fs.readFileSync(p);}
function pinned(p,pin){if(!HEX.test(pin||''))fail('Independent digest required');const b=regular(p);if(hash(b)!==pin)fail('Evidence digest mismatch');return JSON.parse(b);}
function write(p,obj){const b=JSON.stringify(obj,null,2)+'\n';fs.writeFileSync(p,b,{flag:'wx',mode:0o600});return hash(b);}
function treeSeal(root){
  if(!path.isAbsolute(root)||fs.realpathSync(root)!==root||!fs.lstatSync(root).isDirectory())fail('Unsafe shell root');
  const rows=[];let bytes=0;
  function walk(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
    const p=path.join(dir,entry.name);if(entry.isSymbolicLink())fail('Shell symlink');if(entry.isDirectory()){walk(p);continue;}if(!entry.isFile())fail('Special shell file');
    const b=regular(p,128*1024*1024);bytes+=b.length;if(rows.length>=20000||bytes>1024*1024*1024)fail('Shell exceeds budget');rows.push([path.relative(root,p),hash(b)]);
  }}walk(root);return hash(JSON.stringify(rows));
}
function cleanEnv(env){return Object.fromEntries(Object.entries(env).filter(([k])=>['PATH','HOME','LANG','LC_ALL','TZ','TMPDIR','SYSTEMROOT'].includes(k)));}
function stageDecision(accepted,capture,eventEnvelope,legacySha256){
  if(capture?.format!==1||capture.kind!=='wakilisha-governed-public-projection'||capture.publicationActivationAuthority!==false||!capture.article||sha(stable(capture.article.stories))!==capture.articleSha256)fail('Invalid managed capture envelope');
  verifyProjectionBinding(capture);
  const replay=validateReplay(capture.first,capture.second);
  if(capture.validUntil!==replay.validUntil||sha(stable(capture.metadata))!==capture.metadataSha256)fail('Invalid capture seal');
  const input={current:owners(capture.metadata),sourceEpoch:capture.second.sourceEpoch,...(eventEnvelope!==undefined?{eventEnvelope,eventEnvelopeSha256:sha(stable(eventEnvelope))}:{})};
  return legacySha256===undefined?planLifecycle({accepted,...input}):planLegacyAdoption({legacy:accepted,legacySha256,...input});
}
function main(){
  const [mode,state,shell,baselineFile,acceptedFile,eventFile]=process.argv.slice(2);
  if(mode==='--shell-seal'&&process.argv.length===4){console.log(treeSeal(state));return;}
  const firstAdoption=mode==='--stage-legacy';
  if(!['--stage','--stage-legacy'].includes(mode) || ![7,8].includes(process.argv.length))fail('Use --stage|--stage-legacy PRIVATE_STATE FRESH_VITE_SHELL ACCEPTED_METADATA ACCEPTED_RECEIPT_OR_LEGACY_BASELINE [RETIREMENT_EVIDENCE]');
  if(process.env.CI||process.env.GITHUB_ACTIONS)fail('Live stage forbidden in CI');
  if(!path.isAbsolute(state)||fs.realpathSync(state)!==state||!fs.lstatSync(state).isDirectory()||(fs.statSync(state).mode&0o077))fail('Private state directory required (0700)');
  const env=process.env, safe=cleanEnv(env);
  if(state===shell||state.startsWith(shell+path.sep)||shell.startsWith(state+path.sep)||state===ROOT||state.startsWith(ROOT+path.sep)||ROOT.startsWith(state+path.sep))fail('State, shell and repository must be separate');
  if(fs.existsSync(path.join(state,'pending.json'))){console.log('SEO_STAGE=HOLD_PENDING_CANDIDATE');process.exitCode=3;return;}
  if(!HEX.test(env.WAKILISHA_FRESH_SHELL_SHA256||'')||treeSeal(shell)!==env.WAKILISHA_FRESH_SHELL_SHA256)fail('Fresh Vite shell pin mismatch');
  assertFreshGovernedViteShell(shell);
  const legacyInput=firstAdoption?readLegacyAdoptionInputs(acceptedFile,baselineFile,env.WAKILISHA_LEGACY_BASELINE_SHA256,env.WAKILISHA_ACCEPTED_METADATA_SHA256):undefined;
  const baseline=firstAdoption?legacyInput.acceptedManifest:pinned(baselineFile,env.WAKILISHA_ACCEPTED_METADATA_SHA256);
  const accepted=firstAdoption?legacyInput.legacy:pinned(acceptedFile,env.WAKILISHA_ACCEPTED_PUBLICATION_SHA256);
  if(!firstAdoption){
    verifyReceipt(accepted,'accepted');
    const acceptedOwners=owners(baseline),declared=accepted.routes.map(({path,source,subjectId,revision})=>({path,source,subjectId,revision})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
    if(stable(acceptedOwners)!==stable(declared)||hash(regular(baselineFile))!==accepted.manifestSha256)fail('Accepted ownership mismatch');
  }
  const events=firstAdoption?readLegacyAdoptionEvents(eventFile,env.WAKILISHA_RETIREMENT_EVIDENCE_SHA256).eventEnvelope:eventFile?pinned(eventFile,env.WAKILISHA_RETIREMENT_EVIDENCE_SHA256):undefined;
  const lock=path.join(state,'stage.lock');
  try{fs.mkdirSync(lock,{mode:0o700});}catch(e){if(e.code==='EEXIST'){console.log('SEO_STAGE=HOLD_LOCKED');process.exitCode=3;return;}throw e;}
  let run;try{run=fs.mkdtempSync(path.join(state,'candidate-'));fs.chmodSync(run,0o700);}catch(e){fs.rmdirSync(lock);throw e;}
  const blocker=path.join(run,'offline-network.cjs');
  fs.writeFileSync(blocker,`const deny=()=>{throw Error('Offline publication network denied')};global.fetch=deny;for(const [module,names] of [['node:http',['request','get']],['node:https',['request','get']],['node:net',['connect','createConnection']],['node:tls',['connect']],['node:dns',['lookup','resolve','resolve4','resolve6']]]){const m=require(module);for(const n of names)m[n]=deny;}require('node:module').syncBuiltinESMExports();`,{flag:'wx',mode:0o600});
  function step(script,args,childEnv=safe){const name=path.basename(script);const result=spawnSync(process.execPath,['--require',blocker,path.join(ROOT,script),...args],{cwd:run,env:childEnv,timeout:180000,maxBuffer:8*1024*1024,encoding:'utf8'});fs.writeFileSync(path.join(run,name+'.log'),(result.stdout||'')+'\n'+(result.stderr||''),{mode:0o600});if(result.status!==0)fail(name+' failed; private log retained');return result.stdout;}
  try{
    if(fs.existsSync(path.join(state,'pending.json'))){console.log('SEO_STAGE=HOLD_PENDING_CANDIDATE');process.exitCode=3;return;}
    const captureFile=path.join(run,'capture.json');
    const sourceEnv={...safe,WAKILISHA_SEO_MANAGED_CLI:env.WAKILISHA_SEO_MANAGED_CLI};
    // Collector fingerprints files relative to its repository root, not the staging cwd.
    const c=spawnSync(process.execPath,[path.join(ROOT,'scripts/seo/collect-governed-managed-sql.mjs'),'--collect-managed-statement',captureFile],{cwd:ROOT,env:sourceEnv,timeout:180000,maxBuffer:1024*1024,encoding:'utf8'});
    // Never persist child stderr from a credentialed connection.
    if(c.status!==0)fail('Managed capture failed; no activation attempted');
    const match=/^GOVERNED_PUBLIC_PROJECTION_SHA256=([a-f0-9]{64})$/m.exec(c.stdout||'');if(!match)fail('Missing capture pin');
    const capture=pinned(captureFile,match[1]);
    const lifecycle=stageDecision(accepted,capture,events,legacyInput?.legacySha256);
    if(!lifecycle.complete){write(path.join(run,'hold.json'),{reason:'unresolved_retirements',sourceEpoch:capture.second.sourceEpoch,unresolved:lifecycle.unresolved});console.log('SEO_STAGE=HOLD_UNRESOLVED_RETIREMENTS');process.exitCode=3;return;}
    if(!firstAdoption&&capture.second.sourceEpoch===accepted.sourceEpoch){if(lifecycle.changes.length)fail('Changed source inside accepted epoch');write(path.join(run,'result.json'),{result:'unchanged',sourceEpoch:accepted.sourceEpoch});console.log('SEO_STAGE=UNCHANGED');return;}
    const scanFile=path.join(run,'second-scan.json'),scanPin=write(scanFile,capture.second);
    const projection=assembleManagedProjection({capture,acceptedManifest:baseline,secondSha:scanPin,...(firstAdoption?{legacyAdoption:legacyInput}:{acceptedReceipt:accepted}),eventEnvelope:events,eventEnvelopeSha256:events!==undefined?sha(stable(events)):undefined});
    const projectionFile=path.join(run,'projection.json'),projectionPin=write(projectionFile,projection);
    const offline={...safe,WAKILISHA_GOVERNED_SEO_PROJECTION:projectionFile,WAKILISHA_GOVERNED_SEO_PROJECTION_SHA256:projectionPin,WAKILISHA_APPROVED_SOURCE_EPOCH:projection.sourceEpoch,WAKILISHA_APPROVED_SOURCE_SCAN_SHA256:scanPin};
    readGovernedOfflineProjection(offline);
    fs.cpSync(shell,path.join(run,'dist'),{recursive:true,errorOnExist:true,force:false});
    if(treeSeal(path.join(run,'dist'))!==env.WAKILISHA_FRESH_SHELL_SHA256)fail('Copied shell differs from approved seal');
    for(const script of ['prerender-metadata.mjs','build-public-magazine-fallback.mjs','build-public-sitemap-html.mjs','audit-prerender-output.mjs'])step('scripts/seo/'+script,script==='prerender-metadata.mjs'||script==='build-public-magazine-fallback.mjs'?['--governed-offline']:[],offline);
    const receipt=path.join(run,'candidate-receipt.json');
    step('scripts/seo/governed-publication-lifecycle.mjs',['--compose-candidate-receipt',scanFile,path.join(run,'dist'),receipt],offline);
    const receiptPin=hash(regular(receipt));
    const verification={...safe,WAKILISHA_CURRENT_PUBLICATION_SHA256:receiptPin,...(firstAdoption?{WAKILISHA_LEGACY_BASELINE_SHA256:legacyInput.legacySha256,WAKILISHA_ACCEPTED_METADATA_SHA256:env.WAKILISHA_ACCEPTED_METADATA_SHA256,...(eventFile?{WAKILISHA_RETIREMENT_EVIDENCE_SHA256:env.WAKILISHA_RETIREMENT_EVIDENCE_SHA256}:{})}:{WAKILISHA_ACCEPTED_PUBLICATION_SHA256:env.WAKILISHA_ACCEPTED_PUBLICATION_SHA256})};
    const verifyArgs=firstAdoption?['--emit-legacy-origin-retirements',acceptedFile,baselineFile,receipt,path.join(run,'dist'),path.join(run,'retirements.conf'),...(eventFile?[eventFile]:[])]:['--emit-origin-retirements',acceptedFile,receipt,path.join(run,'dist'),path.join(run,'retirements.conf')];
    step('scripts/seo/verify-governed-publication.mjs',verifyArgs,verification);
    const resultPin=write(path.join(run,'result.json'),{result:'staged',...(firstAdoption?{legacyBaselineSha256:legacyInput.legacySha256}:{}),sourceEpoch:projection.sourceEpoch,projectionPin,scanPin,receiptPin,artifactSha256:treeSeal(path.join(run,'dist')),retirementsSha256:hash(regular(path.join(run,'retirements.conf'))),publicationActivationAuthority:false});
    write(path.join(state,'pending.json'),{candidate:run,resultPin,sourceEpoch:projection.sourceEpoch,validUntil:projection.sourceEvidenceValidUntil});
    console.log('SEO_STAGE=STAGED');console.log('PUBLICATION_ACTIVATION_AUTHORITY=NONE');
  }finally{console.log('STAGE_EVIDENCE_DIR='+run);fs.rmdirSync(lock);}
}
export {treeSeal,cleanEnv,stageDecision};
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){try{main();}catch(e){console.error(e.message);process.exitCode=1;}}
