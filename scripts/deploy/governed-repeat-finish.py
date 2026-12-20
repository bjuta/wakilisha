"""Repeat acceptance adapter. No build, database read, deploy or journal cleanup.

The operator postflight is independently pinned; this adapter verifies the
actual retained source and origin, and binds explicit workload acceptance.
It is safe to replay the same accepted checkpoint after a lost response.
"""
import base64, datetime as dt, fcntl, hashlib, json, os, re, subprocess, sys, zlib
from contextlib import contextmanager
import tempfile
from pathlib import Path

HEX=re.compile(r'[a-f0-9]{64}\Z')
def require(ok,msg):
    if not ok: raise RuntimeError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def instant(s):
    t=dt.datetime.fromisoformat(s.replace('Z','+00:00'))
    require(t.tzinfo is not None,'Offset-aware timestamp required');return t

def verified_finish_checkout(c, main):
    """Finish only an already activated ancestor from a clean, current main.
    The origin observation and retained-stage checks still bind the exact release.
    This grants no deployment or rollback authority.
    """
    require(re.fullmatch('[a-f0-9]{40}',main or ''),'Invalid historical release')
    url=c.capture(['git','remote','get-url','origin']).decode().strip()
    require(url in ('https://github.com/bjuta/wakilisha.git','https://github.com/bjuta/wakilisha',
                    'git@github.com:bjuta/wakilisha.git'),'Unexpected repository origin')
    c.capture(['git','fetch','origin','refs/heads/main:refs/remotes/origin/main'],timeout=120)
    head=c.capture(['git','rev-parse','HEAD']).decode().strip()
    require(head==c.capture(['git','rev-parse','origin/main']).decode().strip()
            and not c.capture(['git','status','--porcelain']),
            'Clean current merged main required for Finish')
    c.capture(['git','merge-base','--is-ancestor',main,head])
    return head


@contextmanager
def historical_checkout(repo, main):
    """Run historical validators against the exact released source tree."""
    repo=Path(repo)
    head=subprocess.check_output(['git','-C',str(repo),'rev-parse','HEAD'],text=True).strip()
    if main==head:
        yield repo
        return
    subprocess.run(['git','-C',str(repo),'diff','--quiet',main,head,'--',
                    'package.json','package-lock.json'],check=True)
    require((repo/'node_modules').is_dir(),'Current main dependencies required')
    with tempfile.TemporaryDirectory(prefix='wk-historical-finish-') as tmp:
        tree=Path(tmp)/'tree'
        subprocess.run(['git','-C',str(repo),'-c','core.hooksPath=/dev/null',
                        'worktree','add','--detach',str(tree),main],check=True)
        try:
            (tree/'node_modules').symlink_to((repo/'node_modules').resolve(),target_is_directory=True)
            yield tree
        finally:
            subprocess.run(['git','-C',str(repo),'worktree','remove','--force',str(tree)],check=True)


def historical_review(c, repo, main, prior, candidate):
    with historical_checkout(repo, main) as tree:
        return c.verify_presentation_review(tree,prior,candidate)


def historical_audit(c, repo, main, candidate, prior, evidence, env):
    with historical_checkout(repo, main) as tree:
        return c.capture(['node',tree/'scripts/seo/historical-repeat-audit.mjs',tree,
                          candidate,prior,evidence],cwd=tree,env=env,timeout=180)


def read_pinned(t,path,pin=None):
    p=t.regular(Path(path));require(p.stat().st_size<=48*1024*1024,'Oversized Finish evidence')
    b=p.read_bytes();require(pin is None or (HEX.fullmatch(pin) and sha(b)==pin),'Independent Finish input pin mismatch');return b

def verify_workload(approval,evidence,evidence_pin,parent_pin):
    """Bind an explicit acceptance decision; do not infer resource health from logs."""
    a=json.loads(approval);e=json.loads(evidence)
    require(a['format']==1 and a['kind']=='wakilisha-repeat-workload-acceptance' and a['publicationActivationAuthority'] is False,'Invalid workload acceptance envelope')
    require(a['evidenceSha256']==evidence_pin and a['parentCheckpointSha256']==parent_pin and a['main']==e['main'],'Workload acceptance refers to different release')
    require(a['decision']=='accepted' and a['resourceDisposition'] in ('accepted','accepted-with-recorded-qualification'),'Workload acceptance not granted')
    require(isinstance(a['reference'],str) and a['reference'].strip() and isinstance(a['resourceEvidenceReference'],str) and a['resourceEvidenceReference'].strip(),'Independent workload/resource evidence references required')
    require(instant(a['observedFrom'])<=instant(e['recordedActivationAt'])<instant(a['observedThrough']) and instant(e['observedAt'])<=instant(a['observedThrough'])<=instant(a['acceptedAt'])<=dt.datetime.now(dt.timezone.utc),'Workload observation does not cover activation and postflight')
    return a

