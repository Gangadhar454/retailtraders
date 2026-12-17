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
    <article className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-8">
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

      <header className="rounded-2xl bg-gradient-to-br from-[#0B1F44] via-[#122D61] to-[#163D7A] p-6 text-white shadow-lg sm:p-8">
        <div className="flex flex-wrap items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={iconPath}
            alt={brokerName}
            className="h-11 w-11 rounded-xl bg-white/10 p-1.5 object-contain"
          />
          <span className="rounded-full bg-emerald-500/20 px-3 py-1 text-xs font-bold text-emerald-300">
            100% Read-Only OAuth • Zero Manual Entry
          </span>
        </div>

        <h1 className="mt-4 text-3xl font-extrabold leading-tight sm:text-4xl">
          {brokerName} Verified P&amp;L Link — Share Real Trading Outcomes
        </h1>
        <p className="mt-3 max-w-2xl text-[15.5px] leading-7 text-blue-100/90">
          {tagline}
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href={`/publish?broker=${slug}`}
            className="rounded-xl bg-[#1D63ED] px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-[#154EC4]"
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

      <section className="space-y-4">
        <h2 className="text-xl font-extrabold text-foreground">
          How to Verify &amp; Share Your {brokerName} P&amp;L in 3 Steps
        </h2>
        <div className="grid gap-3.5 sm:grid-cols-3">
          {steps.map((s, idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-line bg-surface p-5 shadow-xs space-y-2"
            >
              <span className="grid h-7 w-7 place-items-center rounded-full bg-brand-soft text-xs font-extrabold text-brand">
                {idx + 1}
              </span>
              <p className="text-sm leading-6 text-ink-soft">{s}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-surface p-6 shadow-xs space-y-4">
        <h2 className="text-lg font-extrabold text-foreground">
          {brokerName} Verified P&amp;L FAQs
        </h2>
        <div className="space-y-4">
          {faqs.map((f) => (
            <div key={f.q} className="border-b border-line/60 pb-4 last:border-b-0 last:pb-0">
              <h3 className="text-sm font-bold text-foreground">{f.q}</h3>
              <p className="mt-1.5 text-sm leading-6 text-ink-soft">{f.a}</p>
            </div>
          ))}
        </div>
      </section>
    </article>
  );
}
