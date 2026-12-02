import Link from "next/link";
import { Stamp } from "./Stamp";

export type MastheadQuote = { text: string; attribution: string };

export function Masthead({ quote }: { quote?: MastheadQuote | null }) {
  return (
    <header className="border-b border-ink bg-card">
      <div className="mx-auto grid max-w-6xl grid-cols-[1fr_auto] items-stretch md:grid-cols-[auto_1fr_auto]">
        <div className="flex items-center px-4 py-4 md:border-r md:border-ink md:px-6">
          <Link href="/" className="font-display text-4xl leading-[0.85] md:text-5xl" aria-label="Hype Check, home">
            Hype
            <br />
            Check
          </Link>
        </div>
        <div className="col-span-2 order-last border-t border-ink px-4 py-4 md:order-none md:col-span-1 md:border-t-0 md:px-6">
          {quote ? (
            <figure data-testid="masthead-quote">
              <blockquote className="font-serif text-xl font-semibold leading-snug md:text-2xl">
                &ldquo;{quote.text}&rdquo;
              </blockquote>
              <figcaption className="label-mono mt-2 text-muted">{quote.attribution}</figcaption>
            </figure>
          ) : (
            <p className="label-mono text-muted">One headline. One study. Every claim checked.</p>
          )}
        </div>
        <div className="flex items-center border-l border-ink px-3 py-2 md:px-6">
          <Stamp />
        </div>
      </div>
    </header>
  );
}
