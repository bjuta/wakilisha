const fs=require('node:fs'), assert=require('node:assert/strict'), path=require('node:path');
const [tsRoot,beforePath,afterPath,acceptedPath,outPath]=process.argv.slice(2);
const ts=require(require.resolve('typescript',{paths:[tsRoot]}));
const lock=JSON.parse(fs.readFileSync(path.join(tsRoot,'package-lock.json'),'utf8'));
assert.equal(ts.version,lock.packages['node_modules/typescript'].version,'TypeScript parser differs from lockfile');
const rpc='admin_reconcile_seo_route_continuity_v1';
const key='public.Functions.'+rpc;
const pair=['editorial.Functions.seo_governed_publication_evidence_v1','editorial.Functions.seo_governed_public_rows_v1'];
const read=p=>fs.readFileSync(p,'utf8');
function name(n){assert(n&&(ts.isIdentifier(n)||ts.isStringLiteral(n)), 'Expected named property');return n.text;}
function canon(n,omit,sortMembers){
 if(n===omit)return null;
 if(ts.isParenthesizedTypeNode(n))return canon(n.type,omit,sortMembers);
 if(ts.isUnionTypeNode(n)&&n.types.length===1)return canon(n.types[0],omit,sortMembers);
 if(n.parent&&ts.isPropertySignature(n.parent)&&n.parent.name===n&&(ts.isIdentifier(n)||ts.isStringLiteral(n)))return ['property',n.text];
 if(ts.isIdentifier(n)||ts.isStringLiteral(n)||ts.isNumericLiteral(n))return [n.kind,n.text];
 const children=[];ts.forEachChild(n,c=>{if(c!==omit)children.push(c);});
 if(sortMembers.has(n)|| (ts.isTypeLiteralNode(n)&&children.every(c=>ts.isPropertySignature(c)&&c.name&&(ts.isIdentifier(c.name)||ts.isStringLiteral(c.name)))))children.sort((a,b)=>name(a.name).localeCompare(name(b.name)));
 return [n.kind,...children.map(c=>canon(c,omit,sortMembers))];
}
function inspect(t){
 const sf=ts.createSourceFile('database.types.ts',t,ts.ScriptTarget.Latest,true);
 assert.equal(sf.parseDiagnostics.length,0,'Invalid TypeScript: '+sf.parseDiagnostics.map(d=>d.messageText).join('; '));
 const db=sf.statements.filter(n=>ts.isTypeAliasDeclaration(n)&&n.name.text==='Database');assert.equal(db.length,1);assert(ts.isTypeLiteralNode(db[0].type));
 const map=new Map(),groupMap=new Map(),sortable=new Set();
 for(const schema of db[0].type.members){
  assert(ts.isPropertySignature(schema)&&ts.isTypeLiteralNode(schema.type));const s=name(schema.name);if(s==='__InternalSupabase')continue;
  for(const group of schema.type.members){
   assert(ts.isPropertySignature(group));const g=s+'.'+name(group.name);
   assert(!groupMap.has(g),'Duplicate group '+g);groupMap.set(g,group);
   if(!ts.isTypeLiteralNode(group.type)){assert(ts.isMappedTypeNode(group.type),'Invalid group '+g);continue;}
   sortable.add(group.type);
   for(const m of group.type.members){assert(ts.isPropertySignature(m));const k=g+'.'+name(m.name);assert(!map.has(k),'Duplicate '+k);map.set(k,m);}
  }
 }
 const sig=m=>JSON.stringify(canon(m,null,new Set()));
 return {t,sf,map,groupMap,sortable,sig,full:omit=>JSON.stringify(canon(sf,omit,sortable))};
}
const b=inspect(read(beforePath)),a=inspect(read(afterPath)),o=inspect(read(acceptedPath));
const wanted=inspect('export type Database = { public: { Functions: { '+rpc+': { Args: { p_approval: string }; Returns: Json } } } }');
const delta=(x,y)=>({added:[...y.map.keys()].filter(k=>!x.map.has(k)).sort(),removed:[...x.map.keys()].filter(k=>!y.map.has(k)).sort(),changed:[...x.map.keys()].filter(k=>y.map.has(k)&&x.sig(x.map.get(k))!==y.sig(y.map.get(k))).sort()});
const exact={added:[key],removed:[],changed:[]};
assert.deepEqual(delta(b,a),exact,'Generated schema declaration delta');
assert.equal(a.sig(a.map.get(key)),wanted.sig(wanted.map.get(key)),'Unexpected new RPC signature');
assert.equal(b.full(null),a.full(a.map.get(key)),'Unrelated generated AST difference (including outside Database)');
assert(!o.map.has(key),'RPC already present in accepted schema');
const member=a.map.get(key);
console.log('Generated RPC: '+member.getText(a.sf).replace(/\s+/g,' '));
// Keep accepted formatting and insert at the exact alphabetic neighbour, without importing other generator drift.
const group=o.groupMap.get('public.Functions');assert(ts.isTypeLiteralNode(group.type));
const next=group.type.members.find(m=>name(m.name)>rpc);assert(next,'No accepted insertion neighbour');
const lineStart=(t,n)=>t.lastIndexOf('\n',n.getStart()-1)+1;
const lineEnd=(t,n)=>{const p=t.indexOf('\n',n.end);assert(p>=0);assert(/^\s*$/.test(t.slice(n.end,p)),'Unexpected inline declaration');return p+1;};
const indent=o.t.slice(lineStart(o.t,next),next.getStart());assert(/^ +$/.test(indent));
// Canonical equivalent signature, conventional accepted formatting, not the generator's quoting style.
const declaration=indent+rpc+': {\n'+indent+'  Args: { p_approval: string }\n'+indent+'  Returns: Json\n'+indent+'}\n';
const at=lineStart(o.t,next);let proposed=o.t.slice(0,at)+declaration+o.t.slice(at);
let p=inspect(proposed);
// Correct only the already identified pair, matching the actual retained generator order.
const [x,y]=pair.map(k=>p.map.get(k)); const [ax,ay]=pair.map(k=>a.map.get(k));
assert(x&&y&&ax&&ay,'Expected SEO declarations absent');
for(const k of pair)assert.equal(p.sig(p.map.get(k)),a.sig(a.map.get(k)),'SEO function signature mismatch '+k);
if((x.pos<y.pos)!==(ax.pos<ay.pos)){
 const [first,second]=[x,y].sort((m,n)=>m.pos-n.pos);
 const start=lineStart(proposed,first),middle=lineEnd(proposed,first),secondStart=lineStart(proposed,second),end=lineEnd(proposed,second);
 assert.equal(middle,secondStart,'SEO ordering pair not adjacent');
 proposed=proposed.slice(0,start)+proposed.slice(secondStart,end)+proposed.slice(start,middle)+proposed.slice(end);
}
p=inspect(proposed);
assert.deepEqual(delta(o,p),exact,'Accepted schema declaration delta');
assert.equal(o.full(null),p.full(p.map.get(key)),'Unrelated accepted AST changed');
assert.equal(p.sig(p.map.get(key)),a.sig(a.map.get(key)),'Proposed signature differs from generated');
assert.deepEqual(delta(o,b),delta(p,a),'Pre-existing generated/accepted schema differences changed');
fs.writeFileSync(outPath,proposed,{mode:0o600});
console.log('EXACT_GENERATED_SCHEMA_DELTA=PASS');
