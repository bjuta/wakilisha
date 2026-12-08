import type { ChartEditionViewModel } from "@/services/chartsPublic/viewModels";
import { TOP100_METHODOLOGY_DETAIL } from "@/services/chartsPublic/publicMethodology";

export function ChartEditionMethodology({edition}:{edition:ChartEditionViewModel}) {
  if (!edition.recordingGoverned) return null;
  return <section aria-label="Chart methodology" className="border-b border-[var(--wk-divider)] px-4 py-5 sm:px-6">
    <h2 className="text-[14px] font-bold text-[var(--wk-text)]">How this chart is ranked</h2>
    <p className="mt-2 text-[13px] leading-relaxed text-[var(--wk-text-muted)]">{edition.methodology}</p>
    <p className="mt-2 text-[13px] leading-relaxed text-[var(--wk-text-muted)]">{TOP100_METHODOLOGY_DETAIL}</p>
    {edition.comparisonAvailable===false && <p className="mt-2 text-[12px] text-[var(--wk-text-muted)]">Rank changes are not shown because there is no comparable previous edition.</p>}
  </section>;
}
