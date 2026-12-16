"""Forward transport/recovery primitives. No implicit production entry point.
All mutating entry points require reviewed pins, existing caller/refresh locks,
root-side origin lock and independent live probes. Never invoke from CI.
"""
import base64, datetime as dt, fcntl, hashlib, json, os, re, secrets, shlex, shutil, stat, subprocess, tempfile, time, zlib
from pathlib import Path
from contextlib import contextmanager
HEX=re.compile(r'[a-f0-9]{64}\Z'); LIMIT=128*1024*1024
FALSE={'publicationActivationAuthority':False}

def require(v,m):
    if not v:raise RuntimeError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def raw(x):return (json.dumps(x,sort_keys=True,separators=(',',':'))+'\n').encode()
def instant(x):
    a=dt.datetime.fromisoformat(x.replace('Z','+00:00'));require(a.tzinfo is not None,'Offset required');return a
def now():return dt.datetime.now(dt.timezone.utc).isoformat()
def pinned(t,p,pin):
    b=t.regular(Path(p)).read_bytes();require(len(b)<=LIMIT and HEX.fullmatch(pin) and sha(b)==pin,'Pinned input drift');return b
def private(p):
    p=Path(p);require(p.is_absolute() and p.resolve()==p and p.is_dir() and p.stat().st_uid==os.getuid() and not p.stat().st_mode&0o077,'Unsafe private state');return p

@contextmanager
def caller_locks(t,stage,refresh_lock):
    """Acquire in scheduler order; existing locks only, no scheduler mutation."""
    private(stage);fds=[]
    try:
        for path in (Path(refresh_lock),Path(stage)/'repeat-caller.lock'):
            fds.append(os.open(t.regular(path),os.O_RDONLY|os.O_NOFOLLOW));fcntl.flock(fds[-1],fcntl.LOCK_EX|fcntl.LOCK_NB)
        yield
    finally:
        for fd in reversed(fds):os.close(fd)

# Fresh shell must match historical raw Vite seal, not merely the restored dist.
def exact_shell(t,shell,build,compat):
    require(compat['freshBuildSha256']==build['freshBuildSha256'] and compat['restoredArtifactSha256']==build['restoredArtifactSha256'] and compat['retainedBuild'] is True and compat['productionWrites'] is False,'Build receipt mismatch')
    rows=t.inventory(Path(shell));require(t.tree_seal(rows)==build['freshBuildSha256'],'Exact fresh Vite shell unavailable; targeted shell generation required')
    forbidden={'seo-metadata-manifest.json','public-magazine-fallback.json','sitemap.xml','sitemap.html','governed-seo-inventory.json','wakilisha-accepted-prerender-index.json','wk-origin-routing-v2.json','_wk-runtime.htm','_wk-not-found.htm'}
    require(not(set(rows)&forbidden) and all(n=='index.html' or not n.endswith('/index.html') for n in rows),'Rendered SEO snapshot is not a fresh shell')
    return rows


def repository_epoch_proof(t,*,repo,parent,main,candidate,retained_rows,reviewed_paths,physical_rows,original,original_binding):
    """Read only. Build exact proof from three Git commits and retained captures.
    Caller explicitly chooses the reviewed path set. No source acquisition.
    The result is not approval, and may be reviewed after its freshness expires.
    """
    repo=Path(repo);candidate=Path(candidate);oldmain=parent['checkpoint']['main'];original=private(Path(original))
    op=t.forward_pinned(t.regular(original/'pending.json').read_bytes(),original_binding['pending']);phys=private(Path(op['candidate']))
    require(phys.parent==original and phys.name.startswith('candidate-'),'Original local candidate identity mismatch')
    post=t.forward_pinned(t.regular(phys/('postflight-'+original_binding['postflight']+'.json')).read_bytes(),original_binding['postflight']);physmain=post['main']
    require(set(reviewed_paths)==t.FORWARD_STATIC_REVIEW,'Explicit Gen12 static review required')
    def git(*args):return subprocess.check_output(['git','-C',str(repo),*args],stderr=subprocess.PIPE,timeout=30)
    require(all(re.fullmatch('[a-f0-9]{40}',m) and git('rev-parse',m).decode().strip()==m for m in (oldmain,physmain,main)),'Exact repository revisions required')
    collector='scripts/seo/collect-governed-publication-source.mjs'
    def paths(m):
        source=git('show',m+':'+collector).decode();match=re.search(r'const STATIC_INPUTS = Object\.freeze\(\[([\s\S]*?)\]\)',source)
        require(match is not None,'Static input contract not found');return re.findall(r"'([^']+)'",match[1])
    names=paths(oldmain);require(names==paths(physmain)==paths(main) and len(names)==len(set(names)),'Static authority allowlist changed')
    manifest=[{'path':n,'acceptedSha256':sha(git('show',oldmain+':'+n)),'physicalSha256':sha(git('show',physmain+':'+n)),'successorSha256':sha(git('show',main+':'+n))} for n in names]
    priorpath=Path(json.loads(base64.b64decode(parent['records']['localPending'],validate=True))['candidate']);private(priorpath);private(candidate)
    get=lambda p:t.regular(p).read_bytes()
    proof={'format':1,'kind':'wakilisha-forward-repository-epoch-v1','main':main,'acceptedMain':oldmain,'physicalMain':physmain,'staticInputs':manifest,**FALSE}
    for key,p in [('oldCapture',priorpath/'capture.json'),('physicalCapture',phys/'capture.json'),('physicalReceipt',phys/'candidate-receipt.json'),('newCapture',candidate/'capture.json'),('scan',candidate/'second-scan.json'),('oldInventory',priorpath/'dist/governed-seo-inventory.json'),('physicalInventory',phys/'dist/governed-seo-inventory.json'),('newInventory',candidate/'dist/governed-seo-inventory.json'),('oldFallback',priorpath/'dist/public-magazine-fallback.json'),('newFallback',candidate/'dist/public-magazine-fallback.json')]:proof[key]=t.forward_proof_blob(get(p))
    prior=json.loads(base64.b64decode(parent['records']['candidateReceipt'],validate=True));r=json.loads(get(candidate/'candidate-receipt.json'));s=json.loads(get(candidate/'result.json'));rows=t.inventory(candidate/'dist')
    t.forward_repository_epoch(parent,main,prior,r,s,retained_rows,rows,proof,physical_rows=physical_rows,original_local=original_binding,postflight=post)
    return proof

