import type { PaperSections } from "@/lib/jats";
import type { Quote } from "@/lib/schemas";
import { normalize } from "@/lib/text";

export type QuoteSources = {
  article?: string;
  paper?: string | PaperSections;
};

export type VerifyResult = {
  kept: Quote[];
  droppedCount: number;
};

type PaperIndex = { whole: string; bySection: Map<string, string> };

function indexPaper(paper: string | PaperSections | undefined): PaperIndex {
  if (paper === undefined) return { whole: "", bySection: new Map() };
  if (typeof paper === "string") return { whole: normalize(paper), bySection: new Map() };
  const bySection = new Map<string, string>();
  const parts: string[] = [];
  for (const [name, text] of Object.entries(paper)) {
    if (!text) continue;
    const normalized = normalize(text);
    bySection.set(name, normalized);
    parts.push(normalized);
  }
  return { whole: parts.join("\n"), bySection };
}

export function verifyQuotes(quotes: Quote[], sources: QuoteSources): VerifyResult {
  const article = sources.article === undefined ? "" : normalize(sources.article);
  const paper = indexPaper(sources.paper);
  const kept: Quote[] = [];
  let droppedCount = 0;

  for (const quote of quotes) {
    const needle = normalize(quote.text);
    let verified = false;
    if (needle !== "") {
      if (quote.source === "article") {
        verified = article.includes(needle);
      } else {
        const sectionText = quote.section ? paper.bySection.get(quote.section) : undefined;
        verified = (sectionText ?? paper.whole).includes(needle);
      }
    }
    if (verified) kept.push(quote);
    else droppedCount += 1;
  }

  return { kept, droppedCount };
}
