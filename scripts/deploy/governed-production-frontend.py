#!/usr/bin/env python3
"""Canonical v6 first-adoption caller. Runs only after the wrapper's exact-main checks.
Remote writes are confined to a sealed transfer, the journaled immutable release,
and the existing origin transaction. A lost probe connection rejects activation.
"""
import base64, concurrent.futures, datetime as dt, hashlib, importlib.util, json, os, re, select, shlex, shutil, socket, ssl, subprocess, sys, tempfile, time
from pathlib import Path
from urllib.parse import urljoin

sys.dont_write_bytecode=True
DOMAIN='wakilisha.africa'
ORIGIN='https://'+DOMAIN
SITE_SECTION='/etc/nginx/sites-enabled/wakilisha-react'
SNIPPET='/etc/nginx/snippets/wakilisha-numbered-track-redirects.conf'
CA_URLS=['https://developers.cloudflare.com/ssl/static/origin_ca_'+kind+'_root.pem' for kind in ('rsa','ecc')]
HEX=re.compile(r'[a-f0-9]{64}\Z')

def require(ok,msg):
    if not ok: raise RuntimeError(msg)

def sha(data): return hashlib.sha256(data).hexdigest()
def read_json(p,pin=None):
    p=Path(p);require(p.is_absolute() and p.resolve()==p and p.is_file() and p.stat().st_size<=48*1024*1024,'Unsafe JSON evidence')
    b=p.read_bytes();require(pin is None or (HEX.fullmatch(pin) and sha(b)==pin),'Evidence checksum mismatch: '+p.name)
    return json.loads(b)
def run(args,**kw): return subprocess.run([str(x) for x in args],check=True,timeout=kw.pop('timeout',180),**kw)
def capture(args,**kw): return run(args,stdout=subprocess.PIPE,stderr=subprocess.PIPE,**kw).stdout

def load(name,root):
    spec=importlib.util.spec_from_file_location(name,root/(name+'.py'));module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module

def freshness(receipt):
    captured=dt.datetime.fromisoformat(receipt['capturedAt'].replace('Z','+00:00'));until=dt.datetime.fromisoformat(receipt['sourceEvidenceValidUntil'].replace('Z','+00:00'));now=dt.datetime.now(dt.timezone.utc)
    require(captured<=now<until and until-captured<=dt.timedelta(minutes=15),'Source evidence expired or invalid')

def parity(staged,latest):
    require(staged['second']['sourceEpoch']==latest['second']['sourceEpoch'] and staged['metadataSha256']==latest['metadataSha256'] and staged['articleSha256']==latest['articleSha256'],'Current publication source changed; restage required')

def protocol_probe(marker,timeout=210):
    print(marker,flush=True)
    require(bool(select.select([sys.stdin],[],[],timeout)[0]),'Operator probe timed out')
    require(sys.stdin.readline().strip()=='PASS','Operator probe failed or disconnected')

def remote(stage,backup,old_root,main,seal):
    require(os.geteuid()==0 and re.fullmatch('[a-f0-9]{40}',main),'Root and exact main required')
    stage,backup,old_root=map(Path,(stage,backup,old_root));require(backup.is_absolute() and backup.resolve()==backup and backup.is_dir() and backup.stat().st_uid==0,'Unsafe backup root');require(stage.resolve()==stage and stage.is_dir() and stage.stat().st_uid==0 and not stage.stat().st_mode&0o077,'Unsafe remote stage')
    t=load('governed-origin-transaction',stage);s=load('governed-origin-switch',stage)
    require(t.tree_seal(t.inventory(stage))==seal,'Remote transfer seal mismatch')
    result=read_json(stage/'result.json');receipt=read_json(stage/'candidate-receipt.json',result['receiptPin']);base=read_json(stage/'legacy-baseline.json',result['legacyBaselineSha256']);idx=read_json(stage/'legacy-artifact-index.json',base['artifactIndexSha256']);red=read_json(stage/'legacy-redirect-evidence.json',base['originRetirementEvidenceSha256'])
    require(result['result']=='staged' and result['publicationActivationAuthority'] is False and receipt['publicationActivationAuthority'] is False and receipt['sourceEpoch']==result['sourceEpoch'] and receipt['legacyBaselineSha256']==result['legacyBaselineSha256'] and idx['root']==str(old_root),'Unbound stage')
    retire=(stage/'retirements.conf').read_bytes();require(sha(retire)==result['retirementsSha256'],'Retirement plan drift')
    state=backup/'.governed-origin-state';state.mkdir(mode=0o700,exist_ok=True);require(state.resolve()==state and state.stat().st_uid==0 and not state.stat().st_mode&0o077,'Unsafe origin journal')
    release=backup/('governed-'+main+'-'+result['artifactSha256'][:16]);site=Path(SITE_SECTION).resolve(strict=True)
    expected={e['path']:'return 308 '+e['target']+'$is_args$args;' for e in red['events']}
    dump=lambda:capture(['nginx','-T'],timeout=30)
    t.activate_first(s,state=state,site=site,site_section=SITE_SECTION,old_root=old_root,candidate_root=stage/'dist',release=release,old_rows=idx['files'],candidate_seal=result['artifactSha256'],nginx_pin=red['nginxDumpSha256'],retirement_text=retire.decode(),existing_exact=expected,redirect_snippet=SNIPPET,dump=dump,validate=lambda:capture(['nginx','-t'],timeout=30),reload=lambda:capture(['systemctl','reload','nginx'],timeout=30),probe=lambda *_: (protocol_probe('PROBE_NEW'),freshness(receipt)),rollback_probe=lambda *_:protocol_probe('PROBE_OLD'),fresh=lambda:freshness(receipt))
    print('GOVERNED_ORIGIN_TRANSACTION=PASS',flush=True)

def verify_repeat_kind(t, result, receipt, prior, main, accepted_main, candidate_root, prior_root):
    """A fresh unchanged-source capture can rehydrate SEO for a new app revision.

    A new source epoch follows the normal lifecycle. Reuse requires identical
    route/head, surface, retirement and manifest authority and identical public
    inventory/sitemap/fallback content (except the capture timestamp). It is
    never inferred from the application asset hash alone.
    """
    same=receipt['sourceEpoch']==prior['sourceEpoch']
    require(result.get('codeOnlyReuse',False) is same,'Repeat source/reuse classification mismatch')
    if not same:return
    require(re.fullmatch('[a-f0-9]{40}',main) and re.fullmatch('[a-f0-9]{40}',accepted_main) and main!=accepted_main,'Code-only reuse requires a distinct merged main')
    for k in ('format','origin','complete','surfaces','routes','retired','manifestSha256','publicationActivationAuthority'):
        require(k in receipt and k in prior and receipt[k]==prior[k],'Code-only receipt differs: '+k)
    for name in ('seo-metadata-manifest.json','governed-seo-inventory.json','sitemap.xml','sitemap.html'):
        require(t.regular(Path(candidate_root)/name).read_bytes()==t.regular(Path(prior_root)/name).read_bytes(),'Code-only material differs: '+name)
    def fallback(root):
        v=read_json(Path(root)/'public-magazine-fallback.json');require(isinstance(v,dict) and isinstance(v.get('stories'),list) and v['stories'] and isinstance(v.get('generatedAt'),str),'Invalid Magazine fallback');return {k:x for k,x in v.items() if k!='generatedAt'}
    require(fallback(candidate_root)==fallback(prior_root),'Code-only Magazine content differs')


