"""Review-only forward supersession primitives. No SSH, CLI, Finish or scheduler.
Physical serving preimage is NOT the logical accepted parent. This module cannot
publish an accepted checkpoint; canonical integration requires separate review.
"""
import hashlib, json, re, shutil, fcntl, os
from pathlib import Path
HEX=re.compile(r'[0-9a-f]{64}\Z')
SHA40=re.compile(r'[0-9a-f]{40}\Z')
RUNTIME=('.js','.mjs','.css','.wasm','.woff','.woff2','.ttf')
V1='wk-theme-bootstrap-v1.js'; V2='wk-theme-bootstrap-v2.js'
JOURNALS={'parent.json','plan.json','before.conf','candidate.conf','pending.json','result.json'}

def need(ok,msg):
    if not ok: raise RuntimeError(msg)
def sha(b): return hashlib.sha256(b).hexdigest()
def canonical(x): return (json.dumps(x,sort_keys=True,separators=(',',':'))+'\n').encode()
def row_pin(rows):return sha(json.dumps(rows,sort_keys=True,separators=(',',':')).encode())
def pinned(raw,pin):
    need(isinstance(pin,str) and HEX.fullmatch(pin) and sha(raw)==pin,'Independent evidence pin mismatch')
    return json.loads(raw)
def row(raw):return {'sha256':sha(raw),'size':len(raw)}
def union_assets(child,parent):
    out=dict(child)
    for n,v in parent.items():
        if n.startswith('assets/'):
            need(n not in out or out[n]==v,'Shared asset conflict: '+n);out[n]=v
    return out

def verify_origin_review(raw,pin,postflight,post_pin,child_rows,parent_rows,journal_pins,logical_parent,physical_artifact):
    r=pinned(raw,pin);p=pinned(postflight,post_pin);o=r['origin']
    need(r['format']==1 and r['kind']=='gen12-origin-read-only-review' and r['productionWrites'] is False and r['publicationActivationAuthority'] is False,'Invalid review authority')
    need(r['parentSha256']==p['parentCheckpointSha256']==logical_parent and r['parentGeneration']==11,'Logical parent mismatch')
    need(o==p['origin'] and p['candidateArtifactSha256']==o['artifactSha256']==physical_artifact and o['status']=='verified' and o['nginxHealthy'] is True and o['journalRetained'] is True,'Physical origin mismatch')
    need(set(journal_pins)==JOURNALS and r['journalSha256']==journal_pins and all(HEX.fullmatch(v) for v in journal_pins.values()),'Original journal pins mismatch')
    need(r['child']=='repeat-'+p['main']+'-'+physical_artifact[:16],'Physical child identity mismatch')
    serving=union_assets(child_rows,parent_rows)
    need(row_pin(serving)==o['releaseRowsSha256'] and row_pin(parent_rows)==o['rollbackRowsSha256'],'Physical or parent inventory mismatch')
    missing={n:v for n,v in serving.items() if n.startswith('assets/') and n not in parent_rows}
    changed={n:{'child':v,'parent':parent_rows.get(n)} for n,v in serving.items() if not n.startswith('assets/') and n.lower().endswith(RUNTIME) and parent_rows.get(n)!=v}
    need(r['missingChildAssets']==missing and r['changedNonAssetRuntime']==changed and not r['differingSharedAssets'],'Asset review mismatch')
    need(r['parentAssetCount']==sum(n.startswith('assets/') for n in parent_rows) and r['childAssetCount']==sum(n.startswith('assets/') for n in serving),'Asset count mismatch')
    return r,serving

