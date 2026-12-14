#!/usr/bin/env node
// Out-of-band, zero-network SEO source assembly. Not an activation authority.
// Input files are captured separately, independently pinned and publication-safe.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { verifyManagedScan, validateReplay, verifyProjectionBinding } from "./collect-governed-managed-sql.mjs";
import { PUBLICATION_EVIDENCE_PROTOCOL, assertPublicationFresh } from "./governed-publication-evidence.mjs";
import { owners, planLifecycle, planLegacyAdoption, stable as lifecycleStable, sha as lifecycleSha } from "./governed-publication-lifecycle.mjs";
import { verifyReceipt } from "./verify-governed-publication.mjs";

const SITE = "https://wakilisha.africa";
const HEX = /^[a-f0-9]{64}$/;
const EXPECTED_ROLE = "supabase_read_only_user";
const MANIFEST_MIN = 3000;
const MANIFEST_MAX = 6000;
const ARTICLE_MAX = 500;

function fail(message) { throw new Error("[governed-projection] " + message); }
function sha(bytes) { return crypto.createHash("sha256").update(bytes).digest("hex"); }
function pinned(filename, pin, label, maxBytes = 24*1024*1024) {
  if (!path.isAbsolute(filename) || typeof pin !== "string" || !HEX.test(pin))
    fail("Missing independently pinned absolute input: " + label);
  const stat = fs.lstatSync(filename,{throwIfNoEntry:false});
  if (!stat?.isFile() || stat.isSymbolicLink() || stat.size < 2 || stat.size > maxBytes)
    fail("Missing, unsafe or oversized input: " + label);
  const bytes = fs.readFileSync(filename);
  if (sha(bytes) !== pin) fail("SHA-256 pin mismatch: " + label);
  try {return JSON.parse(bytes.toString("utf8"));} catch {fail("Invalid JSON input: " + label);}
}
function stableJson(value) {
  if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean")
    return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(stableJson).join(",") + "]";
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype)
    return "{" + Object.keys(value).sort().map(k=>JSON.stringify(k)+":"+stableJson(value[k])).join(",") + "}";
  fail("Noncanonical source scan value");
}
function time(value,label) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value))
    fail("Invalid source capture timestamp: "+label);
  const parsed=Date.parse(value);
  if (!Number.isFinite(parsed)) fail("Invalid source capture time: "+label);
  return parsed;
}
function scanReceipt(scan,label) {
  try { return verifyManagedScan(scan); }
  catch (error) { fail("Invalid managed source receipt (" + label + "): " + error.message); }
}
function captureWrapper(raw,label) {
  if (!raw || typeof raw !== "object" ||
      raw.httpStatus !== 200 || raw.projectRef !== "pgzizndxdyhqmtyywjmt" ||
      typeof raw.capturedAt !== "string" || !raw.response) {
    fail("Invalid public API capture envelope: "+label);
  }
  time(raw.capturedAt,label);
  return raw.response;
}
// The public /magazine listing can call publish_due_article_publications.
// It is NOT a read-only publication-capture source. Instead, the approved
// managed reader executes this one SELECT against immutable active snapshots.
function managedMagazineSql(includeBody = false, includeAuthors = false) {
  if(includeAuthors&&!includeBody) fail("Author paths require published body protocol");
  const protocol=includeAuthors?'wk-governed-magazine-managed-read-v3':includeBody?'wk-governed-magazine-managed-read-v2':'wk-governed-magazine-managed-read-v1';
  const bodyColumn=includeBody?", coalesce(content_html,'') AS content_html":"";
  const bodyField=includeBody?",'contentHtml',content_html":"";
  const authorColumns=includeAuthors?",article_id::text AS article_id,version_id::text AS version_id":"";
  const authorFields=includeAuthors?",'articleId',article_id,'versionId',version_id,'authorPersonId',person_id,'authorPersonPath',person_path,'authorOrganizationId',organization_id,'authorOrganizationPath',organization_path":"";
  const attributed=includeAuthors?`, attributed AS (
    SELECT p.*,a."personId" AS person_id,a."personPath" AS person_path,
      a."organizationId" AS organization_id,a."organizationPath" AS organization_path
    FROM published p JOIN jsonb_to_recordset((SELECT data->'articleAuthors' FROM resolver))
      AS a("snapshotId" text,"articleId" text,"versionId" text,"slug" text,"personId" text,"personPath" text,"organizationId" text,"organizationPath" text)
    ON a."snapshotId"=p.id AND a."articleId"=p.article_id AND a."versionId"=p.version_id AND a.slug=p.slug
  )`:"";
  const rows=includeAuthors?'attributed':'published';
  const budgetStart=includeBody?"CASE WHEN (SELECT coalesce(sum(octet_length(content_html)),0) FROM published)<=4194304 AND NOT EXISTS (SELECT 1 FROM published WHERE octet_length(content_html)>262144 OR btrim(content_html)='') THEN ":"";
  const budgetEnd=includeBody?" ELSE NULL END":"";
  return `/* WAKILISHA governed magazine source: single read-only statement.
     Run only through Supabase managed --read-only --remote=pgzizndxdyhqmtyywjmt.
     No publish_due_article_publications, no calls to public-content-read. */
WITH published AS (
  SELECT id::text AS id, slug, title, author,
         coalesce(nullif(btrim(seo->>'description'), ''), excerpt, '') AS dek,
         to_char(published_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS date,
         coalesce(hero_image_url, '') AS hero_url${bodyColumn}${authorColumns}
  FROM public.wk_article_publication_snapshots
  WHERE is_active = true AND wp_status = 'publish'
  ORDER BY slug, id LIMIT 501
)${attributed}
SELECT jsonb_build_object(
  'protocol','${protocol}',
  'projectRef','pgzizndxdyhqmtyywjmt',
  'role',current_user,
  'transactionReadOnly',current_setting('transaction_read_only'),
  'capturedAt',to_char(statement_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
  'count',(SELECT count(*)::int FROM published),
  'stories',${budgetStart}coalesce((SELECT jsonb_agg(jsonb_build_object(
    'id',id,'slug',slug,'title',title,'author',author,
    'dek',dek,'date',date,'heroUrl',hero_url${bodyField}${authorFields}) ORDER BY slug, id) FROM ${rows}),'[]'::jsonb)${budgetEnd}
) AS evidence;`;
}
function verifyManagedMagazineEvidence(raw) {
  let record = raw;
  if (record && typeof record === "object" && !Array.isArray(record) &&
      Array.isArray(record.result)) record = record.result;
  if (Array.isArray(record)) {
    if (record.length !== 1) fail("Managed Magazine SQL must return exactly one row");
    record = record[0];
  }
  if (record?.evidence) record = record.evidence;
  if (typeof record === "string") {
    try {record=JSON.parse(record);} catch {fail("Invalid managed Magazine JSON");}
  }
  if (!record || typeof record !== "object" ||
      !["wk-governed-magazine-managed-read-v1","wk-governed-magazine-managed-read-v2","wk-governed-magazine-managed-read-v3"].includes(record.protocol) ||
      record.projectRef !== "pgzizndxdyhqmtyywjmt" ||
      record.role !== EXPECTED_ROLE || record.transactionReadOnly !== "on" ||
      !Number.isSafeInteger(record.count) || record.count < 1 || record.count > ARTICLE_MAX ||
      !Array.isArray(record.stories) || record.stories.length !== record.count) {
    fail("Managed Magazine capture is incomplete, oversized or not from approved read-only role");
  }
  time(record.capturedAt,"managed-magazine");
  const seen = new Set();
  const authorProtocol=record.protocol==='wk-governed-magazine-managed-read-v3';
  const bodyProtocol=authorProtocol||record.protocol==='wk-governed-magazine-managed-read-v2';
  let totalBody=0;
  for (const row of record.stories) {
    if(bodyProtocol){
      const keys=['id','slug','title','author','dek','date','heroUrl','contentHtml',...(authorProtocol?['articleId','versionId','authorPersonId','authorPersonPath','authorOrganizationId','authorOrganizationPath']:[])];
      if(!row||Object.keys(row).length!==keys.length||!keys.every(k=>Object.hasOwn(row,k))||typeof row.contentHtml!=='string'||!row.contentHtml.trim()||Buffer.byteLength(row.contentHtml)>262144)fail('Missing, unrestricted or oversized published Article body');
      if(authorProtocol){
        const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(v);
        const pair=(id,p,prefix)=>id===null&&p===null||uuid(id)&&typeof p==='string'&&p.startsWith(prefix)&&/^[a-z0-9][a-z0-9_-]*$/.test(p.slice(prefix.length));
        if(!uuid(row.id)||!uuid(row.articleId)||!uuid(row.versionId)||
           !pair(row.authorPersonId,row.authorPersonPath,'/people/')||!pair(row.authorOrganizationId,row.authorOrganizationPath,'/organizations/')||
           (row.authorPersonId!==null&&row.authorOrganizationId!==null))fail('Invalid typed Article author authority');
      }
      totalBody+=Buffer.byteLength(row.contentHtml);
      if(totalBody>4194304)fail('Published Article body payload exceeds budget');
    }else if(row&&['contentHtml','articleId','versionId','authorPersonId','authorPersonPath','authorOrganizationId','authorOrganizationPath'].some(k=>Object.hasOwn(row,k)))fail('Article body/identity requires the versioned source protocol');
    const slug=String(row?.slug||"");
    if (!/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(slug) || seen.has(slug) ||
        !/^[a-f0-9-]{36}$/.test(String(row?.id||"")) ||
        !String(row?.title||"").trim() || !String(row?.author||"").trim()) {
      fail("Managed Magazine capture contains duplicate, invalid or unpublished Article identity");
    }
    seen.add(slug);
  }
  return record;
}