def remote_repeat(stage,backup,old_root,main,seal,accepted_pin):
    """Canonical caller repeat branch: same transfer and probe protocol as first adoption.

    Local coordinator must verify live source/retirement authority before invoking.
    Requires the canonical caller's independently accepted local source and retirement evidence.
    """
    require(os.geteuid()==0 and re.fullmatch('[a-f0-9]{40}',main) and HEX.fullmatch(accepted_pin),'Root, exact main and accepted checkpoint pin required')
    stage,backup,old_root=map(Path,(stage,backup,old_root))
    require(backup.is_absolute() and backup.resolve()==backup and backup.is_dir() and backup.stat().st_uid==0,'Unsafe backup root')
    require(stage.is_absolute() and stage.resolve()==stage and stage.is_dir() and stage.stat().st_uid==0 and not stage.stat().st_mode&0o077,'Unsafe remote stage')
    t=load('governed-origin-transaction',stage);s=load('governed-origin-switch',stage)
    require(t.tree_seal(t.inventory(stage))==seal,'Remote transfer seal mismatch')
    state=backup/'.governed-origin-state';require(state.resolve()==state and state.is_dir() and state.stat().st_uid==0 and not state.stat().st_mode&0o077,'Unsafe origin journal')
    chain,pending=t.read_accepted_chain(state);parent,pin,_=chain[-1];genesis=chain[0][0]
    require(pin==accepted_pin and not pending and genesis['checkpoint']['rollbackRoot']==str(old_root),'Accepted origin or legacy root mismatch')
    # All historical redirect authority comes from the original pinned input;
    # do not derive it from a currently visible redirect or guess a target.
    initial=json.loads(base64.b64decode(genesis['records']['stageResult'],validate=True));base=read_json(stage/'legacy-baseline.json',initial['legacyBaselineSha256']);red=read_json(stage/'legacy-redirect-evidence.json',base['originRetirementEvidenceSha256'])
    require(red['nginxDumpSha256']==genesis['legacyNginxDumpSha256'],'Legacy redirect authority mismatch')
    result=read_json(stage/'result.json');receipt=read_json(stage/'candidate-receipt.json',result['receiptPin']);prior=read_json(stage/'accepted-receipt.json',parent['checkpoint']['receiptSha256'])
    require(result['result']=='staged' and result['publicationActivationAuthority'] is False and receipt['publicationActivationAuthority'] is False and 'legacyBaselineSha256' not in result and receipt['sourceEpoch']==result['sourceEpoch'] and prior['sourceEpoch']==parent['checkpoint']['sourceEpoch'],'Unbound repeat stage')
    retire=t.regular(stage/'retirements.conf').read_bytes();require(sha(retire)==result['retirementsSha256'],'Retirement plan drift')
    rows=t.inventory(stage/'dist');require(t.tree_seal(rows)==result['artifactSha256'] and rows['seo-metadata-manifest.json']['sha256']==receipt['manifestSha256'],'Repeat artifact seal mismatch')
    verify_repeat_kind(t,result,receipt,prior,main,parent['checkpoint']['main'],stage/'dist',Path(parent['checkpoint']['activeRoot']))
    release=backup/('governed-'+main+'-'+result['artifactSha256'][:16]);site=Path(SITE_SECTION).resolve(strict=True)
    expected={e['path']:'return 308 '+e['target']+'$is_args$args;' for e in red['events']};require(len(expected)==len(red['events']),'Duplicate historical redirect')
    # The origin transaction rechecks the tip, all journals and live origin under
    # the shared writer lock. A race during transfer cannot authorize the switch.
    t.activate_second(s,state=state,site=site,site_section=SITE_SECTION,redirect_snippet=SNIPPET,existing_exact=expected,accepted_pin=accepted_pin,candidate_root=stage/'dist',release=release,main=main,candidate_seal=result['artifactSha256'],retirement_text=retire.decode(),dump=lambda:capture(['nginx','-T'],timeout=30),validate=lambda:capture(['nginx','-t'],timeout=30),reload=lambda:capture(['systemctl','reload','nginx'],timeout=30),probe=lambda *_:(protocol_probe('PROBE_NEW'),freshness(receipt)),rollback_probe=lambda *_:protocol_probe('PROBE_OLD'),fresh=lambda:freshness(receipt))
    print('GOVERNED_ORIGIN_TRANSACTION=PASS',flush=True)


def request(path,host=None,ca=None,query='',domain=DOMAIN):
    require(domain in (DOMAIN,'www.'+DOMAIN),'Unsupported probe hostname')
    url='https://'+domain+path+query
    with tempfile.TemporaryDirectory() as tmp:
        body=Path(tmp)/'body';headers=Path(tmp)/'headers'
        args=['curl','-q','--silent','--show-error','--noproxy','*','--proto','=https','--connect-timeout','5','--max-time','12','--max-filesize','134217728','--header','Cache-Control: no-cache','--output',body,'--dump-header',headers,'--write-out','%{http_code}']
        if host: args+=['--resolve',domain+':443:'+host,'--cacert',ca]
        status=int(capture([*args,url],timeout=15));locations=[l.split(':',1)[1].strip() for l in headers.read_text(errors='replace').splitlines() if l.lower().startswith('location:')]
        return status,sha(body.read_bytes()),locations[-1] if locations else None

def checked_body(path,expected,host=None,ca=None,query=''):
    status,actual,_=request(path,host,ca,query);require(status==200 and actual==expected,'HTTP artifact mismatch: '+path)

def checked_retirement(row,path,host=None,ca=None,query=''):
    status,_,location=request(path,host,ca,query)
    if row['reason']=='redirected': require(status==308 and location and urljoin(ORIGIN+path,location)==ORIGIN+row['target']+query,'Redirect mismatch: '+path)
    else: require(status==410,'Withdrawal mismatch: '+path)

def origin_trust(host,state):
    ca=state/'origin-ca.pem';certs=[]
    for url in CA_URLS:
        data=capture(['curl','-q','--fail','--silent','--show-error','--proto','=https','--connect-timeout','5','--max-time','20',url],timeout=25)
        require(len(data)<32768 and b'-----BEGIN CERTIFICATE-----' in data and b'PRIVATE KEY' not in data,'Invalid provider CA response');certs.append(data)
    ca.write_bytes(b'\n'.join(certs));ca.chmod(0o600)
    ctx=ssl.create_default_context(cafile=str(ca))
    with socket.create_connection((host,443),timeout=10) as conn:
        with ctx.wrap_socket(conn,server_hostname=DOMAIN) as tls: der=tls.getpeercert(binary_form=True)
    pub=capture(['openssl','x509','-inform','DER','-pubkey','-noout'],input=der,timeout=10)
    spki=capture(['openssl','pkey','-pubin','-outform','DER'],input=pub,timeout=10)
    return ca,base64.b64encode(hashlib.sha256(spki).digest()).decode()

# Real Chromium; only the direct-origin context uses an exact SPKI trust
# exception, derived from the separately CA+hostname-verified TLS session.
BROWSER='''import {chromium} from "playwright";
const [host,spki,route]=process.argv.slice(1);
for(const direct of [false,true]){
 const browser=await chromium.launch({headless:true,args:direct?["--host-resolver-rules=MAP wakilisha.africa "+host,"--ignore-certificate-errors-spki-list="+spki,"--no-proxy-server"]:[]});
 try{const page=await browser.newPage();const response=await page.goto("https://wakilisha.africa"+route,{waitUntil:"domcontentloaded",timeout:25000});
 if(response?.status()!==200)throw Error("browser HTTP failure");
 await page.locator("#root").waitFor({state:"visible",timeout:20000});
 await page.waitForFunction(()=>document.querySelector("#root")?.innerText.trim().length>0,{timeout:20000});
 if(new URL(page.url()).pathname!==route)throw Error("browser route changed");
 }finally{await browser.close();}
}
'''

def browser(host,spki,route):
    run(['node','--input-type=module','-e',BROWSER,host,spki,route],timeout=100)

def routefile(route): return 'index.html' if route=='/' else 'sitemap.html' if route=='/sitemap.html' else route[1:]+'/index.html'

def probe_routing_v2(rows,host,ca,query,routing_root):
    if 'wk-origin-routing-v2.json' not in rows:return
    require(routing_root is not None,'Sealed routing root required for HTTP probes')
    t=load('governed-origin-transaction',Path(__file__).resolve().parent)
    policy=t.routing_policy(Path(routing_root),rows)
    for name in ('_wk-runtime.htm','_wk-not-found.htm'):
        require(name in rows,'Incomplete routing artifacts')
    for target in (None,host):
        status,_,location=request('/index.html',target,ca,query)
        require(status==308 and location==ORIGIN+'/'+query,'Homepage alias mismatch')
        status,_,location=request('/',target,ca,query,domain='www.'+DOMAIN)
        require(status==308 and location==ORIGIN+'/'+query,'WWW alias mismatch')
        for route in ('/wk-routing-acceptance-missing/invalid','/assets/wk-routing-acceptance-missing.js','/_wk-runtime.htm','/_wk-not-found.htm','/wk-origin-routing-v2.json'):
            status,body,_=request(route,target,ca,query)
            require(status==404 and body==rows['_wk-not-found.htm']['sha256'],'Expected sealed HTTP 404: '+route)
        checked_body('/auth/reset-password',rows['_wk-runtime.htm']['sha256'],target,ca,query)
        for route in policy.get('withdrawnRuntimePaths',[]):
            for variant in (route,route+'/'):
                for suffix in ('',query):
                    status,_,location=request(variant,target,ca,suffix)
                    require(status==410 and not location,'Expected nonredirect HTTP 410: '+variant)

def probe_release(rows,receipt,host,ca,spki,old=False,routing_root=None):
    query='?wk_acceptance='+str(time.time_ns());routes=['/','/sitemap.xml'];active=receipt.get('routes',[])
    for source in ('magazine','tracks','charts','artists'):
        route=next((r['path'] for r in active if r['source']==source),None)
        if route: routes.append(route)
    entry=receipt['entry'];routes.append('/'+entry)
    tasks=[]
    for path in routes:
        f=path[1:] if path=='/sitemap.xml' or path.startswith('/assets/') else routefile(path)
        for target in (None,host): tasks.append((checked_body,(path,rows[f]['sha256'],target,ca,query)))
    if not old:
        for target in (None,host): tasks.append((checked_body,('/'+receipt['oldEntry'],receipt['oldEntrySha256'],target,ca,query)))
        for row in receipt['retired']:
            for variant in (row['path'],row['path']+'/'):
                tasks.append((checked_retirement,(row,variant,host,ca,query)))
        historical=set(receipt['historicalPaths'])
        public=[r for r in receipt['retired'] if r['path'] not in historical]+[r for r in receipt['retired'] if r['path'] in historical][:3]
        for row in public:
            for variant in (row['path'],row['path']+'/'):tasks.append((checked_retirement,(row,variant,None,ca,query)))
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        futures=[pool.submit(fn,*args) for fn,args in tasks]
        for f in futures:f.result()
    probe_routing_v2(rows,host,ca,query,routing_root)
    browser(host,spki,next((r['path'] for r in active if r['source']=='magazine'),'/'))

