/** YouTube Data API v3: one-video, per-lease metadata only; no web scraping.
 * The real server must bind reviewed source/provider refs and an atomic
 * Google-project quota policy. Test seams are not enabled by the worker.
 */
import {createHash} from "node:crypto";
import https from "node:https";
import {lookup as dnsLookup} from "node:dns";
import {isIP} from "node:net";
const SHA=/^[a-f0-9]{64}$/,UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/,VIDEO=/^[A-Za-z0-9_-]{11}$/;
const HOST="www.googleapis.com",MAX_BYTES=131072,TIMEOUT_MS=10000,SOURCE_TTL=29*86400000;
const hash=(v)=>createHash("sha256").update(v).digest("hex");
const deny=(code)=>{throw Error("MIZIZI_YOUTUBE_"+code)};
const SAFE_UPSTREAM_ERRORS=new Set([
 "MIZIZI_YOUTUBE_DNS_LOOKUP_FAILED","MIZIZI_YOUTUBE_DNS_DENIED",
 "MIZIZI_YOUTUBE_HTTP_NON_200","MIZIZI_YOUTUBE_HTTP_REDIRECT_DENIED",
 "MIZIZI_YOUTUBE_HTTP_CONTENT_TYPE_DENIED","MIZIZI_YOUTUBE_TLS_CERTIFICATE_REJECTED",
 "MIZIZI_YOUTUBE_TRANSPORT_TIMEOUT","MIZIZI_YOUTUBE_CONNECTION_UNCONFIRMED",
 "MIZIZI_YOUTUBE_TRANSPORT_UNCONFIRMED","MIZIZI_YOUTUBE_RESPONSE_UNCONFIRMED",
 "MIZIZI_YOUTUBE_RESPONSE_BOUND",
]);
/** Only static, bounded categories and numeric HTTP status may leave this adapter. */
export function youtubeSafeUpstreamFailureV1(error){
 const message=typeof error?.message==="string"?error.message:"";
 if(/^MIZIZI_YOUTUBE_HTTP_STATUS_(?:4\d\d|5\d\d)$/.test(message)||SAFE_UPSTREAM_ERRORS.has(message))
  return message;
 return "MIZIZI_YOUTUBE_UPSTREAM_UNCONFIRMED";
}
/** No headers, bodies, destinations, or raw TLS/network exceptions are exposed. */
export function youtubeClassifyNodeFailureV1(error){
 const code=typeof error?.code==="string"?error.code:"";
 if(["ABORT_ERR","ETIMEDOUT","ESOCKETTIMEDOUT"].includes(code)||error?.name==="AbortError")return "TRANSPORT_TIMEOUT";
 if(["SELF_SIGNED_CERT_IN_CHAIN","UNABLE_TO_VERIFY_LEAF_SIGNATURE",
  "UNABLE_TO_GET_ISSUER_CERT_LOCALLY","DEPTH_ZERO_SELF_SIGNED_CERT",
  "CERT_HAS_EXPIRED","ERR_TLS_CERT_ALTNAME_INVALID"].includes(code))return "TLS_CERTIFICATE_REJECTED";
 if(["ECONNRESET","ECONNREFUSED","EHOSTUNREACH","ENETUNREACH","EPIPE"].includes(code))
  return "CONNECTION_UNCONFIRMED";
 return "TRANSPORT_UNCONFIRMED";
}
/** Central predicate used by the real response path and offline regressions. */
export function youtubeHttpFailureClassV1(status,location,contentType){
 if(location)return "HTTP_REDIRECT_DENIED";
 if(status!==200)return Number.isInteger(status)&&status>=400&&status<=599?
  "HTTP_STATUS_"+status:"HTTP_NON_200";
 if(!String(contentType??"").toLowerCase().startsWith("application/json"))
  return "HTTP_CONTENT_TYPE_DENIED";
 return null;
}
const obj=(v)=>!!v&&typeof v==="object"&&!Array.isArray(v);
const bounded=(v,max,min=1)=>typeof v==="string"&&v.length>=min&&v.length<=max&&v.trim()===v&&!/[\p{Cc}\p{Cf}]/u.test(v);
const clean=(v,max)=>typeof v==="string"?v.replace(/[\p{Cc}\p{Cf}]/gu," ").replace(/\s+/g," ").trim().slice(0,max):"";
const current=(now,s)=>Number.isFinite(Date.parse(s))&&Date.parse(s)>now;
const validScope=(s,now)=>obj(s)&&[s.jobId,s.caseId,s.workspaceId].every(v=>typeof v==="string"&&UUID.test(v))&&
 Number.isSafeInteger(s.expectedRevision)&&s.expectedRevision>0&&
 /^mizizi-chart:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(s.workerId)&&current(now,s.leaseExpiresAt);
