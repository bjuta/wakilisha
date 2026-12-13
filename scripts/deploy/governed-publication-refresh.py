#!/usr/bin/env python3
"""One out-of-band refresh tick for an explicitly configured operator host.

Invoked by an existing host scheduler or explicit publish trigger. No daemon,
no cron installation, no source/activation authority of its own. Calls only the
canonical frontend wrapper. A pending/rejected/accepted-child journal is never
cleared, and the supplied accepted pin is never advanced automatically.
"""
import datetime as dt, fcntl, hashlib, importlib.util, json, os, re, subprocess, sys, tempfile
from pathlib import Path
HEX=re.compile(r'[a-f0-9]{64}\Z');MAIN=re.compile(r'[a-f0-9]{40}\Z')
def require(ok,msg):
    if not ok:raise RuntimeError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def canonical(x):return (json.dumps(x,sort_keys=True,separators=(',',':'))+'\n').encode()
def private(p):
    require(p.is_absolute() and p.resolve()==p and p.is_dir() and p.stat().st_uid==os.getuid() and not p.stat().st_mode&0o077,'Private refresh state required')
def config(path,pin):
    p=Path(path);require(p.is_absolute() and p.resolve()==p and p.is_file() and p.stat().st_uid==os.getuid() and not p.stat().st_mode&0o077 and p.stat().st_size<=65536,'Private pinned refresh configuration required')
    b=p.read_bytes();require(HEX.fullmatch(pin) and sha(b)==pin,'Refresh configuration pin mismatch');x=json.loads(b)
    keys={'format','main','repo','state','legacyEvidence','legacyBaselineSha256','acceptedCheckpointSha256','managedCli','intervalSeconds','forbidRef','publicationActivationAuthority'}
    require(set(x) in (keys,keys|{'retirementEvidence','retirementEvidenceSha256'}) and x['format']==1 and x['publicationActivationAuthority'] is False,'Invalid refresh configuration shape')
    require(MAIN.fullmatch(x['main']) and HEX.fullmatch(x['legacyBaselineSha256']) and HEX.fullmatch(x['acceptedCheckpointSha256']) and re.fullmatch('[a-z]{20}',x['forbidRef']),'Invalid refresh authority pins')
    require(type(x['intervalSeconds']) is int and 900<=x['intervalSeconds']<=86400,'Refresh interval must be independently configured, 900–86400 seconds')
    for k in ('repo','state','legacyEvidence','managedCli')+ (('retirementEvidence',) if 'retirementEvidence' in x else ()):
        p=Path(x[k]);require(p.is_absolute() and p.resolve()==p and p.exists(),'Invalid refresh input path '+k)
    if 'retirementEvidence' in x:require(HEX.fullmatch(x['retirementEvidenceSha256']) and sha(Path(x['retirementEvidence']).read_bytes())==x['retirementEvidenceSha256'],'Retirement review pin mismatch')
    return x

def replace_record(p,x):
    # This is a throttle, not an accepted-generation pointer. A crash after
    # reserving the interval intentionally delays the next tick.
    if p.exists():require(p.resolve()==p and p.is_file() and p.stat().st_uid==os.getuid() and not p.stat().st_mode&0o077,'Unsafe refresh throttle record')
    fd,name=tempfile.mkstemp(prefix='.refresh-',dir=p.parent)
    try:
        with os.fdopen(fd,'wb') as f:f.write(canonical(x));f.flush();os.fsync(f.fileno())
        os.replace(name,p);d=os.open(p.parent,os.O_RDONLY|os.O_DIRECTORY)
        try:os.fsync(d)
        finally:os.close(d)
    finally:
        if os.path.exists(name):os.unlink(name)

