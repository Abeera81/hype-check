import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearResolvedPaperCache,
  htmlToPlainText,
  resolvePaper as resolveWithOpenAlex,
  ResolvePaperError,
} from "@/lib/pipeline/resolvePaper";
import { SafeFetchError } from "@/lib/safeFetch";
import {
  carbsSearch,
  closedSearch,
  coffeeFullText,
  coffeeSearch,
  emptySearch,
  europePmcMock,
  link,
} from "./helpers/paperMocks";

const resolvePaper: typeof resolveWithOpenAlex = (input, deps = {}) =>
  resolveWithOpenAlex(input, { openAlex: false, ...deps });

beforeEach(() => {
  clearResolvedPaperCache();
});

describe("resolvePaper with an open-access paper", () => {
  it("resolves a DOI from an article link and parses the full text", async () => {
    const fetchPage = europePmcMock({ search: () => coffeeSearch, fullText: coffeeFullText });
    const paper = await resolvePaper(
      {
        articleLinks: [
          link(
            "https://doi.org/10.1186/s12916-022-02636-2",
            "published in BMC Medicine",
            "The findings were published in BMC Medicine.",
          ),
        ],
        articleText: "Coffee story.",
      },
      { fetchPage },
    );

    expect(paper.title).toContain("Consumption of coffee and tea");
    expect(paper.doi).toBe("10.1186/s12916-022-02636-2");
    expect(paper.pmid).toBe("36397104");
    expect(paper.pmcid).toBe("PMC9673438");
    expect(paper.openAccess).toBe(true);
    expect(paper.textSource).toBe("full_text");
    expect(Object.keys(paper.sections)).toEqual(
      expect.arrayContaining(["abstract", "introduction", "methods", "results", "discussion", "conclusion"]),
    );
    expect(paper.chosen).toMatchObject({ kind: "doi", value: "10.1186/s12916-022-02636-2" });
    expect(paper.candidates).toHaveLength(1);

    const searchUrl = new URL(fetchPage.mock.calls[0][0]);
    expect(searchUrl.searchParams.get("query")).toBe('DOI:"10.1186/s12916-022-02636-2"');
    expect(searchUrl.searchParams.get("resultType")).toBe("core");
    expect(fetchPage.mock.calls[1][0]).toContain("/PMC9673438/fullTextXML");
    expect(fetchPage.mock.calls[1][1]).toMatchObject({ accept: ["xml", "json"] });
  });

  it("returns sentences per section with section names and valid offsets", async () => {
    const fetchPage = europePmcMock({ search: () => coffeeSearch, fullText: coffeeFullText });
    const paper = await resolvePaper(
      { paperId: "10.1186/s12916-022-02636-2", articleLinks: [], articleText: "" },
      { fetchPage },
    );
    const sections = new Set(paper.sentences.map((s) => s.section));
    expect(sections.has("methods")).toBe(true);
    expect(sections.has("results")).toBe(true);
    paper.sentences.forEach((sentence, position) => {
      expect(sentence.index).toBe(position);
      const text = paper.sections[sentence.section] ?? "";
      expect(text.slice(sentence.start, sentence.end)).toBe(sentence.text);
    });
  });

  it("queries by PMCID and PMID when those are given", async () => {
    const queries: string[] = [];
    const fetchPage = europePmcMock({
      search: (query) => {
        queries.push(query);
        return coffeeSearch;
      },
      fullText: coffeeFullText,
    });
    await resolvePaper({ paperId: "PMC9673438", articleLinks: [], articleText: "" }, { fetchPage, cache: null });
    await resolvePaper({ paperId: "36397104", articleLinks: [], articleText: "" }, { fetchPage, cache: null });
    expect(queries).toEqual(["PMCID:PMC9673438", "EXT_ID:36397104 AND SRC:MED"]);
  });

  it("falls back to the abstract when the full text cannot be fetched", async () => {
    const fetchPage = europePmcMock({ search: () => carbsSearch });
    const paper = await resolvePaper(
      { paperId: "10.1186/s12937-023-00906-0", articleLinks: [], articleText: "" },
      { fetchPage },
    );
    expect(paper.openAccess).toBe(true);
    expect(paper.textSource).toBe("abstract");
    expect(Object.keys(paper.sections)).toEqual(["abstract"]);
  });

  it("keeps the abstract text free of HTML", async () => {
    const fetchPage = europePmcMock({ search: () => carbsSearch });
    const paper = await resolvePaper(
      { paperId: "10.1186/s12937-023-00906-0", articleLinks: [], articleText: "" },
      { fetchPage },
    );
    expect(paper.sections.abstract).not.toMatch(/<[a-z/]/i);
    expect(paper.sentences[0].text).toBe("Background");
  });
});

describe("resolvePaper with a paper that is not open access", () => {
  it("returns openAccess false with only the abstract section", async () => {
    const fetchPage = europePmcMock({ search: () => closedSearch, fullText: coffeeFullText });
    const paper = await resolvePaper(
      { paperId: "10.1111/jgs.17407", articleLinks: [], articleText: "" },
      { fetchPage },
    );
    expect(paper.openAccess).toBe(false);
    expect(paper.textSource).toBe("abstract");
    expect(paper.pmcid).toBeNull();
    expect(Object.keys(paper.sections)).toEqual(["abstract"]);
    expect(paper.sentences.every((s) => s.section === "abstract")).toBe(true);
    expect(paper.sentences.length).toBeGreaterThan(5);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });
});

