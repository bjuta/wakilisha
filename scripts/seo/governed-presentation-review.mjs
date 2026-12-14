// A separately pinned, exact presentation-only transition; never publication authority.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {verifyReceipt} from './verify-governed-publication.mjs';
import {stable} from './governed-publication-lifecycle.mjs';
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
export function stageReview(priorFile,receiptFile,root,env,archive){
  const file=env.WAKILISHA_PRESENTATION_REVIEW_FILE,pin=env.WAKILISHA_PRESENTATION_REVIEW_SHA256;
  require(Boolean(file)===Boolean(pin),'Presentation review file and pin must be paired');
  const raw=file?regular(file,4*1024*1024):null;
  if(file){const s=fs.statSync(file);require(s.uid===process.getuid()&&!(s.mode&0o077),'Private presentation review required');}
  const before=regular(priorFile),next=JSON.parse(regular(receiptFile));
  if(!raw&&changed(JSON.parse(before),next).length>NORMAL_LIMIT){
    const plan=makeReview(before,next,root);
    const bytes=Buffer.from(JSON.stringify(plan,null,2)+'\n');
    const unapproved=path.join(path.dirname(archive),'presentation-review.UNAPPROVED.json');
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
  return verifyReview(regular(priorFile),JSON.parse(receiptBytes),path.join(candidate,'dist'),pin?regular(archive,4*1024*1024):null,pin);
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  try{const [mode,prior,candidate]=process.argv.slice(2);require(mode==='--verify-stage'&&process.argv.length===5,'Use --verify-stage PRIOR_RECEIPT CANDIDATE');console.log(JSON.stringify(verifyArchivedReview(prior,candidate)));}catch(e){console.error(e.message);process.exitCode=1;}
}
