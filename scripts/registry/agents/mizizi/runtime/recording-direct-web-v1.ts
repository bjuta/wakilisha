import {extractStructuredRecordingFactsV1} from "./recording-web-structured-v1";
/** Free, bounded factual research of explicitly authorized public publisher indexes.
 * Discovery links are leads, not evidence. Only original page text supports a fact. */
import { lookup } from "node:dns/promises";
import { request } from "node:https";
import { createHash } from "node:crypto";
import { parse, type DefaultTreeAdapterTypes as HTML } from "parse5";
import { SaxesParser } from "saxes";
import type { Candidate, ResearchIO, ResearchSubject } from "./recording-research-sources-v1";

export type WebPage = {status:number;body:string;contentType:string};
export type WebTransport = (url:URL,agent:string)=>Promise<WebPage>;
const UNAVAILABLE="MIZIZI_WEB_SOURCE_UNAVAILABLE";
const MAX_BYTES=2*1024*1024;
const norm=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu," ").trim();
const phrase=(hay:string,needle:string)=>!!norm(needle)&&(" "+norm(hay)+" ").includes(" "+norm(needle)+" ");
const digest=(s:string)=>createHash("sha256").update(s).digest("hex");
const artistParts=(s:string)=>s.split(/\s*(?:&|,|\b(?:feat\.?|ft\.?|featuring|and|with|x)\b)\s*/i).filter(x=>norm(x));
const matches=(s:ResearchSubject,t:string)=>phrase(t,s.title)&&artistParts(s.artist).every(a=>phrase(t,a));

export function directUrl(raw:string,domains:readonly string[],base?:URL):URL|null{
 try{
  const u=new URL(raw,base);
  if(u.protocol!=="https:"||u.username||u.password||u.port||u.search||u.hash||
    !domains.some(d=>d.replace(/^www\./,"")===u.hostname.replace(/^www\./,""))||!/^([a-z0-9-]+\.)+[a-z]{2,}$/.test(u.hostname)||u.href.length>500||
    /\.(mp[34]|m4[av]|aac|wav|flac|ogg|webm|jpg|jpeg|png|gif|webp|svg|pdf|zip|mov)(?:$|\/)/i.test(u.pathname))return null;
  return u;
 }catch{return null;}
}
export function publicIPv4(ip:string):boolean{
 const parts=ip.split(".").map(Number);
 if(parts.length!==4||parts.some(v=>!Number.isInteger(v)||v<0||v>255))return false;
 const [a,b,c]=parts;
 return a>0&&a<224&&a!==10&&a!==127&&!(a===100&&b>=64&&b<=127)&&!(a===169&&b===254)&&
  !(a===172&&b>=16&&b<=31)&&!(a===192&&(b===168||b===0||b===88)||a===198&&(b===18||b===19||b===51&&c===100))&&
  !(a===203&&b===0&&c===113);
}
export const fetchPublicPage:WebTransport=async(url,agent)=>{
 // Pin the checked address so DNS rebinding cannot redirect a request to a private service.
 if(!directUrl(url.href,[url.hostname]))throw new Error(UNAVAILABLE);
 const addresses=await lookup(url.hostname,{family:4,all:true});
 if(!addresses.length||addresses.some(a=>!publicIPv4(a.address)))throw new Error(UNAVAILABLE);
 const address=addresses[0].address;
 return new Promise((resolve,reject)=>{
  const req=request(url,{agent:false,family:4,signal:AbortSignal.timeout(12000),
   lookup:(_host,_options,callback)=>callback(null,address,4),headers:{"User-Agent":agent,Accept:"text/html, application/xhtml+xml, application/xml, text/xml, text/plain","Accept-Encoding":"identity"}},res=>{
   const status=res.statusCode??0,contentType=String(res.headers["content-type"]??"").split(";")[0].trim().toLowerCase();
   if(status!==200||!["text/html","application/xhtml+xml","application/xml","text/xml","text/plain","application/rss+xml","application/atom+xml"].includes(contentType)||
     (res.headers["content-encoding"]&&res.headers["content-encoding"]!=="identity")){
    res.destroy();resolve({status,body:"",contentType});return;
   }
   const chunks:Buffer[]=[];let size=0;
   res.on("data",(chunk:Buffer)=>{size+=chunk.length;if(size>MAX_BYTES){req.destroy(new Error(UNAVAILABLE));res.destroy();}else chunks.push(chunk);});
   res.on("end",()=>resolve({status,body:Buffer.concat(chunks).toString("utf8"),contentType}));
   res.on("error",reject);
  });
  req.on("error",reject);req.end();
 });
};

