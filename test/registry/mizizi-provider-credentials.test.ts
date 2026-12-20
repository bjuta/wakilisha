import { describe, expect, it, vi } from "vitest";
import {
  MIZIZI_CREDENTIALS, MIZIZI_PROVIDER_SETTINGS, isMiziziCredential, isSharedMiziziCredential, validMiziziCredentialValue,
} from "../../supabase/functions/_shared/mizizi-provider-credentials";
import {
  recordingProviderCredentials, applyRecordingProviderCredentials, loadRecordingProviderCredentials,
} from "../../scripts/registry/agents/mizizi/runtime/recording-provider-credentials-v1";

describe("MIZIZI provider credential boundary", () => {
  it("only permits provider keys and keeps shared provider ownership", () => {
    expect(Object.keys(MIZIZI_CREDENTIALS)).toHaveLength(7);
    expect(MIZIZI_PROVIDER_SETTINGS.flatMap(group=>group.fields.map(field=>field.key)).sort())
      .toEqual(Object.keys(MIZIZI_CREDENTIALS).sort());
    expect(isMiziziCredential("MIZIZI_BRAVE_SEARCH_API_KEY")).toBe(true);
    expect(isMiziziCredential("ANTHROPIC_API_KEY")).toBe(true);
    expect(isSharedMiziziCredential("APPLE_MUSIC_PRIVATE_KEY")).toBe(true);
    expect(isSharedMiziziCredential("SPOTIFY_CLIENT_SECRET")).toBe(true);
    for (const key of ["SUPABASE_ACCESS_TOKEN","MIZIZI_WORKER_SERVICE_ROLE_KEY","__proto__","constructor"])
      expect(isMiziziCredential(key)).toBe(false);
    expect(validMiziziCredentialValue(" ")).toBe(false);
    expect(validMiziziCredentialValue("a".repeat(16385))).toBe(false);
    expect(validMiziziCredentialValue("key" + String.fromCharCode(0))).toBe(false);
    expect(validMiziziCredentialValue("-----BEGIN PRIVATE KEY-----\nexample\n-----END PRIVATE KEY-----")).toBe(true);
  });
  it("does not accept bootstrap credentials or fall back to removed provider keys", async () => {
    const parsed=recordingProviderCredentials({credentials:{
      MIZIZI_BRAVE_SEARCH_API_KEY:"new", SUPABASE_ACCESS_TOKEN:"forbidden", PATH:"forbidden",
    }});
    expect(parsed).toEqual({MIZIZI_BRAVE_SEARCH_API_KEY:"new"});
    expect(applyRecordingProviderCredentials({
      MIZIZI_BRAVE_SEARCH_API_KEY:"old",SPOTIFY_CLIENT_SECRET:"old",SUPABASE_ACCESS_TOKEN:"bootstrap",
    },parsed)).toEqual({MIZIZI_BRAVE_SEARCH_API_KEY:"new",SUPABASE_ACCESS_TOKEN:"bootstrap"});
    expect(()=>recordingProviderCredentials({credentials:null})).toThrow("CREDENTIALS_UNAVAILABLE");
    const fetchMock=vi.fn().mockResolvedValue(new Response("unavailable",{status:503}));
    vi.stubGlobal("fetch",fetchMock);
    try {
      await expect(loadRecordingProviderCredentials("https://example.test","bootstrap")).rejects.toThrow("CREDENTIALS_UNAVAILABLE");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
  });
});