def private_stage_directory(p):
    require(p.is_absolute() and p.resolve()==p and p.is_dir() and p.stat().st_uid==os.getuid() and not p.stat().st_mode&0o077,'Unsafe local generation state')


def failed_local_binding(t,current,rejected):
    """Tie the local failed stage to the rejected origin attempt, without reuse."""
    private_stage_directory(current)
    require(not (current/'stage.lock').exists() and not (current/'accepted-generation.json').exists(),'Local stage still locked or accepted')
    raw=t.regular(current/'pending.json').read_bytes();p=json.loads(raw);candidate=Path(p['candidate']);private_stage_directory(candidate)
    require(candidate.parent==current and candidate.name.startswith('candidate-'),'Failed local candidate outside generation state')
    files={'pending':current/'pending.json','receipt':candidate/'candidate-receipt.json','result':candidate/'result.json','capture':candidate/'capture.json','activation':candidate/'activation-source.json','retirements':candidate/'retirements.conf'}
    if rejected['snapshot'].get('interruption') in ('before-release','not-started') and not files['activation'].exists():files.pop('activation')
    data={n:t.regular(f).read_bytes() for n,f in files.items()};result=json.loads(data['result']);receipt=json.loads(data['receipt']);plan=rejected['snapshot']['plan']
    require(raw==data['pending'] and p['resultPin']==sha(data['result']) and result['receiptPin']==sha(data['receipt']),'Failed local stage pin mismatch')
    require(result['result']=='staged' and result['publicationActivationAuthority'] is False and receipt['publicationActivationAuthority'] is False and result['sourceEpoch']==receipt['sourceEpoch']==p['sourceEpoch'] and receipt['sourceEvidenceValidUntil']==p['validUntil'],'Failed local receipt mismatch')
    require(result['artifactSha256']==plan['artifactSha256']==t.tree_seal(t.inventory(candidate/'dist')) and result['retirementsSha256']==plan['retirementsSha256']==sha(data['retirements']),'Failed local artifact or retirement plan mismatch')
    stage=json.loads(data['capture']);activation=json.loads(data['activation']) if 'activation' in data else stage
    require(all(x['kind']=='wakilisha-governed-public-projection' and x['publicationActivationAuthority'] is False and x['first']['sourceEpoch']==x['second']['sourceEpoch']==receipt['sourceEpoch'] for x in (stage,activation)),'Failed local capture epoch mismatch')
    require(stage['validUntil']==receipt['sourceEvidenceValidUntil'] and stage['second']['capturedAt']==receipt['capturedAt'],'Failed local capture time mismatch');parity(stage,activation)
    require(all(t.regular(f).read_bytes()==data[n] for n,f in files.items()),'Failed local stage changed during reconciliation')
    return {n:sha(b) for n,b in data.items()}


def local_attempt(t,generations,parent,generation,stop_pin=None,follow_forward=True):
    """Follow durable rejected-attempt links; never infer a fresh state from a directory name."""
    private_stage_directory(generations);current=generations/parent;previous=None;seen=set()
    for _ in range(1000):
        private_stage_directory(current)
        expected={'acceptedCheckpointSha256':parent,'generation':generation,'publicationActivationAuthority':False}
        if previous is not None:expected['rejectedCheckpointSha256']=previous
        require(json.loads(t.regular(current/'parent.json').read_bytes())==expected,'Local parent generation mismatch')
        marker=current/'rejected-generation.json'
        if not marker.exists():
            if follow_forward and (current/'forward-generation.json').exists():return forward_resolved_local(t,generations,current,parent,generation)
            return current
        require(not (current/'forward-generation.json').exists(),'Conflicting local generation resolutions')
        raw=t.regular(marker).read_bytes();r=json.loads(raw);pin=r['rejectedCheckpointSha256'];remote=base64.b64decode(r['originRejection'],validate=True)
        require(raw==t.canonical_bytes(r) and HEX.fullmatch(pin) and sha(remote)==pin and pin not in seen,'Invalid local rejected attempt link')
        rr=json.loads(remote)
        require(r['format']==1 and r['kind']=='wakilisha-local-rejected-generation' and r['publicationActivationAuthority'] is False and r['parentSha256']==parent and rr['parentSha256']==parent and rr['kind']=='wakilisha-rejected-repeat' and rr['rollbackProbe']=='passed' and rr['publicationActivationAuthority'] is False,'Rejected local lineage mismatch')
        require(r['localStageSha256']==failed_local_binding(t,current,rr),'Rejected local stage drift')
        if pin==stop_pin:return current
        seen.add(pin);previous=pin;current=generations/('retry-'+pin)
    raise RuntimeError('Local attempt budget exceeded')