def retained_inputs(c,t,stage_root,parent_bytes,parent_pin,evidence_bytes,evidence_pin,explicit_state=None,review_repo=None):
    require(HEX.fullmatch(parent_pin) and sha(parent_bytes)==parent_pin and HEX.fullmatch(evidence_pin) and sha(evidence_bytes)==evidence_pin,'Independent parent or postflight pin mismatch')
    parent=json.loads(parent_bytes);e=json.loads(evidence_bytes);pc=parent['checkpoint'];g=parent.get('generation',1)
    require(parent['publicationActivationAuthority'] is False and e['publicationActivationAuthority'] is False and e['parentCheckpointSha256']==parent_pin and e['parentReceiptSha256']==pc['receiptSha256'],'Finish parent binding mismatch')
    state=c.local_attempt(t,stage_root/'generations',parent_pin,g+1) if explicit_state is None else explicit_state;c.private_stage_directory(state)
    require(not (state/'stage.lock').exists(),'Local stage lock retained')
    pending=read_pinned(t,state/'pending.json');p=json.loads(pending);candidate=Path(p['candidate']);c.private_stage_directory(candidate)
    require(candidate.parent==state and candidate.name.startswith('candidate-'),'Unsafe Finish candidate')
    names={'pending_bytes':state/'pending.json','receipt_bytes':candidate/'candidate-receipt.json','result_bytes':candidate/'result.json','capture_bytes':candidate/'capture.json','activation_bytes':candidate/'activation-source.json','retirement_bytes':candidate/'retirements.conf'}
    data={n:read_pinned(t,f) for n,f in names.items()}
    require(data['pending_bytes']==pending,'Local pending drift')
    result=json.loads(data['result_bytes']);receipt=json.loads(data['receipt_bytes']);a=read_pinned(t,candidate/'activation-record.json',e['activationRecordSha256']);ar=json.loads(a)
    require(ar=={'format':1,'main':e['main'],'parentCheckpointSha256':parent_pin,'artifactSha256':result['artifactSha256'],'receiptSha256':result['receiptPin'],'resultSha256':p['resultPin'],'activationCaptureSha256':sha(data['activation_bytes']),'recordedActivationAt':e['recordedActivationAt'],'publicationActivationAuthority':False},'Activation record binding mismatch')
    require(sha(data['retirement_bytes'])==result['retirementsSha256'],'Retirement plan drift')
    ef=candidate/'retirement-evidence.json';ep=candidate/'retirement-evidence-pin.json'
    require(ef.exists()==ep.exists(),'Incomplete retirement evidence archive')
    if ef.exists():
        envpin=json.loads(read_pinned(t,ep));require(envpin=={'sha256':e['retirementEvidenceSha256'],'publicationActivationAuthority':False},'Retirement envelope pin differs')
        read_pinned(t,ef,envpin['sha256'])
    else:require(e['retirementEvidenceSha256'] is None,'Missing approved retirement evidence')
    rows=t.inventory(candidate/'dist');require(t.tree_seal(rows)==e['candidateArtifactSha256']==result['artifactSha256'],'Finish candidate artifact drift')
    old_rows=c.repeat_origin_rows(parent);old=Path(json.loads(base64.b64decode(parent['records']['localPending'],validate=True))['candidate']);c.private_stage_directory(old)
    prior=old/'candidate-receipt.json';require(read_pinned(t,prior,pc['receiptSha256'])==base64.b64decode(parent['records']['candidateReceipt'],validate=True),'Accepted parent receipt differs')
    require(t.tree_seal(t.inventory(old/'dist'))==pc['artifactSha256'],'Accepted local parent artifact drift')
    c.verify_repeat_kind(t,result,receipt,json.loads(read_pinned(t,prior)),e['main'],pc['main'],candidate/'dist',old/'dist')
    review=(historical_review(c,review_repo,e['main'],prior,candidate) if review_repo is not None else c.verify_presentation_review(Path.cwd(),prior,candidate))
    if e.get('directAndPublicPublicationProbes')=='passed' and review['planSha256']:
        require(e.get('presentationReviewSha256')==review['planSha256'] and e.get('changedRoutesObserved')==review['count'],'Presentation postflight pin/count differs')
        require(presentation_batches(c,t,candidate,receipt,json.loads(read_pinned(t,prior)),rows,e,review['planSha256'])==e.get('presentationBatchesSha256'),'Presentation batch evidence differs')
    t.bind_local_stage(pending_bytes=data['pending_bytes'],receipt_bytes=data['receipt_bytes'],result_bytes=data['result_bytes'],capture_bytes=data['capture_bytes'],activation_bytes=data['activation_bytes'],evidence_bytes=evidence_bytes,candidate_path=candidate)
    return candidate,prior,names,data,rows,old_rows

def remote_parent(t,state,site,site_section,parent_pin,child_name):
    """Return exact accepted parent, permitting replay only for the same active child."""
    require(re.fullmatch(r'repeat-[a-f0-9]{40}-[a-f0-9]{16}',child_name) and HEX.fullmatch(parent_pin),'Invalid repeat journal identity')
    fd=os.open(t.regular(state/'origin.lock'),os.O_RDONLY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_SH|fcntl.LOCK_NB)
        chain,pending=t.read_accepted_chain(state);child=state/child_name
        replay=len(chain)>1 and chain[-1][2]==child and not pending
        require(replay or pending==[child],'No unique completed repeat attempt to accept')
        parent,pin,directory=chain[-2] if replay else chain[-1]
        require(pin==parent_pin,'Independent parent checkpoint pin mismatch')
        raw=t.regular(directory/('accepted-first-adoption.json' if directory==state else 'accepted.json')).read_bytes()
        require(sha(raw)==pin,'Parent checkpoint bytes changed')
        return raw
    finally:os.close(fd)

def remote_observe(t,state,site,site_section,parent_pin,child_name,artifact_pin,rows,old_rows,dump,validate):
    """Read live child and rollback byte parity under the origin lock; no mutation."""
    require(re.fullmatch(r'repeat-[a-f0-9]{40}-[a-f0-9]{16}',child_name) and HEX.fullmatch(parent_pin),'Invalid repeat journal identity')
    fd=os.open(t.regular(state/'origin.lock'),os.O_RDONLY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_SH|fcntl.LOCK_NB)
        chain,pending=t.read_accepted_chain(state);child=state/child_name
        require(pending==[child] and chain[-1][1]==parent_pin,'No unique pending child for independent postflight')
        parent=chain[-1][0];pc=parent['checkpoint']
        require(json.loads(t.regular(child/'parent.json').read_bytes())=={'acceptedCheckpointSha256':parent_pin,'publicationActivationAuthority':False},'Origin child parent drift')
        plan=json.loads(t.regular(child/'plan.json').read_bytes())
        require(plan['main']==child_name.split('-')[1] and plan['artifactSha256']==artifact_pin and plan['publicationActivationAuthority'] is False,'Origin child plan drift')
        p=json.loads(t.regular(child/'pending.json').read_bytes());r=json.loads(t.regular(child/'result.json').read_bytes())
        require(p['nginxDumpSha256']==parent['activeNginxDumpSha256'] and Path(p['release']).name=='governed-'+plan['main']+'-'+artifact_pin[:16],'Origin child release identity differs')
        before=t.regular(child/'before.conf').read_bytes();after=t.regular(child/'candidate.conf').read_bytes()
        require(p['oldRoot']==pc['activeRoot'] and p['site']==str(site) and p['candidateArtifactSha256']==artifact_pin==t.tree_seal(rows),'Origin child binding mismatch')
        require(p['release']==r['release'] and r['result']=='origin-probe-passed' and p['publicationActivationAuthority'] is False and r['publicationActivationAuthority'] is False,'Origin transaction incomplete or rejected')
        require(sha(before)==p['beforeSha256']==pc['activeConfigSha256'] and sha(after)==p['candidateSha256']==r['configSha256'] and t.regular(site).read_bytes()==after,'Origin configuration drift')
        current=dump();t.verify_full_dump_transition(current,site_section,before,after,parent['activeNginxDumpSha256'])
        require(t.inventory(Path(p['oldRoot']))==old_rows and sha(json.dumps(old_rows,sort_keys=True,separators=(',',':')).encode())==pc['activeRowsSha256'],'Rollback artifact drift')
        union=dict(rows)
        for name,row in old_rows.items():
            if name.startswith('assets/'):
                require(name not in union or union[name]==row,'Historical asset collision');union[name]=row
        require(t.inventory(Path(p['release']))==union and r['retainedAssets']==len(set(union)-set(rows)),'Active repeat inventory drift')
        validate();require(dump()==current and t.regular(site).read_bytes()==after,'Origin changed during observation')
        return {'status':'verified','release':p['release'],'nginxHealthy':True,'journalRetained':True,'artifactSha256':artifact_pin,'configSha256':r['configSha256'],'beforeSha256':p['beforeSha256'],'releaseRowsSha256':sha(json.dumps(union,sort_keys=True,separators=(',',':')).encode()),'rollbackRowsSha256':pc['activeRowsSha256'],'retainedAssets':r['retainedAssets'],'originProbeRecordedAt':dt.datetime.fromtimestamp((child/'result.json').stat().st_mtime,dt.timezone.utc).isoformat()}
    finally:os.close(fd)

