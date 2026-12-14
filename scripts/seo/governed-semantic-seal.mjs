import crypto from 'node:crypto';
const HEX=/^[a-f0-9]{64}$/;
const fail=m=>{throw Error('[governed-semantic] '+m)};
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
export function semanticMeta(block){return block?`<meta name="wk-semantic-sha256" content="${hash(block)}" />`:'';}
export function injectSemantic(html,block){
 if(!block)return html;
 const anchor='<div id="root"></div>';
 if(html.split(anchor).length!==2||html.includes('id="wk-public-semantic"'))fail('Fresh application root differs');
 return html.replace(anchor,()=>`<div id="root">${block}</div>`);
}
// Old accepted HTML is permitted; a new semantic marker requires exact matching
// visible bytes within the application root, never hidden parallel SEO text.
export function extractSemantic(html,route){
 const heads=[...html.matchAll(/<meta name="wk-semantic-sha256" content="([^"<>]+)"\s*\/>/g)];
 const blocks=[...html.matchAll(/<div id="root">(<main id="wk-public-semantic" data-wk-route="([^"<>]+)" data-wk-content="(?:summary|article-text)">[\s\S]*?<\/main>)<\/div>/g)];
 const markerCount=html.split('name="wk-semantic-sha256"').length-1,bodyCount=html.split('id="wk-public-semantic"').length-1;
 if(!markerCount&&!bodyCount)return '';
 if(markerCount!==1||bodyCount!==1||heads.length!==1||blocks.length!==1||blocks[0][2]!==route||!HEX.test(heads[0][1])||hash(blocks[0][1])!==heads[0][1])fail('Semantic content digest mismatch: '+route);
 return blocks[0][1];
}
