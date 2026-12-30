// A separately pinned, exact presentation-only transition; never publication authority.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {verifyReceipt} from './verify-governed-publication.mjs';
import {owners,stable} from './governed-publication-lifecycle.mjs';
const HEX=/^[a-f0-9]{64}$/;
const fail=m=>{throw new Error('[presentation-review] '+m)};
const require=(ok,m)=>{if(!ok)fail(m)};
const sha=b=>crypto.createHash('sha256').update(b).digest('hex');
const assets=['assets/logos/wakilisha-favicon.png','assets/logos/wakilisha-organization-logo.png','assets/logos/wakilisha-social-card.png','assets/logos/wakilisha-touch-icon.png','favicon.ico'];
export const NORMAL_LIMIT=100, RETIREMENT_LIMIT=200, MAX_ROUTES=6000;
const REVIEW_BATCH_SIZE=100;
function regular(p,limit=48*1024*1024){const s=fs.lstatSync(p);require(path.isAbsolute(p)&&fs.realpathSync(p)===p&&s.isFile()&&!s.isSymbolicLink()&&s.size<=limit,'Unsafe evidence: '+path.basename(p));return fs.readFileSync(p);}
const sorted=rows=>[...rows].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
function changed(prior,next){const old=new Map(prior.routes.map(r=>[r.path,r]));return sorted(next.routes.filter(r=>stable(old.get(r.path)??null)!==stable(r)));}
function semanticReceipt(receipt){
  const semantic={...receipt};
  delete semantic.capturedAt;delete semantic.sourceEvidenceValidUntil;delete semantic.sourceEpoch;
  semantic.surfaces=Object.fromEntries(Object.entries(receipt.surfaces).map(([name,surface])=>{
    const content={...surface};delete content.sourceEpoch;return [name,content];
  }));
  semantic.retired=receipt.retired.map(semanticRetirement);
  return semantic;
}
// A fresh capture's event hash binds capture time, source epoch and scan proof.
// Keep it pinned in the candidate receipt/evidence, but compare the retirement
// decision itself when reproducing a reviewed semantic transition.
function semanticRetirement({eventSha256,...record}){return record;}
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
function withoutSeo({seoSha256,...row}){return row;}
function manifestMetadata(receipt,bytes,label){
  require(sha(bytes)===receipt.manifestSha256,label+' manifest pin mismatch');
  const metadata=JSON.parse(bytes.toString('utf8'));
  const declared=sorted(receipt.routes.map(withoutSeo));
  require(stable(owners(metadata))===stable(declared),label+' manifest ownership differs from receipt');
  return metadata;
}
const chunks=(rows,size)=>Array.from({length:Math.ceil(rows.length/size)},(_,i)=>rows.slice(i*size,(i+1)*size));
function changedSurfaces(prior,next){
  return [...new Set([...Object.keys(prior.surfaces),...Object.keys(next.surfaces)])].sort()
    .filter(name=>{
      const a=prior.surfaces[name],b=next.surfaces[name];
      return stable(a?{digest:a.digest,rowCount:a.rowCount}:null)!==stable(b?{digest:b.digest,rowCount:b.rowCount}:null);
    })
    .map(name=>({name,before:prior.surfaces[name]?{digest:prior.surfaces[name].digest,rowCount:prior.surfaces[name].rowCount}:null,after:next.surfaces[name]?{digest:next.surfaces[name].digest,rowCount:next.surfaces[name].rowCount}:null}));
}
function changedRetirements(prior,next){
  const old=new Map(prior.retired.map(r=>[r.path,semanticRetirement(r)]));
  const freshRows=next.retired.map(semanticRetirement),fresh=new Map(freshRows.map(r=>[r.path,r]));
  const added=sorted(freshRows.filter(r=>!old.has(r.path)));
  const removed=sorted([...old.values()].filter(r=>!fresh.has(r.path)));
  const changedRows=sorted(freshRows.filter(r=>old.has(r.path)&&stable(old.get(r.path))!==stable(r)))
    .map(after=>({path:after.path,before:old.get(after.path),after}));
  return {added,removed,changed:changedRows};
}
function routeReviewRows(prior,next,beforeMetadata,afterMetadata){
  const old=new Map(prior.routes.map(r=>[r.path,r])),fresh=new Map(next.routes.map(r=>[r.path,r]));
  const candidateChanges=changed(prior,next);
  const removed=sorted(prior.routes.filter(r=>!fresh.has(r.path)));
  const rows=[
    ...candidateChanges.map(after=>({
      path:after.path,change:old.has(after.path)?'changed':'added',
      before:old.has(after.path)?{route:old.get(after.path),metadata:beforeMetadata[after.path]}:null,
      after:{route:after,metadata:afterMetadata[after.path]},
    })),
    ...removed.map(before=>({
      path:before.path,change:'removed',before:{route:before,metadata:beforeMetadata[before.path]},after:null,
    })),
  ].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  return {rows,candidateChanges};
}
export function makeSourceTransitionReview(priorBytes,next,root,beforeManifestBytes,afterManifestBytes,candidateReceiptBytes=Buffer.from(JSON.stringify(next,null,2)+'\n')){
  const prior=JSON.parse(priorBytes);verifyReceipt(prior,'accepted source-transition parent');verifyReceipt(next,'source-transition candidate');
  require(stable(JSON.parse(candidateReceiptBytes.toString('utf8')))===stable(next),'Candidate receipt bytes differ from parsed candidate');
  require(prior.publicationActivationAuthority===false&&next.publicationActivationAuthority===false,'Invalid authority');
  require(prior.sourceEpoch!==next.sourceEpoch,'Source transition requires a new source epoch');
  require(prior.retired.length<=RETIREMENT_LIMIT&&next.retired.length<=RETIREMENT_LIMIT,'Source-transition retirement budget exceeded');
  const beforeMetadata=manifestMetadata(prior,beforeManifestBytes,'Accepted');
  const afterMetadata=manifestMetadata(next,afterManifestBytes,'Candidate');
  const {rows,candidateChanges}=routeReviewRows(prior,next,beforeMetadata,afterMetadata);
  require(rows.length>0||changedSurfaces(prior,next).length>0||stable(prior.retired)!==stable(next.retired),'No source transition to review');
  const surfaceChanges=changedSurfaces(prior,next);
  const retirementChanges=changedRetirements(prior,next);
  const plan={
    format:1,kind:'wakilisha-exact-source-transition-review',
    parentReceiptSha256:sha(priorBytes),candidateSemanticReceiptSha256:sha(Buffer.from(stable(semanticReceipt(next)))),
    parentSourceEpoch:prior.sourceEpoch,
    manifests:{before:prior.manifestSha256,after:next.manifestSha256},
    routes:{accepted:prior.routes.length,candidate:next.routes.length,added:candidateChanges.filter(r=>!prior.routes.some(p=>p.path===r.path)).length,changed:candidateChanges.filter(r=>prior.routes.some(p=>p.path===r.path)).length,removed:rows.filter(r=>r.change==='removed').length,sectionSize:REVIEW_BATCH_SIZE,sections:chunks(rows,REVIEW_BATCH_SIZE).map((section,index)=>({number:index+1,firstPath:section[0].path,lastPath:section.at(-1).path,changes:section}))},
    sourceSurfaces:surfaceChanges,
    retirements:retirementChanges,
    assets:assetPins(root),
    publicationActivationAuthority:false,
  };
  return plan;
}
function verifySourceTransitionApprovalObject(approval,planSha256){
  require(approval.format===1&&approval.kind==='wakilisha-source-transition-review-approval'&&approval.publicationActivationAuthority===false,'Invalid source-transition decision');
  require(approval.planSha256===planSha256,'Source-transition decision is for a different packet');
  require(approval.decision==='accepted'&&approval.scope==='entire-source-transition','Whole-transition acceptance is required');
  require(typeof approval.reviewer==='string'&&approval.reviewer.trim().length>0&&approval.reviewer.trim().length<=120,'Reviewer identity required');
  require(typeof approval.acceptedAt==='string'&&Number.isFinite(Date.parse(approval.acceptedAt)),'Decision timestamp required');
  return approval;
}
function verifySourceTransitionApproval(approvalBytes,approvalPin,planBytes){
  require(HEX.test(approvalPin||'')&&sha(approvalBytes)===approvalPin,'Exact source-transition decision pin required');
  const approval=JSON.parse(approvalBytes.toString('utf8'));
  require(Buffer.from(JSON.stringify(approval,null,2)+'\n').equals(approvalBytes),'Source-transition decision must use its canonical file format');
  return verifySourceTransitionApprovalObject(approval,sha(planBytes));
}
export function createSourceTransitionApproval(planBytes,reviewer,acceptedAt=new Date().toISOString()){
  const plan=JSON.parse(planBytes.toString('utf8'));
  require(plan.format===1&&plan.kind==='wakilisha-exact-source-transition-review'&&plan.publicationActivationAuthority===false,'Invalid source-transition packet');
  require(typeof reviewer==='string'&&reviewer.trim().length>0&&reviewer.trim().length<=120,'Reviewer identity required');
  require(typeof acceptedAt==='string'&&Number.isFinite(Date.parse(acceptedAt)),'Decision timestamp required');
  return {format:1,kind:'wakilisha-source-transition-review-approval',planSha256:sha(planBytes),decision:'accepted',scope:'entire-source-transition',reviewer:reviewer.trim(),acceptedAt,publicationActivationAuthority:false};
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
export function stageReview(priorFile,receiptFile,root,env,archive,acceptedManifestFile,candidateManifestFile){
  const file=env.WAKILISHA_PRESENTATION_REVIEW_FILE,pin=env.WAKILISHA_PRESENTATION_REVIEW_SHA256;
  require(Boolean(file)===Boolean(pin),'Presentation review file and pin must be paired');
  const raw=file?regular(file,4*1024*1024):null;
  if(file){const s=fs.statSync(file);require(s.uid===process.getuid()&&!(s.mode&0o077),'Private presentation review required');}
  const before=regular(priorFile),receiptBytes=regular(receiptFile),next=JSON.parse(receiptBytes);
  const beforeManifest=regular(acceptedManifestFile),afterManifest=regular(candidateManifestFile);
  const sourcePlan=()=>makeSourceTransitionReview(before,next,root,beforeManifest,afterManifest,receiptBytes);
  const planBytes=plan=>{
    const bytes=Buffer.from(JSON.stringify(plan,null,2)+'\n');
    require(bytes.length<=16*1024*1024,'Source-transition review packet exceeds 16 MiB');
    return bytes;
  };
  const writeUnapproved=(plan,name,message)=>{
    const bytes=planBytes(plan),unapproved=path.join(path.dirname(archive),name);
    fs.writeFileSync(unapproved,bytes,{flag:'wx',mode:0o600});
    console.log('SOURCE_TRANSITION_REVIEW_FILE='+unapproved);
    console.log('SOURCE_TRANSITION_REVIEW_SHA256='+sha(bytes));
    fail(message);
  };
  if(raw){
    let submitted;
    try{submitted=JSON.parse(raw.toString('utf8'));}catch{fail('Invalid independent review input');}
    if(submitted?.kind==='wakilisha-source-transition-review-approval'){
      const plan=sourcePlan(),bytes=planBytes(plan),digest=sha(bytes);
      const approval=verifySourceTransitionApproval(raw,pin,bytes);
      const record={format:1,kind:'wakilisha-source-transition-review-record',planSha256:digest,approvalFileSha256:pin,plan,approval,publicationActivationAuthority:false};
      const recordBytes=planBytes(record);
      fs.writeFileSync(archive,recordBytes,{flag:'wx',mode:0o600});
      return {count:routeReviewRows(JSON.parse(before),next,JSON.parse(beforeManifest),JSON.parse(afterManifest)).candidateChanges.length,planSha256:sha(recordBytes)};
    }
  }
  if(!raw&&changed(JSON.parse(before),next).length>NORMAL_LIMIT){
    let plan;
    try{
      plan=makeReview(before,next,root);
    }catch(error){
      plan=sourcePlan();
      writeUnapproved(plan,'source-transition-review.UNAPPROVED.json','One exact source-transition decision required before activation; packet retained');
    }
    const bytes=planBytes(plan),unapproved=path.join(path.dirname(archive),'presentation-review.UNAPPROVED.json');
    fs.writeFileSync(unapproved,bytes,{flag:'wx',mode:0o600});
    console.log('PRESENTATION_REVIEW_UNAPPROVED_SHA256='+sha(bytes));
    fail('Exact independent presentation review required before activation; unapproved plan retained');
  }
  const info=verifyReview(before,next,root,raw,pin);
  if(info.planSha256)fs.writeFileSync(archive,raw,{flag:'wx',mode:0o600});
  return info;
}
export function verifyArchivedReview(priorFile,candidate){
  const result=JSON.parse(regular(path.join(candidate,'result.json'))),receiptBytes=regular(path.join(candidate,'candidate-receipt.json'));
  require(result.receiptPin===sha(receiptBytes),'Candidate receipt drift');
  const archive=path.join(candidate,'presentation-review.json'),pin=result.presentationReviewSha256;
  require(Boolean(pin)===fs.existsSync(archive),'Incomplete presentation review archive');
  const before=regular(priorFile),next=JSON.parse(receiptBytes),root=path.join(candidate,'dist');
  if(pin){
    const reviewBytes=regular(archive,16*1024*1024),review=JSON.parse(reviewBytes.toString('utf8'));
    if(review?.kind==='wakilisha-source-transition-review-record'){
      require(review.format===1&&review.publicationActivationAuthority===false,'Invalid source-transition review record');
      const plan=review.plan,planBytes=Buffer.from(JSON.stringify(plan,null,2)+'\n');
      require(review.planSha256===sha(planBytes),'Source-transition packet digest mismatch');
      const approvalBytes=Buffer.from(JSON.stringify(review.approval,null,2)+'\n');
      require(review.approvalFileSha256===sha(approvalBytes),'Archived source-transition decision digest mismatch');
      verifySourceTransitionApprovalObject(review.approval,review.planSha256);
    const beforeManifest=regular(path.join(path.dirname(priorFile),'dist','seo-metadata-manifest.json'));
    const afterManifest=regular(path.join(root,'seo-metadata-manifest.json'));
    const expected=makeSourceTransitionReview(before,next,root,beforeManifest,afterManifest,receiptBytes);
      require(stable(plan)===stable(expected),'Source-transition packet differs from accepted/candidate bytes');
      require(sha(reviewBytes)===pin,'Source-transition review record digest mismatch');
      return {count:routeReviewRows(JSON.parse(before),next,JSON.parse(beforeManifest),JSON.parse(afterManifest)).candidateChanges.length,planSha256:pin};
    }
  }
  return verifyReview(before,next,root,pin?regular(archive,4*1024*1024):null,pin);
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{
    const [mode,...args]=process.argv.slice(2);
    if(mode==='--verify-stage'&&args.length===2)console.log(JSON.stringify(verifyArchivedReview(args[0],args[1])));
    else if(mode==='--approve-source-transition'&&args.length===4){
      const [planPath,approvalPath,reviewer,confirmation]=args;
      require(confirmation==='ACCEPT','Type ACCEPT to record whole-transition approval');
      const bytes=regular(planPath,16*1024*1024),approval=createSourceTransitionApproval(bytes,reviewer);
      const out=Buffer.from(JSON.stringify(approval,null,2)+'\n');
      require(path.isAbsolute(approvalPath),'Absolute approval output path required');
      fs.writeFileSync(approvalPath,out,{flag:'wx',mode:0o600});
      console.log('SOURCE_TRANSITION_APPROVAL_SHA256='+sha(out));
    }else fail('Use --verify-stage PRIOR_RECEIPT CANDIDATE or --approve-source-transition PLAN APPROVAL REVIEWER ACCEPT');
  }catch(e){console.error(e.message);process.exitCode=1;}
}
