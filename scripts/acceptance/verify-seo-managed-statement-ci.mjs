import test from 'node:test';
import assert from 'node:assert/strict';
import {SPEC,PROJECT,ROLE,PROTOCOL,projectionSnapshotSql,validateSnapshot,createSnapshotReader} from '../seo/managed-projection-snapshot.mjs';
const row=(table,id,extra={})=>({...Object.fromEntries(SPEC[table].cols.split(',').map(c=>[c,null])),id,...extra});
function fixture(){
 const relations=Object.fromEntries(Object.keys(SPEC).map(t=>[t,{count:0,rows:[]}]));
 const set=(t,rows)=>relations[t]={count:rows.length,rows};
 set('registry_artists',[row('registry_artists','b',{status:'active',metadata:{name:'B'}}),row('registry_artists','a',{status:'active',metadata:{name:'A',artist:{url:'https://img.example/a'}}})]);
 set('registry_tracks',[row('registry_tracks','t1',{status:'active',metadata:{}}),row('registry_tracks','t2',{status:'active',metadata:{}})]);
 set('registry_track_artists',[row('registry_track_artists','c3',{track_id:'t2',credit_order:0,status:'active'}),row('registry_track_artists','c2',{track_id:'t1',credit_order:null,status:'active'}),row('registry_track_artists','c1',{track_id:'t1',credit_order:1,status:'active'})]);
 set('wk_article_publication_snapshots',[row('wk_article_publication_snapshots','a1',{is_active:true,wp_status:'publish',seo:{title:'Title',description:'Description'}})]);
 set('registry_provider_sources',[row('registry_provider_sources','p1',{status:'active',entity_type:'artist',entity_id:'a',metadata:'https://img.example/a'})]);
 return {protocol:PROTOCOL,projectRef:PROJECT,role:ROLE,readOnly:'on',isolation:'read committed',snapshot:'10:20:12,15',draftCandidateCount:0,unsafeOverrideCount:0,total:Object.values(relations).reduce((n,r)=>n+r.count,0),bytes:Buffer.byteLength(JSON.stringify(relations)),relations,publicationActivationAuthority:false};
}
const deny=(name,fn)=>test(name,()=>{const x=fixture();fn(x);assert.throws(()=>validateSnapshot(x));});
test('exact read-only single statement payload',()=>assert.equal(validateSnapshot(fixture()).total,9));
test('SQL compiler uses bounded explicit relations and no private-table export',()=>{const q=projectionSnapshotSql();assert.match(q,/^WITH projection_0 AS MATERIALIZED/);assert.equal((q.match(/LIMIT 20001/g)||[]).length,16);assert.doesNotMatch(q,/SELECT\s+\*/i);assert.doesNotMatch(q,/\b(?:INSERT|UPDATE|DELETE|TRUNCATE|ALTER|DROP)\b/);assert.match(q,/CASE WHEN draft_candidates\.n=0 AND unsafe_overrides\.n=0/);assert.match(q,/seo_snapshot_metadata_v1/);assert.match(q,/seo_snapshot_image_v1/);assert.match(q,/WHERE false ORDER BY r\.id/);assert.equal((q.match(/\bAS evidence\b/g)||[]).length,1);});
deny('wrong role denied',x=>x.role='postgres');deny('write mode denied',x=>x.readOnly='off');deny('false activation denied',x=>x.publicationActivationAuthority=true);deny('snapshot token malformed',x=>x.snapshot='invalid');deny('unexpected isolation',x=>x.isolation='read uncommitted');deny('draft release candidate denied',x=>x.draftCandidateCount=1);deny('unsafe override denied',x=>x.unsafeOverrideCount=1);deny('missing table denied',x=>delete x.relations.registry_tracks);deny('extra table denied',x=>x.relations.private={count:0,rows:[]});deny('count drift denied',x=>x.relations.registry_tracks.count=3);deny('global count drift denied',x=>x.total++);deny('byte budget denied',x=>x.bytes=16*1024*1024+1);deny('duplicate identity denied',x=>x.relations.registry_tracks.rows[1].id='t1');deny('unexpected column denied',x=>x.relations.registry_tracks.rows[0].secret='x');deny('raw metadata denied',x=>x.relations.registry_tracks.rows[0].metadata={secret:'x'});deny('nested raw provider payload denied',x=>x.relations.registry_provider_sources.rows[0].metadata={url:'https://a',secret:'x'});deny('unrestricted nested image data denied',x=>x.relations.registry_artists.rows[0].metadata={images:[{url:'x',secret:'x'}]});deny('draft Article denied',x=>x.relations.wk_article_publication_snapshots.rows[0].wp_status='draft');deny('inactive track denied',x=>x.relations.registry_tracks.rows[0].status='draft');deny('legacy Author data denied',x=>{x.relations.registry_authors={count:1,rows:[row('registry_authors','u')]};x.total++});
test('stable ordered pages with exact filtered count',async()=>{const reader=createSnapshotReader(fixture());for(let i=0;i<2;i++){const r=await reader.from('registry_artists').select('id,metadata',{count:'exact'}).eq('status','active').order('id').range(i,i);assert.equal(r.count,2);assert.equal(r.data[0].id,['a','b'][i]);}assert.equal(reader.queryCount,4);});
test('multi-key order preserves nulls last/first and exact membership',async()=>{const reader=createSnapshotReader(fixture());const q=asc=>reader.from('registry_track_artists').select('id,track_id,credit_order',{count:'exact'}).eq('status','active').order('track_id').order('credit_order',{ascending:asc}).order('id').range(0,9);assert.deepEqual((await q(true)).data.map(r=>r.id),['c1','c2','c3']);assert.deepEqual((await q(false)).data.map(r=>r.id),['c2','c1','c3']);});
test('typed provider lookup returns only matching entities',async()=>{const reader=createSnapshotReader(fixture());const r=await reader.from('registry_provider_sources').select('id,entity_type,entity_id,metadata',{count:'exact'}).eq('entity_type','artist').in('entity_id',['a']).eq('status','active').order('id').range(0,1);assert.deepEqual(r.data,[{id:'p1',entity_type:'artist',entity_id:'a',metadata:'https://img.example/a'}]);});
test('detached snapshot and results prevent between-page mutation',async()=>{const s=fixture(),reader=createSnapshotReader(s);s.relations.registry_artists.rows[1].id='changed';const get=()=>reader.from('registry_artists').select('id,metadata').in('id',['a']).limit(1);const r=await get();r.data[0].metadata.name='mutated';assert.equal((await get()).data[0].metadata.name,'A');});
test('unbounded, repeated, unknown and oversized queries denied',async()=>{const r=createSnapshotReader(fixture());assert.throws(()=>r.from('private'));assert.throws(()=>r.from('registry_artists').select('secret'));assert.throws(()=>r.from('registry_artists').select('id').range(0,500));assert.throws(()=>r.from('registry_artists').select('id').in('id',Array(251).fill('a')));await assert.rejects(async()=>r.from('registry_artists').select('id').limit(1));await assert.rejects(async()=>r.from('registry_artists').select('id',{count:'exact'}).limit(1));const q=r.from('registry_artists').select('id').eq('id','a').limit(1);await q;await assert.rejects(async()=>q);});
test('deadline and query budget denied',async()=>{let clock=0;const r=createSnapshotReader(fixture(),{now:()=>clock,budgetMs:5});clock=6;await assert.rejects(async()=>r.from('registry_artists').select('id').eq('id','a').limit(1));const rr=createSnapshotReader(fixture());for(let i=0;i<500;i++)await rr.from('registry_artists').select('id').eq('id','a').limit(1);await assert.rejects(async()=>rr.from('registry_artists').select('id').eq('id','a').limit(1));});


