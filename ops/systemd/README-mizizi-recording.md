# MIZIZI Recording server worker

The website records an authorized request in Supabase. The worker polls the
existing dispatch receipts, rechecks the operator's authority and executes the
existing governed jobs. No GitHub token, Actions runner or GitHub API is used
for research. The worker has no public listener.

## Installation

Install the verified release under `/opt/wakilisha-mizizi/current` with its
locked runtime dependencies, including `tsx` and `pg`. Install with
`npm ci --include=dev` because `tsx` is a development dependency. Install
Node 22 at `/usr/bin/node`. Install Supabase CLI version 2.108.0 locally
in the worker state directory as described below. Create the
`wakilisha-mizizi` system user and group. The
release must be root-owned and read-only to that user.

Place the service unit in `/etc/systemd/system/`. Create
`/etc/wakilisha-mizizi/worker.env` with root-only access and the following
settings. Supply the two bootstrap credentials through the existing production secret authority.
Provider credentials are managed in Admin → Settings → Integrations → MIZIZI
provider credentials. Brave is stored in Vault. Anthropic, Apple Music
and Spotify use the existing shared platform provider settings. The worker
retrieves its allowed provider credentials server-side for each dispatch.
Anthropic is stored for authorized Anthropic workflows and is not used for
Brave discovery. The worker still requires its service-role key and
SUPABASE_ACCESS_TOKEN in the root-owned environment file. The provider
credential endpoint must be deployed before starting the worker.
Never commit or print them.

| Setting | Purpose |
| --- | --- |
| `MIZIZI_RECORDING_RESEARCH_POLICY_FILE` | Absolute path to the approved, readable policy JSON |
| `MIZIZI_BRAVE_SEARCH_API_KEY` | Managed in Admin Settings |
| `SUPABASE_ACCESS_TOKEN` | Scoped management authority for the existing JIT protocol |
| `MIZIZI_WORKER_SERVICE_ROLE_KEY` | Server-only Supabase RPC authority |
| `APPLE_MUSIC_PRIVATE_KEY`, `APPLE_MUSIC_TEAM_ID`, `APPLE_MUSIC_KEY_ID` | Required when Apple Music is enabled |
| `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` | Required when Spotify is enabled |

The policy must use `brave_v1` and contain the approved publisher domains
and current permission references. Brave discovers pages across the web.
Only authorized publisher pages can provide evidence. Its permissions expire.
The proposed directory in
`ops/mizizi/recording-research-policy.template.json` contains 100 publisher
domains and example links. It is a starting point for the updateable policy,
not an authorization to access those sites. The template intentionally has
no permission reference or expiry and cannot be loaded by the worker.
Review the applicable access terms and paths, exclude restricted publishers
or sections, then create the approved server policy with its actual
permission reference and expiry. Example links establish subject relevance
only. Robots rules are checked separately at request time.

The service user must be able to read the policy file. Do not infer approval
from search results or use a test policy in production.

Initialize the worker's writable state directory with the pinned CLI as
the service user before starting it. Install the CLI there with
`npm install --no-save --package-lock=false supabase@2.108.0`.
The service runs npm in offline mode and uses this local installation for
Supabase linking. Verify the policy digest without loading credentials.

```bash
sudo -u wakilisha-mizizi env \
  MIZIZI_RECORDING_RESEARCH_POLICY_FILE=/etc/wakilisha-mizizi/policy.json \
  /usr/bin/node --import /opt/wakilisha-mizizi/current/node_modules/tsx/dist/loader.mjs \
  /opt/wakilisha-mizizi/current/scripts/registry/agents/mizizi/runtime/run-recording-server-worker-v1.ts --policy-hash
```

Apply the reviewed migration through the normal production SQL promotion
process. Install and start the service, then confirm it is active with
`systemctl status wakilisha-mizizi-recording`. Set the Edge secret
`MIZIZI_RECORDING_RESEARCH_POLICY_SHA256` to the printed digest and deploy
the updated `charts2-capture` function. Deploy the frontend through the
governed frontend process. A configured website alone does not prove the
worker is running.

## Verification and recovery

Use the website's Recording research control for the authorized edition.
Check progress against the durable request and inspect
`journalctl -u wakilisha-mizizi-recording` for the request ID, progress and
restoration confirmation. Do not issue repeated requests to diagnose a hold.
The worker stops on unconfirmed JIT restoration with exit status 78 and
systemd will not restart it. Use the existing JIT recovery procedure to
verify restoration before restarting. For a normal stop, systemd allows the
current bounded window to finish and restore access. Investigate any forced
termination before resuming.
