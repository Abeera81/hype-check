import type { Quote } from "@/lib/schemas";

export function QuoteDisclosure({ summary, quotes }: { summary: string; quotes: Quote[] }) {
  if (quotes.length === 0) return null;
  return (
    <details className="mt-2 text-sm">
      <summary className="font-semibold text-muted underline decoration-dotted underline-offset-4">{summary}</summary>
      <ul className="mt-2 space-y-2">
        {quotes.map((quote, index) => (
          <li key={index} className="border-l-4 border-rule pl-3">
            <span className="block text-xs font-semibold uppercase tracking-wide text-muted">
              {quote.source === "article" ? "Article" : `Paper${quote.section ? `, ${quote.section}` : ""}`}
            </span>
            <q className="font-serif">{quote.text}</q>
          </li>
        ))}
      </ul>
    </details>
  );
}
