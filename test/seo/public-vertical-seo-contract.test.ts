import { collectWithClient, DEFINITIONS as SOURCE_SCAN_TABLES, stableJson as stableSourceJson, STATIC_INPUTS as SOURCE_STATIC_INPUTS, exactEnvironment as exactSourceEnvironment } from "../../scripts/seo/collect-governed-publication-source.mjs";
import { FORMAT as MANAGED_SCAN_FORMAT, managedSourceSql, verifyManagedEvidence, verifyManagedScan, validateReplay, collectManagedWithClient } from "../../scripts/seo/collect-governed-managed-sql.mjs";
import { fetchAllPages, requireExactSeoIds } from "../../supabase/functions/_shared/seo-bounded-read.ts";
import { buildCanonicalTrackRoutes, cleanPublicMusicSlug } from "../../supabase/functions/_shared/public-music-route.ts";
import { INVENTORY_FILE, makeInventory, readInventory, auditInventory, renderRetirementLocations } from "../../scripts/seo/governed-artifact-inventory.mjs";
import { createProjectionReader } from "../../scripts/seo/governed-projection-read-adapter.mjs";
import { createSeoPublicationProjection } from "../../supabase/functions/_shared/seo-publication-projection.ts";
import tls from "node:tls";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { SURFACES, verifyReceipt, differences, extractSeo, auditArtifact } from "../../scripts/seo/verify-governed-publication.mjs";
import { makeReview, verifyReview, verifySurfaceTransition, makeSourceTransitionReview, createSourceTransitionApproval, stageReview, verifyArchivedReview } from "../../scripts/seo/governed-presentation-review.mjs";
import { owners as publicationOwners } from "../../scripts/seo/governed-publication-lifecycle.mjs";
import { readGovernedOfflineProjection, assertFreshGovernedViteShell, activateGovernedOfflineProjection, seoBlockForPath, htmlForPath } from "../../scripts/seo/prerender-metadata.mjs";
import { assemble as assembleGovernedProjection, managedMagazineSql, verifyManagedMagazineEvidence } from "../../scripts/seo/assemble-governed-publication-projection.mjs";
import { sql as magazinePublicationSql, validateCapture as validateMagazinePublicationCapture, verifySourcePair as verifyMagazinePublicationReplay, makeArticleMetadata as makeMagazinePublicationMetadata } from "../../scripts/seo/publish-magazine-snapshots.mjs";
import { canonicalArticleShareUrl, publishedArticleCardUrl } from "../../src/components/design-system/share/sharePresentation";

import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  describe,
  expect,
  it,
} from "vitest";

const router =
  readFileSync(
    "src/router/config.tsx",
    "utf8",
  );

const seoEdge =
  (readFileSync(
    "supabase/functions/_shared/seo-publication-projection.ts",
    "utf8",
  ) + "\n" + readFileSync(
    "supabase/functions/seo-sitemap-admin/index.ts",
    "utf8",
  ));

const prerender =
  readFileSync(
    "scripts/seo/prerender-metadata.mjs",
    "utf8",
  );

const seoAudit =
  readFileSync(
    "scripts/seo/audit-prerender-output.mjs",
    "utf8",
  );

const sitemapBuilder =
  readFileSync(
    "scripts/seo/build-public-sitemap-html.mjs",
    "utf8",
  );

const routeManifest =
  readFileSync(
    "public/seo-prerender-routes.txt",
    "utf8",
  );

const adminSeo =
  readFileSync(
    "src/pages/admin/settings/seo/page.tsx",
    "utf8",
  );

describe("bounded, immutable Magazine publication onto accepted static HTML", () => {
  const article={
    id:"cfbcb1a2-f9e7-4d6c-8db9-aa0b2ffed343",
    slug:"album-review-alusa-continua",title:"Album Review: Alusa Continua",
    author:"Hafare Segelan",excerpt:"Published description",
    seo:{title:"Social review",description:"Published review"},
    heroUrl:"https://media.wakilisha.africa/uploads/selected.webp",
    publishedAt:"2026-11-22T07:59:32.784Z",modifiedAt:"2026-11-22T08:05:00.000Z",
  };
  const capture=(time="2026-11-22T09:00:00.000Z")=>({
    evidence:{protocol:"wakilisha-public-article-read-v1",
      projectRef:"pgzizndxdyhqmtyywjmt",role:"supabase_read_only_user",
      transactionReadOnly:"on",capturedAt:time,
      count:1,articles:[structuredClone(article)],overrides:[]},
  });
  it("emits exactly a bounded SELECT on published snapshots and approved overrides",()=>{
    const sql=magazinePublicationSql();
    expect(sql).toContain("FROM public.wk_article_publication_snapshots");
    expect(sql).toContain("WHERE is_active = true AND wp_status = 'publish'");
    expect(sql).toContain("FROM public.seo_content_overrides");
    expect(sql).toContain("LIMIT 501");
    expect(sql).not.toMatch(/\\b(?:INSERT|UPDATE|DELETE|TRUNCATE|CALL|PERFORM)\\b/i);
    expect(sql).not.toMatch(/registry_artists|registry_releases|registry_tracks|publish_due_article_publications/);
  });
  it("replays identical entire published Magazine source under managed read-only role",()=>{
    const evidence=verifyMagazinePublicationReplay(
      capture(),capture("2026-11-22T09:02:00.000Z"));
    expect(evidence.capture.articles).toHaveLength(1);
    expect(evidence.sourceEpoch).toMatch(/^[a-f0-9]{64}$/);
  });
  it("rejects writer privilege, incomplete rowset and changed source epoch",()=>{
    const writer=capture();writer.evidence.role="postgres";
    expect(()=>validateMagazinePublicationCapture(writer)).toThrow("unauthorised");
    const torn=capture();torn.evidence.count=2;
    expect(()=>validateMagazinePublicationCapture(torn)).toThrow("Incomplete");
    const revised=capture("2026-11-22T09:02:00.000Z");
    revised.evidence.articles[0].heroUrl="https://media.wakilisha.africa/uploads/other.webp";
    expect(()=>verifyMagazinePublicationReplay(capture(),revised)).toThrow("changed during");
  });
  it("keeps unrelated Registry metadata intact and detects retired Article routes",()=>{
    const live=capture().evidence;
    live.overrides=[{
      targetUrl:"https://wakilisha.africa/magazine/album-review-alusa-continua",
      title:"Approved SEO title",description:"Approved description",
      socialTitle:"Approved social",socialDescription:"Approved social copy",
    }];
    const baseline={
      "/artists/unchanged":{title:"Keep this Artist unchanged"},
      "/magazine/old-removed":{sourceTable:"wk_articles",kind:"article",title:"Prior"},
    };
    const result=makeMagazinePublicationMetadata(live,baseline);
    expect(result.retired).toEqual(["/magazine/old-removed"]);
    expect(result.metadata["/artists/unchanged"]).toEqual(baseline["/artists/unchanged"]);
    const updated=result.metadata["/magazine/album-review-alusa-continua"];
    expect(updated.sourceTable).toBe("wk_article_publication_snapshots");
    expect(updated.sourceId).toBe(article.id);
    expect(updated.image).toBe(article.heroUrl);
    expect(updated.description).toBe("Approved description");
    expect(updated.socialTitle).toBe("Approved social");
  });
  it("rejects an unsafe selected image without inventing one where none exists",()=>{
    const absent=capture();absent.evidence.articles[0].heroUrl="";
    expect(validateMagazinePublicationCapture(absent).articles).toHaveLength(1);
    const invalid=capture();invalid.evidence.articles[0].heroUrl="http://unsafe.example/image.jpg";
    expect(()=>validateMagazinePublicationCapture(invalid)).toThrow("Invalid");
  });
});

