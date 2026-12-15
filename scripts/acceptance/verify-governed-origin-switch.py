#!/usr/bin/env python3
# Disposable Linux Nginx acceptance; never targets the live origin.
import importlib.util, pathlib, tempfile, subprocess, socket, time, http.client, os, shutil
spec=importlib.util.spec_from_file_location('switch',pathlib.Path(__file__).resolve().parents[1]/'deploy'/'governed-origin-switch.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
with tempfile.TemporaryDirectory(prefix='wk-origin-') as tmp:
    root=pathlib.Path(tmp);root.chmod(0o755)
    for release in ['one','two']:
        p=root/release;p.mkdir();(p/'index.html').write_text(release);(p/'sitemap.xml').write_text(release+' sitemap');(p/'artists').mkdir();(p/'artists'/'new').mkdir();(p/'artists'/'new'/'index.html').write_text(release+' new')
    (root/'one'/'artists'/'old').mkdir();(root/'one'/'artists'/'old'/'index.html').write_text('one old');(root/'one'/'artists'/'gone').mkdir();(root/'one'/'artists'/'gone'/'index.html').write_text('one gone')
    before=m.render_include(root/'one',m.HEADER+'\n',{})
    retirement=m.HEADER+'\n'+''.join('location = '+p+' { '+body+' }\n' for p,body in [('/artists/old','return 308 https://wakilisha.africa/artists/new$is_args$args;'),('/artists/old/','return 308 https://wakilisha.africa/artists/new$is_args$args;'),('/artists/gone','return 410;'),('/artists/gone/','return 410;')])
    candidate=m.render_include(root/'two',retirement,{})
    active=root/'active.conf';active.write_bytes(before)
    with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
    config=root/'nginx.conf';config.write_text(f'worker_processes 1; pid {root}/nginx.pid; error_log {root}/error.log; events {{ worker_connections 128; }} http {{ access_log off; server {{ listen 127.0.0.1:{port}; include {active}; location / {{ try_files $uri $uri/index.html =404; }} }} }}\n')
    def cmd(*args): subprocess.run(['nginx','-p',str(root)+'/', '-c',str(config),*args],check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
    def fetch(route):
        c=http.client.HTTPConnection('127.0.0.1',port,timeout=1);c.request('GET',route);r=c.getresponse();body=r.read();loc=r.getheader('Location');status=r.status;c.close();return status,body,loc
    def wait(check):
        for _ in range(100):
            try:check();return
            except (AssertionError,OSError):time.sleep(.05)
        check()
    def old():
        assert fetch('/')[1]==b'one';assert fetch('/artists/old')[1]==b'one old';assert fetch('/artists/gone')[0]==200;assert fetch('/sitemap.xml')[1]==b'one sitemap'
    def new():
        assert fetch('/')[1]==b'two';assert fetch('/artists/new')[1]==b'two new';assert fetch('/artists/old?x=1&y=2')[::2]==(308,'https://wakilisha.africa/artists/new?x=1&y=2');assert fetch('/artists/old/')[0]==308;assert fetch('/artists/gone')[0]==410;assert fetch('/artists/gone/')[0]==410;assert fetch('/artists/unknown')[0]==404;assert fetch('/sitemap.xml')[1]==b'two sitemap'
    cmd('-t');cmd();
    try:
        wait(old);print('NGINX_OLD_RELEASE=PASS')
        try:m.render_include(root/'two',retirement,{'/artists/old':'return 410;'})
        except RuntimeError:print('NGINX_EXISTING_REDIRECT_CONFLICT=PASS')
        else:raise AssertionError('conflict accepted')
        relative=m.render_include(root/'two',retirement,{'/artists/old':'return 308 /artists/new$is_args$args;'})
        assert b'location = /artists/old {' not in relative and b'location = /artists/old/ {' in relative
        assert not m.equivalent_return('return 308 /artists/different$is_args$args;','return 308 https://wakilisha.africa/artists/new$is_args$args;')
        assert not m.equivalent_return('return 308 /artists/new;','return 308 https://wakilisha.africa/artists/new$is_args$args;')
        print('NGINX_EXISTING_RELATIVE_REDIRECT_PRESERVATION=PASS')
        try:m.activate(active,candidate+b'\nINVALID;\n',m.digest(before),lambda:cmd('-t'),lambda:cmd('-s','reload'),lambda:wait(new),lambda:wait(old))
        except RuntimeError as e:assert str(e)=='ORIGIN_ACTIVATION_REJECTED_ROLLBACK_VERIFIED'
        else:raise AssertionError('invalid config accepted')
        print('NGINX_INVALID_CONFIGURATION_ROLLBACK=PASS')
        try:m.activate(active,candidate,m.digest(before),lambda:cmd('-t'),lambda:cmd('-s','reload'),lambda:(_ for _ in ()).throw(RuntimeError('probe reject')) if wait(new) is None else None,lambda:wait(old))
        except RuntimeError as e:assert str(e)=='ORIGIN_ACTIVATION_REJECTED_ROLLBACK_VERIFIED'
        else:raise AssertionError('bad health accepted')
        print('NGINX_FAILED_HEALTH_ROLLBACK=PASS')
        m.activate(active,candidate,m.digest(before),lambda:cmd('-t'),lambda:cmd('-s','reload'),lambda:wait(new),lambda:wait(old));print('NGINX_NEW_RELEASE_200_308_410_404=PASS')
        assert (root/'one'/'index.html').read_text()=='one';assert (root/'two'/'index.html').read_text()=='two';print('NGINX_IMMUTABLE_RELEASES=PASS')
        m.activate(active,before,m.digest(candidate),lambda:cmd('-t'),lambda:cmd('-s','reload'),lambda:wait(old),lambda:wait(new));print('NGINX_EXPLICIT_ROLLBACK=PASS')
    finally:cmd('-s','quit');time.sleep(.2)

# Same disposable acceptance surface: complete journaled transaction, retained
# assets, preserved site directives, and rejected preimages/concurrent writers.
import fcntl
tspec=importlib.util.spec_from_file_location('transaction',pathlib.Path(__file__).resolve().parents[1]/'deploy'/'governed-origin-transaction.py');t=importlib.util.module_from_spec(tspec);tspec.loader.exec_module(t)
def run_transaction(fail_probe=False,drift=False,asset_collision=False,lock=False):
    with tempfile.TemporaryDirectory(prefix='wk-origin-tx-') as tmp:
        root=pathlib.Path(tmp); root.chmod(0o755)
        old=root/'old';cand=root/'candidate';release=root/'release';state=root/'state';state.mkdir(mode=0o700)
        for p,body in ((old,'old'),(cand,'new')):
            p.mkdir();(p/'index.html').write_text(body);(p/'assets').mkdir();(p/'assets'/('one.js' if body=='old' else 'two.js')).write_text(body)
            (p/'tracks').mkdir();(p/'tracks'/'new').mkdir();(p/'tracks'/'new'/'index.html').write_text(body+' track')
        if asset_collision: (cand/'assets'/'one.js').write_text('wrong')
        snippet=root/'redirects.conf';snippet.write_text('location = /tracks/old {\n return 308 /tracks/new$is_args$args;\n}\n')
        with socket.socket() as s:s.bind(('127.0.0.1',0));port=s.getsockname()[1]
        site=root/'site.conf';site.write_text(f'server {{\n listen 127.0.0.1:{port};\n root {old};\n include {snippet};\n location / {{ try_files $uri $uri/index.html =404; }}\n location /assets/ {{ try_files $uri =404; }}\n location = /protected {{ return 404; }}\n}}\n')
        conf=root/'nginx.conf';conf.write_text(f'worker_processes 1; pid {root}/nginx.pid; error_log {root}/error.log; events {{ worker_connections 128; }} http {{ access_log off; include {site}; }}\n')
        def cmd(*args):return subprocess.run(['nginx','-p',str(root)+'/', '-c',str(conf),*args],check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE).stdout
        def fetch(route):
            c=http.client.HTTPConnection('127.0.0.1',port,timeout=1);c.request('GET',route);r=c.getresponse();out=r.status,r.read(),r.getheader('Location');c.close();return out
        def wait(check):
            for _ in range(100):
                try:check();return
                except (AssertionError,OSError):time.sleep(.05)
            check()
        def oldcheck():assert fetch('/')[1]==b'old' and fetch('/assets/one.js')[1]==b'old'
        def newcheck():
            assert fetch('/')[1]==b'new' and fetch('/assets/one.js')[1]==b'old' and fetch('/assets/two.js')[1]==b'new'; assert fetch('/protected')[0]==404;assert fetch('/gone')[0]==410
            r=fetch('/tracks/old?a=1&b=2');assert r[0]==308 and r[2].endswith('/tracks/new?a=1&b=2'); assert fetch('/tracks/old/')[0]==308
        def probe(*args):
            wait(newcheck)
            if fail_probe:raise RuntimeError('intentional failed probe')
        cmd('-t');cmd()
        try:
            wait(oldcheck);before=site.read_bytes();dump=cmd('-T');old_rows=t.inventory(old);seal=t.tree_seal(t.inventory(cand));pin=t.digest(dump)
            if drift:pin='0'*64
            if lock:
                fd=os.open(state/'origin.lock',os.O_RDWR|os.O_CREAT,0o600);fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
            text=m.HEADER+'\n'+''.join('location = '+r+' { '+b+' }\n' for r,b in [('/tracks/old','return 308 https://wakilisha.africa/tracks/new$is_args$args;'),('/tracks/old/','return 308 https://wakilisha.africa/tracks/new$is_args$args;'),('/gone','return 410;'),('/gone/','return 410;')])
            kw=dict(state=state,site=site,site_section=str(site),old_root=old,candidate_root=cand,release=release,old_rows=old_rows,candidate_seal=seal,nginx_pin=pin,retirement_text=text,existing_exact={'/tracks/old':'return 308 /tracks/new$is_args$args;'},redirect_snippet=str(snippet),dump=lambda:cmd('-T'),validate=lambda:cmd('-t'),reload=lambda:cmd('-s','reload'),probe=probe,rollback_probe=lambda *a:wait(oldcheck),fresh=lambda:None)
            if fail_probe or drift or asset_collision or lock:
                try:t.activate_first(m,**kw)
                except (RuntimeError,BlockingIOError) as e:
                    if fail_probe:assert str(e)=='ORIGIN_ACTIVATION_REJECTED_ROLLBACK_VERIFIED'
                    if drift:assert 'preimage drift' in str(e)
                    if asset_collision:assert 'asset path collision' in str(e)
                    if lock:assert isinstance(e,BlockingIOError)
                    assert site.read_bytes()==before;wait(oldcheck)
                else:raise AssertionError('unsafe activation passed')
                if fail_probe or asset_collision:assert (state/'pending.json').is_file()
                else:assert not (state/'pending.json').exists()
            else:
                t.activate_first(m,**kw);wait(newcheck);assert t.inventory(old)==old_rows;assert (state/'result.json').is_file();assert (state/'pending.json').is_file()
                try:t.activate_first(m,**kw)
                except RuntimeError as e:assert 'Unreconciled' in str(e)
                else:raise AssertionError('blind retry')
            if lock:os.close(fd)
        finally:cmd('-s','quit');time.sleep(.2)
for kwargs in ({},{'fail_probe':True},{'drift':True},{'asset_collision':True},{'lock':True}):run_transaction(**kwargs)
print('NGINX_JOURNALED_FIRST_ADOPTION_TRANSACTION=PASS')


# Successive governed-origin generations and recovery.
"""Disposable second-release switch, using a real isolated Nginx virtual host."""
import datetime as dt, hashlib, http.client, importlib.util, json, os, socket, subprocess, tempfile, time, shutil
from pathlib import Path
P=Path(__file__).resolve().parents[1]/'deploy'

def load(name):
    spec=importlib.util.spec_from_file_location(name,P/(name+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m

t=load('governed-origin-transaction');s=load('governed-origin-switch');caller=load('governed-production-frontend');finish=load('governed-repeat-finish')

# A sealed artifact, not mutable origin settings, selects the routing policy.
def verify_routing_policy_binding():
    with tempfile.TemporaryDirectory(prefix='wk-routing-binding-') as temp:
        root=Path(temp);legacy=root/'legacy';legacy.mkdir();new=root/'new';new.mkdir()
        (legacy/'index.html').write_text('legacy');(new/'index.html').write_text('next')
        assert t.routing_policy(legacy,t.inventory(legacy)) is None
        for name,body in zip(t.ROUTING_SHELLS,('neutral','not found')):(new/name).write_text(body)
        marker={'format':2,'routerSha256':'a'*64,'runtimePatterns':['/auth/reset-password','/magazine/:slug'],'entityAdmission':'deferred','runtimeSha256':t.digest(b'neutral'),'notFoundSha256':t.digest(b'not found')}
        (new/t.ROUTING_MARKER).write_text(json.dumps(marker))
        rows=t.inventory(new);assert t.routing_policy(new,rows)==marker
        before=(f'server {{\n    return 301 https://$host$request_uri;\n}}\nserver {{\n    root {legacy};\n    index index.html;\n    location / {{\n        try_files $uri $uri/index.html /index.html;\n    }}\n}}\n').encode()
        retire=s.HEADER+'\n'
        old=t.build_site(s,before,legacy,new,retire,{})
        current=t.build_site(s,before,legacy,new,retire,{},marker)
        assert b'/index.html /index.html;' in old and b'error_page 404 /_wk-not-found.htm;' in current
        assert t.build_site(s,before,legacy,new,retire,{},t.routing_policy(new,rows))==current
        assert t.build_site(s,before,legacy,new,retire,{})==old
        withdrawn={**marker,'format':3,'withdrawnRuntimePaths':['/music']}
        (new/t.ROUTING_MARKER).write_text(json.dumps(withdrawn))
        assert t.routing_policy(new,t.inventory(new))==withdrawn
        policy3=t.build_site(s,before,legacy,new,retire,{},withdrawn)
        assert b'location = /music { return 410; }' in policy3 and b'location = /music/ { return 410; }' in policy3
        assert b'location = /music { return 410; }' not in current
        assert t.build_site(s,before,legacy,new,retire,{},marker)==current
        (new/t.ROUTING_MARKER).write_text(json.dumps(marker))
        rows=t.inventory(new)
        (new/t.ROUTING_SHELLS[0]).write_text('tamper')
        try:t.routing_policy(new,rows)
        except RuntimeError:pass
        else:raise AssertionError('Routing shell tamper accepted')
        (new/t.ROUTING_SHELLS[0]).write_text('neutral');(new/t.ROUTING_SHELLS[1]).unlink()
        try:t.routing_policy(new,t.inventory(new))
        except RuntimeError:pass
        else:raise AssertionError('Incomplete routing artifact accepted')
    print('GOVERNED_ROUTING_POLICY_BINDING=PASS')

verify_routing_policy_binding()

def enc(x):return json.dumps(x,sort_keys=True,separators=(',',':')).encode()
def pin(rows):return t.digest(enc(rows))
def build(root,tag,files):
    root.mkdir();(root/'index.html').write_text(tag);(root/'seo-metadata-manifest.json').write_text('{}');(root/'assets').mkdir();(root/'assets'/f'{tag}.js').write_text(tag)
    for f in files:
        p=root/f/'index.html';p.parent.mkdir(parents=True);p.write_text(tag+f)
    return t.inventory(root)
def retires(rows):return s.HEADER+'\n'+''.join(f'location = {r}{slash} {{ {body} }}\n' for r,body in rows for slash in ('','/'))

def repeat_evidence(state,site,child,parent_pin,main,source,release,old_rows,retirement,epoch,dump,validate):
    rows=t.inventory(source);now=dt.datetime.now(dt.timezone.utc);stamp=lambda n:(now+dt.timedelta(seconds=n)).isoformat()
    receipt={'sourceEpoch':epoch,'manifestSha256':rows['seo-metadata-manifest.json']['sha256'],'publicationActivationAuthority':False,'capturedAt':stamp(-5),'sourceEvidenceValidUntil':stamp(600),'routes':[{'path':'/'}],'retired':[{'path':x} for x in sorted({p.rstrip('/') for p in s.retirement_lines(retirement)})]}
    result={'result':'staged','sourceEpoch':epoch,'receiptPin':t.digest(enc(receipt)),'artifactSha256':t.tree_seal(rows),'retirementsSha256':t.digest(retirement.encode()),'publicationActivationAuthority':False}
    p=json.loads((child/'pending.json').read_bytes());o=json.loads((child/'result.json').read_bytes());e={'main':main,'candidateReceiptSha256':result['receiptPin'],'candidateResultSha256':t.digest(enc(result)),'manifestSha256':receipt['manifestSha256'],'sourceEpoch':epoch,'candidateArtifactSha256':result['artifactSha256'],'stageCapturedAt':stamp(-5),'sourceEvidenceValidUntil':stamp(600),'independentActivationCapturedAt':stamp(-3),'recordedActivationAt':stamp(-1),'observedAt':stamp(0),'routes':len(receipt['routes']),'retirements':len(receipt['retired']),'directAndPublicPublicationProbes':'passed','publicationActivationAuthority':False,'origin':{'status':'verified','release':str(release),'nginxHealthy':True,'journalRetained':True,'artifactSha256':result['artifactSha256'],'releaseRowsSha256':pin(t.inventory(release)),'rollbackRowsSha256':pin(old_rows),'retainedAssets':o['retainedAssets'],'configSha256':o['configSha256'],'beforeSha256':p['beforeSha256']}}
    cap={'kind':'wakilisha-governed-public-projection','publicationActivationAuthority':False,'first':{'sourceEpoch':epoch},'second':{'sourceEpoch':epoch,'capturedAt':stamp(-5)},'validUntil':stamp(600),'metadataSha256':'1'*64,'articleSha256':'2'*64};activation={**cap,'second':{**cap['second'],'capturedAt':stamp(-3)}};pending={'candidate':str(source),'resultPin':e['candidateResultSha256'],'sourceEpoch':epoch,'validUntil':stamp(600)}
    return dict(state=state,site=site,site_section=str(site),child=child,accepted_parent_pin=parent_pin,receipt_bytes=enc(receipt),result_bytes=enc(result),evidence_bytes=enc(e),evidence_pin=t.digest(enc(e)),main=main,candidate_rows=rows,old_rows=old_rows,dump=dump,validate=validate,pending_bytes=enc(pending),capture_bytes=enc(cap),activation_bytes=enc(activation),candidate_path=source,retirement_bytes=retirement.encode())

def retained_stage(stage,source,pending,receipt,result,cap,activation,retirement):
    candidate=stage/'candidate-fixture';candidate.mkdir(mode=0o700);shutil.copytree(source,candidate/'dist')
    pending={**json.loads(pending),'candidate':str(candidate)};pending=enc(pending)
    (stage/'pending.json').write_bytes(pending)
    for n,b in [('candidate-receipt.json',receipt),('result.json',result),('capture.json',cap),('activation-source.json',activation),('retirements.conf',retirement)]: (candidate/n).write_bytes(b)
    return candidate,pending

def assert_body(actual,expected):assert actual==expected

# These are deliberately synthetic receipt fixtures. The actual JS review
# algorithm is owned by the SEO contract suite; this test owns Python caller
# dispatch, receipt binding, actual Nginx transactions and Finish/recovery.
# Never replace a real presentation review with an assumed approval.
from unittest.mock import patch

def ordinary_presentation_dispatch(cmd,*,cwd,env,timeout,repo,prior,candidate):
    assert cmd==['node',repo/'scripts/seo/governed-presentation-review.mjs','--verify-stage',prior,candidate]
    assert cwd==repo and timeout==60
    assert set(env)<= {'PATH','HOME','LANG','LC_ALL','TZ','TMPDIR','SYSTEMROOT'}
    assert prior.name=='candidate-receipt.json' and prior.parent.name=='candidate-fixture' and candidate.name=='candidate-fixture'
    result=json.loads((candidate/'result.json').read_bytes())
    current=(candidate/'candidate-receipt.json').read_bytes()
    assert result['receiptPin']==t.digest(current) and result['publicationActivationAuthority'] is False
    assert not result.get('presentationReviewSha256') and not (candidate/'presentation-review.json').exists()
    previous={r['path']:r for r in json.loads(prior.read_bytes())['routes']}
    count=sum(previous.get(r['path'])!=r for r in json.loads(current)['routes'])
    assert count<=100, 'Synthetic ordinary path cannot authorize a large presentation transition'
    return enc({'count':count,'planSha256':None})

def rejects(fn,message):
    try:fn()
    except RuntimeError as exc:assert message in str(exc),(message,str(exc))
    else:raise AssertionError('Unexpected acceptance: '+message)

# Exercise the existing large-change postflight batching implementation.
# Only clock delays and the origin observations are simulated here; the
# production batching, durable file writes, digest and resume code run as-is.
def verify_presentation_batch_recovery():
    with tempfile.TemporaryDirectory(prefix='wk-presentation-batch-') as tmp:
        candidate=Path(tmp)/'candidate';candidate.mkdir(mode=0o700)
        prior={'routes':[{'path':'/unchanged','revision':'a'*64}]}
        routes=[f'/artists/fixture-{i:03d}' for i in range(101)]
        receipt={'routes':prior['routes']+[{'path':r,'revision':'b'*64} for r in routes]}
        rows={caller.routefile(r):{'sha256':t.digest(r.encode())} for r in routes}
        e={'main':'a'*40,'parentCheckpointSha256':'b'*64,'candidateArtifactSha256':'c'*64,'candidateReceiptSha256':'d'*64,'candidateResultSha256':'e'*64,'origin':{'fixture':'isolated'}}
        plan_pin='f'*64
        observed=[];checked=[];pauses=[];failure=[True]
        def observe():observed.append('observed')
        def check_route(route,target,digest):
            assert digest==rows[caller.routefile(route)]['sha256'] and target in ('direct','public')
            checked.append((route,target))
            if failure[0] and route==routes[-1] and target=='direct':
                failure[0]=False;raise RuntimeError('Synthetic interrupted final batch')
        def batch(**kwargs):return finish.presentation_batches(caller,t,candidate,receipt,prior,rows,e,plan_pin,**kwargs)
        with patch('time.sleep',side_effect=lambda delay:pauses.append(delay)):
            rejects(lambda:batch(check_route=check_route,observe=observe),'Synthetic interrupted final batch')
            root=candidate/'presentation-postflight';first=root/'batch-0000.json';second=root/'batch-0001.json'
            assert first.is_file() and not second.exists() and len(checked)==201 and len(observed)==3
            original=first.read_bytes();checked.clear();observed.clear();pauses.clear()
            rejects(batch,'Missing presentation batch 1')
            result=batch(check_route=check_route,observe=observe)
            assert checked==[(routes[-1],'direct'),(routes[-1],'public')] and observed==['observed','observed'] and pauses==[.25,.25]
            assert first.read_bytes()==original and second.is_file() and batch()==result
            checked.clear();observed.clear();pauses.clear()
            assert batch(check_route=check_route,observe=observe)==result and not checked and not observed and not pauses
            first.write_bytes(original+b' ');rejects(batch,'Presentation batch evidence drift');first.write_bytes(original)
            extra=root/'batch-9999.json';extra.write_bytes(b'{}');rejects(batch,'Unexpected presentation batch inventory');extra.unlink()
            rejects(lambda:finish.presentation_batches(caller,t,candidate,receipt,prior,rows,e,'0'*64),'Presentation batch evidence drift')
            small={'routes':receipt['routes'][:-1]}
            rejects(lambda:finish.presentation_batches(caller,t,candidate,small,prior,rows,e,plan_pin),'Invalid presentation batch scope')
            assert batch()==result
    print('PRESENTATION_BATCH_RECOVERY=PASS; 101 changed routes, two targets, interruption, exact resume, tamper and scope rejection (synthetic callbacks)')

verify_presentation_batch_recovery()

def exercise(mode):
    with tempfile.TemporaryDirectory(prefix='wk-second-') as tmp:
        d=Path(tmp);d.chmod(0o755);state=d/'.governed-origin-state';state.mkdir(mode=0o700);legacy=d/'legacy';first=d/'first';second=d/'second';old_rows=build(legacy,'legacy',['old','move']);r1=build(first,'first',['move','new']);r2=build(second,'second',['next','new']);seal1=t.tree_seal(r1);seal2=t.tree_seal(r2);main1='a'*40;main2='b'*40;release1=d/('governed-'+main1+'-'+seal1[:16]);release2=d/('governed-'+main2+'-'+seal2[:16]);
        with socket.socket() as sock:sock.bind(('127.0.0.1',0));port=sock.getsockname()[1]
        snippet=d/'redirects.conf';snippet.write_text('location = /historical { return 308 /new$is_args$args; }\n')
        site=d/'site.conf';site.write_text(f'server {{\n listen 127.0.0.1:{port};\n root {legacy};\n include {snippet};\n location / {{ try_files $uri $uri/index.html =404; }}\n location = /protected {{ return 404; }}\n}}\n')
        conf=d/'nginx.conf';conf.write_text(f'worker_processes 1; pid {d}/nginx.pid; error_log {d}/error.log; events {{ worker_connections 128; }} http {{ access_log off; include {site}; }}\n')
        def nginx(*args):return subprocess.run(['/usr/sbin/nginx','-p',str(d)+'/', '-c',str(conf),*args],check=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE).stdout
        def fetch(route):
            conn=http.client.HTTPConnection('127.0.0.1',port,timeout=2);conn.request('GET',route);res=conn.getresponse();out=res.status,res.read(),res.getheader('Location');conn.close();return out
        def wait(fn):
            for _ in range(100):
                try:fn();return
                except (AssertionError,OSError):time.sleep(.05)
            fn()
        def check_first():
            assert fetch('/')[1]==b'first';assert fetch('/old')[0]==410;assert fetch('/move')[1]==b'firstmove';assert fetch('/assets/legacy.js')[1]==b'legacy';assert fetch('/protected')[0]==404
        def check_second():
            assert fetch('/')[1]==b'second';assert fetch('/old/')[0]==410;assert fetch('/next')[1]==b'secondnext';assert fetch('/assets/first.js')[1]==b'first';assert fetch('/assets/legacy.js')[1]==b'legacy';assert fetch('/protected')[0]==404
            res=fetch('/move?a=1&b=2');assert res[0]==308 and res[2]=='https://wakilisha.africa/next?a=1&b=2'
            res=fetch('/historical?x=1');assert res[0]==308 and res[2].endswith('/new?x=1');assert fetch('/historical/')[0]==308
        retirement1=retires([('/historical','return 308 https://wakilisha.africa/new$is_args$args;'),('/old','return 410;')]);retirement2=retirement1+retires([('/move','return 308 https://wakilisha.africa/next$is_args$args;')]).split('\n',1)[1]
        exact={'/historical':'return 308 /new$is_args$args;'};nginx('-t');nginx()
        try:
            dump=lambda:nginx('-T');old_pin=t.digest(dump());fresh=lambda:None;validate=lambda:nginx('-t');reload=lambda:nginx('-s','reload')
            t.activate_first(s,state=state,site=site,site_section=str(site),old_root=legacy,candidate_root=first,release=release1,old_rows=old_rows,candidate_seal=seal1,nginx_pin=old_pin,retirement_text=retirement1,existing_exact=exact,redirect_snippet=str(snippet),dump=dump,validate=validate,reload=reload,probe=lambda *_:wait(check_first),rollback_probe=lambda *_:None,fresh=fresh)
            now=dt.datetime.now(dt.timezone.utc);stamp=lambda n:(now+dt.timedelta(seconds=n)).isoformat();epoch='a'*64
            receipt={'sourceEpoch':epoch,'manifestSha256':r1['seo-metadata-manifest.json']['sha256'],'publicationActivationAuthority':False,'capturedAt':stamp(-5),'sourceEvidenceValidUntil':stamp(600),'routes':[{'path':'/'}],'retired':[{'path':'/old'},{'path':'/historical'}]};result={'result':'staged','sourceEpoch':epoch,'receiptPin':t.digest(enc(receipt)),'artifactSha256':seal1,'retirementsSha256':t.digest(retirement1.encode()),'publicationActivationAuthority':False}
            red_bytes=enc({'nginxDumpSha256':old_pin,'events':[{'path':'/historical','target':'/new'}]});base_bytes=enc({'originRetirementEvidenceSha256':t.digest(red_bytes)});result['legacyBaselineSha256']=t.digest(base_bytes)
            p=json.loads((state/'pending.json').read_bytes());o=json.loads((state/'result.json').read_bytes());e={'main':main1,'candidateReceiptSha256':result['receiptPin'],'candidateResultSha256':t.digest(enc(result)),'manifestSha256':receipt['manifestSha256'],'sourceEpoch':epoch,'candidateArtifactSha256':seal1,'stageCapturedAt':stamp(-5),'sourceEvidenceValidUntil':stamp(600),'independentActivationCapturedAt':stamp(-3),'recordedActivationAt':stamp(-1),'observedAt':stamp(0),'routes':1,'retirements':2,'directAndPublicSixRoutesAndSitemap':'passed','publicationActivationAuthority':False,'origin':{'status':'verified','release':str(release1),'nginxHealthy':True,'journalRetained':True,'artifactSha256':seal1,'releaseRowsSha256':pin(t.inventory(release1)),'rollbackRowsSha256':pin(old_rows),'retainedAssets':o['retainedAssets'],'configSha256':o['configSha256'],'beforeSha256':p['beforeSha256']}}
            cap={'kind':'wakilisha-governed-public-projection','publicationActivationAuthority':False,'first':{'sourceEpoch':epoch},'second':{'sourceEpoch':epoch,'capturedAt':stamp(-5)},'validUntil':stamp(600),'metadataSha256':'1'*64,'articleSha256':'2'*64};activation={**cap,'second':{**cap['second'],'capturedAt':stamp(-3)}};pending={'candidate':str(first),'resultPin':e['candidateResultSha256'],'sourceEpoch':epoch,'validUntil':stamp(600)}
            localstage=d/'localstage';localstage.mkdir(mode=0o700)
            local1,pending1=retained_stage(localstage,first,enc(pending),enc(receipt),enc(result),enc(cap),enc(activation),retirement1.encode())
            out=t.seal_first_adoption(state=state,site=site,receipt_bytes=enc(receipt),result_bytes=enc(result),evidence_bytes=enc(e),evidence_pin=t.digest(enc(e)),main=main1,candidate_rows=r1,old_rows=old_rows,dump=dump,site_section=str(site),validate=validate,pending_bytes=pending1,capture_bytes=enc(cap),activation_bytes=enc(activation),candidate_path=local1,retirement_bytes=retirement1.encode(),expected_legacy_dump_pin=old_pin)
            localout=caller.reconcile_local_generation(t,localstage,(state/'accepted-first-adoption.json').read_bytes(),out['acceptedCheckpointSha256'])
            originals={p.name:p.read_bytes() for p in state.iterdir()};first_config=site.read_bytes();first_rows=t.inventory(release1);markers=[]
            def probe(*_):
                markers.append('new');wait(check_second)
                if mode=='reject':raise RuntimeError('reject second')
            def rollback(*_):markers.append('old');wait(check_first)
            kwargs=dict(state=state,site=site,site_section=str(site),redirect_snippet=str(snippet),existing_exact=exact,accepted_pin=out['acceptedCheckpointSha256'],candidate_root=second,release=release2,main=main2,candidate_seal=seal2,retirement_text=retirement2,dump=dump,validate=validate,reload=reload,probe=probe,rollback_probe=rollback,fresh=fresh)
            if mode=='remove':kwargs['retirement_text']=retires([('/historical','return 308 https://wakilisha.africa/new$is_args$args;')])
            if mode=='drift':snippet.write_text(snippet.read_text()+'# drift\n')
            if mode=='pin':kwargs['accepted_pin']='0'*64
            if mode=='pending':(state/'repeat-interrupted').mkdir(mode=0o700)
            if mode=='collision':(second/'assets/first.js').write_text('collision');kwargs['candidate_seal']=t.tree_seal(t.inventory(second));kwargs['release']=d/('governed-'+main2+'-'+kwargs['candidate_seal'][:16])
            if mode=='stale':
                def stale():raise RuntimeError('freshness hold')
                kwargs['fresh']=stale
            expected={'reject':'ORIGIN_ACTIVATION_REJECTED_ROLLBACK_VERIFIED','remove':'Historical retirement removed or changed','drift':'Accepted origin configuration drift','pin':'Independent accepted checkpoint pin mismatch','pending':'Unreconciled repeat transaction','collision':'Historical asset collision','stale':'freshness hold'}
            try:
                t.activate_second(s,**kwargs);assert mode=='pass';wait(check_second);assert markers==['new'];assert (state/('repeat-'+main2+'-'+seal2[:16])/'result.json').exists()
                try:t.activate_second(s,**kwargs);raise AssertionError('unreconciled third accepted')
                except RuntimeError as exc:assert 'Unreconciled repeat transaction' in str(exc)
                child2=state/('repeat-'+main2+'-'+seal2[:16]);ev2=repeat_evidence(state,site,child2,out['acceptedCheckpointSha256'],main2,second,release2,first_rows,retirement2,'b'*64,dump,validate)
                local2,pending2=retained_stage(Path(localout['nextState']),second,ev2['pending_bytes'],ev2['receipt_bytes'],ev2['result_bytes'],ev2['capture_bytes'],ev2['activation_bytes'],ev2['retirement_bytes']);ev2.update(candidate_path=local2,pending_bytes=pending2)
                rejects(lambda:t.seal_repeat(**{**ev2,'accepted_parent_pin':'0'*64}),'Independent parent checkpoint pin mismatch')
                rejects(lambda:t.seal_repeat(**{**ev2,'evidence_pin':'0'*64}),'Independent acceptance evidence pin mismatch')
                # Missing result leaves the child unresolved, never a new tip.
                result_file=child2/'result.json';result_bytes=result_file.read_bytes();result_file.unlink()
                rejects(lambda:t.seal_repeat(**ev2),'Unsafe regular file');result_file.write_bytes(result_bytes)
                assert not (child2/'accepted.json').exists()
                plan_file=child2/'plan.json';plan_bytes=plan_file.read_bytes();plan=json.loads(plan_bytes);plan['retirementsSha256']='0'*64;plan_file.write_bytes(enc(plan))
                rejects(lambda:t.seal_repeat(**ev2),'Origin plan differs from accepted stage');plan_file.write_bytes(plan_bytes)
                out2=t.seal_repeat(**ev2);assert out2['generation']==2 and t.seal_repeat(**ev2)==out2
                localout2=caller.reconcile_local_generation(t,localstage,(child2/'accepted.json').read_bytes(),out2['acceptedCheckpointSha256']);assert localout2['generation']==2
                # Crash after durable publication of accepted.json but before response: replay returns the exact digest.
                chain,pending=t.read_accepted_chain(state);assert len(chain)==2 and not pending and chain[-1][1]==out2['acceptedCheckpointSha256']
                r2live=t.inventory(release2);c2live=site.read_bytes();second_journal={p.name:p.read_bytes() for p in child2.iterdir()}
                third=d/'third';rows3=build(third,'third',['next','new','added']);seal3=t.tree_seal(rows3);main3='c'*40;release3=d/('governed-'+main3+'-'+seal3[:16]);child3=state/('repeat-'+main3+'-'+seal3[:16]);retirement3=retirement2
                def check_third():
                    assert fetch('/')[1]==b'third';assert fetch('/added')[1]==b'thirdadded';assert fetch('/old')[0]==410;assert fetch('/move?x=1')[0]==308;assert fetch('/assets/first.js')[1]==b'first';assert fetch('/assets/second.js')[1]==b'second';assert fetch('/assets/legacy.js')[1]==b'legacy'
                kw3={**kwargs,'accepted_pin':out2['acceptedCheckpointSha256'],'candidate_root':third,'release':release3,'main':main3,'candidate_seal':seal3,'retirement_text':retirement3,'probe':lambda *_:wait(check_third),'rollback_probe':lambda *_:wait(check_second)}
                rejects(lambda:t.activate_second(s,**{**kw3,'accepted_pin':out['acceptedCheckpointSha256']}),'Independent accepted checkpoint pin mismatch')
                # A corrupted ancestor journal cannot be ignored by a newer tip.
                original=(state/'before.conf').read_bytes();(state/'before.conf').write_bytes(b'corrupt')
                rejects(lambda:t.activate_second(s,**kw3),'Accepted journal drift');(state/'before.conf').write_bytes(original)
                # Unknown child or orphaned record must fence activation.
                orphan=state/'repeat-interrupted';orphan.mkdir(mode=0o700)
                rejects(lambda:t.activate_second(s,**kw3),'Unreconciled repeat transaction');orphan.rmdir()
                t.activate_second(s,**kw3);wait(check_third)
                ev3=repeat_evidence(state,site,child3,out2['acceptedCheckpointSha256'],main3,third,release3,r2live,retirement3,'c'*64,dump,validate)
                local3,pending3=retained_stage(Path(localout2['nextState']),third,ev3['pending_bytes'],ev3['receipt_bytes'],ev3['result_bytes'],ev3['capture_bytes'],ev3['activation_bytes'],ev3['retirement_bytes']);ev3.update(candidate_path=local3,pending_bytes=pending3)
                out3=t.seal_repeat(**ev3);assert out3['generation']==3 and t.seal_repeat(**ev3)==out3
                localout3=caller.reconcile_local_generation(t,localstage,(child3/'accepted.json').read_bytes(),out3['acceptedCheckpointSha256']);assert localout3['generation']==3
                assert all(p.is_file() for p in (localstage/'pending.json',local2.parent/'pending.json',local3.parent/'pending.json'))
                chain,pending=t.read_accepted_chain(state);assert len(chain)==3 and not pending
                accepted3=child3/'accepted.json';parent3=child3/'parent.json';a3=accepted3.read_bytes();p3=parent3.read_bytes();orphan3=json.loads(a3);orphan3['parentSha256']='0'*64;accepted3.write_bytes(enc(orphan3));parent3.write_bytes(enc({'acceptedCheckpointSha256':'0'*64,'publicationActivationAuthority':False}))
                rejects(lambda:t.read_accepted_chain(state),'Orphaned accepted generation');accepted3.write_bytes(a3);parent3.write_bytes(p3)
                # Two accepted records claiming the same parent cannot advance the chain.
                fork3=json.loads(a3);fork3['parentSha256']=out['acceptedCheckpointSha256'];accepted3.write_bytes(enc(fork3));parent3.write_bytes(enc({'acceptedCheckpointSha256':out['acceptedCheckpointSha256'],'publicationActivationAuthority':False}))
                rejects(lambda:t.read_accepted_chain(state),'Forked accepted generation chain');accepted3.write_bytes(a3);parent3.write_bytes(p3)
                # Fourth switch rejects at live probe and rolls back to third, not legacy or second.
                fourth=d/'fourth';rows4=build(fourth,'fourth',['next','new','added']);seal4=t.tree_seal(rows4);main4='d'*40;release4=d/('governed-'+main4+'-'+seal4[:16]);config3=site.read_bytes();r3live=t.inventory(release3)
                def reject_fourth(*_):
                    wait(lambda: assert_body(fetch('/')[1],b'fourth'));raise RuntimeError('reject fourth')
                kw4={**kw3,'accepted_pin':out3['acceptedCheckpointSha256'],'candidate_root':fourth,'release':release4,'main':main4,'candidate_seal':seal4,'probe':reject_fourth,'rollback_probe':lambda *_:wait(check_third)}
                prior_file=release2/'index.html';prior_bytes=prior_file.read_bytes();prior_file.write_bytes(b'corrupt')
                rejects(lambda:t.activate_second(s,**kw4),'Previous rollback artifact drift');prior_file.write_bytes(prior_bytes)
                rejects(lambda:t.activate_second(s,**kw4),'ORIGIN_ACTIVATION_REJECTED_ROLLBACK_VERIFIED');wait(check_third)
                assert site.read_bytes()==config3 and t.inventory(release3)==r3live and t.inventory(release2)==r2live
                rejects(lambda:t.activate_second(s,**kw4),'Unreconciled repeat transaction')
                child4=state/('repeat-'+main4+'-'+seal4[:16]);failed_originals={p.name:p.read_bytes() for p in child4.iterdir()};snap=t.failed_child_snapshot(state,child4,chain[-1][0],out3['acceptedCheckpointSha256'])
                recovery=dict(state=state,child=child4,site=site,site_section=str(site),accepted_parent_pin=out3['acceptedCheckpointSha256'],expected_journal_sha256=snap['journalSha256'],dump=dump,validate=validate,rollback_probe=lambda *_:wait(check_third))
                rejects(lambda:t.seal_rejected_repeat(**{**recovery,'accepted_parent_pin':'0'*64}),'Independent accepted parent pin mismatch')
                rejects(lambda:t.seal_rejected_repeat(**{**recovery,'expected_journal_sha256':{}}),'Independent failed journal pin mismatch')
                rejects(lambda:t.seal_rejected_repeat(**{**recovery,'rollback_probe':lambda *_: (_ for _ in ()).throw(RuntimeError('probe failed'))}),'probe failed')
                assert not (child4/'rejected.json').exists()
                site.write_bytes((child4/'candidate.conf').read_bytes())
                rejects(lambda:t.seal_rejected_repeat(**recovery),'Accepted parent is not active');site.write_bytes(config3)
                (child4/'result.json').write_bytes(b'{}');rejects(lambda:t.seal_rejected_repeat(**recovery),'Incomplete or successful child');(child4/'result.json').unlink()
                rec=t.seal_rejected_repeat(**recovery);assert rec==t.seal_rejected_repeat(**recovery);assert all((child4/n).read_bytes()==b for n,b in failed_originals.items())
                # Local failed stage is pinned to the rejected attempt, not silently cleared.
                r4=json.loads(ev3['receipt_bytes']);r4['sourceEpoch']='d'*64;rb4=enc(r4);res4={**json.loads(ev3['result_bytes']),'artifactSha256':seal4,'receiptPin':t.digest(rb4),'sourceEpoch':'d'*64};resb4=enc(res4);p4={**json.loads(ev3['pending_bytes']),'resultPin':t.digest(resb4),'sourceEpoch':'d'*64}
                cap4,act4=(json.loads(ev3[n]) for n in ('capture_bytes','activation_bytes'))
                for x in (cap4,act4):x['first']['sourceEpoch']=x['second']['sourceEpoch']='d'*64
                local4,_=retained_stage(Path(localout3['nextState']),fourth,enc(p4),rb4,resb4,enc(cap4),enc(act4),ev3['retirement_bytes']);local4originals={p.name:p.read_bytes() for p in local4.iterdir() if p.is_file()}
                reject_bytes=(child4/'rejected.json').read_bytes();reject_pin=rec['rejectedCheckpointSha256'];args=(t,localstage,reject_bytes,reject_pin,out3['acceptedCheckpointSha256'],4)
                rejects(lambda:caller.reconcile_local_rejection(t,localstage,reject_bytes,'0'*64,out3['acceptedCheckpointSha256'],4),'Independent rejected checkpoint pin mismatch')
                (local4/'result.json').write_bytes(b'{}');rejects(lambda:caller.reconcile_local_rejection(*args),'Failed local stage pin mismatch');(local4/'result.json').write_bytes(resb4)
                retry=caller.reconcile_local_rejection(*args);assert retry==caller.reconcile_local_rejection(*args);assert all((local4/n).read_bytes()==b for n,b in local4originals.items())
                assert (local4.parent/'pending.json').exists();assert Path(retry['nextState']).name=='retry-'+reject_pin

                chain,pending=t.read_accepted_chain(state);assert len(chain)==3 and not pending and chain[-1][1]==out3['acceptedCheckpointSha256']
                old_failed=(release4/'index.html').read_bytes();(release4/'index.html').write_bytes(b'tamper');rejects(lambda:t.read_accepted_chain(state),'Rejected journal drift');(release4/'index.html').write_bytes(old_failed)
                rejects(lambda:t.activate_second(s,**kw4),'Unsafe next release identity')
                fifth=d/'fifth';rows5=build(fifth,'fifth',['next','new','added']);seal5=t.tree_seal(rows5);main5='e'*40;release5=d/('governed-'+main5+'-'+seal5[:16]);child5=state/('repeat-'+main5+'-'+seal5[:16]);kw5={**kw4,'candidate_root':fifth,'release':release5,'main':main5,'candidate_seal':seal5,'probe':lambda *_:wait(lambda:assert_body(fetch('/')[1],b'fifth'))}
                # Test the canonical caller's new remote repeat branch with the same
                # sealed package and protocol used by first adoption.
                package=d/'repeat-transfer';package.mkdir(mode=0o700);shutil.copytree(fifth,package/'dist')
                r5={**json.loads(ev3['receipt_bytes']),'sourceEpoch':'e'*64,'manifestSha256':rows5['seo-metadata-manifest.json']['sha256']};rb5=enc(r5);res5={**json.loads(ev3['result_bytes']),'sourceEpoch':'e'*64,'receiptPin':t.digest(rb5),'artifactSha256':seal5}
                for n,b in [('legacy-baseline.json',base_bytes),('legacy-redirect-evidence.json',red_bytes),('result.json',enc(res5)),('candidate-receipt.json',rb5),('accepted-receipt.json',ev3['receipt_bytes']),('retirements.conf',retirement3.encode())]:(package/n).write_bytes(b)
                for n in ('governed-origin-transaction.py','governed-origin-switch.py'):shutil.copyfile(P/n,package/n)
                caller.SITE_SECTION=str(site);caller.SNIPPET=str(snippet);realcapture=caller.capture;realprobe=caller.protocol_probe
                def remote_capture(args,**kw):
                    if args[0]=='nginx':return nginx(*args[1:])
                    if args[0]=='systemctl':return reload()
                    return realcapture(args,**kw)
                def remote_probe(marker):
                    if marker=='PROBE_NEW':wait(lambda:assert_body(fetch('/')[1],b'fifth'))
                    else:wait(check_third)
                caller.capture=remote_capture;caller.protocol_probe=remote_probe
                try:
                    args5=(str(package),str(d),str(legacy),main5,t.tree_seal(t.inventory(package)),out3['acceptedCheckpointSha256'])
                    rejects(lambda:caller.remote_repeat(*args5[:-1],'0'*64),'Accepted origin or legacy root mismatch')
                    (package/'dist/index.html').write_bytes(b'tamper');rejects(lambda:caller.remote_repeat(*args5),'Remote transfer seal mismatch');(package/'dist/index.html').write_text('fifth')
                    caller.remote_repeat(*args5);wait(lambda:assert_body(fetch('/')[1],b'fifth'))
                    print('CANONICAL_REMOTE_REPEAT_BRANCH=PASS; exact transfer, pinned accepted tip, actual Nginx and probe protocol')
                finally:caller.capture=realcapture;caller.protocol_probe=realprobe
                ev5=repeat_evidence(state,site,child5,out3['acceptedCheckpointSha256'],main5,fifth,release5,r3live,retirement3,'e'*64,dump,validate)
                local5,pending5=retained_stage(Path(retry['nextState']),fifth,ev5['pending_bytes'],ev5['receipt_bytes'],ev5['result_bytes'],ev5['capture_bytes'],ev5['activation_bytes'],ev5['retirement_bytes']);ev5.update(candidate_path=local5,pending_bytes=pending5)
                rejects(lambda:caller.reconcile_local_rejection(*args),'Retry stage already pending or resolved')
                e5=json.loads(ev5['evidence_bytes']);e5.update(parentCheckpointSha256=out3['acceptedCheckpointSha256'],parentReceiptSha256=out3 and json.loads((child3/'accepted.json').read_bytes())['checkpoint']['receiptSha256'],retirementEvidenceSha256=None,workloadApprovalRequired=True)
                activation_record={'format':1,'main':main5,'parentCheckpointSha256':out3['acceptedCheckpointSha256'],'artifactSha256':e5['candidateArtifactSha256'],'receiptSha256':e5['candidateReceiptSha256'],'resultSha256':e5['candidateResultSha256'],'activationCaptureSha256':t.digest(ev5['activation_bytes']),'recordedActivationAt':e5['recordedActivationAt'],'publicationActivationAuthority':False}
                (local5/'activation-record.json').write_bytes(enc(activation_record));e5['activationRecordSha256']=t.digest(enc(activation_record))
                snap=lambda:finish.remote_observe(t,state,site,str(site),out3['acceptedCheckpointSha256'],child5.name,seal5,ev5['candidate_rows'],ev5['old_rows'],dump,validate)
                live=snap();assert all(live[k]==v for k,v in e5['origin'].items()) and snap()==live
                assert not (child5/'accepted.json').exists()
                path5=release5/'index.html';old5=path5.read_bytes();path5.write_bytes(b'tamper');rejects(snap,'Active repeat inventory drift');path5.write_bytes(old5)
                print('REPEAT_POSTFLIGHT_OBSERVATION=PASS; actual origin, no write, tamper rejection')
                ev5['evidence_bytes']=enc(e5);ev5['evidence_pin']=t.digest(ev5['evidence_bytes'])
                parent_bytes=(child3/'accepted.json').read_bytes();prep=lambda:finish.retained_inputs(caller,t,localstage,parent_bytes,out3['acceptedCheckpointSha256'],ev5['evidence_bytes'],ev5['evidence_pin'])
                finish_review_calls=[]
                def finish_review_dispatch(cmd,**kw):
                    value=ordinary_presentation_dispatch(cmd,**kw,repo=Path.cwd(),prior=local3/'candidate-receipt.json',candidate=local5)
                    finish_review_calls.append(cmd);return value
                with patch.object(caller,'capture',finish_review_dispatch):
                    assert prep()[0]==local5 and len(finish_review_calls)==1
                    path5=local5/'activation-record.json';saved=path5.read_bytes();path5.write_bytes(b'tampered');rejects(prep,'Independent Finish input pin mismatch');path5.write_bytes(saved)
                    assert len(finish_review_calls)==1 # reject tampering before review dispatch
                with patch.object(caller,'capture',side_effect=RuntimeError('Synthetic presentation verifier rejection')):
                    rejects(prep,'Synthetic presentation verifier rejection')
                print('REPEAT_FINISH_PRESENTATION_DISPATCH=PASS; exact ordinary fixture, no credentials, rejection propagates')
                print('REPEAT_FINISH_LOCAL_BINDING=PASS; exact retained files and activation pin')
                a5={'format':1,'kind':'wakilisha-repeat-workload-acceptance','publicationActivationAuthority':False,'evidenceSha256':ev5['evidence_pin'],'parentCheckpointSha256':out3['acceptedCheckpointSha256'],'main':main5,'decision':'accepted','resourceDisposition':'accepted','reference':'synthetic fixture only','resourceEvidenceReference':'synthetic fixture only','observedFrom':e5['stageCapturedAt'],'observedThrough':e5['observedAt'],'acceptedAt':e5['observedAt']}
                approval=enc(a5);approval_pin=t.digest(approval)
                args={k:ev5[k] for k in ('pending_bytes','receipt_bytes','result_bytes','capture_bytes','activation_bytes','retirement_bytes','evidence_bytes')}
                f=lambda ap=approval,pin=approval_pin:finish.remote_commit(t,state,site,str(site),child5.name,out3['acceptedCheckpointSha256'],main5,str(local5),ev5['candidate_rows'],ev5['old_rows'],args,ev5['evidence_pin'],ap,pin,dump,validate)
                assert finish.remote_parent(t,state,site,str(site),out3['acceptedCheckpointSha256'],child5.name)==(child3/'accepted.json').read_bytes()
                rejects(lambda:f(pin='0'*64),'Independent workload approval pin mismatch')
                bad=enc({**a5,'decision':'hold'});rejects(lambda:f(bad,t.digest(bad)),'Workload acceptance not granted')
                bad=enc({**a5,'observedFrom':e5['observedAt']});rejects(lambda:f(bad,t.digest(bad)),'Workload observation does not cover activation')
                rejects(lambda:t.seal_repeat(**ev5),'Independent workload approval pin required')
                assert not (child5/'accepted.json').exists() and not (child5/'workload-acceptance.json').exists()
                raw,out5=f();assert out5['generation']==4 and f()==(raw,out5)
                assert json.loads(raw)['workloadAcceptanceSha256']==approval_pin
                assert finish.remote_parent(t,state,site,str(site),out3['acceptedCheckpointSha256'],child5.name)==(child3/'accepted.json').read_bytes()
                wrong=enc({**a5,'reference':'changed'});rejects(lambda:f(wrong,t.digest(wrong)),'Conflicting accepted checkpoint')
                apath=child5/'workload-acceptance.json';apath.write_bytes(b'changed');rejects(lambda:t.read_accepted_chain(state),'Accepted workload evidence drift');apath.write_bytes(approval)
                print('REPEAT_FINISH_WORKLOAD_BINDING=PASS; no unapproved commit, immutable approval, exact replay and drift rejection')
                localout5=caller.reconcile_local_generation(t,localstage,(child5/'accepted.json').read_bytes(),out5['acceptedCheckpointSha256']);assert localout5['generation']==4
                assert (local4.parent/'rejected-generation.json').exists() and (local5.parent/'accepted-generation.json').exists() and (local4.parent/'pending.json').exists()
                print('LOCAL_REJECTED_ATTEMPT_RECOVERY=PASS; retained failed stage, pinned retry, refusal to reopen pending retry, fourth accepted local generation')
                accepted5=(child5/'accepted.json').read_bytes();pin5=out5['acceptedCheckpointSha256'];ready=caller.prepare_repeat_stage(t,localstage,accepted5,pin5)
                pf=lambda pin=pin5:caller.verify_active_checkpoint(t,state,site,str(site),legacy,pin,dump,validate)
                assert pf()==accepted5
                assert caller.repeat_origin_rows(json.loads(accepted5))==t.inventory(release5)
                rejects(lambda:pf('0'*64),'Accepted origin tip differs')
                old_snippet=snippet.read_bytes();snippet.write_bytes(old_snippet+b'# drift\n');rejects(pf,'Accepted origin configuration drift');snippet.write_bytes(old_snippet)
                active_file=release5/'index.html';saved=active_file.read_bytes();active_file.write_bytes(b'drift');rejects(pf,'Accepted origin artifact drift');active_file.write_bytes(saved)
                legacy_file=legacy/'index.html';saved=legacy_file.read_bytes();legacy_file.write_bytes(b'drift');rejects(pf,'Accepted rollback artifact drift');legacy_file.write_bytes(saved)
                interrupted=state/'repeat-unresolved';interrupted.mkdir(mode=0o700);rejects(pf,'unresolved origin attempt');interrupted.rmdir()
                assert pf()==accepted5
                print('PASS locked active checkpoint preflight: exact pin, configuration, artifact, rollback and unresolved attempt')

                assert ready==(Path(localout5['nextState']),local5/'dist/seo-metadata-manifest.json',local5/'candidate-receipt.json')
                rejects(lambda:caller.prepare_repeat_stage(t,localstage,accepted5,'0'*64),'Independent accepted checkpoint pin mismatch')
                manifest=ready[1];original=manifest.read_bytes();manifest.write_bytes(b'changed');rejects(lambda:caller.prepare_repeat_stage(t,localstage,accepted5,pin5),'Accepted local artifact drift');manifest.write_bytes(original)
                (ready[0]/'pending.json').write_bytes(b'{}');rejects(lambda:caller.prepare_repeat_stage(t,localstage,accepted5,pin5),'Next local stage already pending');(ready[0]/'pending.json').unlink()
                # Dispatch contract only: the Node coordinator remains the original
                # repository implementation and is not replaced by this fixture.
                repo=d/'checkout';repo.mkdir();shell=d/'shell';build(shell,'shell',['new']);cli=d/'cli';cli.write_bytes(b'fixture');stage_env={'PATH':os.environ['PATH'],'WAKILISHA_SEO_MANAGED_CLI':str(cli),'SUPABASE_ACCESS_TOKEN':'not-for-child'}
                def stage_dispatch(cmd,**kw):
                    assert cmd[:3]==['node',repo/'scripts/seo/governed-publication-stage.mjs','--stage'] and cmd[3:7]==[ready[0],shell,ready[1],ready[2]]
                    assert 'SUPABASE_ACCESS_TOKEN' not in kw['env'] and kw['env']['WAKILISHA_ACCEPTED_PUBLICATION_SHA256']==t.digest(ready[2].read_bytes()) and kw['env']['WAKILISHA_FRESH_SHELL_SHA256']==t.tree_seal(t.inventory(shell))
                    return b'SEO_STAGE=UNCHANGED\n'
                realcapture=caller.capture;caller.capture=stage_dispatch
                saved_ci={k:os.environ.get(k) for k in ('CI','GITHUB_ACTIONS')}
                try:
                    os.environ['CI']='1';rejects(lambda:caller.stage_repeat(t,repo,localstage,shell,accepted5,pin5,stage_env),'Live stage forbidden in CI')
                    for k in saved_ci:os.environ.pop(k,None)
                    assert caller.stage_repeat(t,repo,localstage,shell,accepted5,pin5,stage_env)=={'status':'unchanged','publicationActivationAuthority':False}
                    rejects(lambda:caller.stage_repeat(t,repo,localstage,shell,accepted5,pin5,{**stage_env,'WAKILISHA_RETIREMENT_EVIDENCE_FILE':'/unpaired'}),'Independent retirement event file and pin must be paired')
                    # Exercise staged receipt/artifact validation and second verifier
                    # dispatch with a synthetic result, never a hosted source capture.
                    event=d/'independently-reviewed-events.json';event.write_bytes(enc({'format':1,'sourceEpoch':'f'*64,'acceptedSourceEpoch':'e'*64,'events':[]}));event_pin=t.digest(event.read_bytes())
                    candidate6=ready[0]/'candidate-fixture';r6={**json.loads(ev5['receipt_bytes']),'sourceEpoch':'f'*64};rb6=enc(r6);res6={**json.loads(ev5['result_bytes']),'sourceEpoch':'f'*64,'receiptPin':t.digest(rb6),'retirementEvidenceSha256':event_pin};resb6=enc(res6);p6={**json.loads(ev5['pending_bytes']),'resultPin':t.digest(resb6),'sourceEpoch':'f'*64}
                    cap6=json.loads(ev5['capture_bytes']);act6=json.loads(ev5['activation_bytes'])
                    for x in (cap6,act6):
                        x['first']['sourceEpoch']=x['second']['sourceEpoch']='f'*64
                    verification_calls=[];presentation_calls=[]
                    def staged_dispatch(cmd,**kw):
                        if cmd[2]=='--stage':
                            stage_dispatch(cmd,**kw);retained_stage(ready[0],fifth,enc(p6),rb6,resb6,enc(cap6),enc(act6),ev5['retirement_bytes']);(candidate6/'retirement-evidence.json').write_bytes(event.read_bytes());(candidate6/'retirement-evidence-pin.json').write_bytes(t.canonical_bytes({'sha256':event_pin,'publicationActivationAuthority':False}));return b'SEO_STAGE=STAGED\n'
                        if cmd[2]=='--verify-stage':
                            assert len(verification_calls)==1, 'Presentation review must follow receipt parity'
                            value=ordinary_presentation_dispatch(cmd,**kw,repo=repo,prior=ready[2],candidate=candidate6)
                            presentation_calls.append(cmd);return value
                        assert cmd==['node',repo/'scripts/seo/verify-governed-publication.mjs','--verify-candidate',ready[2],candidate6/'candidate-receipt.json',candidate6/'dist']
                        assert kw['env']['WAKILISHA_CURRENT_PUBLICATION_SHA256']==t.digest(rb6) and 'WAKILISHA_SEO_MANAGED_CLI' not in kw['env'];verification_calls.append(cmd)
                        return b'GOVERNED_PUBLICATION_CANDIDATE_PARITY=PASS\nPRODUCTION_NETWORK_READS=0\n'
                    caller.capture=staged_dispatch
                    eventenv={**stage_env,'WAKILISHA_RETIREMENT_EVIDENCE_FILE':str(event),'WAKILISHA_RETIREMENT_EVIDENCE_SHA256':event_pin}
                    rejects(lambda:caller.stage_repeat(t,repo,localstage,shell,accepted5,pin5,{**eventenv,'WAKILISHA_RETIREMENT_EVIDENCE_SHA256':'0'*64}),'Evidence checksum mismatch')
                    staged=caller.stage_repeat(t,repo,localstage,shell,accepted5,pin5,eventenv);assert staged=={'status':'staged','candidate':str(candidate6),'resultPin':t.digest(resb6),'receiptPin':t.digest(rb6),'publicationActivationAuthority':False} and len(verification_calls)==1 and len(presentation_calls)==1
                    assert (candidate6/'retirement-evidence.json').read_bytes()==event.read_bytes()
                    assert json.loads((candidate6/'retirement-evidence-pin.json').read_bytes())['sha256']==event_pin
                    event.write_bytes(b'changed after staging');assert t.digest((candidate6/'retirement-evidence.json').read_bytes())==event_pin
                    print('RETIREMENT_ENVELOPE_ARCHIVE=PASS; independent pin, retained bytes, external mutation isolated')
                    rejects(lambda:caller.stage_repeat(t,repo,localstage,shell,accepted5,pin5,stage_env),'Next local stage already pending')
                    assert len(verification_calls)==1 and len(presentation_calls)==1
                    print('CANONICAL_STAGE_PRESENTATION_DISPATCH=PASS; exact ordinary fixture after independent parity')

                finally:
                    caller.capture=realcapture
                    for k,v in saved_ci.items():
                        if v is None:os.environ.pop(k,None)
                        else:os.environ[k]=v
                print('CANONICAL_LOCAL_STAGE_PREFLIGHT=PASS; exact prior artifact, pending and wrong pin rejection, stage dispatch, unchanged/staged paths, offline verifier dispatch (Node dispatch stub only)')
                # An interrupted child may have only the durable pre-activation
                # prefix. Independently bind the exact intended local plan and
                # verify that the prior origin still serves before reconciliation.
                main6='f'*40;plan6={'main':main6,'artifactSha256':res6['artifactSha256'],'retirementsSha256':res6['retirementsSha256'],'publicationActivationAuthority':False}
                child6=state/('repeat-'+main6+'-'+plan6['artifactSha256'][:16]);child6.mkdir(mode=0o700);t.journal(child6/'parent.json',{'acceptedCheckpointSha256':pin5,'publicationActivationAuthority':False});t.journal(child6/'plan.json',plan6)
                parent_bytes,snap6=finish.remote_recovery_inspect(t,state,site,str(site),pin5,child6.name,plan6,dump,validate);assert parent_bytes==accepted5 and snap6['interruption']=='before-release'
                # Parent public HTTP is observed, not inferred from config bytes.
                def probe_parent(*_):assert fetch('/')[1]==b'fifth';assert fetch('/protected')[0]==404
                recovery6=dict(state=state,child=child6,site=site,site_section=str(site),accepted_parent_pin=pin5,expected_journal_sha256=snap6['journalSha256'],expected_snapshot_sha256=t.digest(t.canonical_bytes(snap6)),expected_plan=plan6,dump=dump,validate=validate,rollback_probe=probe_parent)
                rejects(lambda:t.seal_rejected_repeat(**{**recovery6,'expected_snapshot_sha256':'0'*64}),'Independent recovery snapshot pin mismatch')
                result6=t.seal_rejected_repeat(**recovery6);assert result6==t.seal_rejected_repeat(**recovery6)
                local6=caller.reconcile_local_rejection(t,localstage,(child6/'rejected.json').read_bytes(),result6['rejectedCheckpointSha256'],pin5,5);assert Path(local6['nextState']).is_dir()
                # No remote directory at all is a separately recorded unstarted
                # attempt, not a fabricated activation or a deleted journal.
                plan7={**plan6,'main':'7'*40};child7=state/('repeat-'+plan7['main']+'-'+plan7['artifactSha256'][:16]);_,snap7=finish.remote_recovery_inspect(t,state,site,str(site),pin5,child7.name,plan7,dump,validate);assert snap7['interruption']=='not-started' and not child7.exists()
                result7=t.seal_rejected_repeat(**{**recovery6,'child':child7,'expected_plan':plan7,'expected_journal_sha256':{},'expected_snapshot_sha256':t.digest(t.canonical_bytes(snap7))});assert (child7/'rejected.json').is_file()
                print('INTERRUPTED_PRE_ACTIVATION_RECOVERY=PASS; partial and unstarted journal, wrong pin, real parent HTTP, durable retry state')
                chain,pending=t.read_accepted_chain(state);assert len(chain)==4 and not pending and chain[-1][1]==out5['acceptedCheckpointSha256'];assert t.inventory(release4)['index.html']['sha256']==t.digest(old_failed)
                print('REJECTED_CHILD_RECOVERY=PASS; wrong pin, failed probe, active candidate, success result, exact replay, retained failed artifact tamper, retry with new immutable identity, fourth accepted generation')
                assert all((child2/n).read_bytes()==b for n,b in second_journal.items()) and (child3/'accepted.json').is_file()
                print('GENERATION_CHAIN=PASS_3_LOCAL_AND_ORIGIN_ACCEPTED_4TH_ROLLBACK; replay, missing result, plan tamper, wrong parent/evidence/tip pins, ancestor tamper, incomplete child, orphan/fork, previous rollback drift, retained journals')
            except RuntimeError as exc:
                assert mode in expected and expected[mode] in str(exc),(mode,str(exc));assert site.read_bytes()==first_config;wait(check_first)
                assert markers==(['new','old'] if mode=='reject' else [])
            assert all((state/n).read_bytes()==b for n,b in originals.items());assert t.inventory(release1)==first_rows and t.inventory(legacy)==old_rows
            print('PASS second origin',mode)
        finally:nginx('-s','quit');time.sleep(.1)

for mode in ('pass','reject','remove','drift','pin','pending','collision','stale'):exercise(mode)
print('SECOND_ORIGIN_DISPOSABLE=PASS_8_OF_8')