def origin_callbacks(c):
    """Callbacks shared by the real embedded dispatcher and activation adapter."""
    def dump():return c.capture(['nginx','-T'],timeout=30)
    def validate():c.capture(['nginx','-t'],timeout=30);c.capture(['systemctl','is-active','--quiet','nginx'],timeout=30)
    def reload():c.capture(['systemctl','reload','nginx'],timeout=30)
    return dump,validate,reload

def stage_forward(c,t,*,repo,stage,accepted_bytes,parent_pin,original_binding,shell,build,compat,env,main,retained_rows,physical_rows,reviewed_static_paths=None):
    """Caller holds locks. Stage in scratch using existing JS source validators.
    No activation capture here: that is independent and obtained near activation.
    Keep the scratch evidence; copy the candidate into its final identity path.
    """
    require(not os.getenv('CI') and not os.getenv('GITHUB_ACTIONS'),'Live source stage forbidden in CI')
    stage=private(stage);repo=Path(repo);shell=Path(shell);exact_shell(t,shell,build,compat)
    require(sha(accepted_bytes)==parent_pin and HEX.fullmatch(parent_pin),'Accepted parent pin mismatch')
    parent=json.loads(accepted_bytes);g=parent.get('generation',1)+1;gens=stage/'generations'
    original=c.local_attempt(t,gens,parent_pin,g,follow_forward=False);c.forward_original_local(t,original,original_binding)
    scratch=Path(tempfile.mkdtemp(prefix='forward-stage-',dir=gens)).resolve()
    # Explicit override retains all canonical accepted-local evidence checks.
    staged=c.stage_repeat(t,repo,stage,shell,accepted_bytes,parent_pin,env,main=main,forward_state=scratch,forward_original_binding=original_binding)
    require(staged['status']=='staged','Forward stage not staged')
    candidate=Path(staged['candidate']);private(candidate);require(candidate.parent==scratch,'Unsafe scratch candidate')
    p=json.loads(t.regular(scratch/'pending.json').read_bytes());r=json.loads(t.regular(candidate/'candidate-receipt.json').read_bytes());s=json.loads(t.regular(candidate/'result.json').read_bytes());rows=t.inventory(candidate/'dist')
    require(not s.get('retirementEvidenceSha256') and sha(t.regular(candidate/'retirements.conf').read_bytes())==s['retirementsSha256'] and t.tree_seal(rows)==s['artifactSha256'],'Fresh stage integrity or retirement mismatch')
    transition=None
    if r['sourceEpoch']==parent['checkpoint']['sourceEpoch']:
        require(s.get('codeOnlyReuse') is True,'Same-epoch stage is not code-only reuse')
    else:
        require(reviewed_static_paths is not None and s['retirementsSha256']==original_binding['retirements'],'Repository epoch transition requires explicit review and identical retirement plan')
        transition=repository_epoch_proof(t,repo=repo,parent=parent,main=main,candidate=candidate,retained_rows=retained_rows,reviewed_paths=reviewed_static_paths,physical_rows=physical_rows,original=original,original_binding=original_binding)
    t.forward_artifact_delta(retained_rows,rows,transition is not None)
    bridge,successor=t.forward_pair(physical_rows,rows);require(t.forward_rows_pin(bridge)==compat['reverseFixtureRowsSha256'],'Reverse compatibility changed')
    current=c.forward_local_path(gens,main,s['artifactSha256']);require(not current.exists() and not current.is_symlink(),'Existing forward stage; review instead of retry');current.mkdir(mode=0o700)
    final=current/candidate.name;shutil.copytree(candidate,final);require(t.inventory(final)==t.inventory(candidate),'Stage copy mismatch');require(p['candidate']==str(candidate) and p['resultPin']==sha(t.regular(final/'result.json').read_bytes()),'Scratch pending mismatch')
    t.accepted_record(current/'stage-provenance.json',raw({'scratch':str(scratch),'scratchPendingSha256':sha(t.regular(scratch/'pending.json').read_bytes()),'artifactSha256':s['artifactSha256'],'main':main,**FALSE}));t.accepted_record(current/'pending.json',raw({**p,'candidate':str(final)}));c.forward_original_local(t,original,original_binding)
    if transition is not None:t.accepted_record(current/'epoch-transition.json',raw(transition))
    return current,final,rows,bridge,successor

def bind_stage(t,current,intent,intent_pin,generation):
    require(sha(t.canonical_bytes(intent))==intent_pin,'Independent intent pin mismatch');require(current.name=='forward-'+intent['main']+'-'+intent['artifactSha256'][:16],'Stage identity mismatch')
    proof=current/'epoch-transition.json'
    require(proof.exists()==('epochTransition' in intent),'Local repository epoch proof missing or unexpected')
    if 'epochTransition' in intent:require(t.regular(proof).read_bytes()==raw(intent['epochTransition']),'Local repository epoch proof differs from intent')
    return t.accepted_record(current/'parent.json',t.canonical_bytes({'acceptedCheckpointSha256':intent['logicalParent'],'generation':generation,'forwardIntentSha256':intent_pin,**FALSE}))

def activation_source(c,t,receipt_bytes,capture_bytes,activation_bytes):
    r,s,a=map(json.loads,(receipt_bytes,capture_bytes,activation_bytes));c.parity(s,a)
    require(all(x['kind']=='wakilisha-governed-public-projection' and x['publicationActivationAuthority'] is False and x['first']['sourceEpoch']==x['second']['sourceEpoch']==r['sourceEpoch'] for x in (s,a)),'Source envelope binding mismatch')
    first=instant(r['capturedAt']);second=instant(a['second']['capturedAt']);deadline=min(instant(r['sourceEvidenceValidUntil']),instant(a['validUntil']))
    require(s['second']['capturedAt']==r['capturedAt'] and s['validUntil']==r['sourceEvidenceValidUntil'] and first<=second<deadline and deadline-first<=dt.timedelta(minutes=15),'Source interval mismatch')
    def fresh():require(second<=dt.datetime.now(dt.timezone.utc)<deadline,'Independent source expired')
    fresh();return fresh,deadline.isoformat()

