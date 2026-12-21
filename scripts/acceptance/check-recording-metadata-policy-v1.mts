import test from "node:test";
import assert from "node:assert/strict";
import { assessRecordingMetadata, type MetadataInput } from "../registry/agents/mizizi/runtime/recording-metadata-policy-v1.ts";

const input = (): MetadataInput => ({
  recordingId: "recording", determinationId: "determination", caseRevision: 1,
  isrcDecision: { id: "decision", current: true, isrc: "KEABC2600001",
    evidence: [{ id: "a", fingerprint: "fa" }, { id: "s", fingerprint: "fs" }] },
  receipts: [
    { id: "a", fingerprint: "fa", provider: "apple_music", objectId: "1234", sourceRef: "https://music.apple.com/ke/song/1234",
      standing: "candidate", fields: { isrc: "KEABC2600001", durationMs: 200000, releaseTitle: "First", releaseDate: "2026-12-01" } },
    { id: "s", fingerprint: "fs", provider: "spotify", objectId: "0123456789ABCDEFGHIJKL", sourceRef: "https://open.spotify.com/track/0123456789ABCDEFGHIJKL",
      standing: "candidate", fields: { isrc: "KEABC2600001", durationMs: 201000, releaseTitle: "First", releaseDate: "2026-12-01" } },
  ],
});
test("duration is corroborated while release title and date alone do not establish identity", () => {
  const r = assessRecordingMetadata(input());
  assert.equal(r.duration.status, "candidate");
  assert.equal(r.duration.valueMs, 200000);
  assert.deepEqual(r.duration.rangeMs, [200000, 201000]);
  assert.equal(r.release.reason, "release_identity_missing");
});
test("stale decisions, changed fingerprints and conflicts defer", () => {
  const x = input();
  assert.equal(assessRecordingMetadata({ ...x, isrcDecision: { ...x.isrcDecision, current: false } }).duration.status, "deferred");
  assert.equal(assessRecordingMetadata({ ...x, receipts: x.receipts.map(r => ({ ...r, fingerprint: "changed" })) }).duration.status, "deferred");
  assert.equal(assessRecordingMetadata({ ...x, receipts: [...x.receipts, { ...x.receipts[0], id: "conflict", standing: "conflict" }] }).duration.status, "deferred");
});
test("version and canonical duration conflicts defer", () => {
  const x = input();
  assert.equal(assessRecordingMetadata({ ...x, registryDurationMs: 210000 }).duration.reason, "duration_version_conflict");
  assert.equal(assessRecordingMetadata({ ...x, receipts: x.receipts.map(r => r.id === "s"
    ? { ...r, fields: { ...r.fields, durationMs: 203000 } } : r) }).duration.status, "deferred");
});
test("release requires matching verified identifiers and date precision", () => {
  const x = input();
  const receipts = x.receipts.map(r => ({ ...r, release: { providerId: r.id + "-album", upc: "036000291452" } }));
  assert.equal(assessRecordingMetadata({ ...x, receipts }).release.status, "candidate");
  assert.equal(assessRecordingMetadata({ ...x, receipts: receipts.map(r => r.id === "s"
    ? { ...r, fields: { ...r.fields, releaseDate: "2026-12" } } : r) }).release.status, "deferred");
  assert.equal(assessRecordingMetadata({ ...x, receipts: receipts.map(r => r.id === "s"
    ? { ...r, release: { ...r.release, upc: "042100005264" } } : r) }).release.status, "deferred");
});

test("invalid dates, barcodes and explicit version disagreements defer", () => {
  const x = input();
  const receipts = x.receipts.map(r => ({ ...r, release: { providerId: r.id, upc: "123456789012" },
    fields: { ...r.fields, releaseDate: "2026-02-30" } }));
  assert.equal(assessRecordingMetadata({ ...x, receipts }).release.status, "deferred");
  assert.equal(assessRecordingMetadata({ ...x, receipts: x.receipts.map(r => ({ ...r,
    fields: { ...r.fields, version: r.id === "a" ? "studio" : "live" } })) }).duration.status, "deferred");
});
