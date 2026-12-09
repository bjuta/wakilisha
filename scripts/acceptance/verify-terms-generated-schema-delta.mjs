import ts from "typescript";
import fs from "node:fs";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const [beforePath, afterPath, priorPath] = process.argv.slice(2);
assert(beforePath && afterPath && priorPath, "Expected baseline, candidate and previous local generator output");
const original = execFileSync("git", ["show", "45f32d9a4168a057f6667aded7ad064126afb8cc:src/types/database.types.ts"], {encoding:"utf8",maxBuffer:4*1024*1024});
const committed = fs.readFileSync("src/types/database.types.ts","utf8");
function canonical(node) {
  if (ts.isPropertySignature(node.parent) && node.parent.name === node &&
      (ts.isIdentifier(node) || ts.isStringLiteral(node))) return ["property-name",node.text];
  if (ts.isIdentifier(node) || ts.isStringLiteral(node) || ts.isNumericLiteral(node)) return [node.kind,node.text];
  const children=[];
  ts.forEachChild(node,child=>{children.push(canonical(child));});
  return [node.kind,...children];
}
function inspect(text) {
  const source=ts.createSourceFile("schema.ts",text,ts.ScriptTarget.Latest,true);
  assert.equal(source.parseDiagnostics.length,0);
  const db=source.statements.find(n=>ts.isTypeAliasDeclaration(n)&&n.name.text==="Database");
  assert(db && ts.isTypeLiteralNode(db.type));
  const map=new Map();
  for(const schema of db.type.members) {
    if(schema.name.text==="__InternalSupabase") continue;
    for(const group of schema.type.members??[]) {
      for(const member of group.type.members??[]) {
        const key=[schema.name.text,group.name.text,member.name.text].join(".");
        assert(!map.has(key),"Duplicate "+key);
        map.set(key,JSON.stringify(canonical(member)));
      }
    }
  }
  return map;
}
function diff(a,b) {
  return {added:[...b.keys()].filter(k=>!a.has(k)).sort(),
    removed:[...a.keys()].filter(k=>!b.has(k)).sort(),
    changed:[...a.keys()].filter(k=>b.has(k)&&a.get(k)!==b.get(k)).sort()};
}
const expected=["public.Tables.wk_legal_terms_acceptances","public.Tables.wk_legal_terms_versions"];
const baseline=inspect(fs.readFileSync(beforePath,"utf8"));
const candidate=inspect(fs.readFileSync(afterPath,"utf8"));
const prior=inspect(fs.readFileSync(priorPath,"utf8"));
const old=inspect(original), next=inspect(committed);
const localDelta=diff(baseline,candidate);
console.log("LOCAL_GENERATOR_DELTA="+JSON.stringify(localDelta));
assert.deepEqual(localDelta,{added:expected,removed:[],changed:[]});
assert.deepEqual(diff(candidate,prior),{added:[],removed:[],changed:[]});
assert.deepEqual(diff(old,next),{added:expected,removed:[],changed:[]});
for(const key of expected) assert.equal(next.get(key),candidate.get(key),key);
const preexisting=diff(old,baseline);
const remaining=diff(next,candidate);
assert.deepEqual(preexisting,remaining,"Unrelated generator differences changed after Terms migration");
const anchor="      wk_magazine_featured_artists: {";
const start=committed.indexOf("      wk_legal_terms_acceptances: {");
const end=committed.indexOf(anchor,start);
assert(start>=0 && end>start);
assert.equal(committed.slice(0,start)+committed.slice(end),original);
console.log("PREEXISTING_LOCAL_VS_HOSTED_DECLARATION_DIFFERENCES="+preexisting.changed.length);
console.log("PREEXISTING_LOCAL_VS_HOSTED_ADDED="+preexisting.added.length);
console.log("PREEXISTING_LOCAL_VS_HOSTED_REMOVED="+preexisting.removed.length);
console.log("WK_TERMS_SAME_GENERATOR_DELTA_ONLY_TWO_TABLES=PASS");
console.log("WK_TERMS_COMMITTED_TYPES_MATCH_GENERATED_NEW_TABLES=PASS");
console.log("WK_TERMS_ACCEPTED_HOSTED_SCHEMA_UNCHANGED=PASS");
