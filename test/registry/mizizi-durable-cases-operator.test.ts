import { readFileSync } from "node:fs";
import { buildRedactedHeadquartersAuditV1 } from "../../src/services/miziziRedactedAudit";
import { describe, it, expect, vi } from "vitest";
import {
  beginMiziziCaseResearchV1,
  bootstrapHeadquartersOwnerV1,
  canOfferInternalWorkspaceSetupV1,
  loadDurableHeadquartersCasesV1,
  loadHeadquartersDashboardV1,
  loadHeadquartersCaseEventsV1,
  loadHeadquartersFactualNoteV1,
  loadHeadquartersChartArtistOriginV1,
  projectHeadquartersChartArtistOriginV1,
  projectHeadquartersCaseEventsV1,
  loadHeadquartersHoldsV1,
  projectDurableCasesV1,
  projectWorkspaceHoldsV1,
  releaseWorkspaceHoldV1,
  startWorkspaceHoldV1,
  type HeadquartersRpc,
} from "../../src/services/miziziDurableCases";

const workspaceId="aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
const caseId="bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb";
const subjectId="cccccccc-cccc-4ccc-cccc-cccccccccccc";
const reviewId="dddddddd-dddd-4ddd-dddd-dddddddddddd";
const holdId="eeeeeeee-eeee-4eee-eeee-eeeeeeeeeeee";
const recorded={
 caseId,workspaceId,caseRevision:1,subjectType:"track",subjectId,
 claimFamily:"track_identity_metadata_review_v1",claimKey:"mizizi.track_slug_credit_evidence_gap.slug",
 state:"open",stage:"triage",riskClass:"high",reviewId,receiptCount:1,
 updatedAt:"2026-10-13T07:00:00Z",nextActionAt:null,
};
const hold={holdId,holdKey:"mizizi:workspace:hold:test",scopeKind:"workspace",status:"active",
 revision:1,reason:"Authenticated operator set a bounded Hold Writes",heldAt:"2026-10-13T07:00:00Z",releasedAt:null};
const rpcFixture=(data:unknown):HeadquartersRpc=>vi.fn(async()=>({data,error:null}));

