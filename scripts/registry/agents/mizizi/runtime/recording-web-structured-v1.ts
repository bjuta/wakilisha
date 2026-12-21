import {createHash} from "node:crypto";
import {parse,type DefaultTreeAdapterTypes as HTML} from "parse5";
import type {Candidate,Fields,ResearchSubject} from "./recording-research-sources-v1";
import type {WebPage} from "./recording-direct-web-v1";

const norm=(v:string)=>v.normalize("NFKC").toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/g," ").trim();
const object=(v:unknown):Record<string,unknown>=>v!==null&&typeof v==="object"&&!Array.isArray(v)?v as Record<string,unknown>:{};
const text=(v:unknown):string|undefined=>typeof v==="string"&&v.trim().length>0&&v.length<=500&&!/https?:\/\/|[<>]/i.test(v)?v.trim():undefined;
const hash=(v:string)=>createHash("sha256").update(v).digest("hex");
const children=(n:HTML.Node):HTML.Node[]=>"childNodes" in n?n.childNodes:[];
function duration(v:unknown):number|undefined{
 if(typeof v!=="string")return;
 const m=/^PT(?:(\d{1,3})H)?(?:(\d{1,3})M)?(?:(\d{1,4}(?:\.\d{1,3})?)S)?$/i.exec(v);
 if(!m)return;
 const ms=Math.round(((Number(m[1])||0)*3600+(Number(m[2])||0)*60+(Number(m[3])||0))*1000);
 return ms>0&&ms<=999999999?ms:undefined;
}
/** Extract only explicitly described, identity-bound MusicRecording nodes.
 * A publisher's metadata is evidence for review, never publication authority. */
export function extractStructuredRecordingFactsV1(s:ResearchSubject,page:WebPage,url:URL):Candidate[]{
 if(page.status!==200||!["text/html","application/xhtml+xml"].includes(page.contentType))return [];
 const found:Candidate[]=[];let scripts=0,nodes=0;
 const inspect=(v:unknown,depth:number)=>{
  if(depth>5||++nodes>300||found.length>=3)return;
  if(Array.isArray(v)){for(const x of v.slice(0,100))inspect(x,depth+1);return;}
  const o=object(v),types=Array.isArray(o["@type"])?o["@type"]:[o["@type"]];
  if(types.some(t=>t==="MusicRecording"||t==="https://schema.org/MusicRecording")){
   const title=text(o.name),artists=Array.isArray(o.byArtist)?o.byArtist:[o.byArtist];
   const names=artists.map(a=>text(object(a).name??a)).filter((a):a is string=>!!a);
   const artist=names.join(" & ");
   if(title&&artist&&norm(title)===norm(s.title)&&norm(artist)===norm(s.artist)){
    const f:Fields={title,artist,releaseDetailsChecked:true,creditsChecked:true};
    const code=text(o.isrcCode)?.replace(/[-\s]/g,"").toUpperCase();
    if(code&&/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(code))f.isrc=code;
    const ms=duration(o.duration);if(ms)f.durationMs=ms;
    const album=object(o.inAlbum),albumTitle=text(album.name),date=text(album.datePublished??o.datePublished);
    if(albumTitle)f.releaseTitle=albumTitle;
    if(date&&/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(date))f.releaseDate=date;
    const namesFor=(v:unknown)=>[...new Set((Array.isArray(v)?v:[v]).slice(0,12)
     .map(x=>text(object(x).name??x)).filter((x):x is string=>!!x))].join(" · ").slice(0,500);
    const roles=["composer","lyricist","producer","performer"] as const;
    for(const role of roles){const value=namesFor(o[role]);if(value)f[role]=value;}
    const upc=text(album.gtin13??album.gtin12??album.gtin8);
    if(upc&&/^\d{8,14}$/.test(upc))f.releaseUpc=upc;
    const position=(v:unknown)=>{const n=typeof v==="number"?v:typeof v==="string"&&/^\d{1,4}$/.test(v)?Number(v):0;
     return Number.isSafeInteger(n)&&n>0&&n<=9999?n:undefined;};
    const track=position(o.position??o.trackNumber),disc=position(o.discNumber);
    if(track)f.trackNumber=track;if(disc)f.discNumber=disc;
    if(f.producer)f.credit="Producer: "+f.producer;
    else f.credit="Artist: "+artist;
    found.push({provider:"web",objectId:hash(url.href+"\n"+title+"\n"+artist).slice(0,48),
     sourceRef:url.href,payloadSha:hash(page.body),fields:f,standing:"candidate"});
   }
  }
  if(o["@graph"])inspect(o["@graph"],depth+1);
  if(o.mainEntity)inspect(o.mainEntity,depth+1);
 }
 const visit=(n:HTML.Node)=>{
  if(scripts>=20||nodes>300)return;
  if("tagName" in n&&n.tagName==="script"&&n.attrs.some(a=>a.name==="type"&&a.value.toLowerCase()==="application/ld+json")){
   scripts++;
   const body=children(n).filter(c=>c.nodeName==="#text").map(c=>(c as HTML.TextNode).value).join("");
   if(body.length<=65536)try{inspect(JSON.parse(body),0);}catch{/* malformed publisher metadata */}
  }else for(const c of children(n))visit(c);
 };
 visit(parse(page.body));return found;
}
