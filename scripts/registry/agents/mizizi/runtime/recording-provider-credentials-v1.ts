const KEYS = [
  "MIZIZI_BRAVE_SEARCH_API_KEY",
  "APPLE_MUSIC_TEAM_ID", "APPLE_MUSIC_KEY_ID", "APPLE_MUSIC_PRIVATE_KEY",
  "SPOTIFY_CLIENT_ID", "SPOTIFY_CLIENT_SECRET", "YOUTUBE_API_KEY",
] as const;

export function recordingProviderCredentials(raw: unknown): Record<string,string> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw new Error("MIZIZI_PROVIDER_CREDENTIALS_UNAVAILABLE");
  const credentials = (raw as {credentials?:unknown}).credentials;
  if (!credentials || typeof credentials !== "object" || Array.isArray(credentials))
    throw new Error("MIZIZI_PROVIDER_CREDENTIALS_UNAVAILABLE");
  const result: Record<string,string> = {};
  for (const key of KEYS) {
    const value = (credentials as Record<string,unknown>)[key];
    if (typeof value === "string" && value.trim()) result[key] = value;
  }
  return result;
}

export async function loadRecordingProviderCredentials(origin:string, serviceKey:string): Promise<Record<string,string>> {
  try {
    const response = await fetch(origin + "/functions/v1/mizizi-provider-credentials", {
      method:"POST", redirect:"error", cache:"no-store", signal:AbortSignal.timeout(15000),
      headers:{Authorization:"Bearer " + serviceKey, apikey:serviceKey, "Content-Type":"application/json"},
      body:JSON.stringify({action:"runtime"}),
    });
    if (!response.ok) throw new Error();
    return recordingProviderCredentials(await response.json());
  } catch { throw new Error("MIZIZI_PROVIDER_CREDENTIALS_UNAVAILABLE"); }
}

/** A removed provider key must not silently fall back to an old environment value. */
export function applyRecordingProviderCredentials(
  env: NodeJS.ProcessEnv, credentials: Record<string,string>,
): NodeJS.ProcessEnv {
  const result = {...env};
  delete result.SUPABASE_ACCESS_TOKEN;
  delete result.MIZIZI_WORKER_SERVICE_ROLE_KEY;
  for (const key of KEYS) {
    delete result[key];
    if (credentials[key]) result[key] = credentials[key];
  }
  return result;
}

