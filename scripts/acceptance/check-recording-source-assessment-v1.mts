import test from "node:test";
import assert from "node:assert/strict";
import { assessRecordingSourceV1, type Evidence } from "../registry/agents/mizizi/runtime/recording-source-assessment-v1.ts";

const base: Evidence = {
  id:"e1", sourceUrl:"https://example.org/credits", publisher:"Publisher",
  excerpt:"The recording identifier is KEABC2600001.", observedAt:"2026-12-20T12:00:00Z",
  value:"KEABC2600001", subjectKey:"recording-1", field:"isrc",
  sourceClass:"independent_reporting", originGroup:"origin-a",
  provenanceVerified:true, permitted:true, authorityForField:false,
};
const assess = (...evidence: Evidence[]) => assessRecordingSourceV1({subjectKey:"recording-1",field:"isrc",evidence});
test("verified field authority can support direct recommendation", () => {
  assert.equal(assess({...base,sourceClass:"primary_authority",authorityForField:true}).disposition,"direct");
  assert.equal(assess({...base,sourceClass:"primary_authority"}).disposition,"review");
});
test("two independent origins corroborate; copies do not", () => {
  assert.equal(assess(base,{...base,id:"e2",originGroup:"origin-b"}).disposition,"corroborated");
  assert.equal(assess(base,{...base,id:"e2",publisher:"Syndicator"}).disposition,"review");
});
test("conflicts remain visible even with a primary authority", () => {
  const result=assess({...base,sourceClass:"primary_authority",authorityForField:true},
    {...base,id:"e2",value:"KEABC2600002"});
  assert.equal(result.disposition,"review");
  assert.equal(result.evidence.length,2);
});
test("unverified, unauthorized and unrelated evidence cannot approve", () => {
  for(const e of [{...base,permitted:false},{...base,provenanceVerified:false},
    {...base,subjectKey:"other"},{...base,field:"label"},{...base,sourceUrl:"http://example.org"}])
    assert.equal(assess(e).disposition,"defer");
});
test("leads and unknown origins cannot accumulate points", () => {
  assert.equal(assess({...base,sourceClass:"lead"}).score,0);
  assert.equal(assess({...base,originGroup:null},{...base,id:"e2",originGroup:null}).disposition,"review");
});
