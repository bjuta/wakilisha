/**
 * Private planning only. The trusted server supplies the active grant, latest
 * determination and independently checked conclusions separately from Charts.
 * No provider I/O, case writes, worker completion or publication authority.
 */
import { createHash } from "node:crypto";
import type { CaseRevisionV1 } from "./case-state-machine";
import { isCurrentResearchSourceV1, type ResearchJobV1, type VerifiedResearchSourceV1 } from "./research-worker-cycle-v1";

const CONTRACT = "mizizi.recording_research_mandate.v1";
const QUESTIONS = ["identity", "release", "artwork", "destination", "preview", "credits"] as const;
type Question = typeof QUESTIONS[number];
// Narrower than the provider catalogue. Only these two have inspection adapters.
const PROVIDERS = ["apple_music", "spotify"] as const;
type Provider = typeof PROVIDERS[number];
type Standing = "established" | "supported" | "unresolved" | "contested" | "unknown";
type Subject = Readonly<{
  recording_id: string;
  determination_event_id: string;
  determination_revision: number;
}>;
export type RecordingRequestV1 = Readonly<{
  subject: Subject;
  actorId: string;
  territory: string;
  questions: readonly Question[];
}>;

/** A verifier must bind each conclusion to the exact object and resolved
 * version. Neither a search score nor an ISRC is a version fingerprint.
 * Source IDs are private correlations, never Registry assertion IDs. */
export type RecordingEvidenceV1 = VerifiedResearchSourceV1 & Readonly<{
  subject: Subject;
  territory: string;
  policyVersion: string;
  question: Question;
  provider: Provider;
  objectId: string;
  origin: Readonly<{ kind: "direct_observation" } | {
    kind: "registry_track_provider_link";
    trackId: string; active: boolean; matchStatus: string;
  }>;
  privateEvidenceRetentionAllowed: boolean;
  displayAllowed: boolean;
  playbackAllowed: boolean;
  freshUntilMs: number;
  versionFingerprint: string;
  conclusionFingerprint: string;
  standing: Standing;
  outcome: "observed" | "unavailable";
  verificationRef: string | null;
}>;

/** Logical inputs from the authority reader, never fields on a Charts request.
 * The service must authenticate the actor, check the grant and load one
 * consistent snapshot. Transport owns retries. Requests used span attempts. */
export type RecordingAuthorityV1 = Readonly<{
  current: Readonly<{
    id: string; recording_id: string; revision: number; state: "confirmed" | "revoked";
    canonical_track_id: string | null;
  }>;
  researchCase: CaseRevisionV1 & Readonly<{
    subject_type: "recording"; subject_id: string; policy_ruleset_version: string;
  }>;
  grant: Readonly<{
    id: string; actorId: string; purpose: "charts.recording_research";
    jobId: string; receiptId: string; caseId: string; caseRevision: number; workspaceId: string;
    subject: Subject; policyVersion: string; territory: string;
    cancelled: boolean; revokedAt: string | null; deadlineMs: number;
    requestLimit: number; requestsUsed: number;
    // Missing means prohibited. An empty list permits existing knowledge only.
    capabilities: Readonly<Partial<Record<Question, readonly Provider[]>>>;
  }>;
  evidence: readonly RecordingEvidenceV1[];
}>;

const uuid = (v: unknown): v is string => typeof v === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(v);
const digest = (v: unknown) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const positive = (n: number) => Number.isSafeInteger(n) && n > 0;
const provider = (v: unknown) => PROVIDERS.some(p => p === v);
const exactKeys = (value: object, keys: string[]) =>
  Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
const ref = (v: unknown) => typeof v === "string" && /^[!-~]{1,256}$/.test(v);
const same = (a: Subject, b: Subject) => a.recording_id === b.recording_id &&
  a.determination_event_id === b.determination_event_id && a.determination_revision === b.determination_revision;

