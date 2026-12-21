/** Explicit, bounded private acquisition. Never starts the worker or writes Registry. */
import { open, readFile, constants } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { openRecordingWorkerDatabase } from "./recording-worker-database-v1";
import { recordingProviderCredentials, applyRecordingProviderCredentials } from "./recording-provider-credentials-v1";
import { parsePolicy, sha } from "./recording-research-sources-v1";
import { acquireRecordingDiscographyV1, appleDiscographyFetcherV1 } from "./recording-discography-acquisition-v1";

async function main() {
  const args=process.argv.slice(2);
  if (args.length!==2 || args[0]!=="--output" || !isAbsolute(args[1]) ||
      process.env.CI || process.env.GITHUB_ACTIONS)
    throw new Error("MIZIZI_DISCOGRAPHY_ARGUMENTS_DENIED");
  const policyFile=process.env.MIZIZI_RECORDING_RESEARCH_POLICY_FILE;
  if (!policyFile) throw new Error("MIZIZI_DISCOGRAPHY_POLICY_REQUIRED");
  const policy=parsePolicy(JSON.parse(await readFile(policyFile,"utf8")));
  if (sha(policy)!=="9ca4015af2d5b5e5e9031ede676cd21262f0733ec258d082898c49889f4a3011" ||
      !policy.sources.apple_music) throw new Error("MIZIZI_DISCOGRAPHY_POLICY_DENIED");
  const db=await openRecordingWorkerDatabase(process.env);
  try {
    await db.client.query("set statement_timeout = 120000");
    const query={text:"select mizizi_private.read_recording_discography_cohort_v1() as result",query_timeout:150000};
    const cohort=await db.client.query(query);
    const cred=await db.client.query("select mizizi_private.read_recording_worker_credentials_v1() as result");
    const env=applyRecordingProviderCredentials(process.env,recordingProviderCredentials({credentials:cred.rows[0]?.result}));
    // Exclusive creation prevents accidental repeat acquisition over an existing receipt.
    const out=await open(args[1],constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
    try {
      const report=await acquireRecordingDiscographyV1(cohort.rows[0]?.result,{
        fetchAlbum:appleDiscographyFetcherV1(env),request:fetch,now:()=>new Date().toISOString(),
      });
      await out.writeFile(JSON.stringify(report,null,2)+"\n","utf8");
      console.log("MIZIZI_DISCOGRAPHY_ACQUISITION=PASS albums="+report.distinctAlbums+
        " requests="+report.networkRequests+" canonical_writes=0");
    } finally {await out.close();}
  } finally {await db.close();}
}

main().catch(()=>{console.error("MIZIZI_DISCOGRAPHY_ACQUISITION=FAILED");process.exitCode=1;});
