/** Explicit private evidence capture. No Registry mutations or service changes. */
import { open, constants } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { openRecordingWorkerDatabase } from "./recording-worker-database-v1";
import { recordingProviderCredentials, applyRecordingProviderCredentials } from "./recording-provider-credentials-v1";
import { parsePolicy, sha } from "./recording-research-sources-v1";
import { appleDiscographyFetcherV1 } from "./recording-discography-acquisition-v1";
import { retainRecordingDiscographyEvidenceV1 } from "./recording-discography-evidence-v1";

async function main() {
  const [input,output,...rest]=process.argv.slice(2);
  if (!input || !output || rest.length || !isAbsolute(input) || !isAbsolute(output) ||
      input===output || process.env.CI || process.env.GITHUB_ACTIONS)
    throw new Error("MIZIZI_EVIDENCE_ARGUMENTS_DENIED");
  const policyFile=process.env.MIZIZI_RECORDING_RESEARCH_POLICY_FILE;
  if (!policyFile) throw new Error("MIZIZI_EVIDENCE_POLICY_REQUIRED");
  const { readFile }=await import("node:fs/promises");
  const policy=parsePolicy(JSON.parse(await readFile(policyFile,"utf8")));
  if (sha(policy)!=="9ca4015af2d5b5e5e9031ede676cd21262f0733ec258d082898c49889f4a3011" || !policy.sources.apple_music)
    throw new Error("MIZIZI_EVIDENCE_POLICY_DENIED");
  const file=await open(input,constants.O_RDONLY|constants.O_NOFOLLOW);
  let prior:unknown;
  try {
    const stat=await file.stat();
    if (!stat.isFile() || stat.size>2*1024*1024) throw new Error("MIZIZI_EVIDENCE_INPUT_INVALID");
    prior=JSON.parse(await file.readFile("utf8"));
  } finally {await file.close();}
  const db=await openRecordingWorkerDatabase(process.env);
  try {
    await db.client.query("set statement_timeout = 120000");
    const query={text:"select mizizi_private.read_recording_discography_cohort_v1() as result",query_timeout:150000};
    const cohort=await db.client.query(query);
    const cred=await db.client.query("select mizizi_private.read_recording_worker_credentials_v1() as result");
    const env=applyRecordingProviderCredentials(process.env,recordingProviderCredentials({credentials:cred.rows[0]?.result}));
    const evidence=await retainRecordingDiscographyEvidenceV1(prior,cohort.rows[0]?.result,appleDiscographyFetcherV1(env),fetch,()=>new Date().toISOString());
    const out=await open(output,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);
    try {await out.writeFile(JSON.stringify(evidence,null,2)+"\n","utf8");} finally {await out.close();}
    console.log("MIZIZI_EVIDENCE=PASS candidates="+evidence.results.length+" albums="+evidence.albums.length+" canonical_writes=0");
  } finally {await db.close();}
}
main().catch(()=>{console.error("MIZIZI_EVIDENCE=HOLD");process.exitCode=1;});
