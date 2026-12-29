import {afterEach,describe,expect,it,vi} from "vitest";
import {executeRecordingRegistryActionFamilies,registryExecutionDisposition} from "../../scripts/registry/agents/mizizi/runtime/run-recording-grant-dispatch-v1";

describe("Pass 3 Registry action dispatch",()=>{
 afterEach(()=>vi.restoreAllMocks());
 it("does not call a completed replay fully verified when actions remain held or deferred",()=>{
  expect(registryExecutionDisposition({planned:3,eligible:1,pending:0,verified:1,reused:0,corrected:0,
   held:1,deferred:1,conflict:0,correctionRequired:0,failed:0})).toBe("verified_with_holds");
  expect(registryExecutionDisposition({planned:2,eligible:0,pending:0,verified:0,reused:0,corrected:0,
   held:1,deferred:1,conflict:0,correctionRequired:0,failed:0})).toBe("held_or_deferred");
  expect(registryExecutionDisposition({planned:0,eligible:0,pending:0,verified:0,reused:0,corrected:0,
   held:0,deferred:0,conflict:0,correctionRequired:0,failed:0})).toBe("no_eligible_actions");
 });
 it("does not accept an unresolved or asynchronously pending mutation as verified",()=>{
  expect(registryExecutionDisposition({planned:1,eligible:1,pending:1,verified:0,reused:0,corrected:0,
   held:0,deferred:0,conflict:0,correctionRequired:0,failed:0})).toBe("incomplete");
  expect(registryExecutionDisposition({planned:1,eligible:1,pending:0,verified:0,reused:0,corrected:0,
   held:0,deferred:0,conflict:0,correctionRequired:0,failed:1})).toBe("incomplete");
 });
 it("runs families in dependency order and reconciles verified, reused, corrected and held outcomes",async()=>{
  const calls:string[]=[];
  const query=vi.fn(async(sql:string)=>{
   calls.push(sql);
   if(sql.includes("plan_recording_grant_registry_bf_v1"))return {rows:[{result:[{status:"authorized",execution_grant_id:"10000000-0000-4000-8000-000000000001"}]}]};
   if(sql.includes("plan_recording_grant_registry_track_fields_v1"))return {rows:[{result:[{status:"reused"}]}]};
   if(sql.includes("plan_recording_grant_registry_provider_links_v1"))return {rows:[{result:[{status:"authorized",execution_grant_id:"10000000-0000-4000-8000-000000000002"}]}]};
   if(sql.includes("plan_recording_grant_registry_de_actions_v1"))return {rows:[{result:[{status:"held"}]}]};
   if(sql.includes("execute_recording_registry_bf_v1"))return {rows:[{result:{status:"succeeded",operationId:"20000000-0000-4000-8000-000000000001"}}]};
   if(sql.includes("verify_recording_registry_bf_v1"))return {rows:[{result:{status:"verified"}}]};
   if(sql.includes("execute_recording_registry_provider_link_v1"))return {rows:[{result:{status:"succeeded",operationId:"20000000-0000-4000-8000-000000000002"}}]};
   if(sql.includes("verify_recording_registry_provider_link_v1"))return {rows:[{result:{status:"correction_required"}}]};
   if(sql.includes("correct_recording_registry_provider_link_v1"))return {rows:[{result:{status:"corrected"}}]};
   throw new Error("Unexpected query: "+sql);
  });
  vi.spyOn(console,"log").mockImplementation(()=>undefined);
  const result=await executeRecordingRegistryActionFamilies(query,"30000000-0000-4000-8000-000000000001","{}",()=>false);
  expect(result).toEqual({planned:4,eligible:2,pending:0,verified:1,reused:1,corrected:1,
   held:1,deferred:0,conflict:0,correctionRequired:0,failed:0});
  expect(calls.findIndex(sql=>sql.includes("plan_recording_grant_registry_bf_v1")))
   .toBeLessThan(calls.findIndex(sql=>sql.includes("plan_recording_grant_registry_track_fields_v1")));
  expect(calls.findIndex(sql=>sql.includes("plan_recording_grant_registry_track_fields_v1")))
   .toBeLessThan(calls.findIndex(sql=>sql.includes("plan_recording_grant_registry_provider_links_v1")));
  expect(calls.findIndex(sql=>sql.includes("plan_recording_grant_registry_provider_links_v1")))
   .toBeLessThan(calls.findIndex(sql=>sql.includes("plan_recording_grant_registry_de_actions_v1")));
 });

 it("does not claim a successful mutation when execution omits its operation receipt",async()=>{
  const query=vi.fn(async(sql:string)=>{
   if(sql.includes("plan_recording_grant_registry_bf_v1"))return {rows:[{result:[]}]};
   if(sql.includes("plan_recording_grant_registry_track_fields_v1"))return {rows:[{result:[]}]};
   if(sql.includes("plan_recording_grant_registry_provider_links_v1"))return {rows:[{result:[{status:"authorized",execution_grant_id:"10000000-0000-4000-8000-000000000003"}]}]};
   if(sql.includes("plan_recording_grant_registry_de_actions_v1"))return {rows:[{result:[]}]};
   if(sql.includes("execute_recording_registry_provider_link_v1"))return {rows:[{result:{status:"succeeded"}}]};
   throw new Error("Unexpected query: "+sql);
  });
  vi.spyOn(console,"log").mockImplementation(()=>undefined);
  const result=await executeRecordingRegistryActionFamilies(query,"30000000-0000-4000-8000-000000000001","{}",()=>false);
  expect(result.eligible).toBe(1);
  expect(result.verified).toBe(0);
  expect(result.failed).toBe(1);
 });

 it("keeps deferred and asynchronous outcomes separate from completed writes",async()=>{
  const query=vi.fn(async(sql:string)=>{
   if(sql.includes("plan_recording_grant_registry_bf_v1"))return {rows:[{result:[{status:"deferred"}]}]};
   if(sql.includes("plan_recording_grant_registry_track_fields_v1"))return {rows:[{result:[{status:"authorized",execution_grant_id:"10000000-0000-4000-8000-000000000004"}]}]};
   if(sql.includes("plan_recording_grant_registry_provider_links_v1"))return {rows:[{result:[]}]};
   if(sql.includes("plan_recording_grant_registry_de_actions_v1"))return {rows:[{result:[]}]};
   if(sql.includes("execute_recording_registry_track_field_v1"))return {rows:[{result:{status:"running",operationId:"20000000-0000-4000-8000-000000000004"}}]};
   throw new Error("Unexpected query: "+sql);
  });
  vi.spyOn(console,"log").mockImplementation(()=>undefined);
  const result=await executeRecordingRegistryActionFamilies(query,"30000000-0000-4000-8000-000000000001","{}",()=>false);
  expect(result).toEqual({planned:2,eligible:1,pending:1,verified:0,reused:0,corrected:0,
   held:0,deferred:1,conflict:0,correctionRequired:0,failed:0});
 });

 it("keeps a correction conflict visible and unresolved",async()=>{
  const query=vi.fn(async(sql:string)=>{
   if(sql.includes("plan_recording_grant_registry_bf_v1"))return {rows:[{result:[]}]};
   if(sql.includes("plan_recording_grant_registry_track_fields_v1"))return {rows:[{result:[]}]};
   if(sql.includes("plan_recording_grant_registry_provider_links_v1"))return {rows:[{result:[{
    status:"authorized",execution_grant_id:"10000000-0000-4000-8000-000000000005"}]}]};
   if(sql.includes("plan_recording_grant_registry_de_actions_v1"))return {rows:[{result:[]}]};
   if(sql.includes("execute_recording_registry_provider_link_v1"))return {rows:[{result:{
    status:"correction_required",operationId:"20000000-0000-4000-8000-000000000005"}}]};
   if(sql.includes("correct_recording_registry_provider_link_v1"))return {rows:[{result:{
    status:"conflict",reasonCode:"correction_preserves_intervening_change"}}]};
   throw new Error("Unexpected query: "+sql);
  });
  vi.spyOn(console,"log").mockImplementation(()=>undefined);
  const result=await executeRecordingRegistryActionFamilies(query,"30000000-0000-4000-8000-000000000001","{}",()=>false);
  expect(result.conflict).toBe(1);
  expect(result.corrected).toBe(0);
  expect(result.failed).toBe(0);
 });
});
