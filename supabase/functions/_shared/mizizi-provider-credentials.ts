/** Brave is MIZIZI-owned. Anthropic, Apple Music, Spotify and YouTube share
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
  // Reuse the YouTube key already managed by Admin → Settings → Integrations.
  // The worker still requires an explicit lead-only policy rule before use.
  YOUTUBE_API_KEY: "youtube_api_key",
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

/** Display metadata only. Credential values are never part of this manifest. */
export const MIZIZI_PROVIDER_SETTINGS = [
  {title:"Brave Search",description:"Open-web discovery for MIZIZI research.",fields:[
    {key:"MIZIZI_BRAVE_SEARCH_API_KEY",label:"Brave Search API key",secret:true,file:false},
  ]},
  {title:"Anthropic",description:"Shared Claude API credential for authorized workflows. Brave remains the discovery provider.",fields:[
    {key:"ANTHROPIC_API_KEY",label:"Anthropic API key",secret:true,file:false},
  ]},
  {title:"Apple Music",description:"Shared platform credentials for recording research and Apple Music.",fields:[
    {key:"APPLE_MUSIC_TEAM_ID",label:"Apple Team ID",secret:false,file:false},
    {key:"APPLE_MUSIC_KEY_ID",label:"Apple Key ID",secret:false,file:false},
    {key:"APPLE_MUSIC_PRIVATE_KEY",label:"Apple .p8 private key",secret:true,file:true},
  ]},
  {title:"Spotify",description:"Shared platform credentials for recording research and Spotify.",fields:[
    {key:"SPOTIFY_CLIENT_ID",label:"Spotify Client ID",secret:false,file:false},
    {key:"SPOTIFY_CLIENT_SECRET",label:"Spotify Client Secret",secret:true,file:false},
  ]},
] as const;