function restrictedFixture(capturedAt: string, peopleDigest = "a".repeat(64), playlistDigest = "b".repeat(64), validUntil?: string) {
  return {protocol:"wk-seo-publication-evidence-v1",observedAt:capturedAt.replace("Z","000Z"),
    validUntil:validUntil ?? new Date(Date.parse(capturedAt)+900000).toISOString().replace("Z","000Z"),
    people:{count:1,digest:peopleDigest},playlists:{count:1,digest:playlistDigest},publicationActivationAuthority:false};
}
describe("governed offline SEO projection and selected Article image authority", () => {
  it("assembles public route membership only between identical managed source epochs", () => {
    const metadata: Record<string, Record<string, unknown>> = {};
    for (let i=0; i<3000; i+=1) metadata["/genres/fixture-"+i] = {
      title: "Genre "+i,sourceTable:"registry_genres",sourceId:"genre-"+i,
    };
    const baseline={...metadata};
    const snapshotId="cfbcb1a2-f9e7-4d6c-8db9-aa0b2ffed343";
    const slug="album-review-alusa-continua";
    const route="/magazine/"+slug;
    const hero="https://media.wakilisha.africa/uploads/selected.webp";
    metadata[route]={title:"Album Review: Alusa Continua",sourceTable:"wk_article_publication_snapshots",
      sourceId:snapshotId,image:hero};
    const scan=verifyManagedEvidence({
      protocol:MANAGED_SCAN_FORMAT,projectRef:"pgzizndxdyhqmtyywjmt",
      role:"supabase_read_only_user",transactionReadOnly:"on",isolation:"repeatable read",
      publicationEvidence:restrictedFixture("2026-11-22T09:00:00.000Z"),
      capturedAt:"2026-11-22T09:00:00.000Z",transactionSnapshot:"11:11:",
      roleFlags:{superuser:false,bypassRls:true,createRole:false,createDb:false,replication:false},
      tables:SOURCE_SCAN_TABLES.map(d=>({
        name:d.name,table:d.schema+"."+d.table,
        rowCount:0,uniqueCount:0,digest:"a".repeat(64),
        privileges:{select:true,insert:false,update:false,delete:false,truncate:false},
      })),
    },process.cwd());
    const sourceEpoch=scan.sourceEpoch;
    const metaCapture={capturedAt:"2026-11-22T09:02:00.000Z",httpStatus:200,
      projectRef:"pgzizndxdyhqmtyywjmt",response:{ok:true,data:{
        count:Object.keys(metadata).length,metadata,
      }}};
    const articleCapture={evidence:{
      protocol:"wk-governed-magazine-managed-read-v1",projectRef:"pgzizndxdyhqmtyywjmt",
      role:"supabase_read_only_user",transactionReadOnly:"on",
      capturedAt:"2026-11-22T09:03:00.000Z",count:1,stories:[{
        id:snapshotId,slug,title:"Album Review: Alusa Continua",heroUrl:hero,
        dek:"Public editorial description",author:"Hafare Segelan",date:"2026-11-22",
      }],
    }};
    const opts={first:scan,second:{...scan,capturedAt:"2026-11-22T09:05:00.000Z"},now:Date.parse("2026-11-22T09:06:00.000Z"),
      metaCapture,articleCapture,acceptedManifest:baseline,secondSha:"e".repeat(64)};
    const readOnlySql=managedMagazineSql();
    expect(readOnlySql).toContain("FROM public.wk_article_publication_snapshots");
    expect(readOnlySql).toContain("WHERE is_active = true AND wp_status = 'publish'");
    expect(readOnlySql).toContain("LIMIT 501");
    expect(readOnlySql).not.toMatch(/\\b(?:INSERT|UPDATE|DELETE|TRUNCATE|CALL)\\b/);
    expect(readOnlySql).not.toContain("public-content-read/magazine");
    expect(readOnlySql).not.toContain("publish_due_article_publications(");
    expect(verifyManagedMagazineEvidence(articleCapture).count).toBe(1);
    const wrongRole={evidence:{...articleCapture.evidence,role:"postgres"}};
    expect(() => verifyManagedMagazineEvidence(wrongRole)).toThrow("approved read-only role");
    expect(() => verifyManagedMagazineEvidence({
      evidence:{...articleCapture.evidence,count:2},
    })).toThrow("incomplete");
    const assembled=assembleGovernedProjection(opts);
    expect(assembled.articles).toHaveLength(1);
    expect(assembled.metadata[route].image).toBe(hero);
    expect(assembled.sourceEpoch).toBe(sourceEpoch);
    expect(assembled.format).toBe(2);
    expect(assembled.sourceEvidenceValidUntil).toBe("2026-11-22T09:15:00.000000Z");
    expect(()=>assembleGovernedProjection({...opts,now:Date.parse("2026-11-22T09:15:00.000Z")})).toThrow("expired");
    expect(assembled.publicationActivationAuthority).toBe(false);
    const forgedTables={...scan.tables, unrelated:scan.tables.articles};
    delete forgedTables.articles;
    expect(()=>assembleGovernedProjection({...opts,first:{...scan,tables:forgedTables}})).toThrow("Missing exact managed source");
    expect(()=>assembleGovernedProjection({...opts,first:{...scan,rowCount:1}})).toThrow("row count");
    expect(()=>assembleGovernedProjection({...opts,first:{...scan,surfaces:{...scan.surfaces,static:{...scan.surfaces.static,digest:"b".repeat(64)}}}})).toThrow("surface fingerprints");
    expect(() => assembleGovernedProjection({
      ...opts,
      metaCapture:{...metaCapture,response:{ok:true,data:{count:Object.keys(metadata).length,
        metadata:{...metadata,[route]:{...metadata[route],image:"https://media.wakilisha.africa/uploads/wrong.jpg"}}}}},
    })).toThrow("selected image divergence");
    expect(() => assembleGovernedProjection({
      ...opts,acceptedManifest:{...baseline,"/people/withdrawn":{title:"Withdrawn"}},
    })).toThrow("route retirement");
    expect(() => assembleGovernedProjection({
      ...opts,second:{...opts.second,sourceEpoch:"0".repeat(64)},
    })).toThrow("source epoch");
  });


  const fixture = () => ({
    format: 1,
    origin: "https://wakilisha.africa",
    complete: true,
    sourceEpoch: "a".repeat(64),
    sourceScanSha256: "b".repeat(64),
    metadata: {
      "/magazine/album-review-alusa-continua": {
        sourceTable: "wk_article_publication_snapshots",
        sourceId: "review-record",
        title: "Album Review: Alusa Continua",
        description: "A complete editorial review of Bien's Alusa Continua.",
        image: "https://media.wakilisha.africa/uploads/wrong.jpg",
        kind: "article",
        ogType: "article",
      },
    },
    articles: [{
      id: "review-record",
      slug: "album-review-alusa-continua",
      title: "Album Review: Alusa Continua",
      author: "Hafare Segelan",
      dek: "A complete editorial review of Bien's Alusa Continua.",
      date: "2026-11-22",
      heroUrl: "https://media.wakilisha.africa/uploads/selected.webp",
    }],
    artists: {},
    releases: {},
    tracks: {},
    charts: {},
    nonCanonicalPaths: [],
  });

  it("requires independent projection, scan and source-epoch SHA pins", () => {
    const root = mkdtempSync(path.join(tmpdir(), "wk-offline-projection-"));
    try {
      const filename = path.join(root, "projection.json");
      const source = fixture();
      const data = JSON.stringify(source);
      writeFileSync(filename, data);
      const inputs = {
        WAKILISHA_GOVERNED_SEO_PROJECTION: filename,
        WAKILISHA_GOVERNED_SEO_PROJECTION_SHA256: crypto.createHash("sha256").update(data).digest("hex"),
        WAKILISHA_APPROVED_SOURCE_EPOCH: source.sourceEpoch,
        WAKILISHA_APPROVED_SOURCE_SCAN_SHA256: source.sourceScanSha256,
      };
      const capturedAt=new Date(Date.now()-1000).toISOString();
      const fresh={...source,format:2,capturedAt,publicationActivationAuthority:false,
        generatedFrom:"managed-source-replay-and-readonly-publication-projections",
        publicationEvidenceProtocol:"wk-seo-publication-evidence-v1",
        sourceEvidenceValidUntil:new Date(Date.now()+60000).toISOString().replace("Z","000Z")};
      const readPinned=(value:unknown)=>{
        const bytes=JSON.stringify(value);
        writeFileSync(filename,bytes);
        return readGovernedOfflineProjection({...inputs,WAKILISHA_GOVERNED_SEO_PROJECTION_SHA256:crypto.createHash("sha256").update(bytes).digest("hex")});
      };
      expect(readPinned(fresh).format).toBe(2);
      expect(()=>readPinned({...fresh,sourceEvidenceValidUntil:"2026-01-01T00:00:00.000000Z"})).toThrow("expired");
      expect(()=>readPinned({...fresh,format:1})).toThrow("recapture");
      expect(()=>readPinned({...fresh,publicationEvidenceProtocol:undefined})).toThrow("Missing restricted");
      writeFileSync(filename,data);
      const accepted = readGovernedOfflineProjection(inputs);
      expect(accepted.articles).toHaveLength(1);
      const legacy = fixture();
      legacy.metadata["/"] = { title: "WAKILISHA" };
      legacy.articles.push({
        ...legacy.articles[0],
        id: "legacy-id",
        slug: "album-review-time2023-by-h_art-the-band",
      });
      legacy.metadata["/magazine/album-review-time2023-by-h_art-the-band"] = {
        ...legacy.metadata["/magazine/album-review-alusa-continua"],
        sourceId: "legacy-id",
      };
      const legacyData = JSON.stringify(legacy);
      writeFileSync(filename, legacyData);
      expect(readGovernedOfflineProjection({
        ...inputs,
        WAKILISHA_GOVERNED_SEO_PROJECTION_SHA256: crypto.createHash("sha256").update(legacyData).digest("hex"),
      }).articles).toHaveLength(2);
      writeFileSync(filename, data);
      const untrustedSource = fixture();
      untrustedSource.metadata["/magazine/album-review-alusa-continua"].sourceId = "wrong-working-copy";
      const badBytes = JSON.stringify(untrustedSource);
      writeFileSync(filename,badBytes);
      expect(() => readGovernedOfflineProjection({
        ...inputs,
        WAKILISHA_GOVERNED_SEO_PROJECTION_SHA256: crypto.createHash("sha256").update(badBytes).digest("hex"),
      })).toThrow("active immutable publication snapshot");
      writeFileSync(filename,data);
      expect(() => readGovernedOfflineProjection({
        ...inputs, WAKILISHA_APPROVED_SOURCE_EPOCH: "c".repeat(64),
      })).toThrow("unapproved");
      expect(() => readGovernedOfflineProjection({
        ...inputs, WAKILISHA_GOVERNED_SEO_PROJECTION_SHA256: "0".repeat(64),
      })).toThrow("checksum mismatch");
      const spoofed = { ...source, complete: false };
      const payload = JSON.stringify(spoofed);
      writeFileSync(filename, payload);
      expect(() => readGovernedOfflineProjection({
        ...inputs,
        WAKILISHA_GOVERNED_SEO_PROJECTION_SHA256: crypto.createHash("sha256").update(payload).digest("hex"),
      })).toThrow("Incomplete or unapproved");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("refuses to carry retired or stale route HTML into a new governed candidate", () => {
    const root = mkdtempSync(path.join(tmpdir(), "wk-fresh-vite-seo-"));
    try {
      writeFileSync(path.join(root, "index.html"), "<html><head></head></html>");
      mkdirSync(path.join(root, "assets"));
      writeFileSync(path.join(root, "assets", "index-hash.js"), "/* fixture */");
      expect(() => assertFreshGovernedViteShell(root)).not.toThrow();
      mkdirSync(path.join(root, "magazine", "retired"), { recursive: true });
      writeFileSync(path.join(root, "magazine", "retired", "index.html"), "stale");
      expect(() => assertFreshGovernedViteShell(root)).toThrow("fresh Vite shell");
      rmSync(path.join(root, "magazine"), { recursive: true, force: true });
      writeFileSync(path.join(root, "seo-metadata-manifest.json"), "{}");
      expect(() => assertFreshGovernedViteShell(root)).toThrow("fresh Vite shell");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("materializes the exact selected image in zero-network Magazine fallback and homepage from one pinned source epoch", () => {
    const root = mkdtempSync(path.join(tmpdir(), "wk-offline-fallback-"));
    try {
      const dist = path.join(root, "dist");
      mkdirSync(path.join(dist, "magazine"), { recursive: true });
      const shell = "<!doctype html><html><head></head><body><div id=\"root\"></div></body></html>";
      writeFileSync(path.join(dist, "index.html"), shell);
      writeFileSync(path.join(dist, "magazine", "index.html"), shell);
      const projection = {
        format: 1, origin: "https://wakilisha.africa", complete: true,
        sourceEpoch: "a".repeat(64), sourceScanSha256: "b".repeat(64),
        capturedAt: "2026-11-22T09:01:00.000Z",
        metadata: { "/magazine/album-review-alusa-continua": {
          title: "Album Review: Alusa Continua", sourceTable: "wk_article_publication_snapshots", sourceId: "article-1",
        }},
        articles: [{
          id: "article-1", slug: "album-review-alusa-continua", title: "Album Review: Alusa Continua",
          author: "Hafare Segelan", heroUrl: "https://media.wakilisha.africa/uploads/selected.webp",
          date: "2026-11-22", dek: "Editorial review", section: "Review",
        }],
        artists: {}, releases: {}, tracks: {}, charts: {}, nonCanonicalPaths: [],
      };
      const bytes = JSON.stringify(projection);
      const input = path.join(root, "source.json");
      writeFileSync(input, bytes);
      const result = spawnSync("node", [
        path.resolve("scripts/seo/build-public-magazine-fallback.mjs"), "--governed-offline",
      ], {
        cwd: root, encoding: "utf8", env: {
          ...process.env,
          WAKILISHA_GOVERNED_SEO_PROJECTION: input,
          WAKILISHA_GOVERNED_SEO_PROJECTION_SHA256: crypto.createHash("sha256").update(bytes).digest("hex"),
          WAKILISHA_APPROVED_SOURCE_EPOCH: projection.sourceEpoch,
          WAKILISHA_APPROVED_SOURCE_SCAN_SHA256: projection.sourceScanSha256,
          VITE_PUBLIC_SUPABASE_URL: "",
          VITE_PUBLIC_SUPABASE_ANON_KEY: "",
        },
      });
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout).toContain("GOVERNED_MAGAZINE_FALLBACK_NETWORK_READS=0");
      const fallback = JSON.parse(readFileSync(path.join(dist,"public-magazine-fallback.json"),"utf8"));
      expect(fallback.generatedAt).toBe("2026-11-22T09:01:00.000Z");
      expect(fallback.stories[0].title).toBe("Album Review: Alusa Continua");
      expect(fallback.stories[0].heroUrl).toBe("https://media.wakilisha.africa/uploads/selected.webp");
      const magazine = readFileSync(path.join(dist,"magazine","index.html"),"utf8");
      expect(magazine).toContain('data-wakilisha-lcp-preload="magazine"');
      expect(magazine).toContain("selected.webp");
      expect(readFileSync(path.join(dist,"index.html"),"utf8")).toContain('id="wk-magazine-fallback"');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("materializes one full-source route inventory and restores it without inventing indexable paths", () => {
    const root = mkdtempSync(path.join(tmpdir(),"wk-governed-materialization-"));
    try {
      const dist = path.join(root,"dist");
      const accepted = path.join(root,"accepted");
      mkdirSync(dist);
      const shell = '<!doctype html><html><head><title>Fresh Vite shell</title></head><body><div id="root"></div></body></html>';
      writeFileSync(path.join(dist,"index.html"),shell);
      const projection: any = {
        ...fixture(), format:2, capturedAt:new Date(Date.now()-1000).toISOString(),
        publicationActivationAuthority:false,
        generatedFrom:"managed-source-replay-and-readonly-publication-projections",
        publicationEvidenceProtocol:"wk-seo-publication-evidence-v1",
        sourceEvidenceValidUntil:new Date(Date.now()+120000).toISOString().replace("Z","000Z"),
      };
      for (const route of ["/","/magazine","/artists","/artist-studio","/releases","/playlists","/charts","/sitemap.html"]) {
        projection.metadata[route]={title:route,robots:"index, follow"};
      }
      for (const entry of Object.values(projection.metadata) as any[]) entry.robots="index, follow";
      // Synthetic route identities exercise the existing minimum sitemap budget,
      // not live source authority or real Artists.
      for (let i=0;i<1001;i++) {
        const route="/artists/fixture-"+i;
        projection.metadata[route]={title:"Fixture "+i,robots:"index, follow",sourceTable:"registry_artists",sourceId:"fixture-"+i,kind:"artist",description:"Synthetic contract fixture.",ogType:"profile"};
      }
      const bytes=JSON.stringify(projection);
      const input=path.join(root,"projection.json");
      writeFileSync(input,bytes);
      const env={...process.env,WAKILISHA_GOVERNED_SEO_PROJECTION:input,
        WAKILISHA_GOVERNED_SEO_PROJECTION_SHA256:crypto.createHash("sha256").update(bytes).digest("hex"),
        WAKILISHA_APPROVED_SOURCE_EPOCH:projection.sourceEpoch,
        WAKILISHA_APPROVED_SOURCE_SCAN_SHA256:projection.sourceScanSha256,
        VITE_PUBLIC_SUPABASE_URL:"",VITE_PUBLIC_SUPABASE_ANON_KEY:""};
      const run=(script:string,args:string[]=[],extra={})=>{
        const result=spawnSync(process.execPath,[path.resolve("scripts/seo",script),...args],{cwd:root,env:{...env,...extra},encoding:"utf8",timeout:15000});
        expect(result.status,result.stderr||result.error?.message).toBe(0);
        return result.stdout;
      };
      run("prerender-metadata.mjs",["--governed-offline"]);
      run("build-public-magazine-fallback.mjs",["--governed-offline"]);
      expect(run("build-public-sitemap-html.mjs")).toContain("GOVERNED_SITEMAP_INVENTORY_PARITY=PASS");
      const inv=readInventory(dist)!;
      expect(auditInventory(dist,inv)).toBe(Object.keys(projection.metadata).length);
      const xmlPath=path.join(dist,"sitemap.xml"), canonicalXml=readFileSync(xmlPath,"utf8");
      expect((canonicalXml.match(/<loc>https:\/\/wakilisha\.africa\/<\/loc>/g)||[]).length).toBe(1);
      for(const alias of ["https://wakilisha.africa","https://wakilisha.africa/","https://wakilisha.africa/index.html","https://www.wakilisha.africa/"]){
        writeFileSync(xmlPath,canonicalXml.replace("</urlset>","<url><loc>"+alias+"</loc></url></urlset>"));
        expect(()=>auditInventory(dist,inv)).toThrow("XML sitemap membership mismatch");
      }
      writeFileSync(xmlPath,canonicalXml);
      expect(()=>makeInventory(Buffer.from(JSON.stringify({...projection.metadata,"/index.html":{title:"Home alias",robots:"index, follow"}})),inv.sourceEpoch)).toThrow("Invalid indexable metadata route");
      expect(readFileSync(path.join(dist,"sitemap.xml"),"utf8")).not.toContain("<loc>https://wakilisha.africa/search</loc>");
      expect(readFileSync(path.join(dist,"search","index.html"),"utf8")).toContain('content="noindex, follow"');
      expect(readFileSync(path.join(dist,"sitemap.html"),"utf8")).toContain('id="wk-jsonld-primary"');
      expect(readFileSync(path.join(dist,"magazine","album-review-alusa-continua","index.html"),"utf8")).toContain("selected.webp");
      fs.cpSync(dist,accepted,{recursive:true});
      const seal=run("restore-accepted-prerender.mjs",["--seal"],{WAKILISHA_ACCEPTED_PRERENDER_DIR:accepted});
      const pin=seal.match(/ACCEPTED_PRERENDER_SHA256=([a-f0-9]{64})/)?.[1];
      expect(pin).toBeTruthy();
      const routingFiles = ["wk-origin-routing-v2.json", "_wk-runtime.htm", "_wk-not-found.htm"];
      const routingIndex = JSON.parse(readFileSync(path.join(accepted, "wakilisha-accepted-prerender-index.json"), "utf8"));
      for (const file of routingFiles) expect(routingIndex.files[file]).toBe(crypto.createHash("sha256").update(readFileSync(path.join(accepted,file))).digest("hex"));
      const sealedRuntime = readFileSync(path.join(accepted, "_wk-runtime.htm"), "utf8");
      writeFileSync(path.join(accepted, "_wk-runtime.htm"), sealedRuntime + "tamper");
      const brokenRouting = spawnSync(process.execPath,[path.resolve("scripts/seo/restore-accepted-prerender.mjs"),"--check"],{cwd:root,env:{...env,WAKILISHA_ACCEPTED_PRERENDER_DIR:accepted,WAKILISHA_ACCEPTED_PRERENDER_SHA256:pin!},encoding:"utf8"});
      expect(brokenRouting.status).not.toBe(0);
      writeFileSync(path.join(accepted, "_wk-runtime.htm"), sealedRuntime);
      rmSync(dist,{recursive:true,force:true});mkdirSync(dist);
      writeFileSync(path.join(dist,"index.html"),shell.replace("</body>",'<script type="module" src="/assets/wk-routing-restored-entry.js"></script></body>'));
      expect(run("restore-accepted-prerender.mjs",["--restore"],{WAKILISHA_ACCEPTED_PRERENDER_DIR:accepted,WAKILISHA_ACCEPTED_PRERENDER_SHA256:pin})).toContain("ACCEPTED_PRERENDER_NETWORK_READS=0");
      expect(run("build-public-sitemap-html.mjs")).toContain("GOVERNED_SITEMAP_INVENTORY_PARITY=PASS");
      expect(readInventory(dist)).toEqual(inv);
      const restoredRuntime = readFileSync(path.join(dist, "_wk-runtime.htm"), "utf8");
      expect(restoredRuntime).toContain("/assets/wk-routing-restored-entry.js");
      expect(restoredRuntime).not.toContain('rel="canonical"');
      expect(restoredRuntime).toContain('content="noindex, nofollow"');
      const priorRouting = JSON.parse(readFileSync(path.join(accepted,"wk-origin-routing-v2.json"),"utf8"));
      const restoredRouting = JSON.parse(readFileSync(path.join(dist,"wk-origin-routing-v2.json"),"utf8"));
      expect(restoredRouting).toEqual({...priorRouting,runtimeSha256:crypto.createHash("sha256").update(restoredRuntime).digest("hex")});
      expect(readFileSync(path.join(dist,"_wk-not-found.htm"),"utf8")).toBe(readFileSync(path.join(accepted,"_wk-not-found.htm"),"utf8"));
      expect(auditInventory(dist,inv)).toBe(inv.routes.length);
      expect(readFileSync(path.join(dist,"sitemap.xml"),"utf8")).toBe(readFileSync(path.join(accepted,"sitemap.xml"),"utf8"));
    } finally {rmSync(root,{recursive:true,force:true});}
  },30000);

  it("renders a new Article's exact editor-selected image in initial HTTP SEO and Article JSON-LD without network fetches", () => {
    const input = fixture();
    activateGovernedOfflineProjection(input);
    const articlePath = "/magazine/album-review-alusa-continua";
    const block = seoBlockForPath(articlePath);
    expect(block).toContain("Album Review: Alusa Continua | WAKILISHA");
    expect(block).toContain('property="og:type" content="article"');
    expect(block).toContain('property="og:url" content="https://wakilisha.africa/magazine/album-review-alusa-continua"');
    expect(block).toContain('property="og:image" content="https://media.wakilisha.africa/uploads/selected.webp"');
    expect(block).toContain('name="twitter:image" content="https://media.wakilisha.africa/uploads/selected.webp"');
    expect(block).not.toContain("wrong.jpg");
    expect(block).not.toContain('property="og:image:width"');
    expect(block).not.toContain('"author":{"@type":"Person","name":"Hafare Segelan"}'); // No invented identity from a byline.
    expect(block).toContain("2026-11-22");
    expect(block).toContain('"@type":"Article"');
    const story=input.articles[0];
    Object.assign(story,{articleId:"fixture-article",versionId:"fixture-version",authorPersonPath:"/people/fixture-author"});
    activateGovernedOfflineProjection(input);
    expect(seoBlockForPath(articlePath)).toContain('"author":{"@type":"Person","name":"Hafare Segelan","url":"https://wakilisha.africa/people/fixture-author"}');
    Object.assign(story,{authorPersonPath:null,authorOrganizationPath:"/organizations/fixture-publisher"});
    activateGovernedOfflineProjection(input);
    expect(seoBlockForPath(articlePath)).toContain('"author":{"@type":"Organization","name":"Hafare Segelan","url":"https://wakilisha.africa/organizations/fixture-publisher"}');
    Object.assign(story,{authorOrganizationPath:null});
    const model = input.metadata[articlePath];
    model.socialTitle = "A Special Published Social Headline";
    model.socialDescription = "This is the deliberately approved social summary.";
    activateGovernedOfflineProjection(input);
    const social = seoBlockForPath(articlePath);
    expect(social).toContain('property="og:title" content="A Special Published Social Headline | WAKILISHA"');
    expect(social).toContain('name="twitter:description" content="This is the deliberately approved social summary."');
    expect(social).toContain('<title>Album Review: Alusa Continua | WAKILISHA</title>');
    expect(social).toContain('property="og:image" content="https://media.wakilisha.africa/uploads/selected.webp"');

    const html = htmlForPath("<html><head></head><body><main></main></body></html>", articlePath);
    expect(html).toContain("selected.webp");
    expect(html).not.toContain('content="https://wakilisha.africa/"');
  });
});

describe("incident-safe offline SEO build", () => {
  it("keeps text Chart identifiers out of UUID provider image reads and isolates Registry entity types", async () => {
    const artistId="10000000-0000-4000-8000-000000000001";
    const image="https://example.invalid/artist-provider.jpg";
    const rowsByTable: Record<string, any[]> = {
      registry_artists:[{id:artistId,slug:"fixture-artist",display_name:"Fixture Artist",artist_type:"solo",status:"active"}],
      wk_chart_programs_v2:[{id:"toprnb",public_slug:"top-rnb-songs-kenya",public_label:"Top R&B Songs Kenya",market_slug:"KE"}],
      registry_genres:[{id:artistId,slug:"fixture-genre",name:"Fixture Genre",status:"active"}],
      registry_provider_sources:[
        {id:"20000000-0000-4000-8000-000000000001",entity_type:"artist",entity_id:artistId,status:"active",metadata:{image}},
        {id:"20000000-0000-4000-8000-000000000002",entity_type:"track",entity_id:artistId,status:"active",metadata:{image:"https://example.invalid/wrong-entity.jpg"}},
      ],
    };
    const providerQueries:any[]=[];
    const fake={query:async(sql:string,params:any[])=>{
      const match=/FROM public\."([a-z0-9_]+)"/.exec(sql);
      if(!match)throw Error("Unexpected fixture query");
      const table=match[1];
      let rows=rowsByTable[table]??[];
      if(table==="registry_provider_sources") {
        providerQueries.push(params);
        expect(sql).toContain('"entity_type" = $1');
        expect(params[0]).toBe("artist");
        expect(params[1]).toBe(artistId);
        expect(params).not.toContain("toprnb");
        rows=rows.filter(row=>row.entity_type===params[0]&&row.entity_id===params[1]&&row.status==="active");
      }
      return {rows:sql.startsWith("SELECT count")?[{count:rows.length}]:[{data:rows}]};
    }};
    const create=()=>createSeoPublicationProjection("https://wakilisha.africa",{people:[],organizations:[],playlists:[],charts:[]});
    const manifest=await create().buildSeoMetadataManifest(createProjectionReader(fake) as any);
    expect(manifest["/charts/top-rnb-songs-kenya/latest"].sourceId).toBe("toprnb");
    expect(manifest["/artists/fixture-artist"].image).toBe(image);
    expect(manifest["/genres/fixture-genre"].image).toBeNull();
    expect(providerQueries).toHaveLength(2);
    // Malformed IDs in the actual Registry scope are still errors, not silently dropped.
    rowsByTable.registry_artists[0].id="not-a-uuid";
    await expect(create().buildSeoMetadataManifest(createProjectionReader(fake) as any)).rejects.toThrow(/Invalid Registry provider-image source UUID/);
  });

  it("uses a bounded parameterized source reader and one reusable projection implementation", async () => {
    const queries: any[] = [];
    const fake = {query:async(sql:string,params:any[])=>{
      queries.push({sql,params});
      return {rows:sql.startsWith("SELECT count") ? [{count:1}] : [{data:[{id:"one",slug:"safe"}]}]};
    }};
    const reader=createProjectionReader(fake);
    const value=await reader.from("registry_artists").select("id, slug",{count:"exact"}).eq("status","active").order("id").range(0,499);
    expect(value).toEqual({data:[{id:"one",slug:"safe"}],count:1,error:null});
    expect(queries).toHaveLength(2);
    expect(queries[1].sql).not.toContain("active");
    expect(queries[1].params).toEqual(["active",500,0]);
    expect(()=>reader.from("auth.users")).toThrow(/Unreviewed/);
    expect(()=>reader.from("registry_artists").select("*")).toThrow(/Unreviewed/);
    expect(()=>reader.from("registry_artists").select("id").eq("private_email","x")).toThrow(/Unreviewed/);
    expect(()=>reader.from("registry_artists").select("id").limit(501)).toThrow(/bounded/);
    expect(()=>reader.from("registry_artists").select("id").in("id",[])).toThrow(/bounded/);
    await expect(Promise.resolve(reader.from("registry_artists").select("id"))).rejects.toThrow(/Unbounded/);
    expect(typeof createSeoPublicationProjection().buildSeoMetadataManifest).toBe("function");
  });

  it("requires bounded complete source membership and exact metadata identity sets", async () => {
    const rows = Array.from({length:4109}, (_, i) => ({id:String(i)}));
    let calls = 0;
    const read = async (from:number, to:number) => {
      calls++;
      return {data:rows.slice(from,to+1),count:rows.length,error:null};
    };
    expect((await fetchAllPages("credits",read)).data).toEqual(rows);
    expect(calls).toBe(9);
    await expect(fetchAllPages("truncated",async()=>({data:rows.slice(0,100),count:rows.length}))).rejects.toThrow(/incomplete/);
    await expect(fetchAllPages("no count",async()=>({data:[],count:null}))).rejects.toThrow(/count/);
    await expect(fetchAllPages("changed",async(from,to)=>({data:rows.slice(from,to+1),count:rows.length+(from?1:0)}))).rejects.toThrow(/count/);
    await expect(fetchAllPages("over budget",async()=>({data:[],count:20001}))).rejects.toThrow(/budget/);
    await expect(fetchAllPages("duplicate",async()=>({data:rows.slice(0,500),count:1000}))).rejects.toThrow(/duplicate/);
    await expect(fetchAllPages("error",async()=>({data:[],count:0,error:{message:"source failed"}}))).rejects.toThrow(/source failed/);
    expect(requireExactSeoIds("detail",["a","b"],[{id:"b"},{id:"a"}])).toHaveLength(2);
    expect(()=>requireExactSeoIds("detail",["a","b"],[{id:"a"}])).toThrow(/incomplete/);
    expect(()=>requireExactSeoIds("detail",["a","b"],[{id:"a"},{id:"a"}])).toThrow(/duplicate/);
    expect(()=>requireExactSeoIds("detail",["a"],[{id:"z"}])).toThrow(/unexpected/);
    expect(seoEdge).toContain('const { items, releaseArtistByReleaseId, trackArtistByTrackId } = await buildInternalItems(db)');
    expect(seoEdge).not.toContain("buildRelationshipArtistMaps");
    expect(seoEdge).not.toContain("fetchRowsBySlug");
    expect(seoEdge).toContain("Conflicting canonical sitemap route identity");
    expect(seoEdge).toContain("requireExactSeoIds(table, batch, data)");
    expect(seoEdge).toContain("Published Article SEO authority drifted");
    expect(seoEdge).not.toContain(".limit(20000)");
    expect(seoEdge).not.toContain(".limit(10000)");
    const track = (id: string, slug: string, title = slug) => ({id,slug,title});
    const credit = (track_id: string, artist_id: string | null, artist_slug: string, credit_order = 0, extra = {}) =>
      ({track_id,artist_id,artist_slug,credit_order,is_primary:true,status:"active",...extra});
    expect(cleanPublicMusicSlug("song-band-v2","Song","band")).toBe("song");
    expect(cleanPublicMusicSlug("song-remix","Song","band")).toBe("song-remix");
    expect(buildCanonicalTrackRoutes([track("t","song")],[credit("t","z","aaa"),credit("t","a","zzz")]).get("t")?.slug).toBe("zzz");
    expect(buildCanonicalTrackRoutes([track("t","song")],[credit("t",null,"aaa")]).size).toBe(0);
    expect(buildCanonicalTrackRoutes([track("t","song")],[credit("t","a","aaa",0,{status:"shadow"})]).size).toBe(0);
    expect(()=>buildCanonicalTrackRoutes([track("a","song"),track("b","song-band","Song")],[credit("a","x","band"),credit("b","x","band")])).toThrow(/Ambiguous/);
    expect(()=>buildCanonicalTrackRoutes([track("a","song")],[credit("a","x","band"),...Array.from({length:500},(_,i)=>credit("other"+i,"x","band"))])).toThrow(/budget/);
    expect(seoEdge).toContain("buildCanonicalTrackRoutes(tracks.data ?? [], trackArtists.data ?? [])");
  });

  it("uses exact active publication snapshots for Article social metadata and excludes drafts", () => {
    expect(seoEdge).toContain('db.from("wk_article_publication_snapshots").select(');
    expect(seoEdge).toContain('.eq("is_active", true).eq("wp_status", "publish").order("id"');
    expect(seoEdge).toContain('source_table: "wk_article_publication_snapshots"');
    expect(seoEdge).toContain('sourceTable === "wk_article_publication_snapshots"');
    expect(seoEdge).toContain('wk_article_publication_snapshots: "id, article_id, resource_id, version_id, slug, title, excerpt, seo');
    expect(seoEdge).toContain('const publishedSeoDescription');
    expect(seoEdge).toContain('const publishedSeoTitle');
    expect(seoEdge).toContain('"hero_image_url"');
    expect(seoEdge).toContain("Published Article sitemap authority unavailable");
    expect(seoEdge).toContain("SEO metadata lookup failed closed");
    expect(seoEdge).not.toContain('db.from("wk_articles").select("id, slug, modified_at, published_at").eq("wp_status", "publish")');
    // Social crawlers cache by shared URL: a newly published immutable Article
    // version must get a fresh URL without changing canonical SEO or UTM.
    const canonical = canonicalArticleShareUrl("album-review-alusa-continua");
    const first = "cfbcb1a2-f9e7-4d6c-8db9-aa0b2ffed343";
    const next = "11bcb1a2-f9e7-4d6c-8db9-aa0b2ffed343";
    const tracked = canonical + "?utm_source=x&utm_medium=share&utm_campaign=wakilisha_share&utm_content=article";
    expect(publishedArticleCardUrl(tracked, first)).toBe(tracked + "&wk_card_v=" + first);
    expect(publishedArticleCardUrl(tracked, next)).not.toBe(publishedArticleCardUrl(tracked, first));
    expect(publishedArticleCardUrl(tracked, first)).toBe(publishedArticleCardUrl(tracked, first));
    expect(publishedArticleCardUrl(canonical + "?preview=nonce", first))
      .toBe(canonical + "?preview=nonce");
    expect(publishedArticleCardUrl("https://wakilisha.africa/artists/bien", first))
      .toBe("https://wakilisha.africa/artists/bien");
    expect(publishedArticleCardUrl(canonical, "draft-id")).toBe(canonical);
    const share = readFileSync("src/components/design-system/share/ShareSheet.tsx","utf8");
    expect(share.match(/publishedArticleCardUrl\(/g)).toHaveLength(2);
    const action = readFileSync("src/components/feature/community/CommunityActionSheet.tsx","utf8");
    expect(action).toContain('publishedSnapshotId: entity.type === "article" ? entity.publishedSnapshotId : undefined');
    for (const page of [
      "src/pages/magazine/article/page.tsx",
      "src/pages/mobile/magazine/article/page.tsx",
    ]) {
      expect(readFileSync(page,"utf8")).toContain(
        "publishedSnapshotId: previewNonce ? undefined : article.id",
      );
    }

  });


  it("preserves the exact library-selected media identity in Article versions", () => {
    const panel = readFileSync(
      "src/pages/admin/content/articles/detail/components/ArticleMetaPanel.tsx", "utf8",
    );
    const editor = readFileSync(
      "src/pages/admin/content/articles/detail/ArticleEditorWorkspace.tsx", "utf8",
    );
    const service = readFileSync(
      "src/services/articles/articleAdminService.ts", "utf8",
    );
    expect(panel).toContain("onHeroImageSave?.(url, assetId)");
    expect(panel).toContain("onHeroImageSave?.(heroUrlInput, null)");
    expect(panel).toContain('onHeroImageSave?.("", null)');
    expect(editor).toContain("hero_image_url: url || null, hero_image_id: assetId");
    expect(service).toContain("hero_image_id?: string | null");
  });

  it("does not invent social-image dimensions for editorial media", () => {
    const client = readFileSync("src/components/seo/MetaTags.tsx", "utf8");
    expect(client).not.toContain('setMetaTag("og:image:width", "1200")');
    expect(client).not.toContain('setMetaTag("og:image:height", "630")');
    expect(prerender).not.toContain('<meta property="og:image:width" content="1200" />');
    expect(prerender).not.toContain('<meta property="og:image:height" content="630" />');
    expect(prerender).toContain('<meta property="og:image" content="${escapeAttr(image)}" />');
  });

  it("keeps the default build entirely off live SEO and public-content functions", () => {
    const build = JSON.parse(readFileSync("package.json", "utf8")).scripts.build as string;
    const restore = readFileSync("scripts/seo/restore-accepted-prerender.mjs", "utf8");
    expect(build).toContain("restore-accepted-prerender.mjs --check");
    expect(build).toContain("restore-accepted-prerender.mjs --restore");
    expect(build).not.toContain("node scripts/seo/prerender-metadata.mjs");
    expect(build).not.toContain("node scripts/seo/build-public-magazine-fallback.mjs");
    expect(restore).not.toContain("fetch(");
    expect(restore).toContain("WAKILISHA_ACCEPTED_PRERENDER_SHA256");
  });

  it("stops frontend deployment before dependencies, tests or SSH if accepted SEO inputs are absent or invalid", () => {
    const runner = path.resolve("scripts/deploy/production-frontend.sh");
    const run = (envOverrides: Record<string, string>) => spawnSync("bash", [
      runner,
      "--expected-main", "a".repeat(40),
      "--label", "seo-preflight-test",
    ], {
      cwd: process.cwd(),
      env: { ...process.env, ...envOverrides },
      encoding: "utf8",
    });

    const missingDir = run({
      WAKILISHA_ACCEPTED_PRERENDER_DIR: "",
      WAKILISHA_ACCEPTED_PRERENDER_SHA256: "",
    });
    expect(missingDir.status).not.toBe(0);
    expect(missingDir.stdout).toContain("PRODUCTION_FRONTEND_RUNNER=FAIL_ACCEPTED_PRERENDER_DIR_UNSET");

    const missingPin = run({
      WAKILISHA_ACCEPTED_PRERENDER_DIR: path.resolve("."),
      WAKILISHA_ACCEPTED_PRERENDER_SHA256: "",
    });
    expect(missingPin.status).not.toBe(0);
    expect(missingPin.stdout).toContain("PRODUCTION_FRONTEND_RUNNER=FAIL_ACCEPTED_PRERENDER_PIN_UNSET");

    const invalidSource = run({
      WAKILISHA_ACCEPTED_PRERENDER_DIR: path.resolve("."),
      WAKILISHA_ACCEPTED_PRERENDER_SHA256: "0".repeat(64),
    });
    expect(invalidSource.status).not.toBe(0);
    expect(invalidSource.stdout).toContain("PRODUCTION_FRONTEND_RUNNER=FAIL_ACCEPTED_PRERENDER_CHECK");

    const missingLegacy = spawnSync("bash", [
      runner, "--expected-main", "a".repeat(40), "--label", "seo-preflight-test", "--governed-legacy",
    ], {cwd:process.cwd(),env:{...process.env,WAKILISHA_LEGACY_EVIDENCE_DIR:"",WAKILISHA_GOVERNED_STATE_DIR:"",WAKILISHA_SEO_MANAGED_CLI:""},encoding:"utf8"});
    expect(missingLegacy.status).not.toBe(0);
    expect(missingLegacy.stdout).toContain("PRODUCTION_FRONTEND_RUNNER=FAIL_GOVERNED_LEGACY_PREFLIGHT");
    for (const result of [missingDir, missingPin, invalidSource, missingLegacy]) {
      expect(result.stdout).not.toContain("EXACT_MERGED_MAIN=PASS");
      expect(result.stdout).not.toContain("MERGED_MAIN_DEPENDENCIES=PASS");
      expect(result.stdout).not.toContain("ROLLBACK_SNAPSHOT=PASS");
      expect(result.stdout).not.toContain("FRONTEND_ACTIVATION=COMPLETE");
    }
  });

  it("rehydrates an accepted SEO snapshot with new app assets, and fails on tampering", () => {
    const root = mkdtempSync(path.join(tmpdir(), "wk-incident-seo-"));
    const accepted = path.join(root, "accepted");
    const work = path.join(root, "work");
    const output = path.join(work, "dist");
    const script = path.resolve("scripts/seo/restore-accepted-prerender.mjs");
    const fallback = {
      generatedAt: "2026-11-13T00:00:00.000Z",
      stories: [{ id: "a", slug: "story", title: "Story", heroUrl: "https://media.wakilisha.africa/uploads/story.webp" }],
    };
    const inline = '<script id="wk-magazine-fallback" type="application/json">' + JSON.stringify(fallback) + '</script>';
    const hero = '<link rel="preload" as="image" href="https://media.wakilisha.africa/uploads/story.webp" fetchpriority="high" data-wakilisha-lcp-preload="magazine" data-wakilisha-lcp-path="/magazine" />';
    const html = (route: string, body: string) => '<!doctype html><html><head>' +
      '<title>' + route + ' | WAKILISHA</title>' +
      '<meta name="robots" content="index, follow" />' +
      '<link rel="canonical" href="https://wakilisha.africa' + route + '" />' +
      '<meta property="og:title" content="WAKILISHA" />' +
      '<script id="wk-jsonld-primary" type="application/ld+json">' + JSON.stringify({ "@context": "https://schema.org", "@type": "WebPage", url: "https://wakilisha.africa" + route }) + '</script>' +
      '</head><body><div id="root"></div>' + body + '</body></html>';
    const env = { ...process.env, WAKILISHA_ACCEPTED_PRERENDER_DIR: accepted, WAKILISHA_ACCEPTED_PRERENDER_SHA256: "" };

    try {
      mkdirSync(path.join(accepted, "magazine"), { recursive: true });
      mkdirSync(output, { recursive: true });
      writeFileSync(path.join(accepted, "index.html"), html("/", inline));
      writeFileSync(path.join(accepted, "magazine", "index.html"), html("/magazine", hero + inline));
      writeFileSync(path.join(accepted, "seo-metadata-manifest.json"), JSON.stringify({ "/magazine": { title: "Magazine" } }));
      writeFileSync(path.join(accepted, "public-magazine-fallback.json"), JSON.stringify(fallback));
      writeFileSync(path.join(accepted, "sitemap.xml"), '<urlset><url><loc>https://wakilisha.africa/magazine</loc></url></urlset>');
      writeFileSync(path.join(output, "index.html"), '<!doctype html><html><head><title>New application</title><link rel="canonical" href="https://wakilisha.africa/" /></head><body><div id="root"></div><script src="/assets/new-entry.js"></script></body></html>');

      const magazinePath = path.join(accepted, "magazine", "index.html");
      const acceptedMagazine = readFileSync(magazinePath, "utf8");
      writeFileSync(magazinePath, acceptedMagazine.replace(
        'href="https://wakilisha.africa/magazine"',
        'href="https://wakilisha.africa/not-magazine"',
      ));
      const badCanonicalSeal = spawnSync(process.execPath, [script, "--seal"], { cwd: work, env, encoding: "utf8" });
      expect(badCanonicalSeal.status).not.toBe(0);
      expect(badCanonicalSeal.stderr).toContain("Canonical route mismatch");
      writeFileSync(magazinePath, acceptedMagazine);

      const fallbackPath = path.join(accepted, "public-magazine-fallback.json");
      writeFileSync(fallbackPath, JSON.stringify({
        ...fallback,
        stories: [{ ...fallback.stories[0], title: "Unaccepted change" }],
      }));
      const badFallbackSeal = spawnSync(process.execPath, [script, "--seal"], { cwd: work, env, encoding: "utf8" });
      expect(badFallbackSeal.status).not.toBe(0);
      expect(badFallbackSeal.stderr).toContain("Magazine inline fallback differs");
      writeFileSync(fallbackPath, JSON.stringify(fallback));

      const seal = spawnSync(process.execPath, [script, "--seal"], { cwd: work, env, encoding: "utf8" });
      expect(seal.status, seal.stderr).toBe(0);
      const hash = seal.stdout.match(/ACCEPTED_PRERENDER_SHA256=([a-f0-9]{64})/)?.[1];
      expect(hash).toMatch(/^[a-f0-9]{64}$/);

      const pinned = { ...env, WAKILISHA_ACCEPTED_PRERENDER_SHA256: hash };
      const check = spawnSync(process.execPath, [script, "--check"], { cwd: work, env: pinned, encoding: "utf8" });
      expect(check.status, check.stderr).toBe(0);
      const restore = spawnSync(process.execPath, [script, "--restore"], { cwd: work, env: pinned, encoding: "utf8" });
      expect(restore.status, restore.stderr).toBe(0);
      const rootHtml = readFileSync(path.join(output, "index.html"), "utf8");
      const magazineHtml = readFileSync(path.join(output, "magazine", "index.html"), "utf8");
      expect(rootHtml).toContain("/assets/new-entry.js");
      expect(rootHtml).toContain("wk-jsonld-primary");
      expect(rootHtml).toContain("wk-magazine-fallback");
      expect(magazineHtml).toContain(hero);
      expect(magazineHtml).toContain("https://wakilisha.africa/magazine");
      expect(readFileSync(path.join(output, "sitemap.xml"), "utf8")).toContain("<urlset>");

      writeFileSync(path.join(accepted, "seo-metadata-manifest.json"), '{"changed":true}');
      const tamper = spawnSync(process.execPath, [script, "--check"], { cwd: work, env: pinned, encoding: "utf8" });
      expect(tamper.status).not.toBe(0);
      expect(tamper.stderr).toContain("Accepted snapshot file changed");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe(
  "public SEO vertical contract",
  () => {
    it(
      "keeps Playlists first class across route, sitemap, metadata, prerender, and audit authority",
      () => {
        expect(router)
          .toContain(
            'path: "/playlists"',
          );

        expect(router)
          .toContain(
            'path: "/playlists/:slug"',
          );

        expect(seoEdge)
          .toContain(
            '{ loc: makeUrl("/playlists"), url_type: "static" }',
          );

        expect(seoEdge)
          .toContain(
            '"list_public_playlists"',
          );

        expect(seoEdge)
          .toContain(
            '"public_playlist"',
          );

        expect(seoEdge)
          .toContain(
            'kind: "playlist"',
          );

        expect(seoEdge)
          .toContain(
            'ogType: "music.playlist"',
          );

        expect(prerender)
          .toContain(
            '"/playlists": {',
          );

        expect(prerender)
          .toContain(
            'model.kind === "playlist"',
          );

        expect(prerender)
          .toContain(
            '"MusicPlaylist"',
          );

        expect(prerender)
          .toContain(
            'Playlist metadata manifest loaded:',
          );

        expect(routeManifest)
          .toContain(
            "/playlists",
          );

        expect(sitemapBuilder)
          .toContain(
            '<a href="/playlists">Playlists</a>',
          );

        expect(seoAudit)
          .toContain(
            '"/playlists: missing from SEO metadata manifest."',
          );

        expect(adminSeo)
          .toContain(
            '"playlist_detail"',
          );

        expect(adminSeo)
          .toContain(
            '"playlist"',
          );
      },
    );

    it(
      "keeps work-backed public People in dynamic SEO metadata and prerender authority without inventing a People collection page",
      () => {
        expect(router)
          .toContain(
            'path: "/people/:slug"',
          );

        expect(router)
          .not.toContain(
            'path: "/people"',
          );

        expect(seoEdge)
          .toContain(
            '.from("wk_resource_index")',
          );

        expect(seoEdge)
          .toContain(
            '"get_public_person"',
          );

        expect(seoEdge)
          .toContain(
            '"list_public_person_work"',
          );

        expect(seoEdge)
          .toContain(
            "workData.length === 0",
          );

        expect(seoEdge)
          .toContain(
            '"public_person"',
          );

        expect(seoEdge)
          .toContain(
            'kind: "person"',
          );

        expect(prerender)
          .toContain(
            'model.kind === "person"',
          );

        expect(prerender)
          .toContain(
            'Person metadata manifest loaded:',
          );

        expect(sitemapBuilder)
          .toContain(
            '"people"',
          );

        expect(adminSeo)
          .toContain(
            '"person_detail"',
          );

        expect(adminSeo)
          .toContain(
            '"person"',
          );
      },
    );

    it(
      "derives Article image and typed author metadata from one public Magazine listing fetch",
      () => {
        expect(
          prerender.match(
            /\/magazine\?limit=1000/g,
          )?.length,
        ).toBe(1);

        expect(prerender)
          .toContain(
            "async function fetchArticleManifests()",
          );

        expect(prerender)
          .toContain(
            "ARTICLE_IMAGE_BY_PATH = articleManifests.imageByPath;",
          );

        expect(prerender)
          .toContain(
            "ARTICLE_METADATA_BY_PATH = articleManifests.metadataByPath;",
          );

        expect(prerender)
          .not.toContain(
            "fetchArticleImageManifest()",
          );

        expect(prerender)
          .not.toContain(
            "fetchArticleMetadataManifest()",
          );
      },
    );

    it(
      "uses manifest timeout and retry authority for Artist metadata",
      () => {
        const start =
          prerender.indexOf(
            "async function fetchArtistMetadataManifest()",
          );
        const end =
          prerender.indexOf(
            "\n\nfunction cleanPath",
            start,
          );
        const artistManifest =
          prerender.slice(
            start,
            end,
          );

        expect(start)
          .toBeGreaterThanOrEqual(0);
        expect(end)
          .toBeGreaterThan(start);
        expect(artistManifest)
          .toContain(
            "PRERENDER_MANIFEST_TIMEOUT_MS",
          );
        expect(artistManifest)
          .toContain(
            "PRERENDER_MANIFEST_RETRY_COUNT",
          );
        expect(artistManifest)
          .toContain(
            "Artist metadata manifest retry",
          );
        expect(artistManifest)
          .toContain(
            "Artist metadata manifest unavailable after",
          );
      },
    );

    it(
      "keeps work-backed public Organizations in dynamic SEO authority without inventing an Organization collection page",
      () => {
        expect(router)
          .toContain(
            'path: "/organizations/:slug"',
          );

        expect(router)
          .not.toContain(
            'path: "/organizations"',
          );

        expect(seoEdge)
          .toContain(
            '"list_public_article_author_organization_paths"',
          );

        expect(seoEdge)
          .toContain(
            '"get_public_organization"',
          );

        expect(seoEdge)
          .toContain(
            '"list_public_organization_work"',
          );

        expect(seoEdge)
          .toContain(
            '"public_organization"',
          );

        expect(seoEdge)
          .toContain(
            'kind: "organization"',
          );

        expect(prerender)
          .toContain(
            'authorOrganizationPath',
          );

        expect(prerender)
          .toContain(
            'model.kind === "organization"',
          );

        expect(prerender)
          .toContain(
            'Organization metadata manifest loaded:',
          );

        expect(prerender)
          .toContain(
            '"@type": "Organization"',
          );

        expect(sitemapBuilder)
          .toContain(
            '"organizations"',
          );

        expect(seoAudit)
          .toContain(
            '"/organizations/"',
          );

        expect(seoAudit)
          .toContain(
            '"public_organization"',
          );

        expect(adminSeo)
          .toContain(
            '"organization_detail"',
          );

        expect(adminSeo)
          .toContain(
            '"organization"',
          );
      },
    );

    it(
      "keeps private or personal product surfaces outside this SEO contract",
      () => {
        expect(seoEdge)
          .not.toContain(
            'makeUrl("/following")',
          );

        expect(seoEdge)
          .not.toContain(
            'makeUrl("/start")',
          );

        expect(routeManifest)
          .not.toContain(
            "/following",
          );

        expect(routeManifest)
          .not.toContain(
            "/start",
          );
      },
    );
  },
);


describe("governed publication receipt parity", () => {
  // The current receipt is only trustworthy after a separate, governed source
  // projection. These deterministic cases test parity, not receipt acquisition.
  const sha = (value: string | Buffer) =>
    crypto.createHash("sha256").update(value).digest("hex");

  const html = (route: string) =>
    '<!doctype html><html><head><title>' + route + ' | WAKILISHA</title>' +
    '<meta name="robots" content="index, follow" />' +
    '<link rel="canonical" href="https://wakilisha.africa' + route + '" />' +
    '<meta property="og:title" content="WAKILISHA" />' +
    '<script id="wk-jsonld-primary" type="application/ld+json">' +
    JSON.stringify({ "@type": "WebPage", url: "https://wakilisha.africa" + route }) +
    '</script></head><body></body></html>';

  const item = (route: string, source: string, subjectId: string, revision = "v1") => ({
    path: route,
    source,
    subjectId,
    revision: sha(revision),
    seoSha256: extractSeo(html(route), route),
  });

  const receipt = (): any => {
    const epoch = sha("epoch-one");
    return {
      format: 1,
      origin: "https://wakilisha.africa",
      complete: true,
      sourceEpoch: epoch,
      capturedAt: "2026-11-14T10:00:00Z",
      surfaces: Object.fromEntries(SURFACES.map(source => [
        source,
        { complete: true, sourceEpoch: epoch, rowCount: source === "static" ? 2 : 0, digest: sha(source) },
      ])),
      routes: [
        item("/", "static", "root"),
        item("/magazine", "static", "magazine"),
      ],
      retired: [],
    };
  };
  const nextEpoch = (value: any) => {
    const epoch = sha("epoch-two");
    value.sourceEpoch = epoch;
    for (const surface of Object.values(value.surfaces) as any[]) surface.sourceEpoch = epoch;
  };
  const put = (root: string, relative: string, body: string) => {
    const target = path.join(root, relative);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, body);
  };

  it("replays an unchanged complete source and invalidates new publications or corrections", () => {
    const accepted = receipt();
    const current = structuredClone(accepted);
    nextEpoch(current);
    expect(differences(accepted, current)).toEqual([]);

    current.routes.push(item("/artists/new-artist", "artists", "artist-uuid"));
    current.surfaces.artists.digest = sha("new publication");
    expect(differences(accepted, current)).toContain("ROUTE_ADDED /artists/new-artist");

    current.routes.pop();
    current.routes[1].revision = sha("corrected article");
    current.surfaces.static.digest = sha("corrected SEO source");
    expect(differences(accepted, current)).toContain("ROUTE_CHANGED /magazine");
    current.sourceEpoch = accepted.sourceEpoch;
    for (const surface of Object.values(current.surfaces) as any[]) {
      surface.sourceEpoch = accepted.sourceEpoch;
    }
    assert.throws(() => differences(accepted, current), /Content changed inside one source epoch/);
  });

  it("requires exact withdrawal and route-retirement receipts without resurrecting private paths", () => {
    const accepted = receipt();
    const current = structuredClone(accepted);
    nextEpoch(current);
    current.routes.pop();
    assert.throws(() => differences(accepted, current), /without exact governed retirement/);

    current.retired.push({
      path: "/magazine",
      source: "static",
      subjectId: "magazine",
      reason: "withdrawn",
      eventSha256: sha("withdrawal-event"),
    });
    expect(differences(accepted, current)).toContain("ROUTE_RETIRED /magazine reason=withdrawn");

    current.routes.push(item("/journal", "static", "magazine"));
    assert.throws(() => verifyReceipt(current, "bad"), /Nonpublic subject still has active route/);
    current.retired[0].reason = "redirected";
    current.retired[0].target = "/journal";
    expect(differences(accepted, current)).toContain("ROUTE_ADDED /journal");
    const originPlan = renderRetirementLocations(current);
    expect(originPlan).toContain("location = /magazine { return 308 https://wakilisha.africa/journal$is_args$args; }");
    expect(originPlan).toContain("location = /magazine/ { return 308 https://wakilisha.africa/journal$is_args$args; }");
    current.retired[0].target = "/";
    assert.throws(() => verifyReceipt(current, "bad"), /Redirect target missing or changes subject/);
    assert.throws(() => renderRetirementLocations(current), /changes public subject/);

    const historical = structuredClone(accepted);
    historical.retired.push({
      path: "/historical",
      source: "static",
      subjectId: "historical",
      reason: "superseded",
      eventSha256: sha("historical-retirement"),
    });
    assert.throws(() => differences(accepted, historical), /Content changed inside one source epoch/);
    nextEpoch(historical);
    expect(differences(accepted, historical)).toEqual(["RETIREMENT_ADDED /historical reason=superseded"]);
    expect(renderRetirementLocations(historical)).toContain("location = /historical { return 410; }");
    const unsafe = structuredClone(historical);
    unsafe.retired[0].path = "/foo;return";
    assert.throws(() => renderRetirementLocations(unsafe), /Unsafe or conflicting/);
  });

  it("rejects incomplete scans, stale receipts, changed path ownership, and private-route leaks", () => {
    const accepted = receipt();
    const current = structuredClone(accepted);
    current.surfaces.people.complete = false;
    assert.throws(() => differences(accepted, current), /Incomplete source scan/);

    const older = structuredClone(accepted);
    older.capturedAt = "2026-11-13T10:00:00Z";
    assert.throws(() => differences(accepted, older), /predates accepted publication/);

    const reused = structuredClone(accepted);
    nextEpoch(reused);
    reused.routes[1].subjectId = "different-subject";
    assert.throws(() => differences(accepted, reused), /Canonical path reused/);

    const privateRoute = structuredClone(accepted);
    privateRoute.routes.push(item("/admin/secret", "static", "secret"));
    assert.throws(() => verifyReceipt(privateRoute, "bad"), /Private route/);
  });

  it("pins both receipts, rejects tampering, and audits real SEO output without network reads", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "wk-governed-seo-"));
    const accepted = receipt();
    const currentFile = path.join(dir, "current.json");
    const acceptedFile = path.join(dir, "accepted.json");
    const script = path.resolve("scripts/seo/verify-governed-publication.mjs");
    try {
      put(dir, "index.html", html("/"));
      put(dir, "magazine/index.html", html("/magazine"));
      put(dir, "seo-metadata-manifest.json", JSON.stringify({ "/": {}, "/magazine": {} }));
      put(dir, "sitemap.xml", '<urlset><url><loc>https://wakilisha.africa/</loc></url><url><loc>https://wakilisha.africa/magazine</loc></url></urlset>');
      expect(auditArtifact(dir, accepted)).toBe(2);
      put(dir, "seo-metadata-manifest.json", JSON.stringify({ "/": {}, "/magazine": {}, "/extra": {} }));
      assert.throws(() => auditArtifact(dir, accepted), /SEO manifest membership mismatch/);
      put(dir, "seo-metadata-manifest.json", JSON.stringify({ "/": {}, "/magazine": {} }));

      put(dir, "accepted.json", JSON.stringify(accepted));
      put(dir, "current.json", JSON.stringify(accepted));
      const env = {
        ...process.env,
        WAKILISHA_ACCEPTED_PUBLICATION_SHA256: sha(readFileSync(acceptedFile)),
        WAKILISHA_CURRENT_PUBLICATION_SHA256: sha(readFileSync(currentFile)),
      };
      const passed = spawnSync(process.execPath, [script, "--verify", acceptedFile, currentFile, dir], { env, encoding: "utf8" });
      expect(passed.status, passed.stderr).toBe(0);
      expect(passed.stdout).toContain("PRODUCTION_NETWORK_READS=0");
      expect(passed.stdout).toContain("GOVERNED_PUBLICATION_ARTIFACT_PARITY=PASS");

      put(dir, "current.json", JSON.stringify({ ...accepted, extra: "tamper" }));
      const tampered = spawnSync(process.execPath, [script, "--verify", acceptedFile, currentFile, dir], { env, encoding: "utf8" });
      expect(tampered.status).not.toBe(0);
      expect(tampered.stderr).toContain("current receipt hash mismatch");

      const candidate = structuredClone(accepted);
      nextEpoch(candidate);
      candidate.routes.push(item("/artists/new-artist", "artists", "artist-uuid"));
      candidate.surfaces.artists.digest = sha("new publication");
      const candidateMetadata = JSON.stringify(Object.fromEntries(candidate.routes.map((route: any) => [route.path, {title:route.path,robots:"index, follow"}])));
      const inventory = makeInventory(Buffer.from(candidateMetadata), candidate.sourceEpoch);
      candidate.manifestSha256 = inventory.manifestSha256;
      candidate.capturedAt = new Date(Date.now()-1000).toISOString();
      candidate.sourceEvidenceValidUntil = new Date(Date.now()+120000).toISOString().replace('Z','000Z');
      put(dir, "current.json", JSON.stringify(candidate));
      const candidateEnv = { ...env, WAKILISHA_CURRENT_PUBLICATION_SHA256: sha(readFileSync(currentFile)) };
      const verifyCandidate = () => spawnSync(process.execPath, [script, "--verify-candidate", acceptedFile, currentFile, dir], { env: candidateEnv, encoding: "utf8" });
      const stale = verifyCandidate();
      expect(stale.status).not.toBe(0);
      expect(stale.stderr).toContain("Artifact missing or unsafe");

      put(dir, "artists/new-artist/index.html", html("/artists/new-artist"));
      put(dir, "seo-metadata-manifest.json", candidateMetadata);
      put(dir, INVENTORY_FILE, JSON.stringify(inventory));
      put(dir, "sitemap.xml", '<urlset><url><loc>https://wakilisha.africa/</loc></url><url><loc>https://wakilisha.africa/magazine</loc></url><url><loc>https://wakilisha.africa/artists/new-artist</loc></url></urlset>');
      const reuse = spawnSync(process.execPath, [script, "--verify", acceptedFile, currentFile, dir], { env: candidateEnv, encoding: "utf8" });
      expect(reuse.status).not.toBe(0);
      expect(reuse.stderr).toContain("Do not reuse old HTML");
      const candidateResult = verifyCandidate();
      expect(candidateResult.status, candidateResult.stderr).toBe(0);
      expect(candidateResult.stdout).toContain("GOVERNED_PUBLICATION_CANDIDATE_PARITY=PASS");
      expect(candidateResult.stdout).toContain("GOVERNED_PUBLICATION_ORIGIN_HTTP_VERIFIED=false");
      expect(candidateResult.stdout).toContain("PUBLICATION_ACTIVATION_AUTHORITY=NONE");
      expect(candidateResult.stdout).not.toContain("GOVERNED_PUBLICATION_RECEIPT_PARITY=PASS");
      expect(candidateResult.stdout).not.toContain("GOVERNED_PUBLICATION_ARTIFACT_PARITY=PASS");
      assert.throws(()=>auditArtifact(dir,{...candidate,sourceEvidenceValidUntil:"2026-01-01T00:00:00.000000Z"}), /validity|expired/);
      const planDir = mkdtempSync(path.join(tmpdir(),"wk-origin-plan-"));
      try {
        const plan = path.join(planDir,"retirements.conf");
        const emit = (file: string) => spawnSync(process.execPath, [script,"--emit-origin-retirements",acceptedFile,currentFile,dir,file], {env:candidateEnv,encoding:"utf8"});
        expect(emit(path.join(dir,"bad.conf")).stderr).toContain("outside the public artifact");
        expect(emit(plan).status).toBe(0);
        expect(readFileSync(plan,"utf8")).toContain("governed retirement locations");
        expect(emit(plan).status).not.toBe(0);
      } finally { rmSync(planDir,{recursive:true,force:true}); }
      put(dir, "unexpected/index.html", html("/unexpected"));
      expect(verifyCandidate().stderr).toContain("Unexpected HTML outside governed inventory");
      rmSync(path.join(dir,"unexpected"),{recursive:true,force:true});
      put(dir, "search/index.html", html("/search"));
      expect(verifyCandidate().stderr).toContain("Robots mismatch");
      put(dir, "search/index.html", html("/search").replace('content="index, follow"','content="noindex, follow"'));
      expect(verifyCandidate().status).toBe(0);
      rmSync(path.join(dir,"search"),{recursive:true,force:true});
      put(dir, "seo-metadata-manifest.json", candidateMetadata + " ");
      expect(verifyCandidate().stderr).toContain("SEO manifest digest mismatch");
      put(dir, "seo-metadata-manifest.json", candidateMetadata);
      rmSync(path.join(dir, INVENTORY_FILE));
      expect(verifyCandidate().stderr).toContain("Candidate requires independently bound governed artifact inventory");

      rmSync(path.join(dir, "artists"), { recursive: true, force: true });
      put(dir, "seo-metadata-manifest.json", JSON.stringify({ "/": {}, "/magazine": {} }));
      put(dir, "sitemap.xml", '<urlset><url><loc>https://wakilisha.africa/</loc></url><url><loc>https://wakilisha.africa/magazine</loc></url></urlset>');
      put(dir, "magazine/index.html", html("/changed-canonical"));
      assert.throws(() => auditArtifact(dir, accepted), /Canonical mismatch/);
      put(dir, "magazine/index.html", html("/magazine"));

      accepted.routes.pop();
      accepted.retired.push({
        path: "/magazine",
        source: "static",
        subjectId: "magazine",
        reason: "withdrawn",
        eventSha256: sha("withdrawal"),
      });
      assert.throws(() => auditArtifact(dir, accepted), /Unlisted public sitemap route/);
      put(dir, "sitemap.xml", '<urlset><url><loc>https://wakilisha.africa/</loc></url></urlset>');
      assert.throws(() => auditArtifact(dir, accepted), /Retired route still has public HTML/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("governed source scanning is an out-of-band read-only transaction", () => {
  const fixture = () => {
    const root = mkdtempSync(path.join(tmpdir(), "wk-source-scan-"));
    for (const name of SOURCE_STATIC_INPUTS) {
      const target = path.join(root, name);
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, name + "\n");
    }
    return root;
  };

  it("constructs one deterministic, credential-free managed SQL snapshot for the entire reviewed allowlist", () => {
    const sql = managedSourceSql();
    expect(sql.startsWith("/* WAKILISHA governed SEO")).toBe(true);
    expect(sql).toContain("transaction_read_only");
    expect(sql).toContain("extensions.digest");
    expect(sql).toContain("LIMIT 20001");
    expect(sql).toContain('FROM "public"."wk_articles"');
    expect(sql).toContain('FROM "editorial"."resources"');
    expect(sql).toContain("pg-jsonb-row-sha256-v3");
    expect(sql).toContain("editorial.seo_governed_publication_evidence_v1()");
    expect(sql).not.toContain("service_role");
    expect(sql).not.toMatch(/\\b(?:INSERT INTO|UPDATE .* SET|DELETE FROM|DROP TABLE|TRUNCATE TABLE)\\b/i);
    expect(managedSourceSql()).toBe(sql);
    expect(SOURCE_SCAN_TABLES).toHaveLength(46);
    expect(sql).toContain('FROM "editorial"."credit_governance"');
    expect(sql).toContain('FROM "editorial"."organization_type_assignments"');
    expect(sql).toContain('FROM "editorial"."organization_types"');
    expect(sql).not.toContain('FROM "public"."user_profiles"');
    expect(sql).not.toContain('FROM "messaging".');
  });

  it("rejects forged, incomplete, writable, over-budget and duplicate managed fingerprints", async () => {
    const root = fixture();
    try {
      const make = () => ({
        protocol: MANAGED_SCAN_FORMAT,
        projectRef: "pgzizndxdyhqmtyywjmt",
        role: "supabase_read_only_user",
        transactionReadOnly: "on",
        isolation: "repeatable read",
        publicationEvidence:restrictedFixture("2026-11-22T12:00:00.000Z"),
        capturedAt: "2026-11-22T12:00:00.000Z",
        transactionSnapshot: "11:11:",
        roleFlags: {
          superuser: false, bypassRls: true, createRole: false,
          createDb: false, replication: false,
        },
        tables: SOURCE_SCAN_TABLES.map(d => ({
          name: d.name, table: d.schema + "." + d.table,
          rowCount: d.name === "articles" ? 1 : 0,
          uniqueCount: d.name === "articles" ? 1 : 0,
          digest: "a".repeat(64),
          privileges: {
            select: true, insert: false, update: false,
            delete: false, truncate: false,
          },
        })),
      });
      const accepted = verifyManagedEvidence({ evidence: make() }, root);
      expect(accepted.queryCount).toBe(1);
      expect(accepted.protocol).toBe("pg-jsonb-row-sha256-v3");
      expect(accepted.tables.articles.rowCount).toBe(1);
      expect(accepted.rowCount).toBe(1);
      expect(accepted.sourceEpoch).toMatch(/^[a-f0-9]{64}$/);
      expect(accepted.publicationReceipt).toBe(false);
      expect(accepted.publicationActivationAuthority).toBe(false);
      expect(verifyManagedScan(accepted)).toEqual(accepted);
      expect(()=>verifyManagedScan({...accepted,publicationReceipt:true})).toThrow("provenance");
      expect(()=>verifyManagedScan({...accepted,querySha256:"0".repeat(64)})).toThrow("source query");
      expect(JSON.stringify(accepted)).not.toContain("secret");
      expect(verifyManagedEvidence({ evidence: make() }, root).sourceEpoch)
        .toBe(accepted.sourceEpoch);
      const replay = {
        ...verifyManagedEvidence({ evidence: make() }, root),
        capturedAt: "2026-11-22T12:01:00.000Z",
      };
      expect(validateReplay(accepted,replay).sourceEpoch).toBe(accepted.sourceEpoch);
      expect(validateReplay(accepted,replay).publicationActivationAuthority).toBe(false);
      // The acquisition adapter may generate a tombstone only from positive
      // source state bound to a complete current managed-statement projection.
      const {retirementBasis,retirementRequests,retirementFactsSql}=await import("../../scripts/seo/governed-publication-stage.mjs");
      const {owners,stable,sha}=await import("../../scripts/seo/governed-publication-lifecycle.mjs");
      const id="00000000-0000-4000-8000-000000000001",keep="00000000-0000-4000-8000-000000000002";
      const entry=(sourceId:string)=>({sourceTable:"registry_tracks",sourceId,title:"Fixture",robots:"index, follow"});
      const previous={"/tracks/artist/old":entry(id),"/tracks/artist/keep":entry(keep)};
      const metadata={"/tracks/artist/keep":entry(keep)};
      const prior={sourceEpoch:accepted.sourceEpoch,capturedAt:accepted.capturedAt,routes:owners(previous),retired:[]};
      const stamp="2026-11-22T12:01:00.000Z";
      const scan=verifyManagedEvidence({...make(),protocol:"pg-jsonb-row-sha256-v4",isolation:"read committed",capturedAt:stamp,publicationEvidence:restrictedFixture(stamp)},root,{inputSha256:sha("fixture input"),metadataSha256:sha(stable(metadata)),articleSha256:sha("fixture article")});
      const requests=retirementRequests(prior,metadata);
      const fact={path:"/tracks/artist/old",source:"tracks",subjectId:id,fact:{identity:id,state:"archived",authority:"public.registry_tracks",changedAt:stamp}};
      const proof={format:1,kind:"wakilisha-authoritative-retirement-source",acceptedSourceEpoch:prior.sourceEpoch,acceptedReceiptSha256:sha("fixture receipt"),sourceEpoch:scan.sourceEpoch,capturedAt:stamp,querySha256:sha(retirementFactsSql(requests)),projectionSha256:sha(stable(scan)),observedScan:scan,facts:[fact],publicationActivationAuthority:false};
      expect(retirementBasis(prior,metadata,proof).envelope.events[0].reason).toBe("withdrawn");
      expect(retirementBasis(prior,metadata,{...proof,facts:[]}).complete).toBe(false);
      expect(retirementBasis(prior,metadata,{...proof,facts:[{...fact,fact:{...fact.fact,state:"needs_review"}}]}).complete).toBe(false);
      expect(retirementBasis(prior,metadata,{...proof,facts:[{...fact,fact:{...fact.fact,changedAt:prior.capturedAt}}]}).complete).toBe(false);
      expect(()=>retirementBasis(prior,metadata,{...proof,facts:[fact,fact]})).toThrow(/Ambiguous/);
      expect(()=>retirementBasis(prior,metadata,{...proof,querySha256:sha("forged query")})).toThrow(/query or scan/);
      expect(()=>retirementBasis(prior,{...metadata,"/tracks/artist/different":entry(id)},proof)).toThrow();

      const changedGovernance = make();
      changedGovernance.tables.find(row => row.name === "credit_governance")!.digest = "c".repeat(64);
      const governedCorrection = verifyManagedEvidence(changedGovernance, root);
      expect(governedCorrection.sourceEpoch).not.toBe(accepted.sourceEpoch);
      for (const surface of ["people", "organizations", "magazine", "playlists"]) {
        expect(governedCorrection.surfaces[surface].digest).not.toBe(accepted.surfaces[surface].digest);
      }
      expect(governedCorrection.surfaces.charts.digest).toBe(accepted.surfaces.charts.digest);
      expect(() => validateReplay(accepted, governedCorrection)).toThrow("state changed during replay");
      expect(() => validateReplay(accepted,{...replay,sourceEpoch:"b".repeat(64)}))
        .toThrow("source epoch mismatch");
      expect(() => validateReplay(accepted,{...replay,capturedAt:"2026-11-22T12:20:00.000Z",publicationEvidence:restrictedFixture("2026-11-22T12:20:00.000Z")}))
        .toThrow("too far apart");


      const readCommitted=make(); readCommitted.isolation="read committed";
      expect(()=>verifyManagedEvidence(readCommitted,root)).toThrow("repeatable snapshot");
      const missingEvidence={...make(),publicationEvidence:undefined};
      expect(()=>verifyManagedEvidence(missingEvidence,root)).toThrow("restricted evidence envelope");
      const personChange=verifyManagedEvidence({...make(),publicationEvidence:restrictedFixture("2026-11-22T12:00:00.000Z","d".repeat(64))},root);
      expect(personChange.surfaces.people.digest).not.toBe(accepted.surfaces.people.digest);
      expect(personChange.surfaces.playlists.digest).toBe(accepted.surfaces.playlists.digest);
      const playlistChange=verifyManagedEvidence({...make(),publicationEvidence:restrictedFixture("2026-11-22T12:00:00.000Z","a".repeat(64),"e".repeat(64))},root);
      expect(playlistChange.surfaces.playlists.digest).not.toBe(accepted.surfaces.playlists.digest);
      expect(playlistChange.surfaces.people.digest).toBe(accepted.surfaces.people.digest);
      expect(playlistChange.surfaces.charts.digest).toBe(accepted.surfaces.charts.digest);
      const early=verifyManagedEvidence({...make(),publicationEvidence:restrictedFixture("2026-11-22T12:00:00.000Z","a".repeat(64),"b".repeat(64),"2026-11-22T12:00:30.000000Z")},root);
      expect(()=>validateReplay(early,replay)).toThrow("expired");
      const transportCommands: string[]=[];
      const transport={async query(sql:string) {
        transportCommands.push(sql);
        if (sql===managedSourceSql()) return {rows:[{evidence:make()}]};
        if (sql.startsWith("SELECT txid_current_snapshot()")) return {rows:[{snapshot:"11:11:",captured_at:"2026-11-22T12:00:01.000Z"}]};
        return {rows:[]};
      }};
      expect((await collectManagedWithClient(transport,root)).sourceEpoch).toBe(accepted.sourceEpoch);
      expect(transportCommands[0]).toContain("REPEATABLE READ READ ONLY");
      expect(transportCommands.at(-1)).toBe("COMMIT");
      const rejectedCommands: string[]=[];
      const wrongSnapshot={async query(sql:string) {
        rejectedCommands.push(sql);
        if (sql===managedSourceSql()) return {rows:[{evidence:make()}]};
        if (sql.startsWith("SELECT txid_current_snapshot()")) return {rows:[{snapshot:"wrong",captured_at:"2026-11-22T12:00:01.000Z"}]};
        return {rows:[]};
      }};
      await expect(collectManagedWithClient(wrongSnapshot,root)).rejects.toThrow("Lost repeatable-read");
      expect(rejectedCommands.at(-1)).toBe("ROLLBACK");
      const denied = make();
      denied.role = "postgres";
      expect(() => verifyManagedEvidence(denied, root)).toThrow("role");
      const writeGrant = make();
      writeGrant.tables[0].privileges.update = true;
      expect(() => verifyManagedEvidence(writeGrant, root)).toThrow("writable");
      const duplicate = make();
      duplicate.tables[0].uniqueCount = 0;
      expect(() => verifyManagedEvidence(duplicate, root)).toThrow("nonunique");
      const tooMany = make();
      tooMany.tables[0].rowCount = 20001;
      tooMany.tables[0].uniqueCount = 20001;
      expect(() => verifyManagedEvidence(tooMany, root)).toThrow("over-budget");
      const missing = make();
      missing.tables.pop();
      expect(() => verifyManagedEvidence(missing, root)).toThrow("Incomplete");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  const mockDb = (options: { writeGrant?: boolean; drift?: boolean; bypassRls?: boolean; badKey?: boolean; mutateStatic?: () => void } = {}) => {
    const commands: string[] = [];
    let title = "Published";
    const client = {
      async query(sql: string, args?: unknown[]) {
        commands.push(sql);
        if (sql.startsWith("BEGIN") || sql.startsWith("SET LOCAL") || sql === "COMMIT" || sql === "ROLLBACK") return { rows: [] };
        if (sql.includes("current_user AS role")) return { rows: [{
          role: "supabase_read_only_user", database: "postgres", read_only: "on",
          isolation: "repeatable read", tx_snapshot: "5:5:", captured_at: "2026-11-14T10:00:00Z",
        }] };
        if (sql.includes("FROM pg_roles")) return { rows: [{
          rolsuper: false, rolbypassrls: options.bypassRls !== false,
          rolcreaterole: false, rolcreatedb: false, rolreplication: false,
        }] };
        if (sql.includes("to_regclass")) return { rows: [{
          relkind: "r", sel: true, ins: Boolean(options.writeGrant), upd: false, del: false, trunc: false,
        }] };
        if (sql.includes("editorial.seo_governed_publication_evidence_v1()")) return {rows:[{evidence:restrictedFixture("2026-11-14T10:00:00.000Z")}]};
        if (sql.startsWith("SELECT txid_current_snapshot()")) return { rows: [{
          tx_snapshot: options.drift ? "different" : "5:5:", captured_at: "2026-11-14T10:00:00Z",
        }] };
        if (sql.includes("to_jsonb(src)")) { options.mutateStatic?.(); return { rows:
          sql.includes('"wk_articles"') && Number(args?.[1]) === 0
            ? (options.badKey ? [{ row: { id: "a1", title } }, { row: { id: "a1", title } }] : [{ row: { id: "a1", title } }]) : [],
        }; }
        throw new Error("Unexpected source-scan SQL");
      },
    };
    return { client, commands, change: () => { title = "Corrected"; } };
  };

  it("fingerprints source corrections and preserves one bounded repeatable-read transaction", async () => {
    const root = fixture();
    try {
      const db = mockDb();
      const first = await collectWithClient(db.client, { role: "supabase_read_only_user", repositoryRoot: root });
      expect(first.sourceEpoch).toMatch(/^[a-f0-9]{64}$/);
      expect(first.completeAllowlistScan).toBe(true);
      expect(first.sourceAuthorityCoverage).toBe("review-required");
      expect(first.publicationReceipt).toBe(false);
      expect(first.publicationActivationAuthority).toBe(false);
      expect(first.tables.articles.rowCount).toBe(1);
      expect(Object.keys(first.surfaces)).toHaveLength(15);
      expect(db.commands[0]).toContain("REPEATABLE READ READ ONLY");
      expect(db.commands.at(-1)).toBe("COMMIT");
      expect(JSON.stringify(first)).not.toContain("Published");
      expect(stableSourceJson({ z: 1, a: { y: 2, b: 3 } }))
        .toBe(stableSourceJson({ a: { b: 3, y: 2 }, z: 1 }));
      db.change();
      const corrected = await collectWithClient(db.client, { role: "supabase_read_only_user", repositoryRoot: root });
      expect(corrected.sourceEpoch).not.toBe(first.sourceEpoch);
      expect(SOURCE_SCAN_TABLES.length).toBe(46);
      expect(SOURCE_SCAN_TABLES.find(d => d.name === "credit_governance")?.columns).toEqual(["credit_id", "public_safe", "credit_state"]);
      expect(SOURCE_SCAN_TABLES.find(d => d.name === "playlist_versions")?.columns).toContain("cover_asset_id");
      expect(SOURCE_SCAN_TABLES.some(d => d.table === "wk_guides" || d.table === "wk_resource_index")).toBe(false);
      expect(SOURCE_SCAN_TABLES.some(d => d.schema === "public" && d.table === "guides")).toBe(true);
      expect(SOURCE_SCAN_TABLES.some(d => d.schema === "editorial" && d.table === "resource_aliases")).toBe(true);
      expect(SOURCE_SCAN_TABLES.some(d => d.schema === "public" && d.table === "wk_article_publication_snapshots")).toBe(true);
      expect(SOURCE_SCAN_TABLES.some(d => d.schema === "editorial" && d.table === "article_versions")).toBe(true);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("rejects unsafe credentials, write privileges, RLS-filtered readers and torn source snapshots", async () => {
    const root = fixture();
    const caFile = path.join(root, "approved-test-db-ca.pem");
    // The ordering and expiry of Node's bundled roots vary by release.
    // Select a valid synthetic test input without changing real TLS validation.
    const fixtureNow = Date.now();
    const fixtureCa = tls.rootCertificates.find(pem => {
      const cert = new crypto.X509Certificate(pem);
      return cert.ca && Date.parse(cert.validFrom) <= fixtureNow &&
        fixtureNow < Date.parse(cert.validTo);
    });
    assert.ok(fixtureCa, "Node root store must contain a currently valid CA fixture");
    writeFileSync(caFile, fixtureCa);
    const env = {
      WAKILISHA_SEO_SOURCE_PROJECT_REF: "pgzizndxdyhqmtyywjmt",
      WAKILISHA_SEO_SOURCE_DB_HOST: "db.pgzizndxdyhqmtyywjmt.supabase.co",
      WAKILISHA_SEO_SOURCE_DB_ROLE: "supabase_read_only_user",
      WAKILISHA_SEO_SOURCE_DB_CA_FILE: caFile,
      WAKILISHA_SEO_SOURCE_DATABASE_URL: "postgres://supabase_read_only_user:fixture@db.pgzizndxdyhqmtyywjmt.supabase.co/postgres",
    };
    expect(exactSourceEnvironment(env).config.ssl.rejectUnauthorized).toBe(true);
    expect(exactSourceEnvironment(env).config.ssl.servername).toBe("db.pgzizndxdyhqmtyywjmt.supabase.co");
    expect(exactSourceEnvironment(env).config.ssl.ca).toContain("BEGIN CERTIFICATE");
    expect(() => exactSourceEnvironment({ ...env, WAKILISHA_SEO_SOURCE_DB_CA_FILE: "" })).toThrow("absolute path");
    const bogusCa = path.join(root, "not-a-ca.pem");
    writeFileSync(bogusCa, "untrusted certificate");
    expect(() => exactSourceEnvironment({ ...env, WAKILISHA_SEO_SOURCE_DB_CA_FILE: bogusCa })).toThrow("Invalid database CA PEM");
    expect(() => exactSourceEnvironment({ ...env, WAKILISHA_SEO_SOURCE_PROJECT_REF: "other" })).toThrow("Unapproved");
    expect(() => exactSourceEnvironment({ ...env,
      WAKILISHA_SEO_SOURCE_DB_ROLE: "supabase_etl_admin",
      WAKILISHA_SEO_SOURCE_DATABASE_URL: env.WAKILISHA_SEO_SOURCE_DATABASE_URL.replaceAll("supabase_read_only_user", "supabase_etl_admin"),
    })).toThrow("Unapproved");
    expect(() => exactSourceEnvironment({ ...env, WAKILISHA_SEO_SOURCE_DATABASE_URL: env.WAKILISHA_SEO_SOURCE_DATABASE_URL + "?sslmode=no-verify" })).toThrow("no connection-string overrides");
    try {
      for (const options of [{ writeGrant: true }, { bypassRls: false }, { drift: true }]) {
        const db = mockDb(options);
        await expect(collectWithClient(db.client, {
          role: "supabase_read_only_user", repositoryRoot: root,
        })).rejects.toThrow();
        expect(db.commands.at(-1)).toBe("ROLLBACK");
        expect(db.commands).not.toContain("COMMIT");
      }
      let mutated = false;
      const changed = mockDb({ mutateStatic: () => {
        if (!mutated) { mutated = true; writeFileSync(path.join(root, "public/seo-prerender-routes.txt"), "changed"); }
      } });
      await expect(collectWithClient(changed.client, {
        role: "supabase_read_only_user", repositoryRoot: root,
      })).rejects.toThrow("Static route/code authority changed");
      expect(changed.commands.at(-1)).toBe("ROLLBACK");
      const badKey = mockDb({ badKey: true });
      await expect(collectWithClient(badKey.client, {
        role: "supabase_read_only_user", repositoryRoot: root,
      })).rejects.toThrow("Duplicate adjacent canonical row key");
      expect(badKey.commands.at(-1)).toBe("ROLLBACK");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("governed publication lifecycle identity and evidence", () => {
  it("binds stable Article ownership and fails closed for unresolved or invalid retirement authority", async () => {
    const {owners,planLifecycle,planLegacyAdoption,stable,sha}=await import("../../scripts/seo/governed-publication-lifecycle.mjs");
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002',v='00000000-0000-4000-8000-000000000003',v2='00000000-0000-4000-8000-000000000004';
const oldEpoch=sha('old'),epoch=sha('next');
const entry=(id,ver,title)=>({sourceTable:'wk_article_publication_snapshots',sourceId:ver,subjectId:id,revisionId:ver,title,robots:'index, follow'});
const old=owners({'/magazine/story':entry(a,v,'Original')});
const accepted={sourceEpoch:oldEpoch,routes:old,retired:[]};
const corrected=owners({'/magazine/story':entry(a,v2,'Corrected')});
const moved=owners({'/magazine/new-story':entry(a,v2,'Corrected')});
const base={accepted,current:corrected,sourceEpoch:epoch};
let n=0;const test=(name,fn)=>{fn();n++;console.log('PASS '+name)};
const event=(reason,target)=>({path:'/magazine/story',source:'magazine',subjectId:a,reason,eventSha256:sha('immutable event'),...(target?{target}:{})});
const opts=(events)=>{const eventEnvelope={format:1,sourceEpoch:epoch,acceptedSourceEpoch:oldEpoch,events};return {eventEnvelope,eventEnvelopeSha256:sha(stable(eventEnvelope))};};
test('Article correction preserves subject and changes revision',()=>{assert.equal(old[0].subjectId,corrected[0].subjectId);assert.notEqual(old[0].revision,corrected[0].revision);assert.deepEqual(planLifecycle(base).changes,[{path:'/magazine/story',kind:'correction'}]);});
test('Missing Article stable ID fails closed',()=>assert.throws(()=>owners({'/magazine/story':{...entry(a,v,'Original'),subjectId:undefined}}),/identity binding/));
test('Missing route is HOLD, not inferred 410 or 308',()=>{const p=planLifecycle({...base,current:moved});assert.equal(p.complete,false);assert.equal(p.unresolved[0].candidateTarget,'/magazine/new-story');assert.deepEqual(p.retired,[]);});
test('Same-subject exact 308',()=>assert.equal(planLifecycle({...base,current:moved,...opts([event('redirected','/magazine/new-story')])}).retired[0].target,'/magazine/new-story'));
test('Exact withdrawal 410',()=>assert.equal(planLifecycle({...base,current:[],...opts([event('withdrawn')])}).retired[0].reason,'withdrawn'));
test('Private subject cannot remain active',()=>assert.throws(()=>planLifecycle({...base,current:moved,...opts([event('private')])}),/active subject/));
test('Different subject cannot take old path',()=>assert.throws(()=>planLifecycle({...base,current:owners({'/magazine/story':entry(b,v2,'Other')})}),/different subject/));
test('Wrong target rejected',()=>assert.throws(()=>planLifecycle({...base,current:moved,...opts([event('redirected','/magazine/wrong')])}),/exact current/));
test('Tampered event rejected',()=>assert.throws(()=>planLifecycle({...base,current:moved,...opts([event('redirected','/magazine/new-story')]),eventEnvelopeSha256:sha('wrong')}),/checksum mismatch/));
test('Wrong epoch rejected',()=>{const o=opts([event('withdrawn')]);o.eventEnvelope.sourceEpoch=oldEpoch;o.eventEnvelopeSha256=sha(stable(o.eventEnvelope));assert.throws(()=>planLifecycle({...base,current:[],...o}),/epoch/);});
test('Replayed no-change epoch',()=>assert.equal(planLifecycle({...base,current:old,sourceEpoch:oldEpoch}).changes.length,0));
test('Changed content inside epoch denied',()=>assert.throws(()=>planLifecycle({...base,sourceEpoch:oldEpoch}),/inside one source epoch/));
test('Unused event denied',()=>assert.throws(()=>planLifecycle({...base,...opts([event('withdrawn')])}),/Unused/));
test('Retired resurrection denied',()=>assert.throws(()=>planLifecycle({...base,accepted:{...accepted,routes:[],retired:[event('withdrawn')]}}),/resurrection/));
test('Chart programme and edition separated',()=>{const o=owners({'/charts/top100/latest':{title:'Latest',robots:'index, follow',sourceTable:'wk_chart_programs_v2',sourceId:'top100'},'/charts/top100/2026-12-08':{title:'Edition',robots:'index, follow',sourceTable:'wk_chart_editions_v2',sourceId:'charts2-recording-example'}});assert.equal(o.length,2);assert(o.some(r=>r.subjectId==='program:top100'));});
test('Legacy Chart dated programme owner not silently adopted',()=>assert.throws(()=>owners({'/charts/top100/2026-12-08':{title:'Edition',robots:'index, follow',sourceTable:'wk_chart_programs_v2',sourceId:'top100'}}),/explicit reconciliation/));
test('Private route rejected',()=>assert.throws(()=>owners({'/admin/private':{title:'Private',robots:'index, follow'}}),/Unsafe/));
test('Duplicate subject rejected',()=>assert.throws(()=>owners({'/magazine/story':entry(a,v,'One'),'/magazine/other':entry(a,v2,'Two')}),/Multiple canonical/));
const pins={observationSha256:sha('origin'),manifestSha256:sha('manifest'),artifactIndexSha256:sha('index'),identityEvidenceSha256:sha('bindings'),originRetirementEvidenceSha256:sha('prior retirements')};
const legacy={format:1,kind:'wakilisha-normalized-legacy-adoption-baseline',origin:'https://wakilisha.africa',...pins,paths:old.map(r=>r.path),routes:old.map(({path,source,subjectId})=>({path,source,subjectId})),retired:[]};
const adoption=(baseline=legacy,current=corrected,events)=>{const legacySha256=sha(stable(baseline));const eventEnvelope=events===undefined?undefined:{format:1,sourceEpoch:epoch,legacyBaselineSha256:legacySha256,events};return {legacy:baseline,legacySha256,current,sourceEpoch:epoch,...(eventEnvelope?{eventEnvelope,eventEnvelopeSha256:sha(stable(eventEnvelope))}:{})};};
test('Legacy adoption has no fabricated historical epoch or revision correction',()=>{const p=planLegacyAdoption(adoption());assert.equal(p.complete,true);assert.deepEqual(p.changes,[]);assert.equal(p.sourceEpoch,epoch);assert.equal(p.publicationActivationAuthority,false);assert(!Object.hasOwn(legacy,'sourceEpoch'));});
test('Legacy adoption rejects invented prior epoch',()=>assert.throws(()=>planLegacyAdoption(adoption({...legacy,sourceEpoch:oldEpoch})),/not a governed epoch/));
test('Legacy adoption rejects tampered baseline pin',()=>assert.throws(()=>planLegacyAdoption({...adoption(),legacySha256:sha('wrong')}),/checksum mismatch/));
test('Legacy adoption rejects missing independent origin retirement evidence',()=>assert.throws(()=>planLegacyAdoption(adoption({...legacy,originRetirementEvidenceSha256:null})),/checksum/));
test('Legacy adoption rejects incomplete or conflicting observed path bindings',()=>{assert.throws(()=>planLegacyAdoption(adoption({...legacy,paths:['/magazine/other']})),/binding/);assert.throws(()=>planLegacyAdoption(adoption({...legacy,paths:['/magazine/story','/magazine/other']})),/Incomplete/);});
test('Legacy disappearance is HOLD without events',()=>{const p=planLegacyAdoption(adoption(legacy,moved));assert.equal(p.complete,false);assert.equal(p.unresolved[0].candidateTarget,'/magazine/new-story');assert.deepEqual(p.retired,[]);});
test('Legacy independently bound redirect and withdrawal are exact',()=>{assert.equal(planLegacyAdoption(adoption(legacy,moved,[event('redirected','/magazine/new-story')])).retired[0].target,'/magazine/new-story');const other=owners({'/magazine/other':entry(b,v2,'Other')});assert.equal(planLegacyAdoption(adoption(legacy,other,[event('withdrawn')])).retired[0].reason,'withdrawn');});
test('Legacy retirement cannot use invented prior epoch envelope',()=>{const o=adoption(legacy,moved,[event('redirected','/magazine/new-story')]);o.eventEnvelope.acceptedSourceEpoch=oldEpoch;o.eventEnvelopeSha256=sha(stable(o.eventEnvelope));assert.throws(()=>planLegacyAdoption(o),/epoch or shape/);});
test('Legacy adoption rejects path reuse and wrong redirect target',()=>{assert.throws(()=>planLegacyAdoption(adoption(legacy,owners({'/magazine/story':entry(b,v2,'Other')}))),/different subject/);assert.throws(()=>planLegacyAdoption(adoption(legacy,moved,[event('redirected','/magazine/wrong')])),/exact current/);});
test('Legacy adoption rejects unreconciled Article and dated Chart identity',()=>{assert.throws(()=>planLegacyAdoption(adoption({...legacy,routes:[{path:'/magazine/story',source:'magazine',subjectId:'legacy-id'}]})),/Article ownership/);assert.throws(()=>planLegacyAdoption(adoption({...legacy,paths:['/charts/top100/2026-12-08'],routes:[{path:'/charts/top100/2026-12-08',source:'charts',subjectId:'program:top100'}]})),/Chart ownership/);});
test('Legacy existing retirement history cannot be silently resurrected',()=>{const previous={...event('withdrawn'),path:'/magazine/other'};assert.throws(()=>planLegacyAdoption(adoption({...legacy,retired:[previous]})),/became active/);});
test('Legacy evidence cannot enter ordinary governed lifecycle',()=>assert.throws(()=>planLifecycle({...base,accepted:legacy}),/checksum/));
console.log('LIFECYCLE_TESTS='+n);
  });
});

describe("historical legacy origin reconciliation", () => {
  it("binds exact historical bytes and refuses invented ownership, epochs and sitemap exceptions", async () => {
    const {reconcileLegacyObservation}=await import("../../scripts/seo/governed-legacy-observation.mjs");
    const hash=(bytes: Buffer|string)=>crypto.createHash("sha256").update(bytes).digest("hex");
    const subject="00000000-0000-4000-8000-000000000001",snapshot="00000000-0000-4000-8000-000000000002",revision="00000000-0000-4000-8000-000000000003";
    const manifestSha256=hash("manifest");
    const row=(path:string,sourceTable:string|null=null,sourceId:string|null=null)=>({path,sourceTable,sourceId,subjectId:null,revisionId:null,manifestMember:true,sitemapMember:true,htmlSha256:hash(path),seoSha256:hash("seo"+path) as string|null,issues:[] as string[]});
    const exceptions=["/player/full","/search","/sitemap.html"];
    const routes=[row("/"),row("/magazine/story","wk_article_publication_snapshots",snapshot),row("/charts/top100/latest","wk_chart_programs_v2","top100"),row("/charts/top100/2026-12-08","wk_chart_programs_v2","top100"),...exceptions.map(path=>({...row(path),manifestMember:false,seoSha256:path==="/sitemap.html"?null:hash("seo"+path),issues:[path==="/sitemap.html"?"missing_primary_seo_block":"robots_mismatch"]}))];
    const observation={format:1,kind:"wk-seo-legacy-origin-observation",origin:"https://wakilisha.africa",sourceEpoch:null,publicationActivationAuthority:false,manifestSha256,nginxDumpSha256:hash("origin"),entryAssetSha256:hash("asset"),sitemapSha256:hash("sitemap"),legacyRootWithoutSlash:true,htmlCount:routes.length+6,extraHtml:["admin/index.html","admin/settings/index.html","admin/settings/seo/index.html","auth/index.html","preview/index.html","profile/index.html"],manifestOnly:[],sitemapOnly:exceptions,routes,sitemapObservation:{uniqueSafePaths:routes.length,locElements:routes.length+1,urlElements:routes.length+1,validLocationOccurrences:routes.length+1,candidateInventoryConformant:false,invalidLocationSamples:[],aliases:{root_without_slash:1},issues:{duplicate_canonical_locations:1},duplicatePaths:[{path:"/",count:2}]}};
    const identity={format:1,kind:"legacy-identity-observation",sourceEpoch:null,publicationActivationAuthority:false,databaseIsolation:"read committed",transport:"managed-read-only",statementSnapshot:"1:1:",manifestSha256,articles:[{path:"/magazine/story",active:true,status:"publish",subjectId:subject,snapshotId:snapshot,revisionId:revision}],charts:[{path:"/charts/top100/2026-12-08",legacySourceId:"top100",editionId:"edition-test",subjectId:"edition:edition-test"}]};
    const input=(o=observation,b=identity)=>{const observationBytes=Buffer.from(JSON.stringify(o)),identityBytes=Buffer.from(JSON.stringify(b));return {observationBytes,identityBytes,observationSha256:hash(observationBytes),identitySha256:hash(identityBytes)};};
    const good=reconcileLegacyObservation(input());
    expect(good.routes).toHaveLength(4);
    expect(good.routes).toContainEqual({path:"/magazine/story",source:"magazine",subjectId:subject});
    expect(good.routes).toContainEqual({path:"/charts/top100/2026-12-08",source:"charts",subjectId:"edition:edition-test"});
    expect(good.sitemapOnlyExceptions).toEqual(exceptions);
    expect(good).not.toHaveProperty("sourceEpoch");
    expect(good.publicationActivationAuthority).toBe(false);
    expect(good.artifactIndexVerified).toBe(false);
    expect(good.originRetirementsVerified).toBe(false);
    expect(()=>reconcileLegacyObservation({...input(),identitySha256:hash("wrong")})).toThrow(/checksum/);
    expect(()=>reconcileLegacyObservation(input(observation,{...identity,articles:[]}))).toThrow(/snapshot binding mismatch/);
    expect(()=>reconcileLegacyObservation(input(observation,{...identity,charts:[{...identity.charts[0],legacySourceId:"different"}]}))).toThrow(/Dated Chart binding mismatch/);
    expect(()=>reconcileLegacyObservation(input({...observation,sitemapOnly:[...exceptions,"/unknown"]}))).toThrow(/inventory/);
    expect(()=>reconcileLegacyObservation(input({...observation,sourceEpoch:hash("invented")} as unknown as typeof observation))).toThrow(/boundary/);
    expect(()=>reconcileLegacyObservation(input({...observation,routes:routes.map(r=>r.path==="/search"?{...r,issues:[]}:r)}))).toThrow(/Unexpected sitemap-only route evidence/);
  });
});

describe("governed publication staging isolation", () => {
  it("independently binds first-adoption candidates to exact historical inputs and retirement history", async () => {
    const {verifyLegacyAdoptionInputs}=await import("../../scripts/seo/governed-legacy-adoption-input.mjs");
    const {verifyLegacyCandidate,SURFACES}=await import("../../scripts/seo/verify-governed-publication.mjs");
    const {owners,stable,sha}=await import("../../scripts/seo/governed-publication-lifecycle.mjs");
    const id="00000000-0000-4000-8000-000000000001",target="/tracks/artist/song",old="/tracks/artist/song-2";
    const currentManifest={ [target]:{title:"Song",robots:"index, follow",sourceTable:"registry_tracks",sourceId:id} };
    const manifestBytes=Buffer.from(JSON.stringify(currentManifest)),manifestSha256=sha(manifestBytes);
    const event={path:old,target,source:"tracks",subjectId:id,reason:"redirected",historicalMigrationSha256:sha("migration"),historicalTriplesSha256:sha("triples")};
    const redirectBytes=Buffer.from(JSON.stringify({format:1,kind:"wk-seo-historical-numbered-track-redirect-evidence",publicationActivationAuthority:false,manifestSha256,historicalMigrationSha256:event.historicalMigrationSha256,historicalTriplesSha256:event.historicalTriplesSha256,events:[event]}));
    const indexBytes=Buffer.from(JSON.stringify({format:1,kind:"wk-seo-observed-legacy-artifact-index",publicationActivationAuthority:false,originContinuitySha256:sha("continuity"),files:{"seo-metadata-manifest.json":{sha256:manifestSha256,size:manifestBytes.length},"tracks/artist/song/index.html":{sha256:sha("html"),size:4}}}));
    const {revision,...owner}=owners(currentManifest)[0];
    const legacy={format:1,kind:"wakilisha-normalized-legacy-adoption-baseline",origin:"https://wakilisha.africa",publicationActivationAuthority:false,observationSha256:sha("observation"),identityEvidenceSha256:sha("identity"),manifestSha256,artifactIndexSha256:sha(indexBytes),originRetirementEvidenceSha256:sha(redirectBytes),paths:[target],routes:[owner],retired:[{path:old,target,source:"tracks",subjectId:id,reason:"redirected",eventSha256:sha(stable(event))}]};
    const baselineBytes=Buffer.from(stable(legacy)),legacySha256=sha(baselineBytes);
    const raw={baselineBytes,legacySha256,manifestBytes,manifestSha256,indexBytes,redirectBytes};
    const input=verifyLegacyAdoptionInputs(raw);
    const epoch=sha("current epoch");
    const current={format:1,origin:"https://wakilisha.africa",complete:true,sourceEpoch:epoch,capturedAt:"2026-12-13T00:00:00Z",publicationActivationAuthority:false,legacyBaselineSha256:legacySha256,manifestSha256,surfaces:Object.fromEntries(SURFACES.map((source:string)=>[source,{complete:true,sourceEpoch:epoch,rowCount:1,digest:sha(source)}])),routes:[{...owner,revision,seoSha256:sha("seo")}],retired:legacy.retired};
    const candidate={...input,current,currentManifest};
    expect(verifyLegacyCandidate(candidate).complete).toBe(true);
    expect(()=>verifyLegacyAdoptionInputs({...raw,indexBytes:Buffer.from("{}")})).toThrow(/checksum/);
    expect(()=>verifyLegacyAdoptionInputs({...raw,redirectBytes:Buffer.from("{}")})).toThrow(/checksum/);
    expect(()=>verifyLegacyCandidate({...candidate,current:{...current,legacyBaselineSha256:sha("other")}})).toThrow(/not bound/);
    expect(()=>verifyLegacyCandidate({...candidate,current:{...current,retired:[]}})).toThrow(/retirement history/);
    expect(()=>verifyLegacyCandidate({...candidate,current:{...current,retired:[{...legacy.retired[0],eventSha256:sha("forged")}]}})).toThrow(/retirement history/);
    expect(()=>verifyLegacyCandidate({...candidate,currentManifest:{[target]:{...currentManifest[target],title:"Different"}}})).toThrow(/manifest ownership/);
    const resurrected={...currentManifest,[old]:{...currentManifest[target],sourceId:"00000000-0000-4000-8000-000000000002"}};
    expect(()=>verifyLegacyCandidate({...candidate,currentManifest:resurrected,current:{...current,routes:owners(resurrected).map((x:any)=>({...x,seoSha256:sha("seo")})),retired:[]}})).toThrow(/resurrection/);
  });
  it("seals shell bytes, rejects symlinks and strips credential and process-injection environment variables", async () => {
    const {treeSeal,cleanEnv}=await import("../../scripts/seo/governed-publication-stage.mjs");
    const root=fs.realpathSync(mkdtempSync(path.join(tmpdir(),"wk-stage-seal-")));
    try {
      writeFileSync(path.join(root,"index.html"),"original shell");
      const first=treeSeal(root);
      expect(first).toMatch(/^[a-f0-9]{64}$/);
      expect(treeSeal(root)).toBe(first);
      writeFileSync(path.join(root,"index.html"),"changed shell");
      expect(treeSeal(root)).not.toBe(first);
      fs.symlinkSync(path.join(root,"index.html"),path.join(root,"alias"));
      expect(()=>treeSeal(root)).toThrow(/symlink/);
      expect(cleanEnv({PATH:"/bin",HOME:"/tmp",WAKILISHA_SEO_SOURCE_DATABASE_URL:"secret",NODE_OPTIONS:"injection",SUPABASE_ACCESS_TOKEN:"private",PGPASSWORD:"secret",VITE_KEY:"private"})).toEqual({PATH:"/bin",HOME:"/tmp"});
    } finally {rmSync(root,{recursive:true,force:true});}
  });
});

describe("password-free single-statement SEO acquisition", () => {
  it("binds one managed query to its independent statement receipt and denies legacy relabeling", async () => {
    const {managedStatementSql,managedSourceSql,cliRows,verifyProjectionBinding,verifyManagedScan}=await import("../../scripts/seo/collect-governed-managed-sql.mjs");
    const sql=managedStatementSql();
    expect(sql.startsWith("WITH resolver AS MATERIALIZED")).toBe(true);
    expect(sql).toContain("platform_private.seo_snapshot_resolver_bundle_v2()");
    expect(sql).toContain("wk-governed-magazine-managed-read-v3");
    expect(sql).toContain("pg-jsonb-row-sha256-v4");
    expect(sql).not.toContain("editorial.seo_governed_publication_evidence_v1()");
    expect(managedSourceSql()).toContain("editorial.seo_governed_publication_evidence_v1()");
    expect(cliRows('Target: project pgzizndxdyhqmtyywjmt\n[{"evidence":{}}]')).toEqual([{evidence:{}}]);
    for(const invalid of ['Target: project wrong\n[{"evidence":{}}]','[{"evidence":{}},{"evidence":{}}]','prefix [{"evidence":{}}]','{"error":"denied","rows":[{"evidence":{}}]}'])
      expect(()=>cliRows(invalid)).toThrow();
    const binding={inputSha256:"1".repeat(64),metadataSha256:"2".repeat(64),articleSha256:"3".repeat(64)};
    const receipt={protocol:"pg-jsonb-row-sha256-v4",statementBinding:binding,capturedAt:"2026-12-13T00:00:00.000Z"};
    const capture={first:receipt,second:receipt,metadataSha256:binding.metadataSha256,articleSha256:binding.articleSha256,article:{capturedAt:receipt.capturedAt}};
    expect(()=>verifyProjectionBinding(capture)).not.toThrow();
    expect(()=>verifyProjectionBinding({...capture,metadataSha256:"0".repeat(64)})).toThrow();
    expect(()=>verifyProjectionBinding({...capture,first:{...receipt,protocol:"pg-jsonb-row-sha256-v3"}})).toThrow();
    expect(()=>verifyManagedScan(receipt)).toThrow();
  });
});

// #1377: governed Article head is preserved through the existing metadata owners.
import { JSDOM } from "jsdom";
import { governedArticlePath, governedPublicPath, articlePreview, readGovernedArticleHead, readGovernedPublicHead, installGovernedArticleHead, installUnverifiedArticleHead, installUnverifiedPublicHead, clearGovernedMetadata, allowRuntimeMusicSchema } from "../../src/components/seo/governedArticleHead";

describe("governed search presentation authority", () => {
  const articlePath = "/magazine/album-review-alusa-continua";
  const url = "https://wakilisha.africa" + articlePath;
  const hero = "https://media.wakilisha.africa/uploads/selected.webp";
  function documentFixture() {
    return new JSDOM(`<html><head>
      <title>Approved search title | WAKILISHA</title>
      <link rel="canonical" href="${url}">
      <meta name="robots" content="index, follow">
      <meta name="description" content="Approved published excerpt">
      <meta property="og:type" content="article">
      <meta property="og:site_name" content="WAKILISHA">
      <meta property="og:url" content="${url}">
      <meta property="og:title" content="Approved social title">
      <meta property="og:description" content="Approved social excerpt">
      <meta property="og:image" content="${hero}">
      <meta name="twitter:title" content="Approved social title">
      <meta name="twitter:description" content="Approved social excerpt">
      <meta name="twitter:image" content="${hero}">
      <script id="wk-jsonld-primary" type="application/ld+json">${JSON.stringify({"@context":"https://schema.org","@graph":[{"@type":"Article",url,headline:"Exact published headline",image:[hero]}]})}</script>
    </head></html>`).window.document;
  }
  it("preserves independently materialized titles, exact imagery and a single Article graph", () => {
    const doc = documentFixture();
    const accepted = readGovernedArticleHead(doc, articlePath);
    expect(accepted).not.toBeNull();
    installUnverifiedArticleHead(doc, false);
    expect(doc.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex, nofollow");
    installGovernedArticleHead(doc, accepted!);
    installGovernedArticleHead(doc, accepted!);
    expect(doc.title).toBe("Approved search title | WAKILISHA");
    expect(doc.querySelector('meta[property="og:image"]')?.getAttribute("content")).toBe(hero);
    expect(doc.querySelectorAll('#wk-jsonld-primary')).toHaveLength(1);
    expect(readGovernedArticleHead(doc, articlePath)).toEqual(accepted);
  });
  it("rejects the homepage shell, a stale path, duplicate robots, and malformed Article graph", () => {
    const doc = documentFixture();
    expect(readGovernedArticleHead(doc, "/magazine/wrong-slug")).toBeNull();
    const robots = doc.querySelector('meta[name="robots"]')!;
    const duplicate = robots.cloneNode(); doc.head.appendChild(duplicate);
    expect(readGovernedArticleHead(doc, articlePath)).toBeNull();
    duplicate.remove();
    doc.querySelector('#wk-jsonld-primary')!.textContent = '{invalid';
    expect(readGovernedArticleHead(doc, articlePath)).toBeNull();
    expect(readGovernedArticleHead(new JSDOM("<title>WAKILISHA</title>").window.document, articlePath)).toBeNull();
  });
  it("keeps preview and unknown routes nonindexable without retaining published metadata", () => {
    const doc = documentFixture();
    expect(articlePreview("?preview=private-nonce")).toBe(true);
    expect(articlePreview("?utm_source=x")).toBe(false);
    expect(governedArticlePath("/magazine")).toBeNull();
    expect(governedArticlePath("/admin/magazine/story")).toBeNull();
    installUnverifiedArticleHead(doc, true);
    expect(doc.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex, nofollow");
    expect(doc.querySelector('link[rel="canonical"]')).toBeNull();
    expect(doc.querySelector('#wk-jsonld-primary')).toBeNull();
    expect(doc.querySelector('meta[property="og:image"]')).toBeNull();
  });
  it("binds square brand and raster card assets to static source authority", () => {
    const shell = readFileSync("index.html", "utf8");
    for (const [filename, width, height] of [
      ["wakilisha-favicon.png", 96, 96], ["wakilisha-touch-icon.png", 180, 180],
      ["wakilisha-organization-logo.png", 192, 192], ["wakilisha-social-card.png", 1200, 630],
    ] as const) {
      const path = "public/assets/logos/" + filename;
      const png = readFileSync(path);
      expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([width,height]);
      expect(SOURCE_STATIC_INPUTS).toContain(path);
    }
    expect(shell).toContain('rel="icon" type="image/png" sizes="96x96"');
    expect(shell).toContain('rel="apple-touch-icon" sizes="180x180"');
    expect(shell).not.toContain('rel="icon" type="image/svg+xml"');
    expect(SOURCE_STATIC_INPUTS).toContain("src/components/seo/governedArticleHead.ts");
    expect(prerender).toContain("logo: BRAND_LOGO");
    expect(prerender).toContain("function entityImageForModel");
  });
});

describe("governed semantic search presentation", () => {
  it("uses a bounded versioned public body envelope without admitting draft or extra fields", async () => {
    const { managedMagazineSql, verifyManagedMagazineEvidence, validateManagedArticleAttribution } = await import("../../scripts/seo/assemble-governed-publication-projection.mjs");
    const sql = managedMagazineSql(true);
    expect(sql).toContain("wk-governed-magazine-managed-read-v2");
    expect(sql).toContain("WHERE is_active = true AND wp_status = 'publish'");
    expect(sql).toContain("4194304");
    expect(sql).toContain("262144");
    expect(sql).toContain("LIMIT 501");
    expect(sql).not.toMatch(/\b(?:INSERT|UPDATE|DELETE|TRUNCATE|CALL)\b/);
    const row = {id:"00000000-0000-4000-8000-000000000001",slug:"synthetic-article",title:"Synthetic Article",author:"Fixture Author",dek:"Excerpt",date:"2026-12-01",heroUrl:"",contentHtml:"<p>Published fixture body</p>"};
    const envelope={protocol:"wk-governed-magazine-managed-read-v2",projectRef:"pgzizndxdyhqmtyywjmt",role:"supabase_read_only_user",transactionReadOnly:"on",capturedAt:"2026-12-01T01:00:00.000Z",count:1,stories:[row]};
    expect(verifyManagedMagazineEvidence(envelope).stories[0].contentHtml).toBe(row.contentHtml);
    expect(()=>verifyManagedMagazineEvidence({...envelope,stories:[{...row,previewNonce:"do-not-export"}]})).toThrow("unrestricted");
    expect(()=>verifyManagedMagazineEvidence({...envelope,stories:[{...row,contentHtml:"x".repeat(262145)}]})).toThrow("oversized");
    expect(()=>verifyManagedMagazineEvidence({...envelope,stories:[{...row,contentHtml:""}]})).toThrow("Missing");
    expect(()=>verifyManagedMagazineEvidence({...envelope,protocol:"wk-governed-magazine-managed-read-v1"})).toThrow("versioned");
    const articleId="00000000-0000-4000-8000-000000000002",versionId="00000000-0000-4000-8000-000000000003",personId="00000000-0000-4000-8000-000000000004";
    const linked={...row,articleId,versionId,authorPersonId:personId,authorPersonPath:"/people/fixture",authorOrganizationId:null,authorOrganizationPath:null};
    const v3={...envelope,protocol:"wk-governed-magazine-managed-read-v3",stories:[linked]};
    const meta={"/magazine/synthetic-article":{sourceTable:"wk_article_publication_snapshots",sourceId:row.id,subjectId:articleId,revisionId:versionId},"/people/fixture":{sourceTable:"public_person",sourceId:personId}};
    expect(managedMagazineSql(true,true)).toContain("wk-governed-magazine-managed-read-v3");
    expect(()=>validateManagedArticleAttribution(verifyManagedMagazineEvidence(v3),meta)).not.toThrow();
    expect(()=>verifyManagedMagazineEvidence({...v3,stories:[{...linked,authorPersonPath:"/admin"}]})).toThrow("author authority");
    expect(()=>verifyManagedMagazineEvidence({...v3,stories:[{...linked,authorOrganizationPath:"/organizations/fixture",authorOrganizationId:personId}]})).toThrow("author authority");
    expect(()=>validateManagedArticleAttribution(v3,{...meta,"/people/fixture":{sourceTable:"public_person",sourceId:versionId}})).toThrow("target mismatch");
    expect(()=>validateManagedArticleAttribution({...v3,stories:[{...linked,versionId:articleId}]},meta)).toThrow("snapshot mismatch");
  });
  it("materializes visible published text and only admitted internal links, with an exact head/body digest", async () => {
    const { safeArticleMarkup,semanticBlock } = await import("../../scripts/seo/governed-semantic-publication.mjs");
    const { extractSemantic, injectSemantic, semanticMeta } = await import("../../scripts/seo/governed-semantic-seal.mjs");
    const route="/magazine/fixture",routes=new Set([route,"/magazine","/artists/verified","/people/fixture","/sitemap.html"]);
    const body='<h1>Published heading</h1><p>A &amp; B <a href="/artists/verified">Verified link</a><a href="/admin">Not public</a><a href="javascript:alert(1)">Unsafe target</a></p><script>privateScript()</script><iframe src="https://example.invalid"></iframe><img src=x onerror=alert(1)><div hidden>Hidden payload</div><p onclick="bad()">Final paragraph</p>';
    const clean=safeArticleMarkup(body,routes);
    expect(clean.html).toContain('<h2>Published heading</h2>');
    expect(clean.html).toContain('A &amp; B');
    expect(clean.html).toContain('<a href="/artists/verified">Verified link</a>');
    expect(clean.html).not.toMatch(/privateScript|<iframe|<script|<img|onclick|onerror|javascript:|Hidden payload|href="\/admin"/);
    expect(clean.html).toContain('Final paragraph');
    const model={title:"Published title",description:"Excerpt",robots:"index, follow"};
    const story={title:"Published title",author:"Fixture Author",authorPersonPath:"/people/fixture",date:"2026-12-01",contentHtml:body};
    const metadata=new Map([[route,{title:model.title}],["/magazine",{title:"Magazine"}]]);
    const block=semanticBlock({route,model,story,metadata,stories:new Map([[route,story]]),routes});
    expect(block).toContain('data-wk-content="article-text"');
    expect(block).toContain('<h1>Published title</h1>');
    expect(block).toContain('<a href="/people/fixture">Fixture Author</a>');
    const html=injectSemantic('<html><head>'+semanticMeta(block)+'</head><body><div id="root"></div></body></html>',block);
    expect(extractSemantic(html,route)).toBe(block);
    expect(()=>extractSemantic(html.replace('Final paragraph','Changed paragraph'),route)).toThrow("digest mismatch");
    expect(()=>extractSemantic(html,'/magazine/another')).toThrow("digest mismatch");
    expect(semanticBlock({route,model:{...model,robots:"noindex, nofollow"},story,metadata,stories:new Map(),routes})).toBe('');
  });
});

// Exact route authority for every governed public surface, not just Articles.
describe("governed public head ownership", () => {
  const path = "/releases/verified-artist/verified-release";
  const url = "https://wakilisha.africa" + path;
  function docFor(route = path) {
    const canonical = "https://wakilisha.africa" + route;
    return new JSDOM(`<html><head><title>Approved title</title>
      <link rel="canonical" href="${canonical}">
      <meta name="robots" content="index, follow">
      <meta name="description" content="Exact approved description">
      <meta property="og:type" content="music.album">
      <meta property="og:site_name" content="WAKILISHA">
      <meta property="og:url" content="${canonical}">
      <meta property="og:title" content="Approved title">
      <meta property="og:description" content="Approved description">
      <meta property="og:image" content="https://media.wakilisha.africa/approved.png">
      <meta name="twitter:title" content="Approved title">
      <meta name="twitter:description" content="Approved description">
      <meta name="twitter:image" content="https://media.wakilisha.africa/approved.png">
      <meta name="wk-semantic-sha256" content="${"a".repeat(64)}">
      <script id="wk-jsonld-primary" type="application/ld+json">${JSON.stringify({"@graph":[{"@id":canonical+"#webpage",url:canonical,name:"Approved title","@type":"WebPage"}]})}</script>
    </head></html>`).window.document;
  }
  it("binds only exact public paths, including collection landings, and excludes management and private paths", () => {
    for (const p of ["/", "/magazine", "/artists/one", path, "/tracks/one/two", "/charts/one/ke/latest", "/guides/one/field-guide", "/people/one", "/organizations/one", "/playlists/one", "/genres/one", "/labels/one", "/briefings", "/categories/one", "/tags/one", "/authors/one"]) expect(governedPublicPath(p)).toBe(p);
    for (const p of ["//", "/artists/../one", "/artists/%2e%2e", "/artists/one/manage", "/tracks/one/two/lyrics/contribute", "/preview/token", "/admin/magazine", "/auth", "/settings", "/search", "/u/one", "/not-an-admitted-root"]) expect(governedPublicPath(p)).toBeNull();
  });
  it("preserves an exact public graph, semantic marker and separate brand icon roles", () => {
    const doc = docFor();
    const accepted = readGovernedPublicHead(doc, path);
    expect(accepted).not.toBeNull();
    installGovernedArticleHead(doc, accepted!);
    expect(readGovernedPublicHead(doc, path)).toEqual(accepted);
    expect(doc.querySelector('link[rel="icon"]')?.getAttribute("href")).toBe("/assets/logos/wakilisha-favicon.png");
    expect(doc.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href")).toBe("/assets/logos/wakilisha-touch-icon.png");
    expect(doc.querySelectorAll('#wk-jsonld-primary')).toHaveLength(1);
    expect(readGovernedPublicHead(doc, "/artists/another")).toBeNull();
    expect(readGovernedPublicHead(docFor("/"), path)).toBeNull();
    // Existing real-browser music contracts depend on runtime data without an
    // accepted static artifact. Their graph must not promote indexability.
    expect(allowRuntimeMusicSchema(doc, path, "", ["MusicAlbum"])).toBe(false);
    const runtime = new JSDOM("<html><head></head></html>").window.document;
    for (const [route,type] of [["/artists/one","Person"],["/artists/one","MusicGroup"],["/tracks/one/two","MusicRecording"],[path,"MusicAlbum"],["/playlists/one","MusicPlaylist"]]) {
      expect(allowRuntimeMusicSchema(runtime, route, "", [type])).toBe(true);
      expect(allowRuntimeMusicSchema(runtime, route, "?preview=private", [type])).toBe(false);
      expect(allowRuntimeMusicSchema(runtime, route, "", ["Article"])).toBe(false);
    }
    expect(allowRuntimeMusicSchema(runtime, "/artists", "", ["Person"])).toBe(false);
    expect(allowRuntimeMusicSchema(runtime, "/magazine/story", "", ["MusicRecording"])).toBe(false);
    const script=runtime.createElement("script"); script.type="application/ld+json";
    script.setAttribute("data-schema-org","true");script.setAttribute("data-schema-org-route",path);
    script.textContent=JSON.stringify({"@type":"MusicAlbum",name:"Runtime entity"});runtime.head.appendChild(script);
    const stale=script.cloneNode(true) as HTMLScriptElement;stale.setAttribute("data-schema-org-route","/releases/old/path");runtime.head.appendChild(stale);
    installUnverifiedPublicHead(runtime,false,false,path);
    expect(runtime.querySelectorAll('script[data-schema-org="true"]')).toHaveLength(1);
    expect(runtime.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex, nofollow");
    expect(runtime.querySelector('link[rel="canonical"]')).toBeNull();
    expect(runtime.querySelector('#wk-jsonld-primary')).toBeNull();
    installGovernedArticleHead(runtime,accepted!);
    expect(runtime.querySelectorAll('script[data-schema-org="true"]')).toHaveLength(0);
    expect(readGovernedPublicHead(runtime,path)).toEqual(accepted);
    installUnverifiedPublicHead(runtime,false,false,path);runtime.head.appendChild(script);
    installUnverifiedPublicHead(runtime,true,false,path);
    expect(runtime.querySelectorAll('script[data-schema-org="true"]')).toHaveLength(0);
  });
  it("rejects wrong graph identity and duplicate markers; clears stale data for missing or preview heads", () => {
    const doc = docFor();
    const marker = doc.querySelector('meta[name="wk-semantic-sha256"]')!;
    const clone = marker.cloneNode(); doc.head.appendChild(clone);
    expect(readGovernedPublicHead(doc, path)).toBeNull(); clone.remove();
    doc.querySelector('#wk-jsonld-primary')!.textContent = JSON.stringify({"@graph":[{"@id":url+"#webpage",url:"https://wakilisha.africa/other",name:"Wrong"}]});
    expect(readGovernedPublicHead(doc, path)).toBeNull();
    installUnverifiedPublicHead(doc, false, false);
    expect(doc.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe("noindex, nofollow");
    expect(doc.querySelector('link[rel="canonical"]')).toBeNull();
    expect(doc.querySelector('#wk-jsonld-primary')).toBeNull();
    expect(doc.querySelector('meta[name="wk-semantic-sha256"]')).toBeNull();
    clearGovernedMetadata(doc);
    expect(doc.querySelector('meta[name="robots"]')).toBeNull();
  });
});


describe("exact sitewide presentation transition",()=>{
  const pin="30b942dc8ab9eb3d84f63587654352799bcb2d56dc6e9c3f47ffe042580d5fbe";
  const before="578f7364e8a0878fd1852e28c58407829a97d56644efe1e32f69e4867f64f03d",after="9f1b2a1103a0a286c6391e19c72c805aff2bed8d926de8b245b7d60d086e26f3";
  const fixture=()=>{
    const a={sourceEpoch:"a".repeat(64),surfaces:Object.fromEntries(SURFACES.map(s=>[s,{digest:"b".repeat(64),rowCount:1}]))};
    a.surfaces.people={digest:before,rowCount:6269};
    const b=structuredClone(a);b.sourceEpoch="c".repeat(64);b.surfaces.people.digest=after;
    return [a,b];
  };
  it("admits only the retained exact People transition, never arbitrary source drift",()=>{
    const [a,b]=fixture();
    expect(()=>verifySurfaceTransition(a,b,pin)).not.toThrow();
    expect(()=>verifySurfaceTransition(a,b,"0".repeat(64))).toThrow("Nonstatic source changed: people");
    for(const variant of [
      {digest:"0".repeat(64),rowCount:6269},
      {digest:after,rowCount:6270},
    ]){const x=structuredClone(b);x.surfaces.people=variant;expect(()=>verifySurfaceTransition(a,x,pin)).toThrow("Nonstatic source changed: people");}
    const wrongParent=structuredClone(a);wrongParent.surfaces.people.digest="0".repeat(64);
    expect(()=>verifySurfaceTransition(wrongParent,b,pin)).toThrow("Nonstatic source changed: people");
    const drift=structuredClone(b);drift.surfaces.playlists.digest="d".repeat(64);
    expect(()=>verifySurfaceTransition(a,drift,pin)).toThrow("Nonstatic source changed: playlists");
    expect(()=>verifySurfaceTransition(a,{...b,sourceEpoch:a.sourceEpoch},pin)).toThrow("new source epoch");
  });
  it("generates and verifies the same normal plan, rejects drift before offering review",()=>{
    const root=fs.realpathSync(mkdtempSync(path.join(tmpdir(),"wk-presentation-review-")));
    try{
      for(const file of ["assets/logos/wakilisha-favicon.png","assets/logos/wakilisha-organization-logo.png","assets/logos/wakilisha-social-card.png","assets/logos/wakilisha-touch-icon.png","favicon.ico"]){mkdirSync(path.dirname(path.join(root,file)),{recursive:true});writeFileSync(path.join(root,file),"synthetic "+file);}
      const epoch="a".repeat(64),newEpoch="c".repeat(64);
      const a={format:1,origin:"https://wakilisha.africa",complete:true,sourceEpoch:epoch,capturedAt:"2026-12-13T00:00:00Z",manifestSha256:"b".repeat(64),publicationActivationAuthority:false,surfaces:Object.fromEntries(SURFACES.map(s=>[s,{complete:true,sourceEpoch:epoch,rowCount:101,digest:"d".repeat(64)}])),routes:Array.from({length:101},(_,i)=>({path:"/artists/fixture-"+i,source:"artists",subjectId:"fixture-"+i,revision:"e".repeat(64),seoSha256:"1".repeat(64)})),retired:[]};
      const b=structuredClone(a);b.sourceEpoch=newEpoch;for(const s of Object.values(b.surfaces))s.sourceEpoch=newEpoch;b.surfaces.static.digest="2".repeat(64);for(const r of b.routes)r.seoSha256="3".repeat(64);
      const prior=Buffer.from(JSON.stringify(a)),plan=makeReview(prior,b,root),bytes=Buffer.from(JSON.stringify(plan,null,2)+"\n"),digest=crypto.createHash("sha256").update(bytes).digest("hex");
      expect(verifyReview(prior,b,root,bytes,digest)).toEqual({count:101,planSha256:digest});
      const drift=structuredClone(b);drift.surfaces.people.digest=after;
      expect(()=>makeReview(prior,drift,root)).toThrow("Nonstatic source changed: people");
      expect(()=>verifyReview(prior,drift,root,bytes,digest)).toThrow("Nonstatic source changed: people");
      const revision=structuredClone(b);revision.routes[0].revision="4".repeat(64);
      expect(()=>makeReview(prior,revision,root)).toThrow("cannot approve publication or identity changes");
    }finally{rmSync(root,{recursive:true,force:true});}
  });
});

describe("one decision for an exact source-changing transition",()=>{
  it("binds before/after route metadata and revalidates the whole packet at stage verification",()=>{
    const root=fs.realpathSync(mkdtempSync(path.join(tmpdir(),"wk-source-transition-review-")));
    const acceptedDir=path.join(root,"accepted"),candidate=path.join(root,"candidate"),dist=path.join(candidate,"dist");
    mkdirSync(path.join(acceptedDir,"dist"),{recursive:true});mkdirSync(dist,{recursive:true});
    try{
      for(const file of ["assets/logos/wakilisha-favicon.png","assets/logos/wakilisha-organization-logo.png","assets/logos/wakilisha-social-card.png","assets/logos/wakilisha-touch-icon.png","favicon.ico"]){mkdirSync(path.dirname(path.join(dist,file)),{recursive:true});writeFileSync(path.join(dist,file),"source transition "+file);}
      const beforeMetadata={
        "/artists/fixture-one":{sourceTable:"registry_artists",sourceId:"8bc40000-0000-4000-8000-000000000001",title:"Before title",description:"Before description",robots:"index, follow"},
      };
      const afterMetadata={
        "/artists/fixture-one":{sourceTable:"registry_artists",sourceId:"8bc40000-0000-4000-8000-000000000001",title:"After title",description:"After description",robots:"index, follow"},
        "/artists/fixture-two":{sourceTable:"registry_artists",sourceId:"8bc40000-0000-4000-8000-000000000002",title:"New title",description:"New description",robots:"index, follow"},
      };
      const manifestBytes=metadata=>Buffer.from(JSON.stringify(metadata,null,2)+"\n");
      const beforeManifest=manifestBytes(beforeMetadata),afterManifest=manifestBytes(afterMetadata);
      const makeReceipt=(metadata,bytes,epoch,artistDigest,head)=>({
        format:1,origin:"https://wakilisha.africa",complete:true,sourceEpoch:epoch,
        capturedAt:"2026-12-30T08:00:00.000Z",sourceEvidenceValidUntil:"2026-12-30T09:00:00.000Z",
        manifestSha256:crypto.createHash("sha256").update(bytes).digest("hex"),
        surfaces:Object.fromEntries(SURFACES.map(source=>[source,{complete:true,sourceEpoch:epoch,rowCount:source==="artists"?2:1,digest:source==="artists"?artistDigest:"d".repeat(64)}])),
        routes:publicationOwners(metadata).map((route,index)=>({...route,seoSha256:(head+index).repeat(64).slice(0,64)})),
        retired:[],publicationActivationAuthority:false,
      });
      const prior=makeReceipt(beforeMetadata,beforeManifest,"a".repeat(64),"b".repeat(64),"1");
      const next=makeReceipt(afterMetadata,afterManifest,"c".repeat(64),"e".repeat(64),"2");
      next.retired=[{path:"/releases/fixture-retired/release",source:"releases",subjectId:"fixture-retired-release",reason:"withdrawn",eventSha256:"f".repeat(64)}];
      const priorBytes=Buffer.from(JSON.stringify(prior,null,2)+"\n"),nextBytes=Buffer.from(JSON.stringify(next,null,2)+"\n");
      const priorFile=path.join(acceptedDir,"candidate-receipt.json"),acceptedManifestFile=path.join(acceptedDir,"dist","seo-metadata-manifest.json"),candidateReceipt=path.join(candidate,"candidate-receipt.json"),candidateManifest=path.join(dist,"seo-metadata-manifest.json");
      writeFileSync(priorFile,priorBytes);writeFileSync(acceptedManifestFile,beforeManifest);writeFileSync(candidateReceipt,nextBytes);writeFileSync(candidateManifest,afterManifest);
      const packet=makeSourceTransitionReview(priorBytes,next,dist,beforeManifest,afterManifest);
      expect(packet.kind).toBe("wakilisha-exact-source-transition-review");
      expect(packet.routes).toMatchObject({accepted:1,candidate:2,added:1,changed:1,removed:0,sectionSize:100});
      expect(packet.routes.sections[0].changes[0].before.metadata.title).toBe("Before title");
      expect(packet.routes.sections[0].changes[0].after.metadata.title).toBe("After title");
      expect(packet.sourceSurfaces.map(row=>row.name)).toEqual(["artists"]);
      expect(packet.retirements.added).toEqual([{path:"/releases/fixture-retired/release",source:"releases",subjectId:"fixture-retired-release",reason:"withdrawn"}]);
      const recaptured={...next,sourceEpoch:"f".repeat(64),capturedAt:"2026-12-30T08:05:00.000Z",sourceEvidenceValidUntil:"2026-12-30T09:05:00.000Z",surfaces:Object.fromEntries(Object.entries(next.surfaces).map(([name,surface])=>[name,{...surface,sourceEpoch:"f".repeat(64)}])),retired:next.retired.map(row=>({...row,eventSha256:"0".repeat(64)}))};
      expect(makeSourceTransitionReview(priorBytes,recaptured,dist,beforeManifest,afterManifest)).toEqual(packet);
      const changedRetirement={...recaptured,retired:recaptured.retired.map(row=>({...row,reason:"private"}))};
      expect(makeSourceTransitionReview(priorBytes,changedRetirement,dist,beforeManifest,afterManifest)).not.toEqual(packet);
      const packetBytes=Buffer.from(JSON.stringify(packet,null,2)+"\n"),reviewerPath=path.join(root,"source-transition-review.UNAPPROVED.json"),approvalPath=path.join(root,"source-transition-approval.json");
      writeFileSync(reviewerPath,packetBytes,{mode:0o600});
      const approval=createSourceTransitionApproval(packetBytes,"JB","2026-12-30T08:10:00.000Z"),approvalBytes=Buffer.from(JSON.stringify(approval,null,2)+"\n");
      writeFileSync(approvalPath,approvalBytes,{mode:0o600});
      const recapturedBytes=Buffer.from(JSON.stringify(recaptured,null,2)+"\n");
      writeFileSync(candidateReceipt,recapturedBytes);
      const decision=stageReview(priorFile,candidateReceipt,dist,{WAKILISHA_PRESENTATION_REVIEW_FILE:approvalPath,WAKILISHA_PRESENTATION_REVIEW_SHA256:crypto.createHash("sha256").update(approvalBytes).digest("hex")},path.join(candidate,"presentation-review.json"),acceptedManifestFile,candidateManifest);
      expect(decision.count).toBe(2);
      expect(decision.planSha256).not.toBe(crypto.createHash("sha256").update(packetBytes).digest("hex"));
      const archive=JSON.parse(readFileSync(path.join(candidate,"presentation-review.json"),"utf8"));
      expect(archive).toMatchObject({kind:"wakilisha-source-transition-review-record",approval:{planSha256:crypto.createHash("sha256").update(packetBytes).digest("hex"),decision:"accepted",reviewer:"JB"}});
      const result={receiptPin:crypto.createHash("sha256").update(recapturedBytes).digest("hex"),presentationReviewSha256:decision.planSha256};
      writeFileSync(path.join(candidate,"result.json"),JSON.stringify(result)+"\n");
      expect(verifyArchivedReview(priorFile,candidate)).toEqual({count:2,planSha256:decision.planSha256});
    }finally{rmSync(root,{recursive:true,force:true});}
  });
});

// Nonindexable runtime withdrawal is independent of source publication retirement.
it("retires Music in the sealed runtime policy while retaining exact historical routing", async () => {
  const routing=await import("../../scripts/seo/governed-origin-routing.mjs");
  const dir=mkdtempSync(path.join(tmpdir(),"wk-music-retirement-"));
  try {
    routing.writeRoutingArtifacts(dir,'<!doctype html><html><head><title>WAKILISHA</title></head><body><div id="root"></div></body></html>');
    const marker=path.join(dir,"wk-origin-routing-v2.json");
    const fresh=JSON.parse(readFileSync(marker,"utf8"));
    expect(fresh.format).toBe(3);
    expect(fresh.withdrawnRuntimePaths).toEqual(["/music"]);
    expect(fresh.runtimePatterns).not.toContain("/music");
    expect(routing.auditRoutingArtifacts(dir)).toBe(true);
    const {withdrawnRuntimePaths,...rest}=fresh;
    const historical={...rest,format:2,routerSha256:"869ba1e2baf89abad8d9679f95f28afa9a6875bcc91ac6792ba2b0e46a82f277",runtimePatterns:[...fresh.runtimePatterns,"/music"].sort()};
    writeFileSync(marker,JSON.stringify(historical));
    expect(routing.auditRoutingArtifacts(dir)).toBe(true);
    writeFileSync(marker,JSON.stringify({...fresh,runtimePatterns:historical.runtimePatterns}));
    expect(()=>routing.auditRoutingArtifacts(dir)).toThrow();
    writeFileSync(marker,JSON.stringify(fresh));
    mkdirSync(path.join(dir,"music"));
    expect(()=>routing.auditRoutingArtifacts(dir)).toThrow();
  } finally {rmSync(dir,{recursive:true,force:true});}
});

it("keeps Registry fallback descriptions factual and public-facing", () => {
  const registryProjection = seoEdge.slice(
    seoEdge.indexOf('if (sourceTable === "registry_artists")'),
    seoEdge.indexOf('if (sourceTable === "registry_genres")'),
  );
  const registryFallbacks = prerender.slice(
    prerender.indexOf('if (section === "artists"'),
    prerender.indexOf('if (section === "playlists"'),
  );
  for (const text of [registryProjection, registryFallbacks]) {
    expect(text).toContain("Explore the music of");
    expect(text).toContain("on WAKILISHA.");
    expect(text).not.toMatch(/chart context|cultural signals|music metadata|release context/i);
  }
  expect(registryProjection).toContain('Explore “${releaseTitle}” by ${artistName} on WAKILISHA.');
  expect(registryProjection).toContain('Explore “${releaseTitle}” on WAKILISHA.');
  expect(registryProjection).toContain('Explore “${trackTitle}” by ${artistName} on WAKILISHA.');
  expect(registryFallbacks).toContain('Explore “${track}” by ${artist} on WAKILISHA.');
  expect(registryFallbacks).toContain('Explore “${release}” by ${artist} on WAKILISHA.');
});
