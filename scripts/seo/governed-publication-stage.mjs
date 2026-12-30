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
import {verifyReceipt,differences} from './verify-governed-publication.mjs';
import {stageReview} from './governed-presentation-review.mjs';
import {auditRoutingArtifacts} from './governed-origin-routing.mjs';
import {assertFreshGovernedViteShell,readGovernedOfflineProjection} from './prerender-metadata.mjs';
import {assembleManagedProjection} from './assemble-governed-publication-projection.mjs';
import {validateReplay,verifyProjectionBinding,verifyManagedScan,managedStatementSql,verifyStatementProjection,cliRows} from './collect-governed-managed-sql.mjs';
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
// Missing routes are investigated against positive domain state in the same
// independently authenticated statement as the complete public projection.
// A missing row, a pending working revision, or an unresolved identity is not
// a withdrawal. No per-route request fan-out and no write credentials.
const RETIREMENT_LIMIT=100;
const RETIREMENT_SOURCES=new Set(['artists','releases','tracks','genres','labels','guides','authors','magazine','playlists','people','organizations','charts','static','briefings','taxonomy']);
function retirementRequests(accepted,metadata){
  const current=owners(metadata),active=new Set(current.map(x=>x.path)),subjects=new Map(current.map(x=>[x.source+':'+x.subjectId,x.path]));
  const requests=accepted.routes.filter(x=>!active.has(x.path)).map(x=>({path:x.path,source:x.source,subjectId:x.subjectId,target:subjects.get(x.source+':'+x.subjectId)??null}));
  if(requests.length>RETIREMENT_LIMIT)fail('Retirement acquisition exceeds reviewed batch budget');
  for(const x of requests){if(!RETIREMENT_SOURCES.has(x.source)||!/^\/[a-zA-Z0-9/._-]{0,319}$/.test(x.path)||x.target!==null&&!/^\/[a-zA-Z0-9/._-]{0,319}$/.test(x.target)||typeof x.subjectId!=='string'||! /^[a-zA-Z0-9_.:-]{1,160}$/.test(x.subjectId))fail('Invalid retirement request');}
  return requests;
}
function retirementFactsSql(requests){
  if(!Array.isArray(requests)||requests.length<1||requests.length>RETIREMENT_LIMIT)fail('Invalid retirement query budget');
  // Only a fixed set of reviewed relations and narrow non-sensitive columns.
  // Quote the JSON literal as SQL data, not interpolated identifiers or filters.
  const literal="'"+JSON.stringify(requests).replaceAll("'","''")+"'::jsonb";
  const registry=[['artists','registry_artists'],['releases','registry_releases'],['tracks','registry_tracks'],['genres','registry_genres'],['labels','registry_labels'],['guides','guides'],['authors','registry_authors']];
  const music=registry.map(([source,table])=>{
    const status=source==='authors'?"'present'":"r.status::text";
    let changed='r.updated_at';
    // The canonical music route depends on Artist-scoped credits as well as slug.
    if(source==='tracks'||source==='releases'){
      const singular=source==='tracks'?'track':'release';
      changed=`greatest(r.updated_at,(select max(c.updated_at) from public.registry_${singular}_artists c where c.${singular}_id=r.id),(select max(a.updated_at) from public.registry_${singular}_artists c join public.registry_artists a on a.id=c.artist_id where c.${singular}_id=r.id and c.status='active'))`;
    }
    return `select q.path,q.source,q.subject_id,jsonb_build_object('identity',r.id::text,'state',${status},'slug',r.slug,'changedAt',${changed},'authority','public.${table}') fact from requested q join public.${table} r on r.id=case when q.subject_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then q.subject_id::uuid end where q.source='${source}'`;
  });
  const editorial=`select q.path,q.source,q.subject_id,jsonb_build_object('identity',q.subject_id,'resourceId',r.id::text,'state',r.lifecycle_state::text,'visibility',r.visibility::text,'changedAt',r.updated_at,'authority','editorial.resources','alias',(select jsonb_build_object('old',a.path,'target',b.path,'retiredAt',a.retired_at,'status',a.redirect_status) from editorial.resource_aliases a join editorial.resource_aliases b on b.id=a.replacement_alias_id and b.resource_id=r.id and b.is_canonical and b.retired_at is null where a.resource_id=r.id and a.path=q.path and not a.is_canonical and a.retired_at is not null order by a.retired_at desc,a.id limit 1),'articleState',ar.wp_status,'activeArticleSnapshots',case when q.source='magazine' then (select count(*) from public.wk_article_publication_snapshots s where s.article_id=ar.id and s.is_active and s.wp_status='publish') else null end) fact
  from requested q join editorial.resources r on (q.source='magazine' and r.resource_kind='article' and exists(select 1 from editorial.article_resources l where l.resource_id=r.id and l.article_id::text=q.subject_id)) or (q.source='playlists' and r.resource_kind='playlist' and (r.id::text=q.subject_id or exists(select 1 from editorial.playlist_resources l where l.resource_id=r.id and l.playlist_id::text=q.subject_id))) or (q.source='people' and r.resource_kind='person' and r.id::text=q.subject_id) or (q.source='organizations' and r.resource_kind='organization' and r.id::text=q.subject_id)
  left join editorial.article_resources al on q.source='magazine' and al.resource_id=r.id left join public.wk_articles ar on ar.id=al.article_id`;
  const charts=[`select q.path,q.source,q.subject_id,jsonb_build_object('identity','program:'||r.id::text,'state','present','slug',r.public_slug,'changedAt',r.updated_at,'authority','public.wk_chart_programs_v2') fact from requested q join public.wk_chart_programs_v2 r on q.subject_id='program:'||r.id::text where q.source='charts'`,`select q.path,q.source,q.subject_id,jsonb_build_object('identity','edition:'||r.id::text,'state',r.status::text,'slug',r.edition_slug,'changedAt',r.updated_at,'authority','public.wk_chart_editions_v2') fact from requested q join public.wk_chart_editions_v2 r on q.subject_id='edition:'||r.id::text where q.source='charts'`];
  return `WITH requested AS (SELECT x.path,x.source,x."subjectId" subject_id FROM jsonb_to_recordset(${literal}) AS x(path text,source text,"subjectId" text)), facts AS (${[...music,editorial,...charts].join(' UNION ALL ')}) SELECT coalesce(jsonb_agg(jsonb_build_object('path',path,'source',source,'subjectId',subject_id,'fact',fact) ORDER BY path),'[]'::jsonb) evidence FROM (SELECT * FROM facts LIMIT ${RETIREMENT_LIMIT+1}) f`;
}
function retirementBasis(accepted,metadata,proof){
  const requests=retirementRequests(accepted,metadata),byPath=new Map();
  if(!proof||proof.format!==1||proof.kind!=='wakilisha-authoritative-retirement-source'||proof.publicationActivationAuthority!==false||proof.acceptedSourceEpoch!==accepted.sourceEpoch||!HEX.test(proof.sourceEpoch||'')||!HEX.test(proof.acceptedReceiptSha256||'')||!HEX.test(proof.querySha256||'')||!HEX.test(proof.projectionSha256||'')||!Number.isFinite(Date.parse(proof.capturedAt))||!Array.isArray(proof.facts)||proof.facts.length>RETIREMENT_LIMIT)fail('Invalid authoritative retirement source proof');
  if(proof.querySha256!==sha(retirementFactsSql(requests))||sha(stable(proof.observedScan))!==proof.projectionSha256||proof.observedScan.sourceEpoch!==proof.sourceEpoch||proof.observedScan.capturedAt!==proof.capturedAt)fail('Retirement source query or scan differs');
  verifyManagedScan(proof.observedScan);
  if(proof.observedScan.protocol!=='pg-jsonb-row-sha256-v4'||proof.observedScan.statementBinding?.metadataSha256!==sha(stable(metadata)))fail('Retirement proof lacks bound current canonical projection');
  const wanted=new Map(requests.map(r=>[r.path,r]));
  for(const x of proof.facts){const r=wanted.get(x.path);if(!r||r.source!==x.source||r.subjectId!==x.subjectId||!x.fact||x.fact.identity!==r.subjectId||byPath.has(x.path))fail('Ambiguous retirement source identity');byPath.set(x.path,x.fact);}
  const events=[];const unresolved=[];const prior=Date.parse(accepted.capturedAt),now=Date.parse(proof.capturedAt);
  if(!Number.isFinite(prior)||now<prior)fail('Retirement observation predates accepted publication');
  const expected={artists:'public.registry_artists',releases:'public.registry_releases',tracks:'public.registry_tracks',genres:'public.registry_genres',labels:'public.registry_labels',guides:'public.guides',authors:'public.registry_authors',magazine:'editorial.resources',playlists:'editorial.resources',people:'editorial.resources',organizations:'editorial.resources'};
  for(const r of requests){
    const f=byPath.get(r.path),a=r.source==='charts'?(r.subjectId.startsWith('program:')?'public.wk_chart_programs_v2':'public.wk_chart_editions_v2'):expected[r.source];
    let reason;
    if(f&&a&&f.authority===a){
      const changed=Date.parse(f.changedAt),changedSince=Number.isFinite(changed)&&changed>prior&&changed<=now;
      const editorial=a==='editorial.resources',alias=f.alias;
      // An exact same-resource retired alias is positive route-transition authority.
      const exactAlias=editorial&&alias&&alias.old===r.path&&alias.target===r.target&&alias.status===308&&Date.parse(alias.retiredAt)>prior&&Date.parse(alias.retiredAt)<=now;
      const publicState=editorial?f.visibility==='public'&&(r.source==='people'||r.source==='organizations'?f.state==='active':f.state==='published'||f.state==='publish'):['active','published','present'].includes(f.state);
      if(r.target!==null&&publicState&&(exactAlias||changedSince))reason='redirected';
      // No negative inference: an archived or explicitly nonpublic authoritative
      // row newer than the accepted public observation is required. Draft or
      // review status alone is not evidence of a permanent withdrawal.
      if(r.target===null&&changedSince){
        if(editorial){
          if(r.source==='magazine'){if(f.state==='archived'&&f.visibility==='private'&&f.articleState==='trash'&&Number(f.activeArticleSnapshots)===0)reason='withdrawn';}
          else if(f.state==='archived'&&f.visibility!=='public')reason='withdrawn';
          else if(['private','internal'].includes(f.visibility))reason='private';
        }else if(f.state==='archived')reason='withdrawn';
      }
    }
    if(!reason){unresolved.push(r);continue;}
    const row={path:r.path,source:r.source,subjectId:r.subjectId,reason,...(reason==='redirected'?{target:r.target}:{})};
    events.push({...row,eventSha256:sha(stable({authority:proof.kind,acceptedReceiptSha256:proof.acceptedReceiptSha256,sourceEpoch:proof.sourceEpoch,capturedAt:proof.capturedAt,querySha256:proof.querySha256,projectionSha256:proof.projectionSha256,row,fact:f}))});
  }
  return {complete:unresolved.length===0,unresolved,envelope:{format:1,acceptedSourceEpoch:accepted.sourceEpoch,sourceEpoch:proof.sourceEpoch,events,sourceEvidence:proof}};
}
async function acquireRetirements(accepted,acceptedPin,capture,cli,root){
  const requests=retirementRequests(accepted,capture.metadata);if(!requests.length)return undefined;
  if(!cli||!path.isAbsolute(cli)||!fs.statSync(cli).isFile())fail('Approved managed CLI required for retirement acquisition');
  const env={...cleanEnv(process.env),NO_COLOR:'1',SUPABASE_API_MAX_RETRIES:'0'};
  const run=(args,timeout,maxBuffer,help=false)=>{const r=spawnSync(cli,args,{cwd:root,env,encoding:'utf8',timeout,maxBuffer,stdio:['ignore','pipe','pipe']});if(r.status!==0||r.error)fail('Read-only retirement acquisition failed');return (r.stdout||'')+(help?'\n'+(r.stderr||''):'');};
  if(!/(?:^|\s)3\.1\.0(?:\s|$)/.test(run(['--version'],10000,65536,true)))fail('Unexpected managed CLI version');
  const help=run(['db','query','--help'],10000,262144,true);if(!['--read-only','--remote','--output-format'].every(f=>help.includes(f)))fail('Managed CLI missing read-only mode');
  const factsSql=retirementFactsSql(requests),sql=`WITH full_projection AS MATERIALIZED (${managedStatementSql().trim().replace(/;$/,'')}), retirement_facts AS MATERIALIZED (${factsSql}) SELECT jsonb_build_object('projection',full_projection.evidence,'facts',retirement_facts.evidence) AS evidence FROM full_projection CROSS JOIN retirement_facts;`;
  const rows=cliRows(run(['db','query',sql,'--read-only','--remote=pgzizndxdyhqmtyywjmt','--output-format','json'],120000,24*1024*1024));
  let raw=rows[0].evidence;if(typeof raw==='string')raw=JSON.parse(raw);
  if(!raw||Object.keys(raw).sort().join(',')!=='facts,projection')fail('Invalid retirement acquisition result');
  const observed=await verifyStatementProjection([{evidence:raw.projection}],root);
  validateReplay(capture.second,observed.evidence);
  if(observed.metadataSha256!==capture.metadataSha256||observed.articleSha256!==capture.articleSha256)fail('Retirement source differs from staged projection');
  const proof={format:1,kind:'wakilisha-authoritative-retirement-source',acceptedSourceEpoch:accepted.sourceEpoch,acceptedReceiptSha256:acceptedPin,sourceEpoch:observed.evidence.sourceEpoch,capturedAt:observed.evidence.capturedAt,querySha256:sha(factsSql),projectionSha256:sha(stable(observed.evidence)),observedScan:observed.evidence,facts:raw.facts,publicationActivationAuthority:false};
  return retirementBasis(accepted,capture.metadata,proof);
}