def verify_failed_cohort(raw,pin,receipt,receipt_pin,post_pin,main,artifact,parent):
    samples=pinned(raw,pin);b=pinned(receipt,receipt_pin)
    need(b['main']==main and b['artifactSha256']==artifact and b['parent']==parent and b['postflightSha256']==post_pin and b['performanceSha256']==pin and b['productionWrites'] is False and b['finish'] is False and b['statuses']['performance']!=0,'Failed live receipt mismatch')
    need(isinstance(samples,list) and sorted((s['width'],s['iteration']) for s in samples)==[(390,1),(390,2),(390,3),(1440,1),(1440,2),(1440,3)],'Incomplete original cohort')
    need(all(s['failure'] is None and not s['errors'] and type(s['firstCardMs']) in (int,float) and 2000<s['firstCardMs']<60000 and s['initialCards']==30 and s['initialRpc']==1 and s['initialRegistry']==0 and len(s['rpc'])==1 and s['rpc'][0]['status']==200 for s in samples),'Original strict failure not established')
    return [s['firstCardMs'] for s in samples]

def version_bootstrap(index,corrected,serving):
    old=b'<script src="/wk-theme-bootstrap-v1.js" blocking="render"></script>'
    new=b'<script src="/wk-theme-bootstrap-v2.js" blocking="render"></script>'
    need(index.count(old)==1 and new not in index and b'data-wk-booting' in corrected and b'data-wk-booting' not in serving,'Unexpected bootstrap source')
    return index.replace(old,new,1),serving,corrected

def continuity_plan(serving,candidate):
    """Exact old assets + executable/runtime URLs must survive. Copy only into a
    fresh unsealed candidate. No change to historical artifacts or serving files."""
    retained={}
    for n,v in serving.items():
        if n.startswith('assets/') or n.lower().endswith(RUNTIME):
            if n in candidate:need(candidate[n]==v,'Serving URL byte conflict: '+n)
            else:retained[n]=v
    need(V1 in serving and candidate.get(V1)==serving[V1] and V2 in candidate and candidate[V2]!=serving[V1],'Versioned bootstrap compatibility missing')
    return retained,{**candidate,**retained}

def reverse_continuity(serving,successor):
    """Assess risk if successor documents are exposed before a failed switch.
    A physical rollback to old bytes alone is not equivalent to safe client rollback."""
    missing={n:v for n,v in successor.items() if (n.startswith('assets/') or n.lower().endswith(RUNTIME)) and n not in serving}
    conflicts={n:{'old':serving[n],'new':v} for n,v in successor.items() if (n.startswith('assets/') or n.lower().endswith(RUNTIME)) and n in serving and serving[n]!=v}
    return {'missing':missing,'conflicts':conflicts,'compatible':not missing and not conflicts}

def verify_documents(root,rows):
    """Every generated HTML/HTM app shell that references a bootstrap uses v2.
    Require root and runtime shell to do so. Do not change sealed HTML."""
    for name in ('index.html','_wk-runtime.htm'):
        need(name in rows,'Missing application shell: '+name)
    count=0
    for name in rows:
        if not name.lower().endswith(('.html','.htm')):continue
        raw=(root/name).read_bytes()
        if b'/wk-theme-bootstrap-v1.js' in raw:raise RuntimeError('Old bootstrap in successor document: '+name)
        if name in ('index.html','_wk-runtime.htm') or b'/wk-theme-bootstrap-v2.js' in raw:
            need(raw.count(b'<script src="/wk-theme-bootstrap-v2.js" blocking="render"></script>')==1,'Missing or ambiguous v2 bootstrap: '+name);count+=1
    return count

def materialize_continuity(t,serving_root,candidate_root,output,serving_rows,candidate_rows):
    """Local/offline copy; immutable input directories, new output only."""
    roots=list(map(Path,(serving_root,candidate_root,output)))
    need(all(p.is_absolute() and p.resolve()==p for p in roots) and all(a!=b and a not in b.parents and b not in a.parents for i,a in enumerate(roots) for b in roots[i+1:]),'Overlapping or unsafe roots')
    need(not output.exists() and not output.is_symlink(),'Output already exists')
    need(t.inventory(serving_root)==serving_rows and t.inventory(candidate_root)==candidate_rows,'Input artifact drift')
    extra,expected=continuity_plan(serving_rows,candidate_rows)
    verify_documents(candidate_root,candidate_rows)
    shutil.copytree(candidate_root,output,symlinks=False)
    for n in extra:
        dest=output/n;dest.parent.mkdir(parents=True,exist_ok=True)
        with (serving_root/n).open('rb') as src,dest.open('xb') as dst:shutil.copyfileobj(src,dst)
    need(t.inventory(output)==expected and t.inventory(serving_root)==serving_rows and t.inventory(candidate_root)==candidate_rows,'Continuity materialization drift')
    return expected

