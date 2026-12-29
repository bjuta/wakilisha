import { parseRecordingWorkerDatabase, recordingDatabaseRpc } from "../../scripts/registry/agents/mizizi/runtime/recording-worker-database-v1";
import { describe, expect, it, vi } from "vitest";
import {
  MIZIZI_CREDENTIALS, MIZIZI_PROVIDER_SETTINGS, isMiziziCredential, isSharedMiziziCredential, validMiziziCredentialValue,
} from "../../supabase/functions/_shared/mizizi-provider-credentials";
import {
  recordingProviderCredentials, applyRecordingProviderCredentials, loadRecordingProviderCredentials,
} from "../../scripts/registry/agents/mizizi/runtime/recording-provider-credentials-v1";

describe("MIZIZI provider credential boundary", () => {
  it("only permits provider keys and keeps shared provider ownership", () => {
    expect(Object.keys(MIZIZI_CREDENTIALS)).toHaveLength(8);
    expect(MIZIZI_PROVIDER_SETTINGS.flatMap(group=>group.fields.map(field=>field.key)).sort())
      .toEqual(Object.keys(MIZIZI_CREDENTIALS).filter(key=>key!=="YOUTUBE_API_KEY").sort());
    expect(isMiziziCredential("MIZIZI_BRAVE_SEARCH_API_KEY")).toBe(true);
    expect(isMiziziCredential("ANTHROPIC_API_KEY")).toBe(true);
    expect(isSharedMiziziCredential("APPLE_MUSIC_PRIVATE_KEY")).toBe(true);
    expect(isSharedMiziziCredential("SPOTIFY_CLIENT_SECRET")).toBe(true);
    expect(isSharedMiziziCredential("YOUTUBE_API_KEY")).toBe(true);
    for (const key of ["SUPABASE_ACCESS_TOKEN","MIZIZI_WORKER_SERVICE_ROLE_KEY","__proto__","constructor"])
      expect(isMiziziCredential(key)).toBe(false);
    expect(validMiziziCredentialValue(" ")).toBe(false);
    expect(validMiziziCredentialValue("a".repeat(16385))).toBe(false);
    expect(validMiziziCredentialValue("key" + String.fromCharCode(0))).toBe(false);
    expect(validMiziziCredentialValue("-----BEGIN PRIVATE KEY-----\nexample\n-----END PRIVATE KEY-----")).toBe(true);
  });
  it("does not accept bootstrap credentials or fall back to removed provider keys", async () => {
    const parsed=recordingProviderCredentials({credentials:{
      MIZIZI_BRAVE_SEARCH_API_KEY:"new", YOUTUBE_API_KEY:"youtube-key", SUPABASE_ACCESS_TOKEN:"forbidden", PATH:"forbidden",
    }});
    expect(parsed).toEqual({MIZIZI_BRAVE_SEARCH_API_KEY:"new",YOUTUBE_API_KEY:"youtube-key"});
    expect(applyRecordingProviderCredentials({
      MIZIZI_BRAVE_SEARCH_API_KEY:"old",SPOTIFY_CLIENT_SECRET:"old",SUPABASE_ACCESS_TOKEN:"bootstrap",
    },parsed)).toEqual({MIZIZI_BRAVE_SEARCH_API_KEY:"new",YOUTUBE_API_KEY:"youtube-key"});
    expect(()=>recordingProviderCredentials({credentials:null})).toThrow("CREDENTIALS_UNAVAILABLE");
    const fetchMock=vi.fn().mockResolvedValue(new Response("unavailable",{status:503}));
    vi.stubGlobal("fetch",fetchMock);
    try {
      await expect(loadRecordingProviderCredentials("https://example.test","bootstrap")).rejects.toThrow("CREDENTIALS_UNAVAILABLE");
      expect(fetchMock).toHaveBeenCalledTimes(1);
    } finally { vi.unstubAllGlobals(); }
  });
});


describe("Recording worker database boundary", () => {
  it("accepts only the two project-bound logins and never allows a weaker TLS override", () => {
    const direct="postgresql://mizizi_worker_a:example@db.pgzizndxdyhqmtyywjmt.supabase.co:5432/postgres";
    const pooled="postgresql://mizizi_worker_b.pgzizndxdyhqmtyywjmt:example@aws-0-eu-west-1.pooler.supabase.com:5432/postgres";
    expect(parseRecordingWorkerDatabase(JSON.stringify({role:"mizizi_worker_a",url:direct})).role).toBe("mizizi_worker_a");
    expect(parseRecordingWorkerDatabase(JSON.stringify({role:"mizizi_worker_b",url:pooled})).role).toBe("mizizi_worker_b");
    for(const url of [direct.replace("mizizi_worker_a","postgres"),direct+"?sslmode=disable",
      direct.replace("supabase.co","example.com"),pooled.replace("pgzizndxdyhqmtyywjmt","other")])
      expect(()=>parseRecordingWorkerDatabase(JSON.stringify({role:"mizizi_worker_a",url}))).toThrow();
  });
  it("uses fixed parameterized operations and rejects administrative dispatch", async () => {
    const query=vi.fn().mockResolvedValue({rows:[{result:42}],rowCount:1});
    expect(await recordingDatabaseRpc({query},"mizizi_recover_recording_research_jobs_v1",
      {p_job_ids:[],p_limit:1,p_retry_delay_seconds:60})).toEqual({data:42,error:null});
    expect(query.mock.calls[0][0]).toContain("public.mizizi_recover_recording_research_jobs_v1($1::uuid[]");
    await expect(recordingDatabaseRpc({query},"admin_mizizi_recording_dispatch_v1",{p_action:"start"})).rejects.toThrow("DENIED");
    await expect(recordingDatabaseRpc({query},"anything_else",{})).rejects.toThrow("DENIED");
    expect(query).toHaveBeenCalledTimes(1);
  });
});
