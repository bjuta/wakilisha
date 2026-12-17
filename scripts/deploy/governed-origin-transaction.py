"""First-adoption origin transaction. No network acquisition or implicit activation.
The caller supplies independently accepted evidence and verified HTTP/browser probes.
"""
import fcntl, hashlib, json, os, re, shutil, stat
from pathlib import Path

HEX = re.compile(r'[a-f0-9]{64}\Z')

def check(ok, reason):
    if not ok: raise RuntimeError(reason)

def digest(data): return hashlib.sha256(data).hexdigest()

def regular(path):
    path=Path(path)
    check(path.is_absolute() and path.resolve()==path and path.is_file() and not path.is_symlink(), 'Unsafe regular file')
    return path

def inventory(root):
    root=Path(root);check(root.is_absolute() and root.resolve()==root and root.is_dir(), 'Unsafe artifact root')
    rows={}; total=0
    def walk(directory):
        nonlocal total
        for p in sorted(directory.iterdir(),key=lambda x:x.name):
            st=p.lstat();check(not stat.S_ISLNK(st.st_mode),'Artifact symlink')
            if stat.S_ISDIR(st.st_mode): walk(p);continue
            check(stat.S_ISREG(st.st_mode) and st.st_size<=128*1024*1024 and len(rows)<20000,'Unsafe or oversized artifact')
            with p.open('rb') as f:
                a=os.fstat(f.fileno());h=hashlib.sha256()
                for chunk in iter(lambda:f.read(1024*1024),b''): h.update(chunk)
                b=os.fstat(f.fileno())
            check((a.st_dev,a.st_ino,a.st_size,a.st_mtime_ns)==(b.st_dev,b.st_ino,b.st_size,b.st_mtime_ns)==(st.st_dev,st.st_ino,st.st_size,st.st_mtime_ns),'Artifact changed during read')
            total+=a.st_size;check(total<=1024*1024*1024,'Artifact byte budget exceeded')
            relative=p.relative_to(root).as_posix();check(relative.isascii() and all(x not in ('','.','..') for x in relative.split('/')),'Unsafe artifact name')
            rows[relative]={'sha256':h.hexdigest(),'size':a.st_size}
    walk(root);return rows

def tree_seal(rows):
    # inventory walks directories and files in the same sorted DFS order as Node stage.treeSeal.
    return digest(json.dumps([[p,v['sha256']] for p,v in rows.items()],ensure_ascii=False,separators=(',',':')).encode())

def retain_assets(old_root,new_root,old_rows,new_rows):
    """Copy only old immutable assets, never old content HTML or metadata."""
    result=dict(new_rows)
    for name,row in old_rows.items():
        if not name.startswith('assets/'): continue
        check(not name.lower().endswith(('.html','.htm')),'Unexpected HTML under historical assets')
        if name in result:
            check(result[name]==row,'Immutable asset path collision: '+name);continue
        target=new_root/name;target.parent.mkdir(parents=True,exist_ok=True)
        with (old_root/name).open('rb') as src,target.open('xb') as dst: shutil.copyfileobj(src,dst)
        target.chmod(0o644);result[name]=row
    check(inventory(new_root)==result,'Retained artifact parity mismatch')
    return result

def section(dump,name):
    marker=('# configuration file '+name+':\n').encode()
    check(dump.count(marker)==1,'Missing or ambiguous Nginx source section')
    body=dump.split(marker,1)[1].split(b'\n# configuration file ',1)[0]
    return body

def reviewed_exact(dump,snippet,expected):
    # The actual snippet bytes must be in the pinned Nginx dump, not a guessed map.
    body=section(dump,snippet).decode('utf-8')
    lines='\n'.join(line.split('#',1)[0] for line in body.splitlines()).strip()
    pattern=re.compile(r'location\s+=\s+(/[a-zA-Z0-9/._-]+)\s*\{\s*(return 308 /[a-zA-Z0-9/._-]+\$is_args\$args;)\s*\}')
    found={}
    for m in pattern.finditer(lines):
        check(m[1] not in found,'Duplicate existing redirect');found[m[1]]=m[2]
    check(not pattern.sub('',lines).strip() and found==expected,'Existing redirect snippet differs from reviewed map')
    return found

# Versioned routing policy is part of the sealed artifact inventory. A missing
# marker means legacy routing, never silently infer a new policy for old releases.
ROUTING_MARKER = 'wk-origin-routing-v2.json'
ROUTING_SHELLS = ('_wk-runtime.htm','_wk-not-found.htm')

def routing_policy(root,rows):
    names=(ROUTING_MARKER,*ROUTING_SHELLS)
    present=[name in rows for name in names]
    if not any(present):return None
    check(all(present),'Incomplete sealed routing artifacts')
    raw=regular(Path(root)/ROUTING_MARKER).read_bytes()
    check(len(raw)<65536 and digest(raw)==rows[ROUTING_MARKER]['sha256'],'Routing marker drift')
    value=json.loads(raw)
    fields={'format','routerSha256','runtimePatterns','entityAdmission','runtimeSha256','notFoundSha256'}
    version=value.get('format')
    check(version in (2,3) and set(value)==(fields if version==2 else fields|{'withdrawnRuntimePaths'}) and value['entityAdmission']=='deferred' and HEX.fullmatch(value['routerSha256']),'Unsupported routing policy')
    if version==3:
        check(value['withdrawnRuntimePaths']==['/music'] and '/music' not in value['runtimePatterns'] and not (Path(root)/'music').exists() and not any(n=='music' or n.startswith('music/') for n in rows),'Invalid runtime withdrawal authority')
    patterns=value['runtimePatterns']
    check(isinstance(patterns,list) and 0<len(patterns)<=250 and all(isinstance(v,str) and re.fullmatch(r'/(?:[A-Za-z0-9_-]+|:[A-Za-z][A-Za-z0-9]*)(?:/(?:[A-Za-z0-9_-]+|:[A-Za-z][A-Za-z0-9]*))*',v) for v in patterns) and patterns==sorted(set(patterns)),'Unsafe routing patterns')
    for name,key in zip(ROUTING_SHELLS,('runtimeSha256','notFoundSha256')):
        check(value[key]==rows[name]['sha256']==digest(regular(Path(root)/name).read_bytes()),'Routing document drift')
    return value

def render_routing_v2(legacy,policy):
    def once(raw,old,new):
        check(raw.count(old)==1,'Missing or ambiguous origin routing anchor')
        return raw.replace(old,new,1)
    out=once(legacy,b'return 301 https://$host$request_uri;',b'return 308 https://wakilisha.africa$request_uri;')
    anchor=b'    index index.html;\n'
    out=once(out,anchor,anchor+b'    if ($host = www.wakilisha.africa) { return 308 https://wakilisha.africa$request_uri; }\n')
    old=b'    location / {\n        try_files $uri $uri/index.html /index.html;\n    }'
    lines=['    # WAKILISHA routing policy v2 (sealed artifact).',
           '    location = / { try_files /index.html =404; }',
           '    location = /index.html { return 308 https://wakilisha.africa/$is_args$args; }',
           '    location = /_wk-runtime.htm { internal; default_type text/html; }',
           '    location = /_wk-not-found.htm { internal; default_type text/html; }',
           '    location = /wk-origin-routing-v2.json { return 404; }',
           '    error_page 404 /_wk-not-found.htm;']
    for route in policy.get('withdrawnRuntimePaths',[]):
        lines.extend('    location = '+variant+' { return 410; }' for variant in (route,route+'/'))
    for route in policy['runtimePatterns']:
        pattern='/'.join('[^/]+' if part.startswith(':') else re.escape(part) for part in route.split('/'))
        lines.append('    location ~* ^'+pattern+'/?$ { try_files $uri $uri/index.html /_wk-runtime.htm; }')
    lines.append('    location / { try_files $uri $uri/index.html =404; }')
    return once(out,old,'\n'.join(lines).encode())

def build_site(switch,before,old_root,new_root,retirements,existing_exact,policy=None):
    # The full dump pin establishes the server context; never rewrite other directives.
    anchor=re.compile(rb'(?m)^([ \t]*)root[ \t]+'+re.escape(str(old_root).encode())+rb'[ \t]*;[ \t]*$')
    check(len(list(anchor.finditer(before)))==1,'Missing or ambiguous legacy root directive')
    for route in (policy or {}).get('withdrawnRuntimePaths',[]):
        check(all(v not in existing_exact and v not in switch.retirement_lines(retirements) for v in (route,route+'/')),'Runtime withdrawal conflicts with existing retirement or redirect')
    replacement=switch.render_include(new_root,retirements,existing_exact).splitlines()[1:]
    legacy=anchor.sub(lambda m:b'\n'.join(m.group(1)+line for line in replacement),before,count=1)
    return render_routing_v2(legacy,policy) if policy is not None else legacy

def durable_new(path,data):
    with Path(path).open('xb') as f:
        os.fchmod(f.fileno(),0o600);f.write(data);f.flush();os.fsync(f.fileno())
    fd=os.open(str(Path(path).parent),os.O_RDONLY)
    try: os.fsync(fd)
    finally: os.close(fd)

def journal(path,value): durable_new(path,(json.dumps(value,sort_keys=True,separators=(',',':'))+'\n').encode())