// Both publication revision and public target identity must agree with the same manifest.
function validateManagedArticleAttribution(article, metadata) {
  if(article.protocol!=='wk-governed-magazine-managed-read-v3')return;
  for(const row of article.stories){
    const entry=metadata['/magazine/'+row.slug];
    if(!entry||entry.sourceTable!=='wk_article_publication_snapshots'||entry.sourceId!==row.id||entry.subjectId!==row.articleId||entry.revisionId!==row.versionId)fail('Article attribution snapshot mismatch: '+row.slug);
    for(const [p,id,table] of [[row.authorPersonPath,row.authorPersonId,'public_person'],[row.authorOrganizationPath,row.authorOrganizationId,'public_organization']]){
      if(p!==null&&(!Object.hasOwn(metadata,p)||metadata[p].sourceTable!==table||metadata[p].sourceId!==id))fail('Article attribution target mismatch: '+row.slug);
    }
  }
}

function validPublicPath(p) {
  return typeof p === "string" && /^\/[a-zA-Z0-9/._-]{0,319}$/.test(p) &&
    !p.includes("//") && (p === "/" || !p.endsWith("/")) &&
    !p.split("/").some(x=>x==="."||x==="..") &&
    !/^\/(?:admin|auth|settings|preview|following|messages|profile)(?:\/|$)/.test(p);
}

