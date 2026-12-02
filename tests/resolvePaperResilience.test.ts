import { beforeEach, describe, expect, it, vi } from "vitest";
import { LruCache } from "@/lib/lruCache";
import {
  clearResolvedPaperCache,
  resolvePaper as resolveWithOpenAlex,
  ResolvePaperError,
} from "@/lib/pipeline/resolvePaper";
import { safeFetch, SafeFetchError } from "@/lib/safeFetch";
import {
  closedSearch,
  coffeeFullText,
  coffeeSearch,
  emptySearch,
  europePmcMock,
  isNcbiCall,
  isSearchCall,
  link,
  ncbiEfetch,
  ncbiEsearch,
  ok,
} from "./helpers/paperMocks";

const resolvePaper: typeof resolveWithOpenAlex = (input, deps = {}) =>
  resolveWithOpenAlex(input, { openAlex: false, ...deps });

beforeEach(() => {
  clearResolvedPaperCache();
});

const timeout = () => new SafeFetchError("timeout", "slow");
const failingSearch = () => {
  throw timeout();
};

describe("Europe PMC search timeout and retry", () => {
  const input = { paperId: "10.1186/s12916-022-02636-2", articleLinks: [], articleText: "" };

  it("retries once after a timeout and succeeds", async () => {
    const fetchPage = europePmcMock({
      search: (_query, attempt) => {
        if (attempt === 1) throw timeout();
        return coffeeSearch;
      },
      fullText: coffeeFullText,
    });
    const paper = await resolvePaper(input, { fetchPage });
    expect(paper.source).toBe("europepmc");
    expect(paper.fullTextStatus).toBe("ok");
    const searchCalls = fetchPage.mock.calls.filter(([url]) => isSearchCall(url));
    expect(searchCalls).toHaveLength(2);
    expect(searchCalls[0][1]).toMatchObject({ timeoutMs: 15000, accept: ["json"] });
  });

  it("retries once after a 5xx response", async () => {
    const fetchPage = europePmcMock({
      search: (_query, attempt) => {
        if (attempt === 1) throw new SafeFetchError("http_error", "503", { status: 503 });
        return coffeeSearch;
      },
      fullText: coffeeFullText,
    });
    const paper = await resolvePaper(input, { fetchPage });
    expect(paper.source).toBe("europepmc");
  });

  it("does not retry other failures and goes straight to NCBI", async () => {
    const fetchPage = europePmcMock({
      search: () => {
        throw new SafeFetchError("http_error", "404", { status: 404 });
      },
      ncbi: { esearch: ncbiEsearch, efetch: ncbiEfetch },
    });
    const paper = await resolvePaper(
      { paperId: "10.1111/jgs.17407", articleLinks: [], articleText: "" },
      { fetchPage, ncbiMinIntervalMs: 0 },
    );
    expect(paper.source).toBe("ncbi");
    expect(fetchPage.mock.calls.filter(([url]) => isSearchCall(url))).toHaveLength(1);
  });

  it("stops after the first candidate when both services fail", async () => {
    const fetchPage = europePmcMock({
      search: failingSearch,
      ncbi: { esearch: timeout(), efetch: timeout() },
    });
    const error = await resolvePaper(
      {
        articleLinks: [
          link("https://doi.org/10.1000/a", "the study", "The study was published."),
          link("https://doi.org/10.1000/b", "the study", "The study was published."),
        ],
        articleText: "",
      },
      { fetchPage, ncbiMinIntervalMs: 0 },
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ResolvePaperError);
    expect((error as ResolvePaperError).code).toBe("lookup_failed");
    expect(fetchPage.mock.calls.filter(([url]) => isSearchCall(url))).toHaveLength(2);
  });
});

