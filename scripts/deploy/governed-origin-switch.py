#!/usr/bin/env python3
"""Atomic Nginx release-configuration primitive. No Production CLI or SSH path.
The canonical runner may use this only after independent origin acceptance.
Old workers retain their immutable release root; never rsync over a live root.
"""
import hashlib, os, re, stat, tempfile
from pathlib import Path
from typing import Callable

SAFE_ABSOLUTE = re.compile(r'/[a-zA-Z0-9_./-]+\Z')
SAFE_ROUTE = re.compile(r'/[a-zA-Z0-9_./-]+\Z')
DIRECTIVE = re.compile(r'location = (/[a-zA-Z0-9_./-]+) \{ (return 410;|return 308 https://wakilisha\.africa(/[a-zA-Z0-9_./-]+)\$is_args\$args;) \}\Z')
HEADER = '# WAKILISHA governed retirement locations; review before server inclusion.'
def require(condition, reason):
    if not condition: raise RuntimeError(reason)
def digest(data): return hashlib.sha256(data).hexdigest()
def safe_path(value):
    s=str(value)
    require(bool(SAFE_ABSOLUTE.fullmatch(s)) and '//' not in s and not any(x in ('.','..') for x in s.split('/')), 'Unsafe absolute release path')
    return s

def retirement_lines(text):
    lines=text.splitlines(); require(bool(lines) and lines[0]==HEADER,'Wrong retirement generator header')
    seen={}
    for line in lines[1:]:
        m=DIRECTIVE.fullmatch(line); require(m is not None,'Noncanonical retirement directive')
        route,body,target=m.groups()
        for p in [route]+([target] if target else []):
            require('//' not in p and not any(x in ('.','..') for x in p.split('/')),'Unsafe retirement path')
        require(route not in seen and route!='/' and target!=route.rstrip('/'),'Duplicate or self retirement')
        seen[route]=body
    for route,body in seen.items():
        require(seen.get(route.rstrip('/') if route.endswith('/') else route+'/')==body,'Incomplete slash variant')
    return seen

def equivalent_return(existing, governed):
    # Caller must supply canonical HTTPS server exact locations only.
    if existing == governed: return True
    m = re.fullmatch(r'return 308 https://wakilisha\.africa(/[a-zA-Z0-9_./-]+)\$is_args\$args;', governed)
    return bool(m and existing == 'return 308 '+m.group(1)+'$is_args$args;')

def render_include(release, retirement_text, existing_exact):
    """existing_exact: exact route -> complete return directive, from reviewed live includes.
    Equivalent pre-existing locations are preserved; conflicting ones HOLD.
    """
    release=safe_path(release); retirements=retirement_lines(retirement_text)
    lines=['# WAKILISHA immutable public release. Root and retirements switch together.', 'root '+release+';']
    for route,body in retirements.items():
        if route in existing_exact:
            require(equivalent_return(existing_exact[route],body),'Conflicting existing origin location: '+route)
        else: lines.append('location = '+route+' { '+body+' }')
    return ('\n'.join(lines)+'\n').encode('utf-8')

def replace_regular(target, data, expected):
    """Replace a single regular file on its own filesystem, preserving mode/owner."""
    target=Path(target)
    require(target.is_absolute() and target.resolve()==target and target.is_file() and not target.is_symlink(),'Unsafe config target')
    old=target.read_bytes(); require(digest(old)==expected,'Origin config preimage drift')
    st=target.stat(); fd,name=tempfile.mkstemp(prefix='.wk-release-',dir=target.parent)
    try:
        with os.fdopen(fd,'wb') as f:
            os.fchmod(f.fileno(),stat.S_IMODE(st.st_mode))
            if hasattr(os,'fchown') and (os.fstat(f.fileno()).st_uid!=st.st_uid or os.fstat(f.fileno()).st_gid!=st.st_gid): os.fchown(f.fileno(),st.st_uid,st.st_gid)
            f.write(data);f.flush();os.fsync(f.fileno())
        require(target.read_bytes()==old,'Origin config changed during preparation')
        os.replace(name,target)
        d=os.open(str(target.parent),os.O_RDONLY)
        try: os.fsync(d)
        finally: os.close(d)
    finally:
        if os.path.exists(name): os.unlink(name)
    return old

def activate(config, candidate, expected, validate:Callable[[],None], reload:Callable[[],None], probe:Callable[[],None], rollback_probe:Callable[[],None]):
    """Caller owns the exclusive origin deployment lock and independent acceptance.
    A single file replacement binds root+redirects. Validation precedes reload.
    Rollback is another whole-config replacement and reload, never a live rsync.
    A killed process can leave a pending journal; caller must reconcile, not retry blindly.
    """
    config=Path(config)
    before=config.read_bytes(); require(digest(before)==expected,'Origin config preimage drift')
    require(candidate!=before,'Candidate equals active config')
    attempted_reload=False
    try:
        replace_regular(config,candidate,expected)
        validate();attempted_reload=True;reload();probe()
    except BaseException as error:
        try:
            current=config.read_bytes()
            if current==candidate: replace_regular(config,before,digest(candidate))
            elif current!=before: raise RuntimeError('Unexpected configuration drift during rollback')
            validate()
            if attempted_reload: reload()
            rollback_probe()
        except BaseException as rollback_error:
            raise RuntimeError('ORIGIN_ROLLBACK_UNVERIFIED: '+str(rollback_error)) from error
        raise RuntimeError('ORIGIN_ACTIVATION_REJECTED_ROLLBACK_VERIFIED') from error
    return digest(candidate)
