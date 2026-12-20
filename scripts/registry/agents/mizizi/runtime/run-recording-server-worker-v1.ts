/** Lightsail worker. No GitHub credentials or Actions runtime is required. */
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { parsePolicy, sha, obj } from "./recording-research-sources-v1";
import { runRecordingAdminDispatch } from "./run-recording-admin-dispatch-v1";
import { pollRecordingRequests } from "./recording-server-poll-v1";
import { loadRecordingProviderCredentials, applyRecordingProviderCredentials } from "./recording-provider-credentials-v1";

const origin = "https://pgzizndxdyhqmtyywjmt.supabase.co";
const env = process.env;
const stop = new AbortController();
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => stop.abort());
}
const sleep = async () => {
  try {
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(resolve, 60_000);
      stop.signal.addEventListener("abort", () => { clearTimeout(timer); reject(); }, {once:true});
    });
  } catch { /* shutdown */ }
};

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--policy-hash") {
    if (!env.MIZIZI_RECORDING_RESEARCH_POLICY_FILE) throw new Error("MIZIZI_SERVER_POLICY_REQUIRED");
    const policy = parsePolicy(JSON.parse(await readFile(env.MIZIZI_RECORDING_RESEARCH_POLICY_FILE, "utf8")));
    if (policy.webMode !== "brave_v1") throw new Error("MIZIZI_SERVER_BRAVE_POLICY_REQUIRED");
    console.log(sha(policy));
    return;
  }
  if (args.length) throw new Error("MIZIZI_SERVER_ARGUMENTS_INVALID");
  if (env.CI || env.GITHUB_ACTIONS || !env.MIZIZI_RECORDING_RESEARCH_POLICY_FILE ||
      !env.MIZIZI_WORKER_SERVICE_ROLE_KEY || !env.SUPABASE_ACCESS_TOKEN ||
      env.npm_config_offline !== "true")
    throw new Error("MIZIZI_SERVER_AUTHORITY_REQUIRED");
  const cli = resolve("node_modules/.bin/supabase");
  if (execFileSync(cli, ["--version"], {encoding:"utf8"}).trim() !== "2.108.0")
    throw new Error("MIZIZI_SERVER_PINNED_CLI_REQUIRED");
  const raw = await readFile(env.MIZIZI_RECORDING_RESEARCH_POLICY_FILE, "utf8");
  const policy = parsePolicy(JSON.parse(raw));
  if (policy.webMode !== "brave_v1" || env.MIZIZI_RESEARCH_RETAINED_ONLY === "1")
    throw new Error("MIZIZI_SERVER_BRAVE_POLICY_REQUIRED");
  const service = env.MIZIZI_WORKER_SERVICE_ROLE_KEY;
  const policyHash = sha(policy);
  const retryAfter = new Map<string, number>();
  const list = async (excluded: string[]) => {
    const response = await fetch(origin + "/rest/v1/rpc/admin_mizizi_recording_dispatch_v1", {
      method:"POST", redirect:"error", signal:AbortSignal.timeout(15000),
      headers:{Authorization:"Bearer " + service, apikey:service, "Content-Type":"application/json"},
      body:JSON.stringify({p_actor:null,p_session:null,p_action:"server_list",
        p_edition:null,p_ranking:null,p_policy:policyHash,p_ack:JSON.stringify(excluded)})
    });
    if (!response.ok) throw new Error("MIZIZI_SERVER_LIST_UNAVAILABLE");
    return obj(await response.json()).requestIds;
  };
  while (!stop.signal.aborted) {
    try {
      const status = await pollRecordingRequests({list, retryAfter,
        onHeld:(id,code) => console.error("MIZIZI_SERVER_REQUEST_HELD=" + id + " " + code),
        run:async id => {
          if (stop.signal.aborted) throw new Error("MIZIZI_SERVER_STOPPING");
          const credentials = await loadRecordingProviderCredentials(origin, service);
          const workerEnv = {...applyRecordingProviderCredentials(env, credentials), MIZIZI_RECORDING_RESEARCH_POLICY_JSON:raw};
          await runRecordingAdminDispatch(id, workerEnv, () => stop.signal.aborted);
        }});
      if (status !== "idle") console.log("MIZIZI_SERVER_POLL=" + status);
    } catch (error) {
      if (error instanceof Error && error.message === "MIZIZI_JIT_RESTORE_UNCONFIRMED") throw error;
      console.error("MIZIZI_SERVER_POLL=unavailable");
    }
    if (!stop.signal.aborted) await sleep();
  }
}
main().catch((error:unknown) => {
  console.error(error instanceof Error && error.message === "MIZIZI_JIT_RESTORE_UNCONFIRMED"
    ? error.message : "MIZIZI_SERVER_STARTUP_HELD");
  process.exitCode = 78;
});
