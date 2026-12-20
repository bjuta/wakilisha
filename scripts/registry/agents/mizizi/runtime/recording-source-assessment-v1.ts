/** Decision proposal only. Inputs must be reconstructed by the trusted server
 * from retained evidence and current policy, never supplied by a browser.
 * This function grants no Registry write or publication authority.
 */
export type SourceClass = "primary_authority" | "independent_reporting" | "lead";
export type Evidence = Readonly<{
  id: string; sourceUrl: string; publisher: string; excerpt: string;
  observedAt: string; value: string; subjectKey: string; field: string;
  sourceClass: SourceClass; originGroup: string | null;
  provenanceVerified: boolean; permitted: boolean; authorityForField: boolean;
}>;
export type Assessment = Readonly<{
  contract: "mizizi.recording_source_assessment.v1";
  disposition: "direct" | "corroborated" | "review" | "defer";
  reason: string; value: string | null; score: number;
  evidence: readonly Evidence[];
}>;

// Integer policy points, not probabilities. One origin contributes at most
// its highest weight. Syndication and copied reports share an origin group.
export const SOURCE_POINTS: Readonly<Record<SourceClass, number>> = Object.freeze({
  primary_authority: 4, independent_reporting: 2, lead: 0,
});
export function assessRecordingSourceV1(input: {
  subjectKey: string; field: string; evidence: readonly Evidence[];
}): Assessment {
  const evidence = input.evidence.filter(e => {
    if (!e || e.subjectKey !== input.subjectKey || e.field !== input.field ||
      !e.permitted || !e.provenanceVerified || !e.id || !e.publisher ||
      !e.value?.trim() || !e.excerpt?.trim() || !Number.isFinite(Date.parse(e.observedAt)) ||
      !Object.hasOwn(SOURCE_POINTS, e.sourceClass)) return false;
    try {
      const u = new URL(e.sourceUrl);
      return u.protocol === "https:" && !u.username && !u.password;
    } catch { return false; }
  });
  const result = (disposition: Assessment["disposition"], reason: string,
    value: string | null = null, score = 0): Assessment => ({
      contract: "mizizi.recording_source_assessment.v1", disposition, reason, value, score, evidence,
    });
  if (!evidence.length) return result("defer", "no_verified_permitted_evidence");
  const values = new Set(evidence.map(e => e.value.trim()));
  if (values.size !== 1) return result("review", "conflicting_values");
  const value = [...values][0];
  if (evidence.some(e => e.sourceClass === "primary_authority" && e.authorityForField))
    return result("direct", "verified_field_authority", value, 4);
  const origins = new Map<string, number>();
  for (const e of evidence) {
    // Primary sources outside their verified authority do not get direct points.
    const points = e.sourceClass === "independent_reporting" ? 2 : 0;
    if (e.originGroup?.trim() && points)
      origins.set(e.originGroup, Math.max(origins.get(e.originGroup) ?? 0, points));
  }
  const score = [...origins.values()].reduce((a,b) => a+b, 0);
  if (origins.size >= 2 && score >= 4)
    return result("corroborated", "independent_origins", value, score);
  return result("review", "insufficient_independent_support", value, score);
}
