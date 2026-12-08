import { Fragment } from "react";
import { Link } from "react-router-dom";

type LegalBlock = { kind: "paragraph"; text: string } | { kind: "list"; items: string[] };
const sections: { title: string; content: LegalBlock[] }[] = [
  {
    "title": "1. About these terms",
    "content": [
      {
        "kind": "paragraph",
        "text": "These Terms and Conditions govern your use of WAKILISHA, including its websites, applications, charts, Music Registry, artist and people profiles, articles, research, audio, video, playlists, community features, APIs, feeds, digital products, and other services we make available (the Services). “WAKILISHA”, “we”, “us” and “our” refer to WAKILISHA Creative Enterprises, the operator of the Services, based in Nairobi, Kenya. “You” means the individual or organisation using the Services, including anyone acting through an employee, contractor, representative, automated system or agent on its behalf."
      },
      {
        "kind": "paragraph",
        "text": "Please read these terms and our Privacy Policy before using the Services. Where we require acceptance, you must agree before using the relevant feature. Additional terms may apply to paid services, creator services, licensed data, APIs, and other specific features. Where a paid feature is available, its applicable price, renewal, cancellation, and refund conditions must be disclosed before purchase, subject to mandatory consumer rights. If you use a feature that requires you to be of a particular age or have parental or guardian authorization, you must meet the applicable legal and feature requirements. If a separately signed agreement expressly grants a right, that agreement governs that right. These terms do not limit rights that cannot lawfully be waived."
      }
    ]
  },
  {
    "title": "2. What you may do",
    "content": [
      {
        "kind": "paragraph",
        "text": "You may browse public content for ordinary discovery, read articles, listen to or watch content through authorized playback features, create and manage an account, share canonical links and use official sharing features. You may submit corrections, contributions and requests through the channels provided. You may access and export your own information using the features and lawful rights available to you."
      },
      {
        "kind": "paragraph",
        "text": "You may quote or report individual facts and use material to the extent permitted by applicable law, including relevant copyright exceptions. Where attribution is required, acknowledge the author or rightsholder and source accurately. Do not imply endorsement, reproduce protected compilations without authorization, or misrepresent WAKILISHA’s findings. This permission does not grant a general right to harvest, republish, train models on, redistribute or commercially exploit our content or databases."
      },
      {
        "kind": "paragraph",
        "text": "Accessibility tools used to support ordinary authorized use, and conventional indexing or link previews expressly permitted by our published crawler policy, may operate within their permitted purpose and limits. Access for one purpose is not permission to use the same material for another purpose."
      }
    ]
  },
  {
    "title": "3. Intellectual property and cultural information",
    "content": [
      {
        "kind": "paragraph",
        "text": "WAKILISHA and its licensors retain their rights in the original expression, selection and arrangement, charts, chart histories, editorial compilations, data collections, software, interface designs, original research, methods, graphics, names, logos and other material they own or are entitled to protect. Rights are reserved except where expressly granted or permitted by law."
      },
      {
        "kind": "paragraph",
        "text": "Our Music Registry and other cultural records contain facts, contributions, and material that may be owned by artists, writers, photographers, labels, publishers, users, or other rightsholders. Recording a fact or displaying material does not transfer ownership of it to WAKILISHA. We do not claim exclusive rights over independently obtained public facts or material that is in the public domain. Openly licensed material remains subject to its applicable license. Third-party music, artwork, audiovisual works and other protected content remain subject to the rights and conditions of their respective owners."
      },
      {
        "kind": "paragraph",
        "text": "The right to view content does not grant a license to extract or reuse the collection, reproduce its protected structure, exploit our confidential information, copy our software or use our brand to mislead others."
      }
    ]
  },
  {
    "title": "4. Data access, extraction and reuse",
    "content": [
      {
        "kind": "paragraph",
        "text": "Unless we have expressly authorized the particular activity in writing or applicable law permits it notwithstanding these terms, you must not:"
      },
      {
        "kind": "list",
        "items": [
          "Systematically collect, scrape, crawl, harvest, copy, download, record, extract or aggregate content or data from the Services, whether manually, automatically or through a combination of methods.",
          "Reconstruct, replicate, synchronize, mirror or republish our charts, Registry, cultural graph, editorial archives, curated playlists, databases or other collections, including by accumulating smaller portions over time.",
          "Sell, rent, sublicense, exchange, distribute or provide extracted material to others, including data brokers, aggregators, commercial intelligence services, competing products, archives or dataset marketplaces, outside an expressly authorized scope.",
          "Use our systems as an unauthorized data feed, build a substitute for our Services using extracted material, or reverse engineer nonpublic research, scoring, identity-resolution or integrity methods through systematic extraction or probing.",
          "Access nonpublic data, raw source evidence, restricted endpoints, credentials, drafts, private messages or private user information without authority, even if exposed inadvertently.",
          "Circumvent, disable or evade authentication, access controls, usage limits, restrictions on media access or other protective measures; use false identities, unauthorized accounts, intermediaries or distributed requests for such evasion; or interfere with availability, integrity or security.",
          "Remove or falsify rights information, source acknowledgements, credits, dates, publication context or other provenance information when using protected content; present altered chart results as official WAKILISHA results."
        ]
      },
      {
        "kind": "paragraph",
        "text": "These restrictions concern the activity and its purpose, regardless of the tool used, whether data is collected all at once or incrementally, and whether you obtain the material directly or knowingly through an unauthorized intermediary. They do not prohibit independent lawful research, independently sourced public facts, lawful interoperability, security research undertaken under an applicable authorization or other rights that cannot lawfully be restricted."
      }
    ]
  },
  {
    "title": "5. Artificial intelligence, machine learning and autonomous agents",
    "content": [
      {
        "kind": "paragraph",
        "text": "Except under a separate written license that expressly permits the relevant use, or to the extent required by applicable law, you must not use WAKILISHA content, data, material or outputs obtained from the Services, or copies and derived representations of that material, for any of the following:"
      },
      {
        "kind": "list",
        "items": [
          "Developing, pretraining, training, fine-tuning, adapting, evaluating, benchmarking, reinforcing, distilling or otherwise improving artificial intelligence, machine learning, statistical learning or generative systems using the protected material as data.",
          "Building or supplying training or evaluation corpora, synthetic datasets, annotations, embeddings, vector databases, knowledge graphs, model memories, retrieval systems or reusable indexes based on unauthorized extraction of our material.",
          "Automated inference-time retrieval, grounding, retrieval-augmented generation, answer generation or automated summarisation that systematically acquires, retains, redistributes or substitutes for our content outside an authorized purpose.",
          "Producing replicas or competing collections through an AI or automated system, generating misleading synthetic cultural records, or using our protected content to imitate an artist’s voice, likeness, performance or other protected expression without the necessary rights.",
          "Instructing, arranging, funding, facilitating, or procuring another person, contractor, crawler, model provider, agent, or data supplier to do any prohibited activity on your behalf."
        ]
      },
      {
        "kind": "paragraph",
        "text": "We reserve text and data mining rights in material we own or are entitled to protect. Our machine-readable reservations and crawler policy communicate access and reuse preferences. The absence of a particular bot name or technical restriction is not an additional license. Permission to index ordinary search results, where granted, does not by itself authorize model training, grounding, synthetic content production or redistribution."
      },
      {
        "kind": "paragraph",
        "text": "An agent acting for you may exercise only the rights you have actually granted it and that we have authorized for the relevant feature. It must not request broader access, circumvent controls, impersonate another actor, or retain and disclose material beyond the permitted purpose. You remain responsible for the activities you authorize or direct, subject to applicable law. You must not delegate access beyond the original authorization or permit a third party to retain or use material outside the permitted scope. When authorization ends, you must stop the relevant access and direct your authorized delegates to stop as well. Automated access requiring a license must identify its responsible operator, obey the agreed scope, rates and retention limits, and stop when authorization expires or is revoked."
      },
      {
        "kind": "paragraph",
        "text": "Nothing in this section restricts non-waivable statutory exceptions, lawful use of independently sourced facts, or permitted accessibility tools. Where law permits a particular text or data mining exception despite a reservation, these terms do not purport to override it."
      }
    ]
  },
  {
    "title": "6. Licensed access and APIs",
    "content": [
      {
        "kind": "paragraph",
        "text": "Access keys, partner feeds, bulk extracts, research access and commercial data products require specific authorization. A license must identify the data, permitted purpose, duration, authorized recipients, use limits and any rights to retain, share, reproduce or process it. Training and other AI uses require express permission; they are not included by implication."
      },
      {
        "kind": "paragraph",
        "text": "Do not share keys, transfer access, exceed quotas, combine data for an unauthorized purpose or allow third parties to use a license outside its terms. Where the agreement requires it, keep usage records, report incidents, assist verification, and stop use and delete or return retained material on expiry or revocation, subject to legal retention duties. Any right to audit, inspect, certify deletion, or address trained models is governed by the applicable agreement and law. A grant to access data does not confer rights to distribute models, create synthetic data, sell derived products, or retain reusable embeddings. These uses require express authorization where they involve our protected material. Authorized processing partners must comply with the applicable onward-use, security, incident-reporting, and termination obligations. Deletion of a dataset does not establish that a model has ceased to use it. Any model-related remedy must follow the relevant agreement and applicable law. We may restrict or revoke access in accordance with those terms."
      },
      {
        "kind": "paragraph",
        "text": "Contact hello@wakilisha.africa for licensing, research access or commercial reuse enquiries. We will assess the requested use and the rights available to grant it."
      }
    ]
  },
  {
    "title": "7. Charts, Registry and editorial integrity",
    "content": [
      {
        "kind": "paragraph",
        "text": "WAKILISHA publishes its own editorially governed chart rankings and cultural records. Our chart results reflect reviewed evidence available to us under the applicable methodology. Coverage, observation periods and reporting delays may vary. Rankings are not a census of national listening and do not necessarily represent total plays, revenue or every listener. An edition date identifies the chart edition. Evidence windows may differ from one another and from that date."
      },
      {
        "kind": "paragraph",
        "text": "Our public methodology explains the meaning and limitations of the rankings. Our research, detailed methodology, private evidence, and integrity controls remain protected to the extent permitted by law. We may withhold confidential details while providing appropriate information about scope, uncertainty and corrections, subject to our legal obligations."
      },
      {
        "kind": "paragraph",
        "text": "Do not manipulate our charts, manufacture engagement, submit false evidence or credits, impersonate cultural participants, interfere with reviews or use WAKILISHA to misrepresent commercial performance. We may investigate suspected manipulation and correct, annotate or withdraw affected publications through our governance processes. We welcome documented corrections and will assess them on their evidence. Chart and Registry information is informational and should not be treated as conclusive evidence of ownership, rights, earnings or national market share."
      }
    ]
  },
  {
    "title": "8. Music, video, images and playlists",
    "content": [
      {
        "kind": "paragraph",
        "text": "Content is available only through the features and rights granted for it. You may not record, rip, capture, redistribute, rehost, remove protection from or exploit protected media beyond the permitted scope, except where applicable law allows. A preview, embed, stream, download feature or public playlist does not necessarily grant ownership or a right to use a recording, composition, artwork, likeness, selection or arrangement elsewhere."
      },
      {
        "kind": "paragraph",
        "text": "Third-party services and media may have their own terms, availability, territory restrictions and rights. We cannot grant rights that we do not hold. Respect artists’ and contributors’ credits and use authorized sharing tools or links where appropriate."
      }
    ]
  },
  {
    "title": "9. Your account and contributions",
    "content": [
      {
        "kind": "paragraph",
        "text": "Provide accurate information, protect your account, and tell us promptly if you suspect unauthorized access. You may only act for an artist, organisation or another person when you have authority to do so. You must not buy or sell unauthorized access, impersonate others or share restricted credentials."
      },
      {
        "kind": "paragraph",
        "text": "You retain ownership of your original contributions. By submitting content, you grant WAKILISHA the nonexclusive rights necessary to receive, review, store, moderate, display, reproduce and distribute that content through the Services for the purposes for which you submitted it, subject to your chosen visibility, applicable law and any separate contributor agreement. This includes reasonable technical formatting and delivery. It does not automatically grant a general right to train AI models on your private submissions or commercially license them for unrelated purposes. Any additional grant of intellectual property rights must be separately authorized or permitted by law. Any personal data processing must also have an appropriate lawful basis."
      },
      {
        "kind": "paragraph",
        "text": "Only submit material you have the right to provide. Respect third-party rights, privacy and accurate attribution. You must not submit unlawful material, malware, harassment, spam, fabricated identities or misleading claims. We may moderate or remove material as appropriate. A contribution, correction, or claim of authority is not automatically accepted as fact. You must not knowingly submit fabricated or misleading evidence, including AI-generated claims presented as independently verified material. Account deletion, correction, withdrawal and retention are governed by applicable law, our Privacy Policy and any relevant agreement; lawful historical, audit or legal records may need to be preserved in a proportionate form."
      }
    ]
  },
  {
    "title": "10. Privacy and personal information",
    "content": [
      {
        "kind": "paragraph",
        "text": "Our Privacy Policy describes how we process personal information and how to exercise your rights. Access to a public profile does not authorize bulk collection, profiling, identity resolution, tracking, marketing or model training using personal data. You must have an appropriate lawful basis and meet your obligations if you process personal information obtained through the Services."
      },
      {
        "kind": "paragraph",
        "text": "Do not expose private contact details, private messages, nonpublic artist information, restricted financial data, or other personal information without authority. Do not combine our Services or their data with other sources for unauthorized surveillance, re-identification, harmful profiling, sensitive inference, harassment, or discrimination. Do not attempt to identify people from anonymized or aggregated data in violation of law or agreed restrictions. These provisions do not prevent lawful reporting, authorized research, or the exercise of statutory rights. We may use proportionate security and abuse-prevention measures, with appropriate safeguards and retention. Nothing in these terms limits your rights under applicable data protection law."
      }
    ]
  },
  {
    "title": "11. Brand, attribution and third-party links",
    "content": [
      {
        "kind": "paragraph",
        "text": "You may refer accurately to WAKILISHA and link to its public pages. You must not use our name, logo, domain, design, official marks or other brand material to impersonate us, mislead users, imply sponsorship or endorsement, or pass off another service as WAKILISHA. Separate permission may be required for commercial brand use. Lawful descriptive references and criticism remain permitted."
      },
      {
        "kind": "paragraph",
        "text": "Links to external services do not imply an endorsement or transfer of rights. External services are governed by their own terms. We are not responsible for matters outside our control, subject to applicable law."
      }
    ]
  },
  {
    "title": "12. Security, enforcement and remedies",
    "content": [
      {
        "kind": "paragraph",
        "text": "We may monitor for abuse using proportionate measures, limit or refuse requests, challenge suspicious access, suspend accounts or licenses, revoke credentials, block unauthorized automated access, remove or restrict content, or preserve relevant evidence where lawful and necessary. We may act without prior notice where immediate action is reasonably necessary for security, legal compliance or protection of others. Where appropriate, we will provide a reason and a way to seek review. We will consider the nature of the conduct, actual risk, and applicable rights when choosing a response. Contact us if you believe a restriction was applied in error."
      },
      {
        "kind": "paragraph",
        "text": "If misuse occurs, we may request cessation, removal or deletion of unauthorized copies, and pursue remedies available under applicable contract, intellectual property, privacy or other law. This may include lawful notices, court orders and compensation where legally available. These terms do not declare every violation a criminal offence, create automatic damages or permit disproportionate action. We will respect legitimate rights and mandatory legal procedures."
      },
      {
        "kind": "paragraph",
        "text": "To report infringement, impersonation, security concerns, data misuse or incorrect cultural information, contact hello@wakilisha.africa with the relevant URL, description, supporting evidence and your contact information. Do not include passwords or unnecessary personal data. Where you are a rightsholder, identify the material and the basis of your rights. We will assess reports through the applicable process. We may request clarification or evidence of authority. We will respect applicable notice, correction, review, and privacy rights. Please report suspected vulnerabilities responsibly without accessing, extracting, or altering information beyond your authorization."
      }
    ]
  },
  {
    "title": "13. Availability and liability",
    "content": [
      {
        "kind": "paragraph",
        "text": "We aim to maintain useful, accurate and available Services, but information, coverage and third-party media may be incomplete, delayed, corrected or unavailable. To the extent permitted by law, the Services are provided without guarantees beyond those expressly agreed or required by law. We are not responsible for losses caused by reliance on information beyond its stated purpose or circumstances outside our reasonable control, to the extent permitted by law."
      },
      {
        "kind": "paragraph",
        "text": "To the extent permitted by applicable law, WAKILISHA is not liable for indirect or consequential loss arising from use of the Services. Nothing excludes liability that cannot lawfully be excluded, including applicable consumer rights, liability for fraud or other mandatory obligations. Any paid feature is also subject to its specific terms and mandatory consumer protections."
      }
    ]
  },
  {
    "title": "14. Changes, termination and governing law",
    "content": [
      {
        "kind": "paragraph",
        "text": "We may revise these terms to reflect changes to the Services, law or our operating practices. We will publish the new version and effective date and provide appropriate notice of material changes. Where consent or renewed acceptance is required, we will obtain it. Changes do not retroactively establish consent or rights that did not previously exist."
      },
      {
        "kind": "paragraph",
        "text": "You may stop using the Services and exercise account closure or deletion rights through the available account settings or by contacting us. On termination, access rights end, but provisions concerning rights ownership, previously incurred obligations, confidentiality, lawful evidence preservation, misuse and dispute resolution continue to the extent applicable."
      },
      {
        "kind": "paragraph",
        "text": "These terms are governed by the laws of Kenya. Disputes may be brought before the competent courts in Kenya, subject to mandatory consumer protections, jurisdictional rules and rights to use applicable regulators or other lawful dispute-resolution procedures. Contact us first where practical; doing so is not a precondition to exercising a statutory right."
      },
      {
        "kind": "paragraph",
        "text": "If any provision is unenforceable, the remaining provisions continue to the extent permitted by law."
      }
    ]
  },
  {
    "title": "15. Contact",
    "content": [
      {
        "kind": "paragraph",
        "text": "For questions about these terms, data licensing, rights, corrections or misuse, contact hello@wakilisha.africa or visit the WAKILISHA contact page."
      }
    ]
  }
];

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
        <h1 className="text-[clamp(32px,5vw,52px)] font-black leading-tight tracking-[-0.04em]">Terms and Conditions</h1>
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