function validate(job: ResearchJobV1, request: RecordingRequestV1, authority: RecordingAuthorityV1, now: number) {
  const { subject: s, questions, territory, actorId } = request;
  const { researchCase: c, current, grant: g, evidence } = authority;
  if (!exactKeys(request, ["subject", "actorId", "territory", "questions"]) ||
      !exactKeys(s, ["recording_id", "determination_event_id", "determination_revision"]) ||
      !uuid(s.recording_id) || !uuid(s.determination_event_id) || !positive(s.determination_revision) ||
      !uuid(actorId) || typeof territory !== "string" || !/^[A-Z]{2}$/.test(territory) ||
      !Array.isArray(questions) || questions.length > QUESTIONS.length || !questions.includes("identity") ||
      new Set(questions).size !== questions.length || !Array.from(questions).every(q => QUESTIONS.includes(q)))
    throw new TypeError("MIZIZI_RECORDING_INVALID_REQUEST");

  if (current.state !== "confirmed" || current.id !== s.determination_event_id ||
      current.revision !== s.determination_revision || current.recording_id !== s.recording_id ||
      c.subject_type !== "recording" || c.subject_id !== s.recording_id || c.current_stage !== "research" ||
      !["open", "in_progress"].includes(c.case_state) || c.id !== job.caseId ||
      c.workspace_id !== job.workspaceId || c.revision !== job.expectedRevision || !positive(c.revision))
    throw new TypeError("MIZIZI_RECORDING_STALE_SUBJECT_OR_CASE");

  const deadlineMs = Math.min(Date.parse(job.leaseExpiresAt), g.deadlineMs);
  if (![job.jobId, job.receiptId, job.caseId, job.workspaceId, g.id].every(uuid) ||
      !positive(job.attempt) || !positive(job.maxAttempts) || job.attempt > job.maxAttempts ||
      !positive(now) || !positive(g.deadlineMs) || !positive(deadlineMs) || deadlineMs <= now ||
      g.purpose !== "charts.recording_research" || g.cancelled !== false || g.revokedAt !== null ||
      g.jobId !== job.jobId || g.receiptId !== job.receiptId || g.workspaceId !== c.workspace_id ||
      g.caseId !== c.id || g.caseRevision !== c.revision || g.actorId !== actorId || !same(g.subject, s) ||
      g.territory !== territory || !ref(g.policyVersion) || !/^[A-Za-z0-9][A-Za-z0-9._:-]{2,127}$/.test(g.policyVersion) ||
      g.policyVersion !== c.policy_ruleset_version ||
      !Number.isSafeInteger(g.requestLimit) || !Number.isSafeInteger(g.requestsUsed) ||
      g.requestsUsed < 0 || g.requestsUsed > g.requestLimit ||
      !Array.isArray(evidence) || evidence.length > 20)
    throw new TypeError("MIZIZI_RECORDING_AUTHORITY_REQUIRED");
  return deadlineMs;
}