describe("Authenticated durable Headquarters read and governed commands",()=>{
 it("renders the operator panel inside the accepted authenticated Headquarters route",()=>{
  const brief=readFileSync("src/pages/admin/review/mizizi/MiziziHeadquartersBrief.tsx","utf8");
  const panel=readFileSync("src/pages/admin/review/mizizi/MiziziDurableCasesPanel.tsx","utf8");
  expect(brief).toContain('<MiziziDurableCasesPanel />');
  expect(panel).toContain('data-wk-mizizi-durable-cases');
  expect(panel).toContain('Immutable case event timeline');
  expect(panel).toContain('Inspect Factual Research Note');
  expect(panel).toContain('<WkTextField ariaLabel="Factual Note ID"');
  expect(panel).toContain('<FactualNoteInspector key={item.caseId} caseId={item.caseId}/>');
  expect(panel).toContain('Inspect Artist Origins');
  expect(panel).toContain('ChartArtistOriginInspector');
  expect(panel).toContain('!reviewedNoteIds.has(note.noteId)');
 });
 it("reads actual DB02 cases rather than projecting Registry review counts as cases",async()=>{
  const rpc=rpcFixture([recorded]);
  const cases=await loadDurableHeadquartersCasesV1(rpc);
  expect(cases).toHaveLength(1);
  expect(cases[0]).toMatchObject({caseId,workspaceId,reviewId,receiptCount:1,stage:"triage"});
  expect(rpc).toHaveBeenCalledWith("admin_mizizi_cases_v1",{
   p_limit:100,p_before_updated_at:null,p_before_case_id:null,
  });
  // G2 uses the authenticated, exact-ID factual Note RPC rather than private
  // table queries or treating the note as a verified recording fact.
  const noteId="ffffffff-ffff-4fff-bfff-ffffffffffff";
  const note={note_id:noteId,case_id:caseId,workspace_id:workspaceId,
   expected_revision:2,note_sha256:"f".repeat(64),field_key:"performer",
   note_kind:"attributed_claim",consultation_method:"manual_public_consultation",
   source_locator:"https://musicbrainz.org/recording/example",
   note_text:"Public contributor statement, not an independently verified credit.",
   observed_at:"2026-11-29T09:00:00Z",author_id:subjectId,author_job_id:null};
  const noteRpc=rpcFixture({contract:"mizizi.factual_note_private_read.v1",
   note,latestReview:null,verified:false});
  await expect(loadHeadquartersFactualNoteV1(caseId,noteId,noteRpc))
   .resolves.toMatchObject({noteId,caseId,verified:false,reviewDecision:null,
    noteKind:"attributed_claim",authorKind:"operator"});
  expect(noteRpc).toHaveBeenCalledWith("admin_mizizi_read_factual_note_v1",{p_note_id:noteId});
  await expect(loadHeadquartersFactualNoteV1(subjectId,noteId,noteRpc))
   .rejects.toThrow("Factual note source or case identity changed");
  await expect(loadHeadquartersFactualNoteV1(caseId,noteId,
   rpcFixture({contract:"mizizi.factual_note_private_read.v1",
    note:{...note,note_sha256:"invalid"},latestReview:null,verified:false})))
   .rejects.toThrow();
  await expect(loadHeadquartersFactualNoteV1(caseId,noteId,rpcFixture(null)))
   .resolves.toBeNull();
 });

 it("reads two distinct signed-in chart-only Artist-origin review outcomes and rejects forged readback",async()=>{
  const leadCredit="1".repeat(64),featuredCredit="2".repeat(64);
  const leadNote="11111111-1111-4111-8111-111111111111";
  const featuredNote="22222222-2222-4222-8222-222222222222";
  const leadIdentity="3".repeat(64),featuredIdentity="4".repeat(64);
  const author="11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const reviewer="22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const createNote=(creditKey:string,creditRole:"lead"|"featured",artistDisplay:string,
   identity:string,claimedOriginIso2:string,noteId:string,authorId:string,sourceLocator:string)=>({
   noteId,caseId,creditKey,creditRole,artistDisplay,artistIdentitySha256:identity,
   claimedOriginIso2,consultationMethod:"manual_public_consultation",
   sourceLocator,sourcePayloadSha256:"e".repeat(64),noteSha256:"f".repeat(64),
   originalNote:"Original locally recorded evidence describing a separately identified credited Artist's country of origin.",
   observedAt:"2026-11-30T14:00:00Z",authorId,
  });
  const notes=[
   createNote(leadCredit,"lead","International chart lead",leadIdentity,"US",leadNote,author,"https://example.org/fixture/lead-origin"),
   createNote(featuredCredit,"featured","Kenyan credited feature",featuredIdentity,"KE",featuredNote,reviewer,"https://archive.org/details/featured-origin"),
  ];
  const reviewNote="Independently checked the exact credited Artist and synthetic original source record, with no canonical Registry write.";
  const review=(n:(typeof notes)[number],reviewerId:string)=>({
   creditKey:n.creditKey,reviewRevision:1,artistDisplay:n.artistDisplay,
   creditRole:n.creditRole,artistIdentitySha256:n.artistIdentitySha256,
   disposition:"supported",originIso2:n.claimedOriginIso2,noteIds:[n.noteId],
   reviewerId,reviewRef:"ci:exact-independent-origin-review",reviewNote,
   recordedAt:"2026-11-30T14:10:00Z",
  });
  const packet={contract:"charts2.g3.artist_origin_private_readback.v1",
   caseId,workspaceId,expectedRevision:2,membershipSha256:"a".repeat(64),
   observationSha256:"b".repeat(64),originPolicy:"informational_non_blocking",
   registryWrites:0,publicExposure:false,notes,
   reviews:[review(notes[0],reviewer),review(notes[1],author)]};
  const rpc=rpcFixture(packet);
  const received=await loadHeadquartersChartArtistOriginV1(caseId,2,rpc);
  expect(received).toMatchObject({caseId,expectedRevision:2,registryWrites:0,publicExposure:false});
  expect(received.reviews.map(v=>[v.creditRole,v.originIso2]))
   .toEqual([["lead","US"],["featured","KE"]]);
  expect(rpc).toHaveBeenCalledWith("admin_mizizi_read_chart_artist_origin_v1",{
   p_case_id:caseId,p_expected_revision:2,
  });
  const read=(changed:unknown)=>projectHeadquartersChartArtistOriginV1(changed,caseId,2);
  expect(()=>read({...packet,caseId:subjectId})).toThrow();
  expect(()=>read({...packet,expectedRevision:3})).toThrow();
  expect(()=>read({...packet,publicExposure:true})).toThrow();
  expect(()=>read({...packet,registryWrites:1})).toThrow();
  expect(()=>read({...packet,reviews:[{...packet.reviews[0],reviewerId:author},packet.reviews[1]]})).toThrow();
  expect(()=>read({...packet,reviews:[{...packet.reviews[0],noteIds:[featuredNote]},packet.reviews[1]]})).toThrow();
  expect(()=>read({...packet,reviews:[packet.reviews[0],packet.reviews[0]]})).toThrow();
  expect(()=>read({...packet,notes:[{...notes[0],sourceLocator:"https://example.org/fixture/lead-origin?secret=abc"},notes[1]]})).toThrow();
  expect(()=>read({...packet,notes:[{...notes[0],claimedOriginIso2:"ZZZ"},notes[1]]})).toThrow();
  expect(read({...packet,reviews:[{...packet.reviews[0],disposition:"unknown",originIso2:null},packet.reviews[1]]})
   .reviews[0].originIso2).toBeNull();
  await expect(loadHeadquartersChartArtistOriginV1(caseId,2,
   vi.fn(async()=>({data:null,error:{code:"42501",message:"denied"}}))))
   .rejects.toThrow("Headquarters authorization denied");
  await expect(loadHeadquartersChartArtistOriginV1(caseId,2,rpcFixture(null))).rejects.toThrow();
 });
 it("parses genuine MIZIZI worker-authored origin evidence without inventing a human author",()=>{
  const author="11111111-aaaa-4aaa-8aaa-aaaaaaaaaaaa",reviewer="22222222-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const workerNote={
   noteId:"11111111-1111-4111-8111-111111111111",caseId,
   creditKey:"1".repeat(64),creditRole:"lead",artistDisplay:"International chart lead",
   artistIdentitySha256:"3".repeat(64),claimedOriginIso2:"US",
   consultationMethod:"autonomous_authorized_consultation",
   sourceLocator:"https://archive.org/details/lead-origin#plain_text",
   sourcePayloadSha256:"e".repeat(64),
   originalNote:"MIZIZI researched the individually credited Artist and recorded a bounded country of origin hypothesis for founder review.",
   noteSha256:"f".repeat(64),observedAt:"2026-11-30T14:00:00Z",
   authorId:null,authorJobId:"dddddddd-dddd-4ddd-8ddd-dddddddddddd",
   authorWorkerId:"mizizi-chart:eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
   originPassFingerprint:"a".repeat(64),
   originSourceId:"ffffffff-ffff-4fff-8fff-ffffffffffff"
  };
  const review={creditKey:workerNote.creditKey,reviewRevision:1,
   artistDisplay:workerNote.artistDisplay,creditRole:"lead",
   artistIdentitySha256:workerNote.artistIdentitySha256,
   disposition:"supported",originIso2:"US",noteIds:[workerNote.noteId],
   reviewerId:reviewer,reviewRef:"ci:mizizi-worker-founder-review",
   reviewNote:"The founder independently reviewed the original MIZIZI worker evidence and separately signed this exact Artist origin assessment.",
   recordedAt:"2026-11-30T15:00:00Z"};
  const packet={contract:"charts2.g3.artist_origin_private_readback.v1",
   caseId,workspaceId,expectedRevision:2,membershipSha256:"a".repeat(64),
   observationSha256:"b".repeat(64),originPolicy:"informational_non_blocking",
   registryWrites:0,publicExposure:false,notes:[workerNote],reviews:[review]};
  const read=(p:unknown)=>projectHeadquartersChartArtistOriginV1(p,caseId,2);
  const result=read(packet);
  expect(result.notes[0].sourceLocator).toBe(workerNote.sourceLocator);
  expect(result.notes[0].authorId).toBeNull();
  expect(result.notes[0].authorJobId).toBe(workerNote.authorJobId);
  expect(result.reviews[0].reviewerId).toBe(reviewer);
  for(const wrong of [
   {authorId:author},{authorJobId:null},{originPassFingerprint:null},
   {originSourceId:null},{authorWorkerId:"unknown-worker"},
   {consultationMethod:"manual_public_consultation"}
  ]) expect(()=>read({...packet,notes:[{...workerNote,...wrong}]})).toThrow();
  expect(()=>read({...packet,reviews:[{...review,reviewerId:null}]})).toThrow();
 });
 it("paginates a live case ledger without inventing additional cases",async()=>{
  const full=Array.from({length:100},(_,i)=>({...recorded,
    caseId:`${String(i).padStart(8,"0")}-bbbb-4bbb-bbbb-bbbbbbbbbbbb`,
    updatedAt:new Date(Date.parse(recorded.updatedAt)-i*1000).toISOString(),
  }));
  const rpc=vi.fn(async (_name:string,args:Record<string,unknown>)=>{
    if(args.p_before_case_id===null)return {data:full,error:null};
    return {data:[{...recorded,caseId:"ffffffff-ffff-4fff-bfff-ffffffffffff",updatedAt:"2026-10-12T07:00:00Z"}],error:null};
  });
  const cases=await loadDurableHeadquartersCasesV1(rpc);
  expect(cases).toHaveLength(101);
  expect(rpc).toHaveBeenCalledTimes(2);
 });
 it("reads an immutable case journal, verifying event order and IDs",async()=>{
  const events=[{eventId:"ffffffff-ffff-4fff-bfff-ffffffffffff",revision:2,type:"case_state_changed",
    previousState:"open",state:"in_progress",previousStage:"triage",stage:"research",
    reason:"Approved bounded research work has begun",actorKey:"user:"+subjectId,recordedAt:"2026-10-13T07:10:00Z"},
   {eventId:"11111111-1111-4111-8111-111111111111",revision:1,type:"case_created",
    previousState:null,state:"open",previousStage:null,stage:"triage",
    reason:"Source-bound review case was admitted",actorKey:"system:mizizi",recordedAt:"2026-10-13T07:00:00Z"}];
  const rpc=rpcFixture(events);
  const received=await loadHeadquartersCaseEventsV1(caseId,rpc);
  expect(received).toHaveLength(2);
  expect(received[0].stage).toBe("research");
  expect(rpc).toHaveBeenCalledWith("admin_mizizi_case_events_v1",{p_case_id:caseId,p_limit:100});
  expect(()=>projectHeadquartersCaseEventsV1([events[1],events[0]])).toThrow();
  expect(()=>projectHeadquartersCaseEventsV1([events[0],events[0]])).toThrow();
 });
 it("reports true zero case ledger rather than assuming one case per open review",()=>{
  expect(projectDurableCasesV1([])).toEqual([]);
 });
 it("fails closed on duplicate case, invented receipt count or unrelated UUID",()=>{
  expect(()=>projectDurableCasesV1([recorded,recorded])).toThrow();
  expect(()=>projectDurableCasesV1([{...recorded,receiptCount:-1}])).toThrow();
  expect(()=>projectDurableCasesV1([{...recorded,subjectId:"forged"}])).toThrow();
 });
 it("moves an exact triage revision through only the authorized case-stage command",async()=>{
  const rpc=rpcFixture({caseId,workspaceId,revision:2,state:"in_progress",stage:"research"});
  await expect(beginMiziziCaseResearchV1({caseId,expectedRevision:1,
   reason:"Request a bounded review of source evidence"},rpc)).resolves.toMatchObject({caseId,revision:2,stage:"research"});
  expect(rpc).toHaveBeenCalledWith("admin_mizizi_begin_case_research_v1",{
   p_case_id:caseId,p_expected_revision:1,p_reason:"Request a bounded review of source evidence",
  });
 });
 it("refuses to call the server for a short reason, invalid case or stale expected revision",async()=>{
  const rpc=rpcFixture({});
  for(const v of [{caseId,expectedRevision:1,reason:"no"},
   {caseId:"bad",expectedRevision:1,reason:"Sufficient operator reason"},
   {caseId,expectedRevision:0,reason:"Sufficient operator reason"}]){
   await expect(beginMiziziCaseResearchV1(v,rpc)).rejects.toThrow();
  }
  expect(rpc).not.toHaveBeenCalled();
 });
 it("does not accept an unverified or cross-case transition receipt",async()=>{
  const rpc=rpcFixture({caseId:subjectId,revision:2,stage:"research"});
  await expect(beginMiziziCaseResearchV1({caseId,expectedRevision:1,
   reason:"Request a bounded review of source evidence"},rpc)).rejects.toThrow(/receipt/);
 });
 it("reads only server-confirmed active holds with exact immutable identities",async()=>{
  const rpc=rpcFixture([hold]);
  expect((await loadHeadquartersHoldsV1(rpc))[0]).toMatchObject({holdId,scopeKind:"workspace",status:"active"});
  expect(()=>projectWorkspaceHoldsV1([{...hold,scopeKind:"unrecognized"}])).toThrow();
 });
 it("starts Hold Writes by reviewed workspace command, not by local UI state",async()=>{
  const rpc=rpcFixture({holdId,holdKey:"mizizi:workspace:hold:test",status:"active",revision:1});
  await expect(startWorkspaceHoldV1("Potentially unsafe Registry write request","mizizi:workspace:hold:test",rpc)).resolves.toBe(holdId);
  expect(rpc).toHaveBeenCalledWith("admin_mizizi_hold_workspace_writes_v1",{
   p_hold_key:"mizizi:workspace:hold:test",p_reason:"Potentially unsafe Registry write request",p_review_after:null,
  });
 });
 it("rejects a mismatched hold creation receipt",async()=>{
  const rpc=rpcFixture({holdId,holdKey:"other:hold:identity",status:"active",revision:1});
  await expect(startWorkspaceHoldV1("Potentially unsafe Registry write request","mizizi:workspace:hold:test",rpc)).rejects.toThrow(/receipt/);
 });
 it("requires a verified exact hold-release receipt with revision increment",async()=>{
  const rpc=rpcFixture({holdId,status:"released",revision:2});
  await expect(releaseWorkspaceHoldV1(hold as never,"Reviewed all queued work and confirmed a safe resumption",rpc)).resolves.toBeUndefined();
  expect(rpc).toHaveBeenCalledWith("admin_mizizi_release_workspace_hold_v1",{
   p_hold_id:holdId,p_expected_revision:1,p_reason:"Reviewed all queued work and confirmed a safe resumption",
  });
 });
 it("does not bootstrap from a malformed reason or accept a counterfeit membership ID",async()=>{
  const rpc=rpcFixture("not-a-uuid");
  await expect(bootstrapHeadquartersOwnerV1("too short",rpc)).rejects.toThrow();
  expect(rpc).not.toHaveBeenCalled();
  await expect(bootstrapHeadquartersOwnerV1("Administrator opening the internal workspace",rpc)).rejects.toThrow();
 });
 it("distinguishes explicit 42501 authorization denial from transport, malformed data and partial failures",async()=>{
   const permission:HeadquartersRpc=vi.fn(async()=>({
     data:null,error:{code:"42501",message:"permission denied"},
   }));
   await expect(loadHeadquartersDashboardV1(permission)).resolves.toEqual({kind:"denied"});

   const failedNetwork:HeadquartersRpc=vi.fn(async(name)=>{
     if(name==="admin_mizizi_list_workspace_holds_v1")
       throw new Error("offline");
     return {data:null,error:{code:"42501",message:"permission denied"}};
   });
   await expect(loadHeadquartersDashboardV1(failedNetwork)).resolves.toEqual({kind:"unavailable"});

   const missingCode:HeadquartersRpc=vi.fn(async()=>({
     data:null,error:{message:"42501 denied, but structured code missing"},
   }));
   await expect(loadHeadquartersDashboardV1(missingCode)).resolves.toEqual({kind:"unavailable"});

   const malformed:HeadquartersRpc=vi.fn(async(name)=>({
     data:name==="admin_mizizi_cases_v1"?[{...recorded,receiptCount:-1}]:[],
     error:null,
   }));
   await expect(loadHeadquartersDashboardV1(malformed)).resolves.toEqual({kind:"unavailable"});

   const working:HeadquartersRpc=vi.fn(async(name)=>({
     data:name==="admin_mizizi_cases_v1"?[recorded]:[],error:null,
   }));
   await expect(loadHeadquartersDashboardV1(working)).resolves.toMatchObject({
     kind:"ready",cases:[{caseId}],holds:[],
   });
 });
 it("does not hide denied Data API calls",async()=>{
  const rpc:HeadquartersRpc=vi.fn(async()=>({data:null,error:{message:"42501 denied"}}));
  await expect(loadDurableHeadquartersCasesV1(rpc)).rejects.toThrow(/42501/);
 });
 it("exports a complete authenticated journal and redacts source and actor details",async()=>{
  const event={eventId:"11111111-1111-4111-8111-111111111111",revision:1,type:"case_created",
    previousState:null,state:"open",previousStage:null,stage:"triage",
    reason:"PRIVATE_SOURCE: confidential reviewed evidence",actorKey:`user:${subjectId}`,
    recordedAt:"2026-10-13T07:00:00Z"};
  const rpc:HeadquartersRpc=vi.fn(async name=>({
    data:name==="admin_mizizi_cases_v1"?[{...recorded,claimKey:"PRIVATE_SOURCE: claim evidence"}]:
      name==="admin_mizizi_list_workspace_holds_v1"?[{...hold,reason:"PRIVATE_SOURCE: private hold"}]:
      name==="admin_mizizi_case_events_v1"?[event]:null,
    error:null,
  }));
  const raw=await buildRedactedHeadquartersAuditV1(rpc);
  const audit=JSON.parse(raw);
  expect(audit.caseCount).toBe(1);
  expect(audit.cases[0].events[0]).toMatchObject({revision:1,actorClass:"operator"});
  expect(audit.cases[0].linkedReceiptCount).toBe(1);
  expect(audit.holds).toHaveLength(1);
  expect(raw).not.toContain("PRIVATE_SOURCE");
  expect(raw).not.toContain(subjectId);
  expect(raw).not.toContain(reviewId);
  expect(raw).not.toContain(workspaceId);
  expect(raw).not.toContain(hold.holdKey);
  expect(rpc).toHaveBeenCalledTimes(5);
 });
 it("refuses a partial audit when a journal has missing revisions",async()=>{
  const rpc:HeadquartersRpc=vi.fn(async name=>({data:
    name==="admin_mizizi_cases_v1"?[{...recorded,caseRevision:2}]:
      name==="admin_mizizi_list_workspace_holds_v1"?[]:[],error:null}));
  await expect(buildRedactedHeadquartersAuditV1(rpc)).rejects.toThrow(/incomplete/);
 });
 it("refuses an audit when a case changes between reads",async()=>{
  let seen=0;
  const event={eventId:"11111111-1111-4111-8111-111111111111",revision:1,type:"case_created",
    previousState:null,state:"open",previousStage:null,stage:"triage",
    reason:"Source review initially recorded",actorKey:"system:mizizi",
    recordedAt:"2026-10-13T07:00:00Z"};
  const rpc:HeadquartersRpc=vi.fn(async name=>({data:
    name==="admin_mizizi_cases_v1"?[{...recorded,caseRevision:++seen}]:
      name==="admin_mizizi_list_workspace_holds_v1"?[]:[event],error:null}));
  await expect(buildRedactedHeadquartersAuditV1(rpc)).rejects.toThrow(/changed/);
 });
 it("does not export a possibly truncated hold ledger",async()=>{
  const holds=Array.from({length:100},(_,i)=>({...hold,holdId:
    `${String(i).padStart(8,"0")}-eeee-4eee-eeee-eeeeeeeeeeee`}));
  const rpc:HeadquartersRpc=vi.fn(async name=>({data:
    name==="admin_mizizi_cases_v1"?[]:holds,error:null}));
  await expect(buildRedactedHeadquartersAuditV1(rpc)).rejects.toThrow(/hold ledger/);
 });
 it("shows first-owner setup only with both fully loaded administrator capabilities",()=>{
  const permutations=[
    [true,true,true,false],
    [false,false,false,false],
    [false,true,false,false],
    [false,false,true,false],
    [false,true,true,true],
  ] as const;
  for(const [loading,registry,users,expected] of permutations)
    expect(canOfferInternalWorkspaceSetupV1(loading,registry,users)).toBe(expected);
  const panel=readFileSync("src/pages/admin/review/mizizi/MiziziDurableCasesPanel.tsx","utf8");
  expect(panel).toContain("const admin=useAdminUser()");
  expect(panel).toContain('admin.can("manage_registry"),admin.can("manage_users")');
  expect(panel).toContain("{canOfferSetup ? <>");
  expect(panel).toContain("Headquarters case access requires an authorized workspace membership.");
  expect(panel).toContain("error instanceof HeadquartersAuthorizationDeniedError");
 });
 it("keeps the redacted download behind an authorized case view",()=>{
  const panel=readFileSync("src/pages/admin/review/mizizi/MiziziDurableCasesPanel.tsx","utf8");
  expect(panel).toContain('state.kind==="ready" ? <WkButton');
  expect(panel).toContain("Export Redacted Audit");
  expect(panel).toContain("No file was exported.");
 });

});
