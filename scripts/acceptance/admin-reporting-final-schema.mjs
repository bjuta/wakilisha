// Verify only the expected same-generator schema delta. Preserve the accepted
// hosted type metadata and all unrelated declarations byte-for-byte.
import assert from "node:assert/strict";
import ts from "typescript";
import fs from "node:fs";
import {createHash} from "node:crypto";
const [beforePath,afterPath,acceptedPath,outputPath]=process.argv.slice(2);
assert(beforePath&&afterPath&&acceptedPath&&outputPath);
const read=p=>fs.readFileSync(p,"utf8");
const hash=s=>createHash("sha256").update(s).digest("hex");
const parse=s=>{
 const sf=ts.createSourceFile("database.types.ts",s,ts.ScriptTarget.Latest,true,ts.ScriptKind.TS);
 assert.equal(sf.parseDiagnostics.length,0,"Invalid generated TypeScript");
 return sf;
};
const before=parse(read(beforePath)), after=parse(read(afterPath)), accepted=parse(read(acceptedPath));
const printer=ts.createPrinter({removeComments:true,newLine:ts.NewLineKind.LineFeed});
function dbSection(sf,section){
 const db=sf.statements.find(n=>ts.isTypeAliasDeclaration(n)&&n.name.text==="Database");
 assert(db&&ts.isTypeLiteralNode(db.type),"Database declaration missing");
 const prop=(n,k)=>{assert(ts.isTypeLiteralNode(n));const v=n.members.find(m=>m.name?.text===k);assert(v?.type&&ts.isTypeLiteralNode(v.type),k+" section missing");return v.type;};
 return prop(prop(db.type,"public"),section);
}
const expected={
 Tables:["signal_os_refresh_runs_v1"],
 Functions:["admin_reporting_period_aggregation_v1","admin_reporting_export_page_v1","admin_gsc_claim_import_v1","admin_gsc_complete_import_v1","admin_gsc_prune_failed_rows_v1","admin_signal_os_coverage_v1","admin_signal_os_refresh_due_v1"],
};
const removed=new Set(), patches=[], additions={};
for(const [section,names] of Object.entries(expected)){
 const old=dbSection(before,section), next=dbSection(after,section), original=dbSection(accepted,section);
 const newNodes=[];
 for(const name of names){
  assert(!old.members.some(m=>m.name?.text===name)&&!original.members.some(m=>m.name?.text===name),"Unexpected baseline declaration: "+name);
  const members=next.members.filter(m=>m.name?.text===name);
  assert.equal(members.length,1,"Missing or duplicate generated declaration: "+name);
  const member=members[0];removed.add(member);newNodes.push(member);
  additions[name]=printer.printNode(ts.EmitHint.Unspecified,member,after);
 }
 // Use the exact generated declaration AST, formatted as normal TypeScript.
 // Existing hosted declarations and internal PostgREST metadata are untouched.
 const insertion="\n"+newNodes.map(m=>printer.printNode(ts.EmitHint.Unspecified,m,after).trim().split("\n").map(l=>"      "+l).join("\n")).join("\n")+"\n";
 patches.push({offset:original.members.pos,insertion});
}
const transformed=ts.transform(after,[context=>root=>{
 function visit(node){if(removed.has(node))return undefined;return ts.visitEachChild(node,visit,context);}
 return ts.visitNode(root,visit);
}]);
assert.equal(printer.printFile(transformed.transformed[0]),printer.printFile(before),"Unexpected same-generator schema change outside the reporting additions");
transformed.dispose();
let output=accepted.text;
for(const {offset,insertion} of patches.sort((a,b)=>b.offset-a.offset))output=output.slice(0,offset)+insertion+output.slice(offset);
// Prefer the production-pinned generator's exact bytes when its local
// baseline matches the accepted hosted file after runtime-only normalization.
// A semantic delta alone must not be represented as a hosted byte seal.
const runtimePattern=/PostgrestVersion:\s*"([^"]+)"/g;
const runtimeMatches=source=>[...source.matchAll(runtimePattern)];
const normalize=source=>source.replace(runtimePattern,'PostgrestVersion: "__WAKILISHA_RUNTIME_POSTGREST__"');
const hostedFormat=runtimeMatches(before.text).length===1&&runtimeMatches(after.text).length===1&&runtimeMatches(accepted.text).length===1&&normalize(before.text)===normalize(accepted.text);
if(hostedFormat){
 const version=runtimeMatches(accepted.text)[0][1];
 output=after.text.replace(runtimePattern,'PostgrestVersion: "'+version+'"');
}
console.log("HOSTED_SCHEMA_GENERATOR_FORMAT_PARITY="+(hostedFormat?"PASS":"UNVERIFIED_LOCAL_DELTA_ONLY"));
const sealed=parse(output);
for(const [section,names] of Object.entries(expected))for(const name of names){
 const member=dbSection(sealed,section).members.find(m=>m.name?.text===name);
 assert(member,"Generated declaration missing from merged file");
 assert.equal(printer.printNode(ts.EmitHint.Unspecified,member,sealed),additions[name]);
}
fs.writeFileSync(outputPath,output);
fs.writeFileSync(outputPath+".additions.json",JSON.stringify(additions,null,2)+"\n");
console.log("WK_1471_FINAL_GENERATED_SCHEMA_DELTA=PASS");
console.log("SCHEMA_TYPES_SHA256="+hash(output));
console.log("LOCAL_GENERATED_BASELINE_SHA256="+hash(before.text));
console.log("LOCAL_GENERATED_CANDIDATE_SHA256="+hash(after.text));
console.log("SCHEMA_ADDITIONS_JSON="+JSON.stringify(additions));
