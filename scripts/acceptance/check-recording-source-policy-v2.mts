import test from "node:test";
import assert from "node:assert/strict";
import { parsePolicy, sha } from "../registry/agents/mizizi/runtime/recording-research-sources-v1.ts";

const policy={
  sources:{web:{allowedDomains:["example.org"]}},
  webMode:"brave_v1",webUserAgent:"WAKILISHAResearch/1.0 (https://wakilisha.africa)",
  musicbrainzUserAgent:"",
};
const apple={provider:"apple_music",originGroup:"catalogue-a",sourceClass:"primary_authority"};
const spotify={provider:"spotify",originGroup:"catalogue-b",sourceClass:"independent_reporting"};
test("old policies retain their canonical hash",()=>{
  assert.equal(sha(parsePolicy(policy)),sha(parsePolicy({...policy})));
  assert.equal("isrcEvidenceRules" in parsePolicy(policy),false);
});
test("class policy has deterministic ordering",()=>{
  const a=parsePolicy({...policy,isrcEvidenceRules:[apple,spotify]});
  const b=parsePolicy({...policy,isrcEvidenceRules:[spotify,apple]});
  assert.equal(sha(a),sha(b));
});
test("ambiguous and untrusted selectors are refused",()=>{
  for(const rules of [[apple,apple],[{...apple,sourceRef:"https://example.org/a"}],
    [{...apple,provider:"unknown"}],[{...apple,sourceClass:"trusted"}],
    [{sourceRef:"http://example.org/a",originGroup:"origin-a",sourceClass:"lead"}]])
    assert.throws(()=>parsePolicy({...policy,isrcEvidenceRules:rules}));
});
test("YouTube is authorized only as a lead when Apple is available to confirm the ISRC",()=>{
  const youtube={provider:"youtube",originGroup:"youtube-data-api",sourceClass:"lead"};
  assert.doesNotThrow(()=>parsePolicy({...policy,sources:{...policy.sources,apple_music:{},youtube:{}},isrcEvidenceRules:[youtube]}));
  assert.throws(()=>parsePolicy({...policy,sources:{...policy.sources,apple_music:{},youtube:{}},
    isrcEvidenceRules:[{...youtube,sourceClass:"primary_authority"}]}),/YOUTUBE_SOURCE_MUST_BE_LEAD/);
  assert.throws(()=>parsePolicy({...policy,sources:{...policy.sources,youtube:{}},isrcEvidenceRules:[youtube]}),
    /YOUTUBE_CONFIRMATION_SOURCE_REQUIRED/);
});
