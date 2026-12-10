import { WkEditorialIntro, WkEditorialSection } from "@/components/design-system/layout/WorkbookEditorial";
import { Link } from "react-router-dom";
import { MetaTags } from "@/components/seo/MetaTags";
import { TOP100_METHODOLOGY, TOP100_METHODOLOGY_DETAIL } from "@/services/chartsPublic/publicMethodology";

const description = "Understand what the WAKILISHA Kenya Top 100 measures, how rankings are determined and how to interpret chart history.";
const sections = [
  { title: "What the chart measures", text: [TOP100_METHODOLOGY, "The Kenya Top 100 reflects music activity observed in Kenya. It is not restricted to artists of a particular nationality. It does not measure sales, royalties, total streams or the popularity of every recording in the country."] },
  { title: "Which recordings are considered", text: ["A recording is considered on the basis of relevant observed music activity. Titles, artist credits and recording identity are reviewed so that different references to the same recording are not treated as separate songs simply because their names differ.", "A recording does not need a WAKILISHA Registry profile to qualify for the chart. When a Registry identity is not established, the chart can show the recording and artist credit without creating a Track page."] },
  { title: "How rankings are determined", text: ["We consider relative position across eligible consumption and discovery evidence. Different kinds of activity are not interchangeable, and a ranking is not a sum of streams. Reviewed observations are combined under a consistent method to order recordings within an edition.", "Where evidence is missing or a recording cannot be reliably identified, we do not invent activity to fill the gap. The resulting positions reflect the evidence that can be used for that edition."] },
  { title: "Reading chart history", text: ["Each published edition has an edition date and a ranked list. Movement compares a recording with its position in the previous comparable edition. A new entry is appearing for the first time in the comparable published chart history, while a re-entry is a return after an absence.", "Best position is the highest rank reached in the comparable history up to that edition. Editions charted counts appearances, not necessarily consecutive weeks. When no comparable previous edition exists, movement is not available."] },
  { title: "Coverage and limitations", text: [TOP100_METHODOLOGY_DETAIL, "The chart is a relative ranking, not a census of music listening. A missing recording does not mean nobody listened to it. Positions close together should not be interpreted as a precise difference in audience size."] },
  { title: "Editorial integrity", text: ["WAKILISHA reviews the evidence and recording identities supporting a published ranking. Unreliable or conflicting observations are not treated as established facts. We retain records of editorial decisions so that published editions can be reviewed and corrections assessed.", "We welcome evidence-based corrections to recording titles, artist credits and chart information. A correction to a Registry identity does not automatically rewrite a published ranking."] },
];

const sectionId = (index: number) => `chart-methodology-${index + 1}`;

export default function ChartMethodologyPage() {
  return (
    <main className="min-h-screen bg-[var(--wk-bg)] text-[var(--wk-text)]">
      <MetaTags title="Chart methodology" description={description} url="https://wakilisha.africa/charts/methodology" />
      <div className="wk-container px-4 pb-20 md:px-6">
        <WkEditorialIntro eyebrow="WAKILISHA Charts" title="Chart methodology" description={description}>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to="/charts" className="wk-button wk-button-ghost">All charts</Link>
            <Link to="/charts/top100" className="wk-button wk-button-primary">Explore the Kenya Top 100</Link>
          </div>
        </WkEditorialIntro>
        <div className="grid items-start border-t border-[var(--wk-divider)] lg:grid-cols-[minmax(0,1fr)_minmax(0,760px)] lg:gap-12 xl:gap-20">
          <nav aria-label="Chart methodology sections" className="hidden lg:block lg:sticky lg:top-24 py-8">
            <p className="wk-editorial-eyebrow mb-4">On this page</p>
            <ul className="space-y-3">
              {sections.map((section, index) => <li key={section.title}><a className="text-[14px] font-semibold text-[var(--wk-text-soft)] hover:text-[var(--wk-brand)] focus-visible:underline" href={`#${sectionId(index)}`}>{section.title}</a></li>)}
              <li><a className="text-[14px] font-semibold text-[var(--wk-text-soft)] hover:text-[var(--wk-brand)] focus-visible:underline" href="#chart-methodology-contact">Questions and corrections</a></li>
            </ul>
          </nav>
          <article className="min-w-0">
            {sections.map((section, index) => (
              <div key={section.title} id={sectionId(index)} className="scroll-mt-28 border-b border-[var(--wk-divider)]">
                <WkEditorialSection title={section.title}>
                  <div className="space-y-4 text-[15px] leading-relaxed text-[var(--wk-text-muted)] md:text-[16px]">
                    {section.text.map(text => <p key={text}>{text}</p>)}
                  </div>
                </WkEditorialSection>
              </div>
            ))}
            <div id="chart-methodology-contact" className="scroll-mt-28">
              <WkEditorialSection title="Questions and corrections">
                <p className="text-[15px] leading-relaxed text-[var(--wk-text-muted)] md:text-[16px]">If you have a question about the chart or evidence for a correction, <Link to="/contact" className="font-semibold text-[var(--wk-brand)] hover:underline">contact WAKILISHA</Link>. Include the edition date, recording and relevant information.</p>
              </WkEditorialSection>
            </div>
          </article>
        </div>
      </div>
    </main>
  );
}