const isVideo=(v)=>typeof v==="string"&&VIDEO.test(v);
export function youtubeWebHostDeniedV1(host){
 return typeof host==="string"&&(["youtube.com","youtu.be","youtube-nocookie.com","googlevideo.com","ytimg.com"]
 .some(s=>host.toLowerCase()===s||host.toLowerCase().endsWith("."+s))||
 ["youtubei.googleapis.com","youtube.googleapis.com","yt3.ggpht.com"].includes(host.toLowerCase()));
}
export function youtubeVerbatimOverlapV1(note,description){
 const norm=v=>String(v).normalize("NFKC").replace(/[\p{Cc}\p{Cf}]/gu," ").replace(/\s+/g," ").trim().toLowerCase();
 const a=norm(note),b=norm(description);
 for(let i=0;i+64<=b.length;i++)if(a.includes(b.slice(i,i+64)))return true;
 return false;
}
function publicIPv4(ip){
 if(isIP(ip)!==4)return false;
 const [a,b]=ip.split(".").map(Number);
 return !(a===0||a===10||a===127||a>=224||a===169&&b===254||
   a===172&&b>=16&&b<=31||a===192&&b===168||a===100&&b>=64&&b<=127||
   a===192&&b===0||a===198&&b>=18&&b<=19);
}
/** Fixed Google API host. DNS pinned to one public IPv4 for this request;
 * TLS identity still validated against www.googleapis.com. No redirects.
 */
export async function youtubeGoogleTransportV1(url,apiKey){
 const u=new URL(url);
 if(u.origin!=="https://"+HOST||!["/youtube/v3/videos","/youtube/v3/search"].includes(u.pathname)||
  u.username||u.password||u.hash||u.port||!bounded(apiKey,512,16))deny("TARGET_DENIED");
 let ips;try{ips=await new Promise((resolve,reject)=>dnsLookup(HOST,{family:4,all:true},
  (e,records)=>e?reject(e):resolve(records)));}catch{deny("DNS_LOOKUP_FAILED")}
 const ip=ips.find(a=>publicIPv4(a.address))?.address;
 if(!ip)deny("DNS_DENIED");
 return await new Promise((resolve,reject)=>{
  let settled=false;
  const fail=code=>{if(!settled){settled=true;reject(Error("MIZIZI_YOUTUBE_"+code))}};
  const req=https.request(u,{method:"GET",hostname:HOST,servername:HOST,
   agent:false,rejectUnauthorized:true,signal:AbortSignal.timeout(TIMEOUT_MS),
   lookup:(_h,_opts,callback)=>callback(null,ip,4),
   headers:{"X-Goog-Api-Key":apiKey,Accept:"application/json","Accept-Encoding":"identity"}},res=>{
    const httpFailure=youtubeHttpFailureClassV1(
      res.statusCode,res.headers.location,res.headers["content-type"]);
    if(httpFailure){res.resume();fail(httpFailure);return;}
    let bytes=0;const pieces=[];
    res.on("data",chunk=>{bytes+=chunk.length;if(bytes>MAX_BYTES){req.destroy();fail("RESPONSE_BOUND");return;}pieces.push(chunk)});
    res.on("end",()=>{if(!settled){settled=true;resolve(Buffer.concat(pieces,bytes).toString("utf8"))}});
    res.on("error",()=>fail("RESPONSE_UNCONFIRMED"));
   });
  req.on("error",error=>fail(youtubeClassifyNodeFailureV1(error)));req.end();
 });
}
function itemsOf(raw){
 if(typeof raw!=="string"||Buffer.byteLength(raw)>MAX_BYTES)deny("RESPONSE_BOUND");
 let result;try{result=JSON.parse(raw)}catch{deny("RESPONSE_INVALID")}
 if(!obj(result)||!Array.isArray(result.items)||result.items.length>1||
    result.items.some(v=>!obj(v)||"statistics" in v))deny("RESPONSE_SHAPE");
 return result.items;
}
/** No source/provider approval is inferred merely from a passing callback.
 * The server supplies real issuer + current-custody checks independently.
 */
