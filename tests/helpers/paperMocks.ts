import { readFileSync } from "node:fs";
import path from "node:path";
import { vi } from "vitest";
import type { ArticleLink } from "@/lib/pipeline/ingestArticle";
import { safeFetch, SafeFetchError, type SafeFetchResult } from "@/lib/safeFetch";

const fixture = (...segments: string[]) =>
  readFileSync(path.join(__dirname, "..", "fixtures", ...segments), "utf8");

export const coffeeSearch = fixture("europepmc", "search-oa-coffee.json");
export const carbsSearch = fixture("europepmc", "search-oa-carbs.json");
export const closedSearch = fixture("europepmc", "search-closed-dementia.json");
export const coffeeFullText = fixture("europepmc", "fulltext-PMC9673438.xml");
export const ncbiEsearch = fixture("ncbi", "esearch-doi-jgs17407.xml");
export const ncbiEfetch = fixture("ncbi", "efetch-pmid-34624929.xml");
export const emptySearch = JSON.stringify({ hitCount: 0, resultList: { result: [] } });

export const ok = (
  body: string,
  contentType: string,
  url = "https://example.test/",
): SafeFetchResult => ({
  url,
  status: 200,
  contentType,
  body,
});

export const link = (href: string, text = "", context = ""): ArticleLink => ({
  href,
  text,
  context,
});

export function isSearchCall(url: string): boolean {
  return new URL(url).pathname.endsWith("/search");
}

export function isNcbiCall(url: string): boolean {
  return new URL(url).hostname === "eutils.ncbi.nlm.nih.gov";
}

export function europePmcMock(routes: {
  search: (query: string, attempt: number) => string;
  fullText?: string | Error;
  ncbi?: { esearch: string | Error; efetch: string | Error };
}) {
  let searchAttempts = 0;
  return vi.fn<typeof safeFetch>(async (url) => {
    const parsed = new URL(url);
    if (parsed.pathname.endsWith("/search")) {
      searchAttempts += 1;
      return ok(
        routes.search(parsed.searchParams.get("query") ?? "", searchAttempts),
        "application/json",
        url,
      );
    }
    if (parsed.hostname === "eutils.ncbi.nlm.nih.gov") {
      const body = parsed.pathname.endsWith("esearch.fcgi")
        ? routes.ncbi?.esearch
        : routes.ncbi?.efetch;
      if (body === undefined) throw new SafeFetchError("network", "ncbi not mocked");
      if (body instanceof Error) throw body;
      return ok(body, "text/xml", url);
    }
    if (parsed.pathname.endsWith("/fullTextXML")) {
      if (routes.fullText instanceof Error) throw routes.fullText;
      if (routes.fullText === undefined) {
        throw new SafeFetchError("http_error", "404", { status: 404 });
      }
      return ok(routes.fullText, "text/xml", url);
    }
    throw new Error(`unexpected url ${url}`);
  });
}