async function main(){
  const [mode,state,shell,baselineFile,acceptedFile,eventFile]=process.argv.slice(2);
  if(mode==='--shell-seal'&&process.argv.length===4){console.log(treeSeal(state));return;}
  const firstAdoption=mode==='--stage-legacy', allowReuse=mode==='--stage-reuse';
  if(!['--stage','--stage-reuse','--stage-legacy'].includes(mode) || ![7,8].includes(process.argv.length))fail('Use --stage|--stage-reuse|--stage-legacy PRIVATE_STATE FRESH_VITE_SHELL ACCEPTED_METADATA ACCEPTED_RECEIPT_OR_LEGACY_BASELINE [RETIREMENT_EVIDENCE]');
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
  let events=firstAdoption?readLegacyAdoptionEvents(eventFile,env.WAKILISHA_RETIREMENT_EVIDENCE_SHA256).eventEnvelope:eventFile?pinned(eventFile,env.WAKILISHA_RETIREMENT_EVIDENCE_SHA256):undefined;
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
    const c=spawnSync(process.execPath,[path.join(ROOT,'scripts/seo/collect-governed-managed-sql.mjs'),'--collect-managed-statement',captureFile],{cwd:ROOT,env:sourceEnv,timeout:280000,maxBuffer:1024*1024,encoding:'utf8'});
    // Never persist child stderr from a credentialed connection.
    if(c.status!==0)fail('Managed capture failed; no activation attempted');
    const match=/^GOVERNED_PUBLIC_PROJECTION_SHA256=([a-f0-9]{64})$/m.exec(c.stdout||'');if(!match)fail('Missing capture pin');
    const capture=pinned(captureFile,match[1]);
    let retirementEvidenceSha256;
    if(!firstAdoption&&!events&&env.WAKILISHA_RETIREMENT_AUTO_ACQUIRE==='1'&&retirementRequests(accepted,capture.metadata).length){
      const acquired=await acquireRetirements(accepted,env.WAKILISHA_ACCEPTED_PUBLICATION_SHA256,capture,sourceEnv.WAKILISHA_SEO_MANAGED_CLI,ROOT);
      write(path.join(run,'retirement-source-review.json'),acquired);
      if(acquired.complete)events=acquired.envelope;
    }
    if(!firstAdoption&&events?.sourceEvidence){
      const proof=events.sourceEvidence;
      if(proof.acceptedReceiptSha256!==env.WAKILISHA_ACCEPTED_PUBLICATION_SHA256||proof.sourceEpoch!==capture.second.sourceEpoch)fail('Retirement source epoch or accepted pin mismatch');
      validateReplay(capture.second,proof.observedScan);
      const review=retirementBasis(accepted,capture.metadata,proof);
      if(!review.complete||stable(review.envelope)!==stable(events))fail('Retirement evidence does not match positive source facts');
    }
    if(!firstAdoption&&events){
      // Preserve the exact reviewed envelope. The caller independently rechecks
      // this pin and binds it into historical Finish, without overwriting it.
      const bytes=eventFile?regular(eventFile):Buffer.from(JSON.stringify(events,null,2)+'\n');
      if(eventFile&&hash(bytes)!==env.WAKILISHA_RETIREMENT_EVIDENCE_SHA256)fail('Retirement review drift');
      if(stable(JSON.parse(bytes))!==stable(events))fail('Retirement review changed');
      retirementEvidenceSha256=hash(bytes);
      fs.writeFileSync(path.join(run,'retirement-evidence.json'),bytes,{flag:'wx',mode:0o600});
      write(path.join(run,'retirement-evidence-pin.json'),{sha256:retirementEvidenceSha256,publicationActivationAuthority:false});
    }
    const lifecycle=stageDecision(accepted,capture,events,legacyInput?.legacySha256);
    if(!lifecycle.complete){write(path.join(run,'hold.json'),{reason:'unresolved_retirements',sourceEpoch:capture.second.sourceEpoch,unresolved:lifecycle.unresolved});console.log('SEO_STAGE=HOLD_UNRESOLVED_RETIREMENTS');process.exitCode=3;return;}
    const codeOnlyReuse=!firstAdoption&&capture.second.sourceEpoch===accepted.sourceEpoch;
    if(codeOnlyReuse){
      if(lifecycle.changes.length)fail('Changed source inside accepted epoch');
      if(!allowReuse){write(path.join(run,'result.json'),{result:'unchanged',sourceEpoch:accepted.sourceEpoch});console.log('SEO_STAGE=UNCHANGED');return;}
      // A different application revision may re-materialize the exact accepted
      // SEO authority with a fresh replay, never by extending the old deadline.
      // No fresh source is acquired by the default npm run build.
    }
    const scanFile=path.join(run,'second-scan.json'),scanPin=write(scanFile,capture.second);
    const projection=assembleManagedProjection({capture,acceptedManifest:baseline,secondSha:scanPin,...(firstAdoption?{legacyAdoption:legacyInput}:{acceptedReceipt:accepted}),eventEnvelope:events,eventEnvelopeSha256:events!==undefined?sha(stable(events)):undefined});
    const projectionFile=path.join(run,'projection.json'),projectionPin=write(projectionFile,projection);
    const offline={...safe,WAKILISHA_GOVERNED_SEO_PROJECTION:projectionFile,WAKILISHA_GOVERNED_SEO_PROJECTION_SHA256:projectionPin,WAKILISHA_APPROVED_SOURCE_EPOCH:projection.sourceEpoch,WAKILISHA_APPROVED_SOURCE_SCAN_SHA256:scanPin};
    readGovernedOfflineProjection(offline);
    fs.cpSync(shell,path.join(run,'dist'),{recursive:true,errorOnExist:true,force:false});
    if(treeSeal(path.join(run,'dist'))!==env.WAKILISHA_FRESH_SHELL_SHA256)fail('Copied shell differs from approved seal');
    for(const script of ['prerender-metadata.mjs','build-public-magazine-fallback.mjs','build-public-sitemap-html.mjs','audit-prerender-output.mjs'])step('scripts/seo/'+script,script==='prerender-metadata.mjs'||script==='build-public-magazine-fallback.mjs'?['--governed-offline']:[],offline);
    if(!auditRoutingArtifacts(path.join(run,'dist')))fail('New governed release lacks sealed routing artifacts');
    const receipt=path.join(run,'candidate-receipt.json');
    step('scripts/seo/governed-publication-lifecycle.mjs',['--compose-candidate-receipt',scanFile,path.join(run,'dist'),receipt],offline);
    const receiptPin=hash(regular(receipt));
    if(codeOnlyReuse){
      const next=pinned(receipt,receiptPin);
      if(differences(accepted,next).length||stable(accepted.routes)!==stable(next.routes)||stable(accepted.retired)!==stable(next.retired)||stable(accepted.surfaces)!==stable(next.surfaces)||accepted.manifestSha256!==next.manifestSha256)fail('Code-only reuse changes accepted publication authority');
      const old=path.dirname(baselineFile), fresh=path.join(run,'dist');
      for(const file of ['seo-metadata-manifest.json','governed-seo-inventory.json','sitemap.xml','sitemap.html']){
        if(!regular(path.join(old,file)).equals(regular(path.join(fresh,file))))fail('Code-only reuse changes accepted public material: '+file);
      }
      const fallback=root=>{const f=JSON.parse(regular(path.join(root,'public-magazine-fallback.json')));if(!Array.isArray(f.stories)||!f.stories.length||typeof f.generatedAt!=='string')fail('Invalid Magazine fallback');const {generatedAt,...content}=f;return content;};
      if(stable(fallback(old))!==stable(fallback(fresh)))fail('Code-only reuse changes accepted Magazine content');
    }
    const verification={...safe,WAKILISHA_CURRENT_PUBLICATION_SHA256:receiptPin,...(firstAdoption?{WAKILISHA_LEGACY_BASELINE_SHA256:legacyInput.legacySha256,WAKILISHA_ACCEPTED_METADATA_SHA256:env.WAKILISHA_ACCEPTED_METADATA_SHA256,...(eventFile?{WAKILISHA_RETIREMENT_EVIDENCE_SHA256:env.WAKILISHA_RETIREMENT_EVIDENCE_SHA256}:{})}:{WAKILISHA_ACCEPTED_PUBLICATION_SHA256:env.WAKILISHA_ACCEPTED_PUBLICATION_SHA256})};
    const verifyArgs=firstAdoption?['--emit-legacy-origin-retirements',acceptedFile,baselineFile,receipt,path.join(run,'dist'),path.join(run,'retirements.conf'),...(eventFile?[eventFile]:[])]:['--emit-origin-retirements',acceptedFile,receipt,path.join(run,'dist'),path.join(run,'retirements.conf')];
    step('scripts/seo/verify-governed-publication.mjs',verifyArgs,verification);
    // The normal postflight ceiling is a pre-activation gate as well.
    const presentation=firstAdoption?null:stageReview(acceptedFile,receipt,path.join(run,'dist'),env,path.join(run,'presentation-review.json'),baselineFile,path.join(run,'dist','seo-metadata-manifest.json'));
    const resultPin=write(path.join(run,'result.json'),{result:'staged',...(presentation?.planSha256?{presentationReviewSha256:presentation.planSha256}:{}),...(firstAdoption?{legacyBaselineSha256:legacyInput.legacySha256}:{}),...(codeOnlyReuse?{codeOnlyReuse:true}:{}),...(retirementEvidenceSha256?{retirementEvidenceSha256}:{}),sourceEpoch:projection.sourceEpoch,projectionPin,scanPin,receiptPin,artifactSha256:treeSeal(path.join(run,'dist')),retirementsSha256:hash(regular(path.join(run,'retirements.conf'))),publicationActivationAuthority:false});
    write(path.join(state,'pending.json'),{candidate:run,resultPin,sourceEpoch:projection.sourceEpoch,validUntil:projection.sourceEvidenceValidUntil});
    console.log('SEO_STAGE=STAGED');console.log('PUBLICATION_ACTIVATION_AUTHORITY=NONE');
  }finally{console.log('STAGE_EVIDENCE_DIR='+run);fs.rmdirSync(lock);}
}
export {treeSeal,cleanEnv,stageDecision,retirementRequests,retirementFactsSql,retirementBasis};
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){main().catch(e=>{console.error(e.message);process.exitCode=1;});}
