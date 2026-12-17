import Link from "next/link";

interface BrokerLandingProps {
  brokerName: string;
  slug: string;
  iconPath: string;
  tagline: string;
  steps: string[];
  faqs: Array<{ q: string; a: string }>;
}

export function BrokerVerifyLanding({
  brokerName,
  slug,
  iconPath,
  tagline,
  steps,
  faqs,
}: BrokerLandingProps) {
  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-6">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: faqs.map((f) => ({
              "@type": "Question",
              name: f.q,
              acceptedAnswer: { "@type": "Answer", text: f.a },
            })),
          }),
        }}
      />

      <header className="rounded-2xl bg-gradient-to-r from-[#0B1F44] via-[#122D61] to-[#163D7A] p-6 text-white shadow-lg sm:p-8">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={iconPath}
            alt={brokerName}
            className="h-10 w-10 rounded-xl bg-white/10 p-1.5 object-contain"
          />
          <span className="rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-300">
            100% Read-Only OAuth • Zero Manual Entry
          </span>
        </div>

        <h1 className="mt-4 text-2xl font-extrabold sm:text-3xl">
          {brokerName} Verified P&amp;L Link — Share Real Trading Outcomes
        </h1>
        <p className="mt-2 text-sm text-blue-100/90 sm:text-base">{tagline}</p>

        <div className="mt-5 flex flex-wrap gap-3">
          <Link
            href={`/publish?broker=${slug}`}
            className="rounded-xl bg-[#1D63ED] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#154EC4]"
          >
            Connect {brokerName} Free →
          </Link>
          <Link
            href="/indian-retail-traders"
            className="rounded-xl border border-white/25 bg-white/10 px-5 py-2.5 text-sm font-semibold text-white hover:bg-white/20"
          >
            View Live Retail Sentiment
          </Link>
        </div>
      </header>

      <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs space-y-4">
        <h2 className="text-lg font-bold text-foreground">
          How to Verify &amp; Share Your {brokerName} P&amp;L in 3 Steps
        </h2>
        <ol className="space-y-3 text-sm text-ink-soft">
          {steps.map((s, idx) => (
            <li key={idx} className="flex gap-3">
              <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-soft text-xs font-bold text-brand">
                {idx + 1}
              </span>
              <span>{s}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs space-y-4">
        <h2 className="text-lg font-bold text-foreground">
          {brokerName} Verified P&amp;L FAQs
        </h2>
        <div className="space-y-3">
          {faqs.map((f) => (
            <div key={f.q} className="border-b border-line/60 pb-3 last:border-b-0 last:pb-0">
              <h3 className="text-sm font-bold text-foreground">{f.q}</h3>
              <p className="mt-1 text-sm text-ink-soft">{f.a}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