def remote_commit(t,state,site,site_section,child_name,parent_pin,main,candidate_path,rows,old_rows,files,evidence_pin,approval_bytes,approval_pin,dump,validate):
    require(HEX.fullmatch(approval_pin) and sha(approval_bytes)==approval_pin,'Independent workload approval pin mismatch')
    e=json.loads(files['evidence_bytes']);require(e['workloadApprovalRequired'] is True,'Explicit workload gate required')
    verify_workload(approval_bytes,files['evidence_bytes'],evidence_pin,parent_pin)
    require(child_name=='repeat-'+main+'-'+e['candidateArtifactSha256'][:16],'Wrong child identity')
    # The pinned acceptance decision is stored in a private immutable file before
    # accepting. Replays may not replace the approved decision. It is not itself
    # activation or an accepted generation pointer.
    child=state/child_name;require(child.resolve()==child and child.is_dir() and not child.stat().st_mode&0o077,'Unsafe child journal')
    remote_parent(t,state,site,site_section,parent_pin,child_name)
    # Bind the workload decision into the accepted record itself. The primitive
    # seals its input bytes, including the independently reviewed evidence.
    require(sha(files['evidence_bytes'])==evidence_pin,'Postflight evidence pin mismatch')
    out=t.seal_repeat(state=state,site=site,site_section=site_section,child=child,accepted_parent_pin=parent_pin,main=main,candidate_rows=rows,old_rows=old_rows,dump=dump,validate=validate,evidence_pin=evidence_pin,candidate_path=Path(candidate_path),workload_bytes=approval_bytes,workload_pin=approval_pin,**files)
    raw=t.regular(child/'accepted.json').read_bytes();require(sha(raw)==out['acceptedCheckpointSha256'],'Accepted repeat checkpoint drift')
    return raw,out

# Remote program is sent through the already authorized SSH stdin. The same
# pure module and transaction code are used by disposable tests.
REMOTE='''
import types
x=json.loads(zlib.decompress(base64.b64decode(DATA,validate=True)))
t=types.ModuleType('transaction');exec(compile(base64.b64decode(x.pop('transaction'),validate=True),'transaction','exec'),t.__dict__)
state=Path(x['state']);site=Path(x['site_section']).resolve(strict=True)
require(os.geteuid()==0 and state.resolve()==state and state.is_dir() and state.stat().st_uid==0 and not state.stat().st_mode&0o077,'Unsafe root journal')
require(t.regular(state/'origin.lock').stat().st_uid==0,'Unsafe origin lock')
def command(args):return subprocess.run(args,check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=30).stdout
def dump():return command(['nginx','-T'])
def validate():command(['nginx','-t']);command(['systemctl','is-active','--quiet','nginx'])
if x['mode']=='parent':
 raw=remote_parent(t,state,site,x['site_section'],x['parent_pin'],x['child_name']);result={}
elif x['mode']=='observe':
 raw=b'';result=remote_observe(t,state,site,x['site_section'],x['parent_pin'],x['child_name'],x['artifact_pin'],x['rows'],x['old_rows'],dump,validate)
elif x['mode']=='inspect-recovery':
 raw,result=remote_recovery_inspect(t,state,site,x['site_section'],x['parent_pin'],x['child_name'],x['plan'],dump,validate)
elif x['mode']=='commit-recovery':
 import select
 def probe(*_):
  print('PROBE_OLD',flush=True)
  require(bool(select.select([sys.stdin],[],[],210)[0]) and sys.stdin.readline().strip()=='PASS','Independent parent probe failed')
 child=state/x['child_name']
 result=t.seal_rejected_repeat(state=state,child=child,site=site,site_section=x['site_section'],accepted_parent_pin=x['parent_pin'],expected_journal_sha256=x['journalSha256'],expected_snapshot_sha256=x['snapshotSha256'],expected_plan=x['plan'],dump=dump,validate=validate,rollback_probe=probe)
 raw=t.regular(child/'rejected.json').read_bytes()
elif x['mode']=='commit':
 raw,result=remote_commit(t,state,site,x['site_section'],x['child_name'],x['parent_pin'],x['main'],x['candidate_path'],x['rows'],x['old_rows'],{n:base64.b64decode(b,validate=True) for n,b in x['files'].items()},x['evidence_pin'],base64.b64decode(x['approval'],validate=True),x['approval_pin'],dump,validate)
else:raise RuntimeError('Unknown repeat Finish transport mode')
print(json.dumps({'record':base64.b64encode(raw).decode('ascii'),'result':result},separators=(',',':')))
'''

def transport(c,t,repo,ssh,payload):
    p={**payload,'transaction':base64.b64encode(t.regular(repo/'scripts/deploy/governed-origin-transaction.py').read_bytes()).decode()}
    code=t.regular(repo/'scripts/deploy/governed-repeat-finish.py').read_text()+'\nDATA='+repr(base64.b64encode(zlib.compress(json.dumps(p,separators=(',',':')).encode(),9)).decode())+'\n'+REMOTE
    raw=c.capture([*ssh,'sudo -n python3 -B -'],input=code.encode(),timeout=180)
    require(len(raw)<=172*1024*1024,'Oversized Finish response')
    response=json.loads(raw);return base64.b64decode(response['record'],validate=True),response['result']