def local_preflight(x):
    repo=Path(x['repo']);state=Path(x['state']);private(state)
    require(repo!=state and repo not in state.parents and state not in repo.parents,'Refresh state overlaps repository')
    git=lambda *args:subprocess.check_output(['git','-C',str(repo),*args],stderr=subprocess.DEVNULL,timeout=30).decode().strip()
    require(git('rev-parse','HEAD')==x['main'] and git('rev-parse','origin/main')==x['main'] and not git('status','--porcelain'),'Exact clean merged main required for refresh')
    spec=importlib.util.spec_from_file_location('wk_refresh_caller',repo/'scripts/deploy/governed-production-frontend.py');c=importlib.util.module_from_spec(spec);spec.loader.exec_module(c)
    t=c.load('governed-origin-transaction',repo/'scripts/deploy');parent=x['acceptedCheckpointSha256'];generations=state/'generations';p=json.loads(t.regular(generations/parent/'parent.json').read_bytes());g=p['generation']
    current=c.local_attempt(t,generations,parent,g)
    require(not any((current/n).exists() for n in ('pending.json','stage.lock','accepted-generation.json','rejected-generation.json')),'Unresolved or superseded generation: refresh held')

def tick(x,invoke=None,now=None,preflight=local_preflight):
    require(not os.getenv('CI') and not os.getenv('GITHUB_ACTIONS'),'Live refresh forbidden in CI')
    state=Path(x['state']);private(state);d=state/'refresh-scheduler';d.mkdir(mode=0o700,exist_ok=True);private(d)
    fd=os.open(d/'refresh.lock',os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        n=(now or (lambda:dt.datetime.now(dt.timezone.utc)))();require(n.tzinfo is not None,'Refresh clock must have timezone')
        last=d/'last-attempt.json'
        if last.exists():
            require(last.resolve()==last and last.is_file() and not last.stat().st_mode&0o077,'Unsafe refresh throttle record')
            old=json.loads(last.read_bytes());stamp=dt.datetime.fromisoformat(old['startedAt']);require(stamp.tzinfo is not None and n>=stamp,'Refresh clock moved backwards')
            if (n-stamp).total_seconds()<max(x['intervalSeconds'],old['intervalSeconds']):print('GOVERNED_REFRESH=THROTTLED');return 'throttled'
        preflight(x)
        record={'format':1,'startedAt':n.isoformat(),'intervalSeconds':x['intervalSeconds'],'main':x['main'],'acceptedCheckpointSha256':x['acceptedCheckpointSha256'],'status':'started','publicationActivationAuthority':False}
        replace_record(last,record)
        repo=Path(x['repo']);env={k:v for k,v in os.environ.items() if k in ('PATH','HOME','LANG','LC_ALL','TZ','TMPDIR','SYSTEMROOT')}
        env.update(WAKILISHA_GOVERNED_STATE_DIR=x['state'],WAKILISHA_ACCEPTED_CHECKPOINT_SHA256=x['acceptedCheckpointSha256'],WAKILISHA_LEGACY_EVIDENCE_DIR=x['legacyEvidence'],WAKILISHA_LEGACY_BASELINE_SHA256=x['legacyBaselineSha256'],WAKILISHA_SEO_MANAGED_CLI=x['managedCli'])
        if 'retirementEvidence' in x:env.update(WAKILISHA_RETIREMENT_EVIDENCE_FILE=x['retirementEvidence'],WAKILISHA_RETIREMENT_EVIDENCE_SHA256=x['retirementEvidenceSha256'])
        command=['/bin/bash',str(repo/'scripts/deploy/production-frontend.sh'),'--expected-main',x['main'],'--label','governed-refresh','--forbid-ref',x['forbidRef'],'--governed-repeat']
        invoke=invoke or (lambda cmd,**kw:subprocess.run(cmd,**kw).returncode)
        rc=invoke(command,cwd=repo,env=env)
        replace_record(last,{**record,'status':'completed' if rc==0 else 'held','exitCode':rc})
        require(rc==0,'Canonical refresh held; inspect retained evidence before retry')
        print('GOVERNED_REFRESH=CALLER_COMPLETED');return 'completed'
    finally:os.close(fd)

if __name__=='__main__':
    try:
        require(len(sys.argv)==3,'Usage: governed-publication-refresh.py PRIVATE_CONFIG CONFIG_SHA256')
        tick(config(sys.argv[1],sys.argv[2]))
    except Exception as exc:print('GOVERNED_REFRESH=HOLD: '+str(exc),file=sys.stderr);sys.exit(1)
