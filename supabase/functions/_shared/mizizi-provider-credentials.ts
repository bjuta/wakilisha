/** Brave is MIZIZI-owned. Anthropic, Apple Music and Spotify share the
 * existing platform provider settings, so rotation updates their authority. */
export const MIZIZI_VAULT_CREDENTIALS = {
  MIZIZI_BRAVE_SEARCH_API_KEY: "mizizi_brave_search_api_key",
} as const;
export const MIZIZI_SHARED_CREDENTIALS = {
  ANTHROPIC_API_KEY: "anthropic_api_key",
  APPLE_MUSIC_TEAM_ID: "apple_music_team_id",
  APPLE_MUSIC_KEY_ID: "apple_music_key_id",
  APPLE_MUSIC_PRIVATE_KEY: "apple_music_private_key",
  SPOTIFY_CLIENT_ID: "spotify_client_id",
  SPOTIFY_CLIENT_SECRET: "spotify_client_secret",
} as const;
export const MIZIZI_CREDENTIALS = {...MIZIZI_VAULT_CREDENTIALS,...MIZIZI_SHARED_CREDENTIALS} as const;
export type MiziziCredential = keyof typeof MIZIZI_CREDENTIALS;

export function isMiziziCredential(key: unknown): key is MiziziCredential {
  return typeof key === "string" && Object.hasOwn(MIZIZI_CREDENTIALS, key);
}
export function isSharedMiziziCredential(key: MiziziCredential): key is keyof typeof MIZIZI_SHARED_CREDENTIALS {
  return Object.hasOwn(MIZIZI_SHARED_CREDENTIALS,key);
}
export function validMiziziCredentialValue(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 16384 &&
    !value.includes(String.fromCharCode(0));
}
