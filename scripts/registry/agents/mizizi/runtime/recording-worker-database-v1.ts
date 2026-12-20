import { constants } from "node:fs";
import { open } from "node:fs/promises";
import pg from "pg";
import type { WorkerRpc } from "./research-worker-cycle-v1";

export const RECORDING_WORKER_ROLES = ["mizizi_worker_a","mizizi_worker_b"] as const;
export type RecordingWorkerRole = typeof RECORDING_WORKER_ROLES[number];
const REF = "pgzizndxdyhqmtyywjmt";

export function parseRecordingWorkerDatabase(raw: string) {
  let config: {role?:unknown;url?:unknown};
  try { config=JSON.parse(raw); } catch { throw new Error("MIZIZI_WORKER_DATABASE_CONFIG_INVALID"); }
  if (!config || !RECORDING_WORKER_ROLES.includes(config.role as RecordingWorkerRole) ||
      typeof config.url!=="string") throw new Error("MIZIZI_WORKER_DATABASE_CONFIG_INVALID");
  let url: URL;
  try { url=new URL(config.url); } catch { throw new Error("MIZIZI_WORKER_DATABASE_CONFIG_INVALID"); }
  const role=config.role as RecordingWorkerRole;
  const user=decodeURIComponent(url.username);
  const direct=url.hostname===`db.${REF}.supabase.co` && user===role;
  const pooled=/^aws-[a-z0-9-]+\.pooler\.supabase\.com$/.test(url.hostname) && user===`${role}.${REF}`;
  if (!["postgres:","postgresql:"].includes(url.protocol) || (!direct&&!pooled) ||
      !url.password || url.pathname!=="/postgres" || url.hash ||
      (url.port && url.port!=="5432") ||
      [...url.searchParams].some(([k,v])=>k!=="sslmode"||!["require","verify-full"].includes(v)))
    throw new Error("MIZIZI_WORKER_DATABASE_TARGET_DENIED");
  url.search="";
  return {role,url:url.toString()};
}

export async function openRecordingWorkerDatabase(env:NodeJS.ProcessEnv) {
  const path=env.MIZIZI_WORKER_DATABASE_FILE;
  if (path!=="/etc/wakilisha-mizizi/worker-db.json")
    throw new Error("MIZIZI_WORKER_DATABASE_CONFIG_REQUIRED");
  let file;
  try {
    file=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);
    const stat=await file.stat();
    if (!stat.isFile() || stat.uid!==0 || (stat.mode & 0o027)!==0 || stat.size>8192)
      throw new Error();
    const config=parseRecordingWorkerDatabase(await file.readFile("utf8"));
    const pool=new pg.Pool({connectionString:config.url,ssl:{rejectUnauthorized:true},max:1,
      connectionTimeoutMillis:15000,query_timeout:30000,statement_timeout:30000,
      application_name:"wakilisha-mizizi-recording"});
    try {
      const client=await pool.connect();
      try {
        const identity=await client.query("select session_user::text as role,current_database() as db");
        if (identity.rows[0]?.role!==config.role || identity.rows[0]?.db!=="postgres") throw new Error();
        return {client,role:config.role,close:async()=>{client.release();await pool.end();}};
      } catch { client.release(true); throw new Error(); }
    } catch { await pool.end().catch(()=>{}); throw new Error("MIZIZI_WORKER_DATABASE_UNAVAILABLE"); }
  } catch { throw new Error("MIZIZI_WORKER_DATABASE_UNAVAILABLE"); }
  finally { await file?.close(); }
}

export async function recordingDatabaseRpc(
  client: {query:(sql:string,values:unknown[])=>Promise<{rows:Record<string,unknown>[],rowCount:number|null}>},
  fn:string,args:Record<string,unknown>,
) {
  // Fixed SQL only. Never interpolate a function name or caller-supplied SQL.
  const a=args;
  let sql:string, values:unknown[], rows=false;
  switch(fn) {
    case "admin_mizizi_recording_dispatch_v1":
      if(a.p_action!=="server_list") throw new Error("MIZIZI_WORKER_RPC_DENIED");
      sql="select public.admin_mizizi_recording_dispatch_v1($1::uuid,$2::uuid,$3::text,$4::text,$5::text,$6::text,$7::text) as result";
      values=[a.p_actor,a.p_session,a.p_action,a.p_edition,a.p_ranking,a.p_policy,a.p_ack]; break;
    case "mizizi_claim_recording_research_jobs_v1":
      sql="select * from public.mizizi_claim_recording_research_jobs_v1($1::uuid[],$2::text,$3::int,$4::int)";
      values=[a.p_job_ids,a.p_worker_id,a.p_limit,a.p_lease_seconds]; rows=true; break;
    case "mizizi_recover_recording_research_jobs_v1":
      sql="select public.mizizi_recover_recording_research_jobs_v1($1::uuid[],$2::int,$3::int) as result";
      values=[a.p_job_ids,a.p_limit,a.p_retry_delay_seconds]; break;
    case "mizizi_complete_recording_research_job_v1":
      sql="select public.mizizi_complete_recording_research_job_v1($1::uuid,$2::text,$3::jsonb) as result";
      values=[a.p_job_id,a.p_worker_id,JSON.stringify(a.p_result)]; break;
    case "mizizi_fail_case_research_job_v1":
      sql="select public.mizizi_fail_case_research_job_v1($1::uuid,$2::text,$3::text,$4::boolean,$5::int) as result";
      values=[a.p_job_id,a.p_worker_id,a.p_error,a.p_retryable,a.p_retry_delay_seconds]; break;
    default: throw new Error("MIZIZI_WORKER_RPC_DENIED");
  }
  try {
    const result=await client.query(sql,values);
    if(rows) return {data:result.rows,error:null};
    if(result.rows.length!==1) throw new Error();
    return {data:result.rows[0].result,error:null};
  } catch { return {data:null,error:{message:"MIZIZI_WORKER_DATABASE_RPC_FAILED"}}; }
}
