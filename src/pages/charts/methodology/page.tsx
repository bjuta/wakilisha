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

export default function ChartMethodologyPage() {
  return <main className="min-h-screen bg-[var(--wk-bg)] text-[var(--wk-text)]">
    <MetaTags title="Chart methodology" description={description} url="https://wakilisha.africa/charts/methodology" />
    <article className="mx-auto max-w-[760px] px-5 pb-20 pt-12 sm:px-8 sm:pt-20">
      <header className="border-b border-[var(--wk-divider)] pb-8">
        <Link to="/charts" className="text-[13px] font-semibold text-[var(--wk-brand)] hover:underline">All charts</Link>
        <h1 className="mt-4 text-[clamp(32px,5vw,52px)] font-black leading-tight tracking-[-0.04em]">Chart methodology</h1>
        <p className="mt-4 text-[16px] leading-relaxed text-[var(--wk-text-muted)]">{description}</p>
      </header>
      <div className="space-y-9 pt-8">
        {sections.map(section => <section key={section.title}>
          <h2 className="mb-3 text-[20px] font-bold tracking-[-0.02em]">{section.title}</h2>
          <div className="space-y-3 text-[15px] leading-relaxed text-[var(--wk-text-muted)]">{section.text.map(text => <p key={text}>{text}</p>)}</div>
        </section>)}
        <section className="border-t border-[var(--wk-divider)] pt-6">
          <h2 className="mb-3 text-[20px] font-bold">Questions and corrections</h2>
          <p className="text-[15px] leading-relaxed text-[var(--wk-text-muted)]">If you have a question about the chart or evidence for a correction, <Link to="/contact" className="font-semibold text-[var(--wk-brand)] hover:underline">contact WAKILISHA</Link>. Include the edition date, recording and relevant information.</p>
          <Link to="/charts/top100" className="mt-5 inline-flex font-semibold text-[var(--wk-brand)] hover:underline">Explore the Kenya Top 100</Link>
        </section>
      </div>
    </article>
  </main>;
}