# Linux Nginx worker identity includes boot id + PID start ticks, not PID alone.
def linux_workers(proc=Path('/proc'),master=None):
    proc=Path(proc)
    if master is None:master=int(subprocess.check_output(['systemctl','show','--property=MainPID','--value','nginx'],timeout=10).strip())
    require(type(master) is int and master>1,'Nginx master missing')
    boot=(proc/'sys/kernel/random/boot_id').read_text().strip();require(re.fullmatch(r'[a-f0-9-]{36}',boot),'Boot identity unavailable')
    def info(p):
        text=(p/'stat').read_text();fields=text[text.rindex(')')+2:].split();return int(fields[1]),int(fields[19]),(p/'cmdline').read_bytes().replace(b'\0',b' ').strip()
    _,start,title=info(proc/str(master));require(title.startswith(b'nginx: master process'),'Unexpected master process')
    workers={};closing=[]
    for p in proc.iterdir():
        if not p.name.isdecimal():continue
        try:ppid,ticks,title=info(p)
        except (FileNotFoundError,ProcessLookupError):continue
        except PermissionError:raise RuntimeError('Cannot prove worker inventory')
        if ppid==master and title.startswith(b'nginx: worker process'):
            ident=str(p.name)+':'+str(ticks);workers[ident]=True
            if b'shutting down' in title:closing.append(ident)
    require(workers,'No live worker cohort')
    return {'master':boot+':'+str(master)+':'+str(start),'workers':sorted(workers),'closing':sorted(closing)}

def drain_workers(before,snapshot,*,timeout=45,clock=time.monotonic,sleep=time.sleep):
    require(before['workers'] and timeout>0 and timeout<=120,'Invalid worker drain bound');end=clock()+timeout;stable=None
    while clock()<end:
        x=snapshot();require(x['master']==before['master'],'Nginx master changed')
        if x['workers'] and not x['closing'] and not(set(x['workers'])&set(before['workers'])):
            if stable==x:return x
            stable=x
        else:stable=None
        sleep(min(.25,max(0,end-clock())))
    raise RuntimeError('Nginx original worker drain unproven')

# Atomic phase receipts live alongside the new journal, not historical Gen12.
class Phases:
    def __init__(self,t,child,intent_pin):self.t=t;self.child=Path(child);self.pin=intent_pin
    def records(self):
        result=[];prev=None
        for p in sorted(self.child.glob('phase-*.json')):
            b=self.t.regular(p).read_bytes();x=json.loads(b);i=len(result)+1
            require(p.name==f'phase-{i:03d}.json' and b==raw(x) and x['sequence']==i and x['previousSha256']==prev and x['intentSha256']==self.pin and x['publicationActivationAuthority'] is False,'Phase chain torn or conflicting')
            instant(x['at']);require(not result or instant(result[-1]['at'])<=instant(x['at']),'Phase chronology drift');result.append(x);prev=sha(b)
        return result
    def add(self,event,**fields):
        prior=self.records();require(len(prior)<64,'Phase budget exceeded');x={'sequence':len(prior)+1,'previousSha256':sha(raw(prior[-1])) if prior else None,'intentSha256':self.pin,'at':now(),'event':event,'data':fields,**FALSE};self.t.accepted_record(self.child/f'phase-{len(prior)+1:03d}.json',raw(x));return x

class DrainedSwitch:
    def __init__(self,t,switch,child,intent_pin,source_pin,deadline,snapshot,drain=drain_workers):self.t=t;self.switch=switch;self.phases=Phases(t,child,intent_pin);self.source_pin=source_pin;self.deadline=deadline;self.snapshot=snapshot;self.drain=drain;self.count=0;self.bridge_workers=None
    def activate(self,site,candidate,expected,validate,reload,probe,rollback_probe):
        self.count+=1;require(self.count in (1,2),'Unexpected third switch');label=('bridge','successor')[self.count-1];phase=self.phases
        if label=='successor':require(self.bridge_workers is not None and self.snapshot()==self.bridge_workers,'Bridge worker cohort changed before successor exposure')
        phase.add(label+'-switch-intent',before=expected,after=sha(candidate),activationSourceSha256=self.source_pin,validUntil=self.deadline)
        calls=0;last=None
        def rr():
            nonlocal calls,last
            calls+=1;require(calls<=2,'Unexpected reload');old=self.snapshot();kind=label+('-reload' if calls==1 else '-rollback-reload');phase.add(kind+'-start',workers=old);reload();last=self.drain(old,self.snapshot);phase.add(kind+'-drained',workers=last)
        def pp():
            require(calls==1 and last is not None and self.snapshot()==last,'Worker cohort drift');probe();require(self.snapshot()==last,'Worker cohort changed during probe');require(instant(now())<instant(self.deadline),'Source expired during probe');phase.add(label+'-probe-passed',config=sha(candidate),workers=last,activationSourceSha256=self.source_pin,validUntil=self.deadline)
            if label=='bridge':self.bridge_workers=last
        def rb():
            if calls:require(calls==2 and last is not None and self.snapshot()==last,'Rollback worker drain unproven')
            rollback_probe();phase.add(label+'-rollback-probe-passed',config=expected,workers=self.snapshot())
        return self.switch.activate(site,candidate,expected,validate,rr,pp,rb)

# Sealed immutable root materialization. No overwrite/reuse of an existing root.
def materialize(t,dest,rows,*sources):
    dest=Path(dest);require(dest.is_absolute() and dest.resolve()==dest and not dest.exists() and not dest.is_symlink(),'Existing or unsafe release root');tmp=Path(tempfile.mkdtemp(prefix='.forward-materialize-',dir=dest.parent))
    for n,v in rows.items():
        require(n.isascii() and not n.startswith('/') and all(a not in ('','.','..') for a in n.split('/')),'Unsafe artifact path')
        source=next((Path(s)/n for s in sources if (Path(s)/n).is_file() and not (Path(s)/n).is_symlink() and sha(t.regular(Path(s)/n).read_bytes())==v['sha256']),None);require(source is not None,'Artifact source missing: '+n)
        data=t.regular(source).read_bytes();require(sha(data)==v['sha256'] and len(data)==v['size'],'Copy drift');p=tmp/n;p.parent.mkdir(parents=True,exist_ok=True)
        with p.open('xb') as f:f.write(data);f.flush();os.fchmod(f.fileno(),0o444);os.fsync(f.fileno())
    require(t.inventory(tmp)==rows,'Materialized root drift');
    for p in sorted((x for x in tmp.rglob('*') if x.is_dir()),key=lambda x:len(x.parts),reverse=True):
        p.chmod(0o555);fd=os.open(p,os.O_RDONLY|os.O_DIRECTORY);os.fsync(fd);os.close(fd)
    # Darwin may require write permission on the directory being renamed.
    # Keep the unpublished root private (0700) until it has its final name.
    # The caller holds the origin lock; no configuration points here yet.
    fd=os.open(tmp,os.O_RDONLY|os.O_DIRECTORY|os.O_NOFOLLOW)
    try:
        require(stat.S_IMODE(os.fstat(fd).st_mode)==0o700,'Temporary release root not private')
        os.fsync(fd)
        require(not dest.exists() and not dest.is_symlink(),'Release root appeared during copy')
        os.rename(tmp,dest)
        st=dest.lstat();held=os.fstat(fd)
        require((st.st_dev,st.st_ino)==(held.st_dev,held.st_ino),'Release root identity drift')
        os.fchmod(fd,0o555);os.fsync(fd)
        require(t.inventory(dest)==rows and stat.S_IMODE(dest.lstat().st_mode)==0o555,'Published release root drift')
        for p in dest.rglob('*'):
            st=p.lstat();require((stat.S_ISDIR(st.st_mode) and stat.S_IMODE(st.st_mode)==0o555) or (stat.S_ISREG(st.st_mode) and stat.S_IMODE(st.st_mode)==0o444),'Published release permissions drift')
        parent_fd=os.open(dest.parent,os.O_RDONLY|os.O_DIRECTORY)
        try:os.fsync(parent_fd)
        finally:os.close(parent_fd)
    finally:os.close(fd)
    # A failure after rename leaves a fenced root. Never overwrite or retry it.
    return dest