describe("NCBI fallback", () => {
  it("uses esearch and efetch when Europe PMC fails, and labels the source", async () => {
    const fetchPage = europePmcMock({
      search: failingSearch,
      ncbi: { esearch: ncbiEsearch, efetch: ncbiEfetch },
    });
    const paper = await resolvePaper(
      { paperId: "10.1111/jgs.17407", articleLinks: [], articleText: "" },
      { fetchPage, ncbiEmail: "ops@example.invalid", ncbiMinIntervalMs: 0 },
    );

    expect(paper.source).toBe("ncbi");
    expect(paper.title).toContain("coffee, green tea, and caffeine with the risk of dementia");
    expect(paper.doi).toBe("10.1111/jgs.17407");
    expect(paper.pmid).toBe("34624929");
    expect(paper.openAccess).toBe(false);
    expect(paper.textSource).toBe("abstract");
    expect(paper.fullTextStatus).toBe("unavailable");
    expect(Object.keys(paper.sections)).toEqual(["abstract"]);
    expect(paper.sections.abstract).toContain("Objectives\nCoffee, green tea, and caffeine");
    expect(paper.sections.abstract).toContain("Conclusions\n");
    expect(paper.sentences[0]).toMatchObject({ section: "abstract", text: "Objectives" });

    const ncbiCalls = fetchPage.mock.calls.filter(([url]) => isNcbiCall(url));
    expect(ncbiCalls).toHaveLength(2);
    const esearchUrl = new URL(ncbiCalls[0][0]);
    expect(esearchUrl.pathname).toBe("/entrez/eutils/esearch.fcgi");
    expect(esearchUrl.searchParams.get("db")).toBe("pubmed");
    expect(esearchUrl.searchParams.get("term")).toBe('"10.1111/jgs.17407"[AID]');
    expect(esearchUrl.searchParams.get("tool")).toBe("hype-check");
    expect(esearchUrl.searchParams.get("email")).toBe("ops@example.invalid");
    const efetchUrl = new URL(ncbiCalls[1][0]);
    expect(efetchUrl.pathname).toBe("/entrez/eutils/efetch.fcgi");
    expect(efetchUrl.searchParams.get("id")).toBe("34624929");
    expect(efetchUrl.searchParams.get("rettype")).toBe("abstract");
    expect(efetchUrl.searchParams.get("retmode")).toBe("xml");
    expect(ncbiCalls[0][1]).toMatchObject({ accept: ["xml"] });
  });

  it("skips esearch for a PMID and omits the email when none is configured", async () => {
    vi.stubEnv("NCBI_EMAIL", "");
    const fetchPage = europePmcMock({
      search: failingSearch,
      ncbi: { esearch: ncbiEsearch, efetch: ncbiEfetch },
    });
    const paper = await resolvePaper(
      { paperId: "34624929", articleLinks: [], articleText: "" },
      { fetchPage, ncbiMinIntervalMs: 0 },
    );
    vi.unstubAllEnvs();
    expect(paper.source).toBe("ncbi");
    const ncbiCalls = fetchPage.mock.calls.filter(([url]) => isNcbiCall(url));
    expect(ncbiCalls).toHaveLength(1);
    expect(new URL(ncbiCalls[0][0]).searchParams.has("email")).toBe(false);
  });

  it("reads the email from NCBI_EMAIL", async () => {
    vi.stubEnv("NCBI_EMAIL", "env@example.invalid");
    const fetchPage = europePmcMock({
      search: failingSearch,
      ncbi: { esearch: ncbiEsearch, efetch: ncbiEfetch },
    });
    await resolvePaper(
      { paperId: "34624929", articleLinks: [], articleText: "" },
      { fetchPage, ncbiMinIntervalMs: 0 },
    );
    vi.unstubAllEnvs();
    const efetchCall = fetchPage.mock.calls.find(([url]) => url.includes("efetch"));
    expect(new URL(efetchCall![0]).searchParams.get("email")).toBe("env@example.invalid");
  });

  it("is not used when Europe PMC answers, even with no match", async () => {
    const fetchPage = europePmcMock({
      search: () => emptySearch,
      ncbi: { esearch: ncbiEsearch, efetch: ncbiEfetch },
    });
    await expect(
      resolvePaper({ paperId: "10.1000/none", articleLinks: [], articleText: "" }, { fetchPage }),
    ).rejects.toMatchObject({ code: "not_found" });
    expect(fetchPage.mock.calls.some(([url]) => isNcbiCall(url))).toBe(false);
  });

  it("is skipped for PMCIDs", async () => {
    const fetchPage = europePmcMock({
      search: failingSearch,
      ncbi: { esearch: ncbiEsearch, efetch: ncbiEfetch },
    });
    await expect(
      resolvePaper(
        { paperId: "PMC9673438", articleLinks: [], articleText: "" },
        { fetchPage, ncbiMinIntervalMs: 0 },
      ),
    ).rejects.toMatchObject({ code: "lookup_failed" });
    expect(fetchPage.mock.calls.some(([url]) => isNcbiCall(url))).toBe(false);
  });

  it("spaces NCBI requests to stay under three per second", async () => {
    const fetchPage = europePmcMock({
      search: failingSearch,
      ncbi: { esearch: ncbiEsearch, efetch: ncbiEfetch },
    });
    const startedAt = performance.now();
    await resolvePaper(
      { paperId: "10.1111/jgs.17407", articleLinks: [], articleText: "" },
      { fetchPage, ncbiMinIntervalMs: 120 },
    );
    expect(performance.now() - startedAt).toBeGreaterThanOrEqual(100);
  });
});

