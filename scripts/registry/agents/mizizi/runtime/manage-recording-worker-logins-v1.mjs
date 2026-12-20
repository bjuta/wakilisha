// Root-only, interactive provisioning. Run on the worker host after the SQL
// migration. The admin connection is used only for provisioning and retirement.
import { randomBytes,createHash,createHmac,pbkdf2Sync } from "node:crypto";
import { constants } from "node:fs";
import { open,rename,chmod,chown,unlink } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import pg from "pg";

const REF="pgzizndxdyhqmtyywjmt", DIR="/etc/wakilisha-mizizi";
const roles=["mizizi_worker_a","mizizi_worker_b"];
const active=DIR+"/worker-db.json";
function fail(code){throw new Error(code);}
function hidden(prompt){
  if(!process.stdin.isTTY||!process.stderr.isTTY)fail("INTERACTIVE_TTY_REQUIRED");
  return new Promise((resolve,reject)=>{
    const input=process.stdin; let value="";
    process.stderr.write(prompt); input.setRawMode(true); input.resume(); input.setEncoding("utf8");
    const done=()=>{input.removeListener("data",on);input.setRawMode(false);input.pause();process.stderr.write("\n");};
    const on=chunk=>{for(const ch of chunk){
      if(ch==="\u0003"){done();reject(new Error("CANCELLED"));return;}
      if(ch==="\r"||ch==="\n"){done();resolve(value);return;}
      if(ch==="\u007f"||ch==="\b")value=value.slice(0,-1);
      else if(ch>=" "&&value.length<4096)value+=ch;
    }};
    input.on("data",on);
  });
}
function target(raw,role){
  let u;try{u=new URL(raw);}catch{fail("INVALID_ADMIN_URL");}
  const user=decodeURIComponent(u.username);
  const direct=u.hostname===`db.${REF}.supabase.co`&&user==="postgres";
  const pooled=/^aws-[a-z0-9-]+\.pooler\.supabase\.com$/.test(u.hostname)&&user===`postgres.${REF}`;
  if(!["postgres:","postgresql:"].includes(u.protocol)||(!direct&&!pooled)||!u.password||
    u.pathname!=="/postgres"||u.hash||(u.port&&u.port!=="5432")||
    [...u.searchParams].some(([k,v])=>k!=="sslmode"||!["require","verify-full"].includes(v)))
    fail("ADMIN_TARGET_DENIED");
  u.search="";
  const admin=u.toString();
  if(!role)return admin;
  return {admin,worker:(password)=>{const v=new URL(admin);
    v.username=pooled?`${role}.${REF}`:role;v.password=password;return v.toString();}};
}
function scram(password){
  const salt=randomBytes(16),iterations=32768;
  const salted=pbkdf2Sync(password,salt,iterations,32,"sha256");
  const client=createHmac("sha256",salted).update("Client Key").digest();
  const stored=createHash("sha256").update(client).digest("base64");
  const server=createHmac("sha256",salted).update("Server Key").digest("base64");
  return `SCRAM-SHA-256$${iterations}:${salt.toString("base64")}$${stored}:${server}`;
}
async function connect(url){
  const c=new pg.Client({connectionString:url,ssl:{rejectUnauthorized:true},connectionTimeoutMillis:15000,
    application_name:"mizizi-worker-credential-provisioning"});
  try{await c.connect();return c;}catch{await c.end().catch(()=>{});fail("DATABASE_CONNECTION_FAILED");}
}
async function read(path,optional=false){
  let f;try{f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW);}
  catch(e){if(optional&&e.code==="ENOENT")return null;fail("CONFIG_READ_FAILED");}
  try{const s=await f.stat();if(!s.isFile()||s.uid!==0||(s.mode&0o027)||s.size>8192)fail("UNSAFE_CONFIG");
    const c=JSON.parse(await f.readFile("utf8"));if(!roles.includes(c.role)||typeof c.url!=="string")fail("INVALID_CONFIG");
    return c;
  }finally{await f.close();}
}
async function write(path,data,mode){
  const tmp=path+"."+randomBytes(12).toString("hex");
  const gid=Number(execFileSync("id",["-g","wakilisha-mizizi"],{encoding:"utf8"}).trim());
  const f=await open(tmp,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL,0o600);
  try{await f.writeFile(JSON.stringify(data)+"\n");await f.sync();}finally{await f.close();}
  try{await chown(tmp,0,gid);await chmod(tmp,mode);await rename(tmp,path);}
  catch{await unlink(tmp).catch(()=>{});fail("CONFIG_WRITE_FAILED");}
}
async function verify(c){
  const db=await connect(c.url);
  try{const r=await db.query("select session_user::text role, mizizi_private.is_recording_worker_login_v1() authorized");
    if(r.rows[0]?.role!==c.role||r.rows[0]?.authorized!==true)fail("WORKER_AUTHORIZATION_FAILED");
  }finally{await db.end();}
}
async function main(){
  if(process.getuid?.()!==0)fail("ROOT_REQUIRED");
  const [action,role]=process.argv.slice(2);
  if(!["stage","activate","retire"].includes(action)||!roles.includes(role))fail("USAGE");
  const current=await read(active,true),stage=DIR+"/worker-db-"+role+".json";
  if(action==="activate"){
    const c=await read(stage);if(c.role!==role)fail("ROLE_MISMATCH");
    await verify(c);await write(active,c,0o640);
    console.log("WORKER_CREDENTIAL_ACTIVE="+role);return;
  }
  if(current?.role===role)fail("ACTIVE_ROLE_PROTECTED");
  if(action==="retire"&&!current)fail("ACTIVE_CONFIG_REQUIRED");
  const urls=target(await hidden("Supabase postgres admin connection URL (hidden): "),role);
  const db=await connect(urls.admin);
  try{
    if(action==="stage"){
      const password=randomBytes(32).toString("hex"),verifier=scram(password);
      await db.query("begin");
      try{
        const info=await db.query("select rolname,rolsuper,rolcreaterole,rolcreatedb,rolbypassrls,rolinherit from pg_roles where rolname=$1",[role]);
        const r=info.rows[0];if(!r||r.rolsuper||r.rolcreaterole||r.rolcreatedb||r.rolbypassrls||r.rolinherit)fail("UNSAFE_ROLE");
        const sessions=await db.query("select count(*)::int n from pg_stat_activity where usename=$1",[role]);
        if(sessions.rows[0].n!==0)fail("ROLE_IN_USE");
        const ddl=await db.query("select format('alter role %I login password %L',$1::text,$2::text) sql",[role,verifier]);
        await db.query(ddl.rows[0].sql);
        const binding=await db.query("update platform_private.system_actor_executor_bindings set status='active',updated_at=now() where actor_key='mizizi' and executor_kind='database_role' and executor_key=$1 returning executor_key",[role]);
        if(binding.rowCount!==1)fail("BINDING_MISSING");
        await db.query("commit");
      }catch{await db.query("rollback").catch(()=>{});fail("ROLE_PROVISION_FAILED");}
      const c={role,url:urls.worker(password)};
      // Retain the new credential securely even if the pooler has not refreshed yet.
      await write(stage,c,0o600);
      await verify(c);
      console.log("WORKER_CREDENTIAL_STAGED="+role);return;
    }
    // NOLOGIN prevents new sessions. Existing sessions are never terminated.
    await db.query(role==="mizizi_worker_a"?"alter role mizizi_worker_a nologin":"alter role mizizi_worker_b nologin");
    const sessions=await db.query("select count(*)::int n from pg_stat_activity where usename=$1",[role]);
    if(sessions.rows[0].n!==0)fail("ROLE_DRAINING_RETRY_RETIRE_LATER");
    await db.query("update platform_private.system_actor_executor_bindings set status='disabled',updated_at=now() where actor_key='mizizi' and executor_kind='database_role' and executor_key=$1",[role]);
    await unlink(stage).catch(()=>{});
    console.log("WORKER_CREDENTIAL_RETIRED="+role);
  }finally{await db.end();}
}
main().catch(e=>{console.error("STOP: "+(/^[A-Z_]+$/.test(e?.message??"")?e.message:"PROVISIONING_FAILED"));process.exitCode=1;});
