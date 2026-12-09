#!/usr/bin/env node
// Enacted-build rehearsal ONLY, using a disposable source copy and local Auth.
// No release record or legal document in the operator checkout is modified.
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "@playwright/test";
import { build, preview } from "vite";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, readdirSync, realpathSync } from "node:fs";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import path from "node:path";

const root=realpathSync(process.env.WK_TERMS_LOCAL_ROOT || "");
const project=process.env.WK_TERMS_LOCAL_PROJECT;
assert(/^wk_terms_[a-f0-9]{12}$/.test(project||""));
assert(!process.env.SUPABASE_ACCESS_TOKEN && !process.env.SUPABASE_PROJECT_REF);
assert(!existsSync(path.join(root,"supabase/.temp/project-ref")));
assert(readFileSync(path.join(root,"supabase/config.toml"),"utf8").includes('project_id = "'+project+'"'));
const app=path.join(root,"app");
assert(existsSync(path.join(app,"package.json")) && !existsSync(path.join(app,".git")));
const db="supabase_db_"+project;
assert.equal(execFileSync("docker",["inspect","--format",'{{index .Config.Labels "com.supabase.cli.project"}}',db],{encoding:"utf8"}).trim(),project);
const raw=execFileSync("npx",["--yes","supabase@2.121.0","status","-o","env"],{cwd:root,encoding:"utf8"});
const values=Object.fromEntries(raw.split(/\r?\n/).map(line=>line.match(/^([A-Z][A-Z0-9_]*)=(.*)$/)).filter(Boolean).map(([,k,v])=>[k,v.replace(/^["']|["']$/g,"")]));
const api=new URL(values.API_URL||values.SUPABASE_URL);
assert(api.protocol==="http:" && api.hostname==="127.0.0.1" && api.pathname==="/" && api.port===process.env.WK_TERMS_LOCAL_API_PORT);
assert(values.ANON_KEY && values.SERVICE_ROLE_KEY);

function sql(statement){
  return execFileSync("docker",["exec","-i",db,"psql","-X","-q","-A","-t","-v","ON_ERROR_STOP=1","-U","supabase_admin","-d","postgres"],{input:statement,encoding:"utf8",timeout:120000}).trim();
}
const migrations=readdirSync(path.join(root,"supabase/migrations")).filter(x=>/^\d{14}_.+\.sql$/.test(x)).sort();
assert.equal(migrations.length,290);
assert.equal(sql("select version from supabase_migrations.schema_migrations order by version;"),migrations.map(x=>x.slice(0,14)).join("\n"));
const count=()=>sql("select count(*) from public.wk_legal_terms_acceptances;");
assert.equal(count(),"0");
assert.equal(sql("select count(*) from public.wk_legal_terms_versions;"),"0");
const docPath=path.join(app,"src/pages/terms/documents/terms-v2.0.json");
const digest=createHash("sha256").update(readFileSync(docPath)).digest("hex");
assert.equal(digest,"00a3348acdfac3afee2846262f056b4ab57dc4a5058243d08b36e396621d2832");
const releasePath=path.join(app,"src/services/legal/termsRelease.ts");
const inactive=readFileSync(releasePath,"utf8");
const anchor="export const TERMS_V2_RELEASE: TermsRelease | null = null;";
assert.equal(inactive.split(anchor).length,2);
const effectiveAt=new Date(Date.now()-60000).toISOString();
const effectiveDate=effectiveAt.slice(0,10);
writeFileSync(releasePath,inactive.replace(anchor,"export const TERMS_V2_RELEASE: TermsRelease | null = "+JSON.stringify({version:"2.0",documentSha256:digest,effectiveAt,effectiveDate})+";"));
sql("insert into public.wk_legal_terms_versions(version,document_sha256,operator_name,effective_at) values ('2.0','"+digest+"','WAKILISHA Creative Enterprises','"+effectiveAt+"');");
console.log("WK_TERMS_ISOLATED_RELEASE_FIXTURE=PASS");

const makeClient=key=>createClient(api.href,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
const admin=makeClient(values.SERVICE_ROLE_KEY);
function ok(r,label){assert(!r.error,label+"_"+(r.error?.code||"UNKNOWN"));return r.data;}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function fixture(label){
  const email="terms-browser-"+randomUUID()+"@example.test";
  const password=randomBytes(30).toString("base64url");
  const created=ok(await admin.auth.admin.createUser({email,password,email_confirm:true}),"FIXTURE_"+label);
  assert(UUID.test(created.user.id));
  console.log("LOCAL_TERMS_FIXTURE_"+label+"="+created.user.id);
  return {email,password,id:created.user.id};
}
const accepted=await fixture("ACCEPT");
const declined=await fixture("DECLINE");
const operator=await fixture("OPERATOR");
const receiptFor=id=>sql("select count(*) from public.wk_legal_terms_acceptances where user_id='"+id+"'::uuid and version='2.0' and document_sha256='"+digest+"';");

process.env.VITE_PUBLIC_SUPABASE_URL=api.origin;
process.env.VITE_PUBLIC_SUPABASE_ANON_KEY=values.ANON_KEY;
process.env.VITE_PUBLIC_API_BASE=api.origin;
process.env.BASE_PATH="/";
process.chdir(app);
const configFile=path.join(app,"vite.config.ts");
await build({root:app,configFile,logLevel:"error",build:{emptyOutDir:true}});
assert(existsSync(path.join(app,"dist/index.html")));
console.log("WK_TERMS_ENACTED_FIXTURE_BUILD=PASS");
const server=await preview({root:app,configFile,logLevel:"error",preview:{host:"127.0.0.1",port:0,strictPort:true}});
const address=server.httpServer.address();
assert(address&&typeof address!=="string"&&address.port>0);
const base="http://127.0.0.1:"+address.port;
let browser;
const faq="Everything you want to know";
const acceptText="Accept Terms and continue";
async function login(page,identity){
  await page.goto(base+"/auth?returnTo=%2Ffaqs",{waitUntil:"domcontentloaded"});
  await page.getByRole("button",{name:"Continue with email",exact:true}).click({timeout:45000});
  await page.getByPlaceholder("Email address",{exact:true}).fill(identity.email);
  await page.getByLabel("Password",{exact:true}).fill(identity.password);
  await page.getByRole("button",{name:"Sign in with email",exact:true}).click();
  await page.getByRole("button",{name:acceptText,exact:true}).waitFor({timeout:45000});
}
try{
  browser=await chromium.launch({headless:true});
  let abortReceipt=false,aborted=false;
  async function context(options){
    const ctx=await browser.newContext({...options,serviceWorkers:"block"});
    await ctx.route("**/*",async route=>{
      const u=new URL(route.request().url());
      if(u.origin!==base && u.origin!==api.origin) return route.abort();
      if(abortReceipt && !aborted && route.request().method()==="POST" && u.origin===api.origin && u.pathname==="/rest/v1/wk_legal_terms_acceptances"){
        aborted=true;
        return route.abort("failed");
      }
      return route.continue();
    });
    return ctx;
  }
  const desk=await context({viewport:{width:1440,height:900}});
  const phone=await context({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3});
  try{
    const page=await desk.newPage(),mobile=await phone.newPage();
    for(const tab of [page,mobile]) tab.on("pageerror",error=>console.error("TERMS_BROWSER_PAGE_ERROR="+error.name));
    await login(page,accepted);
    assert.equal(count(),"0");
    console.log("WK_TERMS_BROWSER_FRESH_ACCOUNT_PROMPT=PASS");
    await page.getByRole("link",{name:"Terms and Conditions",exact:true}).click();
    await page.waitForURL("**/terms",{timeout:30000});
    await page.getByRole("heading",{name:"Terms and Conditions",exact:true}).waitFor({timeout:30000});
    await page.getByText("WAKILISHA Creative Enterprises",{exact:false}).first().waitFor({timeout:30000});
    await page.getByRole("link",{name:"Previous Terms of Service (19 June 2026)"}).click();
    await page.waitForURL("**/terms?version=2026-06-19");
    await page.getByRole("heading",{name:"Terms of Service",exact:true}).waitFor({timeout:30000});
    await page.goto(base+"/faqs",{waitUntil:"domcontentloaded"});
    await page.getByRole("button",{name:acceptText,exact:true}).waitFor({timeout:30000});
    assert.equal(count(),"0");
    console.log("WK_TERMS_BROWSER_EXACT_DOCUMENT_ARCHIVE_NO_INFERRED_CONSENT=PASS");
    abortReceipt=true;
    await page.getByRole("button",{name:acceptText,exact:true}).click();
    await page.getByText("We could not complete your request. Please try again.",{exact:true}).waitFor({timeout:30000});
    assert(aborted);
    assert.equal(count(),"0");
    abortReceipt=false;
    await page.getByRole("button",{name:acceptText,exact:true}).click();
    // Acceptance must release the ordinary onboarding gate, not bypass it.
    await page.waitForURL("**/start",{timeout:45000});
    assert.equal(receiptFor(accepted.id),"1");
    await page.getByRole("button",{name:"Skip for now",exact:true}).click({timeout:45000});
    await page.waitForURL(base+"/",{timeout:45000});
    console.log("WK_TERMS_BROWSER_ONBOARDING_AFTER_ACCEPTANCE=PASS");
    await page.goto(base+"/faqs",{waitUntil:"domcontentloaded"});
    await page.getByRole("heading",{name:faq,exact:true}).waitFor({timeout:45000});
    await page.reload({waitUntil:"domcontentloaded"});
    await page.getByRole("heading",{name:faq,exact:true}).waitFor({timeout:45000});
    assert.equal(receiptFor(accepted.id),"1");
    assert.equal(await page.getByRole("button",{name:acceptText,exact:true}).count(),0);
    console.log("WK_TERMS_BROWSER_ACCEPT_RETRY_PERSIST_RELOAD=PASS");
    await login(mobile,declined);
    const metrics=await mobile.evaluate(()=>({client:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
    assert(metrics.scroll<=metrics.client+3,"MOBILE_TERMS_HORIZONTAL_OVERFLOW");
    assert.equal(receiptFor(declined.id),"0");
    await mobile.getByRole("button",{name:"Sign out",exact:true}).click();
    await mobile.getByRole("heading",{name:faq,exact:true}).waitFor({timeout:45000});
    assert.equal(receiptFor(declined.id),"0");
    assert.equal(count(),"1");
    console.log("WK_TERMS_BROWSER_MOBILE_DECLINE_AND_ACCOUNT_ISOLATION=PASS");
  }catch(error){
    for(const ctx of [desk,phone]) for(const tab of ctx.pages()) {
      const url=new URL(tab.url());
      console.error("TERMS_BROWSER_FAILURE_PATH="+url.pathname);
      console.error("TERMS_BROWSER_FAILURE_HEADINGS="+JSON.stringify(await tab.getByRole("heading").allTextContents().catch(()=>[])));
    }
    throw error;
  }finally{
    await Promise.allSettled([desk.close(),phone.close()]);
  }
}finally{
  if(browser)await browser.close();
  await new Promise((resolve,reject)=>server.httpServer.close(error=>error?reject(error):resolve()));
}

const person=JSON.parse(sql("select coalesce(jsonb_agg(jsonb_build_object('person',p.resource_id,'link',l.id,'revision',p.identity_revision)),'[]'::jsonb) from editorial.person_identity_links l join editorial.people p on p.resource_id=l.person_resource_id where l.user_id='"+accepted.id+"'::uuid and l.link_state='active' and p.person_state='active';"));
assert.equal(person.length,1);
assert(UUID.test(person[0].person)&&UUID.test(person[0].link)&&Number.isInteger(person[0].revision));
console.log("LOCAL_TERMS_RETIRE_PERSON="+person[0].person);
console.log("LOCAL_TERMS_RETIRE_LINK="+person[0].link);
sql("insert into public.user_role_assignments(user_id,role_key,status,expires_at,notes) values ('"+operator.id+"'::uuid,'administrator','active',clock_timestamp()+interval '10 minutes','Disposable Terms retirement operator fixture.');");
const actor=makeClient(values.ANON_KEY);
ok(await actor.auth.signInWithPassword({email:operator.email,password:operator.password}),"RETIREMENT_OPERATOR_SIGN_IN");
const args={p_user_id:accepted.id,p_person_resource_id:person[0].person,p_expected_identity_revision:person[0].revision,p_identity_link_id:person[0].link,p_reason:"Disposable Terms receipt compatibility proof.",p_idempotency_key:"terms-retirement-"+randomUUID(),p_correlation_id:randomUUID()};
const target=makeClient(values.ANON_KEY);
ok(await target.auth.signInWithPassword({email:accepted.email,password:accepted.password}),"RETIREMENT_TARGET_SIGN_IN");
assert.equal((await target.rpc("retire_account_identity",args)).error?.code,"42501");
args.p_idempotency_key="terms-retirement-"+randomUUID();
const result=ok(await actor.rpc("retire_account_identity",args),"GOVERNED_RETIREMENT");
assert.equal(result.length,1);
const r=result[0];
assert(r.receipt_status==="succeeded"&&r.user_id===accepted.id&&r.person_resource_id===person[0].person&&r.identity_link_id===person[0].link&&r.account_deleted===true&&r.person_archived===true&&Number(r.identity_revision)===person[0].revision+2);
assert.equal(receiptFor(accepted.id),"0");
assert.equal(sql("select count(*) from auth.users where id='"+accepted.id+"'::uuid;"),"0");
assert.equal(sql("select count(*) from public.user_profiles where user_id='"+accepted.id+"'::uuid;"),"0");
assert.equal(sql("select count(*) from editorial.retired_account_identities where user_id='"+accepted.id+"'::uuid and identity_link_id='"+person[0].link+"'::uuid;"),"1");
assert.equal(count(),"0");
console.log("WK_TERMS_GOVERNED_ACCOUNT_RETIREMENT_RECEIPT_CASCADE=PASS");
console.log("WK_TERMS_BROWSER_RETIREMENT_FIXTURES_REQUIRE_STACK_CLEANUP=PASS");
