import test from "node:test";
import assert from "node:assert/strict";
import { parsePolicy, sha } from "../registry/agents/mizizi/runtime/recording-research-sources-v1.ts";

const now=Date.parse("2026-12-20T12:00:00Z");
const policy={
  sources:{web:{permissionRef:"fixture permission reference",validUntil:"2026-12-21T12:00:00Z",allowedDomains:["example.org"]}},
  webMode:"brave_v1",webUserAgent:"WAKILISHAResearch/1.0 (https://wakilisha.africa)",
  musicbrainzUserAgent:"",
};
const apple={provider:"apple_music",originGroup:"catalogue-a",sourceClass:"primary_authority"};
const spotify={provider:"spotify",originGroup:"catalogue-b",sourceClass:"independent_reporting"};
test("old policies retain their canonical hash",()=>{
  assert.equal(sha(parsePolicy(policy,now)),sha(parsePolicy({...policy},now)));
  assert.equal("isrcEvidenceRules" in parsePolicy(policy,now),false);
});
test("class policy has deterministic ordering",()=>{
  const a=parsePolicy({...policy,isrcEvidenceRules:[apple,spotify]},now);
  const b=parsePolicy({...policy,isrcEvidenceRules:[spotify,apple]},now);
  assert.equal(sha(a),sha(b));
});
test("ambiguous and untrusted selectors are refused",()=>{
  for(const rules of [[apple,apple],[{...apple,sourceRef:"https://example.org/a"}],
    [{...apple,provider:"unknown"}],[{...apple,sourceClass:"trusted"}],
    [{sourceRef:"http://example.org/a",originGroup:"origin-a",sourceClass:"lead"}]])
    assert.throws(()=>parsePolicy({...policy,isrcEvidenceRules:rules},now));
});
