import { WkEditorialIntro, WkEditorialSection } from "@/components/design-system/layout/WorkbookEditorial";
import { Fragment } from "react";
import { Link } from "react-router-dom";
import document from "./documents/terms-v2.0.json";

type LegalBlock = { kind: "paragraph"; text: string } | { kind: "list"; items: string[] };
const sections = document.sections as { title: string; content: LegalBlock[] }[];

function LegalText({text}:{text:string}) {
  return <>{text.split(/(hello@wakilisha\.africa|Privacy Policy|WAKILISHA contact page)/g).map((part,i) =>
    <Fragment key={i}>{part === "hello@wakilisha.africa"
      ? <a className="underline underline-offset-2" href="mailto:hello@wakilisha.africa">{part}</a>
      : part === "Privacy Policy" ? <Link className="underline underline-offset-2" to="/privacy">{part}</Link>
      : part === "WAKILISHA contact page" ? <Link className="underline underline-offset-2" to="/contact">{part}</Link>
      : part}</Fragment>)}</>;
}

/** A single text authority for review and eventual enactment. Do not pass an
 * effective date until the approved release is bound to the acceptance ledger. */
export function TermsV2Document({ effectiveDate }: { effectiveDate?: string }) {
  return (
    <main className="min-h-screen bg-[var(--wk-bg)] text-[var(--wk-text)]">
      <div className="wk-container px-4 pb-20 md:px-6">
        <WkEditorialIntro eyebrow="Legal" title={document.title}>
          {effectiveDate ? <>
            <p className="wk-editorial-dek">Version 2.0 · Effective <time dateTime={effectiveDate}>{effectiveDate}</time></p>
            <p className="mt-3 text-[14px] leading-relaxed"><Link className="underline underline-offset-2" to="/terms?version=2026-06-19">Previous Terms of Service (19 June 2026)</Link></p>
          </> : <>
            <p className="wk-editorial-dek">Version 2.0 · Review text · Not yet in force</p>
            <p className="mt-3 text-[14px] leading-relaxed">The current <Link className="underline underline-offset-2" to="/terms">Terms of Service</Link> remain in force.</p>
          </>}
        </WkEditorialIntro>
        <div className="grid items-start border-t border-[var(--wk-divider)] lg:grid-cols-[minmax(0,1fr)_minmax(0,760px)] lg:gap-12 xl:gap-20">
          <nav aria-label="Terms sections" className="hidden lg:block lg:sticky lg:top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto py-8">
            <p className="wk-editorial-eyebrow mb-4">On this page</p>
            <ol className="space-y-3">
              {sections.map((section, index) => <li key={section.title}><a className="text-[14px] font-semibold text-[var(--wk-text-soft)] hover:text-[var(--wk-brand)] focus-visible:underline" href={`#terms-v2-${index + 1}`}>{section.title}</a></li>)}
            </ol>
          </nav>
          <article className="min-w-0">
            {sections.map((section, index) => (
              <div key={section.title} id={`terms-v2-${index + 1}`} className="scroll-mt-28 border-b border-[var(--wk-divider)] last:border-b-0">
                <WkEditorialSection title={section.title}>
                  <div className="space-y-4 text-[15px] leading-relaxed text-[var(--wk-text-muted)] md:text-[16px]">
                    {section.content.map((block, i) => block.kind === "list"
                      ? <ul key={i} className="list-disc space-y-2 pl-5">{block.items.map((item, j) => <li key={j}><LegalText text={item}/></li>)}</ul>
                      : <p key={i}><LegalText text={block.text}/></p>)}
                  </div>
                </WkEditorialSection>
              </div>
            ))}
          </article>
        </div>
      </div>
    </main>
  );
}

/** Local review only. The active legal version is unchanged until enactment. */
export default function TermsV2Review() {
  return <TermsV2Document />;
}