function assemble({first,second,metaCapture,articleCapture,acceptedManifest,secondSha,now=Date.now()}) {
  scanReceipt(first,"first"); scanReceipt(second,"second");
  const replay=validateReplay(first,second);
  if (now<time(second.capturedAt,"second")) fail("Assembly clock precedes second capture");
  assertPublicationFresh(replay.validUntil,now);
  const article=verifyManagedMagazineEvidence(articleCapture);
  const metatime=time(metaCapture.capturedAt,"metadata");
  const articletime=time(article.capturedAt,"magazine");
  for (const t of [metatime,articletime]) {
    if (t < time(first.capturedAt,"first") || t > time(second.capturedAt,"second"))
      fail("Public API capture outside two trusted managed source reads");
  }
  const meta=captureWrapper(metaCapture,"metadata");
  if (meta.ok !== true || !meta.data || typeof meta.data.metadata !== "object" ||
      !meta.data.metadata || Array.isArray(meta.data.metadata) ||
      !Number.isSafeInteger(meta.data.count) || meta.data.count !== Object.keys(meta.data.metadata).length) {
    fail("Untrusted or incomplete live SEO metadata listing");
  }
  const metadata=meta.data.metadata;
  return assembleProjectionData({metadata,article,acceptedManifest,second,secondSha,replay});
}

