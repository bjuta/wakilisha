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

def build_site(switch,before,old_root,new_root,retirements,existing_exact):
    # The full dump pin establishes the server context; never rewrite other directives.
    anchor=re.compile(rb'(?m)^([ \t]*)root[ \t]+'+re.escape(str(old_root).encode())+rb'[ \t]*;[ \t]*$')
    check(len(list(anchor.finditer(before)))==1,'Missing or ambiguous legacy root directive')
    replacement=switch.render_include(new_root,retirements,existing_exact).splitlines()[1:]
    return anchor.sub(lambda m:b'\n'.join(m.group(1)+line for line in replacement),before,count=1)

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
        rendered=build_site(switch,before,old_root,release,retirement_text,reviewed_exact(before_dump,redirect_snippet,existing_exact))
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
    finally: os.close(fd)