def activate_first(switch,*,state,site,site_section,old_root,candidate_root,release,old_rows,candidate_seal,nginx_pin,retirement_text,existing_exact,redirect_snippet,dump,validate,reload,probe,rollback_probe,fresh):
    """Run under a shared origin lock; fail closed on any incomplete transaction.
    State is a private, operator-controlled directory outside served roots. Caller
    must use the same lock for other deployment writers and supply independent pins.
    """
    state,site,old_root,candidate_root,release=map(Path,(state,site,old_root,candidate_root,release))
    check(state.is_absolute() and state.resolve()==state and state.is_dir() and state.stat().st_mode&0o077==0,'Private origin state required')
    for root in (old_root,candidate_root,release):
        check(root.is_absolute() and root.resolve()==root and all(x not in ('.','..') for x in root.parts),'Unsafe release path')
    roots=(state,old_root,candidate_root,release)
    check(all(a!=b and a not in b.parents and b not in a.parents for i,a in enumerate(roots) for b in roots[i+1:]),'Overlapping deployment paths')
    check(HEX.fullmatch(candidate_seal) and HEX.fullmatch(nginx_pin),'Independent origin and candidate pins required')
    lock=state/'origin.lock';fd=os.open(lock,os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        check(not (state/'pending.json').exists(),'Unreconciled origin transaction; inspect journal, never retry blindly')
        fresh();before_dump=dump();check(digest(before_dump)==nginx_pin,'Origin configuration preimage drift')
        before=regular(site).read_bytes();body=section(before_dump,site_section)
        check(body==before or body==before+b'\n','Site bytes differ from pinned Nginx dump')
        check(inventory(old_root)==old_rows,'Historical artifact preimage drift')
        candidate_rows=inventory(candidate_root);check(tree_seal(candidate_rows)==candidate_seal,'Candidate artifact seal mismatch')
        rendered=build_site(switch,before,old_root,release,retirement_text,reviewed_exact(before_dump,redirect_snippet,existing_exact),routing_policy(candidate_root,candidate_rows))
        return _activate_locked(switch,state=state,site=site,old_root=old_root,candidate_root=candidate_root,release=release,old_rows=old_rows,candidate_rows=candidate_rows,candidate_seal=candidate_seal,nginx_pin=nginx_pin,before_dump=before_dump,before=before,rendered=rendered,dump=dump,validate=validate,reload=reload,probe=probe,rollback_probe=rollback_probe,fresh=fresh)
    finally: os.close(fd)


def _activate_locked(switch,*,state,site,old_root,candidate_root,release,old_rows,candidate_rows,candidate_seal,nginx_pin,before_dump,before,rendered,dump,validate,reload,probe,rollback_probe,fresh):
    """Caller owns shared origin writer lock; journal before mutation."""
    check(rendered!=before and not release.exists(),'Release already exists or configuration unchanged')
    # Journal precedes any persistent release or configuration write.
    durable_new(state/'before.conf',before);durable_new(state/'candidate.conf',rendered)
    journal(state/'pending.json',{'format':1,'site':str(site),'oldRoot':str(old_root),'release':str(release),'beforeSha256':digest(before),'candidateSha256':digest(rendered),'candidateArtifactSha256':candidate_seal,'nginxDumpSha256':nginx_pin,'publicationActivationAuthority':False})
    try:
        shutil.copytree(candidate_root,release,symlinks=False)
        check(inventory(release)==candidate_rows,'Copied candidate differs')
        union=retain_assets(old_root,release,old_rows,candidate_rows)
        for directory,dirs,files in os.walk(release):
            Path(directory).chmod(0o755)
            for name in files: (Path(directory)/name).chmod(0o644)
        check(inventory(old_root)==old_rows and dump()==before_dump and regular(site).read_bytes()==before,'Origin changed during release preparation')
        fresh()
        def verify_new():
            check(inventory(release)==union,'Activated release drift');fresh();probe(release,union)
        def verify_old():
            check(inventory(old_root)==old_rows and dump()==before_dump,'Rollback preimage differs');rollback_probe(old_root,old_rows)
        active=switch.activate(site,rendered,digest(before),validate,reload,verify_new,verify_old)
        journal(state/'result.json',{'result':'origin-probe-passed','configSha256':active,'release':str(release),'retainedAssets':sum(p.startswith('assets/') and p not in candidate_rows for p in union),'publicationActivationAuthority':False})
        # Keep pending and both preimages until the external Finish is recorded.
        return active
    except BaseException:
        # The primitive rolls back configuration on probe errors. Retain every
        # journal and release byte for interrupted-operation reconciliation.
        raise


def verify_first_adoption_checkpoint(*,state,site,receipt_bytes,result_bytes,evidence_bytes,evidence_pin,main,candidate_rows,old_rows,dump,site_section,validate):
    """Verify historical first-adoption evidence without modifying the journal."""
    state=Path(state)
    fd=os.open(regular(state/'origin.lock'),os.O_RDONLY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_SH|fcntl.LOCK_NB)
        return _verify_checkpoint_locked(state=state,site=site,receipt_bytes=receipt_bytes,result_bytes=result_bytes,evidence_bytes=evidence_bytes,evidence_pin=evidence_pin,main=main,candidate_rows=candidate_rows,old_rows=old_rows,dump=dump,site_section=site_section,validate=validate)
    finally:os.close(fd)

def _verify_checkpoint_locked(*,state,site,receipt_bytes,result_bytes,evidence_bytes,evidence_pin,main,candidate_rows,old_rows,dump,site_section,validate,repeat=False):
    """Read-only reconciliation primitive, not Finish or activation authority.

    evidence_pin must be supplied independently by the caller from an accepted
    operator record. The two stage documents and inventories must come from
    the retained sealed artifact, not reconstructed from the active origin.
    The existing origin lock and all pending/preimage files remain intact.
    """
    import datetime as dt
    state,site=map(Path,(state,site))
    check(state.is_absolute() and state.resolve()==state and state.is_dir() and not state.stat().st_mode&0o077,'Private origin state required')
    check(isinstance(evidence_pin,str) and HEX.fullmatch(evidence_pin) and digest(evidence_bytes)==evidence_pin,'Independent acceptance evidence pin mismatch')
    check(isinstance(main,str) and re.fullmatch('[a-f0-9]{40}',main),'Exact accepted main required')
    def read_bytes(name):
        p=regular(state/name);check(p.stat().st_size<=1024*1024,'Oversized origin journal');return p.read_bytes()
    def instant(value):
        stamp=dt.datetime.fromisoformat(value.replace('Z','+00:00'));check(stamp.tzinfo is not None,'Offset-aware acceptance time required');return stamp
    def rows_pin(rows):return digest(json.dumps(rows,sort_keys=True,separators=(',',':')).encode())
    e=json.loads(evidence_bytes);r=json.loads(receipt_bytes);s=json.loads(result_bytes)
    check(e['main']==main and e['publicationActivationAuthority'] is False and r['publicationActivationAuthority'] is False and s['publicationActivationAuthority'] is False,'Invalid acceptance authority or main')
    check(e['candidateReceiptSha256']==digest(receipt_bytes)==s['receiptPin'] and e['candidateResultSha256']==digest(result_bytes),'Stage receipt or result seal mismatch')
    if s.get('presentationReviewSha256') is not None:
        check(repeat and HEX.fullmatch(s['presentationReviewSha256']) and e.get('presentationReviewSha256')==s['presentationReviewSha256'] and HEX.fullmatch(e.get('presentationBatchesSha256','')) and 100<e.get('changedRoutesObserved',0)<=len(r['routes']),'Presentation review acceptance mismatch')
    check(s['result']=='staged' and e['sourceEpoch']==r['sourceEpoch']==s['sourceEpoch'] and e['manifestSha256']==r['manifestSha256'],'Unbound stage evidence')
    check(e['stageCapturedAt']==r['capturedAt'] and e['sourceEvidenceValidUntil']==r['sourceEvidenceValidUntil'],'Freshness receipt mismatch')
    first,second,active,deadline,observed=map(instant,(e['stageCapturedAt'],e['independentActivationCapturedAt'],e['recordedActivationAt'],e['sourceEvidenceValidUntil'],e['observedAt']))
    check(first<=second<=active<deadline and deadline-first<=dt.timedelta(minutes=15) and active<=observed,'Activation outside original freshness window')
    check(e['routes']==len(r['routes']) and e['retirements']==len(r['retired']) and e.get('directAndPublicPublicationProbes' if repeat else 'directAndPublicSixRoutesAndSitemap')=='passed','Incomplete operator route verification')
    check(e['candidateArtifactSha256']==s['artifactSha256']==tree_seal(candidate_rows) and candidate_rows['seo-metadata-manifest.json']['sha256']==e['manifestSha256'],'Candidate inventory mismatch')
    union=dict(candidate_rows)
    for name,row in old_rows.items():
        if name.startswith('assets/'):
            check(not name.lower().endswith(('.html','.htm')),'Unexpected historical asset HTML')
            check(name not in union or union[name]==row,'Historical asset collision');union[name]=row
    origin=e['origin'];check(origin['status']=='verified' and origin['nginxHealthy'] is True and origin['journalRetained'] is True,'Origin postflight not verified')
    check(origin['artifactSha256']==s['artifactSha256'] and origin['releaseRowsSha256']==rows_pin(union) and origin['rollbackRowsSha256']==rows_pin(old_rows),'Independent origin inventory pin mismatch')
    check(origin['retainedAssets']==len(set(union)-set(candidate_rows)),'Retained asset count mismatch')
    journal_bytes={name:read_bytes(name) for name in ('pending.json','result.json','before.conf','candidate.conf')}
    p=json.loads(journal_bytes['pending.json']);o=json.loads(journal_bytes['result.json'])
    check(p['format']==1 and p['publicationActivationAuthority'] is False and o['publicationActivationAuthority'] is False,'Invalid origin journal authority')
    check(p['release']==o['release']==origin['release'] and p['candidateArtifactSha256']==s['artifactSha256'] and p['site']==str(site),'Origin journal identity mismatch')
    check(Path(p['release']).name=='governed-'+main+'-'+s['artifactSha256'][:16],'Release name not bound to accepted main')
    check(o['result']=='origin-probe-passed' and o['retainedAssets']==origin['retainedAssets'],'Origin transaction not accepted')
    check(digest(journal_bytes['before.conf'])==p['beforeSha256']==origin['beforeSha256'],'Rollback configuration mismatch')
    check(digest(journal_bytes['candidate.conf'])==p['candidateSha256']==o['configSha256']==origin['configSha256'],'Candidate configuration mismatch')
    live=regular(site).read_bytes();check(live==journal_bytes['candidate.conf'],'Active configuration drift')
    body=section(dump(),site_section);check(body==live or body==live+b'\n','Active Nginx configuration drift')
    for root in (Path(p['release']),Path(p['oldRoot'])):
        check(root!=state and root not in state.parents and state not in root.parents,'Overlapping origin state and artifact')
    check(inventory(Path(p['release']))==union,'Active release inventory drift')
    check(inventory(Path(p['oldRoot']))==old_rows,'Rollback inventory drift')
    validate()
    check(all(read_bytes(name)==data for name,data in journal_bytes.items()) and regular(site).read_bytes()==live,'Origin journal changed during reconciliation')
    return {'format':1,'kind':'wakilisha-first-adoption-reconciled-evidence','main':main,'sourceEpoch':e['sourceEpoch'],'receiptSha256':e['candidateReceiptSha256'],'stageResultSha256':e['candidateResultSha256'],'artifactSha256':s['artifactSha256'],'acceptanceEvidenceSha256':evidence_pin,'recordedActivationAt':e['recordedActivationAt'],'sourceEvidenceValidUntil':e['sourceEvidenceValidUntil'],'activeRoot':p['release'],'rollbackRoot':p['oldRoot'],'activeConfigSha256':origin['configSha256'],'rollbackConfigSha256':origin['beforeSha256'],'activeRowsSha256':origin['releaseRowsSha256'],'rollbackRowsSha256':origin['rollbackRowsSha256'],'journalSha256':{name:digest(data) for name,data in journal_bytes.items()},'publicationActivationAuthority':False,'journalsRetained':True}


def canonical_bytes(value):
    return (json.dumps(value,sort_keys=True,separators=(',',':'))+'\n').encode()


def accepted_record(path,data):
    """Publish one complete immutable record, never overwrite, under caller's lock.

    A temporary inode is fsynced before its exclusive link becomes visible.
    Interrupted temporary writes are not authority; a retry may create a new inode.
    """
    import tempfile
    path=Path(path)
    if path.exists() or path.is_symlink():
        check(regular(path).read_bytes()==data,'Conflicting accepted checkpoint')
    else:
        fd,name=tempfile.mkstemp(prefix='.uncommitted-acceptance-',dir=path.parent)
        try:
            with os.fdopen(fd,'wb') as f:
                os.fchmod(f.fileno(),0o600);f.write(data);f.flush();os.fsync(f.fileno())
            os.link(name,path,follow_symlinks=False)
        finally:
            os.unlink(name)
    d=os.open(path.parent,os.O_RDONLY|os.O_DIRECTORY)
    try:os.fsync(d)
    finally:os.close(d)
    return digest(data)


def verify_full_dump_transition(dump,site_section,before,after,old_pin):
    """Prove only the exact site section changed relative to accepted legacy dump."""
    check(HEX.fullmatch(old_pin),'Invalid historical Nginx pin')
    body=section(dump,site_section)
    check(body in (after,after+b'\n'),'Active site section drift')
    marker=('# configuration file '+site_section+':\n').encode()
    start=dump.index(marker)+len(marker);end=start+len(body)
    # Nginx may emit a separator newline in addition to the site's own bytes.
    # Accept only a reconstruction matching the independently retained original hash.
    check(any(digest(dump[:start]+before+suffix+dump[end:])==old_pin for suffix in (b'',b'\n')),'Non-site Nginx configuration drift')


def bind_local_stage(*,pending_bytes,receipt_bytes,result_bytes,capture_bytes,activation_bytes,evidence_bytes,candidate_path):
    """Bind exact retained local stage and two source envelopes to the operator record.

    Existing source validators must also be run by the canonical caller; this is
    byte/identity reconciliation, not a new source-acquisition verifier.
    """
    e,r,s,p,c,a=map(json.loads,(evidence_bytes,receipt_bytes,result_bytes,pending_bytes,capture_bytes,activation_bytes))
    check(str(candidate_path)==p['candidate'] and p['resultPin']==digest(result_bytes)==e['candidateResultSha256'],'Local pending candidate mismatch')
    check(p['sourceEpoch']==s['sourceEpoch']==r['sourceEpoch']==e['sourceEpoch'] and p['validUntil']==r['sourceEvidenceValidUntil'],'Local pending epoch or deadline mismatch')
    check(s['receiptPin']==digest(receipt_bytes)==e['candidateReceiptSha256'],'Local receipt pin mismatch')
    for x in (c,a):
        check(x['kind']=='wakilisha-governed-public-projection' and x['publicationActivationAuthority'] is False,'Invalid retained source envelope')
        check(x['first']['sourceEpoch']==x['second']['sourceEpoch']==e['sourceEpoch'],'Retained source epoch mismatch')
    check(c['second']['capturedAt']==e['stageCapturedAt']==r['capturedAt'] and a['second']['capturedAt']==e['independentActivationCapturedAt'],'Retained source timestamp mismatch')
    check(c['validUntil']==p['validUntil'] and c['metadataSha256']==a['metadataSha256'] and c['articleSha256']==a['articleSha256'],'Retained activation source parity mismatch')
    return {name:digest(data) for name,data in [('pending',pending_bytes),('receipt',receipt_bytes),('result',result_bytes),('capture',capture_bytes),('activation',activation_bytes)]}


def seal_first_adoption(*,state,site,receipt_bytes,result_bytes,evidence_bytes,evidence_pin,main,candidate_rows,old_rows,dump,site_section,validate,pending_bytes,capture_bytes,activation_bytes,candidate_path,retirement_bytes,expected_legacy_dump_pin):
    """Durable historical checkpoint, not future release authority.

    Caller must independently approve evidence_pin, source validators and the
    original Nginx dump pin; this function does no networking or source refresh.
    Original journals are retained. Legacy rsync remains blocked by before.conf
    and pending.json. Replaying identical bytes is a no-op. No config changes.
    """
    state=Path(state);site=Path(site)
    fd=os.open(regular(state/'origin.lock'),os.O_RDONLY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        args=dict(state=state,site=site,receipt_bytes=receipt_bytes,result_bytes=result_bytes,evidence_bytes=evidence_bytes,evidence_pin=evidence_pin,main=main,candidate_rows=candidate_rows,old_rows=old_rows,dump=dump,site_section=site_section,validate=validate)
        checkpoint=_verify_checkpoint_locked(**args)
        local=bind_local_stage(pending_bytes=pending_bytes,receipt_bytes=receipt_bytes,result_bytes=result_bytes,capture_bytes=capture_bytes,activation_bytes=activation_bytes,evidence_bytes=evidence_bytes,candidate_path=candidate_path)
        s=json.loads(result_bytes);p=json.loads(regular(state/'pending.json').read_bytes())
        check(s['retirementsSha256']==digest(retirement_bytes),'Retirement plan pin mismatch')
        check(p['nginxDumpSha256']==expected_legacy_dump_pin,'Original Nginx pin mismatch')
        current_dump=dump();before=regular(state/'before.conf').read_bytes();after=regular(state/'candidate.conf').read_bytes()
        verify_full_dump_transition(current_dump,site_section,before,after,expected_legacy_dump_pin)
        # Keep the archive private and complete enough to reproduce the exact
        # accepted stage, origin preimages and source bindings without re-sealing.
        import base64
        encode=lambda b:base64.b64encode(b).decode('ascii')
        records={name:encode(data) for name,data in [('candidateReceipt',receipt_bytes),('stageResult',result_bytes),('operatorEvidence',evidence_bytes),('localPending',pending_bytes),('retirements',retirement_bytes)]}
        journal_records={name:encode(regular(state/name).read_bytes()) for name in checkpoint['journalSha256']}
        check(all(digest(regular(state/name).read_bytes())==pin for name,pin in checkpoint['journalSha256'].items()),'Journal changed before commit')
        check(regular(site).read_bytes()==after and dump()==current_dump,'Origin changed before checkpoint commit')
        record={'format':1,'kind':'wakilisha-accepted-first-adoption','checkpoint':checkpoint,'localStageSha256':local,'activeNginxDumpSha256':digest(current_dump),'legacyNginxDumpSha256':expected_legacy_dump_pin,'records':records,'journalRecords':journal_records,'candidateRows':candidate_rows,'rollbackRows':old_rows,'publicationActivationAuthority':False}
        data=canonical_bytes(record)
        pin=accepted_record(state/'accepted-first-adoption.json',data)
        return {'acceptedCheckpointSha256':pin,'activeRoot':checkpoint['activeRoot'],'sourceEpoch':checkpoint['sourceEpoch'],'journalsRetained':True,'publicationActivationAuthority':False}
    finally:os.close(fd)


def prepare_second_origin(switch,*,state,site,site_section,redirect_snippet,existing_exact,accepted_pin,candidate_root,release,main,candidate_seal,retirement_text,dump,fresh):
    """Read-only second-adoption plan under caller's shared exclusive origin lock.

    Full lifecycle source/retirement semantics remain the caller's independent
    responsibility. This plan checks only exact accepted origin and artifact state.
    It cannot use the expired first-adoption source receipt as fresh authority.
    """
    import base64
    state,site,candidate_root,release=map(Path,(state,site,candidate_root,release))
    check(state.is_absolute() and state.resolve()==state and state.is_dir() and not state.stat().st_mode&0o077,'Private origin state required')
    chain,unaccepted=read_accepted_chain(state)
    a,tip_pin,tip_state=chain[-1];c=a['checkpoint'];genesis=chain[0][0]
    check(HEX.fullmatch(accepted_pin) and tip_pin==accepted_pin,'Independent accepted checkpoint pin mismatch')
    check(not unaccepted,'Unreconciled repeat transaction; inspect journal')
    old_root=Path(c['activeRoot']);legacy_root=Path(genesis['checkpoint']['rollbackRoot']);roots=(state,old_root,legacy_root,candidate_root,release)
    check(all(p.is_absolute() and p.resolve()==p for p in roots) and all(x!=y and x not in y.parents and y not in x.parents for i,x in enumerate(roots) for y in roots[i+1:]),'Unsafe or overlapping repeat paths')
    check(re.fullmatch('[a-f0-9]{40}',main) and HEX.fullmatch(candidate_seal) and release.name=='governed-'+main+'-'+candidate_seal[:16] and release.parent==old_root.parent and not release.exists(),'Unsafe next release identity')
    fresh();current_dump=dump();before=regular(site).read_bytes();check(digest(current_dump)==a['activeNginxDumpSha256'] and digest(before)==c['activeConfigSha256'],'Accepted origin configuration drift')
    check(section(current_dump,site_section) in (before,before+b'\n'),'Active site section mismatch')
    originals=regular(state/'before.conf').read_bytes();verify_full_dump_transition(current_dump,site_section,originals,before,genesis['legacyNginxDumpSha256'])
    old_rows=inventory(old_root);check(digest(json.dumps(old_rows,sort_keys=True,separators=(',',':')).encode())==c['activeRowsSha256'],'Accepted artifact drift')
    check(inventory(legacy_root)==genesis['rollbackRows'],'Original rollback artifact drift')
    rollback_root=Path(c['rollbackRoot'])
    if rollback_root!=legacy_root:check(inventory(rollback_root)==a['rollbackRows'],'Previous rollback artifact drift')
    candidate_rows=inventory(candidate_root);check(tree_seal(candidate_rows)==candidate_seal,'Next artifact seal mismatch')
    for name,row in old_rows.items():
        if name.startswith('assets/') and name in candidate_rows:check(row==candidate_rows[name],'Historical asset collision: '+name)
    exact=reviewed_exact(current_dump,redirect_snippet,existing_exact)
    prior=base64.b64decode(a['records']['retirements'],validate=True).decode('utf-8');previous=switch.retirement_lines(prior);following=switch.retirement_lines(retirement_text)
    check(all(following.get(path)==body for path,body in previous.items()),'Historical retirement removed or changed')
    old_policy=routing_policy(old_root,old_rows);new_policy=routing_policy(candidate_root,candidate_rows)
    check(old_policy is None or new_policy is not None,'Routing policy downgrade refused')
    check(set((old_policy or {}).get('withdrawnRuntimePaths',[]))<=set((new_policy or {}).get('withdrawnRuntimePaths',[])),'Runtime withdrawal resurrection refused')
    check(build_site(switch,originals,legacy_root,old_root,prior,exact,old_policy)==before,'Accepted configuration not reproducible from original plan')
    rendered=build_site(switch,originals,legacy_root,release,retirement_text,exact,new_policy)
    return dict(site=site,old_root=old_root,candidate_root=candidate_root,release=release,old_rows=old_rows,candidate_rows=candidate_rows,candidate_seal=candidate_seal,nginx_pin=digest(current_dump),before_dump=current_dump,before=before,rendered=rendered)


def activate_second(switch,*,state,site,site_section,redirect_snippet,existing_exact,accepted_pin,candidate_root,release,main,candidate_seal,retirement_text,dump,validate,reload,probe,rollback_probe,fresh):
    """Offline-testable second-switch primitive; not a canonical caller or CLI.

    Never clears original journals. A new unique child transaction remains pending
    until independently reconciled. Further activation requires a separately pinned reconciled generation.
    """
    state=Path(state);fd=os.open(regular(state/'origin.lock'),os.O_RDONLY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        plan=prepare_second_origin(switch,state=state,site=site,site_section=site_section,redirect_snippet=redirect_snippet,existing_exact=existing_exact,accepted_pin=accepted_pin,candidate_root=candidate_root,release=release,main=main,candidate_seal=candidate_seal,retirement_text=retirement_text,dump=dump,fresh=fresh)
        next_state=state/('repeat-'+main+'-'+candidate_seal[:16]);next_state.mkdir(mode=0o700)
        # Persist directory before any child journal or origin mutation.
        d=os.open(state,os.O_RDONLY|os.O_DIRECTORY)
        try:os.fsync(d)
        finally:os.close(d)
        journal(next_state/'parent.json',{'acceptedCheckpointSha256':accepted_pin,'publicationActivationAuthority':False})
        journal(next_state/'plan.json',{'main':main,'artifactSha256':candidate_seal,'retirementsSha256':digest(retirement_text.encode()),'publicationActivationAuthority':False})
        return _activate_locked(switch,state=next_state,**plan,dump=dump,validate=validate,reload=reload,probe=probe,rollback_probe=rollback_probe,fresh=fresh)
    finally:os.close(fd)


# Immutable generation records form one linear chain. No mutable latest pointer
# can be lost between origin and local stage commits; the accepted tip is derived
# from a complete scan, and its digest must still be supplied independently.
def read_accepted_chain(state):
    import base64
    state=Path(state)
    def private_dir(p):
        check(p.is_absolute() and p.resolve()==p and p.is_dir() and not p.stat().st_mode&0o077,'Unsafe generation journal')
    private_dir(state)
    names=('before.conf','candidate.conf','pending.json','result.json')
    def read_record(p,kind):
        data=regular(p).read_bytes();check(len(data)<=128*1024*1024,'Oversized acceptance record')
        a=json.loads(data);check(a['format']==1 and a['kind']==kind and a['publicationActivationAuthority'] is False,'Invalid accepted checkpoint')
        c=a['checkpoint'];check(c['journalsRetained'] is True and set(c['journalSha256'])==set(names),'Incomplete original journal')
        for name in names:
            raw=regular(p.parent/name).read_bytes();check(digest(raw)==c['journalSha256'][name] and raw==base64.b64decode(a['journalRecords'][name],validate=True),'Accepted journal drift')
        for name,key in [('candidateReceipt','receiptSha256'),('stageResult','stageResultSha256'),('operatorEvidence','acceptanceEvidenceSha256')]:
            check(digest(base64.b64decode(a['records'][name],validate=True))==c[key],'Accepted evidence drift')
        evidence=json.loads(base64.b64decode(a['records']['operatorEvidence'],validate=True))
        if evidence.get('workloadApprovalRequired') is True:
            raw=regular(p.parent/'workload-acceptance.json').read_bytes()
            check(raw==base64.b64decode(a['records']['workloadAcceptance'],validate=True) and digest(raw)==a['workloadAcceptanceSha256'],'Accepted workload evidence drift')
        return a,digest(data),p.parent
    genesis=read_record(state/'accepted-first-adoption.json','wakilisha-accepted-first-adoption')
    children={};pending=[];rejected=[]
    dirs=sorted(state.glob('repeat-*'));check(len(dirs)<=1000,'Generation budget exceeded')
    for d in dirs:
        private_dir(d)
        if (d/'rejected.json').exists():
            check(not (d/'accepted.json').exists(),'Child both accepted and rejected')
            rejected.append(d);continue
        if not (d/'accepted.json').exists():
            pending.append(d);continue
        row=read_record(d/'accepted.json','wakilisha-accepted-repeat');a,pin,_=row;c=a['checkpoint']
        parent=json.loads(regular(d/'parent.json').read_bytes())
        check(parent=={'acceptedCheckpointSha256':a['parentSha256'],'publicationActivationAuthority':False},'Parent journal drift')
        check(d.name=='repeat-'+c['main']+'-'+c['artifactSha256'][:16],'Generation journal name mismatch')
        check(digest(regular(d/'plan.json').read_bytes())==a['planSha256'],'Accepted plan drift')
        check(a['parentSha256'] not in children,'Forked accepted generation chain')
        children[a['parentSha256']]=row
    chain=[genesis]
    while chain[-1][1] in children:
        row=children.pop(chain[-1][1]);a,pin,d=row;parent=chain[-1][0];c=a['checkpoint'];pc=parent['checkpoint']
        if 'forwardSupersession' in a:
            original=forward_finish_binding(state,d,parent,chain[-1][1],a)
            check(original in pending,'Superseded child absent or already resolved');pending.remove(original)
        else:check(c['rollbackRoot']==pc['activeRoot'] and c['rollbackConfigSha256']==pc['activeConfigSha256'] and c['rollbackRowsSha256']==pc['activeRowsSha256'],'Broken generation rollback lineage')
        check(a['generation']==len(chain)+1,'Generation sequence mismatch')
        chain.append(row)
    check(not children,'Orphaned accepted generation')
    parents={pin:a for a,pin,_ in chain}
    for d in rejected:
        raw=regular(d/'rejected.json').read_bytes();r=json.loads(raw)
        check(r['format']==1 and r['kind']=='wakilisha-rejected-repeat' and r['publicationActivationAuthority'] is False and r['rollbackProbe']=='passed' and r['parentSha256'] in parents,'Invalid rejected generation record')
        a=parents[r['parentSha256']];c=a['checkpoint']
        check(raw==canonical_bytes(r) and r['snapshot']==failed_child_snapshot(state,d,a,r['parentSha256'],expected_plan=r['snapshot']['plan'] if 'interruption' in r['snapshot'] else None,site_path=r['snapshot']['site']),'Rejected journal drift')
        check(r['activeRoot']==c['activeRoot'] and r['activeConfigSha256']==c['activeConfigSha256'] and r['activeRowsSha256']==c['activeRowsSha256'] and r['activeNginxDumpSha256']==a['activeNginxDumpSha256'],'Rejected parent binding drift')
    return chain,pending


def seal_repeat(*,state,site,site_section,child,accepted_parent_pin,receipt_bytes,result_bytes,evidence_bytes,evidence_pin,main,candidate_rows,old_rows,dump,validate,pending_bytes,capture_bytes,activation_bytes,candidate_path,retirement_bytes,workload_bytes=None,workload_pin=None,forward_product_bytes=None,forward_product_pin=None):
    """Accept a completed child only after independent postflight, not activation.

    An incomplete/rejected child remains fenced for explicit recovery. No journal
    is removed. Production caller must additionally verify source provenance and
    actual lifecycle plan via existing JS validators, and record workload acceptance.
    """
    import base64
    state,site,child=map(Path,(state,site,child))
    fd=os.open(regular(state/'origin.lock'),os.O_RDONLY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        chain,pending=read_accepted_chain(state)
        replay=chain[-1][2]==child and len(chain)>1
        forward=(child/'forward-intent.json').exists()
        check(forward==(forward_product_bytes is not None)==(forward_product_pin is not None),'Explicit forward Finish evidence required')
        intent=json.loads(regular(child/'forward-intent.json').read_bytes()) if forward else None
        check((replay and not pending) or (set(pending)=={child,state/intent['originalChild']} if forward else pending==[child]),'Unreconciled or ambiguous child transaction')
        parent,parent_pin,_=chain[-2] if replay else chain[-1]
        check(HEX.fullmatch(accepted_parent_pin) and parent_pin==accepted_parent_pin,'Independent parent checkpoint pin mismatch')
        check(child.parent==state and child.resolve()==child,'Unsafe child journal')
        check(json.loads(regular(child/'parent.json').read_bytes())=={'acceptedCheckpointSha256':parent_pin,'publicationActivationAuthority':False},'Parent journal drift')
        c=_verify_checkpoint_locked(state=child,site=site,receipt_bytes=receipt_bytes,result_bytes=result_bytes,evidence_bytes=evidence_bytes,evidence_pin=evidence_pin,main=main,candidate_rows=candidate_rows,old_rows=old_rows,dump=dump,site_section=site_section,validate=validate,repeat=True)
        pc=parent['checkpoint']
        if forward:
            original,(bridge,successor)=forward_validate_intent(state,child,parent,parent_pin,intent,candidate_rows,receipt_bytes,result_bytes)
            check(old_rows==bridge and forward_rows_pin(successor)==c['activeRowsSha256'],'Forward physical artifact mismatch')
            if 'epochTransition' in intent:check(capture_bytes==forward_proof_bytes(intent['epochTransition']['newCapture']),'Forward Finish capture differs from epoch proof')
        else:check(c['rollbackRoot']==pc['activeRoot'] and c['rollbackConfigSha256']==pc['activeConfigSha256'] and c['rollbackRowsSha256']==pc['activeRowsSha256'],'Broken generation rollback lineage')
        check(child.name=='repeat-'+main+'-'+c['artifactSha256'][:16],'Generation journal name mismatch')
        local=bind_local_stage(pending_bytes=pending_bytes,receipt_bytes=receipt_bytes,result_bytes=result_bytes,capture_bytes=capture_bytes,activation_bytes=activation_bytes,evidence_bytes=evidence_bytes,candidate_path=candidate_path)
        check(json.loads(result_bytes)['retirementsSha256']==digest(retirement_bytes),'Retirement plan pin mismatch')
        plan_bytes=regular(child/'plan.json').read_bytes()
        check(json.loads(plan_bytes)=={'main':main,'artifactSha256':c['artifactSha256'],'retirementsSha256':digest(retirement_bytes),'publicationActivationAuthority':False},'Origin plan differs from accepted stage')
        preimage_pin=json.loads(regular(child/'forward-bridge.json').read_bytes())['bridgeDumpSha256'] if forward else parent['activeNginxDumpSha256']
        check(json.loads(regular(child/'pending.json').read_bytes())['nginxDumpSha256']==preimage_pin,'Parent Nginx pin mismatch')
        current=dump();before=regular(child/'before.conf').read_bytes();after=regular(child/'candidate.conf').read_bytes()
        verify_full_dump_transition(current,site_section,before,after,preimage_pin)
        if forward:
            original_conf=regular(original/'candidate.conf').read_bytes()
            verify_full_dump_transition(current,site_section,original_conf,after,json.loads(regular(child/'forward-bridge.json').read_bytes())['physicalDumpSha256'])
            verify_full_dump_transition(current,site_section,regular(original/'before.conf').read_bytes(),after,parent['activeNginxDumpSha256'])
        encode=lambda b:base64.b64encode(b).decode('ascii')
        records={n:encode(b) for n,b in [('candidateReceipt',receipt_bytes),('stageResult',result_bytes),('operatorEvidence',evidence_bytes),('localPending',pending_bytes),('retirements',retirement_bytes)]}
        journal_records={n:encode(regular(child/n).read_bytes()) for n in c['journalSha256']}
        check(all(digest(regular(child/n).read_bytes())==pin for n,pin in c['journalSha256'].items()),'Journal changed before commit')
        check(regular(site).read_bytes()==after and dump()==current,'Origin changed before checkpoint commit')
        record={'format':1,'kind':'wakilisha-accepted-repeat','generation':len(chain) if replay else len(chain)+1,'parentSha256':parent_pin,'planSha256':digest(plan_bytes),'checkpoint':c,'localStageSha256':local,'activeNginxDumpSha256':digest(current),'records':records,'journalRecords':journal_records,'candidateRows':candidate_rows,'rollbackRows':old_rows,'publicationActivationAuthority':False}
        evidence=json.loads(evidence_bytes)
        if forward:
            ip=digest(regular(child/'forward-intent.json').read_bytes());forward_product(forward_product_bytes,forward_product_pin,intent,ip,evidence_bytes,evidence_pin)
            check(evidence.get('workloadApprovalRequired') is True and evidence.get('forwardIntentSha256')==ip and isinstance(workload_bytes,bytes) and json.loads(workload_bytes).get('forwardProductSha256')==forward_product_pin,'Forward product/workload approval required')
            record['forwardSupersession']={'intentSha256':ip,'approvalSha256':digest(regular(child/'forward-approval.json').read_bytes()),'bridgeSha256':digest(regular(child/'forward-bridge.json').read_bytes()),'productSha256':forward_product_pin,'originalChild':intent['originalChild'],'originalLocalSha256':intent['originalLocalSha256'],'logicalParent':parent_pin,'publicationActivationAuthority':False}
            records['forwardProduct']=encode(forward_product_bytes)
        if evidence.get('workloadApprovalRequired') is True:
            check(isinstance(workload_bytes,bytes) and isinstance(workload_pin,str) and HEX.fullmatch(workload_pin) and digest(workload_bytes)==workload_pin,'Independent workload approval pin required')
            approval=json.loads(workload_bytes)
            check(approval.get('evidenceSha256')==evidence_pin and approval.get('parentCheckpointSha256')==parent_pin and approval.get('decision')=='accepted' and approval.get('main')==main and approval.get('publicationActivationAuthority') is False,'Workload approval binding differs')
            record['workloadAcceptanceSha256']=workload_pin;records['workloadAcceptance']=encode(workload_bytes)
            if not forward:accepted_record(child/'workload-acceptance.json',workload_bytes)
        else:check(workload_bytes is None and workload_pin is None,'Unexpected workload approval')
        if forward:
            # Validate everything before committing acceptance; partial evidence
            # publication stays pending and identical replay is safe.
            forward_finish_binding(state,child,parent,parent_pin,record,product_bytes=forward_product_bytes)
            check(inventory(Path(intent['physicalRoot']))==intent['physicalRows'] and forward_rows_pin(inventory(Path(pc['activeRoot'])))==pc['activeRowsSha256'],'Original physical or accepted artifact drift before Finish')
            accepted_record(child/'forward-product.json',forward_product_bytes)
            accepted_record(child/'workload-acceptance.json',workload_bytes)
            forward_finish_binding(state,child,parent,parent_pin,record)
        pin=accepted_record(child/'accepted.json',canonical_bytes(record))
        return {'acceptedCheckpointSha256':pin,'activeRoot':c['activeRoot'],'sourceEpoch':c['sourceEpoch'],'generation':record['generation'],'journalsRetained':True,'publicationActivationAuthority':False}
    finally:os.close(fd)


def failed_child_snapshot(state,child,parent,parent_pin,expected_plan=None,site_path=None):
    """Inspect the durable prefix without inferring a successful activation.

    Incomplete pre-activation journals require an independently bound local plan.
    Unknown extra files, malformed durable records and successful children HOLD.
    """
    state,child=map(Path,(state,child));c=parent['checkpoint']
    check(child.parent==state and child.resolve()==child,'Unsafe failed child directory')
    order=('parent.json','plan.json','before.conf','candidate.conf','pending.json');names=set(order)
    present=set()
    if child.exists():
        check(child.is_dir() and not child.stat().st_mode&0o077,'Unsafe failed child directory');present={p.name for p in child.iterdir()}-{'rejected.json'}
    full=present==names
    check(full or expected_plan is not None and present==set(order[:len(present)]),'Incomplete or successful child; explicit incident reconciliation required')
    raws={n:regular(child/n).read_bytes() for n in present}
    check(all(len(b)<=1024*1024 for b in raws.values()),'Oversized failed child journal')
    plan=json.loads(raws['plan.json']) if 'plan.json' in raws else expected_plan
    check(isinstance(plan,dict) and set(plan)=={'main','artifactSha256','retirementsSha256','publicationActivationAuthority'} and plan['publicationActivationAuthority'] is False and re.fullmatch('[a-f0-9]{40}',plan['main']) and all(HEX.fullmatch(plan[k]) for k in ('artifactSha256','retirementsSha256')),'Invalid failed child plan')
    check(expected_plan is None or plan==expected_plan,'Failed child plan differs from independent local stage')
    if 'parent.json' in raws:check(json.loads(raws['parent.json'])=={'acceptedCheckpointSha256':parent_pin,'publicationActivationAuthority':False},'Failed child parent mismatch')
    name=plan['main']+'-'+plan['artifactSha256'][:16];release=Path(c['activeRoot']).parent/('governed-'+name)
    check(child.name=='repeat-'+name and release.resolve()==release,'Failed release identity mismatch')
    if 'before.conf' in raws:check(digest(raws['before.conf'])==c['activeConfigSha256'],'Failed child configuration journal mismatch')
    if 'candidate.conf' in raws:check(raws['before.conf']!=raws['candidate.conf'],'Failed child configuration journal mismatch')
    if full:
        p=json.loads(raws['pending.json'])
        check(p['format']==1 and p['publicationActivationAuthority'] is False and p['oldRoot']==c['activeRoot'] and p['nginxDumpSha256']==parent['activeNginxDumpSha256'] and p['candidateArtifactSha256']==plan['artifactSha256'] and p['release']==str(release),'Failed child preimage mismatch')
        check(digest(raws['before.conf'])==p['beforeSha256'] and digest(raws['candidate.conf'])==p['candidateSha256'],'Failed child configuration journal mismatch')
        check(site_path is None or site_path==p['site'],'Failed child site mismatch');site_path=p['site']
    else:
        check(site_path is not None and Path(site_path).is_absolute() and not release.exists(),'Partial journal has unexpected release or unknown site')
    rows=inventory(release) if release.exists() else None
    return {'journalSha256':{n:digest(b) for n,b in raws.items()},'release':str(release),'failedRowsSha256':None if rows is None else digest(canonical_bytes(rows)),'parentSha256':parent_pin,'plan':plan,'site':site_path,**({} if full else {'interruption':'before-release' if present else 'not-started'})}

def seal_rejected_repeat(*,state,child,site,site_section,accepted_parent_pin,expected_journal_sha256,dump,validate,rollback_probe,expected_plan=None,expected_snapshot_sha256=None):
    """Explicit, non-activating reconciliation of an independently verified rollback.

    The caller supplies the independently reviewed journal hashes and performs
    actual origin/public rollback probes. A still-active candidate is rejected,
    not silently rolled back. The failed release and every journal are retained.
    """
    state,child,site=map(Path,(state,child,site));fd=os.open(regular(state/'origin.lock'),os.O_RDONLY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        chain,pending=read_accepted_chain(state);parent,pin,_=chain[-1];c=parent['checkpoint']
        check(pin==accepted_parent_pin and HEX.fullmatch(pin),'Independent accepted parent pin mismatch')
        replay=(child/'rejected.json').exists()
        check((replay and not pending) or pending==[child] or (not pending and not child.exists() and expected_plan is not None),'Ambiguous failed child')
        snap=failed_child_snapshot(state,child,parent,pin,expected_plan=expected_plan,site_path=str(site))
        if expected_snapshot_sha256 is not None:check(digest(canonical_bytes(snap))==expected_snapshot_sha256,'Independent recovery snapshot pin mismatch')
        check(snap['journalSha256']==expected_journal_sha256,'Independent failed journal pin mismatch')
        check(snap['site']==str(site),'Failed child site mismatch')
        active=Path(c['activeRoot']);rows=inventory(active);before=regular(site).read_bytes();d=dump()
        check(digest(before)==c['activeConfigSha256'] and digest(d)==parent['activeNginxDumpSha256'] and section(d,site_section) in (before,before+b'\n'),'Accepted parent is not active; recovery held')
        check(digest(json.dumps(rows,sort_keys=True,separators=(',',':')).encode())==c['activeRowsSha256'],'Accepted parent artifact drift')
        genesis=chain[0][0];check(inventory(Path(genesis['checkpoint']['rollbackRoot']))==genesis['rollbackRows'],'Original rollback artifact drift')
        check(inventory(Path(c['rollbackRoot']))==parent['rollbackRows'],'Previous rollback artifact drift')
        validate();rollback_probe(active,rows)
        check(regular(site).read_bytes()==before and dump()==d and inventory(active)==rows and failed_child_snapshot(state,child,parent,pin,expected_plan=expected_plan,site_path=str(site))==snap,'Recovery evidence changed during probe')
        record={'format':1,'kind':'wakilisha-rejected-repeat','parentSha256':pin,'snapshot':snap,'activeRoot':str(active),'activeConfigSha256':c['activeConfigSha256'],'activeRowsSha256':c['activeRowsSha256'],'activeNginxDumpSha256':parent['activeNginxDumpSha256'],'rollbackProbe':'passed','publicationActivationAuthority':False}
        # No current timestamp in the canonical record: identical replay is safe.
        if not child.exists():
            child.mkdir(mode=0o700);d=os.open(state,os.O_RDONLY|os.O_DIRECTORY)
            try:os.fsync(d)
            finally:os.close(d)
        seal=accepted_record(child/'rejected.json',canonical_bytes(record))
        return {'rejectedCheckpointSha256':seal,'acceptedCheckpointSha256':pin,'activeRoot':str(active),'journalsRetained':True,'publicationActivationAuthority':False}
    finally:os.close(fd)

# Explicit code-only supersession. The ordinary repeat transaction and Finish
# do not infer this authority from an active, unaccepted generation.
FORWARD_JOURNALS=('before.conf','candidate.conf','parent.json','pending.json','plan.json','result.json')
FORWARD_RUNTIME=('.js','.mjs','.css','.wasm','.woff','.woff2','.ttf')
FORWARD_EVIDENCE=('origin','postflight','failure','performance','compatibility')

def forward_rows_pin(rows):
    return digest(json.dumps(rows,sort_keys=True,separators=(',',':')).encode())

def forward_pinned(raw,pin):
    check(isinstance(raw,bytes) and isinstance(pin,str) and HEX.fullmatch(pin) and digest(raw)==pin,'Independent forward evidence pin mismatch')
    return json.loads(raw)

def forward_runtime(name):
    return name.startswith('assets/') or name.lower().endswith(FORWARD_RUNTIME)

def forward_config(raw,source,target):
    # Exactly one root directive. No other routing/security directive is changed.
    a=re.compile(rb'(?m)^([ \t]*root[ \t]+)'+re.escape(str(source).encode())+rb'([ \t]*;[ \t]*)$')
    check(source!=target and len(list(a.finditer(raw)))==1,'Forward root directive mismatch')
    return a.sub(lambda m:m[1]+str(target).encode()+m[2],raw,count=1)

def forward_original(state,child,parent,parent_pin,evidence,pins):
    """Verify retained review and successful but unaccepted original journal."""
    check(set(evidence)==set(pins)==set(FORWARD_EVIDENCE),'Incomplete forward evidence')
    x={k:forward_pinned(evidence[k],pins[k]) for k in FORWARD_EVIDENCE}
    o,p,b,s,c=(x[k] for k in FORWARD_EVIDENCE);pc=parent['checkpoint'];origin=o['origin']
    check(o['kind']=='gen12-origin-read-only-review' and o['format']==1 and o['productionWrites'] is False and o['publicationActivationAuthority'] is False and o['parentSha256']==p['parentCheckpointSha256']==parent_pin and o['parentGeneration']==parent.get('generation',1),'Forward logical parent mismatch')
    check(child.parent==state and child.resolve()==child and child.is_dir() and not child.stat().st_mode&0o077 and set(f.name for f in child.iterdir())==set(FORWARD_JOURNALS),'Original successful journal changed or resolved')
    raw={n:regular(child/n).read_bytes() for n in FORWARD_JOURNALS};j={n:digest(v) for n,v in raw.items()}
    check(j==o['journalSha256'] and o['child']==child.name,'Original journal pin mismatch')
    pj,pl,pn,res=map(json.loads,(raw['parent.json'],raw['plan.json'],raw['pending.json'],raw['result.json']))
    check(pj=={'acceptedCheckpointSha256':parent_pin,'publicationActivationAuthority':False} and pl['publicationActivationAuthority'] is False and pn['publicationActivationAuthority'] is False and res['publicationActivationAuthority'] is False,'Original journal authority mismatch')
    check(origin==p['origin'] and origin['status']=='verified' and origin['nginxHealthy'] is True and origin['journalRetained'] is True and p['publicationActivationAuthority'] is False,'Original postflight mismatch')
    check(pl['main']==p['main']==b['main'] and pl['artifactSha256']==pn['candidateArtifactSha256']==p['candidateArtifactSha256']==origin['artifactSha256']==b['artifactSha256'] and child.name=='repeat-'+pl['main']+'-'+pl['artifactSha256'][:16],'Original release identity mismatch')
    check(pn['release']==res['release']==origin['release'] and pn['oldRoot']==pc['activeRoot'] and pn['nginxDumpSha256']==parent['activeNginxDumpSha256'] and pn['beforeSha256']==digest(raw['before.conf'])==pc['activeConfigSha256']==origin['beforeSha256'] and pn['candidateSha256']==digest(raw['candidate.conf'])==res['configSha256']==origin['configSha256'] and res['result']=='origin-probe-passed' and res['retainedAssets']==origin['retainedAssets'] and origin['rollbackRowsSha256']==pc['activeRowsSha256'],'Original physical preimage mismatch')
    import datetime as dt
    instant=lambda v:dt.datetime.fromisoformat(v.replace('Z','+00:00'))
    check(instant(p['recordedActivationAt'])<=instant(p['observedAt'])<=instant(b['startedAt'])<instant(b['endedAt']) and b['networkMode']=='fresh Chromium contexts; mutation guard; no mocked or substituted responses; routing disables browser cache' and b['statuses']['startup']==0,'Original live evidence chronology or mode mismatch')
    check(b['parent']==parent_pin and b['postflightSha256']==pins['postflight'] and b['performanceSha256']==pins['performance'] and b['productionWrites'] is False and b['finish'] is False and b['statuses']['performance']!=0,'Original failure receipt mismatch')
    check(isinstance(s,list) and sorted((v['width'],v['iteration']) for v in s)==[(390,1),(390,2),(390,3),(1440,1),(1440,2),(1440,3)] and all(v['failure'] is None and v['errors']==[] and type(v['firstCardMs']) in (int,float) and 2000<v['firstCardMs']<60000 and v['initialCards']==30 and v['initialRpc']==1 and v['initialRegistry']==0 and len(v['rpc'])==1 and v['rpc'][0]['status']==200 for v in s),'Original strict failure not established')
    check(c['productionWrites'] is False and c['publicationActivationAuthority'] is False and c['retainedBuild'] is True and c['rebuild'] is False and c['servingRowsSha256']==origin['releaseRowsSha256'] and c['localStaticHttpOld']==c['localStaticHttpNew'] and c['localStaticHttpOld']>0 and c['integrityChecks'] and all(v is True for v in c['integrityChecks'].values()),'Compatibility receipt invalid')
    return x,raw,pl,pn

def forward_pair(physical,candidate):
    successor=dict(candidate);bridge=dict(physical)
    for n,v in physical.items():
        if not forward_runtime(n):continue
        if n.startswith('assets/'):
            check(not n.lower().endswith(('.html','.htm')),'Unexpected historical asset HTML')
            check(n not in successor or successor[n]==v,'Forward asset URL collision: '+n);successor[n]=v
        else:check(successor.get(n)==v,'Serving non-asset runtime missing or changed: '+n)
    for n,v in successor.items():
        if not forward_runtime(n):continue
        check(n not in bridge or bridge[n]==v,'Reverse asset URL collision: '+n);bridge[n]=v
    check(physical.get('wk-theme-bootstrap-v1.js')==candidate.get('wk-theme-bootstrap-v1.js') and 'wk-theme-bootstrap-v1.js' in physical and 'wk-theme-bootstrap-v2.js' in candidate and candidate['wk-theme-bootstrap-v2.js']!=physical['wk-theme-bootstrap-v1.js'],'Versioned bootstrap mismatch')
    return bridge,successor


# Repository-only forward epoch transition. Keep ordinary same-epoch reuse
# unchanged. These are the four reviewed Gen12 static inputs; any other static
# delta requires a new review/contract, never a permissive fallback.
FORWARD_STATIC_REVIEW = frozenset(('index.html',
    'scripts/deploy/governed-origin-transaction.py',
    'scripts/deploy/governed-production-frontend.py',
    'scripts/deploy/governed-repeat-finish.py'))
FORWARD_PHYSICAL_STATIC_REVIEW = frozenset(('index.html',))
FORWARD_STATIC_SURFACES = {
    'static': (('seo_overrides','public.seo_content_overrides'),),
    'briefings': (('articles','public.wk_articles'),('published_articles','public.wk_article_publication_snapshots'),('guides','public.guides'),('seo_overrides','public.seo_content_overrides')),
    'taxonomy': (('articles','public.wk_articles'),('published_articles','public.wk_article_publication_snapshots'),('resource_aliases','editorial.resource_aliases'),('chart_aliases','public.wk_chart_slug_aliases_v2'),('seo_overrides','public.seo_content_overrides')),
}

def forward_stable(value):
    # Only source fingerprint envelopes (ASCII keys, integer counts, strings,
    # booleans) are hashed here. Full metadata/article objects are compared and
    # their canonical JS digests are retained, not reserialized as Python hashes.
    return json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=False).encode()

def forward_proof_blob(raw):
    import base64,zlib
    check(isinstance(raw,bytes) and len(raw)<=48*1024*1024,'Forward evidence byte budget')
    return base64.b64encode(zlib.compress(raw,9)).decode('ascii')

def forward_proof_bytes(value):
    import base64,zlib
    check(isinstance(value,str) and len(value)<=64*1024*1024,'Forward proof byte budget')
    d=zlib.decompressobj();raw=d.decompress(base64.b64decode(value,validate=True),48*1024*1024+1)
    check(d.eof and not d.unused_data and not d.unconsumed_tail and len(raw)<=48*1024*1024,'Invalid compressed forward proof')
    return raw

def forward_repository_epoch(parent,main,prior,r,s,retained_rows,rows,proof,*,physical_rows,original_local,postflight):
    """Validate a pinned repository-only transition; never confer approval.

    Historical capture is authenticated by the accepted checkpoint. Fresh
    capture/scan and inventory bytes are included in the separately approved
    intent. Git blob manifests are reconstructed by the local caller and bound
    to all three static seals. Canonical JS acquisition and lifecycle validation are
    still required. No freshness extension or historical receipt rewriting.
    """
    check(isinstance(proof,dict) and set(proof)=={'format','kind','main','acceptedMain','oldCapture','physicalCapture','newCapture','scan','oldInventory','physicalInventory','newInventory','physicalReceipt','physicalMain','oldFallback','newFallback','staticInputs','publicationActivationAuthority'} and proof['format']==1 and proof['kind']=='wakilisha-forward-repository-epoch-v1' and proof['publicationActivationAuthority'] is False,'Explicit repository epoch proof required')
    check(len(forward_stable(proof))<32*1024*1024,'Repository epoch proof exceeds intent budget')
    pc=parent['checkpoint'];check(proof['main']==main and proof['acceptedMain']==pc['main'] and re.fullmatch('[a-f0-9]{40}',main) and main!=pc['main'],'Repository epoch main binding mismatch')
    oldraw,physraw,newraw,scanraw,oldinv,physinv,newinv,physreceipt=(forward_proof_bytes(proof[k]) for k in ('oldCapture','physicalCapture','newCapture','scan','oldInventory','physicalInventory','newInventory','physicalReceipt'))
    check(digest(oldraw)==parent['localStageSha256']['capture'] and digest(scanraw)==s['scanPin'],'Repository epoch capture/scan pin mismatch')
    check(proof['physicalMain']==postflight['main'] and re.fullmatch('[a-f0-9]{40}',proof['physicalMain']) and proof['physicalMain']!=pc['main'] and proof['physicalMain']!=main,'Physical epoch main binding mismatch')
    check(postflight['publicationActivationAuthority'] is False and digest(physraw)==original_local['capture'] and digest(physreceipt)==original_local['receipt']==postflight['candidateReceiptSha256'],'Physical epoch capture/receipt pin mismatch')
    check(forward_rows_pin(physical_rows)==postflight['origin']['releaseRowsSha256'],'Physical epoch inventory seal mismatch')
    old,physical,new,scan,pr=map(json.loads,(oldraw,physraw,newraw,scanraw,physreceipt));a,h,b=old['second'],physical['second'],new['second']
    check(h['sourceEpoch']==pr['sourceEpoch']==postflight['sourceEpoch'] and len({a['sourceEpoch'],h['sourceEpoch'],b['sourceEpoch']})==3,'Physical epoch source identity mismatch')
    check(scan==b and a['sourceEpoch']==prior['sourceEpoch']==pc['sourceEpoch'] and b['sourceEpoch']==r['sourceEpoch']==s['sourceEpoch'] and a['sourceEpoch']!=b['sourceEpoch'],'Repository epoch source identity mismatch')
    check(s.get('codeOnlyReuse',False) is False and not s.get('retirementEvidenceSha256'),'Repository epoch must not impersonate code-only reuse or retire routes')
    check(all(prior[k]==r[k] for k in ('format','origin','complete','manifestSha256','routes','retired','publicationActivationAuthority')) and r['publicationActivationAuthority'] is False,'Repository epoch changes public receipt authority')
    check(all(prior[k]==pr[k] for k in ('format','origin','complete','manifestSha256','routes','retired','publicationActivationAuthority')) and pr['manifestSha256']==postflight['manifestSha256'],'Original Gen12 public receipt authority mismatch')
    for capture,receipt in ((old,prior),(physical,pr),(new,r)):
        check(capture['format']==1 and capture['kind']=='wakilisha-governed-public-projection' and capture['publicationActivationAuthority'] is False and capture['validUntil']==receipt['sourceEvidenceValidUntil'] and capture['second']['capturedAt']==receipt['capturedAt'],'Repository epoch capture envelope mismatch')
        for q in (capture['first'],capture['second']):
            check(q['readOnly'] is True and q['completeAllowlistScan'] is True and q['publicationActivationAuthority'] is False and q['sourceEpoch']==receipt['sourceEpoch'],'Repository epoch capture authority mismatch')
            check(all(q[k]==capture['second'][k] for k in ('tables','static','surfaces','statementBinding','protocol','querySha256')),'Repository epoch replay mismatch')
            ev=q['publicationEvidence'];check(ev['publicationActivationAuthority'] is False and set(ev)=={'protocol','observedAt','validUntil','people','playlists','publicationActivationAuthority'},'Restricted evidence shape mismatch')
            check(all(ev[k]==capture['second']['publicationEvidence'][k] for k in ('protocol','people','playlists','publicationActivationAuthority')),'Restricted replay content changed')
            check(digest(forward_stable({'protocol':q['protocol'],'project':q['projectRef'],'surfaces':q['surfaces'],'statementBinding':q['statementBinding']}))==q['sourceEpoch'],'Repository epoch digest mismatch')
            check(q['statementBinding']['metadataSha256']==capture['metadataSha256'] and q['statementBinding']['articleSha256']==capture['articleSha256'],'Repository projection binding mismatch')
        expected={n:{'complete':True,'sourceEpoch':receipt['sourceEpoch'],'rowCount':v['rowCount'],'digest':v['digest']} for n,v in capture['second']['surfaces'].items()}
        check(receipt['surfaces']==expected,'Repository epoch receipt surface mismatch')
    for q,cap in ((h,physical),(b,new)):
        check(all(a[k]==q[k] for k in ('tables','statementBinding','protocol','querySha256','projectRef','origin','databaseRole','isolation','queryCount','rowCount')),'Repository epoch database or acquisition drift')
        check(all(a['publicationEvidence'][k]==q['publicationEvidence'][k] for k in ('protocol','people','playlists','publicationActivationAuthority')),'Repository epoch restricted publication drift')
        check(all(old[k]==cap[k] for k in ('metadata','metadataSha256','articleSha256')) and old['article']['stories']==cap['article']['stories'],'Repository epoch changes public content')
    static=proof['staticInputs'];check(isinstance(static,list) and len(static)==a['static']['rowCount']==h['static']['rowCount']==b['static']['rowCount'] and 0<len(static)<=1000,'Repository static input count mismatch')
    seen=set();changed=set();physical_changed=set()
    for v in static:
        check(set(v)=={'path','acceptedSha256','physicalSha256','successorSha256'} and isinstance(v['path'],str) and v['path'].isascii() and not v['path'].startswith('/') and all(x not in ('','.','..') for x in v['path'].split('/')) and v['path'] not in seen and all(HEX.fullmatch(v[k]) for k in ('acceptedSha256','physicalSha256','successorSha256')),'Unsafe repository static input proof')
        seen.add(v['path'])
        if v['acceptedSha256']!=v['successorSha256']:changed.add(v['path'])
        if v['acceptedSha256']!=v['physicalSha256']:physical_changed.add(v['path'])
    check(changed==FORWARD_STATIC_REVIEW and physical_changed==FORWARD_PHYSICAL_STATIC_REVIEW,'Unreviewed repository static input delta')
    for q,key in ((a,'acceptedSha256'),(h,'physicalSha256'),(b,'successorSha256')):
        check(digest(forward_stable([{'path':v['path'],'sha256':v[key]} for v in static]))==q['static']['digest'],'Repository static digest mismatch')
        for name,defs in FORWARD_STATIC_SURFACES.items():
            refs=[{'table':table,**q['tables'][n]} for n,table in defs]+[{'table':'repository.static-SEO-authority',**q['static']}]
            expected={'rowCount':sum(v['rowCount'] for v in refs),'digest':digest(forward_stable(refs)),'tableCount':len(refs)}
            check(q['surfaces'][name]==expected,'Repository static surface derivation mismatch: '+name)
    for q in (h,b):
        check(set(a['surfaces'])==set(q['surfaces']) and {n for n in a['surfaces'] if a['surfaces'][n]!=q['surfaces'][n]}==set(FORWARD_STATIC_SURFACES),'Unexpected repository epoch surface delta')
        check(all(a['surfaces'][n]['rowCount']==q['surfaces'][n]['rowCount'] and a['surfaces'][n]['tableCount']==q['surfaces'][n]['tableCount'] for n in a['surfaces']),'Repository epoch surface count drift')
    name='governed-seo-inventory.json';row=lambda raw:{'sha256':digest(raw),'size':len(raw)}
    check(physical_rows['seo-metadata-manifest.json']==retained_rows['seo-metadata-manifest.json']==rows['seo-metadata-manifest.json']==parent['candidateRows']['seo-metadata-manifest.json'] and rows['seo-metadata-manifest.json']['sha256']==prior['manifestSha256'],'Repository epoch manifest byte mismatch')
    check(row(oldinv)==parent['candidateRows'][name],'Accepted inventory byte binding mismatch')
    check(row(physinv)==physical_rows[name]==retained_rows[name],'Physical/retained inventory byte binding mismatch')
    check(row(newinv)==rows[name],'Fresh inventory byte binding mismatch')
    oi,hi,ni=map(json.loads,(oldinv,physinv,newinv));check(set(oi)==set(hi)==set(ni)=={'format','sourceEpoch','manifestSha256','routes'} and oi['format']==1 and oi['sourceEpoch']==prior['sourceEpoch'] and hi['sourceEpoch']==postflight['sourceEpoch'] and ni['sourceEpoch']==r['sourceEpoch'] and oi['manifestSha256']==prior['manifestSha256'] and hi=={**oi,'sourceEpoch':pr['sourceEpoch']} and ni=={**oi,'sourceEpoch':r['sourceEpoch']},'Repository epoch changes governed inventory authority')
    oldfallback,newfallback=(forward_proof_bytes(proof[k]) for k in ('oldFallback','newFallback'));name='public-magazine-fallback.json'
    check(row(oldfallback)==parent['candidateRows'][name] and row(newfallback)==rows[name],'Repository epoch fallback byte binding mismatch')
    fo,fn=map(json.loads,(oldfallback,newfallback));check(isinstance(fo.get('generatedAt'),str) and isinstance(fn.get('generatedAt'),str) and isinstance(fo.get('stories'),list) and fo['stories'] and {k:v for k,v in fo.items() if k!='generatedAt'}=={k:v for k,v in fn.items() if k!='generatedAt'},'Repository epoch changes fallback content')
    return digest(newraw)

def forward_artifact_delta(retained_rows,rows,repository_epoch=False):
    delta={n for n in set(rows)|set(retained_rows) if rows.get(n)!=retained_rows.get(n)}
    check(all(n in rows and n in retained_rows and not forward_runtime(n) and (n.lower().endswith(('.html','.htm')) or n=='public-magazine-fallback.json' or (repository_epoch and n=='governed-seo-inventory.json')) for n in delta),'Fresh stage changes retained runtime or authority outside reviewed document material')
    return delta

def forward_intent(*,state,child,parent,parent_pin,evidence,pins,main,candidate_rows,retained_candidate_rows,physical_rows,receipt_bytes,result_bytes,site,site_section,original_local,epoch_transition=None):
    import base64
    x,raw,pl,pn=forward_original(state,child,parent,parent_pin,evidence,pins);c=x['compatibility'];o=x['origin']['origin']
    check(re.fullmatch('[a-f0-9]{40}',main) and main!=pl['main'],'Invalid successor main')
    check(forward_rows_pin(physical_rows)==o['releaseRowsSha256'],'Physical serving inventory mismatch')
    order=lambda rows:{n:rows[n] for n in sorted(rows,key=lambda n:tuple(n.split('/')))}
    candidate_rows=order(candidate_rows);retained_candidate_rows=order(retained_candidate_rows)
    check(tree_seal(retained_candidate_rows)==c['restoredArtifactSha256'],'Retained build artifact mismatch')
    old_bridge,old_successor=forward_pair(physical_rows,retained_candidate_rows)
    check(forward_rows_pin(old_bridge)==c['reverseFixtureRowsSha256'] and forward_rows_pin(old_successor)==c['successorFixtureRowsSha256'],'Retained paired compatibility mismatch')
    # A fresh governed publication capture may re-render documents. No runtime
    # bytes may change without a new build and compatibility review.
    forward_artifact_delta(retained_candidate_rows,candidate_rows,epoch_transition is not None)
    bridge,successor=forward_pair(physical_rows,candidate_rows);check(bridge==old_bridge,'Fresh stage changes reverse compatibility')
    r,s=json.loads(receipt_bytes),json.loads(result_bytes);prior=json.loads(base64.b64decode(parent['records']['candidateReceipt'],validate=True))
    check(r['manifestSha256']==x['postflight']['manifestSha256'],'Original publication manifest authority mismatch')
    if epoch_transition is None:
        check(all(r[k]==prior[k] for k in ('sourceEpoch','manifestSha256','routes','retired','surfaces')) and r['sourceEpoch']==x['postflight']['sourceEpoch'] and s.get('codeOnlyReuse') is True,'Not exact code-only publication parity')
    else:forward_repository_epoch(parent,main,prior,r,s,retained_candidate_rows,candidate_rows,epoch_transition,physical_rows=physical_rows,original_local=original_local,postflight=x['postflight'])
    check(s['result']=='staged' and s['publicationActivationAuthority'] is False and r['publicationActivationAuthority'] is False and s['artifactSha256']==tree_seal(candidate_rows) and s['sourceEpoch']==r['sourceEpoch'] and s['receiptPin']==digest(receipt_bytes) and s['retirementsSha256']==pl['retirementsSha256'],'Successor stage identity mismatch')
    check(str(site)==pn['site'] and isinstance(site_section,str) and site_section.startswith('/'),'Site identity mismatch')
    required={'pending','receipt','result','capture','activation','activationRecord','postflight','retirements'}
    check(set(original_local)==required and all(HEX.fullmatch(v) for v in original_local.values()) and original_local['receipt']==x['postflight']['candidateReceiptSha256'] and original_local['result']==x['postflight']['candidateResultSha256'] and original_local['activationRecord']==x['postflight']['activationRecordSha256'] and original_local['postflight']==pins['postflight'],'Original local stage binding mismatch')
    name=main+'-'+s['artifactSha256'][:16];physical=Path(pn['release']);base=physical.parent;bridge_root=base/('forward-rollback-'+name);release=base/('governed-'+name)
    check(all(p.is_absolute() and p.resolve()==p for p in (physical,bridge_root,release)) and len({physical,bridge_root,release,Path(parent['checkpoint']['activeRoot'])})==4,'Unsafe supersession roots')
    bconf=forward_config(raw['candidate.conf'],physical,bridge_root);aconf=forward_config(bconf,bridge_root,release)
    return {'format':1,'kind':'wakilisha-forward-intent-v1','logicalParent':parent_pin,'originalChild':child.name,'originalJournalSha256':x['origin']['journalSha256'],'originalLocalSha256':original_local,'evidencePins':pins,'evidence':{k:base64.b64encode(v).decode('ascii') for k,v in evidence.items()},'main':main,'artifactSha256':s['artifactSha256'],'receiptSha256':digest(receipt_bytes),'resultSha256':digest(result_bytes),'retirementsSha256':s['retirementsSha256'],'physicalRoot':str(physical),'bridgeRoot':str(bridge_root),'release':str(release),'site':str(site),'siteSection':site_section,'physicalRows':physical_rows,'retainedCandidateRows':retained_candidate_rows,'physicalRowsSha256':forward_rows_pin(physical_rows),'bridgeRowsSha256':forward_rows_pin(bridge),'successorRowsSha256':forward_rows_pin(successor),'physicalConfigSha256':digest(raw['candidate.conf']),'bridgeConfigSha256':digest(bconf),'successorConfigSha256':digest(aconf),**({'epochTransition':epoch_transition} if epoch_transition is not None else {}),'publicationActivationAuthority':False}

def forward_validate_intent(state,child,parent,parent_pin,intent,candidate_rows,receipt_bytes,result_bytes):
    import base64
    original=state/intent['originalChild'];check(original.parent==state and original!=child,'Unsafe original child identity')
    e={k:base64.b64decode(v,validate=True) for k,v in intent['evidence'].items()}
    expected=forward_intent(state=state,child=original,parent=parent,parent_pin=parent_pin,evidence=e,pins=intent['evidencePins'],main=intent['main'],candidate_rows=candidate_rows,retained_candidate_rows=intent['retainedCandidateRows'],physical_rows=intent['physicalRows'],receipt_bytes=receipt_bytes,result_bytes=result_bytes,site=Path(intent['site']),site_section=intent['siteSection'],original_local=intent['originalLocalSha256'],epoch_transition=intent.get('epochTransition'))
    check(intent==expected and child.name=='repeat-'+intent['main']+'-'+intent['artifactSha256'][:16],'Forward intent drift')
    return original,forward_pair(intent['physicalRows'],candidate_rows)

def forward_approval(raw,pin,intent_pin):
    check(forward_pinned(raw,pin)=={'format':1,'kind':'wakilisha-forward-approval','decision':'forward-supersede','intentSha256':intent_pin,'publicationActivationAuthority':False},'Separate forward approval required')

def activate_forward_repeat(switch,*,state,site,site_section,child,intent,approval_bytes,approval_pin,candidate_rows,receipt_bytes,result_bytes,dump,validate,reload,probe_original,probe_bridge,probe_successor,fresh):
    """Canonical locked two-switch primitive. No network/CLI, no inferred authority.
    Caller must materialize immutable paired roots, independently acquire source
    freshness and supply real serving probes. Unresolved intents always HOLD.
    """
    state,site,child=map(Path,(state,site,child));fd=os.open(regular(state/'origin.lock'),os.O_RDONLY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        chain,pending=read_accepted_chain(state);parent,parent_pin,_=chain[-1]
        check(child.parent==state and child.resolve()==child and not child.exists() and not child.is_symlink(),'Existing forward attempt; incident review required')
        original,(bridge_rows,successor_rows)=forward_validate_intent(state,child,parent,parent_pin,intent,candidate_rows,receipt_bytes,result_bytes)
        check(pending==[original],'Forward requires unique original pending child')
        raw=canonical_bytes(intent);pin=digest(raw);forward_approval(approval_bytes,approval_pin,pin)
        physical,bridge,release=map(Path,(intent['physicalRoot'],intent['bridgeRoot'],intent['release']));before=regular(original/'candidate.conf').read_bytes();bconf=forward_config(before,physical,bridge);after=forward_config(bconf,bridge,release)
        check(str(site)==intent['site'] and site_section==intent['siteSection'],'Forward site binding mismatch')
        def artifacts():
            pc=parent['checkpoint'];genesis=chain[0][0]
            check(forward_rows_pin(inventory(Path(pc['activeRoot'])))==pc['activeRowsSha256'] and inventory(Path(pc['rollbackRoot']))==parent['rollbackRows'] and inventory(Path(genesis['checkpoint']['rollbackRoot']))==genesis['rollbackRows'],'Accepted historical artifact drift')
            check(inventory(physical)==intent['physicalRows'] and inventory(bridge)==bridge_rows and inventory(release)==successor_rows,'Forward immutable paired artifact drift')
            forward_validate_intent(state,child,parent,parent_pin,intent,candidate_rows,receipt_bytes,result_bytes)
        import datetime as dt
        receipt=json.loads(receipt_bytes)
        def fresh_bound():
            first,until=(dt.datetime.fromisoformat(receipt[k].replace('Z','+00:00')) for k in ('capturedAt','sourceEvidenceValidUntil'))
            check(first<=dt.datetime.now(dt.timezone.utc)<until and until-first<=dt.timedelta(minutes=15),'Forward source evidence expired');fresh()
        artifacts();fresh_bound();pre=dump();check(regular(site).read_bytes()==before,'Physical serving configuration drift');verify_full_dump_transition(pre,site_section,regular(original/'before.conf').read_bytes(),before,parent['activeNginxDumpSha256']);validate();probe_original();artifacts();check(dump()==pre and regular(site).read_bytes()==before,'Origin changed before supersession')
        child.mkdir(mode=0o700);d=os.open(state,os.O_RDONLY|os.O_DIRECTORY)
        try:os.fsync(d)
        finally:os.close(d)
        accepted_record(child/'forward-intent.json',raw);accepted_record(child/'forward-approval.json',approval_bytes)
        journal(child/'parent.json',{'acceptedCheckpointSha256':parent_pin,'publicationActivationAuthority':False});journal(child/'plan.json',{'main':intent['main'],'artifactSha256':intent['artifactSha256'],'retirementsSha256':intent['retirementsSha256'],'publicationActivationAuthority':False})
        def old_probe():
            artifacts();check(regular(site).read_bytes()==before and dump()==pre,'Original configuration restore mismatch');probe_original()
        def bridge_probe():
            artifacts();check(regular(site).read_bytes()==bconf,'Bridge configuration drift');verify_full_dump_transition(dump(),site_section,before,bconf,digest(pre));probe_bridge();artifacts();check(regular(site).read_bytes()==bconf,'Bridge configuration changed during probe');verify_full_dump_transition(dump(),site_section,before,bconf,digest(pre))
        # Expose the old documents with both sets of assets BEFORE new documents.
        switch.activate(site,bconf,digest(before),validate,reload,bridge_probe,old_probe)
        bdump=dump();bridge_probe();check(dump()==bdump,'Bridge context drift')
        accepted_record(child/'forward-bridge.json',canonical_bytes({'format':1,'intentSha256':pin,'approvalSha256':approval_pin,'physicalDumpSha256':digest(pre),'bridgeDumpSha256':digest(bdump),'bridgeConfigSha256':digest(bconf),'publicationActivationAuthority':False}))
        durable_new(child/'before.conf',bconf);durable_new(child/'candidate.conf',after)
        journal(child/'pending.json',{'format':1,'site':str(site),'oldRoot':str(bridge),'release':str(release),'beforeSha256':digest(bconf),'candidateSha256':digest(after),'candidateArtifactSha256':intent['artifactSha256'],'nginxDumpSha256':digest(bdump),'publicationActivationAuthority':False})
        def new_probe():
            artifacts();fresh_bound();check(regular(site).read_bytes()==after,'Successor configuration drift');verify_full_dump_transition(dump(),site_section,bconf,after,digest(bdump));probe_successor();artifacts();fresh_bound();check(regular(site).read_bytes()==after,'Successor configuration changed during probe');verify_full_dump_transition(dump(),site_section,bconf,after,digest(bdump))
        def rollback_probe():
            bridge_probe();check(dump()==bdump,'Reverse-compatible rollback drift')
        fresh_bound()
        active=switch.activate(site,after,digest(bconf),validate,reload,new_probe,rollback_probe)
        journal(child/'result.json',{'result':'origin-probe-passed','configSha256':active,'release':str(release),'retainedAssets':len(set(successor_rows)-set(candidate_rows)),'publicationActivationAuthority':False})
        return {'intentSha256':pin,'logicalAcceptedParent':parent_pin,'physicalRollbackRoot':str(bridge),'productAcceptance':'PENDING','publicationActivationAuthority':False}
    finally:os.close(fd)

def forward_product(raw,pin,intent,intent_pin,evidence_bytes,evidence_pin):
    import datetime as dt
    v=forward_pinned(raw,pin);e=forward_pinned(evidence_bytes,evidence_pin)
    check(type(v['format']) is int and v['format'] in (1,2) and v['kind']=='wakilisha-forward-product-acceptance' and v['intentSha256']==intent_pin and v['postflightSha256']==evidence_pin and e.get('forwardIntentSha256')==intent_pin and e.get('parentCheckpointSha256')==intent['logicalParent'] and v['main']==e['main']==intent['main'] and v['artifactSha256']==e['candidateArtifactSha256']==intent['artifactSha256'] and v['freshContexts'] is True and v['unmocked'] is True and v['productionWrites'] is False and v['publicationActivationAuthority'] is False,'Forward product identity mismatch')
    def when(x):
        z=dt.datetime.fromisoformat(x.replace('Z','+00:00'));check(z.tzinfo is not None,'Offset-aware product observation required');return z
    check(when(e['recordedActivationAt'])<=when(v['observedFrom'])<=when(v['observedThrough'])<=dt.datetime.now(dt.timezone.utc) and when(e['observedAt'])<=when(v['observedThrough']),'Product observation outside activation/postflight')
    s=v['samples'];check(isinstance(s,list) and sorted((x['width'],x['iteration']) for x in s)==[(390,1),(390,2),(390,3),(1440,1),(1440,2),(1440,3)],'Incomplete successor cohort')
    # Historical format 1 preserves the original strict target. Format 2 is
    # evidence of a timing miss, never acceptance in its own right. All other
    # gates remain identical and a separate, pinned operator decision is needed.
    check(all(type(x['firstCardMs']) in (int,float) and 0<x['firstCardMs']<60000 and (v['format']==2 or x['firstCardMs']<=2000) and x['failure'] is None and x['errors']==[] and x['initialCards']==30 and x['initialRegistry']==0 and x['initialRpc']==1 and x['firstRpcStatus']==200 and x['fullRpcCount']==1 and x['fullRpcStatus']==200 and x['fullAfterFirstPaint'] is True and x['fullCatalogueReady'] is True and x['canonicalParity'] is True and x['startupPassed'] is True and x['functionalPassed'] is True for x in s),'Strict successor product gate HOLD')
    if v['format']==2:
        check(v.get('performanceTargetMs')==2000 and v.get('performanceDisposition')=='target-missed' and any(x['firstCardMs']>2000 for x in s),'Qualified cohort must record an actual target miss')
        check(all(isinstance(v.get(k),str) and HEX.fullmatch(v[k]) for k in ('performanceEvidenceSha256','startupEvidenceSha256')),'Qualified cohort requires retained performance and startup evidence pins')
    return v

def forward_performance_approval(product,product_pin,workload):
    """A timing miss can be qualified only by a separate exact-product decision.

    This neither relaxes the resource/workload gate nor grants activation. Keep
    format 1 checkpoint replay unchanged. A new qualification cannot replace
    failed correctness, startup, identity, provenance, or resource checks.
    """
    if product['format']==1:return
    q=workload.get('performanceQualification')
    check(isinstance(q,dict) and set(q)=={'decision','productSha256','targetMs','reference','reason'} and q['decision']=='accept-target-miss' and q['productSha256']==product_pin and q['targetMs']==2000 and all(isinstance(q[k],str) and q[k].strip() for k in ('reference','reason')),'Explicit timing-only qualification required')

def forward_finish_binding(state,child,parent,parent_pin,record,product_bytes=None):
    """Validate historical or prospective supersession; no live-state inference."""
    import base64
    link=record['forwardSupersession'];cp=record['checkpoint'];raw=regular(child/'forward-intent.json').read_bytes();intent=forward_pinned(raw,link['intentSha256'])
    decode=lambda n:base64.b64decode(record['records'][n],validate=True)
    original,(bridge,successor)=forward_validate_intent(state,child,parent,parent_pin,intent,record['candidateRows'],decode('candidateReceipt'),decode('stageResult'))
    if 'epochTransition' in intent:check(record['localStageSha256']['capture']==digest(forward_proof_bytes(intent['epochTransition']['newCapture'])),'Accepted forward capture differs from epoch proof')
    approval=regular(child/'forward-approval.json').read_bytes();forward_approval(approval,link['approvalSha256'],link['intentSha256'])
    br=regular(child/'forward-bridge.json').read_bytes();b=forward_pinned(br,link['bridgeSha256']);check(b['format']==1 and b['intentSha256']==link['intentSha256'] and b['approvalSha256']==link['approvalSha256'] and b['bridgeConfigSha256']==intent['bridgeConfigSha256'] and b['publicationActivationAuthority'] is False,'Bridge evidence mismatch')
    p=json.loads(regular(child/'pending.json').read_bytes());check(p['nginxDumpSha256']==b['bridgeDumpSha256'] and p['oldRoot']==intent['bridgeRoot'] and p['release']==intent['release'] and p['beforeSha256']==intent['bridgeConfigSha256'] and p['candidateSha256']==intent['successorConfigSha256'],'Physical rollback journal mismatch')
    check(cp['rollbackRoot']==intent['bridgeRoot'] and cp['rollbackConfigSha256']==intent['bridgeConfigSha256'] and cp['rollbackRowsSha256']==intent['bridgeRowsSha256'] and cp['activeRoot']==intent['release'] and cp['activeConfigSha256']==intent['successorConfigSha256'] and cp['activeRowsSha256']==intent['successorRowsSha256'] and record['rollbackRows']==bridge and forward_rows_pin(successor)==cp['activeRowsSha256'],'Forward checkpoint physical lineage mismatch')
    check(cp['main']==intent['main'] and cp['artifactSha256']==intent['artifactSha256'] and link['originalChild']==original.name and link['originalLocalSha256']==intent['originalLocalSha256'] and link['logicalParent']==parent_pin and link['publicationActivationAuthority'] is False,'Forward lineage mismatch')
    product=regular(child/'forward-product.json').read_bytes() if product_bytes is None else product_bytes;check(product==decode('forwardProduct'),'Archived product evidence drift');v=forward_product(product,link['productSha256'],intent,link['intentSha256'],decode('operatorEvidence'),cp['acceptanceEvidenceSha256'])
    workload=json.loads(decode('workloadAcceptance'));check(workload['format']==1 and workload['kind']=='wakilisha-repeat-workload-acceptance' and workload['resourceDisposition'] in ('accepted','accepted-with-recorded-qualification') and isinstance(workload['reference'],str) and workload['reference'].strip() and isinstance(workload['resourceEvidenceReference'],str) and workload['resourceEvidenceReference'].strip() and workload['forwardProductSha256']==link['productSha256'] and workload['decision']=='accepted' and workload['evidenceSha256']==cp['acceptanceEvidenceSha256'] and workload['parentCheckpointSha256']==parent_pin and workload['main']==cp['main'] and workload['publicationActivationAuthority'] is False,'Forward workload binding mismatch')
    forward_performance_approval(v,link['productSha256'],workload)
    import datetime as dt
    instant=lambda x:dt.datetime.fromisoformat(x.replace('Z','+00:00'))
    e=json.loads(decode('operatorEvidence'));check(instant(workload['observedFrom'])<=instant(e['recordedActivationAt'])<instant(workload['observedThrough']) and instant(workload['observedFrom'])<=instant(v['observedFrom'])<=instant(v['observedThrough'])<=instant(workload['observedThrough'])<=instant(workload['acceptedAt'])<=dt.datetime.now(dt.timezone.utc),'Workload does not cover activation and product cohort')
    return original

def observe_forward_repeat(*,state,site,site_section,child,parent_pin,intent_pin,candidate_rows,receipt_bytes,result_bytes,dump,validate,probe_successor,probe_bridge_assets):
    """Independent read-only origin observation under the canonical shared lock.
    Caller supplies actual direct/public document and runtime probes. A failed
    observation cannot create an accepted checkpoint or authorize activation.
    """
    import datetime as dt
    state,site,child=map(Path,(state,site,child));fd=os.open(regular(state/'origin.lock'),os.O_RDONLY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_SH|fcntl.LOCK_NB)
        chain,pending=read_accepted_chain(state);parent,pin,_=chain[-1];check(pin==parent_pin,'Independent parent mismatch')
        intent=forward_pinned(regular(child/'forward-intent.json').read_bytes(),intent_pin)
        original,(bridge,successor)=forward_validate_intent(state,child,parent,pin,intent,candidate_rows,receipt_bytes,result_bytes)
        check(set(pending)=={original,child} and str(site)==intent['site'] and site_section==intent['siteSection'],'No unique pending forward pair')
        b=json.loads(regular(child/'forward-bridge.json').read_bytes());approval=regular(child/'forward-approval.json').read_bytes();forward_approval(approval,b['approvalSha256'],intent_pin)
        p=json.loads(regular(child/'pending.json').read_bytes());r=json.loads(regular(child/'result.json').read_bytes())
        before=regular(child/'before.conf').read_bytes();after=regular(child/'candidate.conf').read_bytes();cur=dump()
        check(b['intentSha256']==intent_pin and b['publicationActivationAuthority'] is False and p['publicationActivationAuthority'] is False and r['publicationActivationAuthority'] is False and r['result']=='origin-probe-passed' and p['release']==r['release']==intent['release'] and p['oldRoot']==intent['bridgeRoot'] and p['candidateArtifactSha256']==intent['artifactSha256'] and sha_eq(before,intent['bridgeConfigSha256'],p['beforeSha256'],b['bridgeConfigSha256']) and sha_eq(after,intent['successorConfigSha256'],p['candidateSha256'],r['configSha256']) and p['nginxDumpSha256']==b['bridgeDumpSha256'] and r['retainedAssets']==len(set(successor)-set(candidate_rows)),'Forward origin journal mismatch')
        check(regular(site).read_bytes()==after,'Successor not serving');verify_full_dump_transition(cur,site_section,before,after,b['bridgeDumpSha256']);verify_full_dump_transition(cur,site_section,regular(original/'before.conf').read_bytes(),after,parent['activeNginxDumpSha256'])
        names=('parent.json','plan.json','before.conf','candidate.conf','pending.json','result.json','forward-intent.json','forward-approval.json','forward-bridge.json')
        snapshot={n:digest(regular(child/n).read_bytes()) for n in names}
        def parity():
            check(inventory(Path(intent['physicalRoot']))==intent['physicalRows'] and inventory(Path(intent['bridgeRoot']))==bridge and inventory(Path(intent['release']))==successor and regular(site).read_bytes()==after and dump()==cur and {n:digest(regular(child/n).read_bytes()) for n in names}==snapshot,'Forward origin changed during observation');forward_validate_intent(state,child,parent,pin,intent,candidate_rows,receipt_bytes,result_bytes)
        parity();validate();probe_successor();probe_bridge_assets();parity()
        return {'status':'verified','release':p['release'],'nginxHealthy':True,'journalRetained':True,'artifactSha256':intent['artifactSha256'],'configSha256':r['configSha256'],'beforeSha256':p['beforeSha256'],'releaseRowsSha256':intent['successorRowsSha256'],'rollbackRowsSha256':intent['bridgeRowsSha256'],'retainedAssets':r['retainedAssets'],'originProbeRecordedAt':dt.datetime.fromtimestamp((child/'result.json').stat().st_mtime,dt.timezone.utc).isoformat()}
    finally:os.close(fd)

def sha_eq(raw,*pins):return all(digest(raw)==pin for pin in pins)