def plan_forward(*,logical_parent,physical_main,physical_artifact,physical_rows,origin_review_pin,journal_pins,failed_receipt_pin,successor_main,successor_rows,successor_artifact,prior_publication,next_publication):
    need(all(HEX.fullmatch(v) for v in (logical_parent,physical_artifact,origin_review_pin,failed_receipt_pin,successor_artifact)) and SHA40.fullmatch(physical_main) and SHA40.fullmatch(successor_main) and physical_main!=successor_main,'Invalid lineage identity')
    need(set(journal_pins)==JOURNALS and all(HEX.fullmatch(v) for v in journal_pins.values()),'Invalid historical journal pins')
    fields=('sourceEpoch','manifestSha256','routes','retired','surfaces')
    need(all(k in prior_publication and k in next_publication and prior_publication[k]==next_publication[k] for k in fields),'Not a code-only supersession; separate publication review required')
    need(prior_publication['publicationActivationAuthority'] is False and next_publication['publicationActivationAuthority'] is False,'Unexpected publication authority')
    extra,_=continuity_plan(physical_rows,successor_rows);need(not extra,'Unretained serving assets')
    return {'format':1,'kind':'forward-supersession-plan-v1','logicalAcceptedParent':logical_parent,'physicalPreimage':{'main':physical_main,'artifactSha256':physical_artifact,'rowsSha256':row_pin(physical_rows),'journalSha256':journal_pins,'originReviewSha256':origin_review_pin,'failedReceiptSha256':failed_receipt_pin},'successor':{'main':successor_main,'artifactSha256':successor_artifact,'rowsSha256':row_pin(successor_rows)},'publicationSha256':sha(canonical({k:prior_publication[k] for k in fields})),'reverseClientCompatibility':reverse_continuity(physical_rows,successor_rows),'publicationActivationAuthority':False}