describe("resolvePaper candidates and errors", () => {
  it("uses the top-ranked candidate and returns the full candidate list", async () => {
    const fetchPage = europePmcMock({ search: () => coffeeSearch, fullText: coffeeFullText });
    const paper = await resolvePaper(
      {
        articleLinks: [
          link("https://example.org/x?doi=10.9999/unrelated", "related", "Related reading."),
          link("https://doi.org/10.1186/s12916-022-02636-2", "the study", "Researchers published the study."),
          link("https://doi.org/10.1111/jgs.17407", "another", "Another one."),
        ],
        articleText: "",
      },
      { fetchPage },
    );
    expect(paper.candidates.map((c) => c.value)).toEqual([
      "10.1186/s12916-022-02636-2",
      "10.1111/jgs.17407",
      "10.9999/unrelated",
    ]);
    expect(paper.chosen?.value).toBe("10.1186/s12916-022-02636-2");
  });

  it("moves to the next candidate when the top one is not in Europe PMC", async () => {
    const fetchPage = europePmcMock({
      search: (query) => (query.includes("10.9999/missing") ? emptySearch : closedSearch),
    });
    const paper = await resolvePaper(
      {
        articleLinks: [
          link("https://doi.org/10.9999/missing", "the study", "The study was published."),
          link("https://doi.org/10.1111/jgs.17407", "link", "Link."),
        ],
        articleText: "",
      },
      { fetchPage },
    );
    expect(paper.chosen?.value).toBe("10.1111/jgs.17407");
    expect(paper.candidates).toHaveLength(2);
  });

  it("does not fall through when the user gave an explicit id that is not found", async () => {
    const fetchPage = europePmcMock({ search: () => emptySearch });
    const error = await resolvePaper(
      {
        paperId: "10.9999/missing",
        articleLinks: [link("https://doi.org/10.1111/jgs.17407", "the study", "The study was published.")],
        articleText: "",
      },
      { fetchPage },
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ResolvePaperError);
    expect((error as ResolvePaperError).code).toBe("not_found");
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("throws no_identifier when nothing can be found", async () => {
    const fetchPage = vi.fn();
    await expect(
      resolvePaper({ articleLinks: [link("https://example.com/a")], articleText: "No ids." }, { fetchPage }),
    ).rejects.toMatchObject({ code: "no_identifier" });
    expect(fetchPage).not.toHaveBeenCalled();
  });

  it("throws not_found when Europe PMC has no match", async () => {
    const fetchPage = europePmcMock({ search: () => emptySearch });
    const error = await resolvePaper(
      { paperId: "10.1000/none", articleLinks: [], articleText: "" },
      { fetchPage },
    ).catch((caught: unknown) => caught);
    expect((error as ResolvePaperError).code).toBe("not_found");
    expect((error as ResolvePaperError).candidates).toHaveLength(1);
  });

  it("throws lookup_failed when the service errors", async () => {
    const fetchPage = vi.fn().mockRejectedValue(new SafeFetchError("http_error", "503", { status: 503 }));
    await expect(
      resolvePaper(
        { paperId: "10.1000/none", articleLinks: [], articleText: "" },
        { fetchPage, ncbiMinIntervalMs: 0 },
      ),
    ).rejects.toMatchObject({ code: "lookup_failed" });
  });

  it("throws no_text when the record has neither abstract nor full text", async () => {
    const record = { resultList: { result: [{ title: "Empty", doi: "10.1000/empty", pmid: "1", isOpenAccess: "N" }] } };
    const fetchPage = europePmcMock({ search: () => JSON.stringify(record) });
    await expect(
      resolvePaper({ paperId: "10.1000/empty", articleLinks: [], articleText: "" }, { fetchPage }),
    ).rejects.toMatchObject({ code: "no_text" });
  });
});

describe("resolvePaper with a pasted abstract", () => {
  it("uses the pasted text without any network call", async () => {
    const fetchPage = vi.fn();
    const paper = await resolvePaper(
      {
        paperText: "Background\nWe studied coffee. Coffee drinkers lived longer.",
        paperId: "10.1186/s12916-022-02636-2",
        articleLinks: [],
        articleText: "",
      },
      { fetchPage },
    );
    expect(fetchPage).not.toHaveBeenCalled();
    expect(paper.textSource).toBe("pasted");
    expect(paper.openAccess).toBe(false);
    expect(paper.doi).toBe("10.1186/s12916-022-02636-2");
    expect(Object.keys(paper.sections)).toEqual(["abstract"]);
    expect(paper.sentences.map((s) => s.text)).toEqual([
      "Background",
      "We studied coffee.",
      "Coffee drinkers lived longer.",
    ]);
  });

  it("truncates pasted text over the paper limit", async () => {
    const paper = await resolvePaper({
      paperText: "Filler sentence about health. ".repeat(10000),
      articleLinks: [],
      articleText: "",
    });
    expect(paper.truncated).toBe(true);
    expect((paper.sections.abstract ?? "").length).toBeLessThanOrEqual(200000);
  });
});

describe("htmlToPlainText", () => {
  it("turns headings into their own lines and decodes entities", () => {
    expect(htmlToPlainText("<h4>Methods</h4>Mean &gt; 3 &amp; <i>more</i>&#8201;data.<h4>Results</h4>Done")).toBe(
      "Methods\nMean > 3 & more data.\nResults\nDone",
    );
  });
});
