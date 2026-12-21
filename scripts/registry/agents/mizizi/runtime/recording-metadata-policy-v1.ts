import { assessDiscographyReuseV1, type DiscographyAlbumObservation, type RegistryDiscographyLink } from "./recording-discography-reuse-v1";
/**
 * Private research assessment only. Inputs must come from current, verified
 * Registry decisions and retained, non-revoked receipts. This module grants
 * no execution, publication, playback or canonical mutation authority.
 */
export type MetadataReceipt = Readonly<{
  id: string;
  fingerprint: string;
  provider: string;
  objectId: string;
  sourceRef: string;
  standing: "candidate" | "conflict";
  fields: Readonly<Record<string, unknown>>;
  // Release identifiers must be verified from the provider response. A title
  // or track ID alone cannot establish a release identity.
  release?: Readonly<{ providerId: string; upc?: string; canonicalReleaseId?: string }>;
}>;

export type MetadataInput = Readonly<{
  recordingId: string;
  determinationId: string;
  caseRevision: number;
  isrcDecision: Readonly<{
    id: string; current: boolean; isrc: string;
    evidence: readonly Readonly<{ id: string; fingerprint: string }>[];
  }>;
  receipts: readonly MetadataReceipt[];
  registryDurationMs?: number | null;
  // Server-retained Admin intake observations, authenticated by the caller.
  discographyAlbums?: readonly DiscographyAlbumObservation[];
  registryDiscographyLinks?: readonly RegistryDiscographyLink[];
}>;

export type MetadataAssessment = Readonly<{
  contract: "mizizi.recording_metadata_assessment.v1";
  ruleset: "recording-metadata-v1";
  recordingId: string;
  determinationId: string;
  caseRevision: number;
  isrcDecisionId: string;
  discographyReuse?: ReturnType<typeof assessDiscographyReuseV1>;
  duration: { status: "candidate" | "deferred"; reason: string; valueMs?: number; rangeMs?: [number, number]; evidenceIds?: string[] };
  release: { status: "candidate" | "deferred"; reason: string; canonicalReleaseId?: string; title?: string; date?: string; evidenceIds?: string[] };
}>;

const norm = (v: unknown) => typeof v === "string"
  ? v.normalize("NFKC").toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim() : "";
const code = (v: unknown) => typeof v === "string" ? v.trim().toUpperCase() : "";
const duration = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) > 0 && Number(v) <= 999999999;
const date = (v: unknown) => {
  if (typeof v !== "string" || !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(v)) return "";
  const [year, month = 1, day = 1] = v.split("-").map(Number);
  if (year < 1000 || month < 1 || month > 12 || day < 1) return "";
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day ? v : "";
};
const upc = (v: unknown) => {
  if (typeof v !== "string" || !/^\d{12,14}$/.test(v)) return "";
  const digits = [...v].reverse().map(Number);
  const sum = digits.slice(1).reduce((n, d, i) => n + d * (i % 2 === 0 ? 3 : 1), 0);
  return (10 - sum % 10) % 10 === digits[0] ? v.padStart(14, "0") : "";
};

/** Candidate values remain subject to the separate governed admission path. */
export function assessRecordingMetadata(input: MetadataInput): MetadataAssessment {
  const base = {
    contract: "mizizi.recording_metadata_assessment.v1" as const,
    ruleset: "recording-metadata-v1" as const,
    recordingId: input.recordingId, determinationId: input.determinationId,
    caseRevision: input.caseRevision, isrcDecisionId: input.isrcDecision.id,
  };
  const defer = (reason: string): MetadataAssessment => ({
    ...base, duration: { status: "deferred", reason }, release: { status: "deferred", reason },
  });
  const isrc = code(input.isrcDecision.isrc);
  if (!input.isrcDecision.current || !/^[A-Z]{2}[A-Z0-9]{3}[0-9]{7}$/.test(isrc))
    return defer("current_isrc_decision_required");
  const byId = new Map(input.receipts.map(r => [r.id, r]));
  if (byId.size !== input.receipts.length) return defer("ambiguous_receipt");
  const pair = input.isrcDecision.evidence.map(e => byId.get(e.id)?.fingerprint === e.fingerprint ? byId.get(e.id) : undefined);
  if (pair.length !== 2 || pair.some(r => !r || r.standing !== "candidate" || code(r.fields.isrc) !== isrc))
    return defer("current_evidence_pair_required");
  const apple = pair.find(r => r?.provider === "apple_music");
  const spotify = pair.find(r => r?.provider === "spotify");
  if (!apple || !spotify) return defer("chart_anchored_pair_required");
  if (input.receipts.some(r => r.standing === "conflict" ||
      (code(r.fields.isrc) && code(r.fields.isrc) !== isrc)))
    return defer("conflicting_evidence");

  const values = input.receipts.filter(r => r.standing === "candidate" && code(r.fields.isrc) === isrc)
    .map(r => r.fields.durationMs).filter(duration);
  let durationResult: MetadataAssessment["duration"] = { status: "deferred", reason: "duration_pair_missing" };
  const a = apple.fields.durationMs, b = spotify.fields.durationMs;
  if (duration(a) && duration(b)) {
    const lo = Math.min(...values), hi = Math.max(...values);
    const canonical = input.registryDurationMs;
    const av = norm(apple.fields.version), bv = norm(spotify.fields.version);
    if ((av && bv && av !== bv) || hi - lo > 2000 || (canonical != null && (!duration(canonical) || canonical < hi - 2000 || canonical > lo + 2000)))
      durationResult = { status: "deferred", reason: "duration_version_conflict" };
    else durationResult = { status: "candidate", reason: "corroborated_duration",
      valueMs: canonical ?? a, rangeMs: [lo, hi], evidenceIds: [apple.id, spotify.id] };
  }

  const ar = apple.release, sr = spotify.release;
  let release: MetadataAssessment["release"] = { status: "deferred", reason: "release_identity_missing" };
  if (ar?.providerId && sr?.providerId) {
    const sameCanonical = !!ar.canonicalReleaseId && ar.canonicalReleaseId === sr.canonicalReleaseId;
    const sameUpc = !!upc(ar.upc) && upc(ar.upc) === upc(sr.upc);
    const conflictingIds = (!!ar.canonicalReleaseId && !!sr.canonicalReleaseId && ar.canonicalReleaseId !== sr.canonicalReleaseId)
      || (!!upc(ar.upc) && !!upc(sr.upc) && upc(ar.upc) !== upc(sr.upc));
    const title = norm(apple.fields.releaseTitle);
    const d = date(apple.fields.releaseDate);
    if (!conflictingIds && (sameCanonical || sameUpc) && title && title === norm(spotify.fields.releaseTitle)
        && d && d === date(spotify.fields.releaseDate)) {
      release = { status: "candidate", reason: "corroborated_release", canonicalReleaseId: sameCanonical ? ar.canonicalReleaseId : undefined,
        title: String(apple.fields.releaseTitle), date: d, evidenceIds: [apple.id, spotify.id] };
    } else release = { status: "deferred", reason: "release_identity_unconfirmed" };
  }
  const discographyReuse = input.discographyAlbums
    ? assessDiscographyReuseV1({ isrc, songId: apple.objectId, sourceRef: apple.sourceRef }, input.discographyAlbums, input.registryDiscographyLinks)
    : undefined;
  return { ...base, duration: durationResult, release,
    ...(discographyReuse ? { discographyReuse } : {}) };
}
