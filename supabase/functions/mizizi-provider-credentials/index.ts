import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import postgres from "npm:postgres@3.4.5";
import {
  MIZIZI_VAULT_CREDENTIALS, MIZIZI_SHARED_CREDENTIALS, MIZIZI_CREDENTIALS, MIZIZI_PROVIDER_SETTINGS,
  isMiziziCredential, isSharedMiziziCredential, validMiziziCredentialValue,
} from "../_shared/mizizi-provider-credentials.ts";

const origins = new Set(["https://wakilisha.africa", "https://www.wakilisha.africa",
  "https://staging.wakilisha.africa", "http://localhost:5173", "http://localhost:4173"]);
const url = Deno.env.get("SUPABASE_URL")!;
const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const dbUrl = Deno.env.get("SUPABASE_DB_URL")!;

async function sameSecret(a: string, b: string): Promise<boolean> {
  if (!a || !b) return false;
  const enc = new TextEncoder();
  const [x,y] = await Promise.all([a,b].map(s => crypto.subtle.digest("SHA-256",enc.encode(s))));
  const u = new Uint8Array(x), v = new Uint8Array(y);
  let diff = 0;
  for (let i=0;i<u.length;i++) diff |= u[i] ^ v[i];
  return diff === 0;
}

Deno.serve(async req => {
  const origin = req.headers.get("origin") ?? "";
  const cors: Record<string,string> = {
    "Vary":"Origin", "Access-Control-Allow-Methods":"POST, OPTIONS",
    "Access-Control-Allow-Headers":"authorization, apikey, content-type, x-client-info",
    ...(origins.has(origin) ? {"Access-Control-Allow-Origin":origin} : {}),
    "Cache-Control":"no-store",
  };
  const reply = (status:number, data:unknown) => new Response(JSON.stringify(data), {
    status, headers:{...cors,"Content-Type":"application/json"},
  });
  if (req.method === "OPTIONS") return new Response(null,{status:204,headers:cors});
  if (req.method !== "POST") return reply(405,{error:"Method not allowed"});
  if (origin && !origins.has(origin)) return reply(403,{error:"Origin denied"});
  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return reply(401,{error:"Authentication required"});
  const token = auth.slice(7);
  if (Number(req.headers.get("content-length") ?? "0") > 20000)
    return reply(413,{error:"Request too large"});
  let body: Record<string,unknown>;
  try {
    const raw = await req.text();
    if (raw.length > 20000) return reply(413,{error:"Request too large"});
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    body = parsed;
  } catch { return reply(400,{error:"Invalid request"}); }

  const runtime = body.action === "runtime";
  let actor: string | null = null;
  if (runtime) {
    // Only the server's project service credential can request values.
    if (!await sameSecret(token,service)) return reply(403,{error:"Permission denied"});
  } else {
    if (!["status","save","clear"].includes(String(body.action))) return reply(400,{error:"Invalid action"});
    const userClient = createClient(url,service,{
      auth:{persistSession:false,autoRefreshToken:false},
      global:{headers:{Authorization:"Bearer "+token}},
    });
    const {data:{user},error} = await userClient.auth.getUser(token);
    if (error || !user) return reply(401,{error:"Invalid session"});
    const cap = await userClient.rpc("current_user_has_capability",{required_capability:"manage_settings"});
    if (cap.error || cap.data !== true) return reply(403,{error:"Manage settings permission required"});
    actor = user.id;
    if (body.action !== "status" && !isMiziziCredential(body.key))
      return reply(400,{error:"Unknown credential"});
    if (body.action === "save" && !validMiziziCredentialValue(body.value))
      return reply(400,{error:"Invalid credential value"});
  }
  if (!dbUrl) return reply(503,{error:"Credential storage unavailable"});
  const sql = postgres(dbUrl,{max:1,prepare:false,ssl:"require",connect_timeout:10,idle_timeout:5});
  try {
    if (runtime) {
      const vaultNames = [MIZIZI_VAULT_CREDENTIALS.MIZIZI_BRAVE_SEARCH_API_KEY];
      const rows = await sql`select name, decrypted_secret from vault.decrypted_secrets where name in ${sql(vaultNames)}`;
      const result: Record<string,string> = {};
      const brave = rows.find(r => r.name === MIZIZI_VAULT_CREDENTIALS.MIZIZI_BRAVE_SEARCH_API_KEY);
      if (brave?.decrypted_secret) result.MIZIZI_BRAVE_SEARCH_API_KEY = String(brave.decrypted_secret);
      const legacyNames = Object.values(MIZIZI_SHARED_CREDENTIALS).filter(name=>name!=="anthropic_api_key");
      const shared = await sql`select setting_key, setting_value from public.admin_settings_secrets
        where setting_key in ${sql(legacyNames)}`;
      for (const [key,name] of Object.entries(MIZIZI_SHARED_CREDENTIALS)) {
        if (name === "anthropic_api_key") continue;
        const row = shared.find(r => r.setting_key === name);
        if (row?.setting_value) result[key] = String(row.setting_value);
      }
      return reply(200,{credentials:result});
    }
    if (body.action === "status") {
      const rows = await sql`select name, updated_at from vault.secrets
        where name in ${sql(Object.values(MIZIZI_VAULT_CREDENTIALS))}`;
      const shared = await sql`select setting_key, updated_at from public.admin_settings_secrets
        where setting_key in ${sql(Object.values(MIZIZI_SHARED_CREDENTIALS))}`;
      const status: Record<string,unknown> = {};
      for (const [key,name] of Object.entries(MIZIZI_VAULT_CREDENTIALS)) {
        const row = rows.find(r=>r.name===name);
        status[key]={configured:!!row,updatedAt:row?.updated_at??null};
      }
      for (const [key,name] of Object.entries(MIZIZI_SHARED_CREDENTIALS)) {
        const row = shared.find(r=>r.setting_key===name);
        status[key]={configured:!!row,updatedAt:row?.updated_at??null};
      }
      const workerLogins = await sql`select r.rolname as role, r.rolcanlogin as login_enabled,
          coalesce(b.status='active',false) as authorized,
          (select count(*)::int from pg_catalog.pg_stat_activity a where a.usename=r.rolname) as connections
        from pg_catalog.pg_roles r left join platform_private.system_actor_executor_bindings b
          on b.actor_key='mizizi' and b.executor_kind='database_role' and b.executor_key=r.rolname
        where r.rolname in ('mizizi_worker_a','mizizi_worker_b') order by r.rolname`;
      return reply(200,{status,providers:MIZIZI_PROVIDER_SETTINGS,workerLogins});
    }
    if (!isMiziziCredential(body.key)) return reply(400,{error:"Unknown credential"});
    const key = body.key;
    const name = MIZIZI_CREDENTIALS[key];
    await sql.begin(async tx => {
      await tx`select pg_advisory_xact_lock(hashtext(${name}))`;
      if (isSharedMiziziCredential(key)) {
        // Reuse the existing provider settings authority used by other products.
        if (body.action === "clear") {
          await tx`delete from public.admin_settings_secrets where setting_key = ${name}`;
        } else {
          await tx`insert into public.admin_settings_secrets(setting_key,setting_value,updated_by,updated_at,metadata)
            values(${name},${(body.value as string).trim()},${actor},now(),
              ${JSON.stringify({provider:key==="ANTHROPIC_API_KEY"?"anthropic":key.startsWith("APPLE_")?"apple_music":key==="YOUTUBE_API_KEY"?"youtube":"spotify",env_var:key})}::jsonb)
            on conflict(setting_key) do update set setting_value=excluded.setting_value,
              updated_by=excluded.updated_by,updated_at=excluded.updated_at,metadata=excluded.metadata`;
        }
      } else {
        const rows = await tx`select id from vault.secrets where name = ${name}`;
        if (body.action === "clear") {
          if (rows.length) await tx`delete from vault.secrets where id = ${rows[0].id}`;
        } else if (rows.length) {
          await tx`select vault.update_secret(${rows[0].id}::uuid,${(body.value as string).trim()}::text)`;
        } else {
          await tx`select vault.create_secret(${(body.value as string).trim()}::text,${name}::text,
            'MIZIZI provider credential'::text)`;
        }
      }
      await tx`insert into public.admin_audit_events(actor_user_id,event_type,target_table,target_record_id,metadata)
        values(${actor}::uuid,${"mizizi_provider_credential_"+body.action},
          ${isSharedMiziziCredential(key)?"admin_settings_secrets":"vault.secrets"},${name},
          ${JSON.stringify({credential:key,action:body.action})}::jsonb)`;
    });
    return reply(200,{ok:true});
  } catch {
    // Never include SQL errors, request bodies or credential values in responses/logs.
    return reply(503,{error:"Credential storage unavailable"});
  } finally { await sql.end({timeout:2}).catch(()=>{}); }
});