# Recovery classification is conservative: unknown/torn/mixed state cannot resume.
def classify(configured,serving,events,has_result,has_accepted):
    require(configured in ('original','bridge','successor') and serving in ('original','bridge','successor','mixed','unknown'),'Unknown origin identity')
    if serving!=configured:return 'HOLD_DISK_WORKER_MISMATCH'
    names=[x['event'] for x in events];exposed='successor-switch-intent' in names
    if has_accepted:return 'REPLAY_ACCEPTED' if serving=='successor' and has_result else 'HOLD_ACCEPTED_DRIFT'
    if has_result:return 'OBSERVE_ONLY' if serving=='successor' and 'successor-probe-passed' in names else 'HOLD_RESULT_DRIFT'
    if serving=='successor':return 'RECONCILE_RESULT_ONLY' if 'successor-probe-passed' in names and 'successor-rollback-reload-start' not in names else 'REVIEW_BRIDGE_RECOVERY'
    if serving=='bridge':return 'HOLD_BRIDGE_RETAINED' # never blindly replay a switch
    return 'HOLD_UNSAFE_ORIGINAL' if exposed else 'HOLD_ORIGINAL_RETAINED'

def inspect_recovery(t,*,state,site,child,intent,intent_pin,parent_pin,candidate_rows,receipt_bytes,result_bytes,dump,validate,serving_probe,snapshot):
    """Shared lock; authenticated direct/public probe identifies a single root.
    Probe must not infer worker state from nginx -T or configured bytes.
    """
    fd=os.open(t.regular(state/'origin.lock'),os.O_RDONLY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_SH|fcntl.LOCK_NB);chain,pending=t.read_accepted_chain(state);accepted=chain[-1][2]==child;parent,pin,_=chain[-2] if accepted else chain[-1];require(pin==parent_pin,'Logical parent changed')
        original,(bridge,successor)=t.forward_validate_intent(state,child,parent,pin,intent,candidate_rows,receipt_bytes,result_bytes);require(accepted or set(pending)=={original,child},'Ambiguous interrupted attempt')
        require(pinned(t,child/'forward-intent.json',intent_pin)==t.canonical_bytes(intent),'Intent drift');approval=t.regular(child/'forward-approval.json').read_bytes();t.forward_approval(approval,sha(approval),intent_pin)
        confs={'original':t.regular(original/'candidate.conf').read_bytes()};confs['bridge']=t.forward_config(confs['original'],Path(intent['physicalRoot']),Path(intent['bridgeRoot']));confs['successor']=t.forward_config(confs['bridge'],Path(intent['bridgeRoot']),Path(intent['release']))
        rows={'original':intent['physicalRows'],'bridge':bridge,'successor':successor};roots={'original':intent['physicalRoot'],'bridge':intent['bridgeRoot'],'successor':intent['release']}
        def inventory():require(all(t.inventory(Path(roots[n]))==v for n,v in rows.items()),'Recovery immutable inventory drift')
        inventory();b=t.regular(site).read_bytes();config=next((n for n,v in confs.items() if b==v),None);require(config,'Unknown configured site');d=dump();t.verify_full_dump_transition(d,intent['siteSection'],t.regular(original/'before.conf').read_bytes(),b,parent['activeNginxDumpSha256']);validate()
        journal={}
        for p in sorted(child.iterdir()):
            require(p.is_file() and not p.is_symlink(),'Unexpected recovery journal entry');data=t.regular(p).read_bytes();require(len(data)<=LIMIT,'Oversized journal');journal[p.name]=sha(data)
            require(p.name in {'forward-intent.json','forward-approval.json','parent.json','plan.json','forward-bridge.json','before.conf','candidate.conf','pending.json','result.json','accepted.json','forward-product.json','workload-acceptance.json','recovery-result-proof.json'} or re.fullmatch(r'phase-[0-9]{3}\.json',p.name),'Unknown or torn journal file')
            if p.suffix=='.json':json.loads(data) # torn journal HOLD; never rewrite
        events=Phases(t,child,intent_pin).records();workers=snapshot();serving=serving_probe(rows,roots,workers);require(snapshot()==workers and not workers['closing'],'Recovery worker state changed or draining');inventory();require(dump()==d and t.regular(site).read_bytes()==b and {p.name:sha(t.regular(p).read_bytes()) for p in child.iterdir()}==journal,'Origin changed during recovery inspection')
        decision=classify(config,serving,events,'result.json' in journal,accepted)
        value={'format':1,'kind':'forward-recovery-inspection','intentSha256':intent_pin,'parentSha256':parent_pin,'configured':config,'serving':serving,'workers':workers,'journalSha256':journal,'nginxDumpSha256':sha(d),'decision':decision,**FALSE}
        if decision in ('OBSERVE_ONLY','RECONCILE_RESULT_ONLY','REPLAY_ACCEPTED'):
            proof=[x for x in events if x['event']=='successor-probe-passed'];r=json.loads(receipt_bytes)
            require(len(proof)==1 and not any(x['event'].startswith('successor-rollback') or x['event']=='recovery-bridge-intent' for x in events),'Missing or contradicted original activation proof')
            q=proof[0];require(q['data']['config']==intent['successorConfigSha256'] and HEX.fullmatch(q['data']['activationSourceSha256']) and instant(r['capturedAt'])<=instant(q['at'])<min(instant(r['sourceEvidenceValidUntil']),instant(q['data']['validUntil'])),'Original activation proof invalid')
            value['activationProof']={'intentSha256':intent_pin,'activationSourceSha256':q['data']['activationSourceSha256'],'recordedActivationAt':q['at'],'phaseSha256':sha(raw(q))}
        return value
    finally:os.close(fd)

