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