def locate_activation(c,t,stage,parent_pin,main):
    require(HEX.fullmatch(parent_pin),'Independent parent checkpoint pin required')
    generations=stage/'generations';g=json.loads(read_pinned(t,generations/parent_pin/'parent.json'))['generation']
    require(type(g) is int and g>=2,'Invalid pending generation')
    current=c.local_attempt(t,generations,parent_pin,g);c.private_stage_directory(current)
    pending=json.loads(read_pinned(t,current/'pending.json'));candidate=Path(pending['candidate']);c.private_stage_directory(candidate)
    require(candidate.parent==current and candidate.name.startswith('candidate-') and not (current/'stage.lock').exists(),'Invalid pending local stage')
    activation=read_pinned(t,candidate/'activation-record.json');a=json.loads(activation)
    require(a['main']==main and a['parentCheckpointSha256']==parent_pin and HEX.fullmatch(a['artifactSha256']),'Activation identity differs')
    return candidate,a,activation


def presentation_batches(c,t,candidate,receipt,prior,rows,e,plan_pin,check_route=None,observe=None):
    """Exact static byte checks, at most 100 routes per durable batch.

    Normal postflight remains bounded at 100 routes. Only the independently
    reviewed, archived presentation plan can reach this path. No source/API
    reads, retries, or unbounded pool submission. An incomplete batch can be
    repeated without discarding earlier evidence for the same active release.
    """
    import time
    prior_by_path={x['path']:x for x in prior['routes']}
    routes=sorted(x['path'] for x in receipt['routes'] if prior_by_path.get(x['path'])!=x)
    require(100<len(routes)<=6000 and HEX.fullmatch(plan_pin),'Invalid presentation batch scope')
    require((check_route is None)==(observe is None),'Partial presentation probe callbacks')
    root=candidate/'presentation-postflight'
    if check_route is not None:root.mkdir(mode=0o700,exist_ok=True)
    c.private_stage_directory(root)
    context={k:e[k] for k in ('main','parentCheckpointSha256','candidateArtifactSha256','candidateReceiptSha256','candidateResultSha256','origin')}
    context['presentationReviewSha256']=plan_pin
    digests=[];began=time.monotonic()
    batches=[routes[i:i+100] for i in range(0,len(routes),100)]
    for i,batch in enumerate(batches):
        file=root/('batch-%04d.json'%i)
        wanted={'format':1,'kind':'wakilisha-static-presentation-batch','context':context,'batch':i,'routes':[{'path':r,'sha256':rows[c.routefile(r)]['sha256']} for r in batch],'targets':['direct','public'],'publicationActivationAuthority':False}
        if not file.exists():
            require(check_route is not None,'Missing presentation batch '+str(i))
            observe()
            for item in wanted['routes']:
                for target in wanted['targets']:
                    require(time.monotonic()-began<7200,'Presentation probe session exceeded two-hour budget; retain batches')
                    time.sleep(.25) # At most four sequential static requests per second.
                    check_route(item['path'],target,item['sha256'])
            observe()
            t.accepted_record(file,t.canonical_bytes(wanted))
            print('PRESENTATION_BATCH=%d/%d PASS'%(i+1,len(batches)),flush=True)
        raw=read_pinned(t,file);require(raw==t.canonical_bytes(wanted),'Presentation batch evidence drift '+str(i));digests.append(sha(raw))
    require({p.name for p in root.glob('batch-*.json')}=={'batch-%04d.json'%i for i in range(len(batches))},'Unexpected presentation batch inventory')
    return sha(t.canonical_bytes(digests))


