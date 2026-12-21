import { readFileSync } from "node:fs";
import { assessRecordingMetadata, type MetadataInput } from "../registry/agents/mizizi/runtime/recording-metadata-policy-v1.ts";

// Read authorized private input from stdin. Emit aggregate counts only.
const input = JSON.parse(readFileSync(0, "utf8")) as MetadataInput[];
if (!Array.isArray(input)) throw new Error("Expected an array of verified metadata inputs");
const results = input.map(assessRecordingMetadata);
const summary = (field: "duration" | "release") => {
  const counts: Record<string, number> = {};
  for (const r of results) {
    const key = r[field].status + ":" + r[field].reason;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
};
console.log(JSON.stringify({ total: results.length, duration: summary("duration"), release: summary("release") }));
