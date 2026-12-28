import { afterEach, describe, expect, it, vi } from "vitest";
import { generateKeyPairSync, verify } from "node:crypto";
import { researchApple, type ResearchSubject } from "../../scripts/registry/agents/mizizi/runtime/recording-research-sources-v1";

const {privateKey,publicKey}=generateKeyPairSync("ec",{namedCurve:"prime256v1"});
const credentials={
  APPLE_MUSIC_PRIVATE_KEY:privateKey.export({type:"pkcs8",format:"pem"}).toString(),
  APPLE_MUSIC_TEAM_ID:"fixture-team", APPLE_MUSIC_KEY_ID:"fixture-key",
};
const subject:ResearchSubject={title:"Fixture Song",artist:"Fixture Artist",leads:[],assertions:[]};
afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs();});

describe("Recording Apple Music credential handoff",()=>{
  it.each([false,true])("uses the supplied credentials for catalog lookup (lead=%s)",async hasLead=>{
    vi.stubEnv("APPLE_MUSIC_PRIVATE_KEY","");
    vi.stubEnv("APPLE_MUSIC_TEAM_ID","");
    vi.stubEnv("APPLE_MUSIC_KEY_ID","");
    const fetch=vi.fn(async (_url:string|URL,init?:RequestInit)=>{
      const token=new Headers(init?.headers).get("authorization")!.slice("Bearer ".length);
      const [header,payload,signature]=token.split(".");
      expect(JSON.parse(Buffer.from(header,"base64url").toString())).toMatchObject({alg:"ES256",kid:"fixture-key"});
      expect(JSON.parse(Buffer.from(payload,"base64url").toString())).toMatchObject({iss:"fixture-team"});
      expect(verify("sha256",Buffer.from(header+"."+payload),{key:publicKey,dsaEncoding:"ieee-p1363"},Buffer.from(signature,"base64url"))).toBe(true);
      return new Response(JSON.stringify({data:[],results:{songs:{data:[]}}}),{status:200});
    });
    vi.stubGlobal("fetch",fetch);
    const input={...subject,leads:hasLead?[{provider:"apple_music",objectId:"1846452662"}]:[]};
    expect(await researchApple(input,async (_units,task)=>task(),credentials)).toEqual([]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(fetch.mock.calls[0][0])).toContain(hasLead?"/songs/1846452662":"/search");
    expect(process.env.APPLE_MUSIC_PRIVATE_KEY).toBe("");
  });
  it("uses a newly discovered candidate ISRC for an explicit Apple follow-up",async()=>{
    const fetch=vi.fn(async (_url:string|URL)=>new Response(JSON.stringify({data:[],results:{songs:{data:[]}}}),{status:200}));
    vi.stubGlobal("fetch",fetch);
    await researchApple({...subject,researchIsrc:"US-AAA-12-34567"},async (_units,task)=>task(),credentials);
    const url=new URL(String(fetch.mock.calls[0][0]));
    expect(url.pathname).toBe("/v1/catalog/ke/search");
    expect(url.searchParams.get("term")).toBe("USAAA1234567");
  });
  it("fails closed when the supplied credentials are missing",async()=>{
    const fetch=vi.fn();
    vi.stubGlobal("fetch",fetch);
    await expect(researchApple(subject,async (_units,task)=>task(),{}))
      .rejects.toThrow("MIZIZI_APPLE_MUSIC_AUTHORITY_NOT_CONFIGURED");
    expect(fetch).not.toHaveBeenCalled();
  });
});
