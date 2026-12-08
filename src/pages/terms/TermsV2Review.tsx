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
  return <main className="min-h-screen bg-[var(--wk-bg)] text-[var(--wk-text)]">
    <article className="mx-auto max-w-[760px] px-5 pb-20 pt-12 sm:px-8 sm:pt-20">
      <header className="border-b border-[var(--wk-divider)] pb-8">
        <h1 className="text-[clamp(32px,5vw,52px)] font-black leading-tight tracking-[-0.04em]">{document.title}</h1>
        {effectiveDate ? <>
          <p className="mt-3 text-[14px] text-[var(--wk-text-muted)]">Version 2.0 · Effective <time dateTime={effectiveDate}>{effectiveDate}</time></p>
          <p className="mt-3 text-[14px] leading-relaxed"><Link className="underline underline-offset-2" to="/terms?version=2026-06-19">Previous Terms of Service (19 June 2026)</Link></p>
        </> : <>
          <p className="mt-3 text-[14px] text-[var(--wk-text-muted)]">Version 2.0 · Review text · Not yet in force</p>
          <p className="mt-3 text-[14px] leading-relaxed">The current <Link className="underline underline-offset-2" to="/terms">Terms of Service</Link> remain in force.</p>
        </>}
      </header>
      <div className="space-y-10 pt-8">
        {sections.map((section, index) => <section key={section.title} aria-labelledby={`terms-v2-${index + 1}`}>
          <h2 id={`terms-v2-${index + 1}`} className="mb-4 text-[20px] font-bold tracking-[-0.02em]">{section.title}</h2>
          <div className="space-y-4 text-[15px] leading-relaxed text-[var(--wk-text-muted)]">
            {section.content.map((block,i) => block.kind === "list"
              ? <ul key={i} className="list-disc space-y-2 pl-5">{block.items.map((item,j)=><li key={j}><LegalText text={item}/></li>)}</ul>
              : <p key={i}><LegalText text={block.text}/></p>)}
          </div>
        </section>)}
      </div>
    </article>
  </main>;
}

/** Local review only. The active legal version is unchanged until enactment. */
export default function TermsV2Review() {
  return <TermsV2Document />;
}