function assembleProjectionData({metadata,article,acceptedManifest,second,secondSha,replay,lifecycle=null}) {
  if (Object.keys(metadata).length < MANIFEST_MIN || Object.keys(metadata).length > MANIFEST_MAX)
    fail("Out-of-range complete public metadata inventory");
  for (const [route,entry] of Object.entries(metadata)) {
    if (!validPublicPath(route) || !entry || typeof entry !== "object" ||
        typeof entry.title !== "string" || !entry.title.trim() ||
        (entry.sourceTable && !entry.sourceId)) {
      fail("Invalid current public route metadata: "+route);
    }
  }
  const old=acceptedManifest;
  if (!old || typeof old !== "object" || Array.isArray(old) ||
      Object.keys(old).length < MANIFEST_MIN || Object.keys(old).length > MANIFEST_MAX)
    fail("Invalid independently accepted baseline metadata");
  const missing=Object.keys(old).filter(x=>!Object.hasOwn(metadata,x));
  if (missing.length && (!lifecycle?.complete || missing.some(route=>!lifecycle.retired.some(r=>r.path===route)))) {
    fail("Public route retirement needs independently accepted 410/308 publication authority; first missing route: "+missing[0]+" (total="+missing.length+")");
  }
  validateManagedArticleAttribution(article,metadata);
  const stories=article.stories;
  if (!Array.isArray(stories) || stories.length < 1 || stories.length > ARTICLE_MAX)
    fail("Incomplete current published Magazine list");
  const published=new Set();
  for (const row of stories) {
    const slug=String(row?.slug||"");
    const route="/magazine/"+slug;
    const entry=metadata[route];
    const selected=String(row?.heroUrl||"");
    if (!/^[a-z0-9]+(?:[-_][a-z0-9]+)*$/.test(slug) || published.has(slug) ||
        !entry || entry.sourceTable !== "wk_article_publication_snapshots" ||
        String(entry.sourceId||"") !== String(row.id||"") ||
        String(row.title||"").trim() === "" ||
        (selected && String(entry.image||"") !== selected)) {
      fail("Published Article/source snapshot/selected image divergence: "+slug);
    }
    published.add(slug);
  }
  for (const [route,entry] of Object.entries(metadata)) {
    if (entry.sourceTable === "wk_article_publication_snapshots" &&
        (!route.startsWith("/magazine/") || !published.has(route.slice("/magazine/".length)))) {
      fail("Published Article metadata has no matching active snapshot list row: "+route);
    }
  }
  const structuredFor=table=>Object.fromEntries(Object.entries(metadata).filter(([,entry])=>entry.sourceTable===table && entry.structured && typeof entry.structured==="object").map(([route,entry])=>[route,entry.structured]));
  return {
    format:2,origin:SITE,complete:true,
    publicationEvidenceProtocol:PUBLICATION_EVIDENCE_PROTOCOL,
    sourceEvidenceValidUntil:replay.validUntil,
    capturedAt:second.capturedAt,
    sourceEpoch:second.sourceEpoch,sourceScanSha256:secondSha,
    metadata,articles:stories,
    artists:structuredFor("registry_artists"),releases:structuredFor("registry_releases"),tracks:structuredFor("registry_tracks"),charts:structuredFor("wk_chart_editions_v2"),
    nonCanonicalPaths:[],
    ...(lifecycle ? {lifecycle} : {}),
    publicationActivationAuthority:false,
    generatedFrom:"managed-source-replay-and-readonly-publication-projections",
  };
}
function assembleManagedProjection({capture,acceptedManifest,secondSha,now=Date.now(),acceptedReceipt,legacyAdoption,eventEnvelope,eventEnvelopeSha256}) {
  if (capture?.format!==1 || capture.kind!=="wakilisha-governed-public-projection" || capture.publicationActivationAuthority!==false ||
      !capture.metadata || typeof capture.metadata!=="object" || Array.isArray(capture.metadata) ||
      sha(stableJson(capture.metadata))!==capture.metadataSha256) fail("Invalid pinned managed public projection");
  verifyProjectionBinding(capture);
  const {first,second}=capture;
  scanReceipt(first,"first"); scanReceipt(second,"second");
  const replay=validateReplay(first,second);
  if (capture.validUntil!==replay.validUntil || now<time(second.capturedAt,"second")) fail("Invalid managed projection replay time");
  assertPublicationFresh(replay.validUntil,now);
  const article=verifyManagedMagazineEvidence(capture.article);
  if (sha(stableJson(article.stories))!==capture.articleSha256 || time(article.capturedAt,"Article")<time(second.capturedAt,"second") ||
      time(article.capturedAt,"Article")>now) fail("Managed Article projection mismatch");
  if (secondSha !== sha(JSON.stringify(second,null,2)+"\n")) fail("Managed source scan digest is not bound to the second capture");
  let lifecycle=null;
  if (legacyAdoption !== undefined) {
    if(acceptedReceipt!==undefined||legacyAdoption?.legacy?.publicationActivationAuthority!==false||lifecycleStable(acceptedManifest)!==lifecycleStable(legacyAdoption.acceptedManifest)) fail("Mixed or mismatched legacy adoption input");
    lifecycle=planLegacyAdoption({legacy:legacyAdoption.legacy,legacySha256:legacyAdoption.legacySha256,current:owners(capture.metadata),sourceEpoch:second.sourceEpoch,eventEnvelope,eventEnvelopeSha256});
    if (!lifecycle.complete) fail("HOLD_UNRESOLVED_RETIREMENTS: "+lifecycle.unresolved.map(r=>r.path).slice(0,10).join(", ")+" (total="+lifecycle.unresolved.length+")");
  } else if (acceptedReceipt !== undefined) {
    verifyReceipt(acceptedReceipt,"accepted lifecycle");
    if (acceptedReceipt.manifestSha256 !== sha(JSON.stringify(acceptedManifest,null,2)+"\n")) fail("Accepted receipt manifest digest differs from exact baseline");
    const prior=owners(acceptedManifest);
    const declared=acceptedReceipt.routes.map(({path,source,subjectId,revision})=>({path,source,subjectId,revision})).sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
    if (lifecycleStable(prior)!==lifecycleStable(declared)) fail("Accepted manifest ownership differs from accepted receipt");
    lifecycle=planLifecycle({accepted:acceptedReceipt,current:owners(capture.metadata),sourceEpoch:second.sourceEpoch,eventEnvelope,eventEnvelopeSha256});
    if (!lifecycle.complete) fail("HOLD_UNRESOLVED_RETIREMENTS: "+lifecycle.unresolved.map(r=>r.path).slice(0,10).join(", ")+" (total="+lifecycle.unresolved.length+")");
  } else if (eventEnvelope!==undefined || eventEnvelopeSha256!==undefined) fail("Retirements require an independently accepted governed receipt");
  return assembleProjectionData({metadata:capture.metadata,article,acceptedManifest,second,secondSha,replay,lifecycle});
}

