/** Preview-only G2 product executable; NO Anthropic/Brave/provider credentials.
 * Existing narrow JIT executor admits the exact job, separately; the service
 * worker claims the exact receipt, verifies Storage originals, Registry and
 * current owner-attestation, writes an immutable zero-model pass, reads it
 * back, and completes via the existing SQL transport.
 *
 * Two phases deliberately separate admission from consumption. A failed
 * checkpoint after admission is INDETERMINATE: inspect durable DB state and
 * never blindly repeat --admit. No chart publication or canonical write.
 */
import {createHash} from "node:crypto";
import {open,lstat,readFile,access} from "node:fs/promises";
import {dirname,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {createClient} from "@supabase/supabase-js";
import pg from "pg";
import {admitExactCaseResearchJobV1} from "./run-exact-case-research-job.ts";
import {createChartOriginalStorageReaderV1,type WorkerRpc} from "./research-worker-cycle-v1.ts";
import {runG2OwnerAttestedZeroModelWorkerV1} from "./chart-owner-zero-model-worker-v1.ts";
/** Exact short-lived password login, distinct from the older permanent JIT URL.
 * Both endpoints must be previously linked/approved; TLS is mandatory in PG.
 */
export function validateG2ZeroModelJitUrlV1(dsn:string,expectedHost:string):void{
 let u:URL;
 try{u=new URL(dsn);}catch{fail("JIT_ENDPOINT_SCOPE");}
 const pooler=/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\\.pooler\\.supabase\\.com$/;
 const direct="db."+PREVIEW+".supabase.co";
 const goodHost=expectedHost===direct||pooler.test(expectedHost);
 const expectedUser=expectedHost===direct?"mizizi_executor":"mizizi_executor."+PREVIEW;
 if(!goodHost||!(u.protocol==="postgresql:"||u.protocol==="postgres:")||
   u.hostname!==expectedHost||u.port!=="5432"||u.pathname!=="/postgres"||
   decodeURIComponent(u.username)!==expectedUser||!u.password||
   u.search!==""||u.hash!=="")fail("JIT_ENDPOINT_SCOPE");
}

import type {TrustedResearchJobReceiptV1} from "./shared-job-adapter.ts";

const PREVIEW="ehkmjrjjhzyjkxdfsqdc";
const CASE="69e18345-e69b-43f8-a195-6121c013b1c4";
const WORKSPACE="70555b3d-07b6-41a2-b1b9-7d88f9a5a3ea";
const ADMISSION_SHA="176c64929132e6335890a3b3a1b839a00a952440693c73eadc80fd934976489d";
const REASON="Investigate receipt-bound chart recording identity.";
const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const hash=(s:string)=>createHash("sha256").update(s,"utf8").digest("hex");
const fail=(code:string):never=>{throw Error("MIZIZI_PREVIEW_G2_ZERO_MODEL_"+code);};
const env=(name:string):string=>{
 const v=process.env[name];
 if(!v||v.trim()!==v)fail("RUNTIME_CREDENTIAL_REQUIRED");
 return v;
};
function checkLegacyServiceKey(key:string):void{
 try{
  const chunks=key.split(".");
  if(chunks.length!==3)fail("SERVICE_KEY_SCOPE");
  const claims=JSON.parse(Buffer.from(chunks[1],"base64url").toString("utf8"));
  if(claims.role!=="service_role"||claims.ref!==PREVIEW)fail("SERVICE_KEY_SCOPE");
 }catch{fail("SERVICE_KEY_SCOPE");}
}
const clientOptions={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
function rpcFrom(client:ReturnType<typeof createClient>):WorkerRpc{
 return async(fn,args)=>{
  const r=await client.rpc(fn,args);
  return {data:r.data,error:r.error?{message:"RPC_REJECTED"}:null};
 };
}
async function assertPrivateFileLocation(path:string):Promise<void>{
 if(!path.startsWith("/")||resolve(path)!==path)fail("PRIVATE_PATH_REQUIRED");
 const parent=await lstat(dirname(path));
 if(!parent.isDirectory()||(parent.mode&0o077)!==0)fail("PRIVATE_DIRECTORY_REQUIRED");
}
async function writeOnce(path:string,value:unknown){
 await assertPrivateFileLocation(path);
 const file=await open(path,"wx",0o600);
 const bytes=JSON.stringify(value)+"\n";
 try{await file.writeFile(bytes,"utf8");await file.sync();}
 finally{await file.close();}
 return hash(bytes);
}
async function readReceipt(path:string):Promise<TrustedResearchJobReceiptV1>{
 await assertPrivateFileLocation(path);
 const stat=await lstat(path);
 if(!stat.isFile()||(stat.mode&0o077)!==0||stat.size<20||stat.size>4096)
  fail("PRIVATE_RECEIPT_REQUIRED");
 const r=JSON.parse(await readFile(path,"utf8")) as TrustedResearchJobReceiptV1;
 if(!r||r.caseId!==CASE||r.workspaceId!==WORKSPACE||
  r.resourceId!==CASE||r.caseRevision!==2||
  !UUID.test(r.jobId)||!UUID.test(r.commandReceiptId)||
  !["queued","retry_wait"].includes(r.jobStatus)||
  !["created","replayed"].includes(r.outcome))fail("EXACT_RECEIPT_REQUIRED");
 return r;
}
export async function runPreviewG2ZeroModelCommandV1(args:readonly string[]){
 if(args.length!==2||!["admit","grant","work"].includes(args[0]))fail("ARGUMENTS");
 const [mode,receiptPath]=args;
 await assertPrivateFileLocation(receiptPath);
 if(mode==="admit"){
  // Don't mint an irreversible shared job if the output path already exists.
  try{await access(receiptPath);fail("ADMISSION_CHECKPOINT_ALREADY_EXISTS");}
  catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}
  // This privileged, separately approved JIT login is *not* minted here.
  // We cannot claim a job on the service-role path or a new queue.
  const dsn=env("MIZIZI_PREVIEW_JIT_DATABASE_URL");
  validateG2ZeroModelJitUrlV1(dsn,env("MIZIZI_PREVIEW_EXECUTOR_HOST"));
  const pool=new pg.Pool({connectionString:dsn,ssl:{rejectUnauthorized:true},
   max:1,connectionTimeoutMillis:10000,query_timeout:30000,statement_timeout:30000});
  try{
   const query=async(sql:string,values:readonly unknown[])=>{
    const r=await pool.query(sql,[...values]);return {rows:r.rows,rowCount:r.rowCount};
   };
   const receipt=await admitExactCaseResearchJobV1(query,{caseId:CASE,
    workspaceId:WORKSPACE,expectedRevision:2,reason:REASON});
   if(receipt.caseId!==CASE||receipt.workspaceId!==WORKSPACE||receipt.caseRevision!==2||
    receipt.resourceId!==CASE||!UUID.test(receipt.jobId)||
    !["queued","retry_wait","running","succeeded"].includes(receipt.jobStatus))
    fail("ADMISSION_RESULT_UNTRUSTED");
   const sha=await writeOnce(receiptPath,receipt);
   return {phase:"admitted",jobId:receipt.jobId,jobStatus:receipt.jobStatus,
    receiptSha256:sha,providerCalls:0,modelCalls:0};
  }finally{await pool.end();}
 }
 const receipt=await readReceipt(receiptPath);
 // Stable exact worker identity binds the human grant and leased service call
 // without an additional checkpoint or independently generated worker token.
 const workerId="mizizi-chart:"+receipt.jobId;
 if(mode==="grant"){
  const grantPath=receiptPath+".grant.json";
  try{await access(grantPath);fail("GRANT_CHECKPOINT_ALREADY_EXISTS");}
  catch(e){if((e as NodeJS.ErrnoException).code!=="ENOENT")throw e;}
  const anonKey=env("MIZIZI_PREVIEW_ANON_KEY");
  const pieces=anonKey.split(".");
  if(pieces.length!==3)fail("ANON_KEY_SCOPE");
  try{
   const claims=JSON.parse(Buffer.from(pieces[1],"base64url").toString("utf8"));
   if(claims.role!=="anon"||claims.ref!==PREVIEW)fail("ANON_KEY_SCOPE");
  }catch{fail("ANON_KEY_SCOPE");}
  const signed=createClient("https://"+PREVIEW+".supabase.co",anonKey,clientOptions);
  try{
   const auth=await signed.auth.signInWithPassword({
    email:"admin@wakilisha.africa",password:env("MIZIZI_PREVIEW_OPERATOR_PASSWORD")});
   if(auth.error||auth.data.user?.id!=="4c7e2321-567b-4e0d-987c-38dd5917828f"||
    !auth.data.session?.access_token)fail("SIGNED_IN_OWNER_AUTH_REQUIRED");
   const validUntil=new Date(Date.now()+6*60*1000).toISOString();
   const r=await signed.rpc("admin_mizizi_grant_chart_zero_model_execution_v1",{
    p_job_id:receipt.jobId,p_case_id:CASE,p_expected_revision:2,
    p_worker_id:workerId,p_valid_until:validUntil,
    p_acknowledgement:"I authorize one exact G2 zero-model worker lease with no provider calls, no model processing and no publication."
   });
   if(r.error||!r.data||typeof r.data!=="object"||
    r.data.contract!=="mizizi.chart_zero_model_worker_grant.v1"||
    r.data.jobId!==receipt.jobId||r.data.caseId!==CASE||
    r.data.workerId!==workerId||r.data.modelProcessingAllowed!==false||
    r.data.providerCallsApproved!==false||r.data.publicationApproved!==false||
    Date.parse(String(r.data.validUntil))!==Date.parse(validUntil)||typeof r.data.grantId!=="string"||
    !UUID.test(r.data.grantId))fail("ZERO_MODEL_OWNER_GRANT_UNCONFIRMED");
   const seal=await writeOnce(grantPath,r.data);
   return {phase:"granted",jobId:receipt.jobId,workerId,grantSha256:seal,
    validUntil,providerCalls:0,modelCalls:0};
  }finally{
   await signed.auth.signOut({scope:"local"});
  }
 }
 const grant=await (async()=>{
  const file=receiptPath+".grant.json";
  await assertPrivateFileLocation(file);
  const stat=await lstat(file);
  if(!stat.isFile()||(stat.mode&0o077)!==0||stat.size>4096)fail("GRANT_CHECKPOINT_INVALID");
  return JSON.parse(await readFile(file,"utf8")) as Record<string,unknown>;
 })();
 if(grant.contract!=="mizizi.chart_zero_model_worker_grant.v1"||
  grant.jobId!==receipt.jobId||grant.caseId!==CASE||grant.workerId!==workerId||
  grant.modelProcessingAllowed!==false||grant.providerCallsApproved!==false||
  grant.publicationApproved!==false||typeof grant.validUntil!=="string"||
  Date.parse(grant.validUntil)<=Date.now()+30000)fail("CURRENT_OWNER_GRANT_REQUIRED");
 const key=env("MIZIZI_PREVIEW_SERVICE_ROLE_KEY");
 checkLegacyServiceKey(key);
 const client=createClient("https://"+PREVIEW+".supabase.co",key,clientOptions);
 const rpc=rpcFrom(client);
 const preflight=async()=>{
  const r=await rpc("mizizi_charts_candidate_input_v1",{});
  if(r.error||!r.data||typeof r.data!=="object"||Array.isArray(r.data))return false;
  const x=r.data as Record<string,unknown>;
  return x.contract==="charts2-private-freeze-preflight/v1"&&
   x.input_sha256===ADMISSION_SHA&&x.can_publish===false;
 };
 const result=await runG2OwnerAttestedZeroModelWorkerV1({rpc,workerId,
  chartScope:{jobId:receipt.jobId,caseId:CASE,workspaceId:WORKSPACE,
   expectedRevision:2,preflight,
   readOriginal:createChartOriginalStorageReaderV1(client.storage),
   registryClient:client,ownerAttestationReadback:true}});
 const checkpoint=await writeOnce(receiptPath+".worker.json",result);
 if(result.claimed!==1||result.succeeded!==1||result.failed!==0||
  result.continued!==0)fail("NO_COMPLETED_DURABLE_PASS");
 return {phase:"worker_complete",jobId:receipt.jobId,
  cycle:result,checkpointSha256:checkpoint,providerCalls:0,modelCalls:0};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 runPreviewG2ZeroModelCommandV1(process.argv.slice(2))
  .then(receipt=>console.log("MIZIZI_PREVIEW_G2_ZERO_MODEL="+JSON.stringify(receipt)))
  .catch(error=>{
   const msg=String(error?.message??"");
   console.error(/^MIZIZI_[A-Z0-9_]+$/.test(msg)?msg:"MIZIZI_PREVIEW_G2_ZERO_MODEL_UNCONFIRMED");
   process.exitCode=1;
  });
}
