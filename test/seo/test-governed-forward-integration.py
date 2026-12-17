"""New integration cases only. Disposable filesystem; no real server or SSH."""
import base64,datetime as dt,importlib.util,json,os,shutil,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
ROOT=Path(os.environ['WK_FORWARD_TEST_REPO']).resolve()
def load(n):
    spec=importlib.util.spec_from_file_location(n,ROOT/'scripts/deploy'/(n+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
t=load('governed-origin-transaction');s=load('governed-origin-switch');c=load('governed-production-frontend');finish=load('governed-repeat-finish')
enc=lambda b:base64.b64encode(b).decode('ascii')
raw=t.canonical_bytes;sha=t.digest;rp=t.forward_rows_pin
FALSE={'publicationActivationAuthority':False}
class Fixture:
    def __init__(self,root):
        self.root=root;self.state=root/'origin';self.state.mkdir(mode=0o700);(self.state/'origin.lock').touch(mode=0o600)
        self.local=root/'local';self.local.mkdir(mode=0o700);(self.local/'local-generation.lock').touch(mode=0o600);self.gens=self.local/'generations';self.gens.mkdir(mode=0o700)
        (root/'legacy').mkdir();self.site=root/'site.conf';self.oldmain='a'*40;self.physmain='b'*40;self.main='c'*40
        self.parentroot=root/'accepted';self.parentroot.mkdir();self.physraw=root/'physical-raw';self.physraw.mkdir();self.newraw=root/'successor-raw';self.newraw.mkdir()
        self.manifest=b'{}';self.retirement=b'# retired\n';self.epoch='e'*64
        self.now=dt.datetime.now(dt.timezone.utc);self.stage=(self.now-dt.timedelta(minutes=2)).isoformat();self.activate=(self.now-dt.timedelta(minutes=1)).isoformat();self.observed=(self.now-dt.timedelta(seconds=45)).isoformat();self.end=(self.now-dt.timedelta(seconds=5)).isoformat();self.deadline=(self.now+dt.timedelta(minutes=5)).isoformat();self.prev_observed=(self.now-dt.timedelta(days=1)).isoformat()
        for d,names in [(self.parentroot,{'assets/accepted.js':b'a','assets/common.css':b'c','index.html':b'accepted','wk-theme-bootstrap-v1.js':b'v1'}),(self.physraw,{'assets/physical.js':b'p','assets/common.css':b'c','index.html':b'physical','wk-theme-bootstrap-v1.js':b'v1'}),(self.newraw,{'assets/successor.js':b'n','assets/common.css':b'c','index.html':b'successor','wk-theme-bootstrap-v1.js':b'v1','wk-theme-bootstrap-v2.js':b'v2'})]:
            for name,b in {**names,'seo-metadata-manifest.json':self.manifest,'governed-seo-inventory.json':b'{}','sitemap.xml':b'sitemap','sitemap.html':b'sitemap','public-magazine-fallback.json':raw({'stories':[1],'generatedAt':'x'})}.items():self.write(d/name,b)
        self.parentrows=t.inventory(self.parentroot);self.prows=t.inventory(self.physraw);self.nrows=t.inventory(self.newraw);self.pa=t.tree_seal(self.prows);self.na=t.tree_seal(self.nrows)
        self.physical=root/('governed-'+self.physmain+'-'+self.pa[:16]);shutil.copytree(self.physraw,self.physical);self.write(self.physical/'assets/accepted.js',b'a');self.physicalrows=t.inventory(self.physical)
        self.bridge=root/('forward-rollback-'+self.main+'-'+self.na[:16]);self.successor=root/('governed-'+self.main+'-'+self.na[:16]);self.brows,self.srows=t.forward_pair(self.physicalrows,self.nrows)
        self.copy_rows(self.bridge,self.brows,self.physical,self.newraw);self.copy_rows(self.successor,self.srows,self.newraw,self.physical)
        self.oldconf=self.conf(self.parentroot);self.physconf=self.conf(self.physical);self.bridgeconf=self.conf(self.bridge);self.newconf=self.conf(self.successor);self.site.write_bytes(self.physconf);self.active=self.physconf;self.reloads=0
        self.pub={'format':1,'origin':'https://wakilisha.africa','complete':True,'sourceEpoch':self.epoch,'manifestSha256':sha(self.manifest),'routes':[],'retired':[],'surfaces':{},**FALSE}
        self.prior_receipt=raw({**self.pub,'capturedAt':self.stage,'sourceEvidenceValidUntil':self.deadline})
        self.prior_local=self.local/'candidate-prior';self.prior_local.mkdir(mode=0o700);shutil.copytree(self.parentroot,self.prior_local/'dist');self.write(self.prior_local/'candidate-receipt.json',self.prior_receipt)
        # Genuine canonical genesis envelope, with all original journal bindings.
        j={n:raw({'prior':n}) for n in ('before.conf','candidate.conf','pending.json','result.json')}
        for n,b in j.items():self.write(self.state/n,b)
        records={'candidateReceipt':enc(self.prior_receipt),'stageResult':enc(b'{}'),'operatorEvidence':enc(b'{}'),'localPending':enc(raw({'candidate':str(self.prior_local)}))}
        cp={'main':self.oldmain,'artifactSha256':t.tree_seal(self.parentrows),'receiptSha256':sha(self.prior_receipt),'stageResultSha256':sha(b'{}'),'acceptanceEvidenceSha256':sha(b'{}'),'activeRoot':str(self.parentroot),'activeRowsSha256':rp(self.parentrows),'activeConfigSha256':sha(self.oldconf),'rollbackRoot':str(root/'legacy'),'rollbackRowsSha256':rp({}),'rollbackConfigSha256':'d'*64,'sourceEpoch':self.epoch,'journalsRetained':True,'journalSha256':{n:sha(b) for n,b in j.items()}}
        self.parent={'format':1,'kind':'wakilisha-accepted-first-adoption','checkpoint':cp,'activeNginxDumpSha256':sha(self.dump_for(self.oldconf)),'records':records,'journalRecords':{n:enc(b) for n,b in j.items()},'candidateRows':self.parentrows,'rollbackRows':{},**FALSE};self.parentbytes=raw(self.parent);self.pin=sha(self.parentbytes);self.write(self.state/'accepted-first-adoption.json',self.parentbytes)
        self.original=self.state/('repeat-'+self.physmain+'-'+self.pa[:16]);self.original.mkdir(mode=0o700)
        self.orig_stage=self.gens/self.pin;self.orig_stage.mkdir(mode=0o700);self.write(self.orig_stage/'parent.json',raw({'acceptedCheckpointSha256':self.pin,'generation':2,**FALSE}))
        self.original_local,self.orec,self.ores=self.make_local(self.orig_stage,self.physraw,self.pa,self.physmain)
        j={'parent.json':raw({'acceptedCheckpointSha256':self.pin,**FALSE}),'plan.json':raw({'main':self.physmain,'artifactSha256':self.pa,'retirementsSha256':sha(self.retirement),**FALSE}),'before.conf':self.oldconf,'candidate.conf':self.physconf,'pending.json':raw({'format':1,'site':str(self.site),'oldRoot':str(self.parentroot),'release':str(self.physical),'beforeSha256':sha(self.oldconf),'candidateSha256':sha(self.physconf),'candidateArtifactSha256':self.pa,'nginxDumpSha256':self.parent['activeNginxDumpSha256'],**FALSE}),'result.json':raw({'result':'origin-probe-passed','configSha256':sha(self.physconf),'release':str(self.physical),'retainedAssets':1,**FALSE})}
        for n,b in j.items():self.write(self.original/n,b)
        self.jp={n:sha(b) for n,b in j.items()};self.origin={'status':'verified','nginxHealthy':True,'journalRetained':True,'artifactSha256':self.pa,'releaseRowsSha256':rp(self.physicalrows),'rollbackRowsSha256':rp(self.parentrows),'release':str(self.physical),'beforeSha256':sha(self.oldconf),'configSha256':sha(self.physconf),'retainedAssets':1}
        post={**self.pub,'main':self.physmain,'parentCheckpointSha256':self.pin,'parentReceiptSha256':cp['receiptSha256'],'candidateArtifactSha256':self.pa,'candidateReceiptSha256':sha(self.orec),'candidateResultSha256':sha(self.ores),'activationRecordSha256':sha((self.original_local/'activation-record.json').read_bytes()),'recordedActivationAt':self.prev_observed,'observedAt':self.prev_observed,'origin':self.origin,'workloadApprovalRequired':True,'directAndPublicPublicationProbes':'passed'}
        pb=raw(post);pp=sha(pb);self.write(self.original_local/('postflight-'+pp+'.json'),pb)
        self.binding=self.local_binding(self.original_local,pp)
        review={'format':1,'kind':'gen12-origin-read-only-review','productionWrites':False,'parentSha256':self.pin,'parentGeneration':1,'child':self.original.name,'journalSha256':self.jp,'origin':self.origin,**FALSE}
        perf=raw([dict(width=w,iteration=i,firstCardMs=3000,failure=None,errors=[],initialCards=30,initialRpc=1,initialRegistry=0,rpc=[{'status':200}]) for w in (390,1440) for i in (1,2,3)])
        fail=raw({'main':self.physmain,'artifactSha256':self.pa,'parent':self.pin,'postflightSha256':pp,'performanceSha256':sha(perf),'productionWrites':False,'finish':False,'statuses':{'performance':1,'startup':0},'startedAt':self.prev_observed,'endedAt':self.stage,'networkMode':'fresh Chromium contexts; mutation guard; no mocked or substituted responses; routing disables browser cache'})
        compat=raw({'productionWrites':False,'retainedBuild':True,'rebuild':False,'servingRowsSha256':rp(self.physicalrows),'localStaticHttpOld':3,'localStaticHttpNew':3,'integrityChecks':{'all':True},'restoredArtifactSha256':self.na,'reverseFixtureRowsSha256':rp(self.brows),'successorFixtureRowsSha256':rp(self.srows),**FALSE})
        self.ev=dict(origin=raw(review),postflight=pb,failure=fail,performance=perf,compatibility=compat);self.pins={k:sha(v) for k,v in self.ev.items()}
        self.child=self.state/('repeat-'+self.main+'-'+self.na[:16]);self.newstage=c.forward_local_path(self.gens,self.main,self.na);self.newstage.mkdir(mode=0o700);self.candidate,self.receipt,self.result=self.make_local(self.newstage,self.newraw,self.na,self.main)
        self.intent=self.plan();self.ip=sha(raw(self.intent));self.approval=raw({'format':1,'kind':'wakilisha-forward-approval','decision':'forward-supersede','intentSha256':self.ip,**FALSE});self.write(self.newstage/'parent.json',raw({'acceptedCheckpointSha256':self.pin,'generation':2,'forwardIntentSha256':self.ip,**FALSE}))
    def write(self,p,b):p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(b)
    def copy_rows(self,dest,rows,*sources):
        dest.mkdir()
        for n,v in rows.items():
            b=next((x/n).read_bytes() for x in sources if (x/n).is_file() and sha((x/n).read_bytes())==v['sha256']);self.write(dest/n,b)
    def conf(self,p):return ('server {\n    root '+str(p)+';\n}\n').encode()
    def dump_for(self,conf):return ('# configuration file '+str(self.site)+':\n').encode()+conf+b'\n# configuration file /else:\nunchanged\n'
    def dump(self):return self.dump_for(self.site.read_bytes())
    def reload(self):self.reloads+=1;self.active=self.site.read_bytes()
    def make_local(self,state,dist,artifact,main):
        cand=state/'candidate-fixture';cand.mkdir(mode=0o700);shutil.copytree(dist,cand/'dist');r=raw({**self.pub,'capturedAt':self.stage,'sourceEvidenceValidUntil':self.deadline});s=raw({'result':'staged','codeOnlyReuse':True,'artifactSha256':artifact,'sourceEpoch':self.epoch,'receiptPin':sha(r),'retirementsSha256':sha(self.retirement),**FALSE});self.write(cand/'candidate-receipt.json',r);self.write(cand/'result.json',s);self.write(cand/'retirements.conf',self.retirement)
        self.write(state/'pending.json',raw({'candidate':str(cand),'resultPin':sha(s),'sourceEpoch':self.epoch,'validUntil':self.deadline}))
        capture={'kind':'wakilisha-governed-public-projection','first':{'sourceEpoch':self.epoch},'second':{'sourceEpoch':self.epoch,'capturedAt':self.stage},'validUntil':self.deadline,'metadataSha256':'1'*64,'articleSha256':'2'*64,**FALSE}
        cb=raw(capture);self.write(cand/'capture.json',cb);self.write(cand/'activation-source.json',cb);self.write(cand/'activation-record.json',raw({'format':1,'main':main,'parentCheckpointSha256':self.pin,'artifactSha256':artifact,'receiptSha256':sha(r),'resultSha256':sha(s),'activationCaptureSha256':sha(cb),'recordedActivationAt':self.activate,**FALSE}));return cand,r,s
    def local_binding(self,candidate,post):
        return {n:sha(p.read_bytes()) for n,p in {'pending':candidate.parent/'pending.json','receipt':candidate/'candidate-receipt.json','result':candidate/'result.json','capture':candidate/'capture.json','activation':candidate/'activation-source.json','activationRecord':candidate/'activation-record.json','postflight':candidate/('postflight-'+post+'.json'),'retirements':candidate/'retirements.conf'}.items()}
    def plan(self,**kw):return t.forward_intent(**{**dict(state=self.state,child=self.original,parent=self.parent,parent_pin=self.pin,evidence=self.ev,pins=self.pins,main=self.main,candidate_rows=self.nrows,retained_candidate_rows=self.nrows,physical_rows=self.physicalrows,receipt_bytes=self.receipt,result_bytes=self.result,site=self.site,site_section=str(self.site),original_local=self.binding),**kw})
    def assert_active(self,conf):assert self.active==conf
    def switch(self,**kw):
        return t.activate_forward_repeat(s,**{**dict(state=self.state,site=self.site,site_section=str(self.site),child=self.child,intent=self.intent,approval_bytes=self.approval,approval_pin=sha(self.approval),candidate_rows=self.nrows,receipt_bytes=self.receipt,result_bytes=self.result,dump=self.dump,validate=lambda:None,reload=self.reload,probe_original=lambda:self.assert_active(self.physconf),probe_bridge=lambda:self.assert_active(self.bridgeconf),probe_successor=lambda:self.assert_active(self.newconf),fresh=lambda:None),**kw})
    def finish_inputs(self,ms=2000):
        e={'main':self.main,'parentCheckpointSha256':self.pin,'parentReceiptSha256':sha(self.prior_receipt),'forwardIntentSha256':self.ip,'activationRecordSha256':sha((self.candidate/'activation-record.json').read_bytes()),'candidateArtifactSha256':self.na,'candidateReceiptSha256':sha(self.receipt),'candidateResultSha256':sha(self.result),'manifestSha256':sha(self.manifest),'sourceEpoch':self.epoch,'stageCapturedAt':self.stage,'independentActivationCapturedAt':self.stage,'recordedActivationAt':self.activate,'sourceEvidenceValidUntil':self.deadline,'observedAt':self.observed,'routes':0,'retirements':0,'retirementEvidenceSha256':None,'directAndPublicPublicationProbes':'passed','workloadApprovalRequired':True,'origin':{'status':'verified','nginxHealthy':True,'journalRetained':True,'artifactSha256':self.na,'releaseRowsSha256':rp(self.srows),'rollbackRowsSha256':rp(self.brows),'retainedAssets':len(set(self.srows)-set(self.nrows)),'release':str(self.successor),'beforeSha256':sha(self.bridgeconf),'configSha256':sha(self.newconf)},**FALSE}
        eb=raw(e);ep=sha(eb);samples=[dict(width=w,iteration=i,firstCardMs=ms,failure=None,errors=[],initialCards=30,initialRegistry=0,initialRpc=1,firstRpcStatus=200,fullRpcCount=1,fullRpcStatus=200,fullAfterFirstPaint=True,fullCatalogueReady=True,canonicalParity=True,startupPassed=True,functionalPassed=True) for w in (390,1440) for i in (1,2,3)]
        p=raw({'format':1,'kind':'wakilisha-forward-product-acceptance','intentSha256':self.ip,'postflightSha256':ep,'main':self.main,'artifactSha256':self.na,'freshContexts':True,'unmocked':True,'productionWrites':False,'observedFrom':self.observed,'observedThrough':self.end,'samples':samples,**FALSE});pp=sha(p)
        a=raw({'format':1,'kind':'wakilisha-repeat-workload-acceptance','evidenceSha256':ep,'parentCheckpointSha256':self.pin,'main':self.main,'decision':'accepted','resourceDisposition':'accepted','reference':'synthetic fixture','resourceEvidenceReference':'synthetic resource fixture','observedFrom':self.activate,'observedThrough':self.end,'acceptedAt':self.end,'forwardProductSha256':pp,**FALSE})
        return dict(evidence_bytes=eb,evidence_pin=ep,forward_product_bytes=p,forward_product_pin=pp,workload_bytes=a,workload_pin=sha(a))
    def seal(self,**kw):
        return t.seal_repeat(**{**dict(state=self.state,site=self.site,site_section=str(self.site),child=self.child,accepted_parent_pin=self.pin,receipt_bytes=self.receipt,result_bytes=self.result,main=self.main,candidate_rows=self.nrows,old_rows=self.brows,dump=self.dump,validate=lambda:None,pending_bytes=(self.newstage/'pending.json').read_bytes(),capture_bytes=(self.candidate/'capture.json').read_bytes(),activation_bytes=(self.candidate/'activation-source.json').read_bytes(),candidate_path=self.candidate,retirement_bytes=self.retirement),**self.finish_inputs(),**kw})
    def original_unchanged(self):return {n:sha((self.original/n).read_bytes()) for n in t.FORWARD_JOURNALS}==self.jp
class IntegrationTests(unittest.TestCase):
    def setUp(self):self.tmp=tempfile.TemporaryDirectory();self.x=Fixture(Path(self.tmp.name).resolve())
    def tearDown(self):self.tmp.cleanup()
    def test_two_switches_pending_and_finish(self):
        x=self.x;r=x.switch();self.assertEqual(r['productAcceptance'],'PENDING');self.assertEqual(x.reloads,2);self.assertTrue(x.original_unchanged());chain,pending=t.read_accepted_chain(x.state);self.assertEqual(chain[-1][1],x.pin);self.assertEqual(set(pending),{x.original,x.child});self.assertFalse((x.child/'accepted.json').exists());out=x.seal();chain,pending=t.read_accepted_chain(x.state);self.assertEqual(chain[-1][1],out['acceptedCheckpointSha256']);self.assertFalse(pending);self.assertEqual(chain[-1][0]['parentSha256'],x.pin);self.assertEqual(chain[-1][0]['checkpoint']['rollbackRoot'],str(x.bridge));self.assertTrue(x.original_unchanged());self.assertEqual(c.repeat_origin_rows(chain[-1][0]),x.srows)
    def test_failed_successor_restores_compatible_bridge(self):
        x=self.x
        def bad():raise RuntimeError('failed new probe')
        with self.assertRaisesRegex(RuntimeError,'ROLLBACK_VERIFIED'):x.switch(probe_successor=bad)
        self.assertEqual(x.active,x.bridgeconf);self.assertEqual(t.inventory(x.bridge),x.brows);self.assertTrue(x.original_unchanged());self.assertFalse((x.child/'accepted.json').exists());self.assertRaisesRegex(RuntimeError,'Existing forward attempt',x.switch)
    def test_failed_bridge_never_exposes_successor(self):
        x=self.x
        def bad():raise RuntimeError('failed bridge probe')
        with self.assertRaisesRegex(RuntimeError,'ROLLBACK_VERIFIED'):x.switch(probe_bridge=bad)
        self.assertEqual(x.active,x.physconf);self.assertFalse((x.child/'result.json').exists())
    def test_no_approval(self):
        x=self.x;self.assertRaises(RuntimeError,lambda:x.switch(approval_pin='0'*64));self.assertEqual(x.reloads,0)
    def test_compatibility_root_drift(self):
        x=self.x;x.write(x.bridge/'assets/successor.js',b'tampered');self.assertRaisesRegex(RuntimeError,'artifact drift',x.switch);self.assertEqual(x.reloads,0)
    def test_strict_product_failure(self):
        x=self.x;x.switch();self.assertRaisesRegex(RuntimeError,'Strict successor',lambda:x.seal(**x.finish_inputs(2001)));self.assertFalse((x.child/'accepted.json').exists())
    def qualified_inputs(self, *, approve=True, mutate_product=None, mutate_approval=None):
        kw=self.x.finish_inputs(2001);product=json.loads(kw['forward_product_bytes'])
        product.update(format=2,performanceTargetMs=2000,performanceDisposition='target-missed',performanceEvidenceSha256='1'*64,startupEvidenceSha256='2'*64)
        if mutate_product:mutate_product(product)
        kw['forward_product_bytes']=raw(product);kw['forward_product_pin']=sha(kw['forward_product_bytes'])
        approval=json.loads(kw['workload_bytes']);approval['forwardProductSha256']=kw['forward_product_pin']
        if approve:approval['performanceQualification']={'decision':'accept-target-miss','productSha256':kw['forward_product_pin'],'targetMs':2000,'reference':'synthetic follow-up','reason':'synthetic controlled timing exception'}
        if mutate_approval:mutate_approval(approval)
        kw['workload_bytes']=raw(approval);kw['workload_pin']=sha(kw['workload_bytes']);return kw
    def test_qualified_timing_acceptance_requires_explicit_exact_decision(self):
        x=self.x;x.switch();self.assertRaisesRegex(RuntimeError,'Explicit timing-only qualification',lambda:x.seal(**self.qualified_inputs(approve=False)))
        for field,value in [('productSha256','0'*64),('reason',''),('reference',''),('targetMs',4000),('decision','accepted')]:
            with self.subTest(field=field):
                kw=self.qualified_inputs(mutate_approval=lambda a:a['performanceQualification'].update({field:value}))
                self.assertRaisesRegex(RuntimeError,'Explicit timing-only qualification',lambda:x.seal(**kw))
                self.assertFalse((x.child/'accepted.json').exists())
        kw=self.qualified_inputs();out=x.seal(**kw);self.assertEqual(x.seal(**kw),out)
        chain,pending=t.read_accepted_chain(x.state);self.assertFalse(pending);self.assertEqual(chain[-1][1],out['acceptedCheckpointSha256']);self.assertTrue(x.original_unchanged());self.assertEqual(x.reloads,2)
        record=chain[-1][0];self.assertEqual(json.loads(base64.b64decode(record['records']['forwardProduct']))['performanceDisposition'],'target-missed');self.assertEqual(json.loads(base64.b64decode(record['records']['workloadAcceptance']))['performanceQualification']['productSha256'],kw['forward_product_pin'])
    def test_qualified_timing_never_waives_functional_or_evidence_gates(self):
        x=self.x;x.switch()
        for field,value in [('failure','failed'),('errors',['error']),('canonicalParity',False),('startupPassed',False),('functionalPassed',False),('fullAfterFirstPaint',False),('fullCatalogueReady',False),('initialRpc',2),('initialRegistry',1),('fullRpcStatus',500),('firstCardMs',60000),('firstCardMs',0),('firstCardMs',float('inf'))]:
            with self.subTest(field=field):
                kw=self.qualified_inputs(mutate_product=lambda p:p['samples'][0].update({field:value}));self.assertRaisesRegex(RuntimeError,'Strict successor',lambda:x.seal(**kw));self.assertFalse((x.child/'accepted.json').exists())
        for mut,msg in [(lambda p:p.update(performanceEvidenceSha256=''),'evidence pins'),(lambda p:p.update(startupEvidenceSha256=''),'evidence pins'),(lambda p:p.update(performanceTargetMs=5000),'actual target miss'),(lambda p:p['samples'].pop(),'Incomplete successor'),(lambda p:p.update(freshContexts=False),'identity mismatch'),(lambda p:p.update(artifactSha256='0'*64),'identity mismatch'),(lambda p:[s.update(firstCardMs=2000) for s in p['samples']],'actual target miss')]:
            with self.subTest(msg=msg):
                kw=self.qualified_inputs(mutate_product=mut);self.assertRaisesRegex(RuntimeError,msg,lambda:x.seal(**kw));self.assertFalse((x.child/'accepted.json').exists())
        kw=self.qualified_inputs(mutate_approval=lambda a:a.update(resourceDisposition='rejected'));self.assertRaisesRegex(RuntimeError,'workload binding',lambda:x.seal(**kw));self.assertFalse((x.child/'accepted.json').exists())
    def test_ordinary_finish_cannot_accept(self):
        x=self.x;x.switch();self.assertRaisesRegex(RuntimeError,'Explicit forward Finish',lambda:x.seal(forward_product_bytes=None,forward_product_pin=None));self.assertFalse((x.child/'accepted.json').exists())
    def test_workload_must_bind_product(self):
        x=self.x;x.switch();kw=x.finish_inputs();a=json.loads(kw['workload_bytes']);a['forwardProductSha256']='0'*64;kw['workload_bytes']=raw(a);kw['workload_pin']=sha(kw['workload_bytes']);self.assertRaisesRegex(RuntimeError,'product/workload',lambda:x.seal(**kw));self.assertFalse((x.child/'accepted.json').exists())
    def test_historical_original_drift_fences_chain(self):
        x=self.x;x.switch();x.seal();x.write(x.original/'result.json',b'changed');self.assertRaisesRegex(RuntimeError,'journal pin mismatch',lambda:t.read_accepted_chain(x.state))
    def test_historical_product_drift_fences_chain(self):
        x=self.x;x.switch();x.seal();x.write(x.child/'forward-product.json',b'changed');self.assertRaisesRegex(RuntimeError,'product evidence drift',lambda:t.read_accepted_chain(x.state))
    def test_local_reconciliation_and_replay(self):
        x=self.x;x.switch();out=x.seal();a=(x.child/'accepted.json').read_bytes();p=out['acceptedCheckpointSha256'];v=c.reconcile_local_generation(t,x.local,a,p);self.assertEqual(v['generation'],2);self.assertEqual(c.local_attempt(t,x.gens,x.pin,2),x.newstage);self.assertEqual(c.local_attempt(t,x.gens,x.pin,2,follow_forward=False),x.orig_stage);self.assertFalse((x.orig_stage/'accepted-generation.json').exists());self.assertEqual(c.reconcile_local_generation(t,x.local,a,p),v)
    def test_local_original_drift_fences_reconcile(self):
        x=self.x;x.switch();out=x.seal();x.write(x.original_local/'activation-record.json',b'changed');self.assertRaisesRegex(RuntimeError,'Original local stage evidence drift',lambda:c.reconcile_local_generation(t,x.local,(x.child/'accepted.json').read_bytes(),out['acceptedCheckpointSha256']))
    def test_retained_build_runtime_drift(self):
        x=self.x;rows=dict(x.nrows);rows['assets/successor.js']={'sha256':'0'*64,'size':1};self.assertRaisesRegex(RuntimeError,'outside reviewed document',lambda:x.plan(candidate_rows=rows))
    def test_extra_pending_fences(self):
        x=self.x;(x.state/('repeat-'+'d'*40+'-'+'e'*16)).mkdir(mode=0o700);self.assertRaisesRegex(RuntimeError,'unique original',x.switch);self.assertEqual(x.reloads,0)
    def test_idempotent_origin_seal(self):
        x=self.x;x.switch();kw=x.finish_inputs();first=x.seal(**kw);second=x.seal(**kw);self.assertEqual(first,second)
    def test_independent_observation(self):
        x=self.x;x.switch();before=x.reloads
        args=dict(state=x.state,site=x.site,site_section=str(x.site),child=x.child,parent_pin=x.pin,intent_pin=x.ip,candidate_rows=x.nrows,receipt_bytes=x.receipt,result_bytes=x.result,dump=x.dump,validate=lambda:None,probe_successor=lambda:x.assert_active(x.newconf),probe_bridge_assets=lambda:None)
        out=t.observe_forward_repeat(**args);self.assertEqual(out['releaseRowsSha256'],rp(x.srows));self.assertEqual(out['rollbackRowsSha256'],rp(x.brows));self.assertEqual(x.reloads,before);self.assertFalse((x.child/'accepted.json').exists())
        x.write(x.bridge/'assets/successor.js',b'changed');self.assertRaisesRegex(RuntimeError,'changed during observation',lambda:t.observe_forward_repeat(**args))
    def test_finish_adapter_calls_canonical_audit_and_commit(self):
        # Exercise both versions through the actual local and origin adapters.
        for qualified in (False,True):
            with self.subTest(qualified=qualified), tempfile.TemporaryDirectory() as root:
                self.x=Fixture(Path(root).resolve())
                self.check_finish_adapter(qualified)
    def check_finish_adapter(self,qualified):
        x=self.x;x.switch();i=self.qualified_inputs() if qualified else x.finish_inputs();calls=[]
        def transport(**kw):
            calls.append('commit');return finish.remote_forward_commit(t,state=x.state,site=x.site,site_section=str(x.site),child=x.child,parent_pin=x.pin,main=x.main,dump=x.dump,validate=lambda:None,**kw)
        def audit(args,**kw):
            self.assertEqual(str(args[1]),str(x.root/'scripts/seo/historical-repeat-audit.mjs'));calls.append('audit');return b'HISTORICAL_JS_SOURCE_AND_ARTIFACT=PASS\n'
        params=dict(repo=x.root,stage=x.local,parent_bytes=x.parentbytes,parent_pin=x.pin,evidence_bytes=i['evidence_bytes'],evidence_pin=i['evidence_pin'],product_bytes=i['forward_product_bytes'],product_pin=i['forward_product_pin'],approval_bytes=i['workload_bytes'],approval_pin=i['workload_pin'],intent=x.intent,intent_pin=x.ip,observe_commit=transport)
        with patch.object(c,'verify_presentation_review',return_value={'planSha256':None}),patch.object(c,'capture',side_effect=audit):
            if qualified:
                absent=self.qualified_inputs(approve=False);bad={**params,'approval_bytes':absent['workload_bytes'],'approval_pin':absent['workload_pin']}
                self.assertRaisesRegex(RuntimeError,'Explicit timing-only qualification',lambda:finish.finish_forward_local(c,t,**bad));self.assertEqual(calls,[])
            got=finish.finish_forward_local(c,t,**params)
        self.assertEqual(calls,['audit','commit']);self.assertEqual(got['generation'],2);self.assertEqual(c.local_attempt(t,x.gens,x.pin,2),x.newstage)
    def test_finish_adapter_blocks_audit_failure(self):
        x=self.x;x.switch();i=x.finish_inputs()
        def transport(**kw):self.fail('Commit must not run')
        with patch.object(c,'verify_presentation_review',return_value={'planSha256':None}),patch.object(c,'capture',return_value=b'FAIL\n'):
            self.assertRaisesRegex(RuntimeError,'Historical forward source audit failed',lambda:finish.finish_forward_local(c,t,repo=x.root,stage=x.local,parent_bytes=x.parentbytes,parent_pin=x.pin,evidence_bytes=i['evidence_bytes'],evidence_pin=i['evidence_pin'],product_bytes=i['forward_product_bytes'],product_pin=i['forward_product_pin'],approval_bytes=i['workload_bytes'],approval_pin=i['workload_pin'],intent=x.intent,intent_pin=x.ip,observe_commit=transport))
        self.assertFalse((x.child/'accepted.json').exists())
    def test_subsequent_ordinary_chain_keeps_logical_lineage(self):
        x=self.x;x.switch();out=x.seal();a=json.loads((x.child/'accepted.json').read_bytes());p=out['acceptedCheckpointSha256'];main='d'*40;art='e'*64;d=x.state/('repeat-'+main+'-'+art[:16]);d.mkdir(mode=0o700)
        journals={n:raw({'next':n}) for n in ('before.conf','candidate.conf','pending.json','result.json')}
        for n,b in journals.items():x.write(d/n,b)
        x.write(d/'parent.json',raw({'acceptedCheckpointSha256':p,**FALSE}));plan=raw({'next':'plan'});x.write(d/'plan.json',plan)
        cp={**a['checkpoint'],'main':main,'artifactSha256':art,'rollbackRoot':a['checkpoint']['activeRoot'],'rollbackConfigSha256':a['checkpoint']['activeConfigSha256'],'rollbackRowsSha256':a['checkpoint']['activeRowsSha256'],'receiptSha256':sha(b'{}'),'stageResultSha256':sha(b'{}'),'acceptanceEvidenceSha256':sha(b'{}'),'journalSha256':{n:sha(b) for n,b in journals.items()}}
        next_a={'format':1,'kind':'wakilisha-accepted-repeat','generation':3,'parentSha256':p,'planSha256':sha(plan),'checkpoint':cp,'records':{n:enc(b'{}') for n in ('candidateReceipt','stageResult','operatorEvidence')},'journalRecords':{n:enc(b) for n,b in journals.items()},**FALSE}
        x.write(d/'accepted.json',raw(next_a));chain,pending=t.read_accepted_chain(x.state);self.assertEqual(len(chain),3);self.assertFalse(pending);self.assertEqual(chain[1][1],p)
        next_a['checkpoint']['rollbackRoot']=str(x.physical);x.write(d/'accepted.json',raw(next_a));self.assertRaisesRegex(RuntimeError,'Broken generation rollback lineage',lambda:t.read_accepted_chain(x.state))
    def test_original_physical_drift_blocks_finish(self):
        x=self.x;x.switch();x.write(x.physical/'assets/physical.js',b'changed');self.assertRaisesRegex(RuntimeError,'Original physical',x.seal);self.assertFalse((x.child/'accepted.json').exists())
    def test_accepted_parent_drift_blocks_activation(self):
        x=self.x;x.write(x.parentroot/'assets/accepted.js',b'changed');self.assertRaisesRegex(RuntimeError,'Accepted historical',x.switch);self.assertEqual(x.reloads,0)
if __name__=='__main__':unittest.main(verbosity=2)