export function createDeskYouTubeDataApiV1(options){
 if(!obj(options)||!bounded(options.apiKey,512,16)||!SHA.test(options.credentialSha256)||
   hash(options.apiKey)!==options.credentialSha256||typeof options.authorize!=="function"||
   typeof options.quota?.quote!=="function"||typeof options.quota.reserve!=="function"||
   typeof options.quota.consume!=="function"||typeof options.approveInterpretation!=="function")
   deny("CONFIG_DENIED");
 const now=options.now??Date.now,transport=options.transport??youtubeGoogleTransportV1;
 if(typeof transport!=="function")deny("TRANSPORT_DENIED");
 async function run(req){
  const s=req?.scope;
  if(!validScope(s,now())||!SHA.test(req.observationSha256)||!SHA.test(req.membershipSha256)||
     !SHA.test(req.sourceReviewSha256)||!SHA.test(req.providerReviewSha256)||
     !["search_list","videos_list"].includes(req.operation))deny("SCOPE_DENIED");
  const resource=req.operation==="videos_list"?"youtube_video_list":"youtube_search_list";
  let videoId=null,params=new URLSearchParams();
  if(req.operation==="videos_list"){
   if(!isVideo(req.videoId)||req.title!==undefined||req.artist!==undefined)deny("VIDEO_ID");
   videoId=req.videoId;
   params.set("part","snippet,contentDetails");params.set("id",videoId);
   params.set("fields","items(id,snippet(title,description,channelId,channelTitle,publishedAt),contentDetails(duration))");
  }else{
   if(req.videoId!==undefined||!bounded(req.title,220)||!bounded(req.artist,220))deny("QUERY_DENIED");
   params.set("part","snippet");params.set("type","video");params.set("maxResults","1");
   params.set("q",req.title+" "+req.artist);
   params.set("fields","items(id(videoId),snippet(channelId,channelTitle,publishedAt))");
  }
  const endpoint=req.operation==="videos_list"?"videos":"search";
  const url="https://"+HOST+"/youtube/v3/"+endpoint+"?"+params;
  const binding={scope:s,resource,operation:req.operation,observationSha256:req.observationSha256,
   membershipSha256:req.membershipSha256,credentialSha256:options.credentialSha256,
   sourceReviewSha256:req.sourceReviewSha256,providerReviewSha256:req.providerReviewSha256,
   ...(videoId?{videoId}:{title:req.title,artist:req.artist}),endpoint:"/youtube/v3/"+endpoint};
  const requestSha256=hash(JSON.stringify(binding)),grant=await options.authorize(binding,requestSha256);
  if(!obj(grant)||grant.allowed!==true||grant.requestSha256!==requestSha256||
     !bounded(grant.policyRef,300,8)||!current(now(),grant.validUntil)||
     Date.parse(grant.validUntil)>Date.parse(s.leaseExpiresAt))deny("AUTHORITY_DENIED");
  const qbind={scope:s,resource,requestSha256,accountFingerprint:options.credentialSha256,model:null};
  const quote=await options.quota.quote(qbind);
  if(!obj(quote)||quote.resource!==resource||quote.requestSha256!==requestSha256||
     quote.units!==1||quote.maximumCostMicrousd!==0||!current(now(),quote.validUntil))deny("QUOTA_DENIED");
  const res=await options.quota.reserve(qbind,quote);
  if(!obj(res)||!UUID.test(res.reservationId)||res.requestSha256!==requestSha256||
     res.resource!==resource||res.units!==1||!current(now(),res.validUntil))deny("RESERVATION_DENIED");
  if(await options.quota.consume(res,options.credentialSha256)!==true)deny("CONSUME_DENIED");
  // All failures from here forward count as an already consumed unit.
  let raw;try{raw=await transport(url,options.apiKey)}catch(error){
   throw Error(youtubeSafeUpstreamFailureV1(error));
  }
  const items=itemsOf(raw),retrievedAt=new Date(now()).toISOString();
  const expiresAt=new Date(Math.min(Date.parse(s.leaseExpiresAt),now()+SOURCE_TTL)).toISOString();
  const base={contract:"mizizi.youtube_data_api_receipt.v1",requestSha256,
   quotaReservationId:res.reservationId,endpoint:"/youtube/v3/"+endpoint,retrievedAt,expiresAt,
   responseSha256:hash(raw),rawPersisted:false,quotaBucket:resource,quotaUnitsConsumed:1};
  raw=undefined;
  if(req.operation==="search_list"){
   if(!items.length)return {...base,kind:"no_video_lead"};
   const lead={videoId:items[0]?.id?.videoId,channelId:clean(items[0]?.snippet?.channelId,100)};
   if(!isVideo(lead.videoId)||!/^UC[A-Za-z0-9_-]{22}$/.test(lead.channelId))deny("SEARCH_SHAPE");
   return {...base,kind:"unverified_video_lead",lead};
  }
  const video=items[0];if(!video||video.id!==videoId||!obj(video.snippet))deny("VIDEO_SHAPE");
  const channelId=clean(video.snippet.channelId,100);
  if(!/^UC[A-Za-z0-9_-]{22}$/.test(channelId)||!clean(video.snippet.channelTitle,200))deny("CHANNEL_SHAPE");
  const rawDescription=typeof video.snippet.description==="string"?video.snippet.description:"";
  const description=clean(rawDescription,12000),descriptionSha256=hash(description);
  const approved=await options.approveInterpretation({scope:s,videoId,channelId,requestSha256,
   responseSha256:base.responseSha256,descriptionSha256,
   sourceReviewSha256:req.sourceReviewSha256,providerReviewSha256:req.providerReviewSha256,
   credentialSha256:options.credentialSha256});
  const canConsult=obj(approved)&&approved.allowed===true&&approved.requestSha256===requestSha256&&
    current(now(),approved.validUntil)&&Date.parse(approved.validUntil)<=Date.parse(s.leaseExpiresAt);
  const match=rawDescription.match(/(?:^|\n)Provided to YouTube by[ \t]+([^\n]{1,160})/i);
  const receipt=Object.freeze({...base,kind:"single_video_attributed_claim",
   videoId,channelId,publicationSemantics:"video_upload_not_original_release",descriptionSha256,
   claimSemantics:match?"distributor_lineage_not_independent":"uploader_claim_unverified"});
  const consultation=canConsult?Object.freeze({videoId,channelId,
   sourceReviewSha256:req.sourceReviewSha256,providerReviewSha256:req.providerReviewSha256,
   text:description.slice(0,4000),videoPublishedAt:clean(video.snippet.publishedAt,40),
   ...(match?{distributorLabel:clean(match[1],160)}:{}),expiresAt}):null;
  return Object.freeze({receipt,consultation});
 }
 return Object.freeze({run});
}
export function createYouTubeOriginalNoteV1(receipt,consultation,statement){
 if(receipt?.contract!=="mizizi.youtube_data_api_receipt.v1"||
    receipt.kind!=="single_video_attributed_claim"||!isVideo(receipt.videoId)||
    !/^UC[A-Za-z0-9_-]{22}$/.test(receipt.channelId)||!bounded(statement,1200,12)||
    consultation?.videoId!==receipt.videoId||consultation?.channelId!==receipt.channelId||
    !bounded(consultation?.text,4000)||youtubeVerbatimOverlapV1(statement,consultation.text))
   deny("NOTE_UNVERIFIED_OR_COPY");
 return Object.freeze({contract:"mizizi.youtube_original_fact_note.v1",
  videoId:receipt.videoId,channelId:receipt.channelId,observedAt:receipt.retrievedAt,
  sourceType:"youtube_data_api_single_video",verified:false,claimSemantics:receipt.claimSemantics,
  publicationSemantics:"video_upload_not_original_release",originalStatement:statement});
}
