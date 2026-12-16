"""Offline fixtures, no network or production paths."""
import importlib.util,json,os,tempfile,unittest
from pathlib import Path
ROOT=Path(os.environ['WK_FORWARD_TEST_REPO']).resolve()
def load(n,p):
    spec=importlib.util.spec_from_file_location(n,p);m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
t=load('tx',ROOT/'scripts/deploy/governed-origin-transaction.py');s=load('switch',ROOT/'scripts/deploy/governed-origin-switch.py');f=load('forward',ROOT/'scripts/deploy/governed-forward-supersession.py')
class Fixture:
    def __init__(self,root):
        self.root=root;self.old=root/'old';self.new=root/'new';self.out=root/'out';self.old.mkdir();self.new.mkdir()
        self.write(self.old,'assets/old.js',b'old');self.write(self.old,'assets/shared.css',b'css');self.write(self.old,f.V1,b'old bootstrap');self.write(self.old,'index.html',b'old document');self.write(self.old,'_wk-runtime.htm',b'old shell')
        self.write(self.new,'assets/new.js',b'new');self.write(self.new,'assets/shared.css',b'css');self.write(self.new,f.V1,b'old bootstrap');self.write(self.new,f.V2,b'new bootstrap data-wk-booting')
        self.html=b'<script src="/wk-theme-bootstrap-v2.js" blocking="render"></script>';self.write(self.new,'index.html',self.html);self.write(self.new,'_wk-runtime.htm',self.html)
        self.state=root/'state';self.state.mkdir(mode=0o700);(self.state/'origin.lock').touch(mode=0o600);self.original=root/'original';self.original.mkdir(mode=0o700)
        self.site=root/'site.conf';self.before=('root '+str(self.old)+';\n').encode();self.after=('root '+str(self.out)+';\n').encode();self.site.write_bytes(self.before);self.active=self.before;self.reloads=0
        for n in f.JOURNALS:(self.original/n).write_bytes(self.before if n=='candidate.conf' else n.encode())
        self.pins={n:f.sha((self.original/n).read_bytes()) for n in f.JOURNALS};self.pub={'sourceEpoch':'e','manifestSha256':'m','routes':[],'retired':[],'surfaces':{},'publicationActivationAuthority':False}
    def write(self,root,n,b):p=root/n;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(b)
    def materialize(self):self.oldrows=t.inventory(self.old);self.rows=f.materialize_continuity(t,self.old,self.new,self.out,self.oldrows,t.inventory(self.new))
    def plan(self,other=None):return f.plan_forward(logical_parent='a'*64,physical_main='b'*40,physical_artifact='c'*64,physical_rows=self.oldrows,origin_review_pin='d'*64,journal_pins=self.pins,failed_receipt_pin='e'*64,successor_main='f'*40,successor_rows=self.rows,successor_artifact=t.tree_seal(self.rows),prior_publication=self.pub,next_publication=other or self.pub)
    def dump(self):return ('# configuration file '+str(self.site)+':\n').encode()+self.site.read_bytes()+b'\n# configuration file /else:\nother\n'
    def reload(self):self.reloads+=1;self.active=self.site.read_bytes()
    def run(self,probe=None,approval=None):
        p=self.plan();pin=f.sha(f.canonical(p));a=f.canonical({'format':1,'decision':'forward-supersede','planSha256':pin,'publicationActivationAuthority':False}) if approval is None else approval
        return f.simulate_switch(t,s,state=self.state,site=self.site,site_section=str(self.site),plan=p,plan_pin=pin,approval=a,approval_pin=f.sha(a),before=self.before,after=self.after,original_journal=self.original,physical_root=self.old,physical_rows=self.oldrows,successor_root=self.out,successor_rows=self.rows,dump=self.dump,validate=lambda:None,reload=self.reload,probe_new=probe or (lambda:None),probe_old=lambda:self.assert_old())
    def assert_old(self):assert self.active==self.before
