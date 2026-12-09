#!/usr/bin/env node
// Genuine local GoTrue + PostgREST transport proof. Fixtures are disposable.
// The surrounding isolated runner must destroy its containers and volumes.
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import path from "node:path";

const root = path.resolve(process.env.WK_TERMS_LOCAL_ROOT || process.cwd());
const ci = process.env.GITHUB_ACTIONS === "true";
assert(!process.env.SUPABASE_ACCESS_TOKEN && !process.env.SUPABASE_PROJECT_REF);
assert(!existsSync(path.join(root, "supabase/.temp/project-ref")));
assert(ci ? process.env.GITHUB_EVENT_NAME === "pull_request" :
  /^wk_terms_[a-f0-9]{12}$/.test(process.env.WK_TERMS_LOCAL_PROJECT || ""));
const config = readFileSync(path.join(root, "supabase/config.toml"), "utf8");
const project = ci ? "wakilisha" : process.env.WK_TERMS_LOCAL_PROJECT;
if (!ci) assert(config.includes('project_id = "' + project + '"'));
const db = "supabase_db_" + project;
const label = execFileSync("docker", ["inspect", "--format",
  '{{index .Config.Labels "com.supabase.cli.project"}}', db], {encoding:"utf8"}).trim();
assert.equal(label, project);
const raw = execFileSync(ci ? "supabase" : "npx", [
  ...(ci ? [] : ["--yes", "supabase@2.121.0"]), "status", "-o", "env"
], {cwd:root,encoding:"utf8"});
const values = Object.fromEntries(raw.split(/\r?\n/).map(line =>
  line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/)).filter(Boolean)
  .map(([,key,value])=>[key,value.replace(/^["']|["']$/g,"")]));
const api = new URL(values.API_URL || values.SUPABASE_URL);
assert.equal(api.protocol,"http:");
assert.equal(api.hostname,"127.0.0.1");
assert.equal(api.pathname,"/");
assert.equal(api.port, ci ? "54321" : process.env.WK_TERMS_LOCAL_API_PORT);
assert(values.ANON_KEY && values.SERVICE_ROLE_KEY);

function sql(statement) {
  return execFileSync("docker",["exec","-i",db,"psql","-X","-q","-A","-t",
    "-v","ON_ERROR_STOP=1","-U","supabase_admin","-d","postgres"],
    {input:statement,encoding:"utf8",timeout:120000}).trim();
}
const migrations = readdirSync(path.join(root,"supabase/migrations"))
  .filter(name=>/^\d{14}_.+\.sql$/.test(name)).sort();
assert.equal(sql("select version from supabase_migrations.schema_migrations order by version;"),
  migrations.map(name=>name.slice(0,14)).join("\n"));
assert.equal(sql("select count(*) from public.wk_legal_terms_versions;"),"0");
assert.equal(sql("select count(*) from public.wk_legal_terms_acceptances;"),"0");
console.log("WK_TERMS_REAL_AUTH_EMPTY_EXACT_LEDGER=PASS");

const makeClient = key=>createClient(api.href,key,{auth:{
  autoRefreshToken:false,persistSession:false,detectSessionInUrl:false
}});
const admin = makeClient(values.SERVICE_ROLE_KEY);
const anon = makeClient(values.ANON_KEY);
function ok(result,label) {
  assert(!result.error, label + "_" + (result.error?.code || "UNKNOWN"));
  return result.data;
}
function denied(result,label) { assert.equal(result.error?.code,"42501",label); }
const email = () => "terms-proof-"+randomUUID()+"@example.test";
const password = randomBytes(30).toString("base64url");
const firstEmail = email();
const signUp = ok(await admin.auth.admin.generateLink({type:"signup",email:firstEmail,password}),
  "SIGNUP_LINK_GENERATION");
const a = makeClient(values.ANON_KEY);
const confirmed = ok(await a.auth.verifyOtp({token_hash:signUp.properties.hashed_token,type:"signup"}),
  "SIGNUP_EMAIL_VERIFICATION");
assert(confirmed.session && confirmed.user.id === signUp.user.id);
ok(await a.auth.signOut(),"CONFIRMED_USER_SIGNOUT");
const first = ok(await a.auth.signInWithPassword({email:firstEmail,password}),"PASSWORD_LOGIN");
assert(first.session && first.user.id === signUp.user.id);
console.log("WK_TERMS_REAL_SIGNUP_AND_PASSWORD_SESSIONS=PASS");

// GoTrue converts a magiclink request for a new address into signup.
// Verify the actual returned type; then separately require a real magiclink
// for the now-confirmed same account. No retries or OTP-type fallback.
const secondEmail = email();
const passwordless = ok(await admin.auth.admin.generateLink({type:"magiclink",email:secondEmail}),"PASSWORDLESS_NEW_LINK");
assert.equal(passwordless.properties.verification_type,"signup","NEW_MAGICLINK_MUST_BE_SIGNUP");
const b = makeClient(values.ANON_KEY);
const registered = ok(await b.auth.verifyOtp({
  token_hash:passwordless.properties.hashed_token,
  type:passwordless.properties.verification_type
}),"PASSWORDLESS_NEW_ACCOUNT_VERIFICATION");
assert(registered.session && registered.user.id === passwordless.user.id &&
  registered.user.id !== first.user.id);
console.log("WK_TERMS_REAL_PASSWORDLESS_NEW_ACCOUNT=PASS");
ok(await b.auth.signOut(),"PASSWORDLESS_NEW_ACCOUNT_SIGNOUT");
const magic = ok(await admin.auth.admin.generateLink({type:"magiclink",email:secondEmail}),"RETURNING_MAGIC_LINK_GENERATION");
assert.equal(magic.properties.verification_type,"magiclink","RETURNING_MAGICLINK_TYPE");
assert.equal(magic.user.id,registered.user.id);
const second = ok(await b.auth.verifyOtp({
  token_hash:magic.properties.hashed_token,
  type:magic.properties.verification_type
}),"RETURNING_MAGIC_LINK_LOGIN");
assert(second.session && second.user.id === registered.user.id);
console.log("WK_TERMS_REAL_SIGNUP_PASSWORD_MAGIC_LINK_SESSIONS=PASS");
assert.equal(sql("select count(*) from public.wk_legal_terms_acceptances;"),"0");

const digest = createHash("sha256").update(readFileSync("src/pages/terms/documents/terms-v2.0.json")).digest("hex");
sql("insert into public.wk_legal_terms_versions(version,document_sha256,operator_name,effective_at) values "+
  "('2.0','"+digest+"','WAKILISHA Creative Enterprises',statement_timestamp()-interval '1 minute');");
const versions = ok(await anon.from("wk_legal_terms_versions").select("version,document_sha256"),"PUBLIC_RELEASE");
assert.deepEqual(versions,[{version:"2.0",document_sha256:digest}]);
const table = "wk_legal_terms_acceptances";
const row = {user_id:first.user.id,version:"2.0",document_sha256:digest};
denied(await anon.from(table).select("*"),"ANON_READ");
denied(await b.from(table).insert(row),"CROSS_ACCOUNT_WRITE");
denied(await a.from(table).insert({...row,accepted_at:"2000-01-01T00:00:00Z"}),"CLIENT_TIMESTAMP");
denied(await a.from(table).insert({...row,document_sha256:"f".repeat(64)}),"WRONG_DOCUMENT");
const receipt = ok(await a.from(table).insert(row).select("*").single(),"EXPLICIT_ACCEPTANCE");
assert.equal(receipt.user_id,first.user.id);
assert.equal(receipt.document_sha256,digest);
assert(Number.isFinite(Date.parse(receipt.accepted_at)));
assert.deepEqual(ok(await b.from(table).select("*"),"OTHER_ACCOUNT_READ"),[]);
assert.equal((await a.from(table).insert(row)).error?.code,"23505");
denied(await a.from(table).update({accepted_at:"2000-01-01T00:00:00Z"}).eq("user_id",first.user.id),"RECEIPT_UPDATE");
denied(await a.from(table).delete().eq("user_id",first.user.id),"RECEIPT_DELETE");
ok(await a.auth.signOut(),"SIGNED_OUT");
const returning = ok(await a.auth.signInWithPassword({email:firstEmail,password}),"RETURNING_LOGIN");
assert.equal(returning.user.id,first.user.id);
const readback = ok(await a.from(table).select("*").single(),"RETURNING_RECEIPT");
assert.deepEqual(readback,receipt);
assert.equal(sql("select count(*) from public.wk_legal_terms_acceptances;"),"1");
ok(await a.auth.signOut(),"FINAL_SIGNOUT_A");
ok(await b.auth.signOut(),"FINAL_SIGNOUT_B");
console.log("WK_TERMS_REAL_POSTGREST_RECEIPT_AND_DENIAL=PASS");
console.log("WK_TERMS_REAL_RETURNING_RECEIPT=PASS");
console.log("WK_TERMS_AUTH_FIXTURES_REQUIRE_STACK_CLEANUP=PASS");
