// Offline static drift check only. Does not invoke a CLI or inspect credentials.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
const root = new URL("../../", import.meta.url);
const policy = JSON.parse(fs.readFileSync(new URL("docs/engineering/supabase-cli-authority.json", root), "utf8"));
function verifyCliPins(policy, read) {
  const errors=[];
  const keys=["canonical","miziziLegacy","disposable","managedSeo"];
  if(policy?.format!==1||Object.keys(policy.lanes??{}).sort().join()!==keys.sort().join()||!Array.isArray(policy.checks)||!policy.checks.length)throw Error("Invalid CLI authority registry");
  for(const [lane,entry] of Object.entries(policy.lanes)){
    if(!/^\d+\.\d+\.\d+$/.test(entry.version))throw Error("Invalid lane version "+lane);
  }
  const seen=new Set();
  for(const row of policy.checks){
    if(!Object.hasOwn(policy.lanes,row.lane)||!/^(\.github\/workflows|scripts\/(?:control-plane|acceptance|seo))\/[A-Za-z0-9_.-]+$/.test(row.path)||typeof row.pattern!=="string"||!/\{(?:version|regexVersion)\}/.test(row.pattern)||!Number.isSafeInteger(row.count)||row.count<1)throw Error("Invalid CLI pin check");
    const id=row.path+"\0"+row.pattern;
    if(seen.has(id))throw Error("Duplicate CLI pin check");
    seen.add(id);
    const version=policy.lanes[row.lane].version;
    const expected=row.pattern.replaceAll("{version}",version).replaceAll("{regexVersion}",version.replaceAll(".","\\."));
    const value=read(row.path);
    if(typeof value!=="string"||value.split(expected).length-1!==row.count)errors.push(row.path+" ("+row.lane+"): expected "+row.count+" occurrence(s) of "+expected);
  }
  return errors;
}
const read = name => fs.readFileSync(new URL(name, root), "utf8");
const errors = verifyCliPins(policy, read);
if (errors.length) {
  for (const error of errors) console.error(error);
  process.exitCode = 1;
} else {
  console.log("SUPABASE_CLI_PIN_DRIFT=PASS (" + policy.checks.length + " reviewed checks)");
}
