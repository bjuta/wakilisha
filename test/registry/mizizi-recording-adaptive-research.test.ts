import { describe, expect, it } from "vitest";
import { validateIsrcAdmissionV2 } from "../../scripts/registry/agents/mizizi/runtime/run-recording-research-engine-v1";
import { planRecordingResearchV2 } from "../../scripts/registry/agents/mizizi/runtime/recording-research-plan-v2";
import { parsePolicy, sha } from "../../scripts/registry/agents/mizizi/runtime/recording-research-sources-v1";
import { projectDiscographyResearchContextV2 } from "../../scripts/registry/agents/mizizi/runtime/recording-discography-reuse-v1";

const id=(n:string)=>`10000000-0000-4000-8000-${n.padStart(12,"0")}`;

describe("Pass 2 ISRC admission contract",()=>{
 it("accepts one evidence item only for a SQL-verified direct or reviewed disposition",()=>{
  for(const disposition of ["direct","reviewed"]){
   expect(validateIsrcAdmissionV2({status:"admitted",decisionId:id("1"),evidenceIds:[id("2")],disposition}))
    .toMatchObject({disposition,evidenceIds:[id("2")]});
  }
 });
 it("requires two evidence items for ordinary corroboration",()=>{
  expect(()=>validateIsrcAdmissionV2({status:"admitted",decisionId:id("1"),evidenceIds:[id("2")],disposition:"corroborated"}))
   .toThrow("MIZIZI_ISRC_ADMISSION_UNCONFIRMED");
  expect(validateIsrcAdmissionV2({status:"admitted",decisionId:id("1"),evidenceIds:[id("2"),id("3")],disposition:"corroborated"}).evidenceIds)
   .toHaveLength(2);
 });
 it("rejects missing or unrecognized dispositions and malformed evidence",()=>{
  for(const value of [
   {status:"admitted",decisionId:id("1"),evidenceIds:[id("2")]},
   {status:"admitted",decisionId:id("1"),evidenceIds:[id("2")],disposition:"lead"},
   {status:"admitted",decisionId:id("1"),evidenceIds:["ordinary-lead"],disposition:"direct"},
  ]) expect(()=>validateIsrcAdmissionV2(value)).toThrow("MIZIZI_ISRC_ADMISSION_UNCONFIRMED");
 });
});

