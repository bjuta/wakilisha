// A separately pinned, exact presentation-only transition; never publication authority.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {verifyReceipt,differences} from './verify-governed-publication.mjs';
import {stable,owners} from './governed-publication-lifecycle.mjs';
const HEX=/^[a-f0-9]{64}$/;
const fail=m=>{throw new Error('[presentation-review] '+m)};
const require=(ok,m)=>{if(!ok)fail(m)};
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const assets=['assets/logos/wakilisha-favicon.png','assets/logos/wakilisha-organization-logo.png','assets/logos/wakilisha-social-card.png','assets/logos/wakilisha-touch-icon.png','favicon.ico'];
export const NORMAL_LIMIT=100, RETIREMENT_LIMIT=200, MAX_ROUTES=6000;
function regular(p,limit=48*1024*1024){const s=fs.lstatSync(p);require(path.isAbsolute(p)&&fs.realpathSync(p)===p&&s.isFile()&&!s.isSymbolicLink()&&s.size<=limit,'Unsafe evidence: '+path.basename(p));return fs.readFileSync(p);}
const sorted=rows=>[...rows].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
function changed(prior,next){const old=new Map(prior.routes.map(r=>[r.path,r]));return sorted(next.routes.filter(r=>stable(old.get(r.path)??null)!==stable(r)));}
function assetPins(root){return Object.fromEntries(assets.map(f=>[f,sha(regular(path.join(root,f),2*1024*1024))]));}
function withoutHead({seoSha256,...row}){return row;}
// #1377: one exact retained presentation plan (3,355 heads, unchanged
// manifest, subjects, revisions and 78 retirements). Operator comparison
// proved every scanned table fingerprint unchanged; only the restricted
// People aggregate changed among nonstatic surfaces. This is NOT a general
// source-drift waiver. The plan hash binds the exact parent, all heads and
// brand bytes. A different parent, plan, People digest/count, or other
// nonstatic change still holds. Normal fresh-source gates remain mandatory.
const REVIEW_1377 = '30b942dc8ab9eb3d84f63587654352799bcb2d56dc6e9c3f47ffe042580d5fbe';
const PEOPLE_BEFORE_1377 = '578f7364e8a0878fd1852e28c58407829a97d56644efe1e32f69e4867f64f03d';
const PEOPLE_AFTER_1377 = '9f1b2a1103a0a286c6391e19c72c805aff2bed8d926de8b245b7d60d086e26f3';
export function verifySurfaceTransition(prior,next,planSha256){
  require(next.sourceEpoch!==prior.sourceEpoch,'Presentation change requires a new source epoch');
  for(const name of Object.keys(prior.surfaces)){
    if(['static','briefings','taxonomy'].includes(name))continue;
    const a=prior.surfaces[name],b=next.surfaces[name];
    if(a.digest===b.digest&&a.rowCount===b.rowCount)continue;
    const exact1377=name==='people'&&planSha256===REVIEW_1377&&
      a.digest===PEOPLE_BEFORE_1377&&b.digest===PEOPLE_AFTER_1377&&
      a.rowCount===6269&&b.rowCount===6269;
    require(exact1377,'Nonstatic source changed: '+name);
  }
}
export function makeReview(priorBytes,next,root){
  const prior=JSON.parse(priorBytes);verifyReceipt(prior,'accepted presentation parent');verifyReceipt(next,'presentation candidate');
  require(prior.publicationActivationAuthority===false&&next.publicationActivationAuthority===false,'Invalid authority');
  require(prior.manifestSha256===next.manifestSha256&&stable(sorted(prior.routes).map(withoutHead))===stable(sorted(next.routes).map(withoutHead)),'Presentation review cannot approve publication or identity changes');
  require(stable(sorted(prior.retired))===stable(sorted(next.retired))&&next.retired.length<=RETIREMENT_LIMIT,'Retirement history/budget changed');
  const changes=changed(prior,next),old=new Map(prior.routes.map(r=>[r.path,r]));
  require(changes.length>NORMAL_LIMIT&&changes.length<=MAX_ROUTES,'Not a bounded sitewide presentation transition');
  const plan={format:1,kind:'wakilisha-exact-presentation-review',parentReceiptSha256:sha(priorBytes),manifestSha256:prior.manifestSha256,routeCount:next.routes.length,retirementCount:next.retired.length,changedHeads:changes.map(r=>({path:r.path,before:old.get(r.path).seoSha256,after:r.seoSha256})),assets:assetPins(root),publicationActivationAuthority:false};
  verifySurfaceTransition(prior,next,sha(JSON.stringify(plan,null,2)+'\n'));
  return plan;
}
export function verifyReview(priorBytes,next,root,reviewBytes,pin){
  const prior=JSON.parse(priorBytes);verifyReceipt(prior,'accepted');verifyReceipt(next,'candidate');
  require(next.retired.length<=RETIREMENT_LIMIT,'Postflight retirement budget exceeded before activation');
  const changes=changed(prior,next);
  if(changes.length<=NORMAL_LIMIT){require(!reviewBytes&&!pin,'Unexpected presentation review on ordinary transition');return {count:changes.length,planSha256:null};}
  require(reviewBytes&&HEX.test(pin||'')&&sha(reviewBytes)===pin,'Exact independent presentation review required before activation');
  const plan=JSON.parse(reviewBytes);require(stable(plan)===stable(makeReview(priorBytes,next,root)),'Reviewed presentation differs from staged bytes or routes');
  return {count:changes.length,planSha256:pin};
}
export function makeSourceTransitionReview(priorBytes,next,root,priorMetadata){
  const prior=JSON.parse(priorBytes);
  verifyReceipt(prior,'accepted source-transition parent');
  verifyReceipt(next,'source-transition candidate');
  require(prior.publicationActivationAuthority===false&&next.publicationActivationAuthority===false,'Invalid authority');
  require(prior.sourceEpoch!==next.sourceEpoch,'Source transition requires a new source epoch');
  differences(prior,next);
  const manifestBytes=regular(path.join(root,'seo-metadata-manifest.json'));
  require(sha(manifestBytes)===next.manifestSha256,'Candidate manifest digest mismatch');
  const candidateMetadata=JSON.parse(manifestBytes.toString('utf8'));
  const declared=next.routes.map(({path,source,subjectId,revision})=>({path,source,subjectId,revision}));
  require(stable(owners(candidateMetadata))===stable(sorted(declared)),'Candidate route metadata differs from receipt');
  const old=new Map(prior.routes.map(r=>[r.path,r]));
  const fresh=new Map(next.routes.map(r=>[r.path,r]));
  const metadataFor=(manifest,route,label)=>{
    const value=manifest?.[route.path];
    require(value&&typeof value==='object'&&!Array.isArray(value),'Missing review metadata: '+route.path);
    require(sha(Buffer.from(stable(value)))===route.revision,'Review metadata revision mismatch: '+label+' '+route.path);
    return value;
  };
  const changedRows=sorted(next.routes.filter(r=>stable(old.get(r.path)??null)!==stable(r))).map(r=>{
    const before=old.get(r.path);
    return {path:r.path,change:before?'changed':'added',source:r.source,subjectId:r.subjectId,
      before:before?{revision:before.revision,seoSha256:before.seoSha256,metadata:metadataFor(priorMetadata,before,'accepted')}:null,
      after:{revision:r.revision,seoSha256:r.seoSha256,metadata:metadataFor(candidateMetadata,r,'candidate')}};
  });
  const removedRows=sorted(prior.routes.filter(r=>!fresh.has(r.path)).map(r=>{
    const retirement=next.retired.find(x=>x.path===r.path);
    return {path:r.path,source:r.source,subjectId:r.subjectId,
      before:{revision:r.revision,seoSha256:r.seoSha256,metadata:metadataFor(priorMetadata,r,'accepted')},
      retirement:retirement?{reason:retirement.reason,eventSha256:retirement.eventSha256,...(retirement.target?{target:retirement.target}:{})}:null};
  }));
  const oldRetired=new Map(prior.retired.map(r=>[r.path,r]));
  const retirementRows=sorted(next.retired.filter(r=>stable(oldRetired.get(r.path)??null)!==stable(r)));
  const surfaces=Object.keys(prior.surfaces).sort().flatMap(name=>{
    const before=prior.surfaces[name],after=next.surfaces[name];
    return before.digest===after.digest&&before.rowCount===after.rowCount?[]:
      [{name,before:{digest:before.digest,rowCount:before.rowCount},after:{digest:after.digest,rowCount:after.rowCount}}];
  });
  const affected=changedRows.length+removedRows.length;
  require(affected>NORMAL_LIMIT&&affected<=MAX_ROUTES,'Not a bounded source transition');
  require(next.retired.length<=RETIREMENT_LIMIT&&retirementRows.length<=RETIREMENT_LIMIT,'Source transition retirement budget exceeded');
  const batches=[];
  for(let i=0;i<changedRows.length;i+=NORMAL_LIMIT)batches.push({index:batches.length+1,count:changedRows.slice(i,i+NORMAL_LIMIT).length,routes:changedRows.slice(i,i+NORMAL_LIMIT)});
  const semanticCandidate={...next};
  delete semanticCandidate.capturedAt;
  delete semanticCandidate.sourceEvidenceValidUntil;
  return {format:1,kind:'wakilisha-source-transition-review',
    parentReceiptSha256:sha(priorBytes),parentSourceEpoch:prior.sourceEpoch,candidateSourceEpoch:next.sourceEpoch,
    candidateSemanticSha256:sha(Buffer.from(stable(semanticCandidate))),
    manifest:{before:prior.manifestSha256,after:next.manifestSha256},
    routeCounts:{accepted:prior.routes.length,candidate:next.routes.length,
      added:changedRows.filter(r=>r.change==='added').length,
      changed:changedRows.filter(r=>r.change==='changed').length,removed:removedRows.length,affected},
    retirementCounts:{accepted:prior.retired.length,candidate:next.retired.length,added:retirementRows.length},
    surfaceChanges:surfaces,batches,removedRoutes:removedRows,assets:assetPins(root),
    publicationActivationAuthority:false};
}
function priorMetadataFromPlan(plan){
  const result={};
  for(const batch of plan.batches||[])for(const row of batch.routes||[])if(row.before)result[row.path]=row.before.metadata;
  for(const row of plan.removedRoutes||[])result[row.path]=row.before?.metadata;
  return result;
}
function verifySourceTransitionReview(priorBytes,next,root,planBytes,approvalBytes,pin){
  require(approvalBytes&&HEX.test(pin||'')&&sha(approvalBytes)===pin,'Exact source-transition review file and pin required');
  const supplied=JSON.parse(planBytes.toString('utf8'));
  const priorMetadata=priorMetadataFromPlan(supplied);
  const expected=makeSourceTransitionReview(priorBytes,next,root,priorMetadata);
  require(stable(supplied)===stable(expected),'Reviewed source transition differs from the current receipts or artifacts');
  const approval=JSON.parse(approvalBytes.toString('utf8'));
  require(approval.format===1&&approval.kind==='wakilisha-source-transition-review-approval'&&
    approval.decision==='accepted'&&approval.reviewPlanSha256===sha(planBytes)&&
    approval.parentReceiptSha256===expected.parentReceiptSha256&&
    approval.candidateSemanticSha256===expected.candidateSemanticSha256&&
    typeof approval.reviewer==='string'&&approval.reviewer.trim().length>0&&approval.reviewer.length<=160&&
    typeof approval.reviewedAt==='string'&&Number.isFinite(Date.parse(approval.reviewedAt))&&
    Date.parse(approval.reviewedAt)<=Date.now()+300000&&
    stable(approval.reviewedScope)===stable({routeBatches:expected.batches.length,
      routeRows:expected.routeCounts.added+expected.routeCounts.changed,
      removedRoutes:expected.routeCounts.removed,surfaceChanges:expected.surfaceChanges.length}),
    'Source-transition review decision is incomplete or does not bind the exact packet');
  return {count:expected.routeCounts.added+expected.routeCounts.changed,planSha256:pin};
}
function approveSourceTransition(planFile,approvalFile,reviewer,token){
  const bytes=regular(planFile,48*1024*1024),plan=JSON.parse(bytes.toString('utf8'));
  require(plan.format===1&&plan.kind==='wakilisha-source-transition-review'&&token==='ACCEPT','Source-transition plan and explicit ACCEPT required');
  require(path.isAbsolute(approvalFile)&&!fs.existsSync(approvalFile),'New absolute approval path required');
  require(typeof reviewer==='string'&&reviewer.trim().length>0&&reviewer.length<=160,'Reviewer name required');
  const approval={format:1,kind:'wakilisha-source-transition-review-approval',decision:'accepted',
    reviewPlanSha256:sha(bytes),parentReceiptSha256:plan.parentReceiptSha256,
    candidateSemanticSha256:plan.candidateSemanticSha256,reviewer:reviewer.trim(),
    reviewedAt:new Date().toISOString(),reviewedScope:{routeBatches:plan.batches.length,
      routeRows:plan.routeCounts.added+plan.routeCounts.changed,removedRoutes:plan.routeCounts.removed,
      surfaceChanges:plan.surfaceChanges.length}};
  fs.writeFileSync(approvalFile,JSON.stringify(approval,null,2)+'\n',{flag:'wx',mode:0o600});
  console.log('SOURCE_TRANSITION_REVIEW_APPROVAL='+approvalFile);
  console.log('SOURCE_TRANSITION_REVIEW_APPROVAL_SHA256='+sha(regular(approvalFile)));
}
export function stageReview(priorFile,receiptFile,root,env,archive,priorMetadata){
  const file=env.WAKILISHA_PRESENTATION_REVIEW_FILE,pin=env.WAKILISHA_PRESENTATION_REVIEW_SHA256;
  require(Boolean(file)===Boolean(pin),'Presentation/source-transition review file and pin must be paired');
  const raw=file?regular(file,4*1024*1024):null;
  if(file){const st=fs.statSync(file);require(st.uid===process.getuid()&&!(st.mode&0o077),'Private review file required');}
  const before=regular(priorFile),next=JSON.parse(regular(receiptFile));
  if(raw){
    let supplied;try{supplied=JSON.parse(raw.toString('utf8'));}catch{fail('Invalid review JSON');}
    if(supplied.kind==='wakilisha-source-transition-review-approval'){
      const plan=makeSourceTransitionReview(before,next,root,priorMetadata);
      const planBytes=Buffer.from(JSON.stringify(plan,null,2)+'\n');
      const info=verifySourceTransitionReview(before,next,root,planBytes,raw,pin);
      fs.writeFileSync(path.join(path.dirname(archive),'source-transition-review.json'),planBytes,{flag:'wx',mode:0o600});
      fs.writeFileSync(archive,raw,{flag:'wx',mode:0o600});
      return info;
    }
    const info=verifyReview(before,next,root,raw,pin);
    if(info.planSha256)fs.writeFileSync(archive,raw,{flag:'wx',mode:0o600});
    return info;
  }
  if(changed(JSON.parse(before),next).length>NORMAL_LIMIT){
    let plan;
    try{plan=makeReview(before,next,root);}catch{
      plan=makeSourceTransitionReview(before,next,root,priorMetadata);
      const bytes=Buffer.from(JSON.stringify(plan,null,2)+'\n');
      const unapproved=path.join(path.dirname(archive),'source-transition-review.UNAPPROVED.json');
      fs.writeFileSync(unapproved,bytes,{flag:'wx',mode:0o600});
      console.log('SOURCE_TRANSITION_REVIEW_PLAN='+unapproved);
      console.log('SOURCE_TRANSITION_REVIEW_PLAN_SHA256='+sha(bytes));
      fail('Exact source-transition capacity review required before staging');
    }
    const bytes=Buffer.from(JSON.stringify(plan,null,2)+'\n');
    const unapproved=path.join(path.dirname(archive),'presentation-review.UNAPPROVED.json');
    fs.writeFileSync(unapproved,bytes,{flag:'wx',mode:0o600});
    console.log('PRESENTATION_REVIEW_UNAPPROVED_SHA256='+sha(bytes));
    fail('Exact independent presentation review required before activation; unapproved plan retained');
  }
  return verifyReview(before,next,root,null,null);
}
export function verifyArchivedReview(priorFile,candidate){
  const result=JSON.parse(regular(path.join(candidate,'result.json'))),receiptBytes=regular(path.join(candidate,'candidate-receipt.json'));
  require(result.receiptPin===sha(receiptBytes),'Candidate receipt drift');
  const archive=path.join(candidate,'presentation-review.json'),pin=result.presentationReviewSha256;
  require(Boolean(pin)===fs.existsSync(archive),'Incomplete presentation review archive');
  const reviewBytes=pin?regular(archive,4*1024*1024):null;
  const review=reviewBytes?JSON.parse(reviewBytes.toString('utf8')):null;
  if(review?.kind==='wakilisha-source-transition-review-approval'){
    const planFile=path.join(candidate,'source-transition-review.json');
    require(fs.existsSync(planFile),'Source-transition review packet missing');
    return verifySourceTransitionReview(regular(priorFile),JSON.parse(receiptBytes),path.join(candidate,'dist'),
      regular(planFile,48*1024*1024),reviewBytes,pin);
  }
  return verifyReview(regular(priorFile),JSON.parse(receiptBytes),path.join(candidate,'dist'),reviewBytes,pin);
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const [mode,a,b,c,d]=process.argv.slice(2);
    if(mode==='--verify-stage'&&process.argv.length===5)console.log(JSON.stringify(verifyArchivedReview(a,b)));
    else if(mode==='--approve-source-transition'&&process.argv.length===7)approveSourceTransition(a,b,c,d);
    else fail('Use --verify-stage PRIOR_RECEIPT CANDIDATE or --approve-source-transition PLAN APPROVAL REVIEWER ACCEPT');
  }catch(e){console.error(e.message);process.exitCode=1;}
}
