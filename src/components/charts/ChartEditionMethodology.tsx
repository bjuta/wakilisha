import { Link } from "react-router-dom";
import { WkDisclosure } from "@/components/design-system/primitives/Disclosure";
import { WkIcon } from "@/components/design-system/Icon";
import type { ChartEditionViewModel } from "@/services/chartsPublic/viewModels";
import { TOP100_METHODOLOGY, TOP100_METHODOLOGY_DETAIL } from "@/services/chartsPublic/publicMethodology";

export function ChartEditionMethodology({edition}:{edition:ChartEditionViewModel}) {
  if (!edition.recordingGoverned) return null;
  const mdundo = edition.sourceCoverage?.find(row => row.sourceKey==="mdundo_ke" &&
    row.expectedDepth===100 && (row.observedDepth===98 || row.observedDepth===99));
  return <section aria-label="Chart methodology" className="border-t border-[var(--wk-divider)] px-4 py-5 sm:px-6">
    {mdundo && <p className="mb-3 text-[13px] leading-relaxed text-[var(--wk-text-muted)]">
      Mdundo supplied {mdundo.observedDepth} of {mdundo.expectedDepth} chart positions for this edition. We used only verified positions and kept the same source weights and ranking method.
    </p>}
    <WkDisclosure defaultExpanded={false}
      summary={expanded => <><span>How this chart is ranked</span><WkIcon name={expanded ? "ArrowUpS" : "ArrowDownS"} size={16} aria-hidden="true" /></>}
      triggerClassName="flex w-full items-center justify-between gap-3 py-2 text-left text-[15px] font-bold text-[var(--wk-text)]"
      contentClassName="space-y-3 pt-2 text-[13px] leading-relaxed text-[var(--wk-text-muted)]">
      <p>{TOP100_METHODOLOGY}</p>
      <p>{TOP100_METHODOLOGY_DETAIL}</p>
      <Link to="/charts/methodology" className="inline-flex items-center gap-1 font-semibold text-[var(--wk-brand)] underline-offset-4 hover:underline">Read the methodology <WkIcon name="ArrowRight" size={14} aria-hidden="true" /></Link>
    </WkDisclosure>
  </section>;
}
