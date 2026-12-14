// Genuine local-only Auth, PostgREST, Edge and browser acceptance. All external
// browser origins are blocked. Google credentials are intentionally absent.
import assert from "node:assert/strict";
import {createClient} from "@supabase/supabase-js";
import {chromium} from "@playwright/test";
import {preview} from "vite";
import {execFileSync} from "node:child_process";
import {existsSync,readFileSync,readdirSync,writeFileSync} from "node:fs";
import {randomBytes,randomUUID} from "node:crypto";
import path from "node:path";
const root=process.env.WK1471_STACK, project=process.env.WK1471_PROJECT;
assert(root&&/^wk1471final_[0-9a-f]{12}$/.test(project||""));
assert(!process.env.SUPABASE_ACCESS_TOKEN&&!process.env.SUPABASE_PROJECT_REF&&!existsSync(path.join(root,"supabase/.temp/project-ref")));
assert(readFileSync(path.join(root,"supabase/config.toml"),"utf8").includes('project_id = "'+project+'"'));
const db="supabase_db_"+project;
assert.equal(execFileSync("docker",["inspect","--format",'{{index .Config.Labels "com.supabase.cli.project"}}',db],{encoding:"utf8"}).trim(),project);
const env=Object.fromEntries(execFileSync("npx",["--yes","supabase@2.121.0","status","-o","env"],{cwd:root,encoding:"utf8"}).split(/\r?\n/).map(l=>l.match(/^([A-Z][A-Z0-9_]*)=(.*)$/)).filter(Boolean).map(([,k,v])=>[k,v.replace(/^["']|["']$/g,"")]));
const api=new URL(env.API_URL||env.SUPABASE_URL);
assert(api.protocol==="http:"&&api.hostname==="127.0.0.1"&&api.port===process.env.WK1471_API_PORT&&api.pathname==="/");
assert(env.ANON_KEY&&env.SERVICE_ROLE_KEY);
const origin="http://localhost:"+process.env.WK1471_BROWSER_PORT;
const authClient=key=>createClient(api.href,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}});
const service=authClient(env.SERVICE_ROLE_KEY);
const ok=(r,label)=>{assert(!r.error,label+"_"+(r.error?.code||"UNKNOWN"));return r.data;};
const sql=statement=>execFileSync("docker",["exec","-i",db,"psql","-X","-qAt","-v","ON_ERROR_STOP=1","-U","supabase_admin","-d","postgres"],{input:statement,encoding:"utf8",timeout:120000}).trim();
const migrations=readdirSync(path.join(root,"supabase/migrations")).filter(n=>/^\d{14}_.+\.sql$/.test(n)).sort();
assert.equal(migrations.length,301);
assert.equal(sql("select version from supabase_migrations.schema_migrations order by version;"),migrations.map(n=>n.slice(0,14)).join("\n"));
assert.equal(sql("show cron.launch_active_jobs"),"off");
assert.equal(sql("select count(*) from public.analytics_events"),"0");
assert.equal(sql("select count(*) from public.seo_search_console_sync_runs"),"0");
assert.equal(sql("select count(*) from public.signal_os_refresh_runs_v1"),"0");
assert.equal(sql("select count(*) from cron.job where jobname like 'wk_reporting_%'"),"0");
const localToken=readFileSync(path.join(root,"reporting-test.env"),"utf8").match(/^REPORTING_SCHEDULER_TOKEN=([a-f0-9]{64})$/m)?.[1];
assert(localToken);
async function http(slug,{method="POST",token,body,extra={},expected,label}){
 const start=performance.now();
 const resp=await fetch(api.origin+"/functions/v1/"+slug,{method,headers:{apikey:env.ANON_KEY,Origin:origin,...(token?{Authorization:"Bearer "+token}:{}),...(method==="POST"?{"Content-Type":"application/json"}:{}),...extra},...(method==="POST"?{body:JSON.stringify(body??{})}:{}),signal:AbortSignal.timeout(45000)});
 const payload=await resp.json().catch(()=>null);
 assert.equal(resp.status,expected,label+" HTTP "+resp.status+" "+JSON.stringify(payload?.error??payload?.message??""));
 console.log(label+"=HTTP_"+resp.status+" elapsed_ms="+Math.round(performance.now()-start));
 return payload;
}
// Real browser-origin CORS preflight, before creating local auth identities.
for(const slug of ["admin-analytics-api","search-console-sync"]){
 const resp=await fetch(api.origin+"/functions/v1/"+slug,{method:"OPTIONS",headers:{Origin:origin,"Access-Control-Request-Method":slug==="search-console-sync"?"GET":"POST","Access-Control-Request-Headers":"authorization,apikey,content-type,x-client-info"},signal:AbortSignal.timeout(45000)});
 assert(resp.ok,slug+" CORS status "+resp.status);
 assert.equal(resp.headers.get("access-control-allow-origin"),origin,slug+" CORS origin");
 const allow=resp.headers.get("access-control-allow-headers")||"";
 for(const h of ["authorization","apikey","content-type","x-client-info"])assert(allow.toLowerCase().includes(h),slug+" CORS header "+h);
}
console.log("WK_1471_LOCAL_EDGE_CORS=PASS");
await http("admin-analytics-api",{body:{action:"analytics_snapshot",range:30},expected:401,label:"ANON_ANALYTICS"});
await http("search-console-sync",{method:"GET",expected:401,label:"ANON_GSC"});
async function identity(label){
 const email="wk1471-"+randomUUID()+"@example.test",password=randomBytes(30).toString("base64url");
 const data=ok(await service.auth.admin.createUser({email,password,email_confirm:true}),"CREATE_"+label);
 const id=data.user.id;assert(/^[a-f0-9-]{36}$/.test(id));console.log("LOCAL_FIXTURE_"+label+"="+id);
 const client=authClient(env.ANON_KEY);const signed=ok(await client.auth.signInWithPassword({email,password}),"LOGIN_"+label);
 assert(signed.session?.access_token&&signed.user.id===id);
 return {id,email,password,client,token:signed.session.access_token};
}
const administrator=await identity("ADMIN"), reader=await identity("READER"), denied=await identity("DENIED");
sql("insert into public.role_definitions(role_key,label,is_system) values ('wk1471_reader','Disposable reporting reader',false); insert into public.role_capabilities(role_key,capability_key) values ('wk1471_reader','view_analytics'); insert into public.user_role_assignments(user_id,role_key,status) values ('"+administrator.id+"'::uuid,'administrator','active'),('"+reader.id+"'::uuid,'wk1471_reader','active');");
const date=sql("select (statement_timestamp() at time zone 'Africa/Nairobi')::date");
const previous=sql("select (statement_timestamp() at time zone 'Africa/Nairobi')::date-1");
const start=sql("select (statement_timestamp() at time zone 'Africa/Nairobi')::date-29");
assert(/^\d{4}-\d{2}-\d{2}$/.test(date)&&/^\d{4}-\d{2}-\d{2}$/.test(start));
await http("admin-analytics-api",{token:denied.token,body:{action:"analytics_snapshot",range:30},expected:403,label:"DENIED_ANALYTICS"});
await http("admin-analytics-api",{token:reader.token,body:{action:"analytics_refresh_signal_os_rollups",range:1},expected:403,label:"READER_REFRESH_DENIED"});
await http("search-console-sync",{token:reader.token,method:"GET",expected:403,label:"READER_GSC_DENIED"});
assert((await reader.client.rpc("admin_reporting_period_aggregation_v1",{p_start_date:start,p_end_date:date,p_clean:true})).error,"Direct reporting RPC permitted");
assert((await administrator.client.rpc("admin_refresh_signal_os_rollups",{p_start_date:previous,p_end_date:previous})).error,"Direct refresh RPC permitted");
console.log("WK_1471_REAL_JWT_ROLE_BOUNDARIES=PASS");
const empty=await http("admin-analytics-api",{token:administrator.token,body:{action:"analytics_signal_board",range:30},expected:200,label:"EMPTY_SIGNAL"});
assert.equal(empty.data.coverage.status,"unavailable");assert.equal(empty.data.coverage.verifiedDays,0);
const gsc=await http("search-console-sync",{token:administrator.token,method:"GET",expected:200,label:"EMPTY_GSC"});
assert.equal(gsc.data.run,null);assert.deepEqual(gsc.data.rows,[]);
await http("search-console-sync",{extra:{"x-wk-reporting-scheduler":"invalid"},expected:403,label:"INVALID_SCHEDULER"});
// Valid scheduler credential must reach a durable failed attempt without
// contacting Google: both service-account values are explicitly empty.
await http("search-console-sync",{extra:{"x-wk-reporting-scheduler":localToken},expected:500,label:"SCHEDULER_MISSING_GOOGLE_CREDENTIALS"});
assert.equal(sql("select count(*) from public.seo_search_console_sync_runs where status='failed' and error_message='Google Search Console service account secrets are not configured.'"),"1");
const failed=await http("search-console-sync",{token:administrator.token,method:"GET",expected:200,label:"FAILED_GSC_READBACK"});
assert.equal(failed.data.run,null);assert.equal(failed.data.latestAttempt.status,"failed");
// One synthetic successful source receipt, explicitly local, for the real
// GET and browser contract. Never interpreted as actual Google evidence.
sql("with x as (insert into public.seo_search_console_sync_runs(status,site_url,start_date,end_date,dimensions,row_count,total_clicks,total_impressions,average_ctr,average_position,started_at,completed_at) values ('succeeded','https://wk1471-local.invalid/',current_date-30,current_date-4,array['query','page'],1,5,20,.25,3,clock_timestamp()-interval '2 days',clock_timestamp()-interval '2 days') returning id,start_date,end_date) insert into public.seo_search_console_rows(run_id,site_url,start_date,end_date,query,page_url,clicks,impressions,ctr,position) select id,'https://wk1471-local.invalid/',start_date,end_date,'fixture query','https://wk1471-local.invalid/a',5,20,.25,3 from x;");
const gscRead=await http("search-console-sync",{token:administrator.token,method:"GET",expected:200,label:"SYNTHETIC_GSC_SUCCESS_AND_FAILED_ATTEMPT"});
assert.equal(gscRead.data.run.total_clicks,5);assert.equal(gscRead.data.rows.length,1);assert.equal(gscRead.data.latestAttempt.status,"failed");
console.log("WK_1471_GSC_EDGE_DURABLE_FAILURE_AND_READBACK=PASS");
sql("insert into public.analytics_events(event_name,page_url,page_type,entity_slug,entity_type,context,session_id,referrer,created_at) select case when i%10<=5 then 'page_view' when i%10=6 then 'search_query' when i%10=7 then 'newsletter_signup' when i%10=8 then 'scroll_depth' else 'video_play' end,case when i%10=0 then 'http://localhost:5173/' else 'https://wakilisha.africa/artists/high-'||(i%40001) end,'artist_detail','fixture-'||(i%503),'artist',jsonb_build_object('analytics_is_internal',i%10=0,'analytics_hostname',case when i%10=0 then 'localhost' else 'wakilisha.africa' end,'raw_page_url','https://wakilisha.africa/artists/high-'||(i%40001),'canonical_page_url','https://wakilisha.africa/artists/high-'||(i%40001),'attribution',jsonb_build_object('current',jsonb_build_object('utm_source','fixture-news','utm_campaign','fixture-campaign')),'search_query','fixture search','results_count',0,'source_section','fixture-footer','scroll_percent',75,'platform','fixture-video'),case when i%10<=5 then 'high-view-'||i else 'high-other-'||(i%30000) end,'https://www.google.com/',(timestamp '"+start+" 00:00:00'+((i-1)/5000)*interval '1 day'+((i-1)%5000)*interval '10 seconds') at time zone 'Africa/Nairobi' from generate_series(1,150000) i; analyze public.analytics_events;");
console.log("LOCAL_FIXTURE_EVENTS="+sql("select count(*) from public.analytics_events"));
for(const clean of [true,false]){
 const report=await http("admin-analytics-api",{token:administrator.token,body:{action:"analytics_snapshot",range:{start,end:date},clean},expected:200,label:clean?"HIGH_CARDINALITY_CLEAN":"HIGH_CARDINALITY_RAW"});
 assert.equal(report.data.kpis.totalPageViews,clean?75000:90000);
 assert.equal(report.data.kpis.uniqueSessions,clean?75000:90000);
 assert.equal(report.data.attribution.totalEvents,clean?135000:150000);
 assert.equal(report.data.timeline.length,30);
 assert(!Object.hasOwn(report.data,"exportRows"));
}
const day=await http("admin-analytics-api",{token:reader.token,body:{action:"analytics_snapshot",range:{start:previous,end:previous}},expected:200,label:"READER_REPORT"});
assert.equal(day.data.kpis.totalPageViews,2500);
let cursor="0",watermark=null,rows=0,pages=0;
for(;;){
 const p=(await http("admin-analytics-api",{token:administrator.token,body:{action:"analytics_export_page",range:{start:previous,end:previous},clean:true,afterId:cursor,watermark},expected:200,label:"EXPORT_"+(pages+1)})).data;
 if(watermark===null)watermark=p.watermark;assert.equal(p.watermark,watermark);
 for(const row of p.rows){assert(BigInt(row.id)>BigInt(cursor));cursor=row.id;rows++;}
 assert.equal(p.nextAfterId,cursor);pages++;assert(pages<=10);if(!p.hasMore)break;
}
assert.equal(rows,4500);assert.equal(pages,9);
const rebuilt=(await http("admin-analytics-api",{token:administrator.token,body:{action:"analytics_refresh_signal_os_rollups",range:{start,end:previous}},expected:200,label:"FULL_DAY_SIGNAL_REFRESH"})).data;
assert(rebuilt.refresh.ok);assert.equal(rebuilt.board.coverage.verifiedDays,1);assert.equal(rebuilt.board.coverage.latestDataDate,previous);
assert.equal(rebuilt.board.coverage.status,"partial");
console.log("WK_1471_FULL_VOLUME_EDGE_AND_EXPORT=PASS");
// The deployed browser-only page_view authority also rejects the server path.
await http("ga4-measurement-protocol",{token:env.SERVICE_ROLE_KEY,body:{event_name:"page_view"},expected:410,label:"GA4_SERVER_PAGEVIEW_DENIED"});
console.log("WK_1471_GA4_NO_DUPLICATE_SERVER_PAGEVIEW=PASS");
// Rehearse the currently enacted legal release on disposable accounts only.
const terms=readFileSync("src/services/legal/termsRelease.ts","utf8").match(/TERMS_V2_RELEASE: TermsRelease \| null = (\{[^\n]+\});/)?.[1];
assert(terms,"Expected enacted terms source");
const release=JSON.parse(terms);
assert(/^[a-f0-9]{64}$/.test(release.documentSha256));
assert.equal(release.version,"2.0");assert(Number.isFinite(Date.parse(release.effectiveAt)));
sql("insert into public.wk_legal_terms_versions(version,document_sha256,operator_name,effective_at) values ('2.0','"+release.documentSha256+"','WAKILISHA Creative Enterprises','"+new Date(release.effectiveAt).toISOString()+"');");
// Use real browser login and actual Terms acceptance, never forge a browser session.
const server=await preview({root:process.cwd(),logLevel:"error",preview:{host:"127.0.0.1",port:Number(process.env.WK1471_BROWSER_PORT),strictPort:true}});
let browser;
try{
 browser=await chromium.launch({headless:true});
 for(const mobile of [false,true]){
  const ctx=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1440,height:900},...(mobile?{isMobile:true,hasTouch:true,deviceScaleFactor:3}:{}),acceptDownloads:true,serviceWorkers:"block"});
  try{
   await ctx.route("**/*",route=>{const u=new URL(route.request().url());return u.origin===origin||u.origin===api.origin?route.continue():route.abort();});
   const page=await ctx.newPage();
   const reportCalls=[];
   page.on("response",async response=>{
    if(response.url()===api.origin+"/functions/v1/admin-analytics-api"&&response.request().method()==="POST"){
     const request=response.request().postDataJSON();
     if(request.action==="analytics_snapshot")reportCalls.push({range:request.range,status:response.status()});
    }
   });
   await page.goto(origin+"/admin/login?next=%2Fadmin%2Fanalytics",{waitUntil:"domcontentloaded"});
   await page.getByRole("textbox",{name:"Admin email"}).fill(administrator.email);
   await page.getByLabel("Password",{exact:true}).fill(administrator.password);
   await page.getByRole("button",{name:"Enter Admin Studio"}).click();
   if(!mobile){
    await page.getByRole("button",{name:"Accept Terms and continue",exact:true}).click({timeout:45000});
   }
   await page.getByText("Audience Dashboard",{exact:true}).first().waitFor({timeout:60000});
   await page.getByText("1 of 30 selected Nairobi days verified.",{exact:false}).first().waitFor({timeout:60000});
   await page.getByText("75,000",{exact:true}).first().waitFor({timeout:60000});
   assert.equal(reportCalls.filter(c=>c.range===30&&c.status===200).length,1,"Duplicate or failed period requests");
   assert.equal(reportCalls.filter(c=>c.range===1&&c.status===200).length,1,"Duplicate or failed today requests");
   const metrics=await page.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}));
   assert(metrics.scroll<=metrics.width+3,"Reporting layout overflows viewport");
   await page.goto(origin+"/admin/settings/seo",{waitUntil:"domcontentloaded"});
   await page.getByText("Search Console API",{exact:true}).first().waitFor({timeout:60000});
   await page.getByText("Latest sync failed",{exact:false}).first().waitFor({timeout:60000});
   await page.getByText("fixture query",{exact:false}).first().waitFor({timeout:60000});
   console.log(mobile?"WK_1471_REAL_MOBILE_REPORTING=PASS":"WK_1471_REAL_DESKTOP_REPORTING=PASS");
  }finally{await ctx.close();}
 }
}finally{
 if(browser)await browser.close();
 await new Promise((resolve,reject)=>server.httpServer.close(e=>e?reject(e):resolve()));
}
assert.equal(sql("select count(*) from cron.job where jobname like 'wk_reporting_%'"),"0");
console.log("WK_1471_LOCAL_RUNTIME_ACCEPTANCE=PASS");