def local_postflight(c,main,preview,host,user,key,old_root,backup):
    """Observe actual bytes and source evidence; no acceptance decision here."""
    require(not os.getenv('CI') and not os.getenv('GITHUB_ACTIONS'),'Production postflight forbidden in CI')
    repo=Path.cwd();t=c.load('governed-origin-transaction',repo/'scripts/deploy');env=os.environ
    verified_finish_checkout(c,main)
    stage=Path(env['WAKILISHA_GOVERNED_STATE_DIR']);c.private_stage_directory(stage);require(repo!=stage and repo not in stage.parents and stage not in repo.parents,'Private stage outside repository required')
    parent_pin=env['WAKILISHA_ACCEPTED_CHECKPOINT_SHA256'];require(Path(key).is_file(),'Established SSH identity required')
    ssh=['ssh','-i',key,'-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=15','-o','ServerAliveInterval=10','-o','ServerAliveCountMax=3',user+'@'+host]
    fd=os.open(stage/'repeat-caller.lock',os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        # A response lost after the remote success journal committed must not
        # force another activation. Reconstruct only from the actual sealed
        # pending stage, successful origin record and its recorded timestamp.
        generations=stage/'generations';generation=json.loads(read_pinned(t,generations/parent_pin/'parent.json'))['generation'];current=c.local_attempt(t,generations,parent_pin,generation)
        pending=json.loads(read_pinned(t,current/'pending.json'));candidate=Path(pending['candidate']);c.private_stage_directory(candidate)
        require(candidate.parent==current and not (current/'stage.lock').exists(),'Unsafe pending stage')
        if not (candidate/'activation-record.json').exists():
            r=json.loads(read_pinned(t,candidate/'result.json',pending['resultPin']));receipt=json.loads(read_pinned(t,candidate/'candidate-receipt.json',r['receiptPin']));latest_bytes=read_pinned(t,candidate/'activation-source.json');latest=json.loads(latest_bytes);staged=json.loads(read_pinned(t,candidate/'capture.json'));c.parity(staged,latest)
            require(r['artifactSha256']==t.tree_seal(t.inventory(candidate/'dist')) and r['sourceEpoch']==receipt['sourceEpoch']==pending['sourceEpoch']==latest['second']['sourceEpoch'],'Lost-response stage binding differs')
            recovery_base={'state':str(Path(backup)/'.governed-origin-state'),'site_section':c.SITE_SECTION,'parent_pin':parent_pin,'child_name':'repeat-'+main+'-'+r['artifactSha256'][:16]}
            raw,_=transport(c,t,repo,ssh,{**recovery_base,'mode':'parent'});require(sha(raw)==parent_pin,'Lost-response parent pin mismatch');prior=json.loads(raw)
            _,observed=transport(c,t,repo,ssh,{**recovery_base,'mode':'observe','artifact_pin':r['artifactSha256'],'rows':t.inventory(candidate/'dist'),'old_rows':c.repeat_origin_rows(prior)})
            when=instant(observed['originProbeRecordedAt']);require(instant(latest['second']['capturedAt'])<=when<min(instant(staged['validUntil']),instant(latest['validUntil'])),'Lost-response activation outside source validity')
            record={'format':1,'main':main,'parentCheckpointSha256':parent_pin,'artifactSha256':r['artifactSha256'],'receiptSha256':r['receiptPin'],'resultSha256':pending['resultPin'],'activationCaptureSha256':sha(latest_bytes),'recordedActivationAt':observed['originProbeRecordedAt'],'publicationActivationAuthority':False}
            t.accepted_record(candidate/'activation-record.json',t.canonical_bytes(record));print('GOVERNED_REPEAT_LOST_RESPONSE_RECOVERED=PASS')
        candidate,a,activation=locate_activation(c,t,stage,parent_pin,main)
        result=read_pinned(t,candidate/'result.json',a['resultSha256']);r=json.loads(result);receipt=read_pinned(t,candidate/'candidate-receipt.json',a['receiptSha256']);rr=json.loads(receipt)
        latest=json.loads(read_pinned(t,candidate/'activation-source.json',a['activationCaptureSha256']))
        base={'state':str(Path(backup)/'.governed-origin-state'),'site_section':c.SITE_SECTION,'parent_pin':parent_pin,'child_name':'repeat-'+main+'-'+a['artifactSha256'][:16]}
        parent,_=transport(c,t,repo,ssh,{**base,'mode':'parent'});require(sha(parent)==parent_pin,'Remote parent pin mismatch');p=json.loads(parent)
        event_pin=None;ev=candidate/'retirement-evidence-pin.json'
        if ev.exists():event_pin=json.loads(read_pinned(t,ev))['sha256']
        e={'main':main,'parentCheckpointSha256':parent_pin,'parentReceiptSha256':p['checkpoint']['receiptSha256'],'activationRecordSha256':sha(activation),'retirementEvidenceSha256':event_pin,'candidateArtifactSha256':a['artifactSha256'],'candidateReceiptSha256':a['receiptSha256'],'candidateResultSha256':a['resultSha256'],'manifestSha256':rr['manifestSha256'],'sourceEpoch':rr['sourceEpoch'],'stageCapturedAt':rr['capturedAt'],'sourceEvidenceValidUntil':rr['sourceEvidenceValidUntil'],'independentActivationCapturedAt':latest['second']['capturedAt'],'recordedActivationAt':a['recordedActivationAt'],'routes':len(rr['routes']),'retirements':len(rr['retired']),'publicationActivationAuthority':False,'workloadApprovalRequired':True}
        # Reuse the same byte validator as Finish; only the externally observed
        # origin fields and live probe outcome are not known yet.
        provisional=t.canonical_bytes(e);candidate,prior,names,data,rows,old_rows=retained_inputs(c,t,stage,parent,parent_pin,provisional,sha(provisional),review_repo=repo)
        prior_receipt=json.loads(read_pinned(t,prior));old=prior.parent/'dist'
        _,origin=transport(c,t,repo,ssh,{**base,'mode':'observe','artifact_pin':a['artifactSha256'],'rows':rows,'old_rows':old_rows})
        ca,spki=c.origin_trust(host,candidate.parent);entry=c.stage_entry(candidate/'dist',rows);old_entry=c.stage_entry(old,old_rows)
        probes={**rr,'entry':entry,'oldEntry':old_entry,'oldEntrySha256':old_rows[old_entry]['sha256'],'historicalPaths':[x['path'] for x in prior_receipt['retired']]}
        # All changed canonical routes must be observed, not just the sample.
        # Bound requests explicitly; large transitions need a reviewed plan.
        prior_by_path={x['path']:x for x in prior_receipt['routes']};changed=[x['path'] for x in rr['routes'] if prior_by_path.get(x['path'])!=x]
        review=historical_review(c,repo,main,prior,candidate)
        require(review['count']==len(changed) and len(rr['retired'])<=200,'Publication postflight budget or count differs')
        c.probe_release(rows,probes,host,ca,spki,routing_root=candidate/'dist')
        import concurrent.futures
        query='?wk_repeat_finish='+str(int(dt.datetime.now(dt.timezone.utc).timestamp()*1000))
        if review['planSha256']:
            e['origin']=origin
            def observe():
                _,actual=transport(c,t,repo,ssh,{**base,'mode':'observe','artifact_pin':a['artifactSha256'],'rows':rows,'old_rows':old_rows})
                require(actual==origin,'Origin changed during presentation batch')
            def check_route(route,target,digest):
                c.checked_body(route,digest,host if target=='direct' else None,ca,query)
            e['presentationReviewSha256']=review['planSha256']
            e['presentationBatchesSha256']=presentation_batches(c,t,candidate,rr,prior_receipt,rows,e,review['planSha256'],check_route=check_route,observe=observe)
        else:
            require(len(changed)<=100,'Publication postflight exceeds ordinary route budget')
            with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
                fs=[pool.submit(c.checked_body,route,rows[c.routefile(route)]['sha256'],h,ca,query) for route in changed for h in (host,None)]
                for f in fs:f.result()
        _,after=transport(c,t,repo,ssh,{**base,'mode':'observe','artifact_pin':a['artifactSha256'],'rows':rows,'old_rows':old_rows});require(origin==after,'Origin changed during publication probes')
        e.update(origin=origin,observedAt=dt.datetime.now(dt.timezone.utc).isoformat(),directAndPublicPublicationProbes='passed',changedRoutesObserved=len(changed))
        evidence=t.canonical_bytes(e);pin=sha(evidence)
        # Audit actual historical JS validators before publishing evidence.
        outpath=candidate/('postflight-'+pin+'.json')
        safe={k:v for k,v in env.items() if k in ('PATH','HOME','LANG','LC_ALL','TZ','TMPDIR','SYSTEMROOT')}
        import tempfile
        with tempfile.TemporaryDirectory(prefix='wk-repeat-postflight-',dir=candidate.parent) as tmp:
            audit_input=Path(tmp)/'evidence.json';audit_input.write_bytes(evidence)
            out=historical_audit(c,repo,main,candidate,prior,audit_input,safe)
            require(out.decode().splitlines()==['HISTORICAL_JS_SOURCE_AND_ARTIFACT=PASS'],'Historical repeat audit did not pass')
        require(all(read_pinned(t,f)==data[n] for n,f in names.items()) and t.inventory(candidate/'dist')==rows,'Postflight inputs changed')
        t.accepted_record(outpath,evidence)
        print('WK_REPEAT_POSTFLIGHT_FILE='+str(outpath));print('WK_REPEAT_POSTFLIGHT_SHA256='+pin)
        print('WK_REPEAT_POSTFLIGHT_EVIDENCE='+json.dumps(e,sort_keys=True,separators=(',',':')));print('PRODUCTION_FINISH=HOLD_WORKLOAD_ACCEPTANCE')
        return e
    finally:os.close(fd)


def local_finish(c,main,preview,host,user,key,old_root,backup):
    require(not os.getenv('CI') and not os.getenv('GITHUB_ACTIONS'),'Production Finish forbidden in CI')
    repo=Path.cwd();t=c.load('governed-origin-transaction',repo/'scripts/deploy');env=os.environ
    verified_finish_checkout(c,main)
    stage=Path(env['WAKILISHA_GOVERNED_STATE_DIR']);c.private_stage_directory(stage);require(repo!=stage and repo not in stage.parents and stage not in repo.parents,'Private stage outside repository required')
    parent_pin=env['WAKILISHA_ACCEPTED_CHECKPOINT_SHA256'];ep=env['WAKILISHA_REPEAT_POSTFLIGHT_SHA256'];ap=env['WAKILISHA_REPEAT_WORKLOAD_SHA256']
    epath=Path(env['WAKILISHA_REPEAT_POSTFLIGHT_FILE']);e=read_pinned(t,epath,ep);approval=read_pinned(t,Path(env['WAKILISHA_REPEAT_WORKLOAD_FILE']),ap);ev=json.loads(e)
    require(ev['main']==main and ev['parentCheckpointSha256']==parent_pin and ev['workloadApprovalRequired'] is True,'Postflight identity mismatch')
    verify_workload(approval,e,ep,parent_pin)
    child='repeat-'+main+'-'+ev['candidateArtifactSha256'][:16];require(HEX.fullmatch(ev['candidateArtifactSha256']),'Invalid candidate artifact pin')
    require(Path(key).is_file(),'Established SSH identity required')
    ssh=['ssh','-i',key,'-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=15','-o','ServerAliveInterval=10','-o','ServerAliveCountMax=3',user+'@'+host]
    base={'state':str(Path(backup)/'.governed-origin-state'),'site_section':c.SITE_SECTION,'parent_pin':parent_pin,'child_name':child}
    fd=os.open(stage/'repeat-caller.lock',os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        parent,_=transport(c,t,repo,ssh,{**base,'mode':'parent'});require(sha(parent)==parent_pin,'Remote parent pin mismatch')
        candidate,prior,names,data,rows,old_rows=retained_inputs(c,t,stage,parent,parent_pin,e,ep,review_repo=repo)
        safe={k:v for k,v in env.items() if k in ('PATH','HOME','LANG','LC_ALL','TZ','TMPDIR','SYSTEMROOT')}
        out=historical_audit(c,repo,main,candidate,prior,epath,safe)
        require(out.decode().splitlines()==['HISTORICAL_JS_SOURCE_AND_ARTIFACT=PASS'],'Historical repeat audit did not pass')
        require(all(read_pinned(t,f)==data[n] for n,f in names.items()) and t.inventory(candidate/'dist')==rows and read_pinned(t,epath,ep)==e,'Finish inputs changed after audit')
        files={**data,'evidence_bytes':e}
        accepted,result=transport(c,t,repo,ssh,{**base,'mode':'commit','main':main,'candidate_path':str(candidate),'rows':rows,'old_rows':old_rows,'files':{n:base64.b64encode(b).decode() for n,b in files.items()},'evidence_pin':ep,'approval':base64.b64encode(approval).decode(),'approval_pin':ap})
        pin=result['acceptedCheckpointSha256'];require(sha(accepted)==pin and json.loads(accepted)['parentSha256']==parent_pin,'Repeat accepted response mismatch')
        local=c.reconcile_local_generation(t,stage,accepted,pin)
        print('WK_REPEAT_FINISH_EVIDENCE='+json.dumps(local,sort_keys=True,separators=(',',':')))
        print('PRODUCTION_FINISH=PASS')
        return local
    finally:os.close(fd)


def remote_recovery_inspect(t,state,site,site_section,parent_pin,child_name,plan,dump,validate):
    """Inspect an exact failed child or not-started local stage, never infer success."""
    require(re.fullmatch(r'repeat-[a-f0-9]{40}-[a-f0-9]{16}',child_name) and HEX.fullmatch(parent_pin),'Invalid recovery identity')
    fd=os.open(t.regular(state/'origin.lock'),os.O_RDONLY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_SH|fcntl.LOCK_NB)
        chain,pending=t.read_accepted_chain(state);parent,pin,directory=chain[-1];child=state/child_name;pc=parent['checkpoint']
        require(pin==parent_pin and (pending==[child] or not pending and (not child.exists() or (child/'rejected.json').is_file())),'Ambiguous or superseded recovery')
        snapshot=t.failed_child_snapshot(state,child,parent,pin,expected_plan=plan,site_path=str(site))
        before=t.regular(site).read_bytes();d=dump();require(sha(before)==pc['activeConfigSha256'] and sha(d)==parent['activeNginxDumpSha256'] and t.section(d,site_section) in (before,before+b'\n'),'Accepted parent not active; explicit incident rollback required')
        rows=t.inventory(Path(pc['activeRoot']));require(sha(json.dumps(rows,sort_keys=True,separators=(',',':')).encode())==pc['activeRowsSha256'],'Accepted parent artifact drift')
        require(t.inventory(Path(pc['rollbackRoot']))==parent['rollbackRows'],'Parent rollback artifact drift')
        validate();require(dump()==d and t.regular(site).read_bytes()==before,'Origin drift during recovery inspection')
        raw=t.regular(directory/('accepted-first-adoption.json' if directory==state else 'accepted.json')).read_bytes();require(sha(raw)==pin,'Recovery parent drift')
        return raw,snapshot
    finally:os.close(fd)


def local_recover(c,main,preview,host,user,key,old_root,backup):
    """Explicit recovery; only a verified still-serving parent may be reconciled.

    A successful or still-active candidate requires postflight or an independently
    reviewed incident rollback, never a guessed outcome. No automatic reload.
    """
    require(not os.getenv('CI') and not os.getenv('GITHUB_ACTIONS'),'Production recovery forbidden in CI')
    repo=Path.cwd();t=c.load('governed-origin-transaction',repo/'scripts/deploy');env=os.environ
    require(re.fullmatch('[a-f0-9]{40}',main) and c.capture(['git','rev-parse','HEAD']).decode().strip()==main and c.capture(['git','rev-parse','origin/main']).decode().strip()==main and not c.capture(['git','status','--porcelain']),'Exact clean merged main required')
    stage=Path(env['WAKILISHA_GOVERNED_STATE_DIR']);c.private_stage_directory(stage);require(repo!=stage and repo not in stage.parents and stage not in repo.parents,'Private state outside repository required')
    parent_pin=env['WAKILISHA_ACCEPTED_CHECKPOINT_SHA256'];require(HEX.fullmatch(parent_pin) and Path(key).is_file(),'Independent accepted parent pin and established SSH key required')
    ssh=['ssh','-i',key,'-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=15','-o','ServerAliveInterval=10','-o','ServerAliveCountMax=3',user+'@'+host]
    fd=os.open(stage/'repeat-caller.lock',os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        generations=stage/'generations';g=json.loads(read_pinned(t,generations/parent_pin/'parent.json'))['generation'];current=c.local_attempt(t,generations,parent_pin,g);c.private_stage_directory(current)
        pending=json.loads(read_pinned(t,current/'pending.json'));candidate=Path(pending['candidate']);c.private_stage_directory(candidate);require(candidate.parent==current and not (current/'stage.lock').exists(),'Unsafe pending recovery stage')
        result=json.loads(read_pinned(t,candidate/'result.json',pending['resultPin']));plan={'main':main,'artifactSha256':result['artifactSha256'],'retirementsSha256':result['retirementsSha256'],'publicationActivationAuthority':False};require(HEX.fullmatch(plan['artifactSha256']) and HEX.fullmatch(plan['retirementsSha256']),'Invalid recovery artifact or retirement seal')
        child_name='repeat-'+main+'-'+plan['artifactSha256'][:16];base={'state':str(Path(backup)/'.governed-origin-state'),'site_section':c.SITE_SECTION,'parent_pin':parent_pin,'child_name':child_name,'plan':plan}
        parent,snap=transport(c,t,repo,ssh,{**base,'mode':'inspect-recovery'});require(sha(parent)==parent_pin,'Recovery parent mismatch');a=json.loads(parent)
        binding=c.failed_local_binding(t,current,{'snapshot':snap})
        old_candidate=Path(json.loads(base64.b64decode(a['records']['localPending'],validate=True))['candidate']);rows=c.repeat_origin_rows(a);prior=json.loads(read_pinned(t,old_candidate/'candidate-receipt.json',a['checkpoint']['receiptSha256']));require(t.tree_seal(t.inventory(old_candidate/'dist'))==a['checkpoint']['artifactSha256'],'Accepted local parent artifact drift')
        ca,spki=c.origin_trust(host,current);entry=c.stage_entry(old_candidate/'dist',rows);prior.update(entry=entry,oldEntry=entry,oldEntrySha256=rows[entry]['sha256'],historicalPaths=[r['path'] for r in prior['retired']])
        payload={**base,'mode':'commit-recovery','snapshotSha256':sha(t.canonical_bytes(snap)),'journalSha256':snap['journalSha256']}
        # Use -c so stdin remains available for the established synchronous
        # probe handshake while the remote origin lock is held. No remote file
        # installation is necessary. Bound the argument before invocation.
        import shlex
        p={**payload,'transaction':base64.b64encode(t.regular(repo/'scripts/deploy/governed-origin-transaction.py').read_bytes()).decode()}
        code=t.regular(repo/'scripts/deploy/governed-repeat-finish.py').read_text()+'\nDATA='+repr(base64.b64encode(zlib.compress(json.dumps(p,separators=(',',':')).encode(),9)).decode())+'\n'+REMOTE
        encoded=base64.b64encode(zlib.compress(code.encode(),9)).decode();command='sudo -n python3 -B -c '+shlex.quote('import base64,zlib;exec(zlib.decompress(base64.b64decode('+repr(encoded)+')))');require(len(command)<100000,'Recovery command exceeds bounded transport')
        process=subprocess.Popen([*ssh,command],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True,bufsize=1);response=None;probed=False
        try:
            for line in process.stdout:
                line=line.strip()
                if line=='PROBE_OLD':
                    require(not probed,'Repeated rollback probe')
                    try:c.probe_release(rows,prior,host,ca,spki,routing_root=old_candidate/'dist');require(c.failed_local_binding(t,current,{'snapshot':snap})==binding,'Local recovery evidence drift');answer='PASS';probed=True
                    except Exception as exc:print('PROBE_REJECTED: '+str(exc),flush=True);answer='FAIL'
                    process.stdin.write(answer+'\n');process.stdin.flush()
                else:require(response is None,'Ambiguous recovery response');response=json.loads(line)
            require(process.wait(timeout=30)==0 and probed and response is not None,'Recovery did not complete')
        finally:
            process.stdin.close()
            if process.poll() is None:process.wait(timeout=240)
        raw=base64.b64decode(response['record'],validate=True);out=response['result'];pin=out['rejectedCheckpointSha256'];require(sha(raw)==pin and json.loads(raw)['snapshot']==snap,'Remote rejection differs from independently observed journal')
        local=c.reconcile_local_rejection(t,stage,raw,pin,parent_pin,g)
        print('WK_REPEAT_RECOVERY_EVIDENCE='+json.dumps(local,sort_keys=True,separators=(',',':')));print('GOVERNED_REPEAT_RECOVERY=PASS');return local
    finally:os.close(fd)

# Explicit forward Finish adapter. Same historical source, workload, byte and
# local lineage validators as ordinary Finish. No implicit approval or CLI.
def finish_forward_local(c,t,*,repo,stage,parent_bytes,parent_pin,evidence_bytes,evidence_pin,product_bytes,product_pin,approval_bytes,approval_pin,intent,intent_pin,observe_commit):
    """Caller supplies an independently authenticated origin commit transport.
    This is deliberately not reachable from the normal --finish-repeat action.
    Acquire the existing repeat caller lock before invocation; the origin seal
    takes its own lock. Production transport and probes require separate review.
    """
    require(HEX.fullmatch(parent_pin) and sha(parent_bytes)==parent_pin and HEX.fullmatch(evidence_pin) and sha(evidence_bytes)==evidence_pin and HEX.fullmatch(approval_pin) and sha(approval_bytes)==approval_pin and HEX.fullmatch(intent_pin) and sha(t.canonical_bytes(intent))==intent_pin,'Independent forward Finish pins required')
    parent=json.loads(parent_bytes);e=json.loads(evidence_bytes);pc=parent['checkpoint'];g=parent.get('generation',1)+1
    require(e['forwardIntentSha256']==intent_pin and e['parentCheckpointSha256']==intent['logicalParent']==parent_pin and e['main']==intent['main'] and e['candidateArtifactSha256']==intent['artifactSha256'] and e['workloadApprovalRequired'] is True,'Forward Finish identity mismatch')
    product=t.forward_product(product_bytes,product_pin,intent,intent_pin,evidence_bytes,evidence_pin)
    approval=verify_workload(approval_bytes,evidence_bytes,evidence_pin,parent_pin)
    require(approval.get('forwardProductSha256')==product_pin and instant(approval['observedFrom'])<=instant(product['observedFrom'])<=instant(product['observedThrough'])<=instant(approval['observedThrough']),'Workload coverage does not include product cohort')
    t.forward_performance_approval(product,product_pin,approval)
    generations=stage/'generations';original=c.local_attempt(t,generations,parent_pin,g,follow_forward=False);c.forward_original_local(t,original,intent['originalLocalSha256'])
    current=c.forward_local_path(generations,intent['main'],intent['artifactSha256']);c.private_stage_directory(current)
    require(json.loads(read_pinned(t,current/'parent.json'))=={'acceptedCheckpointSha256':parent_pin,'generation':g,'forwardIntentSha256':intent_pin,'publicationActivationAuthority':False},'Forward local stage binding mismatch')
    candidate,prior,names,data,rows,logical_rows=retained_inputs(c,t,stage,parent_bytes,parent_pin,evidence_bytes,evidence_pin,explicit_state=current)
    require(sha(data['receipt_bytes'])==intent['receiptSha256'] and sha(data['result_bytes'])==intent['resultSha256'],'Forward stage bytes differ from intent')
    bridge,successor=t.forward_pair(intent['physicalRows'],rows);require(t.forward_rows_pin(bridge)==intent['bridgeRowsSha256'] and t.forward_rows_pin(successor)==intent['successorRowsSha256'],'Forward paired inventory drift')
    # Run the canonical historical JS verifier, never accept a caller-supplied PASS string.
    import tempfile
    safe={k:v for k,v in os.environ.items() if k in ('PATH','HOME','LANG','LC_ALL','TZ','TMPDIR','SYSTEMROOT')}
    with tempfile.TemporaryDirectory(prefix='wk-forward-finish-',dir=current) as tmp:
        p=Path(tmp)/'postflight.json';p.write_bytes(evidence_bytes)
        out=c.capture(['node',repo/'scripts/seo/historical-repeat-audit.mjs',repo,candidate,prior,p],cwd=repo,env=safe,timeout=180)
        require(out.decode().splitlines()==['HISTORICAL_JS_SOURCE_AND_ARTIFACT=PASS'],'Historical forward source audit failed')
    require(all(read_pinned(t,f)==data[n] for n,f in names.items()) and t.inventory(candidate/'dist')==rows,'Forward stage changed after audit')
    c.forward_original_local(t,original,intent['originalLocalSha256'])
    # The transport must invoke the canonical forward-aware seal_repeat with
    # these exact bytes; read back its independently authenticated record.
    accepted,result=observe_commit(candidate_path=candidate,rows=rows,old_rows=bridge,files={**data,'evidence_bytes':evidence_bytes},evidence_pin=evidence_pin,approval_bytes=approval_bytes,approval_pin=approval_pin,forward_product_bytes=product_bytes,forward_product_pin=product_pin)
    pin=result['acceptedCheckpointSha256'];a=json.loads(accepted)
    require(HEX.fullmatch(pin) and sha(accepted)==pin and a['parentSha256']==parent_pin and a['checkpoint']['main']==intent['main'] and a['checkpoint']['artifactSha256']==intent['artifactSha256'] and a['forwardSupersession']['intentSha256']==intent_pin and a['forwardSupersession']['productSha256']==product_pin and a['checkpoint']['acceptanceEvidenceSha256']==evidence_pin and a['workloadAcceptanceSha256']==approval_pin,'Forward accepted response mismatch')
    return c.reconcile_local_generation(t,stage,accepted,pin)

def remote_forward_commit(t,*,state,site,site_section,child,parent_pin,main,candidate_path,rows,old_rows,files,evidence_pin,approval_bytes,approval_pin,forward_product_bytes,forward_product_pin,dump,validate):
    """Canonical remote-side callback, not connected to SSH or a CLI here."""
    require(HEX.fullmatch(approval_pin) and sha(approval_bytes)==approval_pin and HEX.fullmatch(evidence_pin) and sha(files['evidence_bytes'])==evidence_pin,'Independent forward approval/postflight pin required')
    e=json.loads(files['evidence_bytes']);require(e.get('workloadApprovalRequired') is True and e['main']==main and e['parentCheckpointSha256']==parent_pin,'Forward postflight identity mismatch')
    a=verify_workload(approval_bytes,files['evidence_bytes'],evidence_pin,parent_pin);require(a.get('forwardProductSha256')==forward_product_pin,'Forward workload/product pin mismatch')
    result=t.seal_repeat(state=state,site=site,site_section=site_section,child=child,accepted_parent_pin=parent_pin,main=main,candidate_path=candidate_path,candidate_rows=rows,old_rows=old_rows,dump=dump,validate=validate,evidence_pin=evidence_pin,workload_bytes=approval_bytes,workload_pin=approval_pin,forward_product_bytes=forward_product_bytes,forward_product_pin=forward_product_pin,**files)
    accepted=t.regular(child/'accepted.json').read_bytes();require(sha(accepted)==result['acceptedCheckpointSha256'],'Forward accepted response drift');return accepted,result