type Rule={allow:boolean;path:string};
type Robots={rules:Rule[];delay:number};
export function parseRobots(body:string,agent:string):Robots{
 const groups:{agents:string[];rules:Rule[];delay:number}[]=[];
 let group:{agents:string[];rules:Rule[];delay:number}|undefined,hasRules=false;
 for(const raw of body.split(/\r?\n/)){
  const line=raw.split("#")[0].trim(),i=line.indexOf(":");if(i<0)continue;
  const k=line.slice(0,i).trim().toLowerCase(),v=line.slice(i+1).trim();
  if(k==="user-agent"){
   if(!group||hasRules){group={agents:[],rules:[],delay:1000};groups.push(group);hasRules=false;}
   group.agents.push(v.toLowerCase());
  }else if(group){
   if(k==="allow"||k==="disallow"){hasRules=true;if(v)group.rules.push({allow:k==="allow",path:v});}
   if(k==="crawl-delay"){hasRules=true;const n=Number(v);if(Number.isFinite(n)&&n>=0)group.delay=Math.max(1000,n*1000);}
  }
 }
 const token=agent.split("/")[0].toLowerCase();
 const specificity=(g:typeof groups[number])=>Math.max(-1,...g.agents.map(a=>a==="*"?0:a&&token.includes(a)?a.length:-1));
 const best=Math.max(-1,...groups.map(specificity)),selected=groups.filter(g=>best>=0&&specificity(g)===best);
 return {rules:selected.flatMap(g=>g.rules),delay:Math.max(1000,...selected.map(g=>g.delay))};
}
export function robotsAllows(robots:Robots,u:URL):boolean{
 const path=u.pathname+u.search;
 const matched=robots.rules.filter(r=>{
  const end=r.path.endsWith("$"),p=end?r.path.slice(0,-1):r.path;
  const re=p.split("*").map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")).join(".*");
  return new RegExp("^"+re+(end?"$":"")).test(path);
 }).sort((a,b)=>b.path.replace(/[*$]/g,"").length-a.path.replace(/[*$]/g,"").length||Number(b.allow)-Number(a.allow));
 return !matched.length||matched[0].allow;
}
const hidden=new Set(["script","style","noscript","template","nav","footer","aside","svg","iframe","audio","video"]);
function children(n:HTML.Node):HTML.ChildNode[]{return "childNodes" in n?n.childNodes:[];}
function walk(n:HTML.Node,action:(n:HTML.Element)=>void){
 if("tagName" in n){if(hidden.has(n.tagName))return;action(n);}
 for(const c of children(n))walk(c,action);
}
function visible(n:HTML.Node):string{
 if(n.nodeName==="#text")return (n as HTML.TextNode).value;
 if("tagName" in n&&hidden.has(n.tagName))return "";
 return children(n).map(visible).join(" ").replace(/\s+/g," ").trim();
}
function links(page:WebPage):{url:string;label:string}[]{
 const out:{url:string;label:string}[]=[];
 if(/xml/.test(page.contentType)){
  let active="",value="",itemTitle="",itemLink="";
  try{
   const parser=new SaxesParser();
   parser.on("opentag",t=>{const n=t.name.toLowerCase().split(":").pop()!;if(["loc","link","title"].includes(n)){active=n;value="";if(n==="link"&&typeof t.attributes.href==="string")value=t.attributes.href;}if(n==="entry"||n==="item"){itemTitle="";itemLink="";}});
   parser.on("text",t=>{if(active)value+=t;});
   parser.on("closetag",t=>{const n=t.name.toLowerCase().split(":").pop()!;
    if(n===active){if(n==="loc")out.push({url:value.trim(),label:""});if(n==="link")itemLink=value.trim();if(n==="title")itemTitle=value.trim();active="";}
    if((n==="entry"||n==="item")&&itemLink)out.push({url:itemLink,label:itemTitle});
   });
   parser.write(page.body).close();
  }catch{return [];}
 }else if(page.contentType==="text/html"||page.contentType==="application/xhtml+xml"){
  walk(parse(page.body),n=>{if(n.tagName==="a"){const href=n.attrs.find(a=>a.name==="href")?.value;if(href)out.push({url:href,label:visible(n)});}});
 }
 return out;
}
// Discovery can reach sources outside the directory. Transport still validates
// public DNS, HTTPS, robots and request limits for every page.
export function researchPageUrl(raw:string,base?:URL):URL|null{
 try {
  const u=new URL(raw,base);
  return directUrl(u.href,[u.hostname]);
 }catch{return null;}
}