# A result may only be reconstructed from a durable original probe event, not
# from a fresh timestamp. Recovery requires an independently approved snapshot.
def recover_result(t,*,state,site,child,intent,intent_pin,parent_pin,candidate_rows,receipt_bytes,result_bytes,inspection,inspection_pin,approval,approval_pin,activation_source_pin,dump,validate,probe_successor,snapshot):
    require(sha(raw(inspection))==inspection_pin and sha(approval)==approval_pin and json.loads(approval)=={'format':1,'kind':'forward-recovery-approval','decision':'reconcile-result-only','inspectionSha256':inspection_pin,**FALSE},'Independent recovery approval required');require(inspection['decision']=='RECONCILE_RESULT_ONLY','Recovery decision not permitted')
    fd=os.open(t.regular(state/'origin.lock'),os.O_RDONLY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB);chain,pending=t.read_accepted_chain(state);parent,pin,_=chain[-1];require(pin==parent_pin,'Recovery parent changed');original,(bridge,successor)=t.forward_validate_intent(state,child,parent,pin,intent,candidate_rows,receipt_bytes,result_bytes);require(set(pending)=={original,child},'Ambiguous recovery')
        require({p.name:sha(t.regular(p).read_bytes()) for p in child.iterdir()}==inspection['journalSha256'] and not (child/'result.json').exists(),'Recovery journal drift')
        events=Phases(t,child,intent_pin).records();proof=[x for x in events if x['event']=='successor-probe-passed'];require(len(proof)==1 and not any(x['event'].startswith('successor-rollback') for x in events),'Missing original successful probe proof');q=proof[0];r=json.loads(receipt_bytes);require(all((child/n).is_file() for n in ('forward-bridge.json','before.conf','candidate.conf','pending.json','parent.json','plan.json')),'Incomplete canonical journal; no result reconciliation');p=json.loads(t.regular(child/'pending.json').read_bytes());b=json.loads(t.regular(child/'forward-bridge.json').read_bytes());require(p['site']==str(site) and p['oldRoot']==intent['bridgeRoot'] and p['release']==intent['release'] and p['candidateArtifactSha256']==intent['artifactSha256'] and p['beforeSha256']==intent['bridgeConfigSha256']==sha(t.regular(child/'before.conf').read_bytes()) and p['candidateSha256']==intent['successorConfigSha256']==sha(t.regular(child/'candidate.conf').read_bytes()) and p['nginxDumpSha256']==b['bridgeDumpSha256'] and b['intentSha256']==intent_pin,'Recovery pending journal mismatch');require(q['data']['activationSourceSha256']==activation_source_pin and q['data']['config']==intent['successorConfigSha256'] and instant(r['capturedAt'])<=instant(q['at'])<min(instant(r['sourceEvidenceValidUntil']),instant(q['data']['validUntil'])),'Historical activation outside original freshness')
        require(snapshot()==inspection['workers']==q['data']['workers'] and not inspection['workers']['closing'],'Original worker proof changed');require(sha(t.regular(site).read_bytes())==intent['successorConfigSha256'] and sha(dump())==inspection['nginxDumpSha256'],'Configured state drift');require(t.inventory(Path(intent['release']))==successor and t.inventory(Path(intent['bridgeRoot']))==bridge and t.inventory(Path(intent['physicalRoot']))==intent['physicalRows'],'Recovery inventory drift');validate();probe_successor();require(snapshot()==inspection['workers'] and sha(dump())==inspection['nginxDumpSha256'] and {p.name:sha(t.regular(p).read_bytes()) for p in child.iterdir()}==inspection['journalSha256'],'Recovery observation drift')
        value={'result':'origin-probe-passed','configSha256':intent['successorConfigSha256'],'release':intent['release'],'retainedAssets':len(set(successor)-set(candidate_rows)),**FALSE};t.accepted_record(child/'recovery-result-proof.json',raw({'inspectionSha256':inspection_pin,'approvalSha256':approval_pin,'historicalActivationAt':q['at'],'probePhaseSha256':sha(raw(q)),**FALSE}));t.accepted_record(child/'result.json',t.canonical_bytes(value));return q['at']
    finally:os.close(fd)

# Bounded SSH RPC framing. Exact host key and identity; no TTY, shell input,
# background process, or implicit retries. The remote bootstrap accepts one
# sealed source program; its probe calls synchronously demand matching replies.
import select
def write_all(writer,b,timeout=240):
    view=memoryview(b);end=time.monotonic()+timeout
    while view:
        remaining=end-time.monotonic();require(remaining>0 and select.select([],[writer],[],remaining)[1],'Transport write timeout');n=os.write(writer.fileno(),view[:4096]);require(n>0,'Transport write failed');view=view[n:]

class Frames:
    def __init__(self,reader,writer,timeout=240):self.reader=reader;self.writer=writer;self.timeout=timeout;self.buf=b''
    def send(self,x):
        b=raw(x);require(len(b)<=LIMIT,'Oversized frame');write_all(self.writer,b)
    def recv(self):
        end=time.monotonic()+self.timeout
        while b'\n' not in self.buf:
            remaining=end-time.monotonic();require(remaining>0 and select.select([self.reader],[],[],remaining)[0],'Transport frame timeout');b=os.read(self.reader.fileno(),65536);require(b,'Transport disconnected');self.buf+=b;require(len(self.buf)<=LIMIT,'Oversized frame')
        b,self.buf=self.buf.split(b'\n',1);x=json.loads(b);require(isinstance(x,dict),'Invalid frame');return x

def exchange(frames,request,probe,nonce):
    frames.send({'kind':'request','nonce':nonce,'payload':request});seq=0
    while True:
        x=frames.recv();require(x.get('nonce')==nonce and x.get('sequence')==seq+1,'Stale or out-of-order transport response');seq+=1
        if x.get('kind')=='result':return x['payload']
        require(x.get('kind')=='probe' and x.get('name') in ('original','bridge','successor','bridge-assets','identify-serving'),'Unexpected transport response')
        try:answer=probe(x['name'],x.get('payload'));ok=True
        except Exception:answer=None;ok=False
        frames.send({'kind':'probe-response','nonce':nonce,'sequence':seq,'ok':ok,'payload':answer})