describe("full text status", () => {
  const input = { paperId: "10.1186/s12916-022-02636-2", articleLinks: [], articleText: "" };

  it("reports ok for a parsed full text", async () => {
    const fetchPage = europePmcMock({ search: () => coffeeSearch, fullText: coffeeFullText });
    const paper = await resolvePaper(input, { fetchPage });
    expect(paper.fullTextStatus).toBe("ok");
    expect(paper.source).toBe("europepmc");
    const fullTextCall = fetchPage.mock.calls.find(([url]) => url.endsWith("/fullTextXML"));
    expect(fullTextCall?.[1]).toMatchObject({ timeoutMs: 20000 });
  });

  it("falls back to the abstract with status timeout and does not retry", async () => {
    const fetchPage = europePmcMock({ search: () => coffeeSearch, fullText: timeout() });
    const paper = await resolvePaper(input, { fetchPage });
    expect(paper.fullTextStatus).toBe("timeout");
    expect(paper.textSource).toBe("abstract");
    expect(paper.openAccess).toBe(true);
    expect(Object.keys(paper.sections)).toEqual(["abstract"]);
    expect(paper.sentences.length).toBeGreaterThan(3);
    expect(fetchPage.mock.calls.filter(([url]) => url.endsWith("/fullTextXML"))).toHaveLength(1);
  });

  it("reports unavailable when the full text fails for another reason", async () => {
    const fetchPage = europePmcMock({
      search: () => coffeeSearch,
      fullText: new SafeFetchError("http_error", "404", { status: 404 }),
    });
    const paper = await resolvePaper(input, { fetchPage });
    expect(paper.fullTextStatus).toBe("unavailable");
    expect(Object.keys(paper.sections)).toEqual(["abstract"]);
  });

  it("reports unavailable when the XML has no body text", async () => {
    const fetchPage = europePmcMock({
      search: () => coffeeSearch,
      fullText: "<article><front></front><body></body></article>",
    });
    const paper = await resolvePaper(input, { fetchPage });
    expect(paper.fullTextStatus).toBe("unavailable");
  });

  it("reports unavailable for a closed paper without trying full text", async () => {
    const fetchPage = europePmcMock({ search: () => closedSearch });
    const paper = await resolvePaper(
      { paperId: "10.1111/jgs.17407", articleLinks: [], articleText: "" },
      { fetchPage },
    );
    expect(paper.fullTextStatus).toBe("unavailable");
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });
});

