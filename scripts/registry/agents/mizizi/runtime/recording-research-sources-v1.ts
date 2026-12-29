/** Research sources return private candidates, not assertions of identity or
 * display authority. Only public chart labels leave WAKILISHA; no media fetched. */
import { createHash } from "node:crypto";
import { researchBraveWeb } from "./recording-brave-web-v1";
import { directUrl, researchDirectWeb } from "./recording-direct-web-v1";
import { appleMusicCatalogSong, appleMusicCatalogSearch, parseAppleMusicSongV1 } from "./run-recording-apple-music-pilot-v1";

export const RESEARCH_PROVIDERS = ["apple_music","spotify","musicbrainz","youtube","web"] as const;
export type Provider = typeof RESEARCH_PROVIDERS[number];
export type Fields = Record<string,string|number|boolean>;
export type SourcePolicy = Readonly<{ allowedDomains?:readonly string[]; discoveryUrls?:readonly string[] }>;
export type IsrcEvidenceRule = Readonly<{
 sourceRef?:string; provider?:"apple_music"|"spotify"|"musicbrainz"|"youtube"; originGroup:string;
 sourceClass:"primary_authority"|"independent_reporting"|"lead";
}>;
export type RecordingResearchPolicy = Readonly<{ isrcEvidenceRules?:readonly IsrcEvidenceRule[]; sources:Partial<Record<Provider,SourcePolicy>>; webModel?:string; webMode?:"direct_v1"|"brave_v1"; webUserAgent?:string; musicbrainzUserAgent:string }>;
export type ResearchSubject = Readonly<{ title:string; artist:string; dimensions?:readonly string[]; leads:readonly {provider:string;objectId:string}[]; assertions:readonly {field:string;value:unknown}[]; researchIsrc?:string }>;
export type Candidate = Readonly<{ provider:Provider; objectId:string; sourceRef:string; payloadSha:string; fields:Fields; standing:"candidate"|"conflict"; sourceClass?:"lead" }>;
export type ResearchIO = (units:number, task:()=>Promise<unknown>)=>Promise<unknown>;
export const sha = (x:unknown)=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
export function obj(x:unknown):Record<string,unknown>{
 return x!==null&&typeof x==="object"&&!Array.isArray(x)?x as Record<string,unknown>:{};
}
const rows=(x:unknown)=>Array.isArray(x)?x.map(obj):[];
const norm=(x:unknown)=>String(x??"").normalize("NFKC").toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g," ").trim();
const text=(x:unknown)=>typeof x==="string"&&x.trim().length>0&&x.length<=500&&!/https?:\/\/|<[^>]*>/i.test(x)?x.trim():null;
const fields=(x:Record<string,unknown>):Fields=>Object.fromEntries(Object.entries(x).flatMap<[string,string|number|boolean]>(([k,v])=>{
 if(typeof v==="boolean")return [[k,v]];
 if(typeof v==="number"&&Number.isSafeInteger(v)&&v>0&&v<=999999999)return [[k,v]];
 const s=text(v);return s?[[k,s]]:[];
})) as Fields;
const exact=(s:ResearchSubject,f:Fields)=>norm(s.title)===norm(f.title)&&norm(s.artist)===norm(f.artist);
const safeId=(x:unknown)=>typeof x==="string"&&/^[A-Za-z0-9:_-]{4,128}$/.test(x);
export function sourceUrl(x:unknown):string|null{
 if(typeof x!=="string"||x.length>500)return null;
 try {
  const u=new URL(x);
  if(u.protocol!=="https:"||u.username||u.password||u.port||!u.hostname.includes(".")
     ||u.hostname.endsWith(".local")||/^\d+\./.test(u.hostname))return null;
  u.hash="";
  for(const k of [...u.searchParams.keys()]){
    if(/token|secret|password|auth|signature|api.?key/i.test(k))return null;
    if(/^utm_|^(fbclid|gclid)$/i.test(k))u.searchParams.delete(k);
  }
  const result=u.toString();
  return result.length<=500&&!/[\s@#]/.test(result)?result:null;
 }catch{return null;}
}
/** Private provider references only. Never fetch media or infer usage rights. */
function mediaRef(provider:Provider,kind:"artworkRef"|"previewRef",raw:unknown):string|undefined{
 if(typeof raw!=="string"||raw.length>500)return undefined;
 try{
  const u=new URL(raw);
  if(u.protocol!=="https:"||u.username||u.password||u.port||u.search||u.hash||/[\s@?#]/.test(raw))return undefined;
  const host=u.hostname;
  const apple=host==="mzstatic.com"||host.endsWith(".mzstatic.com");
  const allowed=provider==="apple_music"?(apple||(kind==="previewRef"&&(host==="apple.com"||host.endsWith(".apple.com")))):
   provider==="spotify"&&host===(kind==="artworkRef"?"i.scdn.co":"p.scdn.co");
  return allowed?u.href:undefined;
 }catch{return undefined;}
}
function candidate(provider:Provider,id:unknown,url:unknown,raw:unknown,f:Fields,standing:Candidate["standing"]):Candidate|null{
 const ref=sourceUrl(url);
 return safeId(id)&&ref&&Object.keys(f).length?{provider,objectId:String(id),sourceRef:ref,payloadSha:sha(raw),fields:f,standing}:null;
}
const list=(xs:(Candidate|null)[])=>xs.filter((x):x is Candidate=>x!==null);
function leadIds(s:ResearchSubject,p:Provider){return [...new Set(s.leads.filter(x=>x.provider===p&&safeId(x.objectId)).map(x=>x.objectId))].slice(0,2);}
async function getJson(url:string|URL,init:RequestInit={},ms=12000):Promise<unknown>{
 const r=await fetch(url,{...init,redirect:"error",signal:AbortSignal.timeout(ms)});
 if(!r.ok)throw new Error("MIZIZI_SOURCE_HTTP_"+r.status);
 return r.json();
}
export async function researchApple(s:ResearchSubject,io:ResearchIO,env:NodeJS.ProcessEnv=process.env):Promise<Candidate[]>{
 const ids=leadIds(s,"apple_music").filter(x=>/^\d{4,24}$/.test(x));
 const verifiedIsrc=s.assertions.find(x=>x.field==="isrc"&&typeof x.value==="string"&&/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/i.test(x.value));
 const normalizedResearchIsrc=typeof s.researchIsrc==="string"?s.researchIsrc.trim().replace(/[-\s]/g,"").toUpperCase():undefined;
 const researchIsrc=normalizedResearchIsrc&&/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(normalizedResearchIsrc)?normalizedResearchIsrc:undefined;
 const isrc=researchIsrc??(verifiedIsrc?String(verifiedIsrc.value).trim().toUpperCase():undefined);
 const raw:unknown[]=[];
 if(ids.length){for(const id of ids)raw.push(await io(1,()=>appleMusicCatalogSong(id,env)));}
 else raw.push(await io(1,()=>appleMusicCatalogSearch(s.title,s.artist,env,isrc)));
 const found:Candidate[]=[];
 for(const body of raw){
  const root=obj(body);
  const songs=ids.length?rows(root.data):rows(obj(obj(root.results).songs).data);
  for(const song of songs){
   if(!safeId(song.id)||!/^\d{4,24}$/.test(String(song.id)))continue;
   const parsed=parseAppleMusicSongV1({data:[song],included:root.included},String(song.id));
   const attr=obj(song.attributes);
   const f=fields({title:parsed.title,artist:parsed.artist,isrc:parsed.isrc,releaseTitle:parsed.releaseTitle,
    releaseDate:parsed.releaseDate,releaseType:parsed.releaseType,releaseUpc:parsed.releaseUpc,label:parsed.label,
    durationMs:parsed.durationMs,artworkAvailable:!!parsed.artworkUrl,
    previewAvailable:!!parsed.previewUrl,destinationAvailable:!!parsed.providerUrl,
    trackNumber:parsed.trackNumber??attr.trackNumber,discNumber:parsed.discNumber??attr.discNumber,composer:parsed.composer,
    releaseDetailsChecked:true,creditsChecked:true});
   const artwork=mediaRef("apple_music","artworkRef",parsed.artworkUrl);
   const preview=mediaRef("apple_music","previewRef",parsed.previewUrl);
   if(artwork)f.artworkRef=artwork;
   if(preview)f.previewRef=preview;
   if(parsed.artist)f.credit="Artist: "+parsed.artist;
   const matched=exact(s,f),isrcMatched=!!isrc&&typeof f.isrc==="string"&&f.isrc.trim().toUpperCase()===isrc;
   if(!matched&&!isrcMatched&&!ids.includes(String(song.id)))continue;
   const c=candidate("apple_music",song.id,parsed.providerUrl||"https://music.apple.com/ke/song/"+song.id,ids.length?body:song,f,matched&&(!isrc||isrcMatched)?"candidate":"conflict");
   if(c)found.push(c);
  }
 }
 return found.slice(0,3);
}
let spotifyToken:{token:string;expires:number}|undefined;
export async function researchSpotify(s:ResearchSubject,io:ResearchIO,env:NodeJS.ProcessEnv):Promise<Candidate[]>{
 if(!spotifyToken||spotifyToken.expires<=Date.now()){
  const id=env.SPOTIFY_CLIENT_ID,secret=env.SPOTIFY_CLIENT_SECRET;
  if(!id||!secret)throw new Error("MIZIZI_SPOTIFY_NOT_CONFIGURED");
  const auth=obj(await io(1,()=>getJson("https://accounts.spotify.com/api/token",{
    method:"POST",headers:{Authorization:"Basic "+Buffer.from(id+":"+secret).toString("base64"),"Content-Type":"application/x-www-form-urlencoded"},body:"grant_type=client_credentials"})));
  if(typeof auth.access_token!=="string")throw new Error("MIZIZI_SPOTIFY_TOKEN_UNAVAILABLE");
  spotifyToken={token:auth.access_token,expires:Date.now()+Math.max(0,Math.min(3000,Number(auth.expires_in)||0)-30)*1000};
 }
 const headers={Authorization:"Bearer "+spotifyToken.token,Accept:"application/json"};
 const ids=leadIds(s,"spotify").filter(x=>/^[A-Za-z0-9]{22}$/.test(x));
 const url=new URL("https://api.spotify.com/v1/search");
 url.searchParams.set("q",s.title+" "+s.artist);url.searchParams.set("type","track");url.searchParams.set("market","KE");url.searchParams.set("limit","5");
 const raw:unknown[]=[];
 if(ids.length){for(const id of ids)raw.push(await io(1,()=>getJson("https://api.spotify.com/v1/tracks/"+id+"?market=KE",{headers})));}
 else raw.push(await io(1,()=>getJson(url,{headers})));
 return list(raw.flatMap(body=>(ids.length?[obj(body)]:rows(obj(obj(body).tracks).items)).map(song=>{
  const album=obj(song.album),f=fields({title:song.name,artist:rows(song.artists).map(a=>a.name).join(" & "),
   isrc:obj(song.external_ids).isrc,releaseTitle:album.name,releaseDate:album.release_date,releaseType:album.album_type,
   durationMs:song.duration_ms,trackNumber:song.track_number,discNumber:song.disc_number,
   releaseUpc:obj(album.external_ids).upc,releaseDetailsChecked:true,creditsChecked:true,artworkAvailable:rows(album.images).length>0,previewAvailable:typeof song.preview_url==="string",
   destinationAvailable:typeof obj(song.external_urls).spotify==="string"});
  const artwork=mediaRef("spotify","artworkRef",obj(rows(album.images)[0]).url);
  const preview=mediaRef("spotify","previewRef",song.preview_url);
  if(artwork)f.artworkRef=artwork;
  if(preview)f.previewRef=preview;
  if(typeof f.artist==="string")f.credit="Artist: "+f.artist;
  if(!exact(s,f)&&!ids.includes(String(song.id)))return null;
  return candidate("spotify",song.id,obj(song.external_urls).spotify||"https://open.spotify.com/track/"+song.id,song,f,exact(s,f)?"candidate":"conflict");
 }))).slice(0,3);
}
export async function researchMusicBrainz(s:ResearchSubject,io:ResearchIO,policy:RecordingResearchPolicy,isrc?:string):Promise<Candidate[]>{
 const url=new URL("https://musicbrainz.org/ws/2/recording/");
 const quote=(v:string)=>v.replace(/[\\"]/g,"\\$&");
 url.searchParams.set("query",isrc&&/^[A-Za-z0-9]{12}$/.test(isrc)?"isrc:"+isrc:'recording:"'+quote(s.title)+'" AND artist:"'+quote(s.artist)+'"');
 url.searchParams.set("fmt","json");url.searchParams.set("limit","5");
 const headers={"User-Agent":policy.musicbrainzUserAgent,Accept:"application/json"};
 const result=obj(await io(1,()=>getJson(url,{headers})));
 return list(rows(result.recordings).map(song=>{
  const rs=rows(song.releases), artists=rows(song["artist-credit"]);
  const f=fields({title:song.title,artist:artists.map(a=>String(a.name??obj(a.artist).name??"")+String(a.joinphrase??"")).join(""),
    isrc:Array.isArray(song.isrcs)&&song.isrcs.length===1?song.isrcs[0]:null,durationMs:song.length,
    releaseTitle:rs.length===1?rs[0].title:null,releaseDate:rs.length===1?rs[0].date:null,
    releaseUpc:rs.length===1?rs[0].barcode:null,releaseDetailsChecked:true,creditsChecked:true});
  if(typeof f.artist==="string")f.credit="Artist: "+f.artist;
  if(!exact(s,f)||typeof song.id!=="string"||!/^[-a-f0-9]{36}$/.test(song.id))return null;
  return candidate("musicbrainz",song.id,"https://musicbrainz.org/recording/"+song.id,song,f,"candidate");
 })).slice(0,3);
}

/** YouTube is a lead source only. Search results are held in memory for the
 * current job, never written as YouTube API Data. Only an explicitly labelled
 * ISRC is passed to Apple for an independent catalogue lookup. */
export async function researchYouTube(s:ResearchSubject,io:ResearchIO,env:NodeJS.ProcessEnv=process.env):Promise<Candidate[]>{
 const key=env.YOUTUBE_API_KEY;
 if(!key)throw new Error("MIZIZI_YOUTUBE_NOT_CONFIGURED");
 const url=new URL("https://youtube.googleapis.com/youtube/v3/search");
 url.searchParams.set("part","snippet");url.searchParams.set("type","video");
 url.searchParams.set("maxResults","5");url.searchParams.set("regionCode","KE");
 url.searchParams.set("q",s.title+" "+s.artist);
 url.searchParams.set("fields","items(id/videoId,snippet(description))");
 url.searchParams.set("key",key);
 const payload=obj(await io(1,async()=>{
  const response=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(12000),headers:{Accept:"application/json"}});
  const body=obj(await response.json().catch(()=>({})));
  if(!response.ok){
   const reasons=rows(obj(body.error).errors).map(x=>String(x.reason??""));
   if(reasons.some(x=>["quotaExceeded","dailyLimitExceeded","rateLimitExceeded"].includes(x)))
    throw new Error("MIZIZI_YOUTUBE_QUOTA_EXHAUSTED");
   throw new Error("MIZIZI_YOUTUBE_HTTP_"+response.status);
  }
  return body;
 }));
 const found:Candidate[]=[];
 for(const item of rows(payload.items)){
  const id=obj(item.id).videoId;
  if(typeof id!=="string"||! /^[A-Za-z0-9_-]{11}$/.test(id))continue;
  const description=obj(item.snippet).description;
  // Do not retain title, channel, description, statistics or the API payload.
  // A code is only a lead until Apple or another classified source confirms it.
  const match=typeof description==="string"?description.match(/\bISRC\s*[:#-]?\s*([A-Z]{2}[A-Z0-9]{3}[0-9]{7})\b/i):null;
  if(!match)continue;
  const raw={videoId:id,isrc:match[1].toUpperCase()};
  found.push({provider:"youtube",objectId:id,sourceRef:"https://www.youtube.com/watch?v="+id,
   payloadSha:sha(raw),fields:{isrc:raw.isrc},standing:"candidate",sourceClass:"lead"});
 }
 // One lead is enough to trigger an independent catalogue re-query. Avoid
 // spending more quota or carrying multiple transient identifiers per job.
 return found.slice(0,1);
}

/** Brave supplies discovery leads. Publisher pages supply evidence. */
export async function researchWeb(s:ResearchSubject,io:ResearchIO,policy:RecordingResearchPolicy,maxRequests:number,env:NodeJS.ProcessEnv=process.env):Promise<Candidate[]>{
 if(!policy.webUserAgent)throw new Error("MIZIZI_WEB_DIRECT_POLICY_REQUIRED");
 if(policy.webMode==="brave_v1")return researchBraveWeb(s,io,{domains:policy.sources.web?.allowedDomains??[],
  agent:policy.webUserAgent,maxRequests,key:env.MIZIZI_BRAVE_SEARCH_API_KEY});
 if(policy.webMode!=="direct_v1")throw new Error("MIZIZI_WEB_DIRECT_POLICY_REQUIRED");
 return researchDirectWeb(s,io,{domains:policy.sources.web?.allowedDomains??[],
  discoveryUrls:policy.sources.web?.discoveryUrls??[],agent:policy.webUserAgent,maxRequests});
}

export function parsePolicy(raw:unknown):RecordingResearchPolicy{
 const v=obj(raw),sources=obj(v.sources),result:Partial<Record<Provider,SourcePolicy>>={};
 for(const p of Object.keys(sources)){
  if(!RESEARCH_PROVIDERS.includes(p as Provider))throw new Error("MIZIZI_UNKNOWN_RESEARCH_SOURCE");
  const entry=obj(sources[p]);
  if(Object.keys(entry).some(k=>k!=="allowedDomains"&&k!=="discoveryUrls"))throw new Error("MIZIZI_INVALID_RESEARCH_SOURCE_CONFIG");
  const domains=Array.isArray(entry.allowedDomains)?entry.allowedDomains:[];
  if(p==="web"&&(!domains.length||domains.length>100||domains.some(d=>typeof d!=="string"||!/^[a-z0-9][a-z0-9.-]+\.[a-z]{2,}$/.test(d))))throw new Error("MIZIZI_WEB_RESEARCH_DOMAINS_REQUIRED");
  const discovery=Array.isArray(entry.discoveryUrls)?entry.discoveryUrls:[];
  if(p==="web"&&v.webMode==="direct_v1"&&(!discovery.length||discovery.length>20||
    discovery.some(u=>typeof u!=="string"||!directUrl(u,domains as string[]))))throw new Error("MIZIZI_WEB_DISCOVERY_REQUIRED");
  result[p as Provider]={...(p==="web"?{allowedDomains:[...new Set(domains as string[])].sort(),
    ...(v.webMode==="direct_v1"?{discoveryUrls:[...new Set(discovery as string[])].sort()}: {})}: {})};
 }
 if(!result.web)throw new Error("MIZIZI_WEB_RESEARCH_DOMAINS_REQUIRED");
 if(result.youtube&&!result.apple_music)throw new Error("MIZIZI_YOUTUBE_CONFIRMATION_SOURCE_REQUIRED");
 if(v.webMode==="direct_v1"||v.webMode==="brave_v1"){
  if(typeof v.webUserAgent!=="string"||!/^WAKILISHAResearch\/1\.0 \(https:\/\/wakilisha\.africa\)$/.test(v.webUserAgent))throw new Error("MIZIZI_WEB_USER_AGENT_REQUIRED");
 }else if(v.webMode!==undefined||typeof v.webModel!=="string"||!/^claude-[a-z0-9.-]+$/.test(v.webModel))throw new Error("MIZIZI_WEB_DIRECT_POLICY_REQUIRED");
 if(result.musicbrainz&&(typeof v.musicbrainzUserAgent!=="string"||v.musicbrainzUserAgent.length<12))throw new Error("MIZIZI_MUSICBRAINZ_USER_AGENT_REQUIRED");
 let rules: IsrcEvidenceRule[]|undefined;
 if(v.isrcEvidenceRules!==undefined){
  if(!Array.isArray(v.isrcEvidenceRules)||v.isrcEvidenceRules.length<1||v.isrcEvidenceRules.length>1000)
   throw new Error("MIZIZI_ISRC_SOURCE_RULES_INVALID");
  rules=v.isrcEvidenceRules.map(raw=>{
   const r=obj(raw), ref=sourceUrl(r.sourceRef);
   const provider=typeof r.provider==="string"&&["apple_music","spotify","musicbrainz","youtube"].includes(r.provider)
    ? r.provider as IsrcEvidenceRule["provider"]:undefined;
   if((r.sourceRef!==undefined&&(!ref||ref!==r.sourceRef))||(r.provider!==undefined&&!provider)
    ||Boolean(ref)===Boolean(provider)||typeof r.originGroup!=="string"||!/^[A-Za-z0-9:_-]{4,128}$/.test(r.originGroup)
    ||!["primary_authority","independent_reporting","lead"].includes(String(r.sourceClass)))
    throw new Error("MIZIZI_ISRC_SOURCE_RULES_INVALID");
   return {...(ref?{sourceRef:ref}:{provider}),originGroup:r.originGroup,sourceClass:r.sourceClass as IsrcEvidenceRule["sourceClass"]};
  });
  const selector=(r:IsrcEvidenceRule)=>r.sourceRef?"url:"+r.sourceRef:"provider:"+r.provider;
  if(new Set(rules.map(selector)).size!==rules.length)throw new Error("MIZIZI_ISRC_SOURCE_RULES_INVALID");
  if(rules.some(r=>r.provider==="youtube"&&r.sourceClass!=="lead"))
   throw new Error("MIZIZI_YOUTUBE_SOURCE_MUST_BE_LEAD");
  rules.sort((a,b)=>selector(a)<selector(b)?-1:selector(a)>selector(b)?1:0);
 }
 if(result.youtube&&!rules?.some(r=>r.provider==="youtube"&&r.sourceClass==="lead"))
  throw new Error("MIZIZI_YOUTUBE_SOURCE_MUST_BE_LEAD");
 return {sources:Object.fromEntries(RESEARCH_PROVIDERS.filter(p=>result[p]).map(p=>[p,result[p]!])) as RecordingResearchPolicy["sources"],...(v.webMode==="direct_v1"?{webMode:"direct_v1" as const,webUserAgent:v.webUserAgent as string}:v.webMode==="brave_v1"?{webMode:"brave_v1" as const,webUserAgent:v.webUserAgent as string}:{webModel:v.webModel as string}),musicbrainzUserAgent:String(v.musicbrainzUserAgent??""),...(rules?{isrcEvidenceRules:rules}:{})};
}