function main() {
  if(process.argv[2]==="--assemble-managed-publication" && process.argv.length===8) {
    const [capturePath,baselinePath,acceptedPath,eventsPath,outPath]=process.argv.slice(3);
    const capture=pinned(capturePath,process.env.WAKILISHA_MANAGED_PUBLIC_PROJECTION_SHA256,"managed public projection",48*1024*1024);
    const baseline=pinned(baselinePath,process.env.WAKILISHA_ACCEPTED_METADATA_SHA256,"accepted baseline metadata");
    const acceptedReceipt=pinned(acceptedPath,process.env.WAKILISHA_ACCEPTED_PUBLICATION_SHA256,"accepted governed receipt");
    const eventEnvelope=pinned(eventsPath,process.env.WAKILISHA_RETIREMENT_EVIDENCE_SHA256,"independently acquired retirement evidence");
    const projected=assembleManagedProjection({capture,acceptedManifest:baseline,secondSha:sha(JSON.stringify(capture.second,null,2)+"\n"),acceptedReceipt,eventEnvelope,eventEnvelopeSha256:lifecycleSha(lifecycleStable(eventEnvelope))});
    if(!path.isAbsolute(outPath)||path.extname(outPath)!==".json"||fs.existsSync(outPath))fail("Output must be a fresh absolute .json path");
    const bytes=JSON.stringify(projected,null,2)+"\n";
    fs.writeFileSync(outPath,bytes,{flag:"wx",mode:0o600});
    console.log("GOVERNED_SEO_PROJECTION_SHA256="+sha(bytes));
    console.log("GOVERNED_SEO_SOURCE_EPOCH="+projected.sourceEpoch);
    console.log("GOVERNED_SEO_SOURCE_SCAN_SHA256="+projected.sourceScanSha256);
    console.log("GOVERNED_LIFECYCLE_RETIREMENTS="+projected.lifecycle.retired.length);
    console.log("PUBLICATION_ACTIVATION_AUTHORITY=NONE");
    return;
  }
  if(process.argv[2]==="--assemble-managed-projection" && process.argv.length===6) {
    const [capturePath,baselinePath,outPath]=process.argv.slice(3);
    const capture=pinned(capturePath,process.env.WAKILISHA_MANAGED_PUBLIC_PROJECTION_SHA256,"managed public projection",48*1024*1024);
    const baseline=pinned(baselinePath,process.env.WAKILISHA_ACCEPTED_METADATA_SHA256,"live baseline metadata");
    const projected=assembleManagedProjection({capture,acceptedManifest:baseline,secondSha:sha(JSON.stringify(capture.second,null,2)+"\n")});
    if(!path.isAbsolute(outPath)||path.extname(outPath)!==".json"||fs.existsSync(outPath))fail("Output must be a fresh absolute .json path");
    const out=JSON.stringify(projected,null,2)+"\n";
    fs.writeFileSync(outPath,out,{flag:"wx",mode:0o600});
    console.log("GOVERNED_SEO_PROJECTION_SHA256="+sha(out));
    console.log("GOVERNED_SEO_SOURCE_EPOCH="+projected.sourceEpoch);
    console.log("GOVERNED_SEO_SOURCE_SCAN_SHA256="+projected.sourceScanSha256);
    console.log("GOVERNED_SEO_METADATA_ROUTES="+Object.keys(projected.metadata).length);
    console.log("PUBLICATION_ACTIVATION_AUTHORITY=NONE");
    return;
  }
  if (process.argv[2] === "--emit-magazine-sql" && process.argv.length === 4) {
    const filename = process.argv[3];
    if (!path.isAbsolute(filename) || path.extname(filename) !== ".sql" ||
        fs.existsSync(filename)) fail("SQL output must be a new absolute .sql file");
    const sql=managedMagazineSql();
    fs.writeFileSync(filename,sql,{flag:"wx",mode:0o600});
    console.log("MANAGED_MAGAZINE_SQL_SHA256="+sha(sql));
    console.log("MANAGED_MAGAZINE_SQL_STATEMENTS=1");
    console.log("MANAGED_MAGAZINE_MUTATIONS=0");
    return;
  }
  if (process.argv.length !== 9 || process.argv[2] !== "--assemble")
    fail("Use --emit-magazine-sql OUTPUT.sql or --assemble FIRST_SCAN SECOND_SCAN SEO_CAPTURE MANAGED_MAGAZINE_CAPTURE ACCEPTED_METADATA OUTPUT");
  const [firstPath,secondPath,metaPath,articlesPath,baselinePath,outPath]=process.argv.slice(3);
  const keys=[
    "WAKILISHA_FIRST_MANAGED_SCAN_SHA256",
    "WAKILISHA_SECOND_MANAGED_SCAN_SHA256",
    "WAKILISHA_SEO_METADATA_CAPTURE_SHA256",
    "WAKILISHA_MANAGED_MAGAZINE_CAPTURE_SHA256",
    "WAKILISHA_ACCEPTED_METADATA_SHA256",
  ];
  const [first,second,metaCapture,articleCapture,acceptedManifest] =
    [firstPath,secondPath,metaPath,articlesPath,baselinePath].map((file,i)=>pinned(file,process.env[keys[i]],keys[i]));
  const projected=assemble({first,second,metaCapture,articleCapture,acceptedManifest,
    secondSha:process.env[keys[1]]});
  if (!path.isAbsolute(outPath) || path.extname(outPath) !== ".json" ||
      fs.existsSync(outPath)) fail("Output must be a fresh absolute .json path");
  const out=JSON.stringify(projected,null,2)+"\n";
  fs.writeFileSync(outPath,out,{flag:"wx",mode:0o600});
  console.log("GOVERNED_SEO_PROJECTION_SHA256="+sha(out));
  console.log("GOVERNED_SEO_SOURCE_EPOCH="+projected.sourceEpoch);
  console.log("GOVERNED_SEO_SOURCE_SCAN_SHA256="+projected.sourceScanSha256);
  console.log("GOVERNED_SEO_ARTICLE_ROWS="+projected.articles.length);
  console.log("GOVERNED_SEO_METADATA_ROUTES="+Object.keys(projected.metadata).length);
  console.log("GOVERNED_SEO_EXTERNAL_READS=0");
  console.log("PUBLICATION_ACTIVATION_AUTHORITY=NONE");
}
export {assemble,assembleManagedProjection,scanReceipt,captureWrapper,managedMagazineSql,verifyManagedMagazineEvidence,validateManagedArticleAttribution,validPublicPath,stableJson};
if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {main();} catch(err) {console.error(err instanceof Error?err.message:String(err)); process.exitCode=1;}
}
