/** Lightsail worker. No GitHub credentials or Actions runtime is required. */
import { readFile } from "node:fs/promises";
import { parsePolicy, sha, obj } from "./recording-research-sources-v1";
import { runRecordingGrantDispatchV1 } from "./run-recording-grant-dispatch-v1";
import { runRecordingAdminDispatch } from "./run-recording-admin-dispatch-v1";
import { pollRecordingRequests } from "./recording-server-poll-v1";
import { recordingProviderCredentials, applyRecordingProviderCredentials } from "./recording-provider-credentials-v1";
import { openRecordingWorkerDatabase, recordingDatabaseRpc } from "./recording-worker-database-v1";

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
  if (args.length===1 && args[0]==="--database-health") {
    const session=await openRecordingWorkerDatabase(env);
    try {
      const result=await session.client.query("select mizizi_private.is_recording_worker_login_v1() as authorized");
      if(result.rows[0]?.authorized!==true) throw new Error("MIZIZI_WORKER_DATABASE_DENIED");
      console.log("MIZIZI_WORKER_DATABASE=PASS role="+session.role);
    } finally {await session.close();}
    return;
  }
  if (args.length) throw new Error("MIZIZI_SERVER_ARGUMENTS_INVALID");
  if (env.CI || env.GITHUB_ACTIONS || !env.MIZIZI_RECORDING_RESEARCH_POLICY_FILE ||
      !env.MIZIZI_WORKER_DATABASE_FILE)
    throw new Error("MIZIZI_SERVER_AUTHORITY_REQUIRED");
  const raw = await readFile(env.MIZIZI_RECORDING_RESEARCH_POLICY_FILE, "utf8");
  const policy = parsePolicy(JSON.parse(raw));
 if(!policy.isrcEvidenceRules)throw new Error("MIZIZI_ISRC_SOURCE_CLASSES_REQUIRED");
  if (policy.webMode !== "brave_v1" || env.MIZIZI_RESEARCH_RETAINED_ONLY === "1")
    throw new Error("MIZIZI_SERVER_BRAVE_POLICY_REQUIRED");
  const policyHash = sha(policy);
  const retryAfter = new Map<string,number>();
  const grantRetryAfter = new Map<string,number>();
  const listGrants=async(excluded:string[])=>{
    const session=await openRecordingWorkerDatabase(env);
    try {
      await session.client.query("select mizizi_private.retire_inactive_recording_grant_jobs_v1()");
      const r=await session.client.query("select mizizi_private.list_recording_research_grant_requests_v1($1::uuid[]) as id",[excluded]);
      return r.rows.map(x=>x.id);
    } finally {await session.close();}
  };
  const grantRun=async(id:string)=>{
    if(stop.signal.aborted) throw new Error("MIZIZI_SERVER_STOPPING");
    const session=await openRecordingWorkerDatabase(env);
    let credentials:Record<string,string>;
    try{
      const r=await session.client.query("select mizizi_private.read_recording_worker_credentials_v1() as result");
      credentials=recordingProviderCredentials({credentials:r.rows[0]?.result});
    }finally{await session.close();}
    await runRecordingGrantDispatchV1(id,{...applyRecordingProviderCredentials(env,credentials),
      MIZIZI_RECORDING_RESEARCH_POLICY_JSON:raw},()=>stop.signal.aborted);
  };
  const list = async (excluded: string[]) => {
    const session=await openRecordingWorkerDatabase(env);
    try {
      const result=await recordingDatabaseRpc(session.client,"admin_mizizi_recording_dispatch_v1",{
        p_actor:null,p_session:null,p_action:"server_list",p_edition:null,p_ranking:null,
        p_policy:policyHash,p_ack:JSON.stringify(excluded)});
      if(result.error) throw new Error("MIZIZI_SERVER_LIST_UNAVAILABLE");
      return obj(result.data).requestIds;
    } finally {await session.close();}
  };
  while (!stop.signal.aborted) {
    try {
      await pollRecordingRequests({list:listGrants,run:grantRun,retryAfter:grantRetryAfter,
        onHeld:(id,code)=>console.error("MIZIZI_GRANT_HELD="+id+" "+code)});
      const status = await pollRecordingRequests({list, retryAfter,
        onHeld:(id,code) => console.error("MIZIZI_SERVER_REQUEST_HELD=" + id + " " + code),
        run:async id => {
          if (stop.signal.aborted) throw new Error("MIZIZI_SERVER_STOPPING");
          const session=await openRecordingWorkerDatabase(env);
          let credentials:Record<string,string>;
          try {
            const result=await session.client.query("select mizizi_private.read_recording_worker_credentials_v1() as result");
            credentials=recordingProviderCredentials({credentials:result.rows[0]?.result});
          } finally {await session.close();}
          const workerEnv = {...applyRecordingProviderCredentials(env, credentials), MIZIZI_RECORDING_RESEARCH_POLICY_JSON:raw};
          await runRecordingAdminDispatch(id, workerEnv, () => stop.signal.aborted);
        }});
      if (status !== "idle") console.log("MIZIZI_SERVER_POLL=" + status);
    } catch (error) {
      console.error("MIZIZI_SERVER_POLL=unavailable");
    }
    if (!stop.signal.aborted) await sleep();
  }
}
main().catch((error:unknown) => {
  console.error(error instanceof Error && /^MIZIZI_[A-Z0-9_]+$/.test(error.message)
    ? error.message : "MIZIZI_SERVER_STARTUP_HELD");
  process.exitCode = 78;
});