export function planRecordingResearchV1(
  job: ResearchJobV1, request: RecordingRequestV1, authority: RecordingAuthorityV1, nowMs: number,
) {
  const deadlineMs = validate(job, request, authority, nowMs);
  const { subject: s, territory } = request;
  const { grant, evidence } = authority;
  const allowed = (q: Question) => Object.hasOwn(grant.capabilities, q);
  const facts = evidence.filter(e => {
    if (!same(e.subject, s) || e.territory !== territory || e.policyVersion !== grant.policyVersion ||
        !request.questions.includes(e.question) || !allowed(e.question) ||
        e.privateEvidenceRetentionAllowed !== true || !positive(e.freshUntilMs) || e.freshUntilMs <= nowMs ||
        !isCurrentResearchSourceV1(job, e, nowMs)) return false;
    // A provider ID overlap is only a lead. A Registry-derived observation
    // also needs a live, matched link to the determination's own Track.
    if (e.origin.kind !== "direct_observation" &&
        (e.origin.kind !== "registry_track_provider_link" || e.origin.active !== true ||
         e.origin.matchStatus !== "matched" || !uuid(e.origin.trackId) ||
         e.origin.trackId !== authority.current.canonical_track_id)) return false;
    if (!uuid(e.sourceId) || !provider(e.provider) || !ref(e.objectId) ||
        !digest(e.versionFingerprint) || !digest(e.conclusionFingerprint) ||
        (e.outcome !== "observed" && e.outcome !== "unavailable") ||
        (e.outcome === "unavailable" && e.question === "identity") ||
        !["established", "supported", "contested", "unresolved", "unknown"].includes(e.standing) ||
        (e.standing === "established" && !ref(e.verificationRef)))
      throw new TypeError("MIZIZI_RECORDING_INVALID_CONCLUSION");
    return true;
  });
  // A source may support several fields, but it cannot change object or
  // payload within one read. Do not count repeated claims as corroboration.
  const origins = new Map<string, string>();
  for (const e of facts) {
    const origin = JSON.stringify([e.provider, e.objectId, e.sourcePayloadFingerprint, e.lineageKey]);
    if (origins.has(e.sourceId) && origins.get(e.sourceId) !== origin)
      throw new TypeError("MIZIZI_RECORDING_SOURCE_DRIFT");
    origins.set(e.sourceId, origin);
  }
  const versions = new Set(facts.map(e => e.versionFingerprint));
  const conflict = (rows: RecordingEvidenceV1[]) =>
    rows.some(e => e.standing === "contested") || new Set(rows.map(e => [e.outcome, e.conclusionFingerprint].join(":"))).size > 1;
  const identity = facts.filter(e => e.question === "identity");
  const contested = versions.size > 1 || conflict(identity);
  const established = !contested && identity.some(e => e.standing === "established");
  const remaining = grant.requestLimit - grant.requestsUsed;
  let planned = 0;

  // Edition, rank, attempt, case and display labels cannot change a knowledge key.
  const questions = QUESTIONS.filter(q => request.questions.includes(q)).map(question => {
    const key = createHash("sha256").update(JSON.stringify([CONTRACT, job.workspaceId, s.recording_id,
      s.determination_event_id, s.determination_revision, question, territory, grant.policyVersion])).digest("hex");
    const rows = facts.filter(e => e.question === question);
    // Field reuse cannot outlive the identity decision on which it depends.
    const dependencies = question === "identity" ? rows : [...identity, ...rows];
    const options = allowed(question) ? grant.capabilities[question] : [];
    if (!Array.isArray(options) || options.length > PROVIDERS.length || !Array.from(options).every(provider) ||
        new Set(options).size !== options.length)
      throw new TypeError("MIZIZI_RECORDING_INVALID_CAPABILITIES");

    const disputed = question === "identity" ? contested : conflict(rows);
    const awaitingIdentity = question !== "identity" && !established;
    const standing: Standing = disputed ? "contested" : awaitingIdentity ? "unresolved" :
      rows.some(e => e.standing === "established") ? "established" :
      rows.some(e => e.standing === "supported") ? "supported" :
      rows.some(e => e.standing === "unresolved") ? "unresolved" : "unknown";
    // Only a verified question-wide absence can suppress another lookup.
    // A single adapter miss is unresolved while other authorized leads remain.
    const unavailable = standing === "established" && rows.some(e => e.outcome === "unavailable");
    const action = !allowed(question) ? "prohibited" :
      awaitingIdentity ? "await_identity" :
      disputed ? "review" : unavailable ? "unavailable" : standing === "established" ? "reuse" :
      !options.length ? "no_capability" : planned >= remaining ? "defer" : "investigate";
    if (action === "investigate") planned++;
    const prohibited = !allowed("identity") || !allowed(question) || rows.some(e =>
      e.displayAllowed !== true || (question === "preview" && e.playbackAllowed !== true));
    return {
      question, key, standing, action,
      sourceReferences: [...new Set(rows.map(e => e.sourceId))].sort(),
      recheckAtMs: Math.min(deadlineMs, ...dependencies.flatMap(e =>
        [e.freshUntilMs, e.validUntil === null ? deadlineMs : Date.parse(e.validUntil)])),
      capabilities: action === "investigate" ? [...options] : [],
      publication: prohibited ? "prohibited" : "held",
    } as const;
  });

  return {
    contract: CONTRACT, grantId: grant.id, receiptId: job.receiptId, deadlineMs, questions,
    // One bounded next lookup per gap at most. Recheck authority before any future I/O.
    requestCeiling: planned,
  } as const;
}