class Tests(unittest.TestCase):
    def setUp(self):self.tmp=tempfile.TemporaryDirectory();self.x=Fixture(Path(self.tmp.name).resolve())
    def tearDown(self):self.tmp.cleanup()
    def test_asset_continuity(self):
        x=self.x;x.materialize();self.assertEqual(x.rows['assets/old.js'],x.oldrows['assets/old.js']);self.assertEqual((x.out/f.V1).read_bytes(),b'old bootstrap');self.assertEqual((x.out/f.V2).read_bytes(),b'new bootstrap data-wk-booting');self.assertEqual(t.inventory(x.old),x.oldrows)
    def test_collision(self):
        x=self.x;x.write(x.new,'assets/shared.css',b'bad');self.assertRaisesRegex(RuntimeError,'byte conflict',x.materialize)
    def test_runtime_collision(self):
        x=self.x;x.write(x.new,f.V1,b'new');self.assertRaisesRegex(RuntimeError,'byte conflict',x.materialize)
    def test_old_document(self):
        x=self.x;x.write(x.new,'releases/index.html',b'<script src="/wk-theme-bootstrap-v1.js">');self.assertRaisesRegex(RuntimeError,'Old bootstrap',x.materialize)
    def test_bootstrap_versioning(self):
        a,b,c=f.version_bootstrap(b'<script src="/wk-theme-bootstrap-v1.js" blocking="render"></script>',b'data-wk-booting',b'old');self.assertIn(b'v2.js',a);self.assertEqual(b,b'old');self.assertEqual(c,b'data-wk-booting')
    def test_success_keeps_logical_parent_and_journals(self):
        x=self.x;x.materialize();r=x.run();self.assertEqual(r['logicalAcceptedParent'],'a'*64);self.assertEqual(r['productAcceptance'],'PENDING');self.assertEqual(x.active,x.after);self.assertEqual(x.pins,{n:f.sha((x.original/n).read_bytes()) for n in f.JOURNALS});self.assertFalse((x.state/'accepted.json').exists())
    def test_failed_probe_restores_physical_preimage(self):
        x=self.x;x.materialize()
        def bad():raise RuntimeError('probe failure')
        self.assertRaisesRegex(RuntimeError,'REJECTED',lambda:x.run(bad));self.assertEqual(x.active,x.before);self.assertTrue((x.state/'intent.json').exists());self.assertFalse((x.state/'result.json').exists());self.assertRaisesRegex(RuntimeError,'Unresolved',x.run)
    def test_no_blind_retry(self):
        x=self.x;x.materialize();(x.state/'intent.json').write_text('{}');self.assertRaisesRegex(RuntimeError,'Unresolved',x.run);self.assertEqual(x.reloads,0)
    def test_journal_drift(self):
        x=self.x;x.materialize();(x.original/'result.json').write_text('changed');self.assertRaisesRegex(RuntimeError,'journal drift',x.run);self.assertEqual(x.reloads,0)
    def test_successor_drift(self):
        x=self.x;x.materialize();(x.out/'index.html').write_text('changed');self.assertRaisesRegex(RuntimeError,'artifact drift',x.run)
    def test_no_approval(self):
        x=self.x;x.materialize();self.assertRaisesRegex(RuntimeError,'approval',lambda:x.run(approval=b'{}'));self.assertEqual(x.reloads,0)
    def test_publication_change(self):
        x=self.x;x.materialize();self.assertRaisesRegex(RuntimeError,'code-only',lambda:x.plan({**x.pub,'sourceEpoch':'new'}))
    def test_gate(self):
        x=self.x;x.materialize();p=x.plan();r=x.run();ident={'main':p['successor']['main'],'artifactSha256':p['successor']['artifactSha256'],'freshContexts':True,'unmocked':True,'productionWrites':False};samples=[dict(width=w,iteration=i,firstCardMs=2000,failure=None,errors=[],initialCards=30,initialRegistry=0,initialRpc=1,firstRpcStatus=200,fullRpcCount=1,fullRpcStatus=200,fullAfterFirstPaint=True,fullCatalogueReady=True,canonicalParity=True,startupPassed=True,functionalPassed=True) for w in [390,1440] for i in [1,2,3]];self.assertEqual(f.strict_successor_gate(samples,plan=p,observed=r,identity=ident)['canonicalFinish'],'NOT_AUTHORIZED');samples[0]['firstCardMs']=2001;self.assertRaisesRegex(RuntimeError,'gate HOLD',lambda:f.strict_successor_gate(samples,plan=p,observed=r,identity=ident))
    def test_reverse_client_compatibility_hold(self):
        x=self.x;x.materialize();p=x.plan();self.assertFalse(p['reverseClientCompatibility']['compatible']);self.assertIn('assets/new.js',p['reverseClientCompatibility']['missing']);self.assertIn(f.V2,p['reverseClientCompatibility']['missing'])
    def test_exact_review_binding(self):
        x=self.x;parent={'assets/shared.css':f.row(b'css')};child=t.inventory(x.old);union=f.union_assets(child,parent);artifact=t.tree_seal(child);logical='a'*64;main='b'*40
        origin={'artifactSha256':artifact,'status':'verified','nginxHealthy':True,'journalRetained':True,'releaseRowsSha256':f.row_pin(union),'rollbackRowsSha256':f.row_pin(parent)}
        post=f.canonical({'parentCheckpointSha256':logical,'candidateArtifactSha256':artifact,'origin':origin,'main':main})
        review={'format':1,'kind':'gen12-origin-read-only-review','productionWrites':False,'publicationActivationAuthority':False,'parentSha256':logical,'parentGeneration':11,'origin':origin,'journalSha256':x.pins,'child':'repeat-'+main+'-'+artifact[:16],'missingChildAssets':{'assets/old.js':child['assets/old.js']},'changedNonAssetRuntime':{f.V1:{'child':child[f.V1],'parent':None}},'differingSharedAssets':{},'parentAssetCount':1,'childAssetCount':2}
        raw=f.canonical(review);_,actual=f.verify_origin_review(raw,f.sha(raw),post,f.sha(post),child,parent,x.pins,logical,artifact);self.assertEqual(actual,union)
        self.assertRaisesRegex(RuntimeError,'pin mismatch',lambda:f.verify_origin_review(raw,b'0'*64,post,f.sha(post),child,parent,x.pins,logical,artifact))
    def test_missing_cohort(self):
        x=self.x;x.materialize();p=x.plan();r=x.run();ident={'main':p['successor']['main'],'artifactSha256':p['successor']['artifactSha256'],'freshContexts':True,'unmocked':True,'productionWrites':False};self.assertRaisesRegex(RuntimeError,'Incomplete',lambda:f.strict_successor_gate([],plan=p,observed=r,identity=ident))
if __name__=='__main__':unittest.main(verbosity=2)