class RemoteFrames:
    def __init__(self,frames):self.frames=frames;x=frames.recv();require(x.get('kind')=='request' and isinstance(x.get('nonce'),str) and re.fullmatch('[a-f0-9]{32}',x['nonce']),'Invalid request');self.nonce=x['nonce'];self.request=x['payload'];self.seq=0
    def probe(self,name,payload=None):
        self.seq+=1;self.frames.send({'kind':'probe','nonce':self.nonce,'sequence':self.seq,'name':name,'payload':payload});r=self.frames.recv();require(r.get('kind')=='probe-response' and r.get('nonce')==self.nonce and r.get('sequence')==self.seq and r.get('ok') is True,'Probe rejected or disconnected');return r.get('payload')
    def result(self,value):self.seq+=1;self.frames.send({'kind':'result','nonce':self.nonce,'sequence':self.seq,'payload':value})

def ssh_exchange(*,host,user,key,known_hosts,program,program_pin,request,probe,stderr):
    """Callable transport, not a CLI. Caller must explicitly review authority.
    Program is independently pinned and sent in a framed stdin prefix, avoiding
    command-line length limits. On disconnect no retry or guessed outcome.
    """
    require(not os.getenv('CI') and not os.getenv('GITHUB_ACTIONS'),'Production transport forbidden in CI')
    require(re.fullmatch(r'[A-Za-z0-9.-]+',host) and re.fullmatch(r'[a-z_][a-z0-9_-]*',user),'Unsafe SSH destination');require(sha(program)==program_pin and len(program)<=8*1024*1024,'Remote program pin mismatch')
    for p in (key,known_hosts):require(Path(p).is_absolute() and Path(p).is_file() and not Path(p).is_symlink(),'Established SSH identity/trust required')
    # No buffered stdin read-ahead: the same stream carries later probes.
    boot="""import os,hashlib
h=b''
while not h.endswith(b'\\n'):
 q=os.read(0,1)
 if not q or len(h)>12: raise RuntimeError('Invalid program header')
 h+=q
n=int(h);assert 0<n<=8388608
b=bytearray()
while len(b)<n:
 q=os.read(0,min(65536,n-len(b)))
 if not q:raise RuntimeError('Program truncated')
 b.extend(q)
assert hashlib.sha256(b).hexdigest()=="""+repr(program_pin)+"\nexec(compile(bytes(b),'<pinned-forward-remote>','exec'))"
    command=shlex.join(['sudo','-n','python3','-u','-B','-c',boot]);args=['ssh','-T','-i',str(key),'-o','IdentitiesOnly=yes','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','UserKnownHostsFile='+str(known_hosts),'-o','ConnectTimeout=15','-o','ServerAliveInterval=10','-o','ServerAliveCountMax=3',user+'@'+host,command]
    with subprocess.Popen(args,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=stderr,bufsize=0) as p:
        try:
            write_all(p.stdin,str(len(program)).encode()+b'\n');write_all(p.stdin,program);result=exchange(Frames(p.stdout,p.stdin),request,probe,secrets.token_hex(16));p.stdin.close();require(p.wait(timeout=30)==0,'Remote result exit mismatch');return result
        except BaseException:
            # EOF lets remote synchronous probe fail; do not send a kill/retry
            # command to a possibly still-running origin transaction.
            p.stdin.close()
            try:p.wait(timeout=300)
            except subprocess.TimeoutExpired:p.kill();p.wait();raise RuntimeError('Transport outcome unknown; inspect retained journal')
            raise

def probe_runtime(c,rows,names,host,ca):
    """Independent direct/public cache-busted runtime checks; no writes."""
    import urllib.parse
    query='?wk_acceptance='+str(time.time_ns())
    for n in sorted(set(names)):
        require(n in rows and n.isascii() and not n.startswith('/') and all(a not in ('','.','..') for a in n.split('/')),'Unsafe runtime probe')
        for target in (host,None):c.checked_body('/'+urllib.parse.quote(n,safe='/'),rows[n]['sha256'],target,ca,query)

def remote_activate(t,s,c,*,state,site,site_section,child,intent,intent_pin,approval,approval_pin,candidate_root,capture_bytes,activation_bytes,receipt_bytes,result_bytes,package_seal,package_root,probe,snapshot=linux_workers):
    """Root-side adapter; caller uploads a sealed private package and supplies
    separately approved intent. Uses canonical transaction, not a second deployer.
    No CLI or call to this function in the local review runner.
    """
    require(os.geteuid()==0 and not os.getenv('CI') and not os.getenv('GITHUB_ACTIONS'),'Root origin operation required');state=private(state);package_root=private(package_root);candidate_root=Path(candidate_root);child=Path(child);site=Path(site)
    require(candidate_root==package_root/'dist' and t.tree_seal(t.inventory(package_root))==package_seal,'Transfer seal mismatch');require(sha(t.canonical_bytes(intent))==intent_pin,'Intent pin mismatch');t.forward_approval(approval,approval_pin,intent_pin)
    require(all(t.regular(package_root/n).read_bytes()==b for n,b in [('capture.json',capture_bytes),('activation-source.json',activation_bytes),('candidate-receipt.json',receipt_bytes),('result.json',result_bytes)]),'Transfer source bytes mismatch')
    rows=t.inventory(candidate_root);fresh,deadline=activation_source(c,t,receipt_bytes,capture_bytes,activation_bytes);sp=sha(activation_bytes)
    if 'epochTransition' in intent:require(capture_bytes==t.forward_proof_bytes(intent['epochTransition']['newCapture']),'Forward activation capture differs from epoch proof')
    dump,validate,reload=origin_callbacks(c)
    fd=os.open(t.regular(state/'origin.lock'),os.O_RDONLY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB);chain,pending=t.read_accepted_chain(state);parent,pin,_=chain[-1];require(pin==intent['logicalParent'],'Parent drift');original,(bridge,successor)=t.forward_validate_intent(state,child,parent,pin,intent,rows,receipt_bytes,result_bytes);require(pending==[original] and not child.exists(),'Unresolved attempt');physical=Path(intent['physicalRoot']);require(t.inventory(physical)==intent['physicalRows'],'Serving physical drift');require(site==Path(intent['site']) and site_section==intent['siteSection'] and sha(t.regular(site).read_bytes())==intent['physicalConfigSha256'],'Serving config drift');t.verify_full_dump_transition(dump(),site_section,t.regular(original/'before.conf').read_bytes(),t.regular(site).read_bytes(),parent['activeNginxDumpSha256']);fresh();materialize(t,Path(intent['bridgeRoot']),bridge,physical,candidate_root);materialize(t,Path(intent['release']),successor,candidate_root,physical);fresh()
    finally:os.close(fd)
    # Canonical primitive rechecks all root, journal and config preimages under
    # exclusive lock. Competing work in the gap can only fence this operation.
    switch=DrainedSwitch(t,s,child,intent_pin,sp,deadline,snapshot)
    result=t.activate_forward_repeat(switch,state=state,site=site,site_section=site_section,child=child,intent=intent,approval_bytes=approval,approval_pin=approval_pin,candidate_rows=rows,receipt_bytes=receipt_bytes,result_bytes=result_bytes,dump=dump,validate=validate,reload=reload,probe_original=lambda:probe('original'),probe_bridge=lambda:probe('bridge'),probe_successor=lambda:probe('successor'),fresh=fresh)
    phases=Phases(t,child,intent_pin).records();proof=[p for p in phases if p['event']=='successor-probe-passed'];require(len(proof)==1,'Missing durable activation time');return {**result,'recordedActivationAt':proof[0]['at'],'phaseSha256':sha(raw(proof[0])),'activationSourceSha256':sp}