describe("adaptive Recording source planning",()=>{
 const policy=parsePolicy({sources:{apple_music:{},spotify:{},web:{allowedDomains:["example.test"]},musicbrainz:{}},
  webModel:"claude-test",musicbrainzUserAgent:"Research fixture contact"});
 const job={jobId:id("11"),caseId:id("12"),workspaceId:id("13"),expectedRevision:4,attempt:1,
  leaseExpiresAt:"2026-12-28T23:00:00.000Z"};
 const subject={recordingId:id("14"),determinationEventId:id("15"),determinationRevision:6,caseRevision:4,
  policySha:sha(policy),territory:"KE"};
 const knowledge={contract:"mizizi.recording_knowledge.v1",lookupStatus:"confirmed",mutationAllowed:false,playbackAllowed:false,
  recordingId:subject.recordingId,determinationEventId:subject.determinationEventId,determinationRevision:subject.determinationRevision,
  policySha:subject.policySha,satisfiedDimensions:["identity"],dimensions:[
   {dimension:"identity",status:"registry_satisfied",facts:[{verified:true,registryRef:"registry.track:fixture"}]},
   {dimension:"registry",status:"registry_absent",facts:[]},
  ]};
 const input=(patch:Record<string,unknown>={})=>({job,subject,dimensions:["identity","isrc","registry","release","duration","artwork","credits","preview","destination"],
  knownFields:{title:"Song",artist:"Artist"},registryKnowledge:knowledge,discography:{status:"not_found" as const},findings:[],sourceAttempts:{},policy,
  requestsRemaining:20,nowMs:Date.parse("2026-12-28T22:00:00.000Z"),...patch} as const);

 it("selects one useful call and records exact open questions and evidence fields",()=>{
  const plan=planRecordingResearchV2(input({knownFields:{title:"Song",artist:"Artist",releaseDetailsChecked:true,credit:"Artist: Artist"}}));
  expect(plan.contract).toBe("mizizi.recording_adaptive_plan.v2");
  expect(plan.nextAction).toMatchObject({provider:"apple_music",requestCeiling:1});
  expect(plan.nextAction?.questions).toEqual(["artwork","credits","destination","duration","isrc","preview","release"]);
  expect(plan.nextAction?.expectedEvidence).toContain("releaseUpc");
  expect(plan.nextAction?.expectedEvidence).not.toContain("credit");
  expect(plan.questions.find(x=>x.question==="identity")?.reason).toBe("established");
  expect(plan.questions.find(x=>x.question==="registry")?.reason).toBe("established");
  expect(plan.nextAction?.inputFingerprint).toMatch(/^[a-f0-9]{64}$/);
 });

 it("is deterministic for identical inputs and fingerprints changed facts",()=>{
  const base=input({dimensions:["isrc"],knownFields:{title:"Song",artist:"Artist"}});
  const a=planRecordingResearchV2(base),b=planRecordingResearchV2(base);
  const changed=planRecordingResearchV2({...base,knownFields:{title:"Song",artist:"Artist",isrc:"USAAA1234567"}});
  expect(a).toEqual(b);
  expect(a.nextAction?.inputFingerprint).not.toBe(changed.nextAction?.inputFingerprint);
  expect(changed.nextAction).toBeNull();
 });

 it("keeps a conflict unresolved and chooses another eligible origin",()=>{
  const plan=planRecordingResearchV2(input({dimensions:["isrc"],knownFields:{title:"Song",artist:"Artist",isrc:"USAAA1234567"},
   findings:[{fields:{isrc:"USBBB1234567"},standing:"conflict",sourceId:id("17"),fingerprint:"a".repeat(64)}],
   sourceAttempts:{apple_music:{status:"observed"}}}));
  expect(plan.questions.find(x=>x.question==="isrc")).toMatchObject({state:"contested",reason:"source_selected"});
  expect(plan.nextAction?.provider).toBe("spotify");
  expect(plan.nextAction?.expectedEvidence).toContain("isrc");
 });

 it("rechecks a newly found non-Apple ISRC against Apple once, then reuses the result",()=>{
  const code="USAAA1234567", prior={status:"no_evidence",planFingerprint:"a".repeat(64)};
  const discovered={fields:{isrc:code},standing:"candidate",provider:"web",sourceId:id("18"),fingerprint:"b".repeat(64)};
  const plan=planRecordingResearchV2(input({dimensions:["isrc"],knownFields:{title:"Song",artist:"Artist",isrc:code},
   findings:[discovered],sourceAttempts:{apple_music:prior,web:{status:"observed"}}}));
  expect(plan.nextAction).toMatchObject({provider:"apple_music",questions:["isrc"],expectedEvidence:["isrc","providerObjectId"]});
  const alreadyChecked=planRecordingResearchV2(input({dimensions:["isrc"],knownFields:{title:"Song",artist:"Artist",isrc:code},
   findings:[discovered,{fields:{isrc:code},standing:"candidate",provider:"apple_music",sourceId:id("19"),fingerprint:"c".repeat(64)}],
   sourceAttempts:{apple_music:{status:"observed",planFingerprint:plan.nextAction?.inputFingerprint},web:{status:"observed"}}}));
  expect(alreadyChecked.nextAction).toBeNull();
  expect(alreadyChecked.stopReason).toBe("established");
 });

 it("accepts YouTube only as a lead and requires Apple for independent confirmation",()=>{
  const youtube={provider:"youtube",originGroup:"youtube-data-api",sourceClass:"lead"};
  const valid=parsePolicy({sources:{apple_music:{},youtube:{},web:{allowedDomains:["example.test"]}},
   webModel:"claude-test",musicbrainzUserAgent:"Research fixture contact",isrcEvidenceRules:[youtube]});
  expect(valid.isrcEvidenceRules).toEqual([youtube]);
  expect(()=>parsePolicy({sources:{apple_music:{},youtube:{},web:{allowedDomains:["example.test"]}},
   webModel:"claude-test",musicbrainzUserAgent:"Research fixture contact",
   isrcEvidenceRules:[{...youtube,sourceClass:"primary_authority"}]})).toThrow("MIZIZI_YOUTUBE_SOURCE_MUST_BE_LEAD");
  expect(()=>parsePolicy({sources:{youtube:{},web:{allowedDomains:["example.test"]}},
   webModel:"claude-test",musicbrainzUserAgent:"Research fixture contact",isrcEvidenceRules:[youtube]}))
   .toThrow("MIZIZI_YOUTUBE_CONFIRMATION_SOURCE_REQUIRED");
  expect(()=>parsePolicy({sources:{apple_music:{},youtube:{},web:{allowedDomains:["example.test"]}},
   webModel:"claude-test",musicbrainzUserAgent:"Research fixture contact"}))
   .toThrow("MIZIZI_YOUTUBE_SOURCE_MUST_BE_LEAD");
 });

 it("plans YouTube last as an ISRC-only lead source",()=>{
  const youtubePolicy=parsePolicy({sources:{apple_music:{},spotify:{},musicbrainz:{},youtube:{},
    web:{allowedDomains:["example.test"]}},webModel:"claude-test",musicbrainzUserAgent:"Research fixture contact",
    isrcEvidenceRules:[{provider:"youtube",originGroup:"youtube-data-api",sourceClass:"lead"}]});
  const plan=planRecordingResearchV2(input({policy:youtubePolicy,subject:{...subject,policySha:sha(youtubePolicy)},
   dimensions:["isrc"],knownFields:{title:"Song",artist:"Artist"},
   sourceAttempts:{apple_music:{status:"no_evidence"},spotify:{status:"no_evidence"},musicbrainz:{status:"no_evidence"}}}));
  expect(plan.nextAction).toMatchObject({provider:"youtube",questions:["isrc"],expectedEvidence:["isrc"],requestCeiling:1});
 });

 it("does not treat release inspection flags or generic credits as answers",()=>{
  const scopedPolicy=parsePolicy({sources:{apple_music:{},web:{allowedDomains:["example.test"]}},webModel:"claude-test"});
  const scopedSubject={...subject,policySha:sha(scopedPolicy)};
  const plan=planRecordingResearchV2(input({dimensions:["release","credits"],subject:scopedSubject,policy:scopedPolicy,
   knownFields:{title:"Song",artist:"Artist",releaseDetailsChecked:true,releaseTitle:"Album",releaseDate:"2024",credit:"Artist: Artist"}}));
  expect(plan.questions.find(x=>x.question==="release")?.state).toBe("open");
  expect(plan.questions.find(x=>x.question==="release")?.missing).toContain("releaseUpc");
  expect(plan.questions.find(x=>x.question==="credits")?.state).toBe("open");
  expect(plan.questions.find(x=>x.question==="credits")?.missing).toContain("composer");
 });

 it("returns an explicit stop reason after all eligible sources were attempted",()=>{
  const plan=planRecordingResearchV2(input({dimensions:["isrc"],knownFields:{title:"Song",artist:"Artist"},
   sourceAttempts:{apple_music:{status:"no_evidence"},spotify:{status:"no_evidence"},musicbrainz:{status:"no_evidence"},web:{status:"no_evidence"}}}));
  expect(plan.nextAction).toBeNull();
  expect(plan.stopReason).toBe("attempt_already_recorded");
  expect(plan.questions.find(x=>x.question==="isrc")?.reason).toBe("attempt_already_recorded");
 });

 it("marks only an exact fingerprinted per-job discography snapshot as reconciled",()=>{
  const snapshotId=id("21"),fingerprint="d".repeat(64);
  const context={contract:"mizizi.recording_discography_job_context.v2",status:"matched",jobId:job.jobId,
   caseId:job.caseId,workspaceId:job.workspaceId,recordingId:subject.recordingId,caseRevision:subject.caseRevision,
   determinationEventId:subject.determinationEventId,determinationRevision:subject.determinationRevision,policySha:subject.policySha,
   anchor:{evidenceId:id("22"),isrc:"USAAA1234567",songId:"1846452662",
    sourceRef:"https://music.apple.com/ke/album/example/1846452660?i=1846452662"},
   registryLinks:[],snapshot:{snapshotId,fingerprint,album:{apple_music_id:"1846452660",title:"Album",release_date:"2024-03-01",
    release_type:"album",upc:"123456789012",artwork_url:"https://cdn.example.test/cover.jpg",tracks:[{
     apple_music_id:"1846452662",title:"Song",artist_name:"Artist",duration_ms:201000,track_number:3,disc_number:1,
     isrc:"USAAA1234567",artwork_url:"https://cdn.example.test/cover.jpg",explicit:false,
     preview_url:"https://cdn.example.test/preview",genre_names:[]} ]}}};
  const projection=projectDiscographyResearchContextV2(context,{...job,caseRevision:subject.caseRevision,policySha:subject.policySha,
   recordingId:subject.recordingId,determinationEventId:subject.determinationEventId,determinationRevision:subject.determinationRevision});
  expect(projection).toMatchObject({status:"matched",snapshotId,fingerprint,
   fields:{releaseTitle:"Album",releaseDate:"2024-03-01",releaseType:"album",releaseUpc:"123456789012",
    trackNumber:3,discNumber:1,durationMs:201000,artworkAvailable:true,previewAvailable:true,destinationAvailable:true}});
  expect(JSON.stringify(projection.fields)).not.toContain("https://");
  const plan=planRecordingResearchV2(input({discography:{status:"matched",snapshotId,fingerprint},
   knownFields:{title:"Song",artist:"Artist",releaseTitle:"Album",releaseDate:"2024-03-01",releaseType:"album",
    releaseUpc:"123456789012",trackNumber:3,discNumber:1,durationMs:201000,artworkAvailable:true,previewAvailable:true,
    destinationAvailable:true},findings:[projection.finding!]}));
  expect(plan.capabilities.find(x=>x.action==="discography")?.status).toBe("reconciled");
 });

 it("rejects a job or determination mismatch and a bad snapshot fingerprint",()=>{
  const context={contract:"mizizi.recording_discography_job_context.v2",status:"matched",jobId:job.jobId,
   caseId:job.caseId,workspaceId:job.workspaceId,recordingId:subject.recordingId,caseRevision:subject.caseRevision,
   determinationEventId:subject.determinationEventId,determinationRevision:subject.determinationRevision,policySha:subject.policySha,
   anchor:{evidenceId:id("22"),isrc:"USAAA1234567",songId:"1846452662",
    sourceRef:"https://music.apple.com/ke/album/example/1846452660?i=1846452662"},registryLinks:[],
   snapshot:{snapshotId:id("21"),fingerprint:"d".repeat(64),album:{apple_music_id:"1846452660",title:"Album",release_date:null,
    upc:null,artwork_url:null,tracks:[{apple_music_id:"1846452662",title:"Song",artist_name:"Artist",duration_ms:201000,
     track_number:3,disc_number:1,isrc:"USAAA1234567",artwork_url:null,explicit:false,preview_url:null,genre_names:[]}]}}};
  const expected={...job,caseRevision:subject.caseRevision,policySha:subject.policySha,recordingId:subject.recordingId,
   determinationEventId:subject.determinationEventId,determinationRevision:subject.determinationRevision};
  expect(()=>projectDiscographyResearchContextV2({...context,caseRevision:context.caseRevision+1},expected))
   .toThrow("MIZIZI_RESEARCH_UNBOUND_DISCOGRAPHY");
  expect(()=>projectDiscographyResearchContextV2({...context,snapshot:{...context.snapshot,fingerprint:"bad"}},expected))
   .toThrow("MIZIZI_RESEARCH_DISCOGRAPHY_SNAPSHOT_INVALID");
 });
});
