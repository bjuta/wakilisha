import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("@/lib/supabase", () => ({ supabase: mocks }));
import { loadReleaseCatalogue, loadReleaseCatalogueBatched, mapReleaseCatalogueSnapshot, selectReleaseCataloguePage, selectReleaseCatalogStats, selectReleaseFilterArtists, selectReleaseFilterYears, releaseUrl } from "@/services/publicContent/client";
const releases = [
  {id:"r1",slug:"single",title:"Single",release_date:"2026-10-01",release_type:"album",artwork_url:"https://example.com/a.jpg",label_id:"l1",metadata:{artist:"not selected",record_label:"Metadata label"},description:"A &amp; B"},
  {id:"r2",slug:"ep",title:"EP",release_date:"2025-10-01",release_type:"single",artwork_url:"",label_id:null,metadata:{artists:[{name:"Metadata Artist"}]},description:""},
  {id:"r3",slug:"fallback",title:"Fallback",release_date:"2024-10-01",release_type:"single",artwork_url:"",label_id:null,metadata:{},description:""},
  {id:"r4",slug:"empty",title:"Empty",release_date:"2023-10-01",release_type:"single",artwork_url:"",label_id:null,metadata:{},description:""},
  {id:"r5",slug:"unknown",title:"Unknown",release_date:"2022-10-01",release_type:"single",artwork_url:"",label_id:null,metadata:{},description:""},
];
const releaseArtists = [
  {release_id:"r1",artist_id:null,artist_name_text:"Unresolved",artist_slug:"unresolved",is_primary:true,credit_order:0,confidence:1},
  {release_id:"r1",artist_id:"a1",artist_name_text:"Resolved Artist",artist_slug:"resolved-artist",is_primary:true,credit_order:1,confidence:0.9},
  {release_id:"r3",artist_id:null,artist_name_text:"Unknown artist",artist_slug:"",is_primary:true,credit_order:0,confidence:0},
].sort((a,b)=>a.credit_order-b.credit_order);
const memberships = [{release_id:"r1",track_id:"t1",track_number:1},{release_id:"r2",track_id:"t3",track_number:2},{release_id:"r2",track_id:"t2",track_number:1},{release_id:"r3",track_id:"t4",track_number:1},{release_id:"r4",track_id:"inactive",track_number:1},{release_id:"r5",track_id:"t5",track_number:1}];
const tracks=[{id:"t1",slug:"canonical-single"},{id:"t2",slug:"ep-first"},{id:"t3",slug:"ep-second"},{id:"t4",slug:"fallback-track"},{id:"t5",slug:"unknown-track"}];
const trackArtists=[
  {track_id:"t1",artist_name_text:"Guest",display_credit:"Guest",artist_slug:"guest",is_primary:false,is_featured:true,credit_order:0},
  {track_id:"t1",artist_name_text:"Track Primary",display_credit:"Track Primary",artist_slug:"track-primary",is_primary:true,is_featured:false,credit_order:1},
  {track_id:"t4",artist_name_text:"First Track Artist",display_credit:"First Track Artist",artist_slug:"first-track-artist",is_primary:true,is_featured:false,credit_order:0},
].sort((a,b)=>a.credit_order-b.credit_order);
const labels: {id:string;name:string}[]=[]; // anonymous RLS: no label rows
const rows={releases,releaseArtists,memberships,tracks,trackArtists,labels};
const envelope=()=>({version:1,counts:Object.fromEntries(Object.entries(rows).map(([k,v])=>[k,v.length])),...structuredClone(rows)});
const tables: Record<string,Record<string,unknown>[]>={registry_releases:releases,registry_release_artists:releaseArtists,registry_release_tracks:memberships,registry_tracks:tracks,registry_track_artists:trackArtists,registry_labels:labels};
function mockBatches(){
  mocks.from.mockImplementation((table:string)=>{
    let result=[...(tables[table]||[])];
    const q={select:()=>q,eq:()=>q,in:(key:string,ids:unknown[])=>{result=result.filter(row=>ids.includes(row[key]));return q;},order:()=>q,then:(resolve:(x:unknown)=>unknown,reject:(e:unknown)=>unknown)=>Promise.resolve({data:result,error:null,count:result.length}).then(resolve,reject)};
    return q;
  });
}
describe("Gen12 catalogue aggregate parity",()=>{
  beforeEach(()=>{mocks.rpc.mockReset();mocks.from.mockReset();});
  it("matches the retained batched reader, canonical routes, filters and stats with one RPC and no table reads",async()=>{
    mockBatches();const before=await loadReleaseCatalogueBatched();expect(mocks.from).toHaveBeenCalled();mocks.from.mockClear();
    mocks.rpc.mockResolvedValue({data:envelope(),error:null});const after=await loadReleaseCatalogue();
    expect(mocks.rpc).toHaveBeenCalledTimes(1);expect(mocks.rpc).toHaveBeenCalledWith("wk_public_release_catalogue_v1");expect(mocks.from).not.toHaveBeenCalled();
    expect(after).toEqual(before);expect(after.map(releaseUrl)).toEqual(before.map(releaseUrl));
    expect(after.map(r=>r.id)).toEqual(["r1","r2","r3","r5"]);
    expect(after[0]).toMatchObject({artist:"Resolved Artist",singleTrackSlug:"canonical-single",singleTrackArtistSlug:"track-primary",labelName:"Metadata label",trackCount:1});
    expect(after[1]).toMatchObject({artist:"Metadata Artist",trackCount:2,labelName:"Independent"});
    expect(after[2]).toMatchObject({artist:"First Track Artist",artistSlug:"first-track-artist"});
    expect(after[3].artist).toBe("Unknown artist");
    expect(selectReleaseCatalogStats(after)).toEqual(selectReleaseCatalogStats(before));
    expect(selectReleaseFilterArtists(after)).toEqual(selectReleaseFilterArtists(before));
    expect(selectReleaseFilterYears(after)).toEqual(selectReleaseFilterYears(before));
    for(const typeFilter of ["Single","EP","Album",undefined])expect(selectReleaseCataloguePage(after,{offset:0,limit:30,typeFilter})).toEqual(selectReleaseCataloguePage(before,{offset:0,limit:30,typeFilter}));
  });
  it("keeps equal-date releases and page boundaries deterministic under reversed input",async()=>{
    const a=envelope();
    a.releases[0].release_date="2025-10-01";
    a.releases[4].release_date=null as any;
    const b=structuredClone(a);b.releases.reverse();
    const first=await mapReleaseCatalogueSnapshot(a), second=await mapReleaseCatalogueSnapshot(b);
    expect(first.map(r=>r.id)).toEqual(["r5","r1","r2","r3"]);
    expect(second).toEqual(first);
    for(const sortKey of ["newest","updated","artist","title"]){
      for(const offset of [0,1,2,3]){
        const opts={offset,limit:1,sortKey};
        expect(selectReleaseCataloguePage(second,opts)).toEqual(selectReleaseCataloguePage(first,opts));
      }
    }
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("preserves a label visible to an authorized caller",async()=>{
    const data=envelope();data.labels=[{id:"l1",name:"Visible label"}];data.counts.labels=1;
    expect((await mapReleaseCatalogueSnapshot(data))[0].labelName).toBe("Visible label");expect(mocks.from).not.toHaveBeenCalled();
  });
  it("rejects incomplete counts, unsupported versions, orphan relations and duplicate identities",async()=>{
    const bad=envelope();bad.counts.tracks++;await expect(mapReleaseCatalogueSnapshot(bad)).rejects.toThrow("Incomplete");
    await expect(mapReleaseCatalogueSnapshot({...envelope(),version:2})).rejects.toThrow("Unsupported");
    const orphan=envelope();orphan.memberships[0].release_id="missing";await expect(mapReleaseCatalogueSnapshot(orphan)).rejects.toThrow("relationships");
    const duplicate=envelope();duplicate.tracks.push(duplicate.tracks[0]);duplicate.counts.tracks++;await expect(mapReleaseCatalogueSnapshot(duplicate)).rejects.toThrow("identities");
  });
  it("fails closed on RPC error, with no hidden multi-request fallback",async()=>{
    mocks.rpc.mockResolvedValue({data:null,error:{message:"missing function"}});await expect(loadReleaseCatalogue()).rejects.toThrow("complete release catalogue");expect(mocks.from).not.toHaveBeenCalled();
  });
});
