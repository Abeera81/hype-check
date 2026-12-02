import type { Quote } from "@/lib/schemas";

export function QuoteDisclosure({ summary, quotes }: { summary: string; quotes: Quote[] }) {
  if (quotes.length === 0) return null;
  return (
    <details className="mt-2">
      <summary className="label-mono font-medium text-muted underline decoration-dotted underline-offset-4">
        {summary}
      </summary>
      <ul className="mt-2 space-y-2">
        {quotes.map((quote, index) => (
          <li key={index} className="border-l-4 border-ink pl-3">
            <span className="label-mono block text-muted">
              {quote.source === "article" ? "Article" : `Paper${quote.section ? ` · ${quote.section}` : ""}`}
            </span>
            <q className="text-[0.95rem]">{quote.text}</q>
          </li>
        ))}
      </ul>
    </details>
  );
}