// Follow only relevant citations from an already read page, one hop from search.
export function linkedResearchPages(s:ResearchSubject,page:WebPage,base:URL):URL[]{
 return links(page).flatMap(l=>{
  const u=researchPageUrl(l.url,base);
  if(!u||u.href===base.href)return [];
  let path:string;try{path=decodeURIComponent(u.pathname).replace(/[-_]/g," ");}catch{return [];}
  return phrase(l.label+" "+path,s.title)?[u]:[];
 });
}
export function extractDirectCredits(s:ResearchSubject,page:WebPage,url:URL):Candidate[]{
 if(!["text/html","application/xhtml+xml"].includes(page.contentType)||page.status!==200)return [];
 const headings:string[]=[],blocks:string[]=[];
 walk(parse(page.body),n=>{if(/^h[1-3]$/.test(n.tagName))headings.push(visible(n));if(["p","li"].includes(n.tagName))blocks.push(visible(n));});
 const titleMatch=headings.some(h=>phrase(h,s.title));
 const fullHeading=headings.some(h=>matches(s,h));
 if(!titleMatch&&!blocks.some(t=>matches(s,t)))return [];
 const found=new Map<string,Candidate>();
 for(const b of blocks){
  if(!matches(s,b)&&!(fullHeading&&/^(?:producer|produced by)\s*:?\s+/i.test(b)))continue;
  // Retain only an explicit, bounded producer credit, not surrounding prose.
  for(const m of b.matchAll(/\b(?:produced\s+by\s+|producer\s*:\s*)([\p{L}\p{N}][\p{L}\p{N} .’'&-]{0,79}?)(?=\s*(?:[,;.!?]|$)|\s+(?:and\s+(?:the|is|was|has)|who|which|whose|with|for|from|at|on|and\s+released)\b)/giu)){
   const name=m[1].trim();if(name.length<2||name.split(/\s+/).length>7||/\b(?:the|a|an|music|song|track|album|production)\b/i.test(name))continue;
   const value="Producer: "+name;
   found.set(value,{provider:"web",objectId:digest(JSON.stringify([url.href,"credit",value])).slice(0,48),sourceRef:url.href,payloadSha:digest(page.body),fields:{credit:value},standing:"candidate"});
  }
 }
 return [...found.values()].slice(0,3);
}

export async function researchDirectWeb(s:ResearchSubject,io:ResearchIO,options:{domains:readonly string[];discoveryUrls:readonly string[];agent:string;maxRequests:number},transport:WebTransport=fetchPublicPage){
 let requests=0,discoveryReads=0,originalReads=0,originalTargets=0;
 const candidates:Candidate[]=[],robots=new Map<string,Robots|null>(),last=new Map<string,number>(),visited=new Set<string>();
 const get=async(u:URL,delay:number)=>{
  if(requests>=options.maxRequests)return null;
  const wait=(last.get(u.hostname)??0)+delay-Date.now();if(wait>0)await new Promise(r=>setTimeout(r,wait));
  requests++;last.set(u.hostname,Date.now());
  // Transport failures are source unavailability; authority/reservation failures propagate.
  return await io(1,async()=>{
   try{
    const page=await transport(u,options.agent);
    if(page.status!==200&&!(u.pathname==="/robots.txt"&&[404,410].includes(page.status)))console.error("MIZIZI_DIRECT_WEB_HTTP_"+page.status+" "+u.hostname);
    return page;
   }catch(error){
    const code=(error as {code?:unknown})?.code;
    console.error("MIZIZI_DIRECT_WEB_TRANSPORT_UNAVAILABLE "+u.hostname+(typeof code==="string"&&/^[A-Z0-9_]+$/.test(code)?" "+code:""));
    return null;
   }
  }) as WebPage|null;
 };
 const permitted=async(u:URL)=>{
  if(!robots.has(u.hostname)){
   const r=await get(new URL("/robots.txt",u),1000);
   robots.set(u.hostname,r&&(r.status===404||r.status===410)?{rules:[],delay:1000}:
    r?.status===200&&r.contentType==="text/plain"&&r.body.length>0?parseRobots(r.body,options.agent):null);
  }
  const rule=robots.get(u.hostname);
  if(!rule||rule.delay>15000||!robotsAllows(rule,u)){
   console.error("MIZIZI_DIRECT_WEB_ROBOTS_DENIED_OR_UNAVAILABLE "+u.hostname);
   return null;
  }
  return rule;
 };
 for(const raw of options.discoveryUrls){
  const index=directUrl(raw,options.domains);if(!index||requests>=options.maxRequests)continue;
  const rule=await permitted(index);if(!rule)continue;
  const page=await get(index,rule.delay);if(!page||page.status!==200||!page.body)continue;
  discoveryReads++;
  const targets=links(page).flatMap(l=>{
   const u=directUrl(l.url,options.domains,index);if(!u||u.href===index.href||visited.has(u.href))return [];
   let path:string;try{path=decodeURIComponent(u.pathname);}catch{return [];}
   return phrase(l.label+" "+path.replace(/[-_]/g," "),s.title)?[{u,score:matches(s,l.label)?1:0}]:[];
  }).sort((a,b)=>b.score-a.score);
  for(const {u} of targets){
   if(visited.has(u.href)||requests>=options.maxRequests)continue;
   visited.add(u.href);originalTargets++;
   const pageRule=await permitted(u);if(!pageRule)continue;
   const original=await get(u,pageRule.delay);if(!original||original.status!==200||!original.body||!["text/html","application/xhtml+xml"].includes(original.contentType))continue;
   originalReads++;
   candidates.push(...extractStructuredRecordingFactsV1(s,original,u),...extractDirectCredits(s,original,u));
   if(candidates.length>=3)break;
  }
  if(candidates.length)break;
 }
 if(!discoveryReads||(originalTargets>0&&!originalReads)){
  console.error("MIZIZI_DIRECT_WEB_UNAVAILABLE",JSON.stringify({requests,discoveryReads,originalTargets,originalReads}));
  throw new Error(UNAVAILABLE);
 }
 return [...new Map(candidates.map(c=>[c.objectId,c])).values()].slice(0,3);
}