def reconcile_local_rejection(t,stage_root,rejected_bytes,rejected_pin,accepted_pin,generation):
    """Reconcile only an independently pinned origin rejection; retain failed stage."""
    import fcntl
    stage_root=Path(stage_root);private_stage_directory(stage_root)
    require(HEX.fullmatch(rejected_pin) and sha(rejected_bytes)==rejected_pin and HEX.fullmatch(accepted_pin),'Independent rejected checkpoint pin mismatch')
    rejected=json.loads(rejected_bytes)
    require(rejected['format']==1 and rejected['kind']=='wakilisha-rejected-repeat' and rejected['parentSha256']==accepted_pin and rejected['rollbackProbe']=='passed' and rejected['publicationActivationAuthority'] is False,'Invalid origin rejection')
    require(type(generation) is int and generation>=2,'Invalid rejected generation number')
    fd=os.open(t.regular(stage_root/'local-generation.lock'),os.O_RDONLY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        generations=stage_root/'generations';current=local_attempt(t,generations,accepted_pin,generation,stop_pin=rejected_pin)
        binding=failed_local_binding(t,current,rejected)
        marker={'format':1,'kind':'wakilisha-local-rejected-generation','parentSha256':accepted_pin,'rejectedCheckpointSha256':rejected_pin,'originRejection':base64.b64encode(rejected_bytes).decode('ascii'),'localStageSha256':binding,'publicationActivationAuthority':False}
        marker_pin=t.accepted_record(current/'rejected-generation.json',t.canonical_bytes(marker))
        next_state=generations/('retry-'+rejected_pin)
        if not next_state.exists():next_state.mkdir(mode=0o700)
        private_stage_directory(next_state)
        expected={'acceptedCheckpointSha256':accepted_pin,'generation':generation,'rejectedCheckpointSha256':rejected_pin,'publicationActivationAuthority':False}
        if not (next_state/'parent.json').exists():require(not any(next_state.iterdir()),'Unbound retry directory')
        t.accepted_record(next_state/'parent.json',t.canonical_bytes(expected))
        # Replaying recovery must not hand a pending retry back as a fresh stage.
        require(not any((next_state/n).exists() for n in ('pending.json','stage.lock','accepted-generation.json','rejected-generation.json')),'Retry stage already pending or resolved')
        d=os.open(generations,os.O_RDONLY|os.O_DIRECTORY)
        try:os.fsync(d)
        finally:os.close(d)
        return {'nextState':str(next_state),'localRejectionSha256':marker_pin,'acceptedCheckpointSha256':accepted_pin,'rejectedCheckpointSha256':rejected_pin,'journalsRetained':True,'publicationActivationAuthority':False}
    finally:os.close(fd)


def reconcile_local_generation(t,stage_root,accepted_bytes,accepted_pin):
    """Bind the retained stage to an independently accepted remote generation.

    Offline helper for the canonical caller; caller must obtain the exact remote
    tip under the origin lock and verify its independently approved digest.
    Does not run source collection, clear pending files, or authorize activation.
    """
    import fcntl
    stage_root=Path(stage_root)
    def private(p):
        require(p.is_absolute() and p.resolve()==p and p.is_dir() and p.stat().st_uid==os.getuid() and not p.stat().st_mode&0o077,'Unsafe local generation state')
    private(stage_root)
    require(HEX.fullmatch(accepted_pin) and sha(accepted_bytes)==accepted_pin,'Independent accepted generation pin mismatch')
    record=json.loads(accepted_bytes);kind=record['kind'];c=record['checkpoint']
    require(record['format']==1 and kind in ('wakilisha-accepted-first-adoption','wakilisha-accepted-repeat') and record['publicationActivationAuthority'] is False and c['journalsRetained'] is True,'Invalid accepted generation')
    parent=record.get('parentSha256');generation=record.get('generation',1)
    require((kind=='wakilisha-accepted-first-adoption' and parent is None and generation==1) or (kind=='wakilisha-accepted-repeat' and isinstance(parent,str) and HEX.fullmatch(parent) and type(generation) is int and generation>=2),'Invalid generation lineage')
    fd=os.open(stage_root/'local-generation.lock',os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        generations=stage_root/'generations'
        if generations.exists():private(generations)
        original=None
        if 'forwardSupersession' in record:original,current=forward_local_current(t,generations,parent,generation,record)
        else:current=stage_root if parent is None else local_attempt(t,generations,parent,generation)
        private(current)
        require(not (current/'stage.lock').exists(),'Local staging lock retained; reconcile before accepting')
        raw=t.regular(current/'pending.json').read_bytes();pending=json.loads(raw);candidate=Path(pending['candidate']);private(candidate)
        require(candidate.parent==current and candidate.name.startswith('candidate-'),'Local candidate outside generation state')
        names={'pending':current/'pending.json','receipt':candidate/'candidate-receipt.json','result':candidate/'result.json','capture':candidate/'capture.json','activation':candidate/'activation-source.json'}
        actual={name:t.regular(p).read_bytes() for name,p in names.items()}
        require(actual['pending']==raw and {name:sha(data) for name,data in actual.items()}==record['localStageSha256'],'Local stage evidence differs from accepted origin')
        for key,name in [('localPending','pending'),('candidateReceipt','receipt'),('stageResult','result')]:
            require(base64.b64decode(record['records'][key],validate=True)==actual[name],'Archived stage evidence mismatch')
        require(t.tree_seal(t.inventory(candidate/'dist'))==c['artifactSha256'] and sha(actual['receipt'])==c['receiptSha256'] and sha(actual['result'])==c['stageResultSha256'],'Local accepted artifact drift')
        require(sha(t.regular(candidate/'retirements.conf').read_bytes())==json.loads(actual['result'])['retirementsSha256'],'Local retirement plan drift')
        require(all(t.regular(p).read_bytes()==actual[name] for name,p in names.items()),'Local evidence changed before commit')
        marker={'format':1,'kind':'wakilisha-local-accepted-generation','acceptedCheckpointSha256':accepted_pin,'generation':generation,'sourceEpoch':c['sourceEpoch'],'receiptSha256':c['receiptSha256'],'localStageSha256':record['localStageSha256'],'publicationActivationAuthority':False}
        marker_pin=t.accepted_record(current/'accepted-generation.json',t.canonical_bytes(marker))
        if not generations.exists():generations.mkdir(mode=0o700)
        private(generations);next_state=generations/accepted_pin
        if not next_state.exists():next_state.mkdir(mode=0o700)
        private(next_state)
        next_parent={'acceptedCheckpointSha256':accepted_pin,'generation':generation+1,'publicationActivationAuthority':False}
        # Resume only an empty directory or one with the identical parent record.
        # An unfinished stage is never silently reused as a fresh generation.
        require(not any((next_state/n).exists() for n in ('pending.json','stage.lock','accepted-generation.json')),'Next local generation is already pending or accepted')
        if not (next_state/'parent.json').exists():
            require(not any(next_state.iterdir()),'Unbound next local generation directory')
        t.accepted_record(next_state/'parent.json',t.canonical_bytes(next_parent))
        if original is not None:forward_local_link(t,generations,original,current,accepted_bytes,accepted_pin)
        for directory in (generations,stage_root):
            d=os.open(directory,os.O_RDONLY|os.O_DIRECTORY)
            try:os.fsync(d)
            finally:os.close(d)
        return {'acceptedCheckpointSha256':accepted_pin,'localAcceptanceSha256':marker_pin,'nextState':str(next_state),'generation':generation,'publicationActivationAuthority':False,'journalsRetained':True}
    finally:os.close(fd)


def prepare_repeat_stage(t,stage_root,accepted_bytes,accepted_pin,*,forward_state=None,forward_original_binding=None):
    """Read-only local preflight for the canonical repeat stage coordinator."""
    stage_root=Path(stage_root);private_stage_directory(stage_root)
    require(HEX.fullmatch(accepted_pin) and sha(accepted_bytes)==accepted_pin,'Independent accepted checkpoint pin mismatch')
    a=json.loads(accepted_bytes);c=a['checkpoint'];g=a.get('generation',1);parent=a.get('parentSha256')
    require(a['format']==1 and a['kind'] in ('wakilisha-accepted-first-adoption','wakilisha-accepted-repeat') and a['publicationActivationAuthority'] is False and c['journalsRetained'] is True,'Invalid accepted origin checkpoint')
    require((a['kind']=='wakilisha-accepted-first-adoption' and g==1 and parent is None) or (a['kind']=='wakilisha-accepted-repeat' and type(g) is int and g>=2 and HEX.fullmatch(parent or '')),'Invalid accepted lineage')
    generations=stage_root/'generations';private_stage_directory(generations)
    current=stage_root if parent is None else local_attempt(t,generations,parent,g)
    marker=json.loads(t.regular(current/'accepted-generation.json').read_bytes())
    expected={'format':1,'kind':'wakilisha-local-accepted-generation','acceptedCheckpointSha256':accepted_pin,'generation':g,'sourceEpoch':c['sourceEpoch'],'receiptSha256':c['receiptSha256'],'localStageSha256':a['localStageSha256'],'publicationActivationAuthority':False}
    require(marker==expected,'Local accepted marker differs from origin')
    raw=t.regular(current/'pending.json').read_bytes();p=json.loads(raw);candidate=Path(p['candidate']);private_stage_directory(candidate)
    require(candidate.parent==current and candidate.name.startswith('candidate-'),'Accepted local candidate outside state')
    names={'pending':current/'pending.json','receipt':candidate/'candidate-receipt.json','result':candidate/'result.json','capture':candidate/'capture.json','activation':candidate/'activation-source.json'}
    actual={n:t.regular(f).read_bytes() for n,f in names.items()}
    require({n:sha(b) for n,b in actual.items()}==a['localStageSha256'],'Accepted local stage drift')
    for key,name in [('localPending','pending'),('candidateReceipt','receipt'),('stageResult','result')]:
        require(base64.b64decode(a['records'][key],validate=True)==actual[name],'Archived accepted stage mismatch')
    manifest=candidate/'dist/seo-metadata-manifest.json';receipt=json.loads(actual['receipt']);rows=t.inventory(candidate/'dist')
    require(t.tree_seal(rows)==c['artifactSha256'] and sha(t.regular(manifest).read_bytes())==receipt['manifestSha256'] and sha(actual['receipt'])==c['receiptSha256'],'Accepted local artifact drift')
    require(sha(t.regular(candidate/'retirements.conf').read_bytes())==json.loads(actual['result'])['retirementsSha256'],'Accepted retirement plan drift')
    event_pin=json.loads(actual['result']).get('retirementEvidenceSha256')
    if event_pin is not None:
        require(HEX.fullmatch(event_pin) and sha(t.regular(candidate/'retirement-evidence.json').read_bytes())==event_pin and read_json(candidate/'retirement-evidence-pin.json')=={'sha256':event_pin,'publicationActivationAuthority':False},'Accepted retirement evidence drift')
    review_pin=json.loads(actual['result']).get('presentationReviewSha256')
    review_file=candidate/'presentation-review.json'
    require(bool(review_pin)==review_file.exists(),'Accepted presentation review archive missing or unexpected')
    if review_pin is not None:require(HEX.fullmatch(review_pin) and sha(t.regular(review_file).read_bytes())==review_pin,'Accepted presentation review drift')
    if forward_state is None:
        require(forward_original_binding is None,'Unexpected forward stage binding')
        state=local_attempt(t,generations,accepted_pin,g+1)
        require(not any((state/n).exists() for n in ('pending.json','stage.lock','accepted-generation.json','rejected-generation.json')),'Next local stage already pending or resolved')
    else:
        require(isinstance(forward_original_binding,dict),'Exact original forward binding required')
        original=local_attempt(t,generations,accepted_pin,g+1,follow_forward=False)
        forward_original_local(t,original,forward_original_binding)
        state=Path(forward_state);private_stage_directory(state)
        require(state.parent==generations and state.name.startswith('forward-stage-') and state!=original and not any(state.iterdir()),'Private empty forward scratch required')
    return state,manifest,names['receipt']


def verify_presentation_review(repo,prior,candidate):
    safe={k:v for k,v in os.environ.items() if k in ('PATH','HOME','LANG','LC_ALL','TZ','TMPDIR','SYSTEMROOT')}
    return json.loads(capture(['node',Path(repo)/'scripts/seo/governed-presentation-review.mjs','--verify-stage',prior,candidate],cwd=repo,env=safe,timeout=60))


def stage_repeat(t,repo,stage_root,shell,accepted_bytes,accepted_pin,env,main=None,*,forward_state=None,forward_original_binding=None):
    """Use existing JS coordinator and its offline verifier, never activate here.

    Caller must establish exact clean main, actual origin parity, accepted pin,
    authenticated read-only CLI and independently acquired retirement events.
    """
    require(not os.getenv('CI') and not os.getenv('GITHUB_ACTIONS'),'Live stage forbidden in CI')
    repo,shell=map(Path,(repo,shell));state,manifest,prior=prepare_repeat_stage(t,stage_root,accepted_bytes,accepted_pin,forward_state=forward_state,forward_original_binding=forward_original_binding)
    require(repo.is_absolute() and repo.resolve()==repo and repo.is_dir() and shell.is_absolute() and shell.resolve()==shell and shell.is_dir(),'Exact repository and fresh shell required')
    require(all(x!=y and x not in y.parents and y not in x.parents for i,x in enumerate((repo,shell,state)) for y in (repo,shell,state)[i+1:]),'Overlapping repeat stage roots')
    cli=Path(env['WAKILISHA_SEO_MANAGED_CLI']);t.regular(cli)
    safe={k:v for k,v in env.items() if k in ('PATH','HOME','LANG','LC_ALL','TZ','TMPDIR','SYSTEMROOT')}
    stage_env={**safe,'WAKILISHA_SEO_MANAGED_CLI':str(cli),'WAKILISHA_ACCEPTED_PUBLICATION_SHA256':sha(t.regular(prior).read_bytes()),'WAKILISHA_ACCEPTED_METADATA_SHA256':sha(t.regular(manifest).read_bytes()),'WAKILISHA_FRESH_SHELL_SHA256':t.tree_seal(t.inventory(shell)),'WAKILISHA_RETIREMENT_AUTO_ACQUIRE':'1'}
    review_file=env.get('WAKILISHA_PRESENTATION_REVIEW_FILE');review_pin=env.get('WAKILISHA_PRESENTATION_REVIEW_SHA256')
    require(bool(review_file)==bool(review_pin),'Independent presentation review file and pin must be paired')
    if review_file:
        require(HEX.fullmatch(review_pin),'Invalid presentation review pin')
        read_json(Path(review_file),review_pin)
        stage_env.update(WAKILISHA_PRESENTATION_REVIEW_FILE=review_file,WAKILISHA_PRESENTATION_REVIEW_SHA256=review_pin)
    event_file=env.get('WAKILISHA_RETIREMENT_EVIDENCE_FILE');event_pin=env.get('WAKILISHA_RETIREMENT_EVIDENCE_SHA256');events=[]
    require(bool(event_file)==bool(event_pin),'Independent retirement event file and pin must be paired')
    if event_file:
        # Retain the exact independently pinned review envelope, not a mutable
        # path outside the candidate. Never promote a newly inferred event.
        read_json(Path(event_file),event_pin)
        event_bytes=t.regular(Path(event_file)).read_bytes();require(sha(event_bytes)==event_pin,'Retirement evidence changed during acquisition')
        archived=state/('retirement-evidence-'+event_pin+'.json')
        t.accepted_record(archived,event_bytes)
        stage_env['WAKILISHA_RETIREMENT_EVIDENCE_SHA256']=event_pin;events=[str(archived)]
    accepted_main=json.loads(accepted_bytes)['checkpoint']['main'] if main is not None else None
    mode='--stage-reuse' if main is not None and main!=accepted_main else '--stage'
    seo=repo/'scripts/seo';cmd=['node',seo/'governed-publication-stage.mjs',mode,state,shell,manifest,prior,*events]
    output=capture(cmd,cwd=repo,env=stage_env,timeout=600).decode()
    markers=re.findall(r'^SEO_STAGE=(STAGED|UNCHANGED)$',output,re.M);require(len(markers)==1,'Repeat stage did not produce one accepted outcome')
    if markers==['UNCHANGED']:
        require(not (state/'pending.json').exists(),'Unchanged stage unexpectedly pending');return {'status':'unchanged','publicationActivationAuthority':False}
    p=read_json(state/'pending.json');candidate=Path(p['candidate']);private_stage_directory(candidate)
    require(candidate.parent==state and candidate.name.startswith('candidate-'),'Repeat candidate outside state')
    result=read_json(candidate/'result.json',p['resultPin']);receipt_path=candidate/'candidate-receipt.json';receipt=read_json(receipt_path,result['receiptPin']);freshness(receipt)
    require(result['result']=='staged' and result['publicationActivationAuthority'] is False and receipt['publicationActivationAuthority'] is False and p['sourceEpoch']==receipt['sourceEpoch']==result['sourceEpoch'] and p['validUntil']==receipt['sourceEvidenceValidUntil'],'Unbound repeat stage')
    archived_event=candidate/'retirement-evidence.json';archived_pin=candidate/'retirement-evidence-pin.json'
    if result.get('retirementEvidenceSha256') is not None:
        retained=t.regular(archived_event).read_bytes();retained_pin=result['retirementEvidenceSha256']
        require(HEX.fullmatch(retained_pin) and sha(retained)==retained_pin and read_json(archived_pin)=={'sha256':retained_pin,'publicationActivationAuthority':False},'Staged retirement acquisition pin mismatch')
        if event_file:require(retained==event_bytes and retained_pin==event_pin,'Reviewed retirement input differs from staged evidence')
    else:
        require(not event_file and not archived_event.exists() and not archived_pin.exists(),'Missing staged retirement evidence pin')
    previous=json.loads(t.regular(prior).read_bytes())
    verify_repeat_kind(t,result,receipt,previous,main,accepted_main,candidate/'dist',manifest.parent)
    rows=t.inventory(candidate/'dist');require(t.tree_seal(rows)==result['artifactSha256'] and rows['seo-metadata-manifest.json']['sha256']==receipt['manifestSha256'] and sha(t.regular(candidate/'retirements.conf').read_bytes())==result['retirementsSha256'],'Repeat stage artifact or retirement drift')
    # Existing stage independently checks planLifecycle with pinned events, and
    # emits retirements only after artifact verification. Recheck the exact
    # receipt-to-artifact transition with the existing offline verifier.
    verify_env={**safe,'WAKILISHA_ACCEPTED_PUBLICATION_SHA256':stage_env['WAKILISHA_ACCEPTED_PUBLICATION_SHA256'],'WAKILISHA_CURRENT_PUBLICATION_SHA256':result['receiptPin']}
    verification=capture(['node',seo/'verify-governed-publication.mjs','--verify-candidate',prior,receipt_path,candidate/'dist'],cwd=repo,env=verify_env,timeout=180).decode()
    require('GOVERNED_PUBLICATION_CANDIDATE_PARITY=PASS' in verification.splitlines() and 'PRODUCTION_NETWORK_READS=0' in verification.splitlines(),'Repeat candidate parity not verified')
    verify_presentation_review(repo,prior,candidate)
    return {'status':'staged','candidate':str(candidate),'resultPin':p['resultPin'],'receiptPin':result['receiptPin'],'publicationActivationAuthority':False}


def verify_active_checkpoint(t, state, site, site_section, old_root, accepted_pin, dump, validate):
    """Locked read-only origin preflight. Never treats an old receipt as fresh."""
    import fcntl
    state,site,old_root=map(Path,(state,site,old_root))
    require(HEX.fullmatch(accepted_pin or '') and state.resolve()==state and state.is_dir() and not state.stat().st_mode&0o077,'Private origin state and independent pin required')
    fd=os.open(t.regular(state/'origin.lock'),os.O_RDONLY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        chain,pending=t.read_accepted_chain(state);a,pin,directory=chain[-1];c=a['checkpoint'];genesis=chain[0][0]
        require(pin==accepted_pin and not pending,'Accepted origin tip differs or unresolved origin attempt')
        require(genesis['checkpoint']['rollbackRoot']==str(old_root),'Original legacy root differs')
        before=t.regular(site).read_bytes();current=dump()
        require(sha(before)==c['activeConfigSha256'] and sha(current)==a['activeNginxDumpSha256'],'Accepted origin configuration drift')
        require(t.section(current,site_section) in (before,before+b'\n'),'Active site section mismatch')
        t.verify_full_dump_transition(current,site_section,t.regular(state/'before.conf').read_bytes(),before,genesis['legacyNginxDumpSha256'])
        active=t.inventory(Path(c['activeRoot']));expected=dict(a['candidateRows'])
        for name,row in a['rollbackRows'].items():
            if name.startswith('assets/'):
                require(name not in expected or expected[name]==row,'Accepted asset collision');expected[name]=row
        require(active==expected and sha(json.dumps(active,sort_keys=True,separators=(',',':')).encode())==c['activeRowsSha256'],'Accepted origin artifact drift')
        require(t.inventory(old_root)==genesis['rollbackRows'] and t.inventory(Path(c['rollbackRoot']))==a['rollbackRows'],'Accepted rollback artifact drift')
        validate();require(t.regular(site).read_bytes()==before and dump()==current,'Origin changed during preflight')
        record=t.regular(directory/('accepted-first-adoption.json' if directory==state else 'accepted.json')).read_bytes()
        require(sha(record)==pin,'Accepted origin record changed')
        return record
    finally:os.close(fd)


def repeat_preflight_transport(repo,ssh,backup,old_root,pin):
    """Use existing strict SSH identity; execute only the exact local verifier bytes."""
    repo=Path(repo);deploy=repo/'scripts/deploy'
    payload={name:base64.b64encode((deploy/name).read_bytes()).decode('ascii') for name in ('governed-origin-transaction.py','governed-production-frontend.py')}
    params={'backup':str(backup),'oldRoot':str(old_root),'pin':pin,'siteSection':SITE_SECTION}
    # No remote files are created, and the remote helper acquires the existing lock.
    program='''import base64,json,os,subprocess,sys,types
from pathlib import Path
p=json.loads(base64.b64decode(%r));a=json.loads(base64.b64decode(%r))
mods={}
for key,value in p.items():
 m=types.ModuleType(key);m.__file__=key;sys.modules[key]=m;exec(compile(base64.b64decode(value),key,'exec'),m.__dict__);mods[key]=m
t=mods['governed-origin-transaction.py'];c=mods['governed-production-frontend.py']
backup=Path(a['backup']);state=backup/'.governed-origin-state';site=Path(a['siteSection']).resolve(strict=True)
c.require(os.geteuid()==0 and backup.resolve()==backup and backup.stat().st_uid==0 and state.stat().st_uid==0,'Unsafe root origin state')
def command(args):return subprocess.run(args,check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=30).stdout
def validate():command(['nginx','-t']);command(['systemctl','is-active','--quiet','nginx'])
record=c.verify_active_checkpoint(t,state,site,a['siteSection'],Path(a['oldRoot']),a['pin'],lambda:command(['nginx','-T']),validate)
print(base64.b64encode(record).decode('ascii'))
'''%(base64.b64encode(json.dumps(payload).encode()).decode(),base64.b64encode(json.dumps(params).encode()).decode())
    raw=capture([*ssh,'sudo -n python3 -B -'],input=program.encode(),timeout=180)
    require(len(raw)<=172*1024*1024,'Oversized remote checkpoint response')
    record=base64.b64decode(raw.strip(),validate=True);require(sha(record)==pin,'Remote accepted pin differs');return record


def repeat_origin_rows(accepted):
    rows=dict(accepted['candidateRows'])
    for name,row in accepted['rollbackRows'].items():
        if name.startswith('assets/'):
            require(name not in rows or rows[name]==row,'Accepted asset collision');rows[name]=row
    require(sha(json.dumps(rows,sort_keys=True,separators=(',',':')).encode())==accepted['checkpoint']['activeRowsSha256'],'Accepted row inventory pin mismatch')
    return rows


def stage_entry(root,rows):
    html=(Path(root)/'index.html').read_bytes();require(sha(html)==rows['index.html']['sha256'],'Entry HTML differs from inventory')
    matches=set(re.findall(rb'assets/index-[A-Za-z0-9_-]+\.js',html));require(len(matches)==1,'Ambiguous app entry')
    entry=next(iter(matches)).decode();require(entry in rows,'App entry missing from inventory');return entry


def repeat_transfer_and_activate(t,repo,stage,accepted,accepted_pin,legacy,ssh,host,user,backup,old_root,ca,spki,main):
    """The actual repeat orchestration; only after the local preflight and stage."""
    candidate=Path(stage['candidate']);private_stage_directory(candidate);state=candidate.parent
    p=read_json(state/'pending.json');require(p['candidate']==str(candidate) and p['resultPin']==stage['resultPin'],'Pending stage changed')
    result=read_json(candidate/'result.json',stage['resultPin']);receipt=read_json(candidate/'candidate-receipt.json',result['receiptPin']);freshness(receipt)
    require(result['result']=='staged' and result['publicationActivationAuthority'] is False and receipt['publicationActivationAuthority'] is False and result['receiptPin']==stage['receiptPin'] and p['sourceEpoch']==result['sourceEpoch']==receipt['sourceEpoch'] and p['validUntil']==receipt['sourceEvidenceValidUntil'] ,'Repeat source mismatch')
    require(sha(t.regular(candidate/'retirements.conf').read_bytes())==result['retirementsSha256'],'Repeat retirement plan drift')
    prior_bytes=base64.b64decode(accepted['records']['candidateReceipt'],validate=True);require(sha(prior_bytes)==accepted['checkpoint']['receiptSha256'],'Accepted receipt pin mismatch');prior=json.loads(prior_bytes)
    rows=t.inventory(candidate/'dist');require(t.tree_seal(rows)==result['artifactSha256'] and rows['seo-metadata-manifest.json']['sha256']==receipt['manifestSha256'],'Repeat staged artifact drift')
    old_rows=repeat_origin_rows(accepted)
    for name in old_rows.keys() & rows.keys():
        if name.startswith('assets/'):require(old_rows[name]==rows[name],'Historical asset collision: '+name)
    # Entry identity is recovered from the independently verified local accepted artifact, not the evidence prose.
    old_candidate=Path(json.loads(base64.b64decode(accepted['records']['localPending'],validate=True))['candidate'])
    verify_repeat_kind(t,result,receipt,prior,main,accepted['checkpoint'].get('main'),candidate/'dist',old_candidate/'dist')
    verify_presentation_review(repo,old_candidate/'candidate-receipt.json',candidate)
    old_entry=stage_entry(old_candidate/'dist',old_rows);entry=stage_entry(candidate/'dist',rows)
    package=Path(tempfile.mkdtemp(prefix='transfer-',dir=state)).resolve();shutil.copytree(candidate/'dist',package/'dist')
    for name in ('result.json','candidate-receipt.json','retirements.conf'):shutil.copyfile(candidate/name,package/name)
    (package/'accepted-receipt.json').write_bytes(prior_bytes)
    for name in ('legacy-baseline.json','legacy-redirect-evidence.json'):shutil.copyfile(legacy/name,package/name)
    for name in ('governed-production-frontend.py','governed-origin-switch.py','governed-origin-transaction.py'):shutil.copyfile(repo/'scripts/deploy'/name,package/name)
    seal=t.tree_seal(t.inventory(package))
    def remote_cmd(*args):return capture([*ssh,shlex.join([str(a) for a in args])],timeout=45)
    remote_stage=remote_cmd('mktemp','-d','/tmp/wk-governed.XXXXXXXX').decode().strip();require(re.fullmatch(r'/tmp/wk-governed\.[A-Za-z0-9]+',remote_stage),'Unexpected transfer path')
    run(['rsync','-r','-e',shlex.join(ssh[:-1]),str(package)+'/',user+'@'+host+':'+remote_stage+'/'],timeout=180)
    latest=candidate/'activation-source.json';require(not latest.exists(),'Retained activation capture; reconcile before retry')
    safe={k:v for k,v in os.environ.items() if k in ('PATH','HOME','LANG','LC_ALL','TZ','TMPDIR','SYSTEMROOT')};safe['WAKILISHA_SEO_MANAGED_CLI']=os.environ['WAKILISHA_SEO_MANAGED_CLI']
    stdout=capture(['node',repo/'scripts/seo/collect-governed-managed-sql.mjs','--collect-managed-statement',latest],cwd=repo,env=safe,timeout=280)
    pins=re.findall(rb'^GOVERNED_PUBLIC_PROJECTION_SHA256=([a-f0-9]{64})$',stdout,re.M);require(len(pins)==1,'Independent activation source pin missing or ambiguous')
    current=read_json(latest,pins[0].decode());staged=read_json(candidate/'capture.json');parity(staged,current)
    require(all(x['kind']=='wakilisha-governed-public-projection' and x['publicationActivationAuthority'] is False and x['first']['sourceEpoch']==x['second']['sourceEpoch']==receipt['sourceEpoch'] for x in (staged,current)) and staged['second']['capturedAt']==receipt['capturedAt'] and staged['validUntil']==receipt['sourceEvidenceValidUntil'],'Activation source epoch or stage time differs')
    require(dt.datetime.fromisoformat(current['second']['capturedAt'].replace('Z','+00:00'))>=dt.datetime.fromisoformat(receipt['capturedAt'].replace('Z','+00:00')),'Activation capture predates stage');freshness(receipt);freshness({'capturedAt':current['second']['capturedAt'],'sourceEvidenceValidUntil':current['validUntil']})
    # Reverify the exact local package and pending before remote execution.
    require(t.tree_seal(t.inventory(package))==seal and t.tree_seal(t.inventory(candidate/'dist'))==result['artifactSha256'] and sha(t.regular(candidate/'result.json').read_bytes())==stage['resultPin'],'Transfer or local stage drift')
    remote_cmd('sudo','-n','chown','-hR','root:root',remote_stage);remote_cmd('sudo','-n','chmod','0700',remote_stage)
    process=subprocess.Popen([*ssh,shlex.join(['sudo','-n','python3','-B',remote_stage+'/governed-production-frontend.py','--remote-repeat',remote_stage,str(backup),str(old_root),main,seal,accepted_pin])],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,bufsize=1)
    receipt.update(entry=entry,oldEntry=old_entry,oldEntrySha256=old_rows[old_entry]['sha256'],historicalPaths=[r['path'] for r in prior['retired']])
    prior.update(entry=old_entry,oldEntry=old_entry,oldEntrySha256=old_rows[old_entry]['sha256'],historicalPaths=[r['path'] for r in prior['retired']])
    confirmed=False;probes=[]
    try:
        for line in process.stdout:
            line=line.strip();print(line,flush=True)
            if line in ('PROBE_NEW','PROBE_OLD'):
                try:
                    if line=='PROBE_NEW':probe_release(rows,receipt,host,ca,spki,routing_root=candidate/'dist');freshness(receipt)
                    else:probe_release(old_rows,prior,host,ca,spki,routing_root=old_candidate/'dist')
                    answer='PASS';probes.append(line)
                except Exception as exc:print('PROBE_REJECTED: '+str(exc),flush=True);answer='FAIL'
                process.stdin.write(answer+'\n');process.stdin.flush()
            if line=='GOVERNED_ORIGIN_TRANSACTION=PASS':confirmed=True
        require(process.wait(timeout=30)==0 and confirmed and probes==['PROBE_NEW'],'Repeat origin transaction not accepted; reconcile journal before retry')
    finally:
        process.stdin.close()
        if process.poll() is None:process.wait(timeout=240)
    # Activation is not acceptance. Preserve both local and remote pending records.
    activation_record={'format':1,'main':main,'parentCheckpointSha256':accepted_pin,'artifactSha256':result['artifactSha256'],'receiptSha256':result['receiptPin'],'resultSha256':stage['resultPin'],'activationCaptureSha256':pins[0].decode(),'recordedActivationAt':dt.datetime.now(dt.timezone.utc).isoformat(),'publicationActivationAuthority':False}
    t.accepted_record(candidate/'activation-record.json',t.canonical_bytes(activation_record))
    print('GOVERNED_FRONTEND_ACTIVATION=PASS');print('PRODUCTION_FINISH=HOLD_WORKLOAD_AND_ACCEPTED_RECEIPT')


def local_repeat(main,preview,host,user,key,old_root,backup):
    """Canonical repeat path. Requires independently pinned accepted origin and fresh managed source."""
    import fcntl
    require(not os.getenv('CI') and not os.getenv('GITHUB_ACTIONS'),'Production caller forbidden in CI')
    require(re.fullmatch('[a-f0-9]{40}',main) and capture(['git','rev-parse','HEAD']).decode().strip()==main and capture(['git','rev-parse','origin/main']).decode().strip()==main and not capture(['git','status','--porcelain']),'Exact clean merged main required')
    repo=Path.cwd();t=load('governed-origin-transaction',repo/'scripts/deploy');env=os.environ
    state=Path(env['WAKILISHA_GOVERNED_STATE_DIR']);private_stage_directory(state);require(repo not in state.parents and state not in repo.parents and state!=repo,'Private state must be outside repository')
    pin=env['WAKILISHA_ACCEPTED_CHECKPOINT_SHA256'];require(HEX.fullmatch(pin),'Independent accepted checkpoint pin required')
    legacy=Path(env['WAKILISHA_LEGACY_EVIDENCE_DIR']);base=read_json(legacy/'legacy-baseline.json',env['WAKILISHA_LEGACY_BASELINE_SHA256']);idx=read_json(legacy/'legacy-artifact-index.json',base['artifactIndexSha256']);red=read_json(legacy/'legacy-redirect-evidence.json',base['originRetirementEvidenceSha256']);read_json(legacy/'seo-metadata-manifest.json',base['manifestSha256'])
    require(idx['root']==old_root and Path(key).is_file(),'Canonical origin authority missing');t.regular(Path(env['WAKILISHA_SEO_MANAGED_CLI']))
    ssh=['ssh','-i',key,'-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=15','-o','ServerAliveInterval=10','-o','ServerAliveCountMax=3',user+'@'+host]
    fd=os.open(state/'repeat-caller.lock',os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        raw=repeat_preflight_transport(repo,ssh,backup,old_root,pin);a=json.loads(raw)
        next_state,manifest,prior_path=prepare_repeat_stage(t,state,raw,pin);prior=read_json(prior_path,a['checkpoint']['receiptSha256']);rows=repeat_origin_rows(a)
        # First-generation legacy evidence is separately pinned by the operator;
        # the remote repeat branch rechecks it against the genesis journal.
        ca,spki=origin_trust(host,next_state);entry=stage_entry(manifest.parent,rows)
        prior.update(entry=entry,oldEntry=entry,oldEntrySha256=rows[entry]['sha256'],historicalPaths=[r['path'] for r in prior['retired']]);probe_release(rows,prior,host,ca,spki,routing_root=manifest.parent)
        print('GOVERNED_ACCEPTED_ORIGIN_PREFLIGHT=PASS',flush=True)
        for script in ('performance:audit','performance:audit:routes','performance:audit:images','performance:audit:public-routes','analytics:audit','build:app','performance:audit:routes:dist','performance:audit:public-routes:dist','analytics:audit:dist'):run(['npm','run',script],timeout=600)
        shell=Path(tempfile.mkdtemp(prefix='wk-fresh-repeat-shell-',dir=state.parent)).resolve();shutil.copytree(repo/'dist',shell,dirs_exist_ok=True)
        require(preview=='__NO_PREVIEW_REF__' or not any(preview.encode() in p.read_bytes() for p in shell.rglob('*') if p.is_file()),'Preview ref found in shell');require(any(b'pgzizndxdyhqmtyywjmt' in p.read_bytes() for p in shell.rglob('*') if p.is_file()),'Production build target absent')
        stage=stage_repeat(t,repo,state,shell,raw,pin,env,main=main)
        if stage['status']=='unchanged':
            # A new main must have a staged and independently verified reuse receipt.
            require(main==a['checkpoint']['main'],'New main missing verified code-only stage')
            shell_rows=t.inventory(shell);accepted_rows=a['candidateRows'];require({k:v for k,v in shell_rows.items() if k.startswith('assets/')}=={k:v for k,v in accepted_rows.items() if k.startswith('assets/')},'Unchanged source but app assets differ; code-only reuse required')
            print('GOVERNED_PUBLICATION_UNCHANGED=PASS');print('PRODUCTION_FINISH=NO_DEPLOYMENT');return
        repeat_transfer_and_activate(t,repo,stage,a,pin,legacy,ssh,host,user,backup,old_root,ca,spki,main)
    finally:os.close(fd)


def local(main,preview,host,user,key,old_root,backup):
    require(not os.getenv('CI') and not os.getenv('GITHUB_ACTIONS'),'Production caller forbidden in CI')
    require(re.fullmatch('[a-f0-9]{40}',main) and capture(['git','rev-parse','HEAD']).decode().strip()==main and capture(['git','rev-parse','origin/main']).decode().strip()==main and not capture(['git','status','--porcelain']),'Exact clean merged main required')
    repo=Path.cwd();deploy=repo/'scripts/deploy';seo=repo/'scripts/seo';t=load('governed-origin-transaction',deploy)
    evidence=Path(os.environ['WAKILISHA_LEGACY_EVIDENCE_DIR']);state=Path(os.environ['WAKILISHA_GOVERNED_STATE_DIR']);base=read_json(evidence/'legacy-baseline.json',os.environ['WAKILISHA_LEGACY_BASELINE_SHA256']);idx=read_json(evidence/'legacy-artifact-index.json',base['artifactIndexSha256']);red=read_json(evidence/'legacy-redirect-evidence.json',base['originRetirementEvidenceSha256']);read_json(evidence/'seo-metadata-manifest.json',base['manifestSha256'])
    require(state.is_absolute() and state.resolve()==state and state.is_dir() and state.stat().st_mode&0o077==0 and not (state/'pending.json').exists() and state!=repo and repo not in state.parents and state not in repo.parents,'Private nonpending stage state outside repo required')
    require(idx['root']==old_root and Path(key).is_file(),'Canonical origin authority missing')
    ssh=['ssh','-i',key,'-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=15','-o','ServerAliveInterval=10','-o','ServerAliveCountMax=3',user+'@'+host]
    def remote_cmd(*args):return capture([*ssh,shlex.join([str(a) for a in args])],timeout=45)
    dump=remote_cmd('sudo','-n','nginx','-T');require(sha(dump)==red['nginxDumpSha256'],'Origin configuration drift')
    ca,spki=origin_trust(host,state)
    # Derive the old entry from the actual TLS-verified live HTML, not the manifest.
    html=capture(['curl','-q','--fail','--silent','--show-error','--noproxy','*','--resolve',DOMAIN+':443:'+host,'--cacert',ca,'--max-time','15',ORIGIN+'/'],timeout=20);require(sha(html)==idx['files']['index.html']['sha256'],'Old root HTTP preimage drift')
    old_entry=re.search(rb'assets/index-[A-Za-z0-9_-]+\.js',html).group().decode();require(old_entry in idx['files'],'Old entry missing from evidence')
    old_receipt={'routes':base['routes'],'entry':old_entry};probe_release(idx['files'],old_receipt,host,ca,spki,old=True)
    for script in ('performance:audit','performance:audit:routes','performance:audit:images','performance:audit:public-routes','analytics:audit','build:app','performance:audit:routes:dist','performance:audit:public-routes:dist','analytics:audit:dist'):run(['npm','run',script],timeout=600)
    shell=Path(tempfile.mkdtemp(prefix='wk-fresh-shell-',dir=state.parent)).resolve();shutil.copytree(repo/'dist',shell,dirs_exist_ok=True)
    require(preview=='__NO_PREVIEW_REF__' or not any(preview.encode() in p.read_bytes() for p in shell.rglob('*') if p.is_file()),'Preview ref found in shell')
    entry=re.search(rb'assets/index-[A-Za-z0-9_-]+\.js',(shell/'index.html').read_bytes()).group().decode();require(any(b'pgzizndxdyhqmtyywjmt' in p.read_bytes() for p in shell.rglob('*') if p.is_file()),'Production build target absent')
    env={**os.environ,'WAKILISHA_FRESH_SHELL_SHA256':capture(['node',seo/'governed-publication-stage.mjs','--shell-seal',shell]).decode().strip(),'WAKILISHA_ACCEPTED_METADATA_SHA256':base['manifestSha256']}
    event_file=os.environ.get('WAKILISHA_RETIREMENT_EVIDENCE_FILE');event_args=[event_file] if event_file else []
    run(['node',seo/'governed-publication-stage.mjs','--stage-legacy',state,shell,evidence/'seo-metadata-manifest.json',evidence/'legacy-baseline.json',*event_args],env=env,timeout=600)
    pending=read_json(state/'pending.json');candidate=Path(pending['candidate']);require(candidate.parent==state,'Candidate outside state');result=read_json(candidate/'result.json',pending['resultPin']);receipt=read_json(candidate/'candidate-receipt.json',result['receiptPin']);freshness(receipt)
    rows=t.inventory(candidate/'dist');require(t.tree_seal(rows)==result['artifactSha256'],'Candidate artifact drift')
    for name in idx['files'].keys() & rows.keys():
        if name.startswith('assets/'):require(rows[name]==idx['files'][name],'Historical asset collision: '+name)
    package=Path(tempfile.mkdtemp(prefix='transfer-',dir=state)).resolve();shutil.copytree(candidate/'dist',package/'dist')
    for name in ('result.json','candidate-receipt.json','retirements.conf'):shutil.copyfile(candidate/name,package/name)
    for name in ('legacy-baseline.json','legacy-artifact-index.json','legacy-redirect-evidence.json'):shutil.copyfile(evidence/name,package/name)
    for name in ('governed-production-frontend.py','governed-origin-switch.py','governed-origin-transaction.py'):shutil.copyfile(deploy/name,package/name)
    seal=t.tree_seal(t.inventory(package));remote_stage=remote_cmd('mktemp','-d','/tmp/wk-governed.XXXXXXXX').decode().strip();require(re.fullmatch(r'/tmp/wk-governed\.[A-Za-z0-9]+',remote_stage),'Unexpected transfer path')
    run(['rsync','-r','-e',shlex.join(ssh[:-1]),str(package)+'/',user+'@'+host+':'+remote_stage+'/'],timeout=180)
    # Recheck live source after transfer, before the atomic switch. No extension
    # of the original evidence validity window is allowed.
    latest=candidate/'activation-source.json';stdout=capture(['node',seo/'collect-governed-managed-sql.mjs','--collect-managed-statement',latest],timeout=280)
    pin=re.search(rb'^GOVERNED_PUBLIC_PROJECTION_SHA256=([a-f0-9]{64})$',stdout,re.M);require(pin is not None,'Independent activation source pin missing')
    current=read_json(latest,pin[1].decode());parity(read_json(candidate/'capture.json'),current);require(current['second']['sourceEpoch']==receipt['sourceEpoch'],'Activation source epoch differs from receipt');freshness(receipt)
    remote_cmd('sudo','-n','chown','-hR','root:root',remote_stage);remote_cmd('sudo','-n','chmod','0700',remote_stage)
    process=subprocess.Popen([*ssh,shlex.join(['sudo','-n','python3','-B',remote_stage+'/governed-production-frontend.py','--remote',remote_stage,backup,old_root,main,seal])],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,bufsize=1)
    receipt['entry']=entry;receipt['oldEntry']=old_entry;receipt['oldEntrySha256']=idx['files'][old_entry]['sha256'];receipt['historicalPaths']=[r['path'] for r in base['retired']];confirmed=False
    try:
        for line in process.stdout:
            line=line.strip();print(line,flush=True)
            if line in ('PROBE_NEW','PROBE_OLD'):
                try:
                    if line=='PROBE_NEW':
                        probe_release(rows,receipt,host,ca,spki,routing_root=candidate/'dist');freshness(receipt)
                    else:probe_release(idx['files'],old_receipt,host,ca,spki,old=True)
                    answer='PASS'
                except Exception as exc:print('PROBE_REJECTED: '+str(exc),flush=True);answer='FAIL'
                process.stdin.write(answer+'\n');process.stdin.flush()
            if line=='GOVERNED_ORIGIN_TRANSACTION=PASS':confirmed=True
        require(process.wait(timeout=30)==0 and confirmed,'Origin transaction not accepted; inspect journal before retry')
    finally:
        process.stdin.close()
        if process.poll() is None:process.wait(timeout=240)
    print('GOVERNED_FRONTEND_ACTIVATION=PASS');print('PRODUCTION_FINISH=HOLD_WORKLOAD_AND_ACCEPTED_RECEIPT')


# A forward attempt is separately staged and never consumes the old pending
# stage. Only a verified accepted origin record can link the local lineage.
def forward_local_path(generations,main,artifact):
    require(re.fullmatch('[a-f0-9]{40}',main) and HEX.fullmatch(artifact),'Invalid local forward identity')
    return generations/('forward-'+main+'-'+artifact[:16])

def forward_original_local(t,current,binding):
    private_stage_directory(current)
    require(not (current/'stage.lock').exists() and not (current/'accepted-generation.json').exists() and not (current/'rejected-generation.json').exists(),'Original local stage is not unaccepted')
    p=json.loads(t.regular(current/'pending.json').read_bytes());candidate=Path(p['candidate']);private_stage_directory(candidate)
    require(candidate.parent==current and candidate.name.startswith('candidate-'),'Unsafe original local candidate')
    names={'pending':current/'pending.json','receipt':candidate/'candidate-receipt.json','result':candidate/'result.json','capture':candidate/'capture.json','activation':candidate/'activation-source.json','activationRecord':candidate/'activation-record.json','postflight':candidate/('postflight-'+binding['postflight']+'.json'),'retirements':candidate/'retirements.conf'}
    actual={n:sha(t.regular(path).read_bytes()) for n,path in names.items()};require(actual==binding,'Original local stage evidence drift')
    result=json.loads(t.regular(names['result']).read_bytes());require(p['resultPin']==actual['result'] and result['receiptPin']==actual['receipt'] and result['retirementsSha256']==actual['retirements'] and t.tree_seal(t.inventory(candidate/'dist'))==result['artifactSha256'],'Original local artifact drift')
    return actual

def forward_local_current(t,generations,parent,generation,record):
    link=record['forwardSupersession'];cp=record['checkpoint'];require(link['logicalParent']==record['parentSha256']==parent and record['generation']==generation and link['publicationActivationAuthority'] is False,'Local forward lineage mismatch')
    original=local_attempt(t,generations,parent,generation,follow_forward=False)
    forward_original_local(t,original,link['originalLocalSha256'])
    current=forward_local_path(generations,cp['main'],cp['artifactSha256']);private_stage_directory(current)
    require(current!=original and json.loads(t.regular(current/'parent.json').read_bytes())=={'acceptedCheckpointSha256':parent,'generation':generation,'forwardIntentSha256':link['intentSha256'],'publicationActivationAuthority':False},'Local forward attempt identity mismatch')
    return original,current

def forward_local_link(t,generations,original,current,accepted_bytes,accepted_pin):
    record=json.loads(accepted_bytes);require(sha(accepted_bytes)==accepted_pin,'Independent forward accepted pin mismatch')
    # The full archived remote record is read on future lineage traversals.
    t.accepted_record(current/'forward-accepted.json',accepted_bytes)
    marker={'format':1,'kind':'wakilisha-local-forward-generation','acceptedCheckpointSha256':accepted_pin,'forwardIntentSha256':record['forwardSupersession']['intentSha256'],'candidateState':current.name,'publicationActivationAuthority':False}
    return t.accepted_record(original/'forward-generation.json',t.canonical_bytes(marker))

def forward_resolved_local(t,generations,original,parent,generation):
    raw=t.regular(original/'forward-generation.json').read_bytes();m=json.loads(raw)
    require(raw==t.canonical_bytes(m) and m['format']==1 and m['kind']=='wakilisha-local-forward-generation' and m['publicationActivationAuthority'] is False and HEX.fullmatch(m['acceptedCheckpointSha256']),'Invalid forward local marker')
    current=generations/m['candidateState'];require(current.parent==generations and current.resolve()==current,'Unsafe forward local path')
    accepted=t.regular(current/'forward-accepted.json').read_bytes();require(sha(accepted)==m['acceptedCheckpointSha256'],'Forward accepted archive drift');a=json.loads(accepted)
    old,expected=forward_local_current(t,generations,parent,generation,a);require(old==original and expected==current and a['forwardSupersession']['intentSha256']==m['forwardIntentSha256'],'Forward local linkage drift')
    c=a['checkpoint'];marker=json.loads(t.regular(current/'accepted-generation.json').read_bytes());require(marker=={'format':1,'kind':'wakilisha-local-accepted-generation','acceptedCheckpointSha256':m['acceptedCheckpointSha256'],'generation':generation,'sourceEpoch':c['sourceEpoch'],'receiptSha256':c['receiptSha256'],'localStageSha256':a['localStageSha256'],'publicationActivationAuthority':False},'Forward accepted local marker drift')
    return current

if __name__=='__main__':
    try:
        if sys.argv[1]=='--remote':remote(*sys.argv[2:])
        elif sys.argv[1]=='--remote-repeat':remote_repeat(*sys.argv[2:])
        elif sys.argv[1]=='--observe-repeat':
            require(os.getenv('WAKILISHA_GOVERNED_REPEAT_FINISH_MODE')=='1','Explicit repeat observation mode required')
            load('governed-repeat-finish',Path(__file__).resolve().parent).local_postflight(sys.modules[__name__],*sys.argv[2:])
        elif sys.argv[1]=='--recover-repeat':
            require(os.getenv('WAKILISHA_GOVERNED_REPEAT_FINISH_MODE')=='1','Explicit repeat recovery mode required')
            load('governed-repeat-finish',Path(__file__).resolve().parent).local_recover(sys.modules[__name__],*sys.argv[2:])
        elif sys.argv[1]=='--finish-repeat':
            require(os.getenv('WAKILISHA_GOVERNED_REPEAT_FINISH_MODE')=='1','Explicit repeat Finish mode required')
            load('governed-repeat-finish',Path(__file__).resolve().parent).local_finish(sys.modules[__name__],*sys.argv[2:])
        elif sys.argv[1]=='--repeat':
            require(os.getenv('WAKILISHA_GOVERNED_REPEAT_MODE')=='1','Explicit canonical repeat mode required')
            local_repeat(*sys.argv[2:])
        else:local(*sys.argv[1:])
    except Exception as e:print('GOVERNED_FRONTEND=HOLD: '+str(e),file=sys.stderr);sys.exit(1)
