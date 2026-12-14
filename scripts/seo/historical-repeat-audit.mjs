// Read-only audit of historical accepted bytes, not current activation authority.
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import assert from 'node:assert/strict';
const [repo,candidate,priorPath,evidencePath]=process.argv.slice(2);
const load=(f)=>import(pathToFileURL(path.join(repo,'scripts/seo',f)).href);
const {verifyManagedScan,verifyProjectionBinding,validateReplay}=await load('collect-governed-managed-sql.mjs');
const {verifyReceipt,differences,extractSeo,SURFACES}=await load('verify-governed-publication.mjs');
const {stable,sha}=await load('governed-publication-lifecycle.mjs');
const {assembleManagedProjection}=await load('assemble-governed-publication-projection.mjs');
const {retirementBasis}=await load('governed-publication-stage.mjs');
const {readInventory,auditInventory,routeFile,renderRetirementLocations}=await load('governed-artifact-inventory.mjs');
const read=(p)=>fs.readFileSync(p), json=p=>JSON.parse(read(p));
const e=json(evidencePath), root=path.join(candidate,'dist'), r=json(path.join(candidate,'candidate-receipt.json'));
const c=json(path.join(candidate,'capture.json')), a=json(path.join(candidate,'activation-source.json'));
const check=(x,m)=>assert.ok(x,m);
for(const [x,stamp] of [[c,e.stageCapturedAt],[a,e.independentActivationCapturedAt]]){
  check(x.format===1&&x.kind==='wakilisha-governed-public-projection'&&x.publicationActivationAuthority===false,'Unexpected historical projection');
  verifyManagedScan(x.first);verifyManagedScan(x.second);verifyProjectionBinding(x);
  const replay=validateReplay(x.first,x.second);
  check(x.validUntil===replay.validUntil&&x.second.sourceEpoch===e.sourceEpoch&&x.second.capturedAt===stamp,'Historical replay mismatch');
  check(sha(stable(x.metadata))===x.metadataSha256&&sha(stable(x.article.stories))===x.articleSha256,'Projection content digest mismatch');
}
check(c.metadataSha256===a.metadataSha256&&c.articleSha256===a.articleSha256&&stable(c.metadata)===stable(a.metadata)&&stable(c.article.stories)===stable(a.article.stories),'Activation source drift');
verifyReceipt(r,'historical accepted receipt');
const mb=read(path.join(root,'seo-metadata-manifest.json')),m=JSON.parse(mb);
check(sha(mb)===r.manifestSha256&&r.manifestSha256===e.manifestSha256&&stable(m)===stable(c.metadata),'Rendered manifest differs from capture');
check(r.capturedAt===c.second.capturedAt&&r.sourceEvidenceValidUntil===c.validUntil&&r.sourceEpoch===e.sourceEpoch,'Historical receipt freshness binding mismatch');
for(const s of SURFACES){check(r.surfaces[s].digest===c.second.surfaces[s].digest&&r.surfaces[s].rowCount===c.second.surfaces[s].rowCount,'Source surface mismatch '+s);}
const priorBytes=read(priorPath),prior=JSON.parse(priorBytes);
verifyReceipt(prior,'accepted parent');
const priorManifest=read(path.join(path.dirname(priorPath),'dist','seo-metadata-manifest.json'));
check(sha(priorBytes)===e.parentReceiptSha256&&sha(priorManifest)===prior.manifestSha256,'Accepted parent binding mismatch');
const eventPath=path.join(candidate,'retirement-evidence.json'), pinPath=path.join(candidate,'retirement-evidence-pin.json');
check(fs.existsSync(eventPath)===fs.existsSync(pinPath),'Incomplete retirement evidence archive');
let eventEnvelope,eventEnvelopeSha256;
if(fs.existsSync(eventPath)){
  const eventBytes=read(eventPath),pin=json(pinPath);
  check(pin.publicationActivationAuthority===false&&sha(eventBytes)===pin.sha256&&pin.sha256===e.retirementEvidenceSha256,'Archived retirement evidence pin mismatch');
  eventEnvelope=JSON.parse(eventBytes);eventEnvelopeSha256=sha(stable(eventEnvelope));
  if(eventEnvelope.sourceEvidence){
    const proof=eventEnvelope.sourceEvidence;check(proof.acceptedReceiptSha256===e.parentReceiptSha256&&proof.sourceEpoch===c.second.sourceEpoch,'Historical retirement source authority mismatch');
    validateReplay(c.second,proof.observedScan);
    const review=retirementBasis(prior,c.metadata,proof);check(review.complete&&stable(review.envelope)===stable(eventEnvelope),'Historical retirement basis changed');
  }
}else check(e.retirementEvidenceSha256===null,'Missing independently accepted event envelope');
const scanBytes=read(path.join(candidate,'second-scan.json')),result=json(path.join(candidate,'result.json'));
check((result.retirementEvidenceSha256??null)===e.retirementEvidenceSha256,'Stage retirement envelope pin mismatch');
check(sha(scanBytes)===result.scanPin&&stable(JSON.parse(scanBytes))===stable(c.second),'Retained scan mismatch');
const projectionBytes=read(path.join(candidate,'projection.json'));check(sha(projectionBytes)===result.projectionPin,'Retained projection pin mismatch');
const projected=assembleManagedProjection({capture:c,acceptedManifest:JSON.parse(priorManifest),secondSha:result.scanPin,now:Date.parse(e.recordedActivationAt),acceptedReceipt:prior,eventEnvelope,eventEnvelopeSha256});
check(stable(projected)===stable(JSON.parse(projectionBytes)),'Historical assembly differs');
// The comparator returns legitimate changes for a new epoch and throws on
// illegal transitions. Only same-epoch reuse must have zero differences.
const changes=differences(prior,r);
const {verifyArchivedReview}=await load('governed-presentation-review.mjs');
const presentation=verifyArchivedReview(priorPath,candidate);
if(presentation.planSha256)check(e.presentationReviewSha256===presentation.planSha256&&e.changedRoutesObserved===presentation.count&&/^[a-f0-9]{64}$/.test(e.presentationBatchesSha256||''),'Historical presentation evidence mismatch');
if(prior.sourceEpoch===r.sourceEpoch)check(changes.length===0,'Same-epoch historical receipt changed');
check(stable(projected.lifecycle.retired)===stable(r.retired),'Historical retirement transition differs');
const i=readInventory(root);check(i&&i.sourceEpoch===e.sourceEpoch&&i.manifestSha256===e.manifestSha256,'Inventory binding mismatch');
check(auditInventory(root,i)===e.routes,'Historical HTML/sitemap inventory mismatch');
for(const row of r.routes){check(extractSeo(read(path.join(root,routeFile(row.path))).toString('utf8'),row.path)===row.seoSha256,'SEO digest mismatch '+row.path);}
for(const row of r.retired){check(!fs.existsSync(path.join(root,routeFile(row.path)))&&!Object.hasOwn(m,row.path),'Retired route still present');}
check(read(path.join(candidate,'retirements.conf')).toString()===renderRetirementLocations(r),'Historical retirement plan mismatch');
// The source deadline is intentionally historical. Never fake the clock or extend it.
const t=Date.parse(e.recordedActivationAt);check(Number.isFinite(t)&&Date.parse(a.second.capturedAt)<=t&&t<Date.parse(c.validUntil)&&t<Date.parse(a.validUntil),'Activation outside historical validity');
console.log('HISTORICAL_JS_SOURCE_AND_ARTIFACT=PASS');
