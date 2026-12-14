import {createHash} from 'node:crypto';
// Deterministic, visible public HTML; never a new content or publication authority.
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const SITE='https://wakilisha.africa';
export const BODY_LIMIT=262144, TOTAL_BODY_LIMIT=4194304;
const fail=m=>{throw Error('[governed-semantic] '+m)};
const escape=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const plain=s=>String(s??'').replace(/\s+/g,' ').trim();
const known=(routes,p)=>typeof p==='string'&&routes.has(p)&&/^\/[a-zA-Z0-9/._-]{0,319}$/.test(p)&&!p.includes('//')&&!p.split('/').some(s=>s==='.'||s==='..');
function link(routes,p,name){return known(routes,p)&&plain(name)?`<a href="${escape(p)}">${escape(plain(name))}</a>`:escape(plain(name));}
const drop=new Set(['script','style','iframe','object','embed','template','noscript','svg','math','form','input','button','textarea','select','option','video','audio','source','picture','img','canvas','link','meta','base','head']);
const tags=new Set(['p','h2','h3','h4','h5','h6','ul','ol','li','blockquote','strong','em','b','i','u','s','del','sup','sub','code','pre','table','caption','thead','tbody','tfoot','tr','th','td','figure','figcaption','div','span','section','dl','dt','dd']);
// No original attribute is emitted. External embeds and media are not executed.
// Text, paragraphs, headings, list structure and approved internal links survive.
export function safeArticleMarkup(raw,routes){
 if(typeof raw!=='string'||Buffer.byteLength(raw)>BODY_LIMIT)fail('Article body exceeds budget');
 const {JSDOM}=require('jsdom');
 const {sanitizeVcShortcodes}=require('../../src/utils/sanitizeVcShortcodes.ts');
 const sanitized=sanitizeVcShortcodes(raw).replace(/\[\/?(?:wk-(?:artist|release|track)|embed|caption|gallery|playlist|audio|video)\b[^\]]*\]/gi,'');
 if(Buffer.byteLength(sanitized)>BODY_LIMIT*2)fail('Expanded legacy markup exceeds budget');
 const fragment=JSDOM.fragment(sanitized);
 let nodes=0,textSize=0;
 function visit(node,depth){
  if(++nodes>25000||depth>100)fail('Article markup complexity exceeds budget');
  if(node.nodeType===3){const t=node.nodeValue||'';textSize+=plain(t).length;return escape(t);}
  if(node.nodeType!==1)return '';
  const tag=node.localName.toLowerCase();
  if(drop.has(tag)||node.hasAttribute('hidden')||node.getAttribute('aria-hidden')==='true'||/(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(node.getAttribute('style')||''))return '';
  const inner=[...node.childNodes].map(n=>visit(n,depth+1)).join('');
  if(tag==='a'){
   let p='';try{const u=new URL(node.getAttribute('href')||'',SITE);if(u.origin===SITE&&!u.username&&!u.password&&!u.search&&!u.hash)p=u.pathname;}catch{}
   return known(routes,p)&&inner?`<a href="${escape(p)}">${inner}</a>`:inner;
  }
  if(tag==='br'||tag==='hr')return `<${tag}>`;
  const safeTag=tag==='h1'?'h2':tag;
  return tags.has(safeTag)&&inner?`<${safeTag}>${inner}</${safeTag}>`:inner;
 }
 const html=[...fragment.childNodes].map(n=>visit(n,0)).join('').trim();
 if(Buffer.byteLength(html)>BODY_LIMIT*4)fail('Semantic HTML exceeds budget');
 return {html,textSize};
}
export function semanticBlock({route,model,story,metadata,stories,routes}){
 if(route==='/sitemap.html'||!known(routes,route)||model.robots!=='index, follow')return '';
 const entry=metadata.get(route)||{},structured=entry.structured||{};
 const heading=plain(story?.title||entry.entityName||structured.name||structured.title||model.title);
 if(!heading)fail('Missing public semantic heading '+route);
 let body='',mode='summary';
 const description=plain(story?.dek||model.description);
 if(story){
  const author=plain(story.author),date=plain(story.date);
  if(author||/^\d{4}-\d{2}-\d{2}$/.test(date))body+=`<p>${author?link(routes,story.authorPersonPath||story.authorOrganizationPath,author):''}${author&&date?' · ':''}${/^\d{4}-\d{2}-\d{2}$/.test(date)?`<time datetime="${escape(date)}">${escape(date)}</time>`:''}</p>`;
  if(typeof story.contentHtml==='string'){
   const rendered=safeArticleMarkup(story.contentHtml,routes);
   if(!rendered.textSize){
    const allowed={"route":"/magazine/ai-could-take-my-job-and-maybe-thats-a-good-thing","snapshotId":"28502876-35b2-4fdf-963d-1afc40ca028e","bodySha256":"11955952bee3094f68c6357f9566b501c954a57fca5ed491b411e8273a3446dc","excerptSha256":"b92317e45b8365f6af508883e477c0252233256e29a5a6f1c6eef0c33eee3ce4","reason":"captured-body-excluded-by-hidden-content-guard"};
    const hash=v=>createHash('sha256').update(v).digest('hex');
    if(route!==allowed.route||story.id!==allowed.snapshotId||
       hash(story.contentHtml)!==allowed.bodySha256||
       typeof story.dek!=='string'||!plain(story.dek)||
       hash(story.dek)!==allowed.excerptSha256)
      fail('No public text after Article sanitization: '+route);
    body+=`<p>${escape(plain(story.dek))}</p>`;
   }else{
    body+=`<article>${rendered.html}</article>`;mode='article-text';
   }
  }else if(description)body+=`<p>${escape(description)}</p>`;
 }else{
  if(description)body+=`<p>${escape(description)}</p>`;
  const name=structured.primaryArtistName||structured.artist;
  const slug=structured.primaryArtistSlug||structured.artistSlug;
  if(typeof name==='string'&&plain(name))body+=`<p>Artist: ${link(routes,typeof slug==='string'?'/artists/'+slug:'',name)}</p>`;
  if(typeof structured.releaseDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(structured.releaseDate))body+=`<p>Release date: <time datetime="${structured.releaseDate}">${structured.releaseDate}</time></p>`;
 }
 if(route==='/'||route==='/magazine'){
  const recent=[...stories.values()].sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||String(a.slug).localeCompare(String(b.slug))).filter(s=>known(routes,'/magazine/'+s.slug)).slice(0,24);
  if(recent.length)body+=`<ul>${recent.map(s=>`<li>${link(routes,'/magazine/'+s.slug,s.title)}</li>`).join('')}</ul>`;
 }
 const parent=route.split('/').slice(0,-1).join('/')||'/';
 const related=[parent,'/sitemap.html'].filter((p,i,a)=>p!==route&&known(routes,p)&&a.indexOf(p)===i);
 if(related.length)body+=`<nav aria-label="Related pages">${related.map(p=>link(routes,p,p==='/sitemap.html'?'Sitemap':metadata.get(p)?.entityName||metadata.get(p)?.title||'WAKILISHA')).join(' · ')}</nav>`;
 return `<main id="wk-public-semantic" data-wk-route="${escape(route)}" data-wk-content="${mode}"><h1>${escape(heading)}</h1>${body}</main>`;
}
