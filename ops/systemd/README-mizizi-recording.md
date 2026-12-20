# MIZIZI Recording server worker

The website records an authorized request in Supabase. The worker polls the
existing dispatch receipts, rechecks the operator's authority and executes the
existing governed jobs. No GitHub token, Actions runner or GitHub API is used
for research. The worker has no public listener.

## Installation

Install the verified release under `/opt/wakilisha-mizizi/current` with
Node 22, locked dependencies including `tsx` and `pg`, and the
`wakilisha-mizizi` service user and group. Keep the release root-owned.
Place the unit in `/etc/systemd/system/` and create the root-owned
`/etc/wakilisha-mizizi/worker.env` with these paths.

```text
MIZIZI_RECORDING_RESEARCH_POLICY_FILE=/etc/wakilisha-mizizi/policy.json
MIZIZI_WORKER_DATABASE_FILE=/etc/wakilisha-mizizi/worker-db.json
```

Apply the reviewed migration through the normal SQL promotion process first.
It creates two restricted logins without passwords. The worker requires
neither a Supabase management token nor a service-role key. Provider
credentials remain in Admin → Settings → Integrations. Brave is stored in
Vault; Apple Music and Spotify use the shared provider settings. Anthropic is
not used by the Recording worker.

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

## Provision and rotate

Run the following on the worker server as an authorized administrator after
the migration. The command prompts privately for the project's PostgreSQL
administrator connection URL. Obtain it from the project's Connect dialog;
use the postgres login and a TLS-capable direct or session-pooler endpoint.
The URL is used only for provisioning, and is not stored in worker settings.

```bash
sudo /usr/bin/install -d -o root -g wakilisha-mizizi -m 0750 /etc/wakilisha-mizizi
sudo /usr/bin/node /opt/wakilisha-mizizi/current/scripts/registry/agents/mizizi/runtime/manage-recording-worker-logins-v1.mjs stage mizizi_worker_a
sudo /usr/bin/node /opt/wakilisha-mizizi/current/scripts/registry/agents/mizizi/runtime/manage-recording-worker-logins-v1.mjs activate mizizi_worker_a
```

For rotation, stage and activate the other login using the same commands
with `mizizi_worker_b`. Activation verifies the new login and atomically
switches the file. Existing connections finish using their original login;
new connections read the new file. After the old connections have drained,
retire the old login with `retire mizizi_worker_a`. Retirement prevents new
connections and never terminates existing sessions. If it reports
`ROLE_DRAINING_RETRY_RETIRE_LATER`, wait for the existing work to finish
before retrying retirement. Reverse the role names for the next rotation.
Keep the staged files root-only and never print their contents.

Verify policy and database access without showing credentials.

```bash
sudo -u wakilisha-mizizi env \
  MIZIZI_WORKER_DATABASE_FILE=/etc/wakilisha-mizizi/worker-db.json \
  /usr/bin/node --import /opt/wakilisha-mizizi/current/node_modules/tsx/dist/loader.mjs \
  /opt/wakilisha-mizizi/current/scripts/registry/agents/mizizi/runtime/run-recording-server-worker-v1.ts --database-health
```

Verify the policy digest with `--policy-hash` and
`MIZIZI_RECORDING_RESEARCH_POLICY_FILE` set to the approved policy path.
Set the Edge secret `MIZIZI_RECORDING_RESEARCH_POLICY_SHA256` to that
digest and deploy the updated `charts2-capture` function. Deploy the
frontend through the governed frontend process and start the service only
after the SQL and worker checks pass.

## Verification and recovery

Use the website's Recording research control for the authorized edition.
Check progress against the durable request and inspect
`journalctl -u wakilisha-mizizi-recording` for request IDs and progress.
Admin Settings shows each login's authorization and current connections.
Use `--database-health` to verify the active file's actual connection.
Do not issue repeated requests to diagnose a hold. A credential switch
does not interrupt existing work. Roll back by activating the previously
staged login while it remains enabled and authorized.
