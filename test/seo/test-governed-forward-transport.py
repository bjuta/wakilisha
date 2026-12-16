"""New staging/worker/protocol/interruption cases only; no live calls."""
import datetime as dt, importlib.util, json, os, signal, tempfile, unittest, threading
from pathlib import Path
from unittest.mock import patch
ROOT=Path(os.environ['WK_FORWARD_TEST_REPO']).resolve()
def load(name,p):
    spec=importlib.util.spec_from_file_location(name,p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
base=load('fixture',ROOT/'test/seo/test-governed-forward-integration.py');t,s,c=base.t,base.s,base.c
a=load('transport',ROOT/'scripts/deploy/governed-forward-transport.py')
class Cases(unittest.TestCase):
    def setUp(self):self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name).resolve();self.f=base.Fixture(self.root);self.w=0
    def tearDown(self):self.tmp.cleanup()
    def workers(self):return {'master':'boot:1:1','workers':[str(self.w)+':1'],'closing':[]}
    def reload(self):self.f.reload();self.w+=1
    def drained(self,old,snapshot):return a.drain_workers(old,snapshot,timeout=1,sleep=lambda _:None)
    def run_switch(self,switch=None,**kw):
        f=self.f;sw=a.DrainedSwitch(t,switch or s,f.child,f.ip,'9'*64,f.deadline,self.workers,self.drained)
        return t.activate_forward_repeat(sw,**{**dict(state=f.state,site=f.site,site_section=str(f.site),child=f.child,intent=f.intent,approval_bytes=f.approval,approval_pin=t.digest(f.approval),candidate_rows=f.nrows,receipt_bytes=f.receipt,result_bytes=f.result,dump=f.dump,validate=lambda:None,reload=self.reload,probe_original=lambda:f.assert_active(f.physconf),probe_bridge=lambda:f.assert_active(f.bridgeconf),probe_successor=lambda:f.assert_active(f.newconf),fresh=lambda:None),**kw})
    def inspect(self,serving='successor'):
        f=self.f;return a.inspect_recovery(t,state=f.state,site=f.site,child=f.child,intent=f.intent,intent_pin=f.ip,parent_pin=f.pin,candidate_rows=f.nrows,receipt_bytes=f.receipt,result_bytes=f.result,dump=f.dump,validate=lambda:None,serving_probe=lambda *args:serving,snapshot=self.workers)
    def test_worker_drain(self):
        old=self.workers();self.w=1;self.assertEqual(self.drained(old,self.workers),self.workers())
    def test_worker_old_stays(self):
        tick=iter([0,.2,.4,.6,.8,1.1,1.2]);old=self.workers()
        with self.assertRaisesRegex(RuntimeError,'drain'):a.drain_workers(old,self.workers,timeout=1,clock=lambda:next(tick),sleep=lambda _:None)
    def test_worker_master_drift(self):
        with self.assertRaisesRegex(RuntimeError,'master'):a.drain_workers(self.workers(),lambda:{**self.workers(),'master':'other'},timeout=1)
    def test_worker_closing_not_clear(self):
        old=self.workers();self.w=1;tick=iter([0,.2,.4,.6,.8,1.1,1.2]);x={**self.workers(),'closing':['0:1']}
        with self.assertRaisesRegex(RuntimeError,'drain'):a.drain_workers(old,lambda:x,timeout=1,clock=lambda:next(tick),sleep=lambda _:None)
    def test_exact_shell(self):
        p=self.root/'shell';p.mkdir();(p/'index.html').write_bytes(b'raw');seal=t.tree_seal(t.inventory(p));b={'freshBuildSha256':seal,'restoredArtifactSha256':'b'*64};v={**b,'retainedBuild':True,'productionWrites':False};self.assertEqual(a.exact_shell(t,p,b,v),t.inventory(p));q=a.recover_shell(t,candidates=[p],dest=self.root/'copied-shell',build=b,compat=v);self.assertEqual(t.inventory(q),t.inventory(p))
    def test_rendered_shell_rejected(self):
        p=self.f.newraw;seal=t.tree_seal(t.inventory(p));b={'freshBuildSha256':seal,'restoredArtifactSha256':seal};v={**b,'retainedBuild':True,'productionWrites':False}
        with self.assertRaisesRegex(RuntimeError,'not a fresh shell'):a.exact_shell(t,p,b,v)
    def test_missing_shell_no_generation(self):
        b={'freshBuildSha256':'a'*64,'restoredArtifactSha256':'b'*64};v={**b,'retainedBuild':True,'productionWrites':False}
        with self.assertRaisesRegex(RuntimeError,'not authorized'):a.recover_shell(t,candidates=[],dest=self.root/'missing',build=b,compat=v)
    def test_materialize_exact_and_no_overwrite(self):
        f=self.f;p=self.root/'immutable';a.materialize(t,p,f.nrows,f.newraw);self.assertEqual(t.inventory(p),f.nrows)
        try:
            with self.assertRaisesRegex(RuntimeError,'Existing'):a.materialize(t,p,f.nrows,f.newraw)
        finally:
            for d in [p,*[q for q in p.rglob('*') if q.is_dir()]]:d.chmod(0o700)
    def test_materialize_private_rename_and_final_modes(self):
        import stat
        f=self.f;p=self.root/'darwin-root';rename=os.rename;seen=[]
        def darwin(src,dst):
            mode=stat.S_IMODE(Path(src).stat().st_mode);seen.append(mode)
            if not mode&0o200:raise PermissionError('Darwin-style directory rename requires owner write')
            self.assertEqual(mode,0o700);return rename(src,dst)
        try:
            with patch.object(a.os,'rename',side_effect=darwin):a.materialize(t,p,f.nrows,f.newraw)
            self.assertEqual(seen,[0o700]);self.assertEqual(t.inventory(p),f.nrows)
            for q in [p,*p.rglob('*')]:self.assertEqual(stat.S_IMODE(q.stat().st_mode),0o555 if q.is_dir() else 0o444)
        finally:
            if p.exists():
                for d in [p,*[q for q in p.rglob('*') if q.is_dir()]]:d.chmod(0o700)
    def test_materialize_interrupted_seal_fences_retry(self):
        import stat
        f=self.f;p=self.root/'interrupted-root';chmod=os.fchmod
        def interrupt(fd,mode):
            if mode==0o555:raise OSError('simulated failure after rename')
            return chmod(fd,mode)
        try:
            with patch.object(a.os,'fchmod',side_effect=interrupt):
                with self.assertRaisesRegex(OSError,'after rename'):a.materialize(t,p,f.nrows,f.newraw)
            self.assertTrue(p.is_dir());self.assertEqual(stat.S_IMODE(p.stat().st_mode),0o700)
            with self.assertRaisesRegex(RuntimeError,'Existing'):a.materialize(t,p,f.nrows,f.newraw)
        finally:
            if p.exists():
                for d in [p,*[q for q in p.rglob('*') if q.is_dir()]]:d.chmod(0o700)
    def stage_fixture(self,changed=False):
        from types import SimpleNamespace
        import shutil
        f=self.f;shell=self.root/'shell';shell.mkdir();(shell/'index.html').write_bytes(b'raw');seal=t.tree_seal(t.inventory(shell));b={'freshBuildSha256':seal,'restoredArtifactSha256':f.na};v={**b,'retainedBuild':True,'productionWrites':False,'reverseFixtureRowsSha256':t.forward_rows_pin(f.brows)}
        # Existing fixture already has a prospective stage; remove that private
        # synthetic state only. Stage callback simulates the existing JS output.
        shutil.rmtree(f.newstage)
        def stage(*args,**kw):
            scratch=kw['forward_state'];cand,_,_=f.make_local(scratch,f.newraw,f.na,f.main)
            if changed:
                (cand/'dist/assets/successor.js').write_bytes(b'changed');r=json.loads((cand/'result.json').read_bytes());r['artifactSha256']=t.tree_seal(t.inventory(cand/'dist'));(cand/'result.json').write_bytes(t.canonical_bytes(r));p=json.loads((scratch/'pending.json').read_bytes());p['resultPin']=t.digest((cand/'result.json').read_bytes());(scratch/'pending.json').write_bytes(t.canonical_bytes(p))
            return {'status':'staged','candidate':str(cand)}
        caller=SimpleNamespace(local_attempt=c.local_attempt,forward_original_local=c.forward_original_local,forward_local_path=c.forward_local_path,stage_repeat=stage)
        with patch.dict(os.environ,{'CI':'','GITHUB_ACTIONS':''}):return a.stage_forward(caller,t,repo=self.root,stage=f.local,accepted_bytes=f.parentbytes,parent_pin=f.pin,original_binding=f.binding,shell=shell,build=b,compat=v,env={},main=f.main,retained_rows=f.nrows,physical_rows=f.physicalrows)
    def test_fresh_stage_preserves_original(self):
        f=self.f;before=(f.orig_stage/'pending.json').read_bytes();current,candidate,rows,bridge,successor=self.stage_fixture();self.assertEqual(rows,f.nrows);self.assertEqual(bridge,f.brows);self.assertEqual(successor,f.srows);self.assertEqual((f.orig_stage/'pending.json').read_bytes(),before);self.assertEqual(json.loads((current/'pending.json').read_bytes())['candidate'],str(candidate));a.bind_stage(t,current,f.intent,f.ip,2);self.assertEqual(json.loads((current/'parent.json').read_bytes())['forwardIntentSha256'],f.ip)
    def test_fresh_stage_rejects_changed_runtime(self):
        with self.assertRaisesRegex(RuntimeError,'changes retained runtime'):self.stage_fixture(changed=True)
    def test_phase_torn(self):
        p=self.root/'phase';p.mkdir();x=a.Phases(t,p,'1'*64);x.add('start');(p/'phase-002.json').write_bytes(b'{')
        with self.assertRaises((ValueError,RuntimeError)):x.records()
    def test_phase_chain_tamper(self):
        p=self.root/'phase';p.mkdir();x=a.Phases(t,p,'1'*64);x.add('first');x.add('second');q=p/'phase-001.json';d=json.loads(q.read_bytes());d['event']='other';q.write_bytes(a.raw(d))
        with self.assertRaisesRegex(RuntimeError,'Phase chain'):x.records()
    def test_two_drains_precede_successor(self):
        self.run_switch();ev=[x['event'] for x in a.Phases(t,self.f.child,self.f.ip).records()];self.assertLess(ev.index('bridge-reload-drained'),ev.index('bridge-probe-passed'));self.assertLess(ev.index('bridge-probe-passed'),ev.index('successor-switch-intent'));self.assertLess(ev.index('successor-reload-drained'),ev.index('successor-probe-passed'));self.assertEqual(self.inspect()['decision'],'OBSERVE_ONLY')
    def test_bridge_worker_drift_blocks_successor(self):
        f=self.f;calls=0
        def bridge():
            nonlocal calls
            f.assert_active(f.bridgeconf);calls+=1
            if calls==2:self.w+=1
        with self.assertRaisesRegex(RuntimeError,'Bridge worker cohort changed'):self.run_switch(probe_bridge=bridge)
        self.assertEqual(f.site.read_bytes(),f.bridgeconf)
        self.assertFalse(any(x['event']=='successor-switch-intent' for x in a.Phases(t,f.child,f.ip).records()))
    def test_lost_activation_response_proof(self):
        self.run_switch();f=self.f;value=self.inspect()['activationProof'];q=next(x for x in a.Phases(t,f.child,f.ip).records() if x['event']=='successor-probe-passed');self.assertEqual(value,{'intentSha256':f.ip,'activationSourceSha256':'9'*64,'recordedActivationAt':q['at'],'phaseSha256':a.sha(a.raw(q))})
    def test_probe_disconnect_restores_bridge(self):
        with self.assertRaisesRegex(RuntimeError,'ROLLBACK_VERIFIED'):self.run_switch(probe_successor=lambda:(_ for _ in ()).throw(RuntimeError('disconnect')))
        self.assertEqual(self.f.site.read_bytes(),self.f.bridgeconf);self.assertEqual(self.inspect('bridge')['decision'],'HOLD_BRIDGE_RETAINED')
    def test_killed_between_config_and_reload(self):
        class Kill:
            def activate(self,site,candidate,expected,*args):s.replace_regular(site,candidate,expected);os.kill(os.getpid(),signal.SIGKILL)
        pid=os.fork()
        if pid==0:
            try:self.run_switch(switch=Kill())
            finally:os._exit(97)
        _,status=os.waitpid(pid,0);self.assertTrue(os.WIFSIGNALED(status));self.assertEqual(os.WTERMSIG(status),signal.SIGKILL);self.assertEqual(self.f.site.read_bytes(),self.f.bridgeconf);self.assertEqual(self.inspect('original')['decision'],'HOLD_DISK_WORKER_MISMATCH')
    def test_lost_result_reconciliation(self):
        self.run_switch();f=self.f;(f.child/'result.json').unlink() # simulate crash before result publication
        snap=self.inspect();self.assertEqual(snap['decision'],'RECONCILE_RESULT_ONLY');sp=a.sha(a.raw(snap));approval=a.raw({'format':1,'kind':'forward-recovery-approval','decision':'reconcile-result-only','inspectionSha256':sp,**a.FALSE});q=a.recover_result(t,state=f.state,site=f.site,child=f.child,intent=f.intent,intent_pin=f.ip,parent_pin=f.pin,candidate_rows=f.nrows,receipt_bytes=f.receipt,result_bytes=f.result,inspection=snap,inspection_pin=sp,approval=approval,approval_pin=a.sha(approval),activation_source_pin='9'*64,dump=f.dump,validate=lambda:None,probe_successor=lambda:f.assert_active(f.newconf),snapshot=self.workers);self.assertEqual(q,next(x['at'] for x in a.Phases(t,f.child,f.ip).records() if x['event']=='successor-probe-passed'));self.assertEqual(self.inspect()['decision'],'OBSERVE_ONLY')
    def test_no_historical_proof(self):
        self.run_switch();f=self.f;(f.child/'result.json').unlink();ps=sorted(f.child.glob('phase-*.json'));ps[-1].unlink();snap=self.inspect();self.assertEqual(snap['decision'],'REVIEW_BRIDGE_RECOVERY')
    def test_explicit_bridge_recovery(self):
        self.run_switch();f=self.f;(f.child/'result.json').unlink();sorted(f.child.glob('phase-*.json'))[-1].unlink();snap=self.inspect();sp=a.sha(a.raw(snap));approval=a.raw({'format':1,'kind':'forward-recovery-approval','decision':'restore-compatible-bridge','inspectionSha256':sp,**a.FALSE});out=a.recover_bridge(t,s,state=f.state,site=f.site,child=f.child,intent=f.intent,intent_pin=f.ip,parent_pin=f.pin,candidate_rows=f.nrows,receipt_bytes=f.receipt,result_bytes=f.result,inspection=snap,inspection_pin=sp,approval=approval,approval_pin=a.sha(approval),dump=f.dump,validate=lambda:None,reload=self.reload,probe_bridge=lambda:f.assert_active(f.bridgeconf),probe_successor=lambda:f.assert_active(f.newconf),snapshot=self.workers,drain=self.drained);self.assertEqual(out['status'],'bridge-restored-pending-review');self.assertEqual(f.site.read_bytes(),f.bridgeconf);self.assertEqual(self.inspect('bridge')['decision'],'HOLD_BRIDGE_RETAINED')
    def test_expired_source(self):
        f=self.f;r=json.loads(f.receipt);q=json.loads((f.candidate/'capture.json').read_bytes());now=dt.datetime.now(dt.timezone.utc);r['capturedAt']=(now-dt.timedelta(minutes=10)).isoformat();r['sourceEvidenceValidUntil']=(now-dt.timedelta(minutes=1)).isoformat();q['second']['capturedAt']=r['capturedAt'];q['validUntil']=r['sourceEvidenceValidUntil']
        from types import SimpleNamespace
        with self.assertRaisesRegex(RuntimeError,'expired'):a.activation_source(SimpleNamespace(parity=lambda *_:None),t,a.raw(r),a.raw(q),a.raw(q))
    def test_mixed_workers_hold(self):self.assertEqual(a.classify('successor','mixed',[],False,False),'HOLD_DISK_WORKER_MISMATCH')
    def test_lost_finish_reply(self):self.assertEqual(a.classify('successor','successor',[],True,True),'REPLAY_ACCEPTED')
    def test_protocol_probe_roundtrip(self):
        r1,w1=os.pipe();r2,w2=os.pipe();nonce='a'*32
        with os.fdopen(r1,'rb',buffering=0) as ri,os.fdopen(w1,'wb',buffering=0) as wo,os.fdopen(r2,'rb',buffering=0) as rr,os.fdopen(w2,'wb',buffering=0) as ww:
            errors=[]
            def remote():
                try:f=a.RemoteFrames(a.Frames(ri,ww,2));self.assertEqual(f.request,{'mode':'fixture'});self.assertEqual(f.probe('bridge'),'verified');f.result({'ok':True})
                except BaseException as e:errors.append(e)
            th=threading.Thread(target=remote);th.start();self.assertEqual(a.exchange(a.Frames(rr,wo,2),{'mode':'fixture'},lambda *_:'verified',nonce),{'ok':True});th.join(3);self.assertFalse(th.is_alive());self.assertFalse(errors)
    def test_protocol_stale_nonce(self):
        class Fake:
            def send(self,x):pass
            def recv(self):return {'nonce':'wrong','sequence':1,'kind':'result','payload':{}}
        with self.assertRaisesRegex(RuntimeError,'Stale'):a.exchange(Fake(),{},lambda *_:None,'a'*32)
    def test_protocol_eof(self):
        r,w=os.pipe();os.close(w)
        with os.fdopen(r,'rb',buffering=0) as p:
            with self.assertRaisesRegex(RuntimeError,'disconnected'):a.Frames(p,None,1).recv()
if __name__=='__main__':unittest.main(verbosity=2)