// One existing disposable-worker lane owns the protected SQL integration.
// No production transport, passwords, or remote SQL in this test.
import {spawn,spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {DEFINITIONS,stableJson} from '../seo/collect-governed-publication-source.mjs';
import {managedStatementSql,managedSourceSql,verifyStatementProjection,verifyManagedEvidence,sealProjectionPair,verifyManagedScan} from '../seo/collect-governed-managed-sql.mjs';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const root=process.cwd();
test('real clean-replay statement projection, replay, ACL and concurrent governed cover withdrawal',{timeout:240000},async()=>{
  assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.GITHUB_EVENT_NAME,'pull_request');
  assert(!process.env.SUPABASE_ACCESS_TOKEN&&!process.env.SUPABASE_PROJECT_REF&&!process.env.SUPABASE_DB_PASSWORD);
  const db=process.env.WKSEO_CI_DB;
  assert.match(db,/^supabase_db_[A-Za-z0-9_-]+$/);
  const clone='wkseo_chart_fixture_'+randomBytes(6).toString('hex');
  const args=database=>{assert(['postgres','template1',clone].includes(database));return ['exec','-i',db,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','supabase_admin','-d',database];};
  const psql=(database,sql,allowFailure=false)=>{
    const result=spawnSync('docker',args(database),{input:sql,encoding:'utf8',timeout:120000,maxBuffer:24*1024*1024});
    if(result.status!==0&&!allowFailure)throw Error('Local snapshot SQL failed: '+String(result.stderr||'').slice(-2000));
    assert(!result.error,'Local psql invocation failed');return allowFailure?result:result.stdout.trim();
  };
  const local=spawnSync('docker',['context','inspect'],{encoding:'utf8'});
  assert.equal(local.status,0);assert(JSON.parse(local.stdout)[0].Endpoints.docker.Host.startsWith('unix://'));
  assert.equal(psql('postgres','SELECT count(*)||\'|\'||max(version) FROM supabase_migrations.schema_migrations;'),'295|20261213052147');
  assert.equal(psql('postgres','SHOW cron.launch_active_jobs;'),'off');
  assert.equal(psql('template1',"SELECT datallowconn::text FROM pg_database WHERE datname='postgres';"),'true');
  let made=false,fenced=false,writer=null,racer=null;
  const sql=managedStatementSql().trim().replace(/;$/,'');
  const envelope=output=>JSON.parse(output);
  const readSql=q=>'BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY; SET LOCAL ROLE supabase_read_only_user; SET LOCAL statement_timeout=\'60s\'; '+q+'; ROLLBACK;';
  const capture=async()=>{const raw=envelope(psql(clone,readSql(sql)));return {raw,accepted:await verifyStatementProjection([{evidence:raw}],root)};};
  function liveSession(name,query,keepOpen=false){
    const child=spawn('docker',args(clone),{stdio:['pipe','pipe','pipe']});
    let stdout='',stderr='',done=false;
    const completion=new Promise((resolve,reject)=>{
      child.on('error',reject);child.on('close',code=>{done=true;if(code!==0)reject(Error(name+' failed: '+stderr.slice(-1000)));else resolve(stdout.trim());});
    });completion.catch(()=>{});
    child.stdout.on('data',d=>{stdout+=d.toString();if(stdout.length>24*1024*1024)child.kill();});
    child.stderr.on('data',d=>{stderr+=d.toString();if(stderr.length>65536)child.kill();});
    child.stdin.on('error',()=>{});
    child.stdin.write(query+'\n');if(!keepOpen)child.stdin.end();
    return {child,completion,get output(){return stdout},get done(){return done}};
  }
  async function waitFor(predicate,label,attempts=120){
    for(let i=0;i<attempts;i++){if(predicate())return;await delay(100);}
    throw Error(label+' timeout');
  }
  async function finish(session){
    if(!session)return;
    if(!session.done){try{session.child.stdin.end('ROLLBACK;\n');}catch{}}
    try{await Promise.race([session.completion,delay(5000).then(()=>{if(!session.done)session.child.kill();})]);}catch{}
  }
  try {
    try {
      assert.equal(psql('template1',"SELECT count(*) FROM pg_prepared_xacts WHERE database='postgres';"),'0');
      psql('template1','ALTER DATABASE postgres ALLOW_CONNECTIONS false;');fenced=true;
      const active="SELECT count(*) FROM pg_stat_activity WHERE datname='postgres' AND backend_type='client backend' AND (state IS DISTINCT FROM 'idle' OR xact_start IS NOT NULL);";
      await waitFor(()=>psql('template1',active)==='0','Disposable source active transactions',40);
      psql('template1',"SELECT count(*) FROM (SELECT pg_terminate_backend(pid) AS stopped FROM pg_stat_activity WHERE datname='postgres' AND (backend_type<>'client backend' OR (state='idle' AND xact_start IS NULL))) s WHERE stopped;");
      await waitFor(()=>psql('template1',"SELECT count(*) FROM pg_stat_activity WHERE datname='postgres';")==='0','Disposable source drain',40);
      psql('template1','CREATE DATABASE '+clone+' TEMPLATE postgres;');made=true;
    }finally{if(fenced){psql('template1','ALTER DATABASE postgres ALLOW_CONNECTIONS true;');assert.equal(psql('template1',"SELECT datallowconn::text FROM pg_database WHERE datname='postgres';"),'true');fenced=false;}}
    assert.equal(psql(clone,'SELECT current_database();'),clone);
    psql(clone,readFileSync('scripts/acceptance/seo-chart-populated-fixture.sql','utf8'));
    psql(clone,readFileSync('scripts/acceptance/seo-managed-statement-fixture.sql','utf8'));
    const ident=s=>{assert.match(s,/^[a-z][a-z0-9_]*$/);return '"'+s+'"';};
    psql(clone,[...new Set([...DEFINITIONS.map(d=>d.schema),'platform_private','public','editorial'])].map(s=>'GRANT USAGE ON SCHEMA '+ident(s)+' TO supabase_read_only_user;').join('\n')+'\n'+DEFINITIONS.map(d=>'GRANT SELECT ON '+ident(d.schema)+'.'+ident(d.table)+' TO supabase_read_only_user;').join('\n')+'\nGRANT SELECT ON public.wk_guides TO supabase_read_only_user;');
    assert.equal(psql(clone,`SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='platform_private' AND p.proname LIKE 'seo_snapshot_%' AND (has_function_privilege('anon',p.oid,'EXECUTE') OR has_function_privilege('authenticated',p.oid,'EXECUTE') OR has_function_privilege('service_role',p.oid,'EXECUTE'));`),'0');
    const denied=(q,mode,role,code)=>{
      const r=psql(clone,"\\set VERBOSITY verbose\nBEGIN "+mode+"; SET LOCAL ROLE "+role+"; "+q+"; ROLLBACK;",true);assert.notEqual(r.status,0);assert(r.stderr.includes(code),'Expected SQLSTATE '+code);
    };
    denied('SELECT platform_private.seo_snapshot_public_rows_v1()','READ ONLY','supabase_read_only_user','42501');
    denied('SELECT platform_private.seo_snapshot_resolver_bundle_v1()','READ WRITE','supabase_read_only_user','25006');
    denied('SELECT platform_private.seo_snapshot_resolver_bundle_v1()','READ ONLY','authenticated','42501');
    denied('SELECT platform_private.seo_snapshot_resolver_bundle_v2()','READ WRITE','supabase_read_only_user','25006');
    denied('SELECT platform_private.seo_snapshot_resolver_bundle_v2()','READ ONLY','authenticated','42501');
    denied('SELECT editorial.seo_governed_public_rows_v1()','READ ONLY','supabase_read_only_user','25006');
    console.log('SEO_CI_STATEMENT_ACL_AND_FENCES=PASS');
    const before=await capture(),second=await capture();
    const pair=sealProjectionPair(before.accepted,second.accepted);
    assert.equal(Object.keys(pair.metadata).length,3153);assert.equal(pair.article.count,1);
    assert.equal(pair.article.protocol,'wk-governed-magazine-managed-read-v3');
    assert.equal(pair.article.stories[0].authorPersonPath,null);
    assert.equal(pair.article.stories[0].authorOrganizationPath,'/organizations/wkseo-fixture-org');
    verifyManagedScan(pair.second);
    assert.equal(before.raw.publicRows.charts[0].entries.length,100);
    assert.equal(before.raw.publicRows.playlists[0].cover_url,'https://example.invalid/wkseo-fixture-cover.jpg');
    // Compare independent legacy fingerprint and resolver output under its
    // original repeatable-read contract, with the actual bound Media asset.
    const old=envelope(psql(clone,"BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY; SET LOCAL ROLE supabase_read_only_user; WITH scan AS ("+managedSourceSql().trim().replace(/;$/,'')+") SELECT jsonb_build_object('scan',scan.evidence,'publicRows',editorial.seo_governed_public_rows_v1()) FROM scan; ROLLBACK;"));
    const reference=verifyManagedEvidence([{evidence:old.scan}],root);
    assert.equal(stableJson(reference.tables),stableJson(before.accepted.evidence.tables));
    assert.equal(stableJson(old.publicRows),stableJson(before.raw.publicRows));
    for(const key of ['people','playlists'])assert.equal(stableJson(reference.publicationEvidence[key]),stableJson(before.accepted.evidence.publicationEvidence[key]));
    assert.throws(()=>sealProjectionPair(before.accepted,{...second.accepted,metadataSha256:'0'.repeat(64)}));
    const wrong={...before.raw,projection:{...before.raw.projection,snapshot:'1:1:'}};
    await assert.rejects(()=>verifyStatementProjection([{evidence:wrong}],root));
    console.log('SEO_CI_STATEMENT_PROJECTION_REPLAY=PASS');
    // The first writer holds an advisory lock and an uncommitted withdrawal.
    // A second session acquires a statement snapshot and blocks on the lock.
    // CASE forces the real capture only after the writer has committed.
    writer=liveSession('cover withdrawal writer',`BEGIN; SET LOCAL SESSION AUTHORIZATION postgres; SET LOCAL session_replication_role=replica;
SELECT pg_advisory_xact_lock(87213951);
UPDATE media.asset_governance_versions SET public_safety_state='blocked' WHERE id='d3300000-0000-4000-8000-000000000006';
SELECT 'WKSEO_WRITER_READY';`,true);
    await waitFor(()=>writer.output.includes('WKSEO_WRITER_READY')||writer.done,'Writer barrier');
    assert(!writer.done&&writer.output.includes('WKSEO_WRITER_READY'));
    racer=liveSession('in-flight managed read',"SET application_name='wkseo_snapshot_race_reader'; "+readSql("SELECT CASE WHEN pg_advisory_xact_lock(87213951)::text='' THEN (SELECT evidence FROM ("+sql+") q) END"));
    await waitFor(()=>psql('template1',"SELECT count(*) FROM pg_stat_activity WHERE datname='"+clone+"' AND application_name='wkseo_snapshot_race_reader' AND wait_event_type='Lock' AND wait_event='advisory';")==='1'||racer.done,'Reader advisory barrier');
    assert(!racer.done,'Reader did not wait for concurrent writer');
    writer.child.stdin.end('COMMIT;\n');await writer.completion;
    const racedRaw=envelope(await racer.completion);
    const raced=await verifyStatementProjection([{evidence:racedRaw}],root);
    assert.equal(racedRaw.publicRows.playlists[0].cover_url,before.raw.publicRows.playlists[0].cover_url,'Media resolver escaped statement snapshot');
    assert.equal(raced.evidence.sourceEpoch,before.accepted.evidence.sourceEpoch,'Concurrent update mixed source epochs');
    const after=await capture();
    assert.equal(after.raw.publicRows.playlists[0].cover_url,null,'New snapshot failed to apply Safety withdrawal');
    assert.notEqual(after.accepted.evidence.sourceEpoch,raced.evidence.sourceEpoch);
    assert.throws(()=>sealProjectionPair(raced,after.accepted));
    console.log('SEO_CI_STATEMENT_CONCURRENT_MEDIA_FENCE=PASS');
  } finally {
    await finish(writer);await finish(racer);
    if(fenced)psql('template1','ALTER DATABASE postgres ALLOW_CONNECTIONS true;');
    if(made){psql('template1','DROP DATABASE '+clone+' WITH (FORCE);');assert.equal(psql('template1',"SELECT count(*) FROM pg_database WHERE datname='"+clone+"';"),'0');}
  }
  assert.equal(psql('postgres','SELECT count(*)||\'|\'||max(version) FROM supabase_migrations.schema_migrations;'),'295|20261213052147');
  console.log('SEO_CI_STATEMENT_CLONE_CLEANUP=PASS');
});