describe("resolved paper cache", () => {
  const input = { paperId: "10.1186/s12916-022-02636-2", articleLinks: [], articleText: "" };

  it("serves a repeat lookup without any fetch", async () => {
    const fetchPage = europePmcMock({ search: () => coffeeSearch, fullText: coffeeFullText });
    const first = await resolvePaper(input, { fetchPage });
    const callsAfterFirst = fetchPage.mock.calls.length;
    const second = await resolvePaper(input, { fetchPage });
    expect(fetchPage.mock.calls.length).toBe(callsAfterFirst);
    expect(second.title).toBe(first.title);
    expect(second.sections).toEqual(first.sections);
  });

  it("answers by any known identifier of a cached paper", async () => {
    const fetchPage = europePmcMock({ search: () => coffeeSearch, fullText: coffeeFullText });
    await resolvePaper(input, { fetchPage });
    const callsAfterFirst = fetchPage.mock.calls.length;
    const byPmcid = await resolvePaper(
      { paperId: "PMC9673438", articleLinks: [], articleText: "" },
      { fetchPage },
    );
    const byPmid = await resolvePaper(
      { paperId: "36397104", articleLinks: [], articleText: "" },
      { fetchPage },
    );
    expect(fetchPage.mock.calls.length).toBe(callsAfterFirst);
    expect(byPmcid.chosen).toMatchObject({ kind: "pmcid", value: "PMC9673438" });
    expect(byPmid.chosen).toMatchObject({ kind: "pmid", value: "36397104" });
  });

  it("caches closed papers, which only ever have an abstract", async () => {
    const fetchPage = europePmcMock({ search: () => closedSearch });
    const closedInput = { paperId: "10.1111/jgs.17407", articleLinks: [], articleText: "" };
    await resolvePaper(closedInput, { fetchPage });
    await resolvePaper(closedInput, { fetchPage });
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("returns the candidates of the current request on a cache hit", async () => {
    const fetchPage = europePmcMock({ search: () => coffeeSearch, fullText: coffeeFullText });
    await resolvePaper(input, { fetchPage });
    const second = await resolvePaper(
      {
        articleLinks: [
          link("https://doi.org/10.1186/s12916-022-02636-2", "the study", "The study was published."),
          link("https://doi.org/10.1111/jgs.17407", "other", "Other."),
        ],
        articleText: "",
      },
      { fetchPage },
    );
    expect(second.candidates).toHaveLength(2);
    expect(second.chosen?.value).toBe("10.1186/s12916-022-02636-2");
  });

  it("does not cache a degraded full-text result", async () => {
    let fullText: string | Error = timeout();
    const fetchPage = vi.fn<typeof safeFetch>(async (url) => {
      if (url.endsWith("/fullTextXML")) {
        if (fullText instanceof Error) throw fullText;
        return ok(fullText, "text/xml", url);
      }
      return ok(coffeeSearch, "application/json", url);
    });
    const first = await resolvePaper(input, { fetchPage });
    expect(first.fullTextStatus).toBe("timeout");
    fullText = coffeeFullText;
    const second = await resolvePaper(input, { fetchPage });
    expect(second.fullTextStatus).toBe("ok");
  });

  it("does not cache NCBI fallback results", async () => {
    const fetchPage = europePmcMock({
      search: failingSearch,
      ncbi: { esearch: ncbiEsearch, efetch: ncbiEfetch },
    });
    const ncbiInput = { paperId: "10.1111/jgs.17407", articleLinks: [], articleText: "" };
    await resolvePaper(ncbiInput, { fetchPage, ncbiMinIntervalMs: 0 });
    const callsAfterFirst = fetchPage.mock.calls.length;
    await resolvePaper(ncbiInput, { fetchPage, ncbiMinIntervalMs: 0 });
    expect(fetchPage.mock.calls.length).toBeGreaterThan(callsAfterFirst);
  });

  it("can be disabled or replaced", async () => {
    const fetchPage = europePmcMock({ search: () => closedSearch });
    const closedInput = { paperId: "10.1111/jgs.17407", articleLinks: [], articleText: "" };
    await resolvePaper(closedInput, { fetchPage, cache: null });
    await resolvePaper(closedInput, { fetchPage, cache: null });
    expect(fetchPage).toHaveBeenCalledTimes(2);

    const custom = new LruCache<never>(10, 1000);
    await resolvePaper(closedInput, { fetchPage, cache: custom });
    expect(custom.size).toBeGreaterThan(0);
  });
});
