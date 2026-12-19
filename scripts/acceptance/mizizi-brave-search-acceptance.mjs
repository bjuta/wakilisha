const sample = [["Mboka","Mejja"],["Siaka","Mejja"],["I'll Be Okay","Bien"],["Chai ya saa kumi","Ywaya Tajiri"],["Somebody's Daughter","Ywaya Tajiri"]];
import fs from 'node:fs';
import assert from 'node:assert/strict';
const intentions = ['', 'producer', 'release', 'record label', 'interview'];
const queries = sample.flatMap(([title,artist])=>intentions.map(intent=>({title,artist,intent,query:`"${title}" "${artist}" ${intent}`.trim()})));
assert.equal(queries.length,25);
const endpoint='https://api.search.brave.com/res/v1/web/search';
function urlFor(q){const u=new URL(endpoint);u.searchParams.set('q',q);u.searchParams.set('count','10');return u;}
function parse(body){return (Array.isArray(body?.web?.results)?body.web.results:[]).slice(0,10).flatMap(r=>{try{const u=new URL(r.url);if(!['https:','http:'].includes(u.protocol)||u.username||u.password)return [];return [{url:u.href,domain:u.hostname,title:String(r.title??'').slice(0,500),snippet:String(r.description??'').slice(0,1500)}];}catch{return [];}});}
if(process.argv.includes('--self-test')){assert.equal(urlFor('a & b').searchParams.get('q'),'a & b');assert.equal(parse({web:{results:[{url:'https://example.org/a',title:'test'},{url:'file:///etc/passwd'}]}}).length,1);console.log('Local checks PASS; zero network requests');process.exit(0);}
const key=process.env.MIZIZI_BRAVE_SEARCH_API_KEY;
if(!key)throw Error('Brave secret unavailable');
const report={sample,endpoint,requestCeiling:25,requests:0,results:[],assessment:'Manual relevance and evidence-lead review required'};
let failed=false;
for(const q of queries){
 if(report.requests>=25)throw Error('Request ceiling');
 report.requests++;
 try{
  const r=await fetch(urlFor(q.query),{headers:{Accept:'application/json','X-Subscription-Token':key},redirect:'error',signal:AbortSignal.timeout(20000)});
  const entry={...q,httpStatus:r.status,results:[]};
  if(r.ok)entry.results=parse(await r.json());else failed=true;
  report.results.push(entry);
  if(!r.ok)break;
 }catch{report.results.push({...q,error:'request_or_parse_failed',results:[]});failed=true;break;}
 await new Promise(r=>setTimeout(r,300));
}
report.distinctDomains=[...new Set(report.results.flatMap(r=>r.results.map(x=>x.domain)))].sort();
report.grossCostUSD=report.requests*0.005;
// Never persist the credential even if an upstream response unexpectedly echoes it.
fs.writeFileSync('brave-report.json',JSON.stringify(report,null,2).split(key).join('[REDACTED]'));
console.log(`Requests: ${report.requests}; domains: ${report.distinctDomains.length}; HTTP/transport: ${failed?'FAIL':'PASS'}`);
if(failed||report.results.length!==25)process.exitCode=1;
