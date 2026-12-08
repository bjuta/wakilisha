import { WkDisclosure } from "@/components/design-system/primitives/Disclosure";
import type { ChartEditionViewModel } from "@/services/chartsPublic/viewModels";

const SOURCE_NAMES: Record<string,string> = {
  youtube_ke: "YouTube", apple_ke: "Apple Music", mdundo_ke: "Mdundo",
  audiomack_ke: "Audiomack", shazam_ke: "Shazam",
};
function observationTime(value: string | null) {
  if (!value) return "Not supplied";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Not supplied";
  return new Intl.DateTimeFormat("en-KE", {dateStyle:"medium",timeStyle:"short",timeZone:"Africa/Nairobi"}).format(date);
}
export function ChartEditionMethodology({edition}:{edition:ChartEditionViewModel}) {
  if (!edition.recordingGoverned) return null;
  return <section aria-label="Chart methodology and sources" className="border-b border-[var(--wk-divider)] px-4 py-5 sm:px-6">
    <h2 className="text-[14px] font-bold text-[var(--wk-text)]">How this chart is ranked</h2>
    <p className="mt-2 text-[13px] leading-relaxed text-[var(--wk-text-muted)]">{edition.methodology}</p>
    {edition.historicalSnapshot===true&&<p className="mt-2 text-[13px] font-semibold leading-relaxed text-[var(--wk-text)]">Retrospective edition dated {edition.date}. Published {observationTime(edition.publishedAt??null)} EAT. The original source collection dates below are retained; this is not a claim that each provider measured the week ending on the edition date.</p>}
    {edition.comparisonAvailable===false && <p className="mt-2 text-[12px] text-[var(--wk-text-muted)]">Rank changes are not shown because there is no comparable previous edition.</p>}
    <WkDisclosure summary="Source coverage and observation dates" triggerClassName="mt-3 min-h-11 text-left text-[13px] font-semibold text-[var(--wk-text)]" contentClassName="mt-2">
      {edition.sourceCoverage?.length===5 ? <div className="divide-y divide-[var(--wk-divider)]">
        {edition.sourceCoverage.map(source=><div key={source.sourceKey} className="py-3 text-[12px] leading-relaxed text-[var(--wk-text-muted)]">
          <div className="flex flex-wrap justify-between gap-2 text-[13px] font-semibold text-[var(--wk-text)]"><span>{SOURCE_NAMES[source.sourceKey]??source.sourceKey}</span><span>{source.weightPoints}% weight</span></div>
          <p>{source.observedDepth} of {source.expectedDepth} source positions observed. {source.resolved} resolved, {source.excluded} excluded, {source.unresolved} unresolved.</p>
          <p>Observed: {observationTime(source.observedAt)} EAT.</p>
          <p>Provider week ending: {source.providerWeekEndingDate??"Not supplied"}. Provider update: {observationTime(source.providerUpdatedAt)}.</p>
        </div>)}
      </div>:<p>Source coverage is unavailable for this response.</p>}
      <p className="mt-3 text-[12px] text-[var(--wk-text-muted)]">Unresolved observations are not silently excluded or assigned invented identities. The five source windows are not assumed to describe the same week.</p>
    </WkDisclosure>
  </section>;
}