def simulate_switch(t,switch,*,state,site,site_section,plan,plan_pin,approval,approval_pin,before,after,original_journal,physical_root,physical_rows,successor_root,successor_rows,dump,validate,reload,probe_new,probe_old):
    """Fixture-only primitive; do NOT use as a production transport.
    Reverse client continuity must be addressed before real public exposure. Caller supplies independent
    approved intent and exact serving preimage. Never writes old journals.
    Interrupted intents HOLD; no blind retry or acceptance."""
    a=pinned(approval,approval_pin);need(sha(canonical(plan))==plan_pin,'Plan pin drift')
    need(a=={'format':1,'decision':'forward-supersede','planSha256':plan_pin,'publicationActivationAuthority':False},'Separate forward approval required')
    need(state.is_absolute() and state.resolve()==state and state.is_dir() and not state.stat().st_mode&0o077,'Unsafe transaction state')
    need(original_journal.is_absolute() and original_journal.resolve()==original_journal and original_journal.is_dir() and not original_journal.stat().st_mode&0o077,'Unsafe original journal')
    need(site.is_absolute() and site.resolve()==site and site.is_file() and not site.is_symlink(),'Unsafe configuration path')
    need(state!=original_journal and state not in original_journal.parents and original_journal not in state.parents,'Overlapping journals')
    lock=t.regular(state/'origin.lock');fd=os.open(lock,os.O_RDONLY|os.O_NOFOLLOW)
    try:
        fcntl.flock(fd,fcntl.LOCK_EX|fcntl.LOCK_NB)
        def original():
            need(set(p.name for p in original_journal.iterdir())==JOURNALS,'Unexpected original journal file')
            return {n:sha(t.regular(original_journal/n).read_bytes()) for n in JOURNALS}
        expected=plan['physicalPreimage']['journalSha256'];need(original()==expected,'Original journal drift')
        need(t.regular(original_journal/'candidate.conf').read_bytes()==before,'Physical config preimage differs')
        need(t.inventory(physical_root)==physical_rows and t.inventory(successor_root)==successor_rows and row_pin(physical_rows)==plan['physicalPreimage']['rowsSha256'] and row_pin(successor_rows)==plan['successor']['rowsSha256'] and t.tree_seal(successor_rows)==plan['successor']['artifactSha256'],'Serving or successor artifact drift')
        extra,_=continuity_plan(physical_rows,successor_rows);need(not extra,'Serving URL missing')
        need(not (state/'intent.json').exists() and not (state/'result.json').exists(),'Unresolved supersession intent: independent incident review required')
        need(site.read_bytes()==before and before!=after,'Physical preimage drift')
        # Verify exact root-only transition; non-site context is checked in callbacks.
        anchor=b'root '+str(physical_root).encode()+b';';target=b'root '+str(successor_root).encode()+b';'
        need(before.count(anchor)==1 and before.replace(anchor,target,1)==after,'Not an exact root-only transition')
        pre_dump=dump();need(pre_dump,'Missing configuration dump');validate()
        intent={'format':1,'kind':'forward-supersession-intent-v1','plan':plan,'planSha256':plan_pin,'approvalSha256':approval_pin,'beforeSha256':sha(before),'afterSha256':sha(after),'beforeDumpSha256':sha(pre_dump),'publicationActivationAuthority':False}
        t.accepted_record(state/'intent.json',canonical(intent))
        def check_new():
            need(site.read_bytes()==after and original()==expected and t.inventory(successor_root)==successor_rows,'Successor drift');t.verify_full_dump_transition(dump(),site_section,before,after,sha(pre_dump));probe_new()
            need(site.read_bytes()==after and original()==expected and t.inventory(successor_root)==successor_rows,'Post-probe successor drift')
        def check_old():
            need(site.read_bytes()==before and dump()==pre_dump and original()==expected and t.inventory(physical_root)==physical_rows,'Physical rollback drift');probe_old()
        switch.activate(site,after,sha(before),validate,reload,check_new,check_old)
        result={'format':1,'kind':'forward-supersession-observed-pending-v1','intentSha256':sha(canonical(intent)),'logicalAcceptedParent':plan['logicalAcceptedParent'],'physicalRollbackRowsSha256':row_pin(physical_rows),'successorRowsSha256':row_pin(successor_rows),'productAcceptance':'PENDING','publicationActivationAuthority':False}
        t.accepted_record(state/'result.json',canonical(result));return result
    finally:os.close(fd)

def strict_successor_gate(samples,*,plan,observed,identity):
    """Pure assessment, not Finish authority. All six strict samples must pass;
    no acceptance exception for predecessor or successor."""
    need(observed['kind']=='forward-supersession-observed-pending-v1' and observed['productAcceptance']=='PENDING' and observed['logicalAcceptedParent']==plan['logicalAcceptedParent'] and observed['successorRowsSha256']==plan['successor']['rowsSha256'],'Observation binding mismatch')
    need(identity=={'main':plan['successor']['main'],'artifactSha256':plan['successor']['artifactSha256'],'freshContexts':True,'unmocked':True,'productionWrites':False},'Browser identity or mode mismatch')
    need(sorted((x['width'],x['iteration']) for x in samples)==[(390,1),(390,2),(390,3),(1440,1),(1440,2),(1440,3)],'Incomplete successor cohort')
    need(all(type(x['firstCardMs']) in (int,float) and 0<x['firstCardMs']<=2000 and x['failure'] is None and x['errors']==[] and x['initialCards']==30 and x['initialRegistry']==0 and x['initialRpc']==1 and x['firstRpcStatus']==200 and x['fullRpcCount']==1 and x['fullRpcStatus']==200 and x['fullAfterFirstPaint'] is True and x['fullCatalogueReady'] is True and x['canonicalParity'] is True and x['startupPassed'] is True and x['functionalPassed'] is True for x in samples),'Strict successor product gate HOLD')
    return {'productAcceptance':'PASS','workloadAcceptance':'REQUIRED','canonicalFinish':'NOT_AUTHORIZED','publicationActivationAuthority':False}