def recover_bridge(t,s,*,state,site,child,intent,intent_pin,parent_pin,candidate_rows,receipt_bytes,result_bytes,inspection,inspection_pin,approval,approval_pin,dump,validate,reload,probe_bridge,probe_successor,snapshot,drain=drain_workers):
    """Explicit inverse to the paired bridge, never to original Gen12.
    A failed recovery remains pending; no new attempt or accepted record.
    """
    require(sha(raw(inspection))==inspection_pin and sha(approval)==approval_pin and json.loads(approval)=={'format':1,'kind':'forward-recovery-approval','decision':'restore-compatible-bridge','inspectionSha256':inspection_pin,**FALSE},'Independent recovery approval required');require(inspection['decision']=='REVIEW_BRIDGE_RECOVERY' and inspection['configured']==inspection['serving']=='successor','Recovery requires independently identified successor')
    fd=os.open(t.regular(state/'origin.lock'),os.O_RDONLY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB);chain,pending=t.read_accepted_chain(state);parent,pin,_=chain[-1];require(pin==parent_pin,'Recovery parent changed');original,(bridge,successor)=t.forward_validate_intent(state,child,parent,pin,intent,candidate_rows,receipt_bytes,result_bytes);require(set(pending)=={original,child},'Ambiguous recovery')
        require({p.name:sha(t.regular(p).read_bytes()) for p in child.iterdir()}==inspection['journalSha256'] and not (child/'result.json').exists(),'Recovery journal drift');require(snapshot()==inspection['workers'] and not inspection['workers']['closing'] and sha(dump())==inspection['nginxDumpSha256'],'Recovery configuration or worker drift')
        b=t.regular(original/'candidate.conf').read_bytes();bridgeconf=t.forward_config(b,Path(intent['physicalRoot']),Path(intent['bridgeRoot']));after=t.forward_config(bridgeconf,Path(intent['bridgeRoot']),Path(intent['release']));require(t.regular(site).read_bytes()==after,'Recovery site drift')
        def parity():require(t.inventory(Path(intent['physicalRoot']))==intent['physicalRows'] and t.inventory(Path(intent['bridgeRoot']))==bridge and t.inventory(Path(intent['release']))==successor,'Recovery artifact drift')
        parity();validate();probe_successor();require(snapshot()==inspection['workers'] and sha(dump())==inspection['nginxDumpSha256'],'Recovery preimage drift');phase=Phases(t,child,intent_pin);phase.add('recovery-bridge-intent',inspectionSha256=inspection_pin,approvalSha256=approval_pin)
        def rr():old=snapshot();phase.add('recovery-reload-start',workers=old);reload();new=drain(old,snapshot);phase.add('recovery-reload-drained',workers=new)
        def bp():parity();require(t.regular(site).read_bytes()==bridgeconf,'Bridge recovery config drift');t.verify_full_dump_transition(dump(),intent['siteSection'],after,bridgeconf,inspection['nginxDumpSha256']);probe_bridge();phase.add('recovery-bridge-probe-passed',workers=snapshot())
        def sp():parity();require(t.regular(site).read_bytes()==after and sha(dump())==inspection['nginxDumpSha256'],'Recovery inverse drift');probe_successor();phase.add('recovery-successor-probe-passed',workers=snapshot())
        s.activate(site,bridgeconf,sha(after),validate,rr,bp,sp);return {'status':'bridge-restored-pending-review','intentSha256':intent_pin,**FALSE}
    finally:os.close(fd)

# Prepare a byte-pinned remote program without installing a permanent endpoint.
# The operator still has to authorize a specific intent and reviewed program pin.
def make_program(repo,expected):
    repo=Path(repo);names={'t':'governed-origin-transaction','s':'governed-origin-switch','c':'governed-production-frontend','f':'governed-repeat-finish','a':'governed-forward-transport'};sources={}
    require(set(expected)==set(names),'Exact remote module pins required')
    for k,n in names.items():
        p=repo/'scripts/deploy'/(n+'.py');require(p.resolve()==p and p.is_file(),'Unsafe remote source');b=p.read_bytes();require(sha(b)==expected[k],'Remote module drift: '+n);sources[k]=base64.b64encode(b).decode()
    return ("import base64,types,sys\nSOURCES="+repr(sources)+"\n"+REMOTE_DRIVER).encode()

