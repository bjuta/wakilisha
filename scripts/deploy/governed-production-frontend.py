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

def request(path,host=None,ca=None,query=''):
    url=ORIGIN+path+query
    with tempfile.TemporaryDirectory() as tmp:
        body=Path(tmp)/'body';headers=Path(tmp)/'headers'
        args=['curl','-q','--silent','--show-error','--noproxy','*','--proto','=https','--connect-timeout','5','--max-time','12','--max-filesize','134217728','--header','Cache-Control: no-cache','--output',body,'--dump-header',headers,'--write-out','%{http_code}']
        if host: args+=['--resolve',DOMAIN+':443:'+host,'--cacert',ca]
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

def probe_release(rows,receipt,host,ca,spki,old=False):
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
    browser(host,spki,next((r['path'] for r in active if r['source']=='magazine'),'/'))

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
    latest=candidate/'activation-source.json';stdout=capture(['node',seo/'collect-governed-managed-sql.mjs','--collect-managed-statement',latest],timeout=180)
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
                        probe_release(rows,receipt,host,ca,spki);freshness(receipt)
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

if __name__=='__main__':
    try:
        if sys.argv[1]=='--remote':remote(*sys.argv[2:])
        else:local(*sys.argv[1:])
    except Exception as e:print('GOVERNED_FRONTEND=HOLD: '+str(e),file=sys.stderr);sys.exit(1)