REMOTE_DRIVER='''
mods={}
for k,v in SOURCES.items():
 m=types.ModuleType('wk_forward_'+k);exec(compile(base64.b64decode(v,validate=True),k,'exec'),m.__dict__);mods[k]=m
t,s,c,f,a=(mods[k] for k in ('t','s','c','f','a'))
dump,validate,reload=a.origin_callbacks(c)
from pathlib import Path
import os,json
assert os.geteuid()==0
rf=a.RemoteFrames(a.Frames(sys.stdin.buffer,sys.stdout.buffer));x=rf.request
state=a.private(Path(x['state']));site=Path(c.SITE_SECTION).resolve(strict=True);child=state/x['child']
a.require(state==Path(x['intent']['physicalRoot']).parent/'.governed-origin-state' and child.parent==state and child.resolve()==child and x['siteSection']==c.SITE_SECTION,'Remote site/journal mismatch')
dec=lambda k:base64.b64decode(x[k],validate=True)
intent=x['intent'];ip=x['intentPin'];a.require(a.sha(t.canonical_bytes(intent))==ip and intent['site']==str(site) and intent['siteSection']==c.SITE_SECTION,'Remote intent mismatch')
receipt=dec('receipt');result=dec('result');rows={n:x['candidateRows'][n] for n in sorted(x['candidateRows'],key=lambda n:tuple(n.split('/')))};parent=x['parentPin']
a.require(parent==intent['logicalParent'] and t.tree_seal(rows)==intent['artifactSha256'] and a.sha(receipt)==intent['receiptSha256'] and a.sha(result)==intent['resultSha256'],'Remote stage mismatch')
common=dict(state=state,site=site,child=child,intent=intent,intent_pin=ip,parent_pin=parent,candidate_rows=rows,receipt_bytes=receipt,result_bytes=result,dump=dump,validate=validate,snapshot=a.linux_workers)
mode=x['mode']
if mode=='activate':
 package=a.private(Path(x['packageRoot']));a.require(t.inventory(package/'dist')==rows,'Package candidate drift')
 value=a.remote_activate(t,s,c,state=state,site=site,site_section=c.SITE_SECTION,child=child,intent=intent,intent_pin=ip,approval=dec('approval'),approval_pin=x['approvalPin'],candidate_root=package/'dist',capture_bytes=dec('capture'),activation_bytes=dec('activation'),receipt_bytes=receipt,result_bytes=result,package_seal=x['packageSeal'],package_root=package,probe=rf.probe)
elif mode=='inspect':
 value=a.inspect_recovery(t,**common,serving_probe=lambda rows,roots,workers:rf.probe('identify-serving',{'rows':rows,'roots':roots,'workers':workers}))
elif mode=='observe':
 value=t.observe_forward_repeat(state=state,site=site,site_section=c.SITE_SECTION,child=child,parent_pin=parent,intent_pin=ip,candidate_rows=rows,receipt_bytes=receipt,result_bytes=result,dump=dump,validate=validate,probe_successor=lambda:rf.probe('successor'),probe_bridge_assets=lambda:rf.probe('bridge-assets'))
elif mode=='recover-result':
 stamp=a.recover_result(t,**common,inspection=x['inspection'],inspection_pin=x['inspectionPin'],approval=dec('approval'),approval_pin=x['approvalPin'],activation_source_pin=x['activationSourcePin'],probe_successor=lambda:rf.probe('successor'))
 value=x['inspection']['activationProof'];a.require(value['recordedActivationAt']==stamp and value['activationSourceSha256']==x['activationSourcePin'],'Recovery activation proof mismatch')
elif mode=='recover-bridge':
 value=a.recover_bridge(t,s,**common,inspection=x['inspection'],inspection_pin=x['inspectionPin'],approval=dec('approval'),approval_pin=x['approvalPin'],reload=reload,probe_bridge=lambda:rf.probe('bridge'),probe_successor=lambda:rf.probe('successor'))
elif mode=='finish':
 files={n:base64.b64decode(b,validate=True) for n,b in x['files'].items()};a.require(files['receipt_bytes']==receipt and files['result_bytes']==result,'Finish transport stage drift')
 record,out=f.remote_forward_commit(t,state=state,site=site,site_section=c.SITE_SECTION,child=child,parent_pin=parent,main=intent['main'],candidate_path=x['candidatePath'],rows=rows,old_rows=x['oldRows'],files=files,evidence_pin=x['evidencePin'],approval_bytes=dec('approval'),approval_pin=x['approvalPin'],forward_product_bytes=dec('product'),forward_product_pin=x['productPin'],dump=dump,validate=validate)
 value={'record':base64.b64encode(record).decode(),'result':out}
else:raise RuntimeError('Unknown forward transport mode')
rf.result(value)
'''

# Exact shell recovery from an independently retained raw shell, or a targeted
# generator in a new private directory. Never strip SEO heuristically or accept
# a different fresh-build seal. Generation is separate from fixture execution.
def recover_shell(t,*,candidates,dest,build,compat,generate=None):
    dest=Path(dest);require(not dest.exists() and not dest.is_symlink(),'Shell destination exists')
    for p in candidates:
        try:rows=exact_shell(t,p,build,compat)
        except (RuntimeError,FileNotFoundError):continue
        shutil.copytree(p,dest);require(exact_shell(t,dest,build,compat)==rows,'Recovered shell drift');return dest
    require(generate is not None,'Exact raw shell unavailable; targeted generation not authorized');generate(dest);exact_shell(t,dest,build,compat);return dest

def save_activation_record(t,candidate,intent,intent_pin,activation_source_bytes,remote_result):
    """Use the original durable remote probe time even after a lost response."""
    require(sha(t.canonical_bytes(intent))==intent_pin and remote_result['intentSha256']==intent_pin and remote_result['activationSourceSha256']==sha(activation_source_bytes) and HEX.fullmatch(remote_result['phaseSha256']),'Activation response binding mismatch')
    receipt=json.loads(t.regular(candidate/'candidate-receipt.json').read_bytes());source=json.loads(activation_source_bytes);stamp=remote_result['recordedActivationAt'];require(instant(receipt['capturedAt'])<=instant(source['second']['capturedAt'])<=instant(stamp)<min(instant(receipt['sourceEvidenceValidUntil']),instant(source['validUntil'])),'Historical activation time invalid')
    require(sha(t.regular(candidate/'candidate-receipt.json').read_bytes())==intent['receiptSha256'] and sha(t.regular(candidate/'result.json').read_bytes())==intent['resultSha256'] and t.regular(candidate/'activation-source.json').read_bytes()==activation_source_bytes,'Local activation evidence drift')
    value={'format':1,'main':intent['main'],'parentCheckpointSha256':intent['logicalParent'],'artifactSha256':intent['artifactSha256'],'receiptSha256':intent['receiptSha256'],'resultSha256':intent['resultSha256'],'activationCaptureSha256':sha(activation_source_bytes),'recordedActivationAt':stamp,**FALSE};return t.accepted_record(candidate/'activation-record.json',t.canonical_bytes(value))
